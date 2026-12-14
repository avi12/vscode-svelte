//! How the prebuilt binaries are published, from the one list both languages read.

use serde::Deserialize;

use crate::{Error, Result};

const LIST: &str = include_str!("../../../../src/shared/native/platforms.json");
const WINDOWS: &str = "win32";

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Distribution {
    /// The start of the names of the packages that carry the binaries.
    name_prefix: String,
    /// The folder of a platform package that holds them.
    pub(crate) binary_folder: String,
    pub(crate) binaries: Vec<String>,
    /// The optional Node addons that ride in the same folder, each built from a library crate.
    pub(crate) addons: std::collections::BTreeMap<String, Addon>,
    pub(crate) platforms: Vec<Platform>,
}

#[derive(Debug, Deserialize)]
pub(crate) struct Addon {
    /// The library crate's output name, such as `video_addon`.
    pub(crate) built: String,
    /// The file a package ships it as.
    pub(crate) file: String,
}

#[derive(Debug, Deserialize)]
pub(crate) struct Platform {
    pub(crate) platform: String,
    pub(crate) arch: String,
}

impl Distribution {
    pub(crate) fn read() -> Result<Self> {
        serde_json::from_str(LIST)
            .map_err(|error| Error::Invalid(format!("platforms.json is malformed: {error}")))
    }

    /// The name of the optional package that carries the binaries of one platform.
    pub(crate) fn package_name(&self, platform: &Platform) -> String {
        format!(
            "{}-{}-{}",
            self.name_prefix, platform.platform, platform.arch
        )
    }
}

impl Platform {
    /// The file a library crate builds on this platform.
    pub(crate) fn library_name(&self, built: &str) -> String {
        match self.platform.as_str() {
            WINDOWS => format!("{built}.dll"),
            "darwin" => format!("lib{built}.dylib"),
            _ => format!("lib{built}.so"),
        }
    }

    /// A binary's file name here: Windows names its executables `.exe`.
    pub(crate) fn executable_name(&self, binary: &str) -> String {
        let is_windows = self.platform == WINDOWS;
        if is_windows {
            format!("{binary}.exe")
        } else {
            binary.to_owned()
        }
    }
}
