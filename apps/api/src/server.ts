import { createServer } from "node:http";
import { app } from "./app.js";
import { env } from "./config/env.js";
import { logger } from "./lib/logger.js";

const server = createServer(app);

// A bounded shutdown lets the process stop accepting requests cleanly.
const shutdown = (signal: NodeJS.Signals) => {
  logger.info({ signal }, "Shutdown requested");

  server.close((error) => {
    if (error) {
      logger.error({ error }, "HTTP server did not close cleanly");
      process.exitCode = 1;
      return;
    }

    logger.info("HTTP server closed");
  });

  setTimeout(() => {
    logger.error("Graceful shutdown deadline reached");
    process.exit(1);
  }, 10_000).unref();
};

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

server.listen(env.API_PORT, () => {
  logger.info({ port: env.API_PORT, environment: env.NODE_ENV }, "KrikBuzz API is listening");
});
