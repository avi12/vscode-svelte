//! Paths as Node's `path.resolve` and a manifest's URI paths take them.

use std::ffi::OsStr;
use std::path::{Component, Path};

/// The parts of the path of `path`'s `file:` URI: a drive is a folder under the root.
fn uri_parts(path: &Path) -> Vec<&OsStr> {
    path.components()
        .filter_map(|part| match part {
            Component::Prefix(prefix) => Some(prefix.as_os_str()),
            Component::Normal(name) => Some(name),
            Component::RootDir | Component::CurDir | Component::ParentDir => None,
        })
        .collect()
}

/// The path from `folder` to `file`, both normalized and absolute, as a manifest takes it: VS Code
/// appends a theme's path to the folder's URI, even an absolute one, so another drive is reached too.
pub(super) fn uri_relative(folder: &Path, file: &Path) -> String {
    let from = uri_parts(folder);
    let to = uri_parts(file);
    let common = from
        .iter()
        .zip(&to)
        .take_while(|(one, other)| one == other)
        .count();
    let ups = from.len().saturating_sub(common);
    let down = to.iter().skip(common).map(|part| part.to_string_lossy());
    std::iter::repeat_n("..".into(), ups)
        .chain(down)
        .collect::<Vec<_>>()
        .join("/")
}

#[cfg(test)]
mod tests {
    use std::path::Path;

    use vscode_sources::normalize;

    use crate::install::companions::uri::uri_relative;

    #[test]
    fn resolves_dots_and_walks_between_folders() {
        let base = if cfg!(windows) { "C:/x" } else { "/x" };
        let folder = normalize(&Path::new(base).join("extensions/me.sample-1.0.0"));
        let file = normalize(&Path::new(base).join("project/./themes/../themes/night.json"));
        assert_eq!(
            uri_relative(&folder, &file),
            "../../project/themes/night.json"
        );
        assert_eq!(uri_relative(&folder, &folder), "");
    }
}
