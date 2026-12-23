import { Router } from "express";
import { z } from "zod";
import { formatOvers } from "../cricket/scoring.js";
import { AppError } from "../lib/app-error.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { createDistributedRateLimit } from "../middleware/distributed-rate-limit.js";
import { BallModel } from "../models/ball.model.js";
import { ChatMessageModel } from "../models/chat-message.model.js";
import { MatchInsightModel } from "../models/match-insight.model.js";
import { MatchModel } from "../models/match.model.js";
import { matchIdSchema, runsBucketSchema } from "@krikbuzz/contracts";
import { consumeChatAllowance } from "../services/chat-rate-limit.service.js";
import { moderateChatText } from "../services/chat-moderation.service.js";
import { askMatchQuestion } from "../services/gemini-match-intelligence.service.js";
import {
  getLeaderboard,
  placePrediction,
} from "../services/prediction.service.js";
import { simulateOneDelivery } from "../services/demo-simulator.service.js";
import { publishChatMessage } from "../realtime/hub.js";

export const matchesRouter = Router();

const sinceSchema = z.coerce.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const predictionBodySchema = z
  .object({
    innings: z.number().int().min(1).max(4),
    over: z.number().int().min(1).max(450),
    bucket: runsBucketSchema,
  })
  .strict();
const chatBodySchema = z
  .object({
    text: z.string().trim().min(1).max(400),
  })
  .strict();
const askBodySchema = z
  .object({
    question: z.string().trim().min(8).max(500),
  })
  .strict();

const askRateLimiter = createDistributedRateLimit({
  scope: "ask",
  windowMs: 60_000,
  limit: 8,
  code: "ASK_RATE_LIMITED",
  message: "You have reached the match question limit. Try again in a minute.",
  identity: (request) => request.authUser?.id ?? request.ip ?? "unknown",
});

matchesRouter.get("/", async (_request, response) => {
  const matches = await MatchModel.find()
    .select(
      "_id title format status source providerMatchId providerUpdatedAt providerFantasyEnabled providerSnapshotSeq hasBallByBall teams innings battingTeamIndex cycle score latestSeq startedOverIndex startedAt updatedAt",
    )
    .sort({ updatedAt: -1 })
    .lean();

  response.status(200).json({
    matches: matches.map((match) => ({
      id: match._id,
      title: match.title,
      format: match.format,
      status: match.status,
      source: match.source ?? "demo",
      providerMatchId: match.providerMatchId ?? null,
      providerUpdatedAt: match.providerUpdatedAt?.toISOString() ?? null,
      providerFantasyEnabled: match.providerFantasyEnabled ?? false,
      providerSnapshotSeq:
        match.source === "cricketdata"
          ? (match.providerSnapshotSeq ?? 0)
          : null,
      hasBallByBall:
        match.source === "cricketdata" ? match.hasBallByBall : true,
      predictionsEnabled: match.source !== "cricketdata" || match.hasBallByBall,
      teams: match.teams,
      innings: match.innings,
      battingTeamIndex: match.battingTeamIndex,
      cycle: match.cycle,
      score: {
        ...match.score,
        overs: formatOvers(match.score.legalBalls),
      },
      predictionOver: Math.floor(match.score.legalBalls / 6) + 1,
      predictionOpen: (() => {
        const maximumOvers =
          match.format === "T20" ? 20 : match.format === "ODI" ? 50 : 450;
        const nextOver = Math.floor(match.score.legalBalls / 6) + 1;
        return (
          (match.source !== "cricketdata" || match.hasBallByBall) &&
          match.status === "live" &&
          match.score.wickets < 10 &&
          match.score.legalBalls < maximumOvers * 6 &&
          match.startedOverIndex < nextOver - 1 &&
          nextOver <= maximumOvers
        );
      })(),
      latestSeq: match.latestSeq,
      startedAt: match.startedAt,
    })),
  });
});

matchesRouter.get("/:id/balls", async (request, response, next) => {
  const matchId = matchIdSchema.safeParse(request.params.id);
  const since = sinceSchema.safeParse(request.query.since ?? "0");

  if (!matchId.success || !since.success) {
    next(
      new AppError(
        400,
        "VALIDATION_ERROR",
        "The match id or sequence cursor is invalid.",
      ),
    );
    return;
  }

  const match = await MatchModel.findById(matchId.data)
    .select("source hasBallByBall")
    .lean();
  if (!match) {
    next(
      new AppError(
        404,
        "MATCH_NOT_FOUND",
        "The requested match was not found.",
      ),
    );
    return;
  }

  // This exclusive cursor returns every stored delivery after the client's last sequence.
  const balls = await BallModel.find({
    matchId: matchId.data,
    seq: { $gt: since.data },
  })
    .sort({ seq: 1 })
    .lean();

  response.status(200).json({
    source: match.source ?? "demo",
    ballByBallAvailable:
      match.source === "cricketdata" ? match.hasBallByBall : true,
    balls: balls.map((ball) => ({
      type: "ball",
      matchId: ball.matchId,
      cycle: ball.cycle,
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
      occurredAt: ball.occurredAt.toISOString(),
    })),
  });
});

matchesRouter.post(
  "/:id/predictions",
  requireAuth,
  requireRole("fan"),
  async (request, response, next) => {
    const matchId = matchIdSchema.safeParse(request.params.id);
    const body = predictionBodySchema.safeParse(request.body);

    if (!matchId.success || !body.success) {
      next(
        new AppError(
          400,
          "VALIDATION_ERROR",
          "The prediction request is invalid.",
        ),
      );
      return;
    }

    try {
      const prediction = await placePrediction(
        matchId.data,
        { id: request.authUser!.id, name: request.authUser!.name },
        body.data,
      );

      response.status(201).json({ prediction });
    } catch (error) {
      next(error);
    }
  },
);

matchesRouter.get("/:id/leaderboard", async (request, response, next) => {
  const matchId = matchIdSchema.safeParse(request.params.id);
  if (!matchId.success) {
    next(new AppError(400, "VALIDATION_ERROR", "The match id is invalid."));
    return;
  }

  const exists = await MatchModel.exists({ _id: matchId.data });
  if (!exists) {
    next(
      new AppError(
        404,
        "MATCH_NOT_FOUND",
        "The requested match was not found.",
      ),
    );
    return;
  }

  response.status(200).json({
    leaderboard: await getLeaderboard(matchId.data),
  });
});

matchesRouter.get("/:id/chat", async (request, response, next) => {
  const matchId = matchIdSchema.safeParse(request.params.id);
  if (!matchId.success) {
    next(new AppError(400, "VALIDATION_ERROR", "The match id is invalid."));
    return;
  }

  const exists = await MatchModel.exists({ _id: matchId.data });
  if (!exists) {
    next(
      new AppError(
        404,
        "MATCH_NOT_FOUND",
        "The requested match was not found.",
      ),
    );
    return;
  }

  const messages = await ChatMessageModel.find({ matchId: matchId.data })
    .sort({ createdAt: -1 })
    .limit(50)
    .lean();

  response.status(200).json({
    messages: messages.reverse().map((message) => ({
      id: String(message._id),
      matchId: message.matchId,
      userId: String(message.userId),
      userName: message.userName,
      text: message.text,
      createdAt: message.createdAt.toISOString(),
    })),
  });
});

matchesRouter.get("/:id/commentary", async (request, response, next) => {
  const matchId = matchIdSchema.safeParse(request.params.id);
  if (!matchId.success) {
    next(new AppError(400, "VALIDATION_ERROR", "The match id is invalid."));
    return;
  }

  const exists = await MatchModel.exists({ _id: matchId.data });
  if (!exists) {
    next(
      new AppError(
        404,
        "MATCH_NOT_FOUND",
        "The requested match was not found.",
      ),
    );
    return;
  }

  const entries = await MatchInsightModel.find({
    matchId: matchId.data,
    kind: "commentary",
  })
    .sort({ generatedAt: -1 })
    .limit(20)
    .lean();

  response.status(200).json({
    commentary: entries.reverse().map((entry) => ({
      id: String(entry._id),
      matchId: entry.matchId,
      text: entry.content,
      sourceKind: entry.sourceKind ?? "delivery",
      sourceSeq:
        entry.sourceKind === "snapshot"
          ? entry.sourceSeq - 1_000_000_000
          : entry.sourceSeq,
      innings: entry.innings,
      createdAt: entry.generatedAt.toISOString(),
    })),
  });
});

matchesRouter.post(
  "/:id/ask",
  requireAuth,
  requireRole("fan"),
  askRateLimiter,
  async (request, response, next) => {
    const matchId = matchIdSchema.safeParse(request.params.id);
    const body = askBodySchema.safeParse(request.body);

    if (!matchId.success || !body.success) {
      next(
        new AppError(400, "VALIDATION_ERROR", "The match question is invalid."),
      );
      return;
    }

    try {
      const result = await askMatchQuestion(matchId.data, body.data.question);
      response.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
);

matchesRouter.post(
  "/:id/chat",
  requireAuth,
  requireRole("fan"),
  async (request, response, next) => {
    const matchId = matchIdSchema.safeParse(request.params.id);
    const body = chatBodySchema.safeParse(request.body);

    if (!matchId.success || !body.success) {
      next(
        new AppError(400, "VALIDATION_ERROR", "The chat message is invalid."),
      );
      return;
    }

    try {
      const matchExists = await MatchModel.exists({ _id: matchId.data });
      if (!matchExists) {
        throw new AppError(
          404,
          "MATCH_NOT_FOUND",
          "The requested match was not found.",
        );
      }

      const user = request.authUser!;
      await consumeChatAllowance(user.id, matchId.data);
      await moderateChatText(body.data.text);

      const message = await ChatMessageModel.create({
        matchId: matchId.data,
        userId: user.id,
        userName: user.name,
        text: body.data.text,
        moderationProvider: "gemini",
        moderationCheckedAt: new Date(),
      });

      const publicMessage = {
        id: String(message._id),
        matchId: message.matchId,
        userId: user.id,
        userName: user.name,
        text: message.text,
        createdAt: message.createdAt.toISOString(),
      };

      publishChatMessage(publicMessage);
      response.status(201).json({ message: publicMessage });
    } catch (error) {
      next(error);
    }
  },
);

matchesRouter.post(
  "/:id/simulate",
  requireAuth,
  requireRole("admin"),
  async (request, response, next) => {
    const matchId = matchIdSchema.safeParse(request.params.id);
    if (!matchId.success) {
      next(new AppError(400, "VALIDATION_ERROR", "The match id is invalid."));
      return;
    }

    try {
      const ball = await simulateOneDelivery(matchId.data);
      response.status(201).json({ ball });
    } catch (error) {
      next(error);
    }
  },
);
