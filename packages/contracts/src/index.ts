import { z } from "zod";

// Shared validation rules keep browser and server contracts consistent.
export const matchIdSchema = z.string().trim().min(1).max(64);
export const inningsSchema = z.number().int().min(1).max(4);
export const runsBucketSchema = z.enum(["0-5", "6-10", "11+"]);

export const ballEventSchema = z.object({
  type: z.literal("ball"),
  matchId: matchIdSchema,
  seq: z.number().int().positive(),
  innings: inningsSchema,
  overIndex: z.number().int().min(0),
  legalBallNumber: z.number().int().min(0).max(6),
  batter: z.string().trim().min(1).max(80),
  bowler: z.string().trim().min(1).max(80),
  batterRuns: z.number().int().min(0).max(6),
  extraRuns: z.number().int().min(0).max(20),
  totalRuns: z.number().int().min(0).max(26),
  isLegalDelivery: z.boolean(),
  wicket: z.object({
    kind: z.string().trim().min(1).max(40),
    playerOut: z.string().trim().min(1).max(80)
  }).nullable(),
  occurredAt: z.string().datetime()
});

export type MatchId = z.infer<typeof matchIdSchema>;
export type RunsBucket = z.infer<typeof runsBucketSchema>;
export type BallEvent = z.infer<typeof ballEventSchema>;
