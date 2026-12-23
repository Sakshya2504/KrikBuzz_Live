import mongoose from "mongoose";
import { z } from "zod";
import {
  ballEventSchema,
  deliveryInputSchema,
  type BallEvent,
} from "@krikbuzz/contracts";
import { calculateDelivery } from "../cricket/scoring.js";
import { AppError } from "../lib/app-error.js";
import { logger } from "../lib/logger.js";
import { BallModel } from "../models/ball.model.js";
import { MatchModel } from "../models/match.model.js";
import { publishBall } from "../realtime/hub.js";
import { scheduleBallCommentary } from "./gemini-match-intelligence.service.js";
import { scorePredictionsForOver } from "./prediction.service.js";

const normalizedDeliverySchema = z
  .object({
    providerEventKey: z.string().trim().min(1).max(200),
    overIndex: z.number().int().min(0).max(999),
    legalBallNumber: z.number().int().min(1).max(6),
    occurredAt: z.string().datetime().optional(),
    completesOver: z.boolean().default(false),
    delivery: z.unknown(),
  })
  .strict();

export interface NormalizedProviderDelivery {
  providerEventKey: string;
  overIndex: number;
  legalBallNumber: number;
  occurredAt?: string;
  completesOver?: boolean;
  delivery: unknown;
}

export interface ProviderDeliveryImportResult {
  inserted: number;
  duplicates: number;
  latestSeq: number;
}

/**
 * Persists only provider-normalized, validated delivery events. This is the
 * durable ingestion boundary used by a provider-specific payload adapter.
 * Score snapshots must never be passed here or expanded into artificial balls.
 */
export async function importProviderDeliveries(
  matchId: string,
  incoming: NormalizedProviderDelivery[],
): Promise<ProviderDeliveryImportResult> {
  if (incoming.length > 2_000) {
    throw new AppError(
      413,
      "PROVIDER_BATCH_TOO_LARGE",
      "The provider delivery batch exceeds the supported size.",
    );
  }

  const normalized = incoming.map((candidate, index) => {
    const parsed = normalizedDeliverySchema.safeParse(candidate);
    if (!parsed.success) {
      throw new AppError(
        502,
        "PROVIDER_DELIVERY_INVALID",
        "The provider returned an invalid delivery record at position " +
          index +
          ".",
      );
    }
    const delivery = deliveryInputSchema.safeParse(parsed.data.delivery);
    if (!delivery.success) {
      throw new AppError(
        502,
        "PROVIDER_DELIVERY_INVALID",
        "The provider delivery could not be validated against the cricket scoring rules.",
      );
    }
    return {
      ...parsed.data,
      delivery: delivery.data,
      occurredAt: parsed.data.occurredAt
        ? new Date(parsed.data.occurredAt)
        : new Date(),
    };
  });

  let inserted = 0;
  let duplicates = 0;
  const completedOvers = new Map<
    string,
    { cycle: number; innings: number; overIndex: number }
  >();
  let latestSeq = 0;

  for (const item of normalized) {
    const session = await mongoose.startSession();
    let createdEvent: BallEvent | undefined;
    let duplicate = false;

    try {
      await session.withTransaction(async () => {
        const match = await MatchModel.findById(matchId).session(session);
        if (!match || match.source !== "cricketdata") {
          throw new AppError(
            404,
            "EXTERNAL_MATCH_NOT_FOUND",
            "The external match was not found.",
          );
        }
        if (match.status !== "live" && match.status !== "completed") {
          throw new AppError(
            409,
            "MATCH_NOT_STARTED",
            "Deliveries cannot be imported before the match starts.",
          );
        }

        const alreadyImported = await BallModel.exists({
          matchId,
          providerEventKey: item.providerEventKey,
        }).session(session);
        if (alreadyImported) {
          duplicate = true;
          return;
        }

        const delivery = item.delivery;
        const calculated = calculateDelivery(delivery);
        const seq = match.nextBallSeq;

        const [ball] = await BallModel.create(
          [
            {
              matchId,
              providerEventKey: item.providerEventKey,
              cycle: match.cycle,
              seq,
              innings: delivery.innings,
              overIndex: item.overIndex,
              legalBallNumber: item.legalBallNumber,
              batter: delivery.batter,
              nonStriker: delivery.nonStriker,
              bowler: delivery.bowler,
              batterRuns: delivery.batterRuns,
              extras: delivery.extras,
              extraRuns: calculated.extraRuns,
              totalRuns: calculated.totalRuns,
              isLegalDelivery: calculated.isLegalDelivery,
              wicket: delivery.wicket
                ? {
                    ...delivery.wicket,
                    countsAsWicket: calculated.countsAsWicket,
                  }
                : null,
              occurredAt: item.occurredAt,
            },
          ],
          { session },
        );

        if (!ball) {
          throw new Error(
            "The provider delivery insert did not return a persisted record.",
          );
        }

        match.nextBallSeq = seq + 1;
        match.latestSeq = seq;
        match.hasBallByBall = true;
        if (delivery.innings === match.innings) {
          match.startedOverIndex = Math.max(
            match.startedOverIndex,
            item.overIndex,
          );
          const legalBallsAfterEvent =
            item.overIndex * 6 +
            item.legalBallNumber -
            (calculated.isLegalDelivery ? 0 : 1);
          match.score.legalBalls = Math.max(
            match.score.legalBalls,
            legalBallsAfterEvent,
          );
        }
        await match.save({ session });

        const persisted = ball.toObject();
        createdEvent = ballEventSchema.parse({
          type: "ball",
          matchId: persisted.matchId,
          cycle: persisted.cycle,
          seq: persisted.seq,
          innings: persisted.innings,
          overIndex: persisted.overIndex,
          legalBallNumber: persisted.legalBallNumber,
          batter: persisted.batter,
          nonStriker: persisted.nonStriker,
          bowler: persisted.bowler,
          batterRuns: persisted.batterRuns,
          extras: persisted.extras,
          extraRuns: persisted.extraRuns,
          totalRuns: persisted.totalRuns,
          isLegalDelivery: persisted.isLegalDelivery,
          wicket: persisted.wicket,
          occurredAt: persisted.occurredAt.toISOString(),
        });
      });
    } catch (error) {
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === 11000
      ) {
        const providerEventAlreadyExists = await BallModel.exists({
          matchId,
          providerEventKey: item.providerEventKey,
        });
        if (providerEventAlreadyExists) {
          duplicate = true;
        } else {
          // A duplicate sequence or another unique-index failure is not an
          // idempotent replay; surface it rather than silently dropping a ball.
          throw error;
        }
      } else {
        throw error;
      }
    } finally {
      await session.endSession();
    }

    if (duplicate) {
      duplicates += 1;
      continue;
    }

    if (createdEvent) {
      inserted += 1;
      latestSeq = Math.max(latestSeq, createdEvent.seq);
      publishBall(createdEvent);
      scheduleBallCommentary(createdEvent);

      if (item.completesOver) {
        completedOvers.set(
          [
            matchId,
            createdEvent.cycle,
            createdEvent.innings,
            createdEvent.overIndex,
          ].join(":"),
          {
            cycle: createdEvent.cycle,
            innings: createdEvent.innings,
            overIndex: createdEvent.overIndex,
          },
        );
      }
    }
  }

  for (const completed of completedOvers.values()) {
    try {
      await scorePredictionsForOver(
        matchId,
        completed.cycle,
        completed.innings,
        completed.overIndex,
      );
    } catch (error) {
      logger.error(
        {
          matchId,
          innings: completed.innings,
          overIndex: completed.overIndex,
          message:
            error instanceof Error
              ? error.message
              : "Unknown prediction scoring error",
        },
        "Provider-completed over predictions could not be scored",
      );
    }
  }

  const latestMatch = await MatchModel.findById(matchId)
    .select("latestSeq")
    .lean();
  latestSeq = latestMatch?.latestSeq ?? latestSeq;

  return { inserted, duplicates, latestSeq };
}
