// A test hands the runtime only what it reads of a value VS Code makes

/** Takes `parts` for the whole of what the runtime is typed to be handed. */
export function fakeOf<Whole>(parts: unknown) {
  const holder = JSON.parse("{}");
  holder.parts = parts;
  const whole: Whole = holder.parts;
  return whole;
}
