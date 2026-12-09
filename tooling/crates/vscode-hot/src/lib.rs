//! What `vscode-hot` is, for the dev loop too: the profile of the extension host, and the
//! fingerprint of a configuration, asked in the caller's own process.

use std::ffi::OsString;
use std::path::Path;

mod profile;

/// The core's flags that name the module to start from and a file to read.
const ENTRY_FLAG: &str = "--entry";
const INPUT_FLAG: &str = "--input";

pub use profile::{compiling_scripts, extension_host, web_extension_host};

/// The fingerprint of what the exported values of the configuration file `config`, in the extension
/// folder `root`, are made from.
///
/// # Errors
///
/// When a source cannot be read or does not parse.
pub fn config_fingerprint(root: &Path, config: &Path) -> hot_core::Result<u64> {
    let arguments = [
        OsString::from(vscode_sources::ROOT_FLAG),
        root.into(),
        OsString::from(ENTRY_FLAG),
        config.into(),
        OsString::from(INPUT_FLAG),
        config.into(),
    ];
    hot_core::fingerprint(extension_host(), arguments)
}
