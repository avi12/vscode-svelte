//! How the prebuilt binaries are published, from the one list both languages read.

use serde::Deserialize;

use crate::{Error, Result};

const LIST: &str = include_str!("../../../../src/shared/native/platforms.json");
const WINDOWS: &str = "win32";

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Distribution {
    /// The scope of the packages that carry the binaries.
    scope: String,
    /// The folder of a platform package that holds them.
    pub(crate) binary_folder: String,
    pub(crate) binaries: Vec<String>,
    pub(crate) platforms: Vec<Platform>,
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
        format!("{}/bin-{}-{}", self.scope, platform.platform, platform.arch)
    }
}

impl Platform {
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
