import { Router } from "express";
import { z } from "zod";
import { formatOvers } from "../cricket/scoring.js";
import { AppError } from "../lib/app-error.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { BallModel } from "../models/ball.model.js";
import { ChatMessageModel } from "../models/chat-message.model.js";
import { MatchModel } from "../models/match.model.js";
import { matchIdSchema, runsBucketSchema } from "@krikbuzz/contracts";
import { consumeChatAllowance } from "../services/chat-rate-limit.service.js";
import { moderateChatText } from "../services/chat-moderation.service.js";
import { getLeaderboard, placePrediction } from "../services/prediction.service.js";
import { simulateOneDelivery } from "../services/demo-simulator.service.js";
import { publishChatMessage } from "../realtime/hub.js";

export const matchesRouter = Router();

const sinceSchema = z.coerce.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const predictionBodySchema = z.object({
  innings: z.number().int().min(1).max(2),
  over: z.number().int().min(1).max(20),
  bucket: runsBucketSchema
}).strict();
const chatBodySchema = z.object({
  text: z.string().trim().min(1).max(400)
}).strict();

matchesRouter.get("/", async (_request, response) => {
  const matches = await MatchModel.find()
    .select("_id title format status teams innings battingTeamIndex cycle score latestSeq startedAt updatedAt")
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
      cycle: match.cycle,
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

  // This exclusive cursor returns every stored delivery after the client's last sequence.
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

matchesRouter.post("/:id/predictions", requireAuth, async (request, response, next) => {
  const matchId = matchIdSchema.safeParse(request.params.id);
  const body = predictionBodySchema.safeParse(request.body);

  if (!matchId.success || !body.success) {
    next(new AppError(400, "VALIDATION_ERROR", "The prediction request is invalid."));
    return;
  }

  try {
    const prediction = await placePrediction(
      matchId.data,
      { id: request.authUser!.id, name: request.authUser!.name },
      body.data
    );

    response.status(201).json({ prediction });
  } catch (error) {
    next(error);
  }
});

matchesRouter.get("/:id/leaderboard", async (request, response, next) => {
  const matchId = matchIdSchema.safeParse(request.params.id);
  if (!matchId.success) {
    next(new AppError(400, "VALIDATION_ERROR", "The match id is invalid."));
    return;
  }

  const exists = await MatchModel.exists({ _id: matchId.data });
  if (!exists) {
    next(new AppError(404, "MATCH_NOT_FOUND", "The requested match was not found."));
    return;
  }

  response.status(200).json({
    leaderboard: await getLeaderboard(matchId.data)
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
    next(new AppError(404, "MATCH_NOT_FOUND", "The requested match was not found."));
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
      createdAt: message.createdAt.toISOString()
    }))
  });
});

matchesRouter.post("/:id/chat", requireAuth, async (request, response, next) => {
  const matchId = matchIdSchema.safeParse(request.params.id);
  const body = chatBodySchema.safeParse(request.body);

  if (!matchId.success || !body.success) {
    next(new AppError(400, "VALIDATION_ERROR", "The chat message is invalid."));
    return;
  }

  try {
    const matchExists = await MatchModel.exists({ _id: matchId.data });
    if (!matchExists) {
      throw new AppError(404, "MATCH_NOT_FOUND", "The requested match was not found.");
    }

    const user = request.authUser!;
    consumeChatAllowance(user.id, matchId.data);
    await moderateChatText(body.data.text);

    const message = await ChatMessageModel.create({
      matchId: matchId.data,
      userId: user.id,
      userName: user.name,
      text: body.data.text,
      moderationProvider: "gemini",
      moderationCheckedAt: new Date()
    });

    const publicMessage = {
      id: String(message._id),
      matchId: message.matchId,
      userId: user.id,
      userName: user.name,
      text: message.text,
      createdAt: message.createdAt.toISOString()
    };

    publishChatMessage(publicMessage);
    response.status(201).json({ message: publicMessage });
  } catch (error) {
    next(error);
  }
});

matchesRouter.post("/:id/simulate", requireAuth, requireRole("admin"), async (request, response, next) => {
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
});
