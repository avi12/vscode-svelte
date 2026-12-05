//! What serving an extension host needs from the core: dependencies resolve as Node resolves
//! them, and `vscode` is the loader's to answer.

use hot_core::Profile;

const CONDITIONS: [&str; 4] = ["node", "import", "module-sync", "default"];
const MAIN_FIELDS: [&str; 1] = ["main"];
/// The editor API: VS Code answers it per extension, so it never resolves on disk.
const KEPT: [&str; 1] = ["vscode"];
const ENV_PREFIX: &str = "VITE_";
const MODE: &str = "development";
/// Every file the core would transform itself.
const SCRIPT_SUFFIXES: [&str; 4] = [".ts", ".mts", ".js", ".mjs"];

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

/// `profile` with every script compiled by the host first, which is where its build plugins run.
pub fn compiling_scripts(profile: Profile) -> Profile {
    Profile {
        compiled_suffixes: SCRIPT_SUFFIXES.map(str::to_owned).into(),
        ..profile
    }
}

#[cfg(test)]
mod tests {
    use crate::profile::{compiling_scripts, extension_host};

    #[test]
    fn the_host_compiles_scripts_only_when_asked() {
        assert_eq!(extension_host().compiled_suffixes, Vec::<String>::new());
        let compiled = compiling_scripts(extension_host()).compiled_suffixes;
        assert_eq!(compiled, [".ts", ".mts", ".js", ".mjs"]);
    }
}
