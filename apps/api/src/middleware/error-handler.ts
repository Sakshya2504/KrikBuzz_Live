import type { ErrorRequestHandler } from "express";
import { logger } from "../lib/logger.js";

// Keep internal exception details in server logs, never in public responses.
export const errorHandler: ErrorRequestHandler = (error, request, response, _next) => {
  logger.error({ error, method: request.method, path: request.path }, "Request failed");

  if (response.headersSent) {
    return;
  }

  response.status(500).json({
    error: {
      code: "INTERNAL_SERVER_ERROR",
      message: "An unexpected error occurred."
    }
  });
};
