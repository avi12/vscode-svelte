// The two internals the client test drives an effect with; Svelte ships them untyped
declare module "svelte/internal/client" {
  export function effect_root(callback: () => void): () => void;
  export function render_effect(callback: () => void): void;
}
