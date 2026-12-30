import type { ErrorRequestHandler, RequestHandler } from "express";
import type { Logger } from "pino";
import { AppError, normalizeError } from "../errors/app-error.ts";
import { sendError } from "../responses/api-response.ts";

export const notFound: RequestHandler = (req, res, next) => {
  // Phase 01A legacy route contract, including its exact unknown-route response.
  if (req.path !== "/api/v1" && !req.path.startsWith("/api/v1/")) {
    res.status(404).json({ error: "NOT_FOUND" });
    return;
  }
  next(new AppError("NOT_FOUND"));
};

export function errorHandler(logger: Logger): ErrorRequestHandler {
  return (error, _req, res, next) => {
    if (res.headersSent) {
      logger.error({ requestId: res.locals.requestId, code: "RESPONSE_ALREADY_STARTED" }, "http_error");
      next(new AppError("INTERNAL_ERROR"));
      return;
    }
    const normalized = normalizeError(error);
    if (normalized.status >= 500) {
      logger.error({ requestId: res.locals.requestId, code: normalized.code, statusCode: normalized.status }, "http_error");
    }
    sendError(res, normalized);
  };
}
