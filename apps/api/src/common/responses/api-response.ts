import type { Response } from "express";
import type { AppError } from "../errors/app-error.ts";

export function sendSuccess<T>(res: Response, data: T, status = 200) {
  return res.status(status).json({
    success: true,
    data,
    meta: { requestId: res.locals.requestId },
  });
}

export function sendError(res: Response, error: AppError) {
  return res.status(error.status).json({
    success: false,
    error: {
      code: error.code,
      message: error.message,
      ...(error.details ? { details: error.details } : {}),
    },
    meta: { requestId: res.locals.requestId },
  });
}
