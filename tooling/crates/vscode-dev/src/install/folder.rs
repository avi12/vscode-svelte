//! The folder a window reads the extension from: finding the installed copy, staging one for
//! `--web`, and placing bundles in either.

mod locate;
mod outputs;
mod stage;

pub(super) use locate::{find_by_loader, find_installed};
pub(crate) use outputs::{announce, place, running_folder};
pub(crate) use stage::{stage, Staged};
