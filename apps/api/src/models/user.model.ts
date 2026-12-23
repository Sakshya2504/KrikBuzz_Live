import { Schema, model, type InferSchemaType } from "mongoose";

const userSchema = new Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 60,
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: 254,
    },
    passwordHash: {
      type: String,
      required: true,
      select: false,
    },
    role: {
      type: String,
      enum: ["fan", "admin"],
      default: "fan",
      required: true,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

// Do not allow public signup input to choose a role. Only the server can assign admin.
export type UserRecord = InferSchemaType<typeof userSchema>;
export const UserModel = model("User", userSchema);
