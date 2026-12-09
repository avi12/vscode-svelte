// A stand-in is typed as what it stands for, which no runtime check can tell: a proxy answers for any shape, and a
// store keeps under one name what every version asks of it by that name. This is the one place that says so

/** Takes the caller's word for the type of a stand-in, or of a value a store kept for it. */
export function isTypedAs<Stood>(_value: unknown): _value is Stood {
  return true;
}
