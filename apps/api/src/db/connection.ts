import mongoose from "mongoose";
import { env } from "../config/env.js";
import { logger } from "../lib/logger.js";
import { BallModel } from "../models/ball.model.js";
import { ChatMessageModel } from "../models/chat-message.model.js";
import { MatchModel } from "../models/match.model.js";
import { MatchInsightModel } from "../models/match-insight.model.js";
import { PredictionModel } from "../models/prediction.model.js";
import { SimulatorLeaseModel } from "../models/simulator-lease.model.js";
import { UserModel } from "../models/user.model.js";

export async function connectDatabase(): Promise<void> {
  mongoose.set("strictQuery", true);

  await mongoose.connect(env.MONGO_URI, {
    serverSelectionTimeoutMS: 12_000,
    maxPoolSize: 50,
    minPoolSize: env.isProduction ? 5 : 1,
    autoIndex: false,
  });

  // Explicit index creation makes uniqueness and realtime query plans predictable.
  await Promise.all([
    UserModel.createIndexes(),
    MatchModel.createIndexes(),
    MatchInsightModel.createIndexes(),
    BallModel.createIndexes(),
    PredictionModel.createIndexes(),
    ChatMessageModel.createIndexes(),
    SimulatorLeaseModel.createIndexes(),
  ]);

  logger.info("MongoDB connection and required indexes are ready");
}

export async function disconnectDatabase(): Promise<void> {
  await mongoose.disconnect();
  logger.info("MongoDB connection closed");
}
