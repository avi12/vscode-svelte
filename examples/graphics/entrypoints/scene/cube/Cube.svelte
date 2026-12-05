<script lang="ts">
  import { keep, keepCanvas, placeCanvas, renderLoop } from "vscode-svelte/page";

  import fragment from "./cube.frag?raw";
  import vertex from "./cube.vert?raw";
  import faceUrl from "./face.svg?url";
  import { bindCorners, cubeBuffer, linkProgram, loadTexture, turnMatrix } from "./gl.ts";
  import { BACKGROUND, SPEED, TINT } from "./scene.ts";

  const SIZE = 240;
  const MILLISECONDS = 1000;

  // Kept across swaps: the canvas, its context, the geometry, the texture and the angle
  const canvas = keepCanvas("cube");
  canvas.width = SIZE;
  canvas.height = SIZE;
  const webgl = keep({
    key: "cube:gl",
    create: () => canvas.getContext("webgl") 
  });
  const angle = keep({
    key: "cube:angle",
    create: () => ({
      yaw: 0,
      pitch: 0,
      last: 0 
    }) 
  });

  function draw({ context, time }: { context: WebGLRenderingContext; time: number }) {
    // A shader edit links a new program and deletes the old one; nothing else is made again
    const program = keep({
      key: "cube:program",
      deps: [vertex, fragment],
      create: () => linkProgram({
        gl: context,
        vertex,
        fragment 
      }),
      dispose: old => context.deleteProgram(old)
    });
    const cube = keep({
      key: "cube:buffer",
      create: () => cubeBuffer({ gl: context }) 
    });
    const texture = keep({
      key: "cube:texture",
      deps: [faceUrl],
      create: () => loadTexture({
        gl: context,
        url: faceUrl 
      }) 
    });

    const seconds = angle.last === 0 ? 0 : (time - angle.last) / MILLISECONDS;
    angle.last = time;
    angle.yaw += seconds * SPEED.yaw * 2 * Math.PI;
    angle.pitch += seconds * SPEED.pitch * 2 * Math.PI;

    context.enable(context.DEPTH_TEST);
    context.clearColor(...BACKGROUND, 1);
    context.clear(context.COLOR_BUFFER_BIT | context.DEPTH_BUFFER_BIT);
    context.useProgram(program);
    context.bindBuffer(context.ARRAY_BUFFER, cube.buffer);
    bindCorners({
      gl: context,
      program 
    });
    context.bindTexture(context.TEXTURE_2D, texture);
    context.uniformMatrix4fv(context.getUniformLocation(program, "turn"), false, turnMatrix(angle));
    context.uniform3f(context.getUniformLocation(program, "tint"), ...TINT);
    context.drawArrays(context.TRIANGLES, 0, cube.count);
  }

  // One loop per key: a swap hands it the new `draw`, so the cube keeps turning from where it was
  $effect(() => {
    if (!webgl) {
      return undefined;
    }

    return renderLoop({
      key: "cube",
      frame: time => draw({
        context: webgl,
        time 
      }) 
    });
  });
</script>

{#if webgl}
  <div class="stage" {@attach placeCanvas(canvas)}></div>
{:else}
  <p>This page has no WebGL.</p>
{/if}

<style>
  .stage :global(canvas) {
    inline-size: min(100%, 240px);
    aspect-ratio: 1;
  }
</style>
