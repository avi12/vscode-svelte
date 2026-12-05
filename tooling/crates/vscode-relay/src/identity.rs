//! What makes two requests the same one: the method, the URL, the headers and the body, without the
//! parts a request signs anew each time. When in doubt two requests differ, and both are sent.

use reqwest::Url;
use sha2::{Digest, Sha256};

use crate::identity::signing::{is_credential, multipart_boundary, Signing};
use crate::protocol::Request;

mod signing;
#[cfg(test)]
mod tests;

/// A digest, so no credential is held to compare by.
pub(crate) type Identity = [u8; 32];

/// What stands for a multipart body's boundary, which is random each time.
const BOUNDARY: &[u8] = b"boundary";

/// A field of the identity that is no header or query parameter of the request.
#[derive(Clone, Copy)]
enum Part {
    Principal,
    Key,
    Body,
}

impl Part {
    const fn name(self) -> &'static str {
        match self {
            Self::Principal => "principal",
            Self::Key => "key",
            Self::Body => "body",
        }
    }
}

/// A hash of fields, each preceded by its length so none runs into the next.
#[derive(Default)]
struct Fields(Sha256);

impl Fields {
    fn add(&mut self, field: &[u8]) {
        self.0.update(field.len().to_le_bytes());
        self.0.update(field);
    }

    fn pair(&mut self, name: &str, value: &[u8]) {
        self.add(name.as_bytes());
        self.add(value);
    }
}

/// `bytes` with each occurrence of `boundary` replaced.
fn without_boundary(bytes: &[u8], boundary: &[u8]) -> Vec<u8> {
    let mut plain = Vec::with_capacity(bytes.len());
    let mut rest = bytes;
    while let Some((first, after)) = rest.split_first() {
        if let Some(past) = rest.strip_prefix(boundary).filter(|_| !boundary.is_empty()) {
            plain.extend_from_slice(BOUNDARY);
            rest = past;
        } else {
            plain.push(*first);
            rest = after;
        }
    }
    plain
}

fn add_url(fields: &mut Fields, url: &Url, signing: &Signing) {
    fields.add(url.origin().ascii_serialization().as_bytes());
    fields.add(url.path().as_bytes());
    for (name, value) in url.query_pairs() {
        if let Some(kept) = signing.query(&name, &value) {
            fields.pair(&name, kept.as_bytes());
        }
    }
}

fn add_content(fields: &mut Fields, request: &Request, signing: &Signing) {
    let boundary = multipart_boundary(&request.headers);
    let plain = |bytes: &[u8]| boundary.map(|boundary| without_boundary(bytes, boundary));
    for header in &request.headers {
        let name = header.name.as_str();
        if is_credential(name) {
            continue;
        }
        let Some(value) = signing.header(name, header.value.as_bytes()) else {
            continue;
        };
        fields.pair(name, plain(&value).as_deref().unwrap_or(&value));
    }
    if let Some(body) = &request.body {
        fields.pair(
            Part::Body.name(),
            plain(&body.0).as_deref().unwrap_or(&body.0),
        );
    }
}

fn add_credentials(fields: &mut Fields, request: &Request, signing: &Signing) {
    if let Some(principal) = signing.principal {
        fields.pair(Part::Principal.name(), principal.as_bytes());
        return;
    }
    for header in &request.headers {
        let name = header.name.as_str();
        if !is_credential(name) {
            continue;
        }
        if let Some(value) = signing.header(name, header.value.as_bytes()) {
            fields.pair(name, &value);
        }
    }
}

/// The identity of `request`. The method and the credentials always count; what a caller's key
/// names stands for the rest but the origin.
pub(crate) fn identity(request: &Request) -> Identity {
    let asked = request.identity.as_ref();
    let principal = asked.and_then(|asked| asked.principal.as_deref());
    let url = &request.url.0;
    let signing = Signing::read(&request.headers, url, principal);
    let mut fields = Fields::default();
    fields.add(request.method.0.as_str().as_bytes());
    add_credentials(&mut fields, request, &signing);
    if let Some(key) = asked.and_then(|asked| asked.key.as_deref()) {
        fields.add(url.origin().ascii_serialization().as_bytes());
        fields.pair(Part::Key.name(), key.as_bytes());
    } else {
        add_url(&mut fields, url, &signing);
        add_content(&mut fields, request, &signing);
    }
    fields.0.finalize().into()
}
