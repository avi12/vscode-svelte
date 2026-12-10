// What every version of the runtime in this process shares, kept on the global object. Checked without zod, which some
// of these are needed before

/** The value kept under `key`, made by `create` when there is none that `is` accepts. */
export function processWide<Value>({
  key,
  is,
  create
}: {
  key: string | symbol;
  is: (value: unknown) => value is Value;
  create: () => Value;
}) {
  const found: unknown = Object.getOwnPropertyDescriptor(globalThis, key)?.value;
  if (is(found)) {
    return found;
  }

  const made = create();
  Object.assign(globalThis, { [key]: made });
  return made;
}
