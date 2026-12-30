import { z } from "zod";
import { AppError } from "../errors/app-error.ts";

// Return a typed value to the controller; do not overwrite Express 5's req.query.
// Do not return raw values, arbitrary record keys, or Zod messages to the client.
export function parseInput<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new AppError("VALIDATION_ERROR", result.error.issues.slice(0, 10).map((issue) => ({ code: issue.code })));
  }
  return result.data;
}
