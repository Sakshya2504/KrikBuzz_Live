import { Schema, model, type InferSchemaType } from "mongoose";

const predictionSchema = new Schema(
  {
    matchId: { type: String, required: true },
    cycle: { type: Number, required: true, min: 0, default: 0 },
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    userName: { type: String, required: true, trim: true, maxlength: 60 },
    innings: { type: Number, required: true, min: 1, max: 4 },
    over: { type: Number, required: true, min: 0 },
    bucket: { type: String, enum: ["0-5", "6-10", "11+"], required: true },
    actualBucket: {
      type: String,
      enum: ["0-5", "6-10", "11+", null],
      default: null,
    },
    points: { type: Number, required: true, min: 0, default: 0 },
    scored: { type: Boolean, required: true, default: false },
    scoredAt: { type: Date, default: null },
  },
  { timestamps: true, versionKey: false },
);

// This unique index prevents duplicate submissions by one fan for one over.
predictionSchema.index(
  { matchId: 1, cycle: 1, innings: 1, over: 1, userId: 1 },
  { unique: true },
);
predictionSchema.index({ matchId: 1, points: -1, createdAt: 1 });

export type PredictionRecord = InferSchemaType<typeof predictionSchema>;
export const PredictionModel = model("Prediction", predictionSchema);
