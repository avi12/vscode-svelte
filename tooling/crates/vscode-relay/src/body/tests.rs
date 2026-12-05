use std::future::Future;
use std::sync::Arc;

use bytes::Bytes;

use crate::body::{Body, Budget, Hold, Limits, Seat};

const LIMITS: Limits = Limits {
    per_response: 8,
    total: 16,
    window: 4,
};

fn body() -> Arc<Body> {
    Body::new(Arc::new(Budget::new(LIMITS)))
}

fn run(test: impl Future<Output = ()>) {
    tokio::runtime::Builder::new_current_thread()
        .build()
        .unwrap()
        .block_on(test);
}

async fn read(seat: &Seat) -> Vec<u8> {
    let mut all = Vec::new();
    while let Some(chunk) = seat.next().await.unwrap() {
        all.extend_from_slice(&chunk);
    }
    all
}

#[test]
fn a_later_reader_gets_a_held_response_from_its_first_byte() {
    run(async {
        let body = body();
        let first = Seat::new(Arc::clone(&body));
        body.push(Bytes::from_static(b"one "));
        let start = first.next().await.unwrap();
        assert_eq!(start, Some(Bytes::from_static(b"one ")));
        let second = Seat::new(Arc::clone(&body));
        body.push(Bytes::from_static(b"two"));
        body.finish(Ok(()));
        assert_eq!(read(&second).await, b"one two");
        assert_eq!(read(&first).await, b"two");
    });
}

#[test]
fn past_the_limit_it_streams_to_the_latest_reader_alone() {
    run(async {
        let body = body();
        let first = Seat::new(Arc::clone(&body));
        let second = Seat::new(Arc::clone(&body));
        body.push(Bytes::from_static(b"123456789"));
        assert!(!body.is_attachable());
        assert!(first.next().await.is_err());
        let chunk = second.next().await.unwrap();
        assert_eq!(chunk, Some(Bytes::from_static(b"123456789")));
        body.room().await;
        body.finish(Ok(()));
        assert_eq!(second.next().await.unwrap(), None);
    });
}

#[test]
fn it_is_abandoned_once_neither_a_reader_nor_the_registry_wants_it() {
    run(async {
        let body = body();
        let hold = Hold::new(Arc::clone(&body));
        let seat = Seat::new(Arc::clone(&body));
        drop(seat);
        drop(hold);
        body.abandoned().await;
    });
}
