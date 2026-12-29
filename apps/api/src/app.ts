import express from "express";

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.get("/health/live", (_req, res) => {
    res.set("Cache-Control", "no-store").status(200).json({
      status: "ok",
      service: "school-nest-api",
      check: "liveness",
    });
  });
  app.use((_req, res) => {
    res.set("Cache-Control", "no-store").status(404).json({ error: "NOT_FOUND" });
  });
  return app;
}
