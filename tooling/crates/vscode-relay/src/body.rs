//! A response being received, held once for everyone who reads it. Within the limits all of it is
//! kept, so a later reader starts from its first byte; past them it streams through to its latest
//! reader alone, no faster than that one reads.

use std::collections::{BTreeMap, VecDeque};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use bytes::Bytes;
use tokio::sync::watch;

use crate::protocol::{Failure, Head};

#[cfg(test)]
mod tests;

const MEBIBYTE: usize = 1024 * 1024;
const PER_RESPONSE_LIMIT: usize = 8 * MEBIBYTE;
const TOTAL_LIMIT: usize = 64 * MEBIBYTE;

/// How much memory responses may take.
#[derive(Debug, Clone, Copy)]
pub(crate) struct Limits {
    pub(crate) per_response: usize,
    pub(crate) total: usize,
    /// How far ahead of a reader bytes are sent, and received once they are not held.
    pub(crate) window: usize,
}

impl Default for Limits {
    fn default() -> Self {
        Self {
            per_response: PER_RESPONSE_LIMIT,
            total: TOTAL_LIMIT,
            window: MEBIBYTE,
        }
    }
}

/// The limits and what is taken of them.
#[derive(Debug)]
pub(crate) struct Budget {
    pub(crate) limits: Limits,
    used: AtomicUsize,
}

impl Budget {
    pub(crate) fn new(limits: Limits) -> Self {
        Self {
            limits,
            used: AtomicUsize::new(0),
        }
    }
}

#[derive(Default)]
struct State {
    head: Option<Arc<Head>>,
    chunks: VecDeque<Bytes>,
    /// The number of the first chunk still kept.
    first: usize,
    kept: usize,
    outcome: Option<Result<(), Arc<Failure>>>,
    is_streaming_through: bool,
    /// Each reader's next chunk, by the order they joined in.
    readers: BTreeMap<u64, usize>,
    joined: u64,
    /// The readers, and the registry while it may hand the response to another.
    users: usize,
}

pub(crate) struct Body {
    state: Mutex<State>,
    changes: watch::Sender<()>,
    budget: Arc<Budget>,
}

impl Body {
    pub(crate) fn new(budget: Arc<Budget>) -> Arc<Self> {
        Arc::new(Self {
            state: Mutex::default(),
            changes: watch::Sender::new(()),
            budget,
        })
    }

    fn state(&self) -> MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn change<T>(&self, edit: impl FnOnce(&mut State) -> T) -> T {
        let result = edit(&mut self.state());
        self.changes.send_replace(());
        result
    }

    /// Resolves with the first answer `poll` has, asking again after each change.
    async fn when<T>(&self, mut poll: impl FnMut(&mut State) -> Option<T>) -> T {
        let mut changes = self.changes.subscribe();
        loop {
            let found = poll(&mut self.state());
            if let Some(found) = found {
                return found;
            }
            // The sender is this body's own, so it outlives the wait
            if changes.changed().await.is_err() {
                std::future::pending::<()>().await;
            }
        }
    }

    /// Drops what the latest reader is past, once nothing is held for others; whether it did.
    fn trim(&self, state: &mut State) -> bool {
        if !state.is_streaming_through {
            return false;
        }
        let Some((_, &next)) = state.readers.last_key_value() else {
            return false;
        };
        let mut freed = 0;
        for _ in state.first..next {
            let Some(chunk) = state.chunks.pop_front() else {
                break;
            };
            state.first += 1;
            freed += chunk.len();
        }
        state.kept -= freed;
        self.budget.used.fetch_sub(freed, Ordering::Relaxed);
        freed > 0
    }

    pub(crate) fn set_head(&self, head: Head) {
        self.change(|state| state.head = Some(Arc::new(head)));
    }

    pub(crate) fn push(&self, chunk: Bytes) {
        let used = self.budget.used.fetch_add(chunk.len(), Ordering::Relaxed);
        let limits = self.budget.limits;
        let is_over_total = used.saturating_add(chunk.len()) > limits.total;
        self.change(|state| {
            state.kept += chunk.len();
            state.is_streaming_through |= is_over_total || state.kept > limits.per_response;
            state.chunks.push_back(chunk);
            self.trim(state);
        });
    }

    pub(crate) fn finish(&self, outcome: Result<(), Failure>) {
        let outcome = outcome.map_err(Arc::new);
        self.change(|state| state.outcome = Some(outcome));
    }

    /// Resolves once more may be received.
    pub(crate) async fn room(&self) {
        let window = self.budget.limits.window;
        self.when(|state| (!state.is_streaming_through || state.kept < window).then_some(()))
            .await;
    }

    /// Resolves once no one reads the response or may come to.
    pub(crate) async fn abandoned(&self) {
        self.when(|state| (state.users == 0).then_some(())).await;
    }

    /// Whether a later reader would get all of it.
    pub(crate) fn is_attachable(&self) -> bool {
        let state = self.state();
        !state.is_streaming_through && !matches!(state.outcome, Some(Err(_)))
    }

    pub(crate) fn is_complete(&self) -> bool {
        self.state().outcome.is_some()
    }
}

impl Drop for Body {
    fn drop(&mut self) {
        let kept = self.state().kept;
        self.budget.used.fetch_sub(kept, Ordering::Relaxed);
    }
}

/// The registry's claim on a response, which keeps it coming with no reader.
pub(crate) struct Hold(pub(crate) Arc<Body>);

impl Hold {
    pub(crate) fn new(body: Arc<Body>) -> Self {
        body.change(|state| state.users += 1);
        Self(body)
    }
}

impl Drop for Hold {
    fn drop(&mut self) {
        self.0.change(|state| state.users -= 1);
    }
}

/// One reader's place in a response.
pub(crate) struct Seat {
    body: Arc<Body>,
    number: u64,
}

impl Seat {
    pub(crate) fn new(body: Arc<Body>) -> Self {
        let number = body.change(|state| {
            state.users += 1;
            state.joined += 1;
            state.readers.insert(state.joined, 0);
            state.joined
        });
        Self { body, number }
    }

    pub(crate) async fn head(&self) -> Result<Arc<Head>, Arc<Failure>> {
        self.body
            .when(|state| match (&state.head, &state.outcome) {
                (Some(head), _) => Some(Ok(Arc::clone(head))),
                (None, Some(Err(failure))) => Some(Err(failure.clone())),
                _ => None,
            })
            .await
    }

    /// The next chunk; none at the end.
    pub(crate) async fn next(&self) -> Result<Option<Bytes>, Arc<Failure>> {
        let mut is_freed = false;
        let found = self
            .body
            .when(|state| {
                let is_latest = state.readers.keys().next_back() == Some(&self.number);
                let is_taken_over = state.is_streaming_through && !is_latest;
                if is_taken_over {
                    return Some(Err(Arc::new(Failure::TakenOver)));
                }
                let next = state.readers.get(&self.number).copied()?;
                let chunk = next
                    .checked_sub(state.first)
                    .and_then(|index| state.chunks.get(index));
                if let Some(chunk) = chunk.cloned() {
                    state.readers.insert(self.number, next + 1);
                    is_freed = self.body.trim(state);
                    return Some(Ok(Some(chunk)));
                }
                state.outcome.clone().map(|outcome| outcome.map(|()| None))
            })
            .await;
        // What was dropped lets the upstream go on
        if is_freed {
            self.body.changes.send_replace(());
        }
        found
    }
}

impl Drop for Seat {
    fn drop(&mut self) {
        self.body.change(|state| {
            state.users -= 1;
            state.readers.remove(&self.number);
        });
    }
}
