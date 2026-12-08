//! The names of the manifest and of files that more than one module reads by.

/// The keys of an extension's manifest, and of its contributions' entries.
pub(crate) mod key {
    pub(crate) const ACTIVATION_EVENTS: &str = "activationEvents";
    pub(crate) const API_PROPOSALS: &str = "enabledApiProposals";
    pub(crate) const CAPABILITIES: &str = "capabilities";
    pub(crate) const CONTRIBUTES: &str = "contributes";
    pub(crate) const DISPLAY_NAME: &str = "displayName";
    pub(crate) const ENTRY_ID: &str = "id";
    pub(crate) const ICON: &str = "icon";
    pub(crate) const MAIN: &str = "main";
    /// What VS Code adds to an installed manifest.
    pub(crate) const METADATA: &str = "__metadata";
    pub(crate) const NAME: &str = "name";
    pub(crate) const PATH: &str = "path";
    pub(crate) const PUBLISHER: &str = "publisher";
    pub(crate) const VERSION: &str = "version";
}

pub(crate) const TYPESCRIPT_EXTENSION: &str = "ts";
pub(crate) const COMMON_JS_EXTENSION: &str = "cjs";
/// What the manifest's translation files are named like: `package.nls.<locale>.json`.
pub(crate) const TRANSLATION_PREFIX: &str = "package.nls";
pub(crate) const GIT_FOLDER: &str = ".git";
