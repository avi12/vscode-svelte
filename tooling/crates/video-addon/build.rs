//! Links the addon against the N-API symbols the Node process provides at load.

fn main() {
    napi_build::setup();
}
