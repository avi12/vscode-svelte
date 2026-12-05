use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use serde_json::{json, Value};

use crate::identity::{identity, Identity};
use crate::protocol::Request;

const API: &str = "https://api.example/items";

fn identified(url: &str, headers: &[(&str, &str)], extra: &Value) -> Identity {
    let mut request = json!({
        "id": 1, "generation": 1, "method": "GET", "url": url, "headers": headers,
    });
    let fields = request.as_object_mut().unwrap();
    fields.extend(extra.as_object().cloned().unwrap_or_default());
    identity(&serde_json::from_value::<Request>(request).unwrap())
}

fn plain(url: &str, headers: &[(&str, &str)]) -> Identity {
    identified(url, headers, &json!({}))
}

fn aws(key: &str, date: &str, signature: &str) -> String {
    format!(
        "AWS4-HMAC-SHA256 Credential={key}/{date}/eu/s3/aws4_request, SignedHeaders=host, \
         Signature={signature}"
    )
}

#[test]
fn a_resigned_request_is_the_same_one() {
    let signed = |date: &str, signature: &str| {
        let authorization = aws("AKID", date, signature);
        plain(
            API,
            &[("authorization", &authorization), ("x-amz-date", date)],
        )
    };
    assert_eq!(signed("20260101", "a"), signed("20260102", "b"));
}

#[test]
fn another_principal_is_another_request() {
    let key = |name| plain(API, &[("authorization", &aws(name, "20260101", "a"))]);
    assert_ne!(key("AKID"), key("OTHER"));
    for header in ["authorization", "cookie", "x-api-key"] {
        assert_ne!(
            plain(API, &[(header, "one")]),
            plain(API, &[(header, "two")])
        );
    }
}

#[test]
fn a_presigned_url_is_the_same_one_for_the_same_key() {
    let url = |key: &str, date: &str, signature: &str| {
        let query = format!(
            "X-Amz-Credential={key}%2F{date}%2Feu%2Fs3%2Faws4_request&X-Amz-Date={date}\
             &X-Amz-Signature={signature}"
        );
        plain(&format!("{API}?{query}"), &[])
    };
    assert_eq!(url("AKID", "1", "a"), url("AKID", "2", "b"));
    assert_ne!(url("AKID", "1", "a"), url("OTHER", "1", "a"));
}

#[test]
fn a_signature_that_alone_names_who_asks_counts() {
    let url = |signature| plain(&format!("{API}?timestamp=1&signature={signature}"), &[]);
    assert_ne!(url("mine"), url("yours"));
    let header = |signature| plain(API, &[("x-signature", signature)]);
    assert_ne!(header("mine"), header("yours"));
}

#[test]
fn a_time_counts_unless_the_request_is_signed() {
    let timed = |time| plain(&format!("{API}?timestamp={time}"), &[]);
    assert_ne!(timed(1), timed(2));
    let signed = |time| {
        let url = format!("{API}?timestamp={time}&signature={time}");
        plain(&url, &[("cookie", "session=mine")])
    };
    assert_eq!(signed(1), signed(2));
}

#[test]
fn the_method_the_url_and_the_body_count() {
    let post = |body| identified(API, &[], &json!({ "method": "POST", "body": body }));
    assert_ne!(plain(API, &[]), post("YQ=="));
    assert_ne!(post("YQ=="), post("Yg=="));
    assert_ne!(
        plain(&format!("{API}?a=1"), &[]),
        plain(&format!("{API}?a=2"), &[])
    );
}

#[test]
fn a_multipart_boundary_does_not_count() {
    let form = |boundary: &str| {
        let kind = format!("multipart/form-data; boundary={boundary}");
        let body = STANDARD.encode(format!("--{boundary}\r\nvalue\r\n--{boundary}--"));
        identified(API, &[("content-type", &kind)], &json!({ "body": body }))
    };
    assert_eq!(form("one"), form("another"));
}

#[test]
fn a_key_stands_for_the_rest_but_the_credentials() {
    let named_by = |url, token| {
        let key = json!({ "identity": { "key": "k" } });
        identified(url, &[("authorization", token)], &key)
    };
    assert_eq!(named_by("https://api.example/a", "t"), named_by(API, "t"));
    assert_ne!(named_by(API, "t"), named_by(API, "u"));
}

#[test]
fn a_principal_stands_for_a_rotating_token() {
    let named_by = |principal, token| {
        let named = json!({ "identity": { "principal": principal } });
        identified(API, &[("authorization", token)], &named)
    };
    assert_eq!(named_by("me", "Bearer one"), named_by("me", "Bearer two"));
    assert_ne!(named_by("me", "Bearer one"), named_by("you", "Bearer one"));
}

#[test]
fn an_api_key_of_an_application_does_not_excuse_a_signature() {
    let header = |signature| plain(API, &[("x-api-key", "app"), ("x-signature", signature)]);
    assert_ne!(header("mine"), header("yours"));
    let query = |signature| {
        let url = format!("{API}?api_key=app&key-pair-id=app&signature={signature}");
        plain(&url, &[])
    };
    assert_ne!(query("mine"), query("yours"));
    let consumer = |signature| {
        let value = format!("OAuth oauth_consumer_key=\"app\", oauth_signature=\"{signature}\"");
        plain(API, &[("authorization", &value)])
    };
    assert_ne!(consumer("mine"), consumer("yours"));
}

#[test]
fn what_tells_users_apart_excuses_a_signature() {
    let token = |signature| {
        let value = format!("OAuth oauth_token=\"me\", oauth_signature=\"{signature}\"");
        plain(API, &[("authorization", &value)])
    };
    assert_eq!(token("one"), token("another"));
    let named = |signature| {
        let url = format!("{API}?api_key=app&signature={signature}");
        of_principal(&url, "me")
    };
    assert_eq!(named("one"), named("another"));
}

fn of_principal(url: &str, principal: &str) -> Identity {
    let named = json!({ "identity": { "principal": principal } });
    identified(url, &[], &named)
}
