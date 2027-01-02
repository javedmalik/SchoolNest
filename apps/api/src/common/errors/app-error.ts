const catalog = {
  VALIDATION_ERROR: { status: 400, message: "Request validation failed." },
  INVALID_JSON: { status: 400, message: "Request body must be valid JSON." },
  INVALID_REQUEST: { status: 400, message: "Invalid request." },
  CORS_ORIGIN_DENIED: { status: 403, message: "Origin is not allowed." },
  RATE_LIMITED: { status: 429, message: "Too many requests. Try again later." },
  AUTHENTICATION_REQUIRED: { status: 401, message: "Authentication is required." },
  INVALID_TENANT_SELECTOR: { status: 400, message: "A valid school selector is required." },
  TENANT_ACCESS_DENIED: { status: 403, message: "School access is denied." },
  TENANT_AUTHORITY_UNAVAILABLE: { status: 503, message: "School access verification is unavailable." },
  TENANT_TRANSACTION_REJECTED: { status: 503, message: "School data access is unavailable." },
  CONFLICT: { status: 409, message: "Record changed or conflicts with existing data." },
  NOT_FOUND: { status: 404, message: "Resource not found." },
  PAYLOAD_TOO_LARGE: { status: 413, message: "Request body exceeds the allowed size." },
  UNSUPPORTED_MEDIA: { status: 415, message: "Request encoding or character set is not supported." },
  INTERNAL_ERROR: { status: 500, message: "An unexpected error occurred." },
  SERVICE_UNAVAILABLE: { status: 503, message: "HTTP service is not ready." },
} as const;
export type ErrorCode = keyof typeof catalog;
export type ValidationDetail = { code: string };

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly details: readonly ValidationDetail[] | undefined;
  constructor(code: ErrorCode, details?: readonly ValidationDetail[]) {
    super(catalog[code].message);
    this.name = "AppError";
    this.code = code;
    this.status = catalog[code].status;
    this.details = details;
  }
}

export function normalizeError(error: unknown): AppError {
  if (error instanceof AppError) return error;
  // Express/body-parser's known errors only. Never echo its body, message or stack.
  if (typeof error === "object" && error !== null && "type" in error) {
    switch (error.type) {
      case "entity.parse.failed": return new AppError("INVALID_JSON");
      case "entity.too.large": return new AppError("PAYLOAD_TOO_LARGE");
      case "encoding.unsupported":
      case "charset.unsupported": return new AppError("UNSUPPORTED_MEDIA");
      case "request.aborted":
      case "request.size.invalid": return new AppError("INVALID_REQUEST");
    }
  }
  if (error instanceof URIError) return new AppError("INVALID_REQUEST");
  return new AppError("INTERNAL_ERROR");
}
