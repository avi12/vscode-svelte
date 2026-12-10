// What both relays ask of a request's body

/** Whether a body is read once as it is sent, so the request cannot be sent again from its arguments. */
export function isStreamBody(body: unknown) {
  return typeof body === "object" && body !== null && (Symbol.asyncIterator in body || body instanceof ReadableStream);
}
