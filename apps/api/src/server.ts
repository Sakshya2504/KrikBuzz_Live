import { createServer } from "node:http";
import { app } from "./app.js";
import { env } from "./config/env.js";
import { connectDatabase, disconnectDatabase } from "./db/connection.js";
import { logger } from "./lib/logger.js";
import { bootstrapAdmin } from "./services/auth.service.js";
import { ensureDemoMatch } from "./services/match.service.js";

const server = createServer(app);

async function start(): Promise<void> {
  await connectDatabase();
  await bootstrapAdmin();
  await ensureDemoMatch();

  server.listen(env.API_PORT, () => {
    logger.info({ port: env.API_PORT, environment: env.NODE_ENV }, "KrikBuzz API is listening");
  });
}

let isShuttingDown = false;

const shutdown = async (signal: NodeJS.Signals) => {
  if (isShuttingDown) {
    return;
  }
  isShuttingDown = true;

  logger.info({ signal }, "Shutdown requested");

  server.close(async (error) => {
    if (error) {
      logger.error({ message: error.message }, "HTTP server did not close cleanly");
      process.exitCode = 1;
    }

    try {
      await disconnectDatabase();
    } catch (disconnectError) {
      logger.error(
        { message: disconnectError instanceof Error ? disconnectError.message : "Unknown error" },
        "Database shutdown failed"
      );
      process.exitCode = 1;
    }
  });

  setTimeout(() => {
    logger.error("Graceful shutdown deadline reached");
    process.exit(1);
  }, 10_000).unref();
};

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

start().catch(async (error: unknown) => {
  logger.fatal(
    { message: error instanceof Error ? error.message : "Unknown startup error" },
    "KrikBuzz API could not start"
  );

  try {
    await disconnectDatabase();
  } catch {
    // Startup cleanup is best effort; the original startup failure stays the primary error.
  }

  process.exitCode = 1;
});
