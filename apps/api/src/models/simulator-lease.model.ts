import { Schema, model } from "mongoose";

const simulatorLeaseSchema = new Schema(
  {
    _id: { type: String, required: true },
    ownerId: { type: String, required: true },
    leaseExpiresAt: { type: Date, required: true },
  },
  { timestamps: true, versionKey: false },
);

// A lease prevents multiple API replicas from independently generating the same demo match.
export const SimulatorLeaseModel = model(
  "SimulatorLease",
  simulatorLeaseSchema,
);
