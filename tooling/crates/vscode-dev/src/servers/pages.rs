//! The pages' server processes. A replaced one ends first, which frees its port, and an open page
//! runs its entry anew on the next, without a reload. After a change of the port the old server
//! stays beside the new one: open pages load from it and keep taking their updates.

use std::io::{BufRead, BufReader, Write};
use std::process::{ChildStdin, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread::{self, JoinHandle};

use crate::support::error::{Error, Result};
use crate::support::framework;
use crate::tasks::answer::PagesCommand;

const SERVER: &str = "vscode-web";
/// What a line on the server's input begins with to say a public file changed.
const PUBLIC_CHANGED: &str = "public ";

struct Server {
    command: PagesCommand,
    input: ChildStdin,
    is_closing: Arc<AtomicBool>,
    ended: JoinHandle<()>,
}

impl Server {
    fn start(command: PagesCommand) -> Result<Self> {
        let mut child = framework::background(&command.program)
            .args(&command.arguments)
            .envs(&command.env)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .map_err(Error::context("vscode-web did not start"))?;
        let (Some(input), Some(output)) = (child.stdin.take(), child.stdout.take()) else {
            return Err(Error::Failed(SERVER));
        };
        let mut lines = BufReader::new(output).lines();
        // The server prints its origin once it listens
        let Some(Ok(origin)) = lines.next() else {
            return Err(Error::Failed(SERVER));
        };
        thread::spawn(move || lines.map_while(std::io::Result::ok).for_each(drop));
        let is_closing = Arc::new(AtomicBool::new(false));
        let was_asked = Arc::clone(&is_closing);
        let ended = thread::spawn(move || {
            let status = child.wait();
            if was_asked.load(Ordering::SeqCst) {
                return;
            }
            let code = status.ok().and_then(|found| found.code());
            let code = code.map_or_else(|| "none".to_owned(), |found| found.to_string());
            eprintln!(
                "{SERVER} stopped (exit {code}): the next change of its settings starts it again"
            );
        });
        println!("Pages served at {origin}");
        Ok(Self {
            command,
            input,
            is_closing,
            ended,
        })
    }

    /// Returns once it ended, which frees its port.
    fn close(self) {
        self.is_closing.store(true, Ordering::SeqCst);
        drop(self.input);
        // A panic of the waiting thread leaves nothing to wait for
        let _ = self.ended.join();
    }
}

#[derive(Default)]
pub(crate) struct PagesServers {
    current: Option<Server>,
    /// Servers of earlier ports, which open pages still load from.
    retired: Vec<Server>,
}

impl PagesServers {
    /// Ends every server, which frees their ports.
    pub(crate) fn close(self) {
        self.current
            .into_iter()
            .chain(self.retired)
            .for_each(Server::close);
    }

    pub(crate) const fn is_serving(&self) -> bool {
        self.current.is_some()
    }

    /// Whether the current server runs as `command` says.
    pub(crate) fn runs(&self, command: &PagesCommand) -> bool {
        self.current
            .as_ref()
            .is_some_and(|server| server.command == *command)
    }

    /// Starts the server `command` describes, in place of the one on its port.
    pub(crate) fn start(&mut self, command: PagesCommand) -> Result<()> {
        let port = command.port;
        let on_port = |server: &Server| server.command.port == port;
        if let Some(index) = self.retired.iter().position(on_port) {
            self.retired.swap_remove(index).close();
        }
        if self.current.as_ref().is_some_and(on_port) {
            if let Some(server) = self.current.take() {
                server.close();
            }
        }
        // On another port, the current one stays should the new one fail
        let next = Server::start(command)?;
        self.retired.extend(self.current.replace(next));
        Ok(())
    }

    /// Tells every server that the public file at `path`, from the public folder, changed.
    pub(crate) fn public_changed(&mut self, path: &str) {
        for server in self.current.iter_mut().chain(&mut self.retired) {
            // A server that ended says so itself
            let _ = writeln!(server.input, "{PUBLIC_CHANGED}{path}");
        }
    }
}
