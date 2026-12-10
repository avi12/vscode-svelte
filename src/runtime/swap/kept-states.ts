// What a store keeps under each name, from one version of the modules to the next. The module that keeps a state
// declares its type here, next to the code that makes it

/** The states of a store, by name. Names are global to a store. */
export interface KeptStates {
  /** The surfaces some version has built, which a swap builds anew. */
  builtSurfaces: Set<string>;
}
