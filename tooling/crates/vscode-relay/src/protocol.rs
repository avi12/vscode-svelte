//! The messages on the pipe, one JSON object per line, tagged by their kind:
//! `{"request":{...}}`.

use std::sync::Arc;

use serde::{Deserialize, Serialize};

pub(crate) use self::values::{Base64Body, Header, HttpMethod, HttpUrl, RequestId};

mod values;

#[cfg(test)]
mod contract;

/// What the loader asks.
#[cfg_attr(test, derive(schemars::JsonSchema))]
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) enum Command {
    /// Send a request, or take over the response of one an earlier generation sent.
    Request(Box<Request>),
    /// Stop reading a response.
    Abort(Abort),
    /// The running code consumed a response, which is not kept any further.
    Delivered(Delivered),
    /// The reader consumed bytes, so that many more may be sent.
    Pull(Pull),
}

/// One request of the host modules. It has no `Debug`, which could print a secret.
#[cfg_attr(test, derive(schemars::JsonSchema))]
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Request {
    pub(crate) id: RequestId,
    /// The generation of the code that asks; a later one has a greater number.
    pub(crate) generation: u64,
    /// The entrypoint the code serves; requests of different ones are never shared.
    pub(crate) scope: Option<Arc<str>>,
    pub(crate) method: HttpMethod,
    pub(crate) url: HttpUrl,
    pub(crate) headers: Vec<Header>,
    pub(crate) body: Option<Base64Body>,
    pub(crate) identity: Option<IdentityOverride>,
    #[serde(default)]
    pub(crate) route: Route,
}

/// Which way a request goes out, as the loader read it from VS Code's settings. It has no `Debug`,
/// which could print a proxy's password.
#[cfg_attr(test, derive(schemars::JsonSchema))]
#[derive(Clone, Default, PartialEq, Eq, Hash, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) enum Route {
    /// Through no proxy.
    Direct,
    /// Through the proxy the environment or the operating system names, if any.
    #[default]
    System,
    /// Through this proxy.
    Through {
        url: String,
        /// The `Proxy-Authorization` header.
        authorization: Option<String>,
    },
}

/// What a caller says identifies a request, where its parts do not.
#[cfg_attr(test, derive(schemars::JsonSchema))]
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct IdentityOverride {
    /// Stands for the path, the query, the headers and the body.
    pub(crate) key: Option<String>,
    /// Stands for the credentials: who asks.
    pub(crate) principal: Option<String>,
}

#[cfg_attr(test, derive(schemars::JsonSchema))]
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Abort {
    pub(crate) id: RequestId,
    pub(crate) upstream: OnAbort,
}

/// What becomes of the request an abort stops reading.
#[cfg_attr(test, derive(schemars::JsonSchema))]
#[derive(Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum OnAbort {
    /// It ends, unless another reads it too.
    Cancel,
    /// It goes on for a later generation to take over.
    Keep,
}

/// Why a request got no whole response.
#[derive(Debug, PartialEq, Eq, thiserror::Error)]
pub(crate) enum Failure {
    /// What the connection reported, without the URL.
    #[error("{0}")]
    Upstream(String),
    #[error(
        "the response is over the relay's limit and the newer code that asked for it reads it"
    )]
    TakenOver,
    #[error("the response was left unread too long")]
    Stalled,
}

/// The kind of a `Failure`, which the wire carries beside the message.
#[cfg_attr(test, derive(schemars::JsonSchema))]
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum Reason {
    /// The connection failed.
    Upstream,
    /// A newer generation reads the response.
    TakenOver,
    /// The response sat unread too long.
    Stalled,
}

impl Failure {
    /// The kind the wire names.
    pub(crate) fn reason(&self) -> Reason {
        match self {
            Self::Upstream(_) => Reason::Upstream,
            Self::TakenOver => Reason::TakenOver,
            Self::Stalled => Reason::Stalled,
        }
    }
}

#[cfg_attr(test, derive(schemars::JsonSchema))]
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Delivered {
    pub(crate) id: RequestId,
}

#[cfg_attr(test, derive(schemars::JsonSchema))]
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Pull {
    pub(crate) id: RequestId,
    pub(crate) bytes: u32,
}

/// The status line and headers of a response.
#[cfg_attr(test, derive(schemars::JsonSchema))]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Head {
    pub(crate) status: u16,
    pub(crate) status_text: String,
    /// Where the redirects ended.
    pub(crate) url: String,
    #[serde(rename = "redirected")]
    pub(crate) is_redirected: bool,
    /// Each value's bytes as Latin-1, as `fetch` reads them.
    pub(crate) headers: Vec<(String, String)>,
}

/// What the relay answers.
#[cfg_attr(test, derive(schemars::JsonSchema))]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum Event {
    Head {
        id: RequestId,
        #[serde(flatten)]
        head: Arc<Head>,
    },
    Chunk {
        id: RequestId,
        /// Base64.
        data: String,
    },
    End {
        id: RequestId,
    },
    Error {
        id: RequestId,
        message: String,
        /// Why, when a `Failure` is the cause; a refused line names none.
        #[serde(skip_serializing_if = "Option::is_none")]
        reason: Option<Reason>,
    },
}

/// A line that is no command: the request it names, if it names one, and the field at fault.
pub(crate) struct Refused {
    pub(crate) id: Option<RequestId>,
    pub(crate) message: String,
}

/// The id of a command that did not parse.
fn id_of(line: &str) -> Option<RequestId> {
    let value: serde_json::Value = serde_json::from_str(line).ok()?;
    let id = value.as_object()?.values().next()?.get("id")?;
    RequestId::deserialize(id).ok()
}

/// The command a line holds.
pub(crate) fn parse(line: &str) -> Result<Command, Refused> {
    let mut deserializer = serde_json::Deserializer::from_str(line);
    serde_path_to_error::deserialize(&mut deserializer).map_err(|error| Refused {
        id: id_of(line),
        message: format!("at {}: {}", error.path(), error.inner()),
    })
}

#[cfg(test)]
mod tests {
    use crate::protocol::{parse, RequestId};

    #[test]
    fn names_the_field_at_fault_and_the_request() {
        let line =
            r#"{"request":{"id":7,"generation":1,"method":"GET","url":"file:///a","headers":[]}}"#;
        let refused = parse(line).err().unwrap();
        assert_eq!(refused.id, Some(RequestId(7)));
        assert!(
            refused.message.starts_with("at request.url:"),
            "{}",
            refused.message
        );
        assert!(!refused.message.contains("file:///a"));
    }
}
