import { randomUUID } from "node:crypto";
import type { RequestHandler } from "express";
import type { Logger } from "pino";

export function requestContext(logger: Logger): RequestHandler {
  return (req, res, next) => {
    // Never trust a client-provided ID or log a raw URL/query/body.
    const requestId = randomUUID();
    const started = performance.now();
    res.locals.requestId = requestId;
    res.set("X-Request-Id", requestId);
    res.set("Cache-Control", "no-store");
    let logged = false;
    const complete = (aborted: boolean) => {
      if (logged) return;
      logged = true;
      const fields = {
        requestId, method: req.method, statusCode: aborted ? undefined : res.statusCode,
        durationMs: Math.round((performance.now() - started) * 100) / 100,
        aborted,
      };
      if (aborted || res.statusCode >= 500) logger.warn(fields, "http_request");
      else logger.info(fields, "http_request");
    };
    res.once("finish", () => complete(false));
    res.once("close", () => complete(!res.writableFinished));
    next();
  };
}
