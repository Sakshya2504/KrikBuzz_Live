import { Router } from "express";
import { z } from "zod";
import { AppError } from "../lib/app-error.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import {
  getLiveCricketSnapshot,
  inspectFantasyBallByBall,
  inspectFantasyScorecard,
} from "../services/cricket-provider.service.js";

export const cricketRouter = Router();

cricketRouter.get("/live", async (_request, response, next) => {
  try {
    const snapshot = await getLiveCricketSnapshot();
    response.setHeader("Cache-Control", "no-store");
    response.status(200).json(snapshot);
  } catch (error) {
    next(error);
  }
});

// This endpoint can consume a paid Fantasy API hit. Keep it admin-only and manual.
cricketRouter.post(
  "/:providerMatchId/fantasy-scorecard/inspect",
  requireAuth,
  requireRole("admin"),
  async (request, response, next) => {
    const providerMatchId = z
      .string()
      .trim()
      .min(1)
      .max(100)
      .safeParse(request.params.providerMatchId);
    if (!providerMatchId.success) {
      next(
        new AppError(
          400,
          "VALIDATION_ERROR",
          "The provider match id is invalid.",
        ),
      );
      return;
    }

    try {
      const result = await inspectFantasyScorecard(providerMatchId.data);
      response.setHeader("Cache-Control", "no-store");
      response.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
);

// This endpoint can consume a paid Fantasy API hit. It is manual and admin-only.
cricketRouter.post(
  "/:providerMatchId/fantasy-balls/inspect",
  requireAuth,
  requireRole("admin"),
  async (request, response, next) => {
    const providerMatchId = z
      .string()
      .trim()
      .min(1)
      .max(100)
      .safeParse(request.params.providerMatchId);
    if (!providerMatchId.success) {
      next(
        new AppError(
          400,
          "VALIDATION_ERROR",
          "The provider match id is invalid.",
        ),
      );
      return;
    }

    try {
      const result = await inspectFantasyBallByBall(providerMatchId.data);
      response.setHeader("Cache-Control", "no-store");
      response.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
);
