import { Schema, model, type InferSchemaType } from "mongoose";

const matchInsightSchema = new Schema(
  {
    matchId: { type: String, required: true, maxlength: 64 },
    kind: { type: String, enum: ["commentary"], required: true },
    sourceKind: {
      type: String,
      enum: ["delivery", "snapshot"],
      default: "delivery",
    },
    content: {
      type: String,
      required: true,
      trim: true,
      minlength: 12,
      maxlength: 320,
    },
    sourceSeq: { type: Number, required: true, min: 1 },
    innings: { type: Number, required: true, min: 1, max: 4 },
    generatedAt: { type: Date, required: true, default: Date.now },
  },
  { timestamps: true, versionKey: false },
);

// One generated insight per delivery avoids duplicate commentary after retries.
matchInsightSchema.index(
  { matchId: 1, kind: 1, sourceKind: 1, sourceSeq: 1 },
  { unique: true },
);
matchInsightSchema.index({ matchId: 1, generatedAt: -1 });

export type MatchInsightRecord = InferSchemaType<typeof matchInsightSchema>;
export const MatchInsightModel = model("MatchInsight", matchInsightSchema);
