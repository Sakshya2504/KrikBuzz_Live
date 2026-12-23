import type { Request, RequestHandler } from "express";
import { AppError } from "../lib/app-error.js";
import { consumeFixedWindow } from "../services/rate-limit.service.js";

interface DistributedRateLimitOptions {
  scope: string;
  limit: number;
  windowMs: number;
  code: string;
  message: string;
  identity?: (request: Request) => string;
}

function requestIdentity(request: Request): string {
  return request.ip || request.socket.remoteAddress || "unknown";
}

export function createDistributedRateLimit(
  options: DistributedRateLimitOptions,
): RequestHandler {
  return async (request, response, next) => {
    const identity = options.identity?.(request) ?? requestIdentity(request);

    try {
      const result = await consumeFixedWindow(
        options.scope,
        identity,
        options.limit,
        options.windowMs,
      );

      response.setHeader("RateLimit-Limit", String(options.limit));
      response.setHeader("RateLimit-Remaining", String(result.remaining));

      if (!result.allowed) {
        const retryAfterSeconds = Math.max(
          1,
          Math.ceil(result.retryAfterMs / 1_000),
        );
        response.setHeader("Retry-After", String(retryAfterSeconds));
        response.status(429).json({
          error: { code: options.code, message: options.message },
        });
        return;
      }

      next();
    } catch (error) {
      next(
        error instanceof AppError
          ? error
          : new AppError(
              503,
              "RATE_LIMIT_STORE_UNAVAILABLE",
              "The request protection service is temporarily unavailable.",
            ),
      );
    }
  };
}
