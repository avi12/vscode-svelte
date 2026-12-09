//! `vscode-relay` owns the outgoing web requests of an extension's host modules while it is
//! developed: they live here, outside the code that asked for them, so a hot swap neither cancels
//! nor resends one, and the new code asking for it gets its response.
//!
//! It speaks one JSON message per line on its standard input and output, listens on no port, logs
//! nothing of any request, keeps everything in memory, and ends when its input does.

use std::process::ExitCode;
use std::time::Duration;

use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader, BufWriter};
use tokio::sync::mpsc;

use crate::body::Limits;
use crate::protocol::Event;
use crate::relay::Relay;
use crate::upstream::Clients;

mod body;
mod identity;
mod protocol;
mod reader;
mod relay;
mod upstream;

/// What begins each line the relay writes on its standard error.
const PROGRAM: &str = env!("CARGO_PKG_NAME");

/// How many messages wait for the pipe before their senders do.
const OUTBOX: usize = 64;
/// How often what expired is dropped.
const SWEEP_EVERY: Duration = Duration::from_secs(1);

async fn write(mut events: mpsc::Receiver<Event>) -> std::io::Result<()> {
    let mut output = BufWriter::new(tokio::io::stdout());
    while let Some(event) = events.recv().await {
        let mut line = serde_json::to_vec(&event)?;
        line.push(b'\n');
        output.write_all(&line).await?;
        if events.is_empty() {
            output.flush().await?;
        }
    }
    output.flush().await
}

async fn serve() -> std::io::Result<()> {
    let (outbox, events) = mpsc::channel(OUTBOX);
    let writer = tokio::spawn(write(events));
    let mut relay = Relay::new(Clients::default(), Limits::default(), outbox);
    let mut lines = BufReader::new(tokio::io::stdin()).lines();
    let mut sweeps = tokio::time::interval(SWEEP_EVERY);
    while !writer.is_finished() {
        tokio::select! {
            line = lines.next_line() => match line? {
                Some(line) => relay.take(&line).await,
                None => break,
            },
            now = sweeps.tick() => relay.sweep(now),
        }
    }
    Ok(())
}

fn main() -> ExitCode {
    let served = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .and_then(|runtime| runtime.block_on(serve()));
    match served {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("{PROGRAM}: {error}");
            ExitCode::FAILURE
        }
    }
}
