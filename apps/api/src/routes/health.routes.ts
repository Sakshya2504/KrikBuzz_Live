import { Router } from "express";

export const healthRouter = Router();

// This endpoint stays independent from optional services during startup.
healthRouter.get("/health", (_request, response) => {
  response.status(200).json({ status: "ok" });
});
