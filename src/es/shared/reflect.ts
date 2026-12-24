// The operations of the language that only `Reflect` offers, which a polyfill needs to act as the engine would: a call
// that reads no property of the function, a construction for another `new.target`, and one reading of an object's keys
export const { apply, construct, ownKeys } = Reflect;
