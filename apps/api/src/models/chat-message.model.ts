import { Schema, model, type InferSchemaType } from "mongoose";

const chatMessageSchema = new Schema(
  {
    matchId: { type: String, required: true },
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    userName: { type: String, required: true, trim: true, maxlength: 60 },
    text: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 400,
    },
    moderationProvider: { type: String, enum: ["gemini"], required: true },
    moderationCheckedAt: { type: Date, required: true, default: Date.now },
  },
  { timestamps: true, versionKey: false },
);

chatMessageSchema.index({ matchId: 1, createdAt: -1 });

export type ChatMessageRecord = InferSchemaType<typeof chatMessageSchema>;
export const ChatMessageModel = model("ChatMessage", chatMessageSchema);
