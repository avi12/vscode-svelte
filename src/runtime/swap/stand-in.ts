// A stand-in is used as what it stands for. No check can compare behaviour, so each of these compares what can be seen:
// against the value or the members the stand-in was made from

/** Whether `standIn` is the same sort of value as `real`: a function for a function, an object for an object. */
export function isStandInFor<Real extends object>(real: Real) {
  return (standIn: unknown): standIn is Real => standIn !== null && typeof standIn === typeof real;
}

/** Whether `copy` has every member `original` has of its own. */
export function isMirrorOf<Original extends object>(original: Original) {
  const names = [...Object.getOwnPropertyNames(original), ...Object.getOwnPropertySymbols(original)];
  const hasAll = hasMembers<Original>(names);
  return (copy: unknown): copy is Original => hasAll(copy);
}

/** Whether `value` has each of these members, as what is made with them does. */
export function hasMembers<Made>(names: readonly PropertyKey[]) {
  return (value: unknown): value is Made =>
    typeof value === "object" && value !== null && names.every(name => name in value);
}
