//! The fields of a request, each checked as it is read. Their errors never repeat the value, which
//! may be a secret.

use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use bytes::Bytes;
use reqwest::header::{HeaderName, HeaderValue};
use reqwest::{Method, Url};
use serde::{Deserialize, Serialize};

/// A request's number, unique on its pipe.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[cfg_attr(test, derive(schemars::JsonSchema))]
pub(crate) struct RequestId(pub(crate) u64);

#[derive(Debug, thiserror::Error)]
pub(crate) enum Invalid {
    #[error("not an HTTP method")]
    Method,
    #[error("not an http or https URL")]
    Url,
    #[error("not an HTTP header")]
    Header,
    #[error("not base64")]
    Base64,
}

#[derive(Deserialize)]
#[serde(try_from = "String")]
#[cfg_attr(test, derive(schemars::JsonSchema), schemars(with = "String"))]
pub(crate) struct HttpMethod(pub(crate) Method);

impl TryFrom<String> for HttpMethod {
    type Error = Invalid;

    fn try_from(text: String) -> Result<Self, Invalid> {
        Method::from_bytes(text.as_bytes())
            .map(Self)
            .map_err(|_| Invalid::Method)
    }
}

#[derive(Deserialize)]
#[serde(try_from = "String")]
#[cfg_attr(test, derive(schemars::JsonSchema), schemars(with = "String"))]
pub(crate) struct HttpUrl(pub(crate) Url);

impl TryFrom<String> for HttpUrl {
    type Error = Invalid;

    fn try_from(text: String) -> Result<Self, Invalid> {
        Url::parse(&text)
            .ok()
            .filter(|url| matches!(url.scheme(), "http" | "https"))
            .map(Self)
            .ok_or(Invalid::Url)
    }
}

#[derive(Deserialize)]
#[serde(try_from = "(String, String)")]
#[cfg_attr(
    test,
    derive(schemars::JsonSchema),
    schemars(with = "(String, String)")
)]
pub(crate) struct Header {
    pub(crate) name: HeaderName,
    pub(crate) value: HeaderValue,
}

impl TryFrom<(String, String)> for Header {
    type Error = Invalid;

    fn try_from((name, value): (String, String)) -> Result<Self, Invalid> {
        // A header's value is a byte string, which JavaScript holds as Latin-1
        let bytes: Vec<u8> = value
            .chars()
            .map(u8::try_from)
            .collect::<Result<_, _>>()
            .map_err(|_| Invalid::Header)?;
        let mut value = HeaderValue::from_bytes(&bytes).map_err(|_| Invalid::Header)?;
        value.set_sensitive(true);
        Ok(Self {
            name: HeaderName::from_bytes(name.as_bytes()).map_err(|_| Invalid::Header)?,
            value,
        })
    }
}

#[derive(Deserialize)]
#[serde(try_from = "String")]
#[cfg_attr(test, derive(schemars::JsonSchema), schemars(with = "String"))]
pub(crate) struct Base64Body(pub(crate) Bytes);

impl TryFrom<String> for Base64Body {
    type Error = Invalid;

    fn try_from(text: String) -> Result<Self, Invalid> {
        STANDARD
            .decode(text)
            .map(|bytes| Self(bytes.into()))
            .map_err(|_| Invalid::Base64)
    }
}
