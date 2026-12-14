//! The steps of the release: the platform packages, the one version, and the `.mjs` files the
//! published command line starts from.

use std::ffi::OsString;
use std::path::Path;
use std::process::ExitCode;

use serde_json::{json, Value};

use crate::distribution::Distribution;
use crate::{pretty_json, read, words, write, Error, Result};

pub(crate) mod bin_modules;

const MANIFEST: &str = "package.json";
const CLEAN_FLAG: &str = "--clean";
const LICENSE: &str = "LICENSE";
const README: &str = "README.md";

/// What one platform package is made from.
#[derive(Debug)]
struct PlatformPackage<'args> {
    /// The repository, whose license the package carries.
    root: &'args Path,
    platform: &'args str,
    arch: &'args str,
    /// The folder of the built binaries.
    binaries: &'args Path,
    output: &'args Path,
    version: &'args str,
}

pub(crate) fn command(folder: &Path, arguments: &[OsString]) -> Result<ExitCode> {
    match words(arguments)?[..] {
        ["platform-package", platform, arch, binaries, output, version] => {
            platform_package(&PlatformPackage {
                root: folder,
                platform,
                arch,
                binaries: &folder.join(binaries),
                output: &folder.join(output),
                version,
            })?;
        }
        ["set-version", version] => set_version(folder, version)?,
        ["bin-modules"] => bin_modules::write_all(folder)?,
        ["bin-modules", CLEAN_FLAG] => bin_modules::remove_all(folder)?,
        _ => return Err(Error::Usage),
    }
    Ok(ExitCode::SUCCESS)
}

/// Makes the optional package that carries one platform's prebuilt binaries, which the release
/// publishes beside the main package.
fn platform_package(package: &PlatformPackage<'_>) -> Result<()> {
    let PlatformPackage {
        root,
        platform,
        arch,
        binaries,
        output,
        version,
    } = *package;
    let distribution = Distribution::read()?;
    let found = distribution
        .platforms
        .iter()
        .find(|known| known.platform == platform && known.arch == arch)
        .ok_or(Error::Usage)?;
    let folder = output.join(&distribution.binary_folder);
    std::fs::create_dir_all(&folder).map_err(Error::file("cannot make", &folder))?;
    for binary in &distribution.binaries {
        let file = found.executable_name(binary);
        let source = binaries.join(&file);
        std::fs::copy(&source, folder.join(&file)).map_err(Error::file("cannot copy", &source))?;
    }
    for addon in distribution.addons.values() {
        let source = binaries.join(found.library_name(&addon.built));
        std::fs::copy(&source, folder.join(&addon.file))
            .map_err(Error::file("cannot copy", &source))?;
    }
    let manifest = json!({
        "name": distribution.package_name(found),
        "version": version,
        "description": format!("The prebuilt vscode-svelte dev servers for {platform}-{arch}"),
        "license": "Apache-2.0",
        "os": [platform],
        "cpu": [arch],
        "files": [distribution.binary_folder],
        "publishConfig": { "access": "public", "provenance": true }
    });
    let license = root.join(LICENSE);
    std::fs::copy(&license, output.join(LICENSE)).map_err(Error::file("cannot copy", &license))?;
    write(
        &output.join(README),
        format!(
            "# {}

The prebuilt dev servers of [vscode-svelte](https://github.com/avi12/vscode-svelte) for {platform}-{arch}.              It is an optional dependency of `vscode-svelte`, which installs the one for your system; install that instead.
",
            distribution.package_name(found)
        ),
    )?;
    write(&output.join(MANIFEST), pretty_json(&manifest)?)
}

/// Gives the package and its optional platform packages one version, which the release takes from
/// the tag.
fn set_version(folder: &Path, version: &str) -> Result<()> {
    let file = folder.join(MANIFEST);
    let unreadable = || {
        Error::Invalid(format!(
            "{} lacks a version or optionalDependencies",
            file.display()
        ))
    };
    let mut manifest: Value =
        serde_json::from_str(&read(&file)?).map_err(|error| Error::Invalid(error.to_string()))?;
    let current = manifest.get_mut("version").ok_or_else(unreadable)?;
    *current = version.into();
    let optional = manifest
        .get_mut("optionalDependencies")
        .and_then(Value::as_object_mut)
        .ok_or_else(unreadable)?;
    for dependency in optional.values_mut() {
        *dependency = version.into();
    }
    write(&file, pretty_json(&manifest)?)
}

#[cfg(test)]
mod tests {
    use crate::distribution::Distribution;
    use crate::release::{platform_package, set_version, PlatformPackage};

    #[test]
    fn a_platform_package_holds_every_binary_and_names_its_platform() {
        let folder = tempfile::tempdir().unwrap();
        for binary in Distribution::read().unwrap().binaries {
            std::fs::write(folder.path().join(format!("{binary}.exe")), "x").unwrap();
        }
        std::fs::write(folder.path().join("video_addon.dll"), "x").unwrap();
        let output = folder.path().join("package");
        std::fs::write(folder.path().join("LICENSE"), "license").unwrap();
        let package = PlatformPackage {
            root: folder.path(),
            platform: "win32",
            arch: "arm64",
            binaries: folder.path(),
            output: &output,
            version: "1.2.3",
        };
        platform_package(&package).unwrap();
        let text = std::fs::read_to_string(output.join("package.json")).unwrap();
        let manifest: serde_json::Value = serde_json::from_str(&text).unwrap();
        assert_eq!(
            manifest.get("name").unwrap(),
            "@vscode-svelte/bin-win32-arm64"
        );
        assert_eq!(manifest.get("version").unwrap(), "1.2.3");
        assert!(output.join("bin/vscode-dev.exe").is_file());
        assert!(output.join("bin/video-addon.node").is_file());
        assert!(output.join("LICENSE").is_file());
        assert!(output.join("README.md").is_file());
        let unknown = PlatformPackage {
            arch: "mips",
            ..package
        };
        assert!(platform_package(&unknown).is_err());
    }

    #[test]
    fn one_version_for_the_package_and_its_platform_packages() {
        let folder = tempfile::tempdir().unwrap();
        let file = folder.path().join("package.json");
        std::fs::write(
            &file,
            r#"{"name":"a","version":"0","optionalDependencies":{"b":"0"},"z":1}"#,
        )
        .unwrap();
        set_version(folder.path(), "2.0.0").unwrap();
        assert_eq!(
            std::fs::read_to_string(file).unwrap(),
            "{\n  \"name\": \"a\",\n  \"version\": \"2.0.0\",\n  \"optionalDependencies\": {\n    \"b\": \"2.0.0\"\n  },\n  \"z\": 1\n}\n"
        );
    }
}
