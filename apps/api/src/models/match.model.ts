import { Schema, model, type InferSchemaType } from "mongoose";

const teamSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    shortName: { type: String, required: true, trim: true, maxlength: 8 },
  },
  { _id: false },
);

const scoreSchema = new Schema(
  {
    runs: { type: Number, required: true, min: 0, default: 0 },
    wickets: { type: Number, required: true, min: 0, max: 10, default: 0 },
    legalBalls: { type: Number, required: true, min: 0, default: 0 },
    extras: { type: Number, required: true, min: 0, default: 0 },
    runRate: { type: Number, required: true, min: 0, default: 0 },
  },
  { _id: false },
);

const matchSchema = new Schema(
  {
    _id: { type: String, required: true, maxlength: 64 },
    title: { type: String, required: true, trim: true, maxlength: 120 },
    format: { type: String, enum: ["T20", "ODI", "Test"], default: "T20" },
    status: {
      type: String,
      enum: ["scheduled", "live", "completed"],
      default: "live",
    },
    source: {
      type: String,
      enum: ["demo", "cricketdata"],
      default: "demo",
      index: true,
    },
    providerMatchId: { type: String, default: null },
    providerUpdatedAt: { type: Date, default: null },
    providerFantasyEnabled: { type: Boolean, default: false },
    providerSnapshotSeq: { type: Number, required: true, min: 0, default: 0 },
    hasBallByBall: { type: Boolean, default: false },
    teams: {
      type: [teamSchema],
      required: true,
      validate: (value: unknown[]) => value.length === 2,
    },
    innings: { type: Number, required: true, min: 1, max: 4, default: 1 },
    battingTeamIndex: {
      type: Number,
      required: true,
      min: 0,
      max: 1,
      default: 0,
    },
    cycle: { type: Number, required: true, min: 0, default: 0 },
    score: { type: scoreSchema, required: true, default: () => ({}) },
    nextBallSeq: { type: Number, required: true, min: 1, default: 1 },
    latestSeq: { type: Number, required: true, min: 0, default: 0 },
    startedOverIndex: { type: Number, required: true, min: -1, default: -1 },
    predictionLockVersion: { type: Number, required: true, min: 0, default: 0 },
    startedAt: { type: Date, default: null },
  },
  { timestamps: true, versionKey: false },
);

matchSchema.index({ status: 1, updatedAt: -1 });
matchSchema.index(
  { providerMatchId: 1 },
  {
    unique: true,
    partialFilterExpression: { providerMatchId: { $type: "string" } },
  },
);

// The match document serializes ball sequence allocation and over lock transitions.
export type MatchRecord = InferSchemaType<typeof matchSchema>;
export const MatchModel = model("Match", matchSchema);
