import cors from "cors";
import express from "express";
import { rateLimit } from "express-rate-limit";
import helmet from "helmet";
import pinoHttp from "pino-http";
import { env } from "./config/env.js";
import { logger } from "./lib/logger.js";
import { errorHandler } from "./middleware/error-handler.js";
import { notFoundHandler } from "./middleware/not-found.js";
import { healthRouter } from "./routes/health.routes.js";

export const app = express();

// Only trust forwarded client addresses from explicitly configured proxy hops.
app.disable("x-powered-by");
if (env.TRUST_PROXY_HOPS > 0) {
  app.set("trust proxy", env.TRUST_PROXY_HOPS);
}

app.use(helmet());
app.use(
  cors({
    origin(origin, callback) {
      // Non-browser tools may omit Origin. Browser origins must be allowlisted.
      if (!origin || env.corsOrigins.includes(origin)) {
        callback(null, true);
        return;
      }

      callback(new Error("Origin is not allowed by the CORS policy."));
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
    maxAge: 600
  })
);
app.use(express.json({ limit: "32kb", strict: true }));
app.use(pinoHttp({ logger, quietReqLogger: true }));

const apiRateLimiter = rateLimit({
  windowMs: 60_000,
  limit: 240,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_request, response) => {
    response.status(429).json({
      error: {
        code: "RATE_LIMITED",
        message: "Too many requests. Please try again shortly."
      }
    });
  }
});

app.use("/api", apiRateLimiter);
app.use("/api", healthRouter);
app.use(notFoundHandler);
app.use(errorHandler);
