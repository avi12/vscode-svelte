attribute vec3 position;
attribute vec2 corner;
uniform mat4 turn;
varying vec2 uv;

void main() {
  uv = corner;
  gl_Position = turn * vec4(position * 0.5, 1.0);
}
