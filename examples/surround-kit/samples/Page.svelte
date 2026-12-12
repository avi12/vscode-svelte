<script lang="ts">
  let count = $state(0);
</script>

<p>Select this line, press Ctrl+. and pick Surround with Card</p>
<button onclick={() => (count += 1)}>{count}</button>
