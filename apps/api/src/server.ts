import { createServer } from "node:http";
import { app } from "./app.js";
import { env } from "./config/env.js";
import { connectDatabase, disconnectDatabase } from "./db/connection.js";
import { logger } from "./lib/logger.js";
import { attachRealtime } from "./realtime/hub.js";
import { bootstrapAdmin } from "./services/auth.service.js";
import {
  startDemoSimulator,
  stopDemoSimulator,
} from "./services/demo-simulator.service.js";
import { ensureDemoMatch } from "./services/match.service.js";
import { connectRedis, disconnectRedis } from "./redis/connection.js";

const server = createServer(app);
let closeRealtime: (() => void) | undefined;

async function start(): Promise<void> {
  await connectDatabase();
  await connectRedis();
  await bootstrapAdmin();
  await ensureDemoMatch();

  // Attach the realtime upgrade handler before the server begins accepting requests.
  closeRealtime = await attachRealtime(server);

  server.listen(env.API_PORT, () => {
    logger.info(
      { port: env.API_PORT, environment: env.NODE_ENV },
      "KrikBuzz API is listening",
    );
    startDemoSimulator();
  });
}

let isShuttingDown = false;

const shutdown = async (signal: NodeJS.Signals) => {
  if (isShuttingDown) return;
  isShuttingDown = true;

  logger.info({ signal }, "Shutdown requested");

  try {
    await stopDemoSimulator();
  } catch (error) {
    logger.error(
      {
        message:
          error instanceof Error
            ? error.message
            : "Unknown simulator shutdown error",
      },
      "Demo simulator shutdown failed",
    );
  }

  closeRealtime?.();

  server.close(async (error) => {
    if (error) {
      logger.error(
        { message: error.message },
        "HTTP server did not close cleanly",
      );
      process.exitCode = 1;
    }

    try {
      await Promise.all([disconnectDatabase(), disconnectRedis()]);
    } catch (disconnectError) {
      logger.error(
        {
          message:
            disconnectError instanceof Error
              ? disconnectError.message
              : "Unknown error",
        },
        "Database or Redis shutdown failed",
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
    {
      message: error instanceof Error ? error.message : "Unknown startup error",
    },
    "KrikBuzz API could not start",
  );

  try {
    await Promise.all([disconnectDatabase(), disconnectRedis()]);
  } catch {
    // Startup cleanup is best effort; preserve the original failure as the exit reason.
  }

  process.exitCode = 1;
});
