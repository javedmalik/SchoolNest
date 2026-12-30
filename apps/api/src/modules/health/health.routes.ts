import { Router } from "express";
import { z } from "zod";
import type { HealthService } from "./health.service.ts";
import { AppError } from "../../common/errors/app-error.ts";
import { sendSuccess } from "../../common/responses/api-response.ts";
import { parseInput } from "../../common/validation/parse-input.ts";

const emptyQuery = z.strictObject({});

export function healthRoutes(service: HealthService, versioned: boolean) {
  const router = Router({ caseSensitive: true, strict: true });
  router.get("/live", (req, res) => {
    if (versioned) {
      parseInput(emptyQuery, req.query);
      sendSuccess(res, service.live());
    } else res.status(200).json(service.live());
  });
  router.get("/ready", async (req, res, next) => {
    if (versioned) parseInput(emptyQuery, req.query);
    const result = await service.ready();
    if (versioned) {
      if (result.status !== "ready") return next(new AppError("SERVICE_UNAVAILABLE"));
      sendSuccess(res, result);
    } else res.status(result.status === "ready" ? 200 : 503).json(result);
  });
  return router;
}
