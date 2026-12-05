# graphics

A webview view with a WebGL cube and a 2D canvas bar chart, both kept running while their code is edited.

- `entrypoints/scene/cube`: raw WebGL. The shaders come in as text (`cube.vert?raw`, `cube.frag?raw`) and the face
  texture as a URL (`face.svg?url`). Edit `scene.ts` (speed, tint) and the cube keeps turning from where it was; edit
  a shader and only the program is linked again
- `entrypoints/scene/chart`: a 2D canvas. Edit a value in `data.ts` and its bar eases to it from the height it had

Both use `keepCanvas`, `keep` and `renderLoop` from `vscode-svelte/page`: the canvas, its context and the scene's
state outlive a hot swap, and one render loop per key takes the new drawing code without a second loop.

Run it as the [examples README](../README.md) says.
