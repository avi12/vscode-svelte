<script lang="ts">
  import { Mesh, MeshStandardMaterial, PerspectiveCamera, PointLight, Scene, TorusKnotGeometry, WebGLRenderer } from "three";
  import { keep, keepCanvas, placeCanvas, renderLoop } from "vscode-svelte/page";

  import { COLOR, SPEED } from "./look.ts";

  const SIZE = 240;
  const MILLISECONDS = 1000;
  const DISTANCE = 4;

  // Three.js on a kept canvas: the renderer, the scene and its mesh outlive every swap
  const canvas = keepCanvas("knot");
  const world = keep({
    key: "knot:world",
    create() {
      const renderer = new WebGLRenderer({
        canvas,
        antialias: true 
      });
      renderer.setSize(SIZE, SIZE, false);
      const camera = new PerspectiveCamera(45, 1, 0.1, 100);
      camera.position.z = DISTANCE;
      const light = new PointLight(0xff_ff_ff, 40);
      light.position.set(2, 3, 4);
      const mesh = new Mesh(new TorusKnotGeometry(0.8, 0.25, 128, 16), new MeshStandardMaterial());
      const scene = new Scene().add(mesh, light);
      return {
        renderer,
        camera,
        scene,
        mesh,
        last: 0 
      };
    },
    dispose: ({ renderer }) => renderer.dispose()
  });

  function draw(time: number) {
    const seconds = world.last === 0 ? 0 : (time - world.last) / MILLISECONDS;
    world.last = time;
    world.mesh.rotation.y += seconds * SPEED * 2 * Math.PI;

    if (world.mesh.material instanceof MeshStandardMaterial) {
      world.mesh.material.color.setHex(COLOR);
    }

    world.renderer.render(world.scene, world.camera);
  }

  // A swap hands the loop the new `draw`, so the knot keeps turning from where it was
  $effect(() => renderLoop({
    key: "knot",
    frame: draw 
  }));
</script>

<div class="stage" {@attach placeCanvas(canvas)}></div>

<style>
  .stage :global(canvas) {
    inline-size: min(100%, 240px);
    aspect-ratio: 1;
  }
</style>
