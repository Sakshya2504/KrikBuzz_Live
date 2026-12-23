import { Router, type RequestHandler } from "express";
import type { ZodType } from "zod";
import { login, signup } from "../services/auth.service.js";
import { createDistributedRateLimit } from "../middleware/distributed-rate-limit.js";
import { requireAuth } from "../middleware/auth.js";
import { AppError } from "../lib/app-error.js";
import {
  loginSchema,
  signupSchema,
  type LoginInput,
  type SignupInput,
} from "@krikbuzz/contracts";

export const authRouter = Router();

const authRateLimiter = createDistributedRateLimit({
  scope: "auth",
  windowMs: 15 * 60 * 1000,
  limit: 20,
  code: "AUTH_RATE_LIMITED",
  message: "Too many authentication attempts. Please try again later.",
});

const validateBody =
  <T>(schema: ZodType<T>): RequestHandler =>
  (request, _response, next) => {
    const result = schema.safeParse(request.body);
    if (!result.success) {
      next(
        new AppError(400, "VALIDATION_ERROR", "The request body is invalid."),
      );
      return;
    }

    request.validatedBody = result.data;
    next();
  };

authRouter.post(
  "/signup",
  authRateLimiter,
  validateBody(signupSchema),
  async (request, response, next) => {
    try {
      const result = await signup(request.validatedBody as SignupInput);
      response.status(201).json(result);
    } catch (error) {
      next(error);
    }
  },
);

authRouter.post(
  "/login",
  authRateLimiter,
  validateBody(loginSchema),
  async (request, response, next) => {
    try {
      const result = await login(request.validatedBody as LoginInput);
      response.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
);

authRouter.get("/me", requireAuth, (request, response) => {
  response.status(200).json({ user: request.authUser });
});
