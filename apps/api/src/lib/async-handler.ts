import type { RequestHandler } from "express";

// Express 5 forwards rejected handler promises to the central error middleware.
export const asyncHandler = (handler: RequestHandler): RequestHandler =>
  handler;
