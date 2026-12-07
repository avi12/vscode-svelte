/** The HTTP status codes the servers answer with and the downloads read. */
export const HttpStatus = {
  OK: 200,
  NO_CONTENT: 204,
  PARTIAL_CONTENT: 206,
  BAD_REQUEST: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  TOO_LARGE: 413,
  SERVER_ERROR: 500
} as const;
