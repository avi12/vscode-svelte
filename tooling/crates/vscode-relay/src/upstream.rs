//! The connection to the server asked, which outlives the code that asked for it.

use std::error::Error as _;
use std::sync::Arc;

use reqwest::redirect::Policy;
use reqwest::{Client, RequestBuilder, Response, Url};

use crate::body::Body;
use crate::protocol::{Failure, Head, Request};

/// As many redirects as `fetch` follows.
const MAX_REDIRECTS: usize = 20;
/// What Node's `fetch` calls itself.
const USER_AGENT: &str = "node";

/// A request ready to be sent.
pub(crate) struct Outgoing {
    builder: RequestBuilder,
    asked: Url,
}

/// A client that trusts what the operating system does, and goes through the proxy that
/// `HTTP_PROXY` and `HTTPS_PROXY` name for the hosts `NO_PROXY` does not.
pub(crate) fn client() -> reqwest::Result<Client> {
    Client::builder()
        .redirect(Policy::limited(MAX_REDIRECTS))
        .referer(false)
        .user_agent(USER_AGENT)
        .build()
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
        redirected: response.url() != asked,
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
