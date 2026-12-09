//! The companions that hold nothing of the extension's, only there to make VS Code do something.

use serde_json::{json, Map, Value};

use crate::install::companions::source::{Companion, Source, CONFIGURATION_DEFAULTS};
use crate::install::companions::split::Part;
use crate::support::contributions::ContributionKind;
use crate::support::error::Result;

/// What the name of a view container's keepalive part begins with.
const KEEPALIVE_PART: &str = "keepalive-";
/// What the id of a keepalive's view begins with.
const KEEPALIVE_VIEW: &str = "vscodeSvelte.keepAlive";
/// The part that makes VS Code apply the color theme again, which a new color needs.
const RESTYLE_PART: &str = "restyle";
/// The scope of the color customizations that part contributes: the name of no theme.
const NO_THEME: &str = "[vscode-svelte-restyle]";
/// The color, of no use, that makes each set of colors a customization of its own.
const RESTYLE_COLOR: &str = "vscodeSvelte";
const COLOR_CUSTOMIZATIONS: &str = "workbench.colorCustomizations";

impl Source<'_> {
    /// The companion that keeps `container` from being empty while its last view is swapped: VS
    /// Code closes a container with no view, and a view cannot be added while its old one is
    /// still there. The loader adds it for that moment only.
    pub(in crate::install::companions) fn keepalive(&self, container: &str) -> Result<Companion> {
        let view = json!({ "id": format!("{KEEPALIVE_VIEW}.{container}"), "name": "Updating" });
        let mut places = Map::new();
        places.insert(container.to_owned(), Value::Array(vec![view]));
        let mut contributes = Map::new();
        contributes.insert(
            ContributionKind::Views.key().to_owned(),
            Value::Object(places),
        );
        self.write(Part {
            name: format!("{KEEPALIVE_PART}{container}"),
            contributes,
        })
    }

    /// The part that has VS Code apply the color theme again, new for each set of colors.
    pub(in crate::install::companions) fn restyle(&self, colors: &Companion) -> Result<Companion> {
        let revision = colors.id.clone();
        let mut contributes = Map::new();
        contributes.insert(
            CONFIGURATION_DEFAULTS.into(),
            json!({ COLOR_CUSTOMIZATIONS: { NO_THEME: { RESTYLE_COLOR: revision } } }),
        );
        let part = Part {
            name: RESTYLE_PART.to_owned(),
            contributes,
        };
        let companion = self.write(part)?;
        Ok(Companion {
            is_after_others: true,
            ..companion
        })
    }
}
