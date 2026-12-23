import type { RequestHandler } from "express";
import { AppError } from "../lib/app-error.js";
import { authenticateToken } from "../services/auth.service.js";

export const requireAuth: RequestHandler = async (request, _response, next) => {
  const authorization = request.header("authorization");
  const match = authorization?.match(/^Bearer ([A-Za-z0-9._-]+)$/);

  if (!match?.[1]) {
    next(
      new AppError(
        401,
        "AUTHENTICATION_REQUIRED",
        "A valid Bearer token is required.",
      ),
    );
    return;
  }

  try {
    request.authUser = await authenticateToken(match[1]);
    next();
  } catch (error) {
    next(error);
  }
};

export const requireRole =
  (role: "fan" | "admin"): RequestHandler =>
  (request, _response, next) => {
    if (!request.authUser) {
      next(
        new AppError(
          401,
          "AUTHENTICATION_REQUIRED",
          "Please sign in to continue.",
        ),
      );
      return;
    }

    if (request.authUser.role !== role) {
      next(
        new AppError(
          403,
          "FORBIDDEN",
          "You do not have permission to perform this action.",
        ),
      );
      return;
    }

    next();
  };
