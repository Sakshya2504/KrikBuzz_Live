import { Router } from "express";
import mongoose from "mongoose";
import { isRedisReady } from "../redis/connection.js";
import { env } from "../config/env.js";

export const healthRouter = Router();

// Liveness follows the required health contract and stays independent of data reads.
healthRouter.get("/health", (_request, response) => {
  response.status(200).json({ status: "ok" });
});

// Readiness is separate so a running process can report a temporary database outage.
healthRouter.get("/ready", (_request, response) => {
  if (
    mongoose.connection.readyState !== 1 ||
    (env.REDIS_URL && !isRedisReady())
  ) {
    response.status(503).json({ status: "unavailable" });
    return;
  }

  response.status(200).json({ status: "ok" });
});
