import mongoose from "mongoose";
import type { RunsBucket } from "@krikbuzz/contracts";
import { AppError } from "../lib/app-error.js";
import { BallModel } from "../models/ball.model.js";
import { MatchModel } from "../models/match.model.js";
import { PredictionModel } from "../models/prediction.model.js";
import { publishLeaderboard } from "../realtime/hub.js";

export interface PredictionInput {
  innings: number;
  /** Cricket over number, starting at 1 for the first over. */
  over: number;
  bucket: RunsBucket;
}

export function bucketRuns(runs: number): RunsBucket {
  if (runs <= 5) return "0-5";
  if (runs <= 10) return "6-10";
  return "11+";
}

/** Convert completed legal balls into the next cricket over number. */
export function getNextOverNumber(legalBalls: number): number {
  return Math.floor(legalBalls / 6) + 1;
}

/** A prediction is open only until the first delivery of that over is recorded. */
export function isPredictionOpen(
  legalBalls: number,
  startedOverIndex: number,
  requestedOver: number,
): boolean {
  return (
    requestedOver === getNextOverNumber(legalBalls) &&
    startedOverIndex < requestedOver - 1
  );
}

const bucketOrder: RunsBucket[] = ["0-5", "6-10", "11+"];

export function scorePrediction(
  predicted: RunsBucket,
  actual: RunsBucket,
): number {
  if (predicted === actual) return 10;
  const distance = Math.abs(
    bucketOrder.indexOf(predicted) - bucketOrder.indexOf(actual),
  );
  return distance === 1 ? 3 : 0;
}

export async function placePrediction(
  matchId: string,
  user: { id: string; name: string },
  input: PredictionInput,
) {
  const session = await mongoose.startSession();
  let created: unknown;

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
          "Predictions are only open for live matches.",
        );
      }
      if (match.source === "cricketdata" && !match.hasBallByBall) {
        throw new AppError(
          409,
          "BALL_BY_BALL_REQUIRED",
          "Predictions are unavailable for this external match until verified ball-by-ball data is connected.",
        );
      }
      if (input.innings !== match.innings) {
        throw new AppError(
          409,
          "INNINGS_MISMATCH",
          "Predictions must target the active innings.",
        );
      }

      const maximumOvers =
        match.format === "T20" ? 20 : match.format === "ODI" ? 50 : 450;
      if (input.over > maximumOvers) {
        throw new AppError(
          400,
          "PREDICTION_OVER_INVALID",
          "The requested over is outside this match format.",
        );
      }

      // The public API uses cricket's familiar one-based over numbers.
      if (
        !isPredictionOpen(
          match.score.legalBalls,
          match.startedOverIndex,
          input.over,
        )
      ) {
        if (input.over !== getNextOverNumber(match.score.legalBalls)) {
          throw new AppError(
            409,
            "PREDICTION_OVER_INVALID",
            "Predictions must target the next unstarted over.",
          );
        }
        throw new AppError(
          409,
          "PREDICTION_LOCKED",
          "Predictions are locked once an over has started.",
        );
      }

      // A write to the match document makes this transaction conflict with the first ball of the over.
      match.predictionLockVersion += 1;
      await match.save({ session });

      const [prediction] = await PredictionModel.create(
        [
          {
            matchId,
            cycle: match.cycle,
            userId: new mongoose.Types.ObjectId(user.id),
            userName: user.name,
            innings: input.innings,
            over: input.over - 1,
            bucket: input.bucket,
            actualBucket: null,
            points: 0,
            scored: false,
          },
        ],
        { session },
      );

      created = prediction?.toObject();
    });
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === 11000
    ) {
      throw new AppError(
        409,
        "PREDICTION_ALREADY_SUBMITTED",
        "You have already predicted this over.",
      );
    }
    throw error;
  } finally {
    await session.endSession();
  }

  return created;
}

export async function scorePredictionsForOver(
  matchId: string,
  cycle: number,
  innings: number,
  overIndex: number,
): Promise<void> {
  const totals = await BallModel.aggregate<{ runs: number }>([
    { $match: { matchId, cycle, innings, overIndex } },
    { $group: { _id: null, runs: { $sum: "$totalRuns" } } },
  ]);

  const actualBucket = bucketRuns(totals[0]?.runs ?? 0);
  const pending = await PredictionModel.find({
    matchId,
    cycle,
    innings,
    over: overIndex,
    scored: false,
  }).select("_id bucket");

  if (pending.length === 0) return;

  const scoredAt = new Date();
  await PredictionModel.bulkWrite(
    pending.map((prediction) => ({
      updateOne: {
        filter: { _id: prediction._id, scored: false },
        update: {
          $set: {
            actualBucket,
            points: scorePrediction(
              prediction.bucket as RunsBucket,
              actualBucket,
            ),
            scored: true,
            scoredAt,
          },
        },
      },
    })),
  );

  // Fans subscribed to the match receive fresh leaderboard points after scoring.
  publishLeaderboard(matchId, await getLeaderboard(matchId));
}

export async function getLeaderboard(matchId: string) {
  return PredictionModel.aggregate([
    { $match: { matchId } },
    {
      $group: {
        _id: "$userId",
        points: { $sum: "$points" },
        predictions: { $sum: 1 },
        exactPredictions: {
          $sum: { $cond: [{ $eq: ["$bucket", "$actualBucket"] }, 1, 0] },
        },
      },
    },
    { $sort: { points: -1, exactPredictions: -1, predictions: 1, _id: 1 } },
    { $limit: 100 },
    {
      $lookup: {
        from: "users",
        localField: "_id",
        foreignField: "_id",
        as: "user",
      },
    },
    { $unwind: "$user" },
    {
      $project: {
        _id: 0,
        userId: { $toString: "$_id" },
        name: "$user.name",
        points: 1,
        predictions: 1,
        exactPredictions: 1,
      },
    },
  ]);
}
