//! The folder a window reads the extension from: finding the installed copy, staging one for
//! `--web`, and placing bundles and the files the extension reads in either.

mod locate;
mod outputs;
mod packaged;
mod shipped;
mod stage;

pub(super) use locate::find_installed;
pub(crate) use outputs::{announce, place, running_folder, withdraw};
pub(crate) use packaged::IGNORE_FILE;
pub(crate) use shipped::Shipped;
pub(crate) use stage::stage;
