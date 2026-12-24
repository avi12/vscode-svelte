//! The shapes of what the entrypoints declare, and of the parts of a manifest it is written into.

use std::collections::HashSet;

use indexmap::IndexMap;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use crate::error::{Error, Result};
use crate::manifest::identity::Identity;

/// The manifest's key for what was written from the entrypoints.
pub(super) const RECORD_KEY: &str = "vscodeSvelte";

/// One contributed entry, with every field it has.
pub(crate) type Entry = Map<String, Value>;

/// Lists of entries by where they go, as `views`, `viewsContainers` and `menus` hold them.
pub(crate) type Placed = IndexMap<String, Vec<Entry>>;

/// What the entrypoints declare.
#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub(crate) struct Declarations {
    pub(crate) commands: Vec<Entry>,
    pub(crate) keybindings: Vec<Entry>,
    /// By the setting's full name, its JSON schema.
    pub(crate) settings: Entry,
    pub(crate) views: Placed,
    pub(crate) views_containers: Placed,
    pub(crate) menus: Placed,
    pub(crate) typescript_server_plugins: Vec<Entry>,
    pub(crate) custom_editors: Vec<Entry>,
    pub(crate) notebooks: Vec<Entry>,
    pub(crate) activation_events: Vec<String>,
}

impl Declarations {
    /// Fails when two entrypoints place the same command at the same spot.
    pub(super) fn ensure_unique_menus(&self) -> Result<()> {
        let mut names = Identity::Menu.names(&self.menus).into_iter();
        let mut seen = HashSet::new();
        names
            .find(|name| !seen.insert(name.clone()))
            .map_or(Ok(()), |name| Err(Error::RepeatedMenuEntry(name)))
    }
}

/// What the manifest records as written, by contribution.
#[derive(Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub(super) struct Record {
    pub(super) commands: Vec<String>,
    pub(super) command_icons: Vec<String>,
    pub(super) keybindings: Vec<String>,
    pub(super) settings: Vec<String>,
    pub(super) views: Vec<String>,
    pub(super) views_containers: Vec<String>,
    pub(super) menus: Vec<String>,
    pub(super) typescript_server_plugins: Vec<String>,
    pub(super) custom_editors: Vec<String>,
    pub(super) notebooks: Vec<String>,
    pub(super) activation_events: Vec<String>,
}

/// The parts of a manifest the declarations are merged with.
#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub(super) struct Manifest {
    pub(super) display_name: Option<String>,
    pub(super) name: Option<String>,
    pub(super) activation_events: Option<Vec<String>>,
    pub(super) contributes: Option<Contributes>,
    #[serde(rename = "vscodeSvelte")]
    pub(super) written: Record,
}

/// The parts of `contributes` that are merged.
#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub(super) struct Contributes {
    pub(super) commands: Option<Vec<Entry>>,
    pub(super) keybindings: Option<Vec<Entry>>,
    pub(super) views: Option<Placed>,
    pub(super) views_containers: Option<Placed>,
    pub(super) menus: Option<Placed>,
    #[serde(rename = "typescriptServerPlugins")]
    pub(super) typescript_server_plugins: Option<Vec<Entry>>,
    pub(super) custom_editors: Option<Vec<Entry>>,
    pub(super) notebooks: Option<Vec<Entry>>,
    pub(super) configuration: Option<Configuration>,
}

/// `contributes.configuration`: one block of settings, or a list of them.
#[derive(Debug, Deserialize)]
#[serde(untagged)]
pub(super) enum Configuration {
    One(Block),
    Many(Vec<Block>),
}

/// The settings of a block, by their ids.
const PROPERTIES: &str = "properties";

/// One block of settings.
#[derive(Debug, Default, Deserialize)]
#[serde(try_from = "Entry")]
pub(super) struct Block {
    pub(super) properties: Entry,
    pub(super) rest: Entry,
    /// How many fields the manifest writes before `properties`: a build that moved one would change
    /// a file that somebody else wrote.
    place: usize,
}

impl Block {
    /// A block whose settings, none so far, come after its other fields.
    pub(super) fn without_settings(rest: Entry) -> Self {
        Self {
            properties: Entry::new(),
            place: rest.len(),
            rest,
        }
    }

    /// The block as the manifest writes it.
    pub(super) fn into_value(self) -> Value {
        let mut fields = self.rest;
        fields.shift_insert(
            self.place,
            PROPERTIES.to_owned(),
            Value::Object(self.properties),
        );
        Value::Object(fields)
    }
}

impl TryFrom<Entry> for Block {
    type Error = String;

    fn try_from(mut rest: Entry) -> std::result::Result<Self, Self::Error> {
        let place = rest.keys().position(|name| name == PROPERTIES);
        let properties = match rest.shift_remove(PROPERTIES) {
            None => Entry::new(),
            Some(Value::Object(properties)) => properties,
            Some(_) => return Err(format!("`{PROPERTIES}` must be an object")),
        };
        Ok(Self {
            properties,
            place: place.unwrap_or(rest.len()),
            rest,
        })
    }
}
