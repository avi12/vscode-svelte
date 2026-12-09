//! Hands the binary the protocol version the loader speaks, which `protocol.ts` alone defines.

use std::path::Path;

const SOURCE: &str = "../../../src/runtime/native/server/protocol.ts";
const DEFINITION: &str = "export const PROTOCOL_VERSION = ";

fn main() -> Result<(), String> {
    println!("cargo::rerun-if-changed={SOURCE}");
    let file = Path::new(env!("CARGO_MANIFEST_DIR")).join(SOURCE);
    let source = std::fs::read_to_string(&file)
        .map_err(|error| format!("cannot read {}: {error}", file.display()))?;
    let version = source
        .lines()
        .find_map(|line| line.strip_prefix(DEFINITION))
        .and_then(|rest| rest.trim_end().strip_suffix(';'))
        .ok_or_else(|| format!("{} defines no PROTOCOL_VERSION", file.display()))?;
    println!("cargo::rustc-env=VSCODE_HOT_PROTOCOL={version}");
    Ok(())
}
