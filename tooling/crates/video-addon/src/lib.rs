//! The optional Node addon of `vscode-svelte/video`: the thumbnail of a video file.
//!
//! Only an extension that imports that module ships it, and it loads on the first use. The decoder,
//! the content sniff and the bounded cache are `video-preview`'s, shared with intellij-svelte. An
//! error's message starts with the `DOMException` name the helper rejects with.

use std::path::Path;
use std::thread;

use napi::bindgen_prelude::{Object, ToNapiValue, Uint8Array};
use napi::{Env, Error, JsValue, Result, Status};
use napi_derive::napi;
use video_preview::Thumbnail;

/// A video's thumbnail and what is known of the video.
#[napi(object)]
pub struct VideoThumbnail {
    /// The thumbnail, PNG bytes.
    pub png: Uint8Array,
    /// Pixels across the thumbnail.
    pub width: u32,
    /// Pixels down the thumbnail.
    pub height: u32,
    /// Pixels across the video.
    pub video_width: u32,
    /// Pixels down the video.
    pub video_height: u32,
    /// How long it plays, in milliseconds, when the decoder says.
    pub duration_millis: Option<u32>,
    /// The codec, such as `H.264`, when the decoder says.
    pub codec: Option<String>,
    /// The extension the content should have, when the file's own names another format.
    pub expected_extension: Option<String>,
}

impl From<Thumbnail> for VideoThumbnail {
    fn from(thumbnail: Thumbnail) -> Self {
        Self {
            png: Uint8Array::from(thumbnail.png),
            width: thumbnail.width,
            height: thumbnail.height,
            video_width: thumbnail.video_width,
            video_height: thumbnail.video_height,
            duration_millis: thumbnail.duration_millis,
            codec: thumbnail.codec,
            expected_extension: thumbnail.expected_extension,
        }
    }
}

/// Runs `work` on its own thread and answers a promise of what it returns.
fn run<T: ToNapiValue + Send + 'static>(
    env: Env,
    work: impl FnOnce() -> Result<T> + Send + 'static,
) -> Result<Object<'static>> {
    let (deferred, promise) = env.create_deferred()?;
    thread::Builder::new()
        .spawn(move || match work() {
            Ok(value) => deferred.resolve(move |_| Ok(value)),
            Err(error) => deferred.reject(error),
        })
        .map_err(|error| Error::new(Status::GenericFailure, format!("NetworkError: {error}")))?;
    let value = promise.value();
    Ok(Object::from_raw(value.env, value.value))
}

/// The thumbnail of the video at `path`, at `at_millis` from its start and no larger than
/// `max_edge` pixels on its longer side. Runs off the JavaScript thread and caches by file,
/// modification time and size, so an edit of the file makes a new picture and a repeat is free.
#[napi(ts_return_type = "Promise<VideoThumbnail>")]
pub fn video_thumbnail(
    env: Env,
    path: String,
    at_millis: u32,
    max_edge: u32,
) -> Result<Object<'static>> {
    run(env, move || {
        video_preview::thumbnail(Path::new(&path), at_millis, max_edge)
            .map(VideoThumbnail::from)
            .map_err(|failure| Error::new(Status::GenericFailure, failure.message()))
    })
}
