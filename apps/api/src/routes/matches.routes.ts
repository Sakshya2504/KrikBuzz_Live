import { Router } from "express";
import { z } from "zod";
import { formatOvers } from "../cricket/scoring.js";
import { AppError } from "../lib/app-error.js";
import { BallModel } from "../models/ball.model.js";
import { MatchModel } from "../models/match.model.js";
import { matchIdSchema } from "@krikbuzz/contracts";

export const matchesRouter = Router();

const sinceSchema = z.coerce.number().int().min(0).max(Number.MAX_SAFE_INTEGER);

matchesRouter.get("/", async (_request, response) => {
  const matches = await MatchModel.find()
    .select("_id title format status teams innings battingTeamIndex score latestSeq startedAt updatedAt")
    .sort({ updatedAt: -1 })
    .lean();

  response.status(200).json({
    matches: matches.map((match) => ({
      id: match._id,
      title: match.title,
      format: match.format,
      status: match.status,
      teams: match.teams,
      innings: match.innings,
      battingTeamIndex: match.battingTeamIndex,
      score: {
        ...match.score,
        overs: formatOvers(match.score.legalBalls)
      },
      latestSeq: match.latestSeq,
      startedAt: match.startedAt
    }))
  });
});

matchesRouter.get("/:id/balls", async (request, response, next) => {
  const matchId = matchIdSchema.safeParse(request.params.id);
  const since = sinceSchema.safeParse(request.query.since ?? "0");

  if (!matchId.success || !since.success) {
    next(new AppError(400, "VALIDATION_ERROR", "The match id or sequence cursor is invalid."));
    return;
  }

  const matchExists = await MatchModel.exists({ _id: matchId.data });
  if (!matchExists) {
    next(new AppError(404, "MATCH_NOT_FOUND", "The requested match was not found."));
    return;
  }

  // Return the complete ordered tail. Reconnect replay must not silently skip deliveries.
  const balls = await BallModel.find({
    matchId: matchId.data,
    seq: { $gt: since.data }
  })
    .sort({ seq: 1 })
    .lean();

  response.status(200).json({
    balls: balls.map((ball) => ({
      type: "ball",
      matchId: ball.matchId,
      seq: ball.seq,
      innings: ball.innings,
      overIndex: ball.overIndex,
      legalBallNumber: ball.legalBallNumber,
      batter: ball.batter,
      nonStriker: ball.nonStriker,
      bowler: ball.bowler,
      batterRuns: ball.batterRuns,
      extras: ball.extras,
      extraRuns: ball.extraRuns,
      totalRuns: ball.totalRuns,
      isLegalDelivery: ball.isLegalDelivery,
      wicket: ball.wicket,
      occurredAt: ball.occurredAt.toISOString()
    }))
  });
});
