//! What the generated tables hold.

use schemars::JsonSchema;
use serde::{Deserialize, Serialize};

/// What a member of the `vscode` module is.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Kind {
    Function,
    Event,
    Value,
    Class,
    Enum,
    Interface,
    Type,
}

impl Kind {
    /// The file a top-level kind is generated into; a namespace member has none.
    pub(crate) const fn top_level_stem(self) -> Option<&'static str> {
        match self {
            Self::Class => Some("classes"),
            Self::Enum => Some("enums"),
            Self::Interface => Some("interfaces"),
            Self::Type => Some("types"),
            Self::Function | Self::Event | Self::Value => None,
        }
    }
}

/// The one exposure rule of a member; precedence is web API, then `chrome.*`, then `vscode` as is.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Decision {
    Web,
    Chrome,
    Vscode,
}

/// A row of the decision table, `src/shared/api/decisions.json`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct DecisionEntry {
    pub(crate) decision: Decision,
    /// The parity table row it comes from, such as `web-3` or `chrome-6`.
    pub(crate) parity: String,
    /// The result is a live object that crosses the bridge as an opaque handle.
    #[serde(rename = "handle", default, skip_serializing_if = "std::ops::Not::not")]
    pub(crate) is_handle: bool,
}

/// A member as the declaration files give it; `namespace` is empty at the top level.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Declared {
    pub(crate) namespace: String,
    pub(crate) name: String,
    pub(crate) kind: Kind,
}

impl Declared {
    /// The path the decision table names the member by.
    pub(crate) fn path(&self) -> String {
        if self.namespace.is_empty() {
            return self.name.clone();
        }
        format!("{}.{}", self.namespace, self.name)
    }
}

/// A member with its rule, as a generated table row.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct Member {
    pub(crate) name: String,
    pub(crate) kind: Kind,
    pub(crate) decision: Decision,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) parity: Option<String>,
    #[serde(rename = "handle", default, skip_serializing_if = "std::ops::Not::not")]
    pub(crate) is_handle: bool,
    /// The proposal that declares it, when no stable declaration does.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) proposal: Option<String>,
}

/// The members of one namespace of `vscode` (`window`), or of its top level (`vscode`: classes,
/// enums, interfaces, types): what a generated table file holds.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct NamespaceTable {
    pub(crate) namespace: String,
    pub(crate) members: Vec<Member>,
}

/// The shapes the TypeScript side imports; the schema derived from this is what `types.generated.ts`
/// is emitted from.
#[derive(Debug, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct ApiModel {
    pub(crate) decision_entry: DecisionEntry,
    pub(crate) member: Member,
    pub(crate) namespace_table: NamespaceTable,
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeMap;

    use crate::model::{Decision, DecisionEntry, Kind, Member};

    #[test]
    fn a_decision_table_round_trips() {
        let table = BTreeMap::from([(
            "window.showSaveDialog".to_owned(),
            DecisionEntry {
                decision: Decision::Web,
                parity: "web-5".into(),
                is_handle: true,
            },
        )]);
        let text = serde_json::to_string(&table).unwrap();
        assert_eq!(
            serde_json::from_str::<BTreeMap<String, DecisionEntry>>(&text).unwrap(),
            table
        );
    }

    #[test]
    fn an_unknown_field_or_decision_is_rejected() {
        let field = r#"{"decision":"web","parity":"web-1","extra":1}"#;
        assert!(serde_json::from_str::<DecisionEntry>(field).is_err());
        let value = r#"{"decision":"both","parity":"web-1"}"#;
        assert!(serde_json::from_str::<DecisionEntry>(value).is_err());
    }

    #[test]
    fn a_member_round_trips_and_leaves_out_what_it_lacks() {
        let member = Member {
            name: "run".into(),
            kind: Kind::Function,
            decision: Decision::Vscode,
            parity: None,
            is_handle: false,
            proposal: Some("demo".into()),
        };
        let text = serde_json::to_string(&member).unwrap();
        assert_eq!(
            text,
            r#"{"name":"run","kind":"function","decision":"vscode","proposal":"demo"}"#
        );
        assert_eq!(serde_json::from_str::<Member>(&text).unwrap(), member);
    }
}
