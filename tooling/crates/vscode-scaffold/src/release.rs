//! The steps of the release: the per-platform binaries, the one version, and the `.mjs` files that
//! Node loads from the published package by itself.

use std::ffi::OsString;
use std::path::Path;
use std::process::ExitCode;

use serde_json::Value;

use crate::distribution::Distribution;
use crate::release::bin_modules::Spelling;
use crate::{pretty_json, read, words, write, Error, Result};

pub(crate) mod bin_modules;

const MANIFEST: &str = "package.json";
const CLEAN_FLAG: &str = "--clean";

/// What one platform's asset is made from.
#[derive(Debug, Clone, Copy)]
struct Stage<'args> {
    platform: &'args str,
    arch: &'args str,
    /// The folder of the built binaries.
    binaries: &'args Path,
    /// The folder they are gathered into.
    output: &'args Path,
}

pub(crate) fn command(folder: &Path, arguments: &[OsString]) -> Result<ExitCode> {
    match words(arguments)?[..] {
        ["stage-binaries", platform, arch, binaries, output] => {
            stage_binaries(&Stage {
                platform,
                arch,
                binaries: &folder.join(binaries),
                output: &folder.join(output),
            })?;
        }
        ["set-version", version] => set_version(folder, version)?,
        ["bin-modules"] => {
            bin_modules::write_all(folder)?;
            bin_modules::point_exports(&folder.join(MANIFEST), Spelling::Module)?;
        }
        ["bin-modules", CLEAN_FLAG] => {
            bin_modules::point_exports(&folder.join(MANIFEST), Spelling::TypeScript)?;
            bin_modules::remove_all(folder)?;
        }
        _ => return Err(Error::Usage),
    }
    Ok(ExitCode::SUCCESS)
}

/// Gathers one platform's prebuilt binaries and addons into one flat folder, which the release packs into the
/// `vscode-svelte-<platform>-<arch>-<version>.tgz` asset its install script downloads.
fn stage_binaries(stage: &Stage<'_>) -> Result<()> {
    let Stage {
        platform,
        arch,
        binaries,
        output,
    } = *stage;
    let distribution = Distribution::read()?;
    let found = distribution
        .platforms
        .iter()
        .find(|known| known.platform == platform && known.arch == arch)
        .ok_or(Error::Usage)?;
    std::fs::create_dir_all(output).map_err(Error::file("cannot make", output))?;
    for binary in &distribution.binaries {
        let file = found.executable_name(binary);
        let source = binaries.join(&file);
        std::fs::copy(&source, output.join(&file)).map_err(Error::file("cannot copy", &source))?;
    }
    for addon in distribution.addons.values() {
        let source = binaries.join(found.library_name(&addon.built));
        std::fs::copy(&source, output.join(&addon.file))
            .map_err(Error::file("cannot copy", &source))?;
    }
    Ok(())
}

/// Gives the package its version, which the release takes from the tag.
fn set_version(folder: &Path, version: &str) -> Result<()> {
    let file = folder.join(MANIFEST);
    let mut manifest: Value =
        serde_json::from_str(&read(&file)?).map_err(|error| Error::Invalid(error.to_string()))?;
    let current = manifest
        .get_mut("version")
        .ok_or_else(|| Error::Invalid(format!("{} lacks a version", file.display())))?;
    *current = version.into();
    write(&file, pretty_json(&manifest)?)
}

#[cfg(test)]
mod tests {
    use crate::distribution::Distribution;
    use crate::release::{set_version, stage_binaries, Stage};

    #[test]
    fn a_stage_holds_every_binary_and_addon_flat() {
        let folder = tempfile::tempdir().unwrap();
        for binary in Distribution::read().unwrap().binaries {
            std::fs::write(folder.path().join(format!("{binary}.exe")), "x").unwrap();
        }
        std::fs::write(folder.path().join("video_addon.dll"), "x").unwrap();
        let output = folder.path().join("stage");
        let stage = Stage {
            platform: "win32",
            arch: "arm64",
            binaries: folder.path(),
            output: &output,
        };
        stage_binaries(&stage).unwrap();
        assert!(output.join("vscode-dev.exe").is_file());
        assert!(output.join("video-addon.node").is_file());
        let unknown = Stage {
            arch: "mips",
            ..stage
        };
        assert!(stage_binaries(&unknown).is_err());
    }

    #[test]
    fn the_version_is_set_and_the_rest_kept() {
        let folder = tempfile::tempdir().unwrap();
        let file = folder.path().join("package.json");
        std::fs::write(&file, r#"{"name":"a","version":"0","z":1}"#).unwrap();
        set_version(folder.path(), "2.0.0").unwrap();
        assert_eq!(
            std::fs::read_to_string(file).unwrap(),
            "{\n  \"name\": \"a\",\n  \"version\": \"2.0.0\",\n  \"z\": 1\n}\n"
        );
    }
}
