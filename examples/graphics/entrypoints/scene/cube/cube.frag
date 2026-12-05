precision mediump float;
uniform sampler2D face;
uniform vec3 tint;
varying vec2 uv;

void main() {
  gl_FragColor = vec4(texture2D(face, uv).rgb * tint, 1.0);
}
