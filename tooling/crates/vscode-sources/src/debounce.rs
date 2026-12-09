//! Debounce: what arrives in one burst is taken together, by both dev servers and the settings
//! watcher.

use std::sync::mpsc::Receiver;
use std::time::{Duration, Instant};

/// How long changes are gathered before they are applied: a save or an install writes several times.
pub const SETTLE: Duration = Duration::from_millis(400);
/// A burst waits at most this many windows, however steadily more keeps arriving.
const MAX_WAIT_WINDOWS: u32 = 10;

/// Blocks for the next message, then gathers until `quiet` passed without another, or the longest
/// wait did. `None` once no sender is left.
pub fn gather<T>(messages: &Receiver<T>, quiet: Duration) -> Option<Vec<T>> {
    let mut gathered = vec![messages.recv().ok()?];
    let latest = Instant::now() + quiet * MAX_WAIT_WINDOWS;
    loop {
        let wait = quiet.min(latest.saturating_duration_since(Instant::now()));
        if wait.is_zero() {
            return Some(gathered);
        }
        let Ok(next) = messages.recv_timeout(wait) else {
            return Some(gathered);
        };
        gathered.push(next);
    }
}

#[cfg(test)]
mod tests {
    use std::sync::mpsc;
    use std::thread;
    use std::time::Duration;

    use crate::debounce::gather;

    const QUIET: Duration = Duration::from_millis(40);
    /// Often enough that the stream never goes quiet.
    const WRITES_PER_QUIET: u32 = 4;

    #[test]
    fn a_burst_is_one_batch_and_a_steady_stream_cannot_hold_it_forever() {
        let (sender, messages) = mpsc::channel();
        assert!([1, 2].into_iter().all(|value| sender.send(value).is_ok()));
        assert_eq!(gather(&messages, QUIET), Some(vec![1, 2]));
        let writer = thread::spawn(move || {
            while sender.send(0).is_ok() {
                thread::sleep(QUIET / WRITES_PER_QUIET);
            }
        });
        assert!(gather(&messages, QUIET).is_some_and(|batch| batch.len() > 1));
        drop(messages);
        assert!(writer.join().is_ok());
    }
}
