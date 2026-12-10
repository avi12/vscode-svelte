//! The requests in the relay's care, and who reads each.
//!
//! A request attaches to an earlier one of the same identity and entrypoint only when its code is
//! of a later generation than the last to claim that one, so within one generation every request is
//! sent. A response is dropped once the running code consumed it: this is no cache.

use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;

use tokio::sync::{mpsc, Semaphore};
use tokio::task::JoinHandle;
use tokio::time::Instant;

use crate::body::{Body, Budget, Hold, Limits, Seat};
use crate::identity::{identity, Identity};
use crate::protocol::{
    parse, Abort, Command, Event, Failure, OnAbort, Pull, Refused, Request, RequestId,
};
use crate::reader::Reading;
use crate::upstream::{self, Clients};

/// How long a received response no one reads waits to be claimed.
const UNCLAIMED: Duration = Duration::from_secs(120);
/// How long a request no one reads goes on.
const UNCLAIMED_IN_FLIGHT: Duration = Duration::from_secs(600);
/// How long a received response waits on a reader that takes nothing of it.
const STALLED: Duration = Duration::from_secs(600);

/// A response a later generation may take over.
struct Entry {
    identity: Identity,
    scope: Option<Arc<str>>,
    /// The latest generation that asked for it.
    claimed: u64,
    hold: Hold,
    unread_since: Option<Instant>,
}

struct Reader {
    body: Arc<Body>,
    generation: u64,
    task: JoinHandle<()>,
    credit: Arc<Semaphore>,
    pulled_at: Instant,
}

impl Drop for Reader {
    fn drop(&mut self) {
        self.task.abort();
    }
}

pub(crate) struct Relay {
    clients: Clients,
    budget: Arc<Budget>,
    /// Oldest first.
    entries: Vec<Entry>,
    readers: HashMap<RequestId, Reader>,
    outbox: mpsc::Sender<Event>,
}

impl Relay {
    pub(crate) fn new(clients: Clients, limits: Limits, outbox: mpsc::Sender<Event>) -> Self {
        Self {
            clients,
            budget: Arc::new(Budget::new(limits)),
            entries: Vec::new(),
            readers: HashMap::new(),
            outbox,
        }
    }

    /// Takes one line of the pipe.
    pub(crate) async fn take(&mut self, line: &str) {
        match parse(line) {
            Ok(Command::Request(request)) => self.request(*request),
            Ok(Command::Abort(abort)) => self.abort(&abort),
            Ok(Command::Delivered(delivered)) => self.delivered(delivered.id),
            Ok(Command::Pull(pull)) => self.pull(&pull),
            Err(refused) => self.refuse(refused).await,
        }
    }

    async fn refuse(&self, Refused { id, message }: Refused) {
        let Some(id) = id else {
            eprintln!(
                "{}: a message that names no request was refused",
                crate::PROGRAM
            );
            return;
        };
        // A closed pipe ends the relay by itself
        if self
            .outbox
            .send(Event::Error {
                id,
                message,
                reason: None,
            })
            .await
            .is_err()
        {}
    }

    /// The response `request` takes over, else a new one it is sent for.
    fn body_for(&mut self, mut request: Request) -> Arc<Body> {
        let wanted = identity(&request);
        let generation = request.generation;
        let found = self.entries.iter_mut().find(|entry| {
            entry.identity == wanted
                && entry.scope == request.scope
                && entry.claimed < generation
                && entry.hold.0.is_attachable()
        });
        if let Some(entry) = found {
            entry.claimed = generation;
            entry.unread_since = None;
            return Arc::clone(&entry.hold.0);
        }
        let body = Body::new(Arc::clone(&self.budget));
        self.entries.push(Entry {
            identity: wanted,
            scope: request.scope.as_ref().map(Arc::clone),
            claimed: generation,
            hold: Hold::new(Arc::clone(&body)),
            unread_since: None,
        });
        match self.clients.get(std::mem::take(&mut request.route)) {
            Ok(client) => {
                let outgoing = upstream::outgoing(&client, request);
                tokio::spawn(upstream::fetch(outgoing, Arc::clone(&body)));
            }
            Err(failure) => body.finish(Err(failure)),
        }
        body
    }

    fn request(&mut self, request: Request) {
        let id = request.id;
        let generation = request.generation;
        let body = self.body_for(request);
        let window = self.budget.limits.window;
        let credit = Arc::new(Semaphore::new(window));
        let reading = Reading {
            id,
            seat: Seat::new(Arc::clone(&body)),
            credit: Arc::clone(&credit),
            window,
            outbox: self.outbox.clone(),
        };
        let reader = Reader {
            body,
            generation,
            task: tokio::spawn(reading.run()),
            credit,
            pulled_at: Instant::now(),
        };
        self.readers.insert(id, reader);
    }

    /// An abort that does not keep the request cancels it, unless another reads it too.
    fn abort(&mut self, abort: &Abort) {
        let Some(reader) = self.readers.remove(&abort.id) else {
            return;
        };
        let is_shared = self
            .readers
            .values()
            .any(|other| Arc::ptr_eq(&other.body, &reader.body));
        let should_cancel = abort.upstream == OnAbort::Cancel && !is_shared;
        if should_cancel {
            self.entries
                .retain(|entry| !Arc::ptr_eq(&entry.hold.0, &reader.body));
        }
    }

    /// Drops a consumed response, unless a later generation claimed it meanwhile.
    fn delivered(&mut self, id: RequestId) {
        let Some(reader) = self.readers.remove(&id) else {
            return;
        };
        self.entries.retain(|entry| {
            !Arc::ptr_eq(&entry.hold.0, &reader.body) || entry.claimed > reader.generation
        });
    }

    fn pull(&mut self, pull: &Pull) {
        let window = self.budget.limits.window;
        if let Some(reader) = self.readers.get_mut(&pull.id) {
            let bytes = usize::try_from(pull.bytes).unwrap_or(window);
            reader.credit.add_permits(bytes.min(window));
            reader.pulled_at = Instant::now();
        }
    }

    /// Drops what expired, and what can no longer be taken over.
    pub(crate) fn sweep(&mut self, now: Instant) {
        let readers = &self.readers;
        self.entries.retain_mut(|entry| {
            let body = &entry.hold.0;
            let is_read = readers
                .values()
                .any(|reader| Arc::ptr_eq(&reader.body, body) && !reader.task.is_finished());
            if is_read {
                entry.unread_since = None;
                return body.is_attachable();
            }
            let limit = if body.is_complete() {
                UNCLAIMED
            } else {
                UNCLAIMED_IN_FLIGHT
            };
            let since = *entry.unread_since.get_or_insert(now);
            body.is_attachable() && now.duration_since(since) < limit
        });
        let entries = &self.entries;
        let outbox = &self.outbox;
        self.readers.retain(|&id, reader| {
            if reader.task.is_finished() {
                // Kept while its `delivered` could still drop the response
                return entries
                    .iter()
                    .any(|entry| Arc::ptr_eq(&entry.hold.0, &reader.body));
            }
            let is_stalled =
                reader.body.is_complete() && now.duration_since(reader.pulled_at) > STALLED;
            if !is_stalled {
                return true;
            }
            let failure = Failure::Stalled;
            let event = Event::Error {
                id,
                message: failure.to_string(),
                reason: Some(failure.reason()),
            };
            // A full pipe tries again at the next sweep
            outbox.try_send(event).is_err()
        });
    }
}
