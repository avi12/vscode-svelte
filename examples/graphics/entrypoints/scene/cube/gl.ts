// The WebGL plumbing of the cube: a program from two shaders, its geometry, and a texture from an image file

/** Six faces, each two triangles of `x y z u v` corners. */
const FACES = [
  [0, 1, 2],
  [0, 2, 1],
  [1, 0, 2],
  [1, 2, 0],
  [2, 0, 1],
  [2, 1, 0]
] as const;
const CORNERS = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, -1],
  [1, 1],
  [-1, 1]
] as const;
/** Numbers of a point: x, y and z. */
const AXES = 3;
/** Numbers of a corner: a point and its texture's u and v. */
const STRIDE = AXES + 2;
/** The texture's color until its image loads: opaque gray. */
const LOADING = new Uint8Array([128, 128, 128, 255]);
const FLOAT_BYTES = 4;

function compile({ gl, type, source }: { gl: WebGLRenderingContext; type: GLenum; source: string }) {
  const shader = gl.createShader(type);
  if (!shader) {
    throw new Error("WebGL made no shader");
  }

  gl.shaderSource(shader, source);
  gl.compileShader(shader);

  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    throw new Error(gl.getShaderInfoLog(shader) ?? "the shader did not compile");
  }

  return shader;
}

/** Links the vertex and fragment shaders into a program. */
export function linkProgram({ gl, vertex, fragment }: { gl: WebGLRenderingContext; vertex: string; fragment: string }) {
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment]
  ] as const) {
    const shader = compile({
      gl,
      type,
      source
    });
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }

  gl.linkProgram(program);

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(program) ?? "the program did not link");
  }

  return program;
}

/** The cube's corners, `x y z u v` each, in one buffer. */
export function cubeBuffer({ gl }: { gl: WebGLRenderingContext }) {
  const data = FACES.flatMap(([across, upward, out], index) =>
    CORNERS.flatMap(([first, second]) => {
      const point = [0, 0, 0];
      point[across] = first;
      point[upward] = second;
      point[out] = index % 2 === 0 ? 1 : -1;
      return [...point, (first + 1) / 2, (second + 1) / 2];
    })
  );
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
  return {
    buffer,
    count: data.length / STRIDE
  };
}

/** Points the program's `position` and `corner` attributes into the bound buffer. */
export function bindCorners({ gl, program }: { gl: WebGLRenderingContext; program: WebGLProgram }) {
  const position = gl.getAttribLocation(program, "position");
  const corner = gl.getAttribLocation(program, "corner");
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, AXES, gl.FLOAT, false, STRIDE * FLOAT_BYTES, 0);
  gl.enableVertexAttribArray(corner);
  gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, STRIDE * FLOAT_BYTES, AXES * FLOAT_BYTES);
}

/** A texture of the image at `url`, gray until it loads. */
export function loadTexture({ gl, url }: { gl: WebGLRenderingContext; url: string }) {
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, LOADING);
  const image = new Image();
  image.addEventListener("load", () => {
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  });
  image.src = url;
  return texture;
}

/** A rotation about the y and then the x axis, as a column-major matrix. */
export function turnMatrix({ yaw, pitch }: { yaw: number; pitch: number }) {
  const [cosY, sinY, cosX, sinX] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch)];
  return new Float32Array([
    cosY,
    sinX * sinY,
    -cosX * sinY,
    0,
    0,
    cosX,
    sinX,
    0,
    sinY,
    -sinX * cosY,
    cosX * cosY,
    0,
    0,
    0,
    0,
    1
  ]);
}
