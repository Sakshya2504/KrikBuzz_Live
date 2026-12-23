import { Schema, model, type InferSchemaType } from "mongoose";

const extrasSchema = new Schema(
  {
    byes: { type: Number, min: 0, default: 0 },
    legByes: { type: Number, min: 0, default: 0 },
    wides: { type: Number, min: 0, default: 0 },
    noBalls: { type: Number, min: 0, default: 0 },
    penalty: { type: Number, min: 0, default: 0 },
  },
  { _id: false },
);

const wicketSchema = new Schema(
  {
    kind: { type: String, required: true, trim: true, maxlength: 40 },
    playerOut: { type: String, required: true, trim: true, maxlength: 80 },
    countsAsWicket: { type: Boolean, required: true, default: true },
  },
  { _id: false },
);

const ballSchema = new Schema(
  {
    matchId: { type: String, required: true },
    providerEventKey: { type: String, default: null },
    cycle: { type: Number, required: true, min: 0, default: 0 },
    seq: { type: Number, required: true, min: 1 },
    innings: { type: Number, required: true, min: 1, max: 4 },
    overIndex: { type: Number, required: true, min: 0 },
    legalBallNumber: { type: Number, required: true, min: 1, max: 6 },
    batter: { type: String, required: true, trim: true, maxlength: 80 },
    nonStriker: { type: String, required: true, trim: true, maxlength: 80 },
    bowler: { type: String, required: true, trim: true, maxlength: 80 },
    batterRuns: { type: Number, required: true, min: 0, max: 6 },
    extras: { type: extrasSchema, required: true },
    extraRuns: { type: Number, required: true, min: 0, max: 20 },
    totalRuns: { type: Number, required: true, min: 0, max: 26 },
    isLegalDelivery: { type: Boolean, required: true },
    wicket: { type: wicketSchema, default: null },
    occurredAt: { type: Date, required: true, default: Date.now },
  },
  { timestamps: true, versionKey: false },
);

// A unique key prevents duplicate sequence numbers for one match.
ballSchema.index({ matchId: 1, seq: 1 }, { unique: true });
ballSchema.index(
  { matchId: 1, providerEventKey: 1 },
  {
    unique: true,
    partialFilterExpression: { providerEventKey: { $type: "string" } },
  },
);
ballSchema.index({ matchId: 1, cycle: 1, innings: 1, overIndex: 1, seq: 1 });

export type BallRecord = InferSchemaType<typeof ballSchema>;
export const BallModel = model("Ball", ballSchema);
