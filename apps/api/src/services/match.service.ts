import mongoose from "mongoose";
import {
  ballEventSchema,
  type BallEvent,
  type DeliveryInput,
} from "@krikbuzz/contracts";
import { AppError } from "../lib/app-error.js";
import { logger } from "../lib/logger.js";
import { BallModel } from "../models/ball.model.js";
import { MatchModel } from "../models/match.model.js";
import { calculateDelivery, calculateRunRate } from "../cricket/scoring.js";
import { scheduleBallCommentary } from "./gemini-match-intelligence.service.js";
import { scorePredictionsForOver } from "./prediction.service.js";

export async function ensureDemoMatch(): Promise<void> {
  await MatchModel.updateOne(
    { _id: "demo" },
    {
      $setOnInsert: {
        _id: "demo",
        title: "KrikBuzz Live Demo Match",
        format: "T20",
        status: "live",
        teams: [
          { name: "India", shortName: "IND" },
          { name: "Australia", shortName: "AUS" },
        ],
        innings: 1,
        battingTeamIndex: 0,
        cycle: 0,
        score: { runs: 0, wickets: 0, legalBalls: 0, extras: 0, runRate: 0 },
        nextBallSeq: 1,
        latestSeq: 0,
        startedOverIndex: -1,
        predictionLockVersion: 0,
        startedAt: new Date(),
      },
    },
    { upsert: true },
  );

  // Migrate the original Segment 2 demo match without resetting any persisted score.
  const existingDemo = await MatchModel.findById("demo")
    .select("score.legalBalls")
    .lean();
  const legalBalls = existingDemo?.score.legalBalls ?? 0;
  const inferredStartedOver =
    legalBalls === 0 ? -1 : Math.floor((legalBalls - 1) / 6);

  await MatchModel.updateOne(
    {
      _id: "demo",
      $or: [
        { cycle: { $exists: false } },
        { startedOverIndex: { $exists: false } },
        { predictionLockVersion: { $exists: false } },
      ],
    },
    {
      $set: {
        cycle: 0,
        startedOverIndex: inferredStartedOver,
        predictionLockVersion: 0,
      },
    },
  );

  await BallModel.updateMany(
    { matchId: "demo", cycle: { $exists: false } },
    { $set: { cycle: 0 } },
  );
}

export async function recordDelivery(
  matchId: string,
  input: DeliveryInput,
): Promise<BallEvent> {
  const session = await mongoose.startSession();
  let createdBall: BallEvent | undefined;
  let eventCycle = 0;
  let shouldScoreOver = false;
  let eventOver = 0;
  let eventInnings = input.innings;

  try {
    await session.withTransaction(async () => {
      const match = await MatchModel.findById(matchId).session(session);
      if (!match) {
        throw new AppError(
          404,
          "MATCH_NOT_FOUND",
          "The requested match was not found.",
        );
      }
      if (match.status !== "live") {
        throw new AppError(
          409,
          "MATCH_NOT_LIVE",
          "Deliveries can only be recorded for a live match.",
        );
      }
      if (input.innings !== match.innings) {
        throw new AppError(
          409,
          "INNINGS_MISMATCH",
          "The delivery does not belong to the active innings.",
        );
      }
      if (match.score.wickets >= 10 || match.score.legalBalls >= 120) {
        throw new AppError(
          409,
          "INNINGS_COMPLETE",
          "The innings has already ended.",
        );
      }

      const calculated = calculateDelivery(input);
      const seq = match.nextBallSeq;
      const legalBallsBeforeDelivery = match.score.legalBalls;
      const overIndex = Math.floor(legalBallsBeforeDelivery / 6);
      const legalBallNumber = (legalBallsBeforeDelivery % 6) + 1;

      match.score.runs += calculated.totalRuns;
      match.score.extras += calculated.extraRuns;
      match.score.legalBalls += calculated.isLegalDelivery ? 1 : 0;
      match.score.wickets += calculated.countsAsWicket ? 1 : 0;
      match.score.runRate = calculateRunRate(
        match.score.runs,
        match.score.legalBalls,
      );
      match.nextBallSeq += 1;
      match.latestSeq = seq;
      match.startedOverIndex = Math.max(match.startedOverIndex, overIndex);

      await match.save({ session });

      const [ball] = await BallModel.create(
        [
          {
            matchId,
            cycle: match.cycle,
            seq,
            innings: input.innings,
            overIndex,
            legalBallNumber,
            batter: input.batter,
            nonStriker: input.nonStriker,
            bowler: input.bowler,
            batterRuns: input.batterRuns,
            extras: input.extras,
            extraRuns: calculated.extraRuns,
            totalRuns: calculated.totalRuns,
            isLegalDelivery: calculated.isLegalDelivery,
            wicket: input.wicket
              ? { ...input.wicket, countsAsWicket: calculated.countsAsWicket }
              : null,
            occurredAt: new Date(),
          },
        ],
        { session },
      );

      if (!ball) {
        throw new Error(
          "The delivery insert did not return a persisted record.",
        );
      }

      const persistedBall = ball.toObject();
      eventCycle = match.cycle;
      eventOver = overIndex;
      eventInnings = input.innings;
      shouldScoreOver =
        (calculated.isLegalDelivery && legalBallNumber === 6) ||
        match.score.wickets >= 10 ||
        match.score.legalBalls >= 120;

      createdBall = ballEventSchema.parse({
        type: "ball",
        matchId: persistedBall.matchId,
        cycle: persistedBall.cycle,
        seq: persistedBall.seq,
        innings: persistedBall.innings,
        overIndex: persistedBall.overIndex,
        legalBallNumber: persistedBall.legalBallNumber,
        batter: persistedBall.batter,
        nonStriker: persistedBall.nonStriker,
        bowler: persistedBall.bowler,
        batterRuns: persistedBall.batterRuns,
        extras: persistedBall.extras,
        extraRuns: persistedBall.extraRuns,
        totalRuns: persistedBall.totalRuns,
        isLegalDelivery: persistedBall.isLegalDelivery,
        wicket: persistedBall.wicket,
        occurredAt: persistedBall.occurredAt.toISOString(),
      });
    });

    if (!createdBall) {
      throw new Error(
        "The delivery transaction completed without producing an event.",
      );
    }

    // Both optional AI work and points calculation run after the committed ball.
    scheduleBallCommentary(createdBall);

    if (shouldScoreOver) {
      const scoringContext = {
        matchId,
        seq: createdBall.seq,
        cycle: eventCycle,
        innings: eventInnings,
        over: eventOver,
      };

      void scorePredictionsForOver(
        matchId,
        eventCycle,
        eventInnings,
        eventOver,
      ).catch((error: unknown) => {
        logger.error(
          {
            ...scoringContext,
            message:
              error instanceof Error ? error.message : "Unknown scoring error",
          },
          "Prediction scoring failed after a committed delivery",
        );
      });
    }

    return createdBall;
  } finally {
    await session.endSession();
  }
}
