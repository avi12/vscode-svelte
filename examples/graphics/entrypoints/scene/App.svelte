<script lang="ts">
  import Chart from "./chart/Chart.svelte";
  import Cube from "./cube/Cube.svelte";
</script>

<main>
  <h2>Cube</h2>
  <Cube />
  <h2>Chart</h2>
  <Chart />
</main>

<style>
  main {
    display: grid;
    gap: 0.5rem;
  }

  h2 {
    margin: 0;
    font-size: 1em;
  }
</style>
