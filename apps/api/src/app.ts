import cors from "cors";
import express from "express";
import helmet from "helmet";
import { pinoHttp } from "pino-http";
import { env } from "./config/env.js";
import { AppError } from "./lib/app-error.js";
import { logger } from "./lib/logger.js";
import { errorHandler } from "./middleware/error-handler.js";
import { notFoundHandler } from "./middleware/not-found.js";
import { authRouter } from "./routes/auth.routes.js";
import { cricketRouter } from "./routes/cricket.routes.js";
import { healthRouter } from "./routes/health.routes.js";
import { matchesRouter } from "./routes/matches.routes.js";
import { createDistributedRateLimit } from "./middleware/distributed-rate-limit.js";

export const app = express();

app.disable("x-powered-by");
if (env.TRUST_PROXY_HOPS > 0) {
  app.set("trust proxy", env.TRUST_PROXY_HOPS);
}

app.use(helmet());
app.use(
  cors({
    origin(origin, callback) {
      // Tools without an Origin header are accepted. Browser origins must be allowlisted.
      if (!origin || env.corsOrigins.includes(origin)) {
        callback(null, true);
        return;
      }

      callback(
        new AppError(403, "ORIGIN_NOT_ALLOWED", "This origin is not allowed."),
      );
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
    maxAge: 600,
  }),
);
app.use(express.json({ limit: "32kb", strict: true }));
app.use(pinoHttp({ logger, quietReqLogger: true }));

const apiRateLimiter = createDistributedRateLimit({
  scope: "api",
  windowMs: 60_000,
  limit: 240,
  code: "RATE_LIMITED",
  message: "Too many requests. Please try again shortly.",
});

// Liveness and readiness remain reachable even when the shared Redis limiter is unavailable.
app.use("/api", healthRouter);
app.use("/api", apiRateLimiter);
app.use("/api/auth", authRouter);
app.use("/api/matches", matchesRouter);
app.use("/api/cricket", cricketRouter);
app.use(notFoundHandler);
app.use(errorHandler);
