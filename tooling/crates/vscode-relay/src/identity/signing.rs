//! The parts of a request that signing it changes. A signature is only left out when something else
//! still names who signed: otherwise it may be all that tells two users apart.

use std::borrow::Cow;

use reqwest::header::{AUTHORIZATION, CONTENT_TYPE};
use reqwest::Url;

use crate::protocol::Header;

/// Headers that name the time or trace of one sending, never what is asked.
const ALWAYS_VOLATILE_HEADERS: [&str; 9] = [
    "date",
    "x-amz-date",
    "x-goog-date",
    "x-ms-date",
    "traceparent",
    "tracestate",
    "x-amzn-trace-id",
    "amz-sdk-invocation-id",
    "amz-sdk-request",
];
const SIGNATURE_HEADERS: [&str; 4] = ["signature", "x-signature", "x-hmac-signature", "x-sig"];
/// Left out of a signed request only.
const TIMING_HEADERS: [&str; 7] = [
    "nonce",
    "timestamp",
    "x-nonce",
    "x-timestamp",
    "x-request-nonce",
    "x-request-timestamp",
    "x-signature-timestamp",
];
/// Headers that hold credentials, which a caller's principal stands for.
const CREDENTIAL_HEADERS: [&str; 9] = [
    "authorization",
    "proxy-authorization",
    "cookie",
    "api-key",
    "x-api-key",
    "x-auth-token",
    "x-goog-api-key",
    "x-mbx-apikey",
    "x-amz-security-token",
];
/// Headers that tell one user from another. An API key does not: one may serve a whole application.
const USER_HEADERS: [&str; 3] = ["authorization", "cookie", "x-amz-security-token"];
const SIGNATURE_PARAMETERS: [&str; 4] = ["x-amz-signature", "x-goog-signature", "signature", "sig"];
/// Left out of a signed URL only.
const TIMING_PARAMETERS: [&str; 6] = [
    "x-amz-date",
    "x-amz-expires",
    "x-goog-date",
    "x-goog-expires",
    "nonce",
    "timestamp",
];
/// A scope such as `AKID/20260101/region/service/aws4_request`, whose date is its second part.
const SCOPED_PARAMETERS: [&str; 2] = ["x-amz-credential", "x-goog-credential"];
/// Query parameters that hold credentials, which a caller's principal stands for.
const CREDENTIAL_PARAMETERS: [&str; 9] = [
    "awsaccesskeyid",
    "googleaccessid",
    "oauth_token",
    "access_token",
    "key-pair-id",
    "api_key",
    "apikey",
    "access_key",
    "accesskeyid",
];
/// Query parameters of an AWS, Google or OAuth identity, besides the scoped ones.
const USER_PARAMETERS: [&str; 4] = [
    "awsaccesskeyid",
    "googleaccessid",
    "oauth_token",
    "access_token",
];
/// Where a credential scope, split at its slashes, holds its date.
const SCOPE_DATE_PART: usize = 1;
const OAUTH_1_VOLATILE: [&str; 3] = ["oauth_nonce", "oauth_timestamp", "oauth_signature"];
const BOUNDARY_PARAMETER: &str = "boundary=";
const MULTIPART: &str = "multipart/";
const OAUTH_1_TOKEN: &str = "oauth_token=";
/// The parts of an AWS Signature Version 4 `Authorization` that change per signing.
const SIG_V4_CREDENTIAL: &str = "Credential=";
const SIG_V4_SIGNATURE: &str = "Signature=";

fn is_among(names: &[&str], name: &str) -> bool {
    names.iter().any(|found| found.eq_ignore_ascii_case(name))
}

/// Whether the header says who asks.
pub(super) fn is_credential(name: &str) -> bool {
    is_among(&CREDENTIAL_HEADERS, name)
}

/// The boundary of a multipart request.
pub(super) fn multipart_boundary(headers: &[Header]) -> Option<&[u8]> {
    let found = headers.iter().find(|header| header.name == CONTENT_TYPE)?;
    let text = std::str::from_utf8(found.value.as_bytes()).ok()?;
    let (kind, parameters) = text.split_once(';')?;
    if !kind.starts_with(MULTIPART) {
        return None;
    }
    let boundary = parameters.trim().strip_prefix(BOUNDARY_PARAMETER)?;
    Some(boundary.trim_matches('"').as_bytes())
}

/// A credential scope without its date.
fn without_date(scope: &str) -> String {
    let kept: Vec<&str> = scope
        .split('/')
        .enumerate()
        .filter_map(|(index, part)| (index != SCOPE_DATE_PART).then_some(part))
        .collect();
    kept.join("/")
}

/// An `Authorization` scheme that signs each request anew and still names who signs.
#[derive(Clone, Copy)]
enum Scheme {
    AwsSignatureV4,
    OAuth1,
}

impl Scheme {
    const ALL: [Self; 2] = [Self::AwsSignatureV4, Self::OAuth1];

    /// What the header's value begins with.
    const fn prefix(self) -> &'static str {
        match self {
            Self::AwsSignatureV4 => "AWS4-",
            Self::OAuth1 => "OAuth ",
        }
    }

    /// The value without what each signing changes; none when it names no signer.
    fn unsigned(self, value: &str) -> Option<String> {
        match self {
            Self::AwsSignatureV4 => sig_v4(value),
            Self::OAuth1 => oauth_1(value),
        }
    }
}

/// An AWS Signature Version 4 `Authorization` without its signature and date: the access key, the
/// region, the service and the signed headers.
fn sig_v4(value: &str) -> Option<String> {
    let (algorithm, parts) = value.split_once(' ')?;
    let mut kept = vec![algorithm.to_owned()];
    let mut is_named = false;
    for part in parts.split(',').map(str::trim) {
        if let Some(scope) = part.strip_prefix(SIG_V4_CREDENTIAL) {
            is_named = true;
            kept.push(without_date(scope));
        } else if !part.starts_with(SIG_V4_SIGNATURE) {
            kept.push(part.to_owned());
        }
    }
    is_named.then(|| kept.join(" "))
}

/// An OAuth 1 `Authorization` without its nonce, time and signature, when it names a user's token.
fn oauth_1(value: &str) -> Option<String> {
    let parts = value.strip_prefix(Scheme::OAuth1.prefix())?;
    // A consumer key alone names an application, not a user
    if !parts.contains(OAUTH_1_TOKEN) {
        return None;
    }
    let kept: Vec<&str> = parts
        .split(',')
        .map(str::trim)
        .filter(|part| {
            let name = part.split('=').next().unwrap_or(part);
            !OAUTH_1_VOLATILE.contains(&name)
        })
        .collect();
    Some(format!("{}{}", Scheme::OAuth1.prefix(), kept.join(",")))
}

fn resigned(authorization: &[u8]) -> Option<String> {
    let text = std::str::from_utf8(authorization).ok()?;
    let scheme = Scheme::ALL
        .into_iter()
        .find(|scheme| text.starts_with(scheme.prefix()))?;
    scheme.unsigned(text)
}

/// How a request is signed.
pub(super) struct Signing<'request> {
    /// What the caller says names who asks.
    pub(super) principal: Option<&'request str>,
    /// Whether a signature is left out: the request carries one, and something besides it tells its
    /// user from another.
    is_resignable: bool,
}

impl<'request> Signing<'request> {
    pub(super) fn read(headers: &[Header], url: &Url, principal: Option<&'request str>) -> Self {
        let has_header = |names: &[&str]| {
            headers
                .iter()
                .any(|header| is_among(names, header.name.as_str()))
        };
        let has_parameter = |names: &[&str]| {
            url.query_pairs()
                .any(|(name, _)| is_among(names, name.as_ref()))
        };
        let is_resigned = headers.iter().any(|header| {
            header.name == AUTHORIZATION && resigned(header.value.as_bytes()).is_some()
        });
        let is_signed =
            is_resigned || has_header(&SIGNATURE_HEADERS) || has_parameter(&SIGNATURE_PARAMETERS);
        let is_of_a_user = principal.is_some()
            || has_header(&USER_HEADERS)
            || has_parameter(&SCOPED_PARAMETERS)
            || has_parameter(&USER_PARAMETERS);
        Self {
            principal,
            is_resignable: is_signed && is_of_a_user,
        }
    }

    /// Whether a signature, a nonce or a time under one of these names is left out.
    fn is_volatile(&self, name: &str, signatures: &[&str], timings: &[&str]) -> bool {
        self.is_resignable && (is_among(signatures, name) || is_among(timings, name))
    }

    /// What of a header's value counts; none when the header does not.
    pub(super) fn header<'value>(
        &self,
        name: &str,
        value: &'value [u8],
    ) -> Option<Cow<'value, [u8]>> {
        let is_dropped = is_among(&ALWAYS_VOLATILE_HEADERS, name)
            || self.is_volatile(name, &SIGNATURE_HEADERS, &TIMING_HEADERS);
        if is_dropped {
            return None;
        }
        let kept = (name == AUTHORIZATION.as_str())
            .then(|| resigned(value))
            .flatten();
        Some(match kept {
            Some(kept) => Cow::Owned(kept.into_bytes()),
            None => Cow::Borrowed(value),
        })
    }

    /// What of a query parameter's value counts; none when the parameter does not.
    pub(super) fn query<'value>(&self, name: &str, value: &'value str) -> Option<Cow<'value, str>> {
        let is_scoped = is_among(&SCOPED_PARAMETERS, name);
        let is_replaced =
            self.principal.is_some() && (is_scoped || is_among(&CREDENTIAL_PARAMETERS, name));
        let is_ignored =
            is_replaced || self.is_volatile(name, &SIGNATURE_PARAMETERS, &TIMING_PARAMETERS);
        if is_ignored {
            return None;
        }
        Some(if is_scoped {
            Cow::Owned(without_date(value))
        } else {
            Cow::Borrowed(value)
        })
    }
}
