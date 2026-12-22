import mongoose from "mongoose";
import { ballEventSchema, type BallEvent, type DeliveryInput } from "@krikbuzz/contracts";
import { AppError } from "../lib/app-error.js";
import { BallModel } from "../models/ball.model.js";
import { MatchModel } from "../models/match.model.js";
import { calculateDelivery, calculateRunRate } from "../cricket/scoring.js";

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
          { name: "Australia", shortName: "AUS" }
        ],
        innings: 1,
        battingTeamIndex: 0,
        score: { runs: 0, wickets: 0, legalBalls: 0, extras: 0, runRate: 0 },
        nextBallSeq: 1,
        latestSeq: 0,
        startedAt: new Date()
      }
    },
    { upsert: true }
  );
}

export async function recordDelivery(matchId: string, input: DeliveryInput): Promise<BallEvent> {
  const session = await mongoose.startSession();
  let createdBall: BallEvent | undefined;

  try {
    // The match document serializes sequence allocation and score updates.
    // Both the counter update and ball insert commit together on a replica set.
    await session.withTransaction(async () => {
      const match = await MatchModel.findById(matchId).session(session);
      if (!match) {
        throw new AppError(404, "MATCH_NOT_FOUND", "The requested match was not found.");
      }
      if (match.status !== "live") {
        throw new AppError(409, "MATCH_NOT_LIVE", "Deliveries can only be recorded for a live match.");
      }
      if (input.innings !== match.innings) {
        throw new AppError(409, "INNINGS_MISMATCH", "The delivery does not belong to the active innings.");
      }
      if (match.score.wickets >= 10) {
        throw new AppError(409, "INNINGS_COMPLETE", "The innings has already ended.");
      }

      const calculated = calculateDelivery(input);
      const seq = match.nextBallSeq;
      const legalBallsBeforeDelivery = match.score.legalBalls;

      match.score.runs += calculated.totalRuns;
      match.score.extras += calculated.extraRuns;
      match.score.legalBalls += calculated.isLegalDelivery ? 1 : 0;
      match.score.wickets += calculated.countsAsWicket ? 1 : 0;
      match.score.runRate = calculateRunRate(match.score.runs, match.score.legalBalls);
      match.nextBallSeq += 1;
      match.latestSeq = seq;

      await match.save({ session });

      const [ball] = await BallModel.create(
        [
          {
            matchId,
            seq,
            innings: input.innings,
            overIndex: Math.floor(legalBallsBeforeDelivery / 6),
            legalBallNumber: (legalBallsBeforeDelivery % 6) + 1,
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
            occurredAt: new Date()
          }
        ],
        { session }
      );

      if (!ball) {
        throw new Error("The delivery insert did not return a persisted record.");
      }

      const persistedBall = ball.toObject();

      // Validate the event before commit so persistence and realtime contracts cannot diverge.
      createdBall = ballEventSchema.parse({
        type: "ball",
        matchId: persistedBall.matchId,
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
        occurredAt: persistedBall.occurredAt.toISOString()
      });
    });

    if (!createdBall) {
      throw new Error("The delivery transaction completed without producing an event.");
    }

    return createdBall;
  } finally {
    await session.endSession();
  }
}

export async function setMatchStatus(matchId: string, status: "live" | "completed") {
  const match = await MatchModel.findByIdAndUpdate(
    matchId,
    { $set: { status } },
    { new: true, runValidators: true }
  );

  if (!match) {
    throw new AppError(404, "MATCH_NOT_FOUND", "The requested match was not found.");
  }

  return match;
}
