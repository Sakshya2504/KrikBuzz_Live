import mongoose from "mongoose";
import { env } from "../config/env.js";
import { logger } from "../lib/logger.js";
import { BallModel } from "../models/ball.model.js";
import { MatchModel } from "../models/match.model.js";
import { UserModel } from "../models/user.model.js";

export async function connectDatabase(): Promise<void> {
  mongoose.set("strictQuery", true);

  await mongoose.connect(env.MONGO_URI, {
    serverSelectionTimeoutMS: 12_000,
    maxPoolSize: 50,
    minPoolSize: env.isProduction ? 5 : 1,
    autoIndex: false
  });

  // Create declared indexes explicitly, including the unique sequence and email indexes.
  await Promise.all([
    UserModel.createIndexes(),
    MatchModel.createIndexes(),
    BallModel.createIndexes()
  ]);

  logger.info("MongoDB connection and required indexes are ready");
}

export async function disconnectDatabase(): Promise<void> {
  await mongoose.disconnect();
  logger.info("MongoDB connection closed");
}
