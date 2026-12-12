//! A command's palette entry, shortcut and menu placements.

use indexmap::IndexMap;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::declared::vocabulary::{ensure_member, Vocabulary};
use crate::declared::{entry_of, parse, PlacedList};
use crate::error::{Error, Result};
use crate::manifest::model::Entry;

/// A path or `$(codicon)`, or a path for each theme kind.
#[derive(Debug, Deserialize, Serialize)]
#[serde(untagged)]
enum Icon {
    One(String),
    Themed { light: String, dark: String },
}

/// A shortcut for each platform it differs on.
#[derive(Debug, Deserialize, Serialize)]
struct Keys {
    key: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    mac: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    linux: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    win: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    when: Option<String>,
}

/// A shortcut as the key alone, or in full.
#[derive(Debug, Deserialize)]
#[serde(untagged)]
enum Keybinding {
    Key(String),
    Full(Keys),
}

/// Where in a menu a command shows.
#[derive(Debug, Deserialize, Serialize)]
struct Placement {
    #[serde(skip_serializing_if = "Option::is_none")]
    when: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    group: Option<String>,
}

/// One placement or several.
#[derive(Debug, Deserialize)]
#[serde(untagged)]
enum Placements {
    // Before `One`: a struct also reads from a list
    Many(Vec<Placement>),
    One(Placement),
}

/// What a command declares.
#[derive(Debug, Deserialize)]
struct Declaration {
    command: String,
    title: Option<String>,
    category: Option<String>,
    icon: Option<Icon>,
    keybinding: Option<Keybinding>,
    #[serde(default)]
    menus: IndexMap<String, Placements>,
}

/// The palette entry of a command.
#[derive(Debug, Serialize)]
struct Palette<'a> {
    command: &'a str,
    title: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    category: Option<&'a str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    icon: Option<&'a Icon>,
}

/// A command with what it adds to a shortcut or a menu entry.
#[derive(Debug, Serialize)]
struct Attached<'a, T: Serialize> {
    command: &'a str,
    #[serde(flatten)]
    rest: T,
}

/// What one command contributes.
#[derive(Debug, Default)]
pub(super) struct Declared {
    pub(super) command: Option<Entry>,
    pub(super) keybinding: Option<Entry>,
    pub(super) menus: PlacedList,
}

/// What a command definition declares of the palette, shortcuts and menus.
pub(super) fn declare(vocabulary: &Vocabulary, definition: &Value) -> Result<Declared> {
    let Declaration {
        command,
        title,
        category,
        icon,
        keybinding,
        menus,
    } = parse(&vocabulary.kinds.command, definition)?;
    let is_icon_alone = title.is_none() && icon.is_some();
    if is_icon_alone {
        return Err(Error::IconWithoutTitle(command));
    }
    let palette = title
        .as_deref()
        .map(|title| {
            entry_of(&Palette {
                command: &command,
                title,
                category: category.as_deref(),
                icon: icon.as_ref(),
            })
        })
        .transpose()?;
    let keys = keybinding.map(|keybinding| match keybinding {
        Keybinding::Key(key) => Keys {
            key,
            mac: None,
            linux: None,
            win: None,
            when: None,
        },
        Keybinding::Full(keys) => keys,
    });
    let shortcut = keys
        .map(|rest| {
            entry_of(&Attached {
                command: &command,
                rest,
            })
        })
        .transpose()?;
    let mut placed = PlacedList::new();
    for (place, placements) in menus {
        ensure_member("menu", &vocabulary.menus, &place)?;
        let list = match placements {
            Placements::One(one) => vec![one],
            Placements::Many(many) => many,
        };
        for rest in list {
            let entry = entry_of(&Attached {
                command: &command,
                rest,
            })?;
            placed.push((place.clone(), entry));
        }
    }
    Ok(Declared {
        command: palette,
        keybinding: shortcut,
        menus: placed,
    })
}
