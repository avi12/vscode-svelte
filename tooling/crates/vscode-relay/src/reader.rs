//! What sends one request's response down the pipe, as far ahead as the reader has room for.

use std::sync::Arc;

use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use tokio::sync::{mpsc, Semaphore};

use crate::body::Seat;
use crate::protocol::{Event, Failure, RequestId};

/// One reader of a response.
pub(crate) struct Reading {
    pub(crate) id: RequestId,
    pub(crate) seat: Seat,
    /// The bytes the reader still has room for.
    pub(crate) credit: Arc<Semaphore>,
    pub(crate) window: usize,
    pub(crate) outbox: mpsc::Sender<Event>,
}

impl Reading {
    async fn send(&self) -> Result<(), Arc<Failure>> {
        let id = self.id;
        let head = self.seat.head().await?;
        // A closed pipe or semaphore means no one reads any more
        if self.outbox.send(Event::Head { id, head }).await.is_err() {
            return Ok(());
        }
        while let Some(chunk) = self.seat.next().await? {
            let size = u32::try_from(chunk.len().min(self.window)).unwrap_or(u32::MAX);
            let Ok(permits) = self.credit.acquire_many(size).await else {
                return Ok(());
            };
            permits.forget();
            let data = STANDARD.encode(&chunk);
            if self.outbox.send(Event::Chunk { id, data }).await.is_err() {
                return Ok(());
            }
        }
        Ok(())
    }

    pub(crate) async fn run(self) {
        let id = self.id;
        let last = match self.send().await {
            Ok(()) => Event::End { id },
            Err(failure) => Event::Error {
                id,
                message: failure.to_string(),
                reason: Some(failure.reason()),
            },
        };
        // A closed pipe ends the relay by itself
        if self.outbox.send(last).await.is_err() {}
    }
}
