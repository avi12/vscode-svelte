//! The connection to the server asked, which outlives the code that asked for it.

use std::collections::hash_map::Entry;
use std::collections::HashMap;
use std::error::Error as _;
use std::ffi::OsStr;
use std::sync::Arc;

use reqwest::header::HeaderValue;
use reqwest::redirect::Policy;
use reqwest::{Certificate, Client, Proxy, RequestBuilder, Response, Url};

use crate::body::Body;
use crate::protocol::{Failure, Head, Request, Route};

/// As many redirects as `fetch` follows.
const MAX_REDIRECTS: usize = 20;
/// What Node's `fetch` calls itself.
const USER_AGENT: &str = "node";
/// The variable naming certificates Node trusts besides its own.
const EXTRA_CERTIFICATES: &str = "NODE_EXTRA_CA_CERTS";

/// A request ready to be sent.
pub(crate) struct Outgoing {
    builder: RequestBuilder,
    asked: Url,
}

/// The certificates of a PEM file; none, as in Node, when it cannot be read.
fn certificates(file: Option<&OsStr>) -> Vec<Certificate> {
    let Some(file) = file else {
        return Vec::new();
    };
    let read = std::fs::read(file)
        .ok()
        .and_then(|bytes| Certificate::from_pem_bundle(&bytes).ok());
    read.unwrap_or_else(|| {
        eprintln!(
            "{}: {EXTRA_CERTIFICATES} could not be read and is ignored",
            crate::PROGRAM
        );
        Vec::new()
    })
}

/// A client that trusts what the operating system does and `NODE_EXTRA_CA_CERTS`, and sends as
/// `route` says.
fn client(route: &Route) -> Result<Client, Failure> {
    let extra = std::env::var_os(EXTRA_CERTIFICATES);
    let builder = Client::builder()
        .redirect(Policy::limited(MAX_REDIRECTS))
        .referer(false)
        .user_agent(USER_AGENT)
        .tls_certs_merge(certificates(extra.as_deref()));
    let builder = match route {
        Route::System => builder,
        Route::Direct => builder.no_proxy(),
        Route::Through { url, authorization } => {
            // The error would repeat the address, which may hold a password
            let refused =
                || Failure::Upstream("the proxy in the settings could not be used".to_owned());
            let mut proxy = Proxy::all(url).map_err(|_| refused())?;
            if let Some(authorization) = authorization {
                let value = HeaderValue::from_str(authorization).map_err(|_| refused())?;
                proxy = proxy.custom_http_auth(value);
            }
            builder.proxy(proxy)
        }
    };
    builder.build().map_err(describe)
}

/// One client for each way out that was asked for, so each keeps its connections.
#[derive(Default)]
pub(crate) struct Clients(HashMap<Route, Client>);

impl Clients {
    pub(crate) fn get(&mut self, route: Route) -> Result<Client, Failure> {
        match self.0.entry(route) {
            Entry::Occupied(known) => Ok(known.get().clone()),
            Entry::Vacant(vacant) => {
                let made = client(vacant.key())?;
                Ok(vacant.insert(made).clone())
            }
        }
    }
}

pub(crate) fn outgoing(client: &Client, request: Request) -> Outgoing {
    let mut asked = request.url.0;
    let mut builder = client.request(request.method.0, asked.clone());
    for header in request.headers {
        builder = builder.header(header.name, header.value);
    }
    if let Some(body) = request.body {
        builder = builder.body(body.0);
    }
    asked.set_fragment(None);
    Outgoing { builder, asked }
}

/// Why a request failed, without its URL, which may hold a secret.
fn describe(error: reqwest::Error) -> Failure {
    let error = error.without_url();
    let mut message = error.to_string();
    let mut cause = error.source();
    while let Some(next) = cause {
        message = format!("{message}: {next}");
        cause = next.source();
    }
    Failure::Upstream(message)
}

fn head_of(response: &Response, asked: &Url) -> Head {
    let status = response.status();
    Head {
        status: status.as_u16(),
        status_text: status.canonical_reason().unwrap_or_default().to_owned(),
        url: response.url().to_string(),
        is_redirected: response.url() != asked,
        headers: response
            .headers()
            .iter()
            .map(|(name, value)| {
                let value = value.as_bytes().iter().copied().map(char::from).collect();
                (name.to_string(), value)
            })
            .collect(),
    }
}

async fn receive(outgoing: Outgoing, body: &Body) -> reqwest::Result<()> {
    let mut response = outgoing.builder.send().await?;
    body.set_head(head_of(&response, &outgoing.asked));
    loop {
        body.room().await;
        let Some(chunk) = response.chunk().await? else {
            return Ok(());
        };
        body.push(chunk);
    }
}

/// Sends the request and receives its response into `body`, until no one wants it.
pub(crate) async fn fetch(outgoing: Outgoing, body: Arc<Body>) {
    tokio::select! {
        () = body.abandoned() => {}
        outcome = receive(outgoing, &body) => body.finish(outcome.map_err(describe)),
    }
}
