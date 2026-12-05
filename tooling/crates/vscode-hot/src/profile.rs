//! What serving an extension host needs from the core: dependencies resolve as Node resolves
//! them, and `vscode` is the loader's to answer.

use hot_core::Profile;

const CONDITIONS: [&str; 4] = ["node", "import", "module-sync", "default"];
const MAIN_FIELDS: [&str; 1] = ["main"];
/// The editor API: VS Code answers it per extension, so it never resolves on disk.
const KEPT: [&str; 1] = ["vscode"];
const ENV_PREFIX: &str = "VITE_";
const MODE: &str = "development";

/// The profile of the extension host.
pub fn extension_host() -> Profile {
    let owned = |values: &[&str]| values.iter().map(ToString::to_string).collect();
    Profile {
        conditions: owned(&CONDITIONS),
        main_fields: owned(&MAIN_FIELDS),
        alias_fields: Vec::new(),
        kept: owned(&KEPT),
        compiled_suffixes: Vec::new(),
        env_prefix: ENV_PREFIX.to_owned(),
        mode: MODE.to_owned(),
    }
}
