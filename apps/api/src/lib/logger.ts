import pino from "pino";
import { env } from "../config/env.js";

// Keep logs structured and redact values that should never appear in log output.
export const logger = pino({
  level: env.NODE_ENV === "production" ? "info" : "debug",
  redact: {
    paths: [
      "req.headers.authorization",
      "req.headers.cookie",
      "password",
      "token",
      "apiKey",
    ],
    censor: "[REDACTED]",
  },
});
