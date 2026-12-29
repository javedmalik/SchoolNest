import { createApp } from "./app.ts";

const port = Number(process.env.PORT ?? "4000");
const host = process.env.HOST ?? "127.0.0.1";
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("PORT must be an integer between 1 and 65535");
}
const server = createApp().listen(port, host, () => {
  console.log(`School Nest API listening at http://${host}:${port}`);
});
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    const timer = setTimeout(() => process.exit(1), 10_000);
    timer.unref();
    server.close((error) => process.exit(error ? 1 : 0));
  });
}
