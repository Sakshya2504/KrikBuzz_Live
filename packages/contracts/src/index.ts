import { z } from "zod";

// Shared validation rules keep browser and server contracts consistent.
export const matchIdSchema = z.string().trim().min(1).max(64);
export const inningsSchema = z.number().int().min(1).max(4);
export const runsBucketSchema = z.enum(["0-5", "6-10", "11+"]);

const withinBcryptLimit = (value: string): boolean =>
  new TextEncoder().encode(value).byteLength <= 72;

export const signupSchema = z
  .object({
    email: z.string().trim().email().max(254),
    password: z.string().min(8).max(72).refine(withinBcryptLimit),
    name: z.string().trim().min(2).max(60),
  })
  .strict();

export const loginSchema = z
  .object({
    email: z.string().trim().email().max(254),
    password: z.string().min(1).max(72).refine(withinBcryptLimit),
  })
  .strict();

export const extrasSchema = z
  .object({
    byes: z.number().int().min(0).max(20).default(0),
    legByes: z.number().int().min(0).max(20).default(0),
    wides: z.number().int().min(0).max(20).default(0),
    noBalls: z.number().int().min(0).max(20).default(0),
    penalty: z.number().int().min(0).max(20).default(0),
  })
  .strict()
  .superRefine((extras, context) => {
    if (extras.wides > 0 && extras.noBalls > 0) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["noBalls"],
        message: "A delivery cannot be scored as both a wide and a no-ball.",
      });
    }
    if (extras.byes > 0 && extras.legByes > 0) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["legByes"],
        message: "A delivery cannot be scored as both byes and leg-byes.",
      });
    }
    if (extras.wides > 0 && (extras.byes > 0 || extras.legByes > 0)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["wides"],
        message: "Wide extras cannot be combined with byes or leg-byes.",
      });
    }
  });

export const wicketKindSchema = z.enum([
  "bowled",
  "caught",
  "caught_and_bowled",
  "hit_the_ball_twice",
  "hit_wicket",
  "lbw",
  "obstructing_field",
  "run_out",
  "stumped",
  "timed_out",
  "retired_hurt",
  "retired_out",
]);

export const wicketInputSchema = z
  .object({
    kind: wicketKindSchema,
    playerOut: z.string().trim().min(2).max(80),
  })
  .strict();

export const deliveryInputSchema = z
  .object({
    innings: inningsSchema,
    batter: z.string().trim().min(2).max(80),
    nonStriker: z.string().trim().min(2).max(80),
    bowler: z.string().trim().min(2).max(80),
    batterRuns: z.number().int().min(0).max(6),
    extras: extrasSchema.default({
      byes: 0,
      legByes: 0,
      wides: 0,
      noBalls: 0,
      penalty: 0,
    }),
    wicket: wicketInputSchema.nullable().default(null),
  })
  .strict()
  .superRefine((delivery, context) => {
    const { extras, batterRuns, wicket } = delivery;
    const totalExtras =
      extras.byes +
      extras.legByes +
      extras.wides +
      extras.noBalls +
      extras.penalty;

    if (delivery.batter === delivery.nonStriker) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["nonStriker"],
        message: "The striker and non-striker must be different players.",
      });
    }

    if (extras.wides > 0 && batterRuns > 0) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["batterRuns"],
        message: "A wide delivery cannot also score batter runs.",
      });
    }

    if ((extras.byes > 0 || extras.legByes > 0) && batterRuns > 0) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["batterRuns"],
        message:
          "Byes and leg-byes cannot be added to batter runs on the same delivery.",
      });
    }

    if (totalExtras > 20 || batterRuns + totalExtras > 26) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["extras"],
        message: "The delivery total exceeds the supported scoring range.",
      });
    }

    if (
      extras.wides > 0 &&
      wicket &&
      !["run_out", "stumped", "obstructing_field"].includes(wicket.kind)
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["wicket"],
        message: "This dismissal is not valid from a wide delivery.",
      });
    }

    if (
      extras.noBalls > 0 &&
      wicket &&
      [
        "bowled",
        "caught",
        "caught_and_bowled",
        "lbw",
        "stumped",
        "hit_wicket",
      ].includes(wicket.kind)
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["wicket"],
        message: "This dismissal is not valid from a no-ball.",
      });
    }
  });

export type MatchId = z.infer<typeof matchIdSchema>;
export type RunsBucket = z.infer<typeof runsBucketSchema>;
export type SignupInput = z.infer<typeof signupSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type DeliveryInput = z.infer<typeof deliveryInputSchema>;

export const ballEventSchema = z
  .object({
    type: z.literal("ball"),
    matchId: matchIdSchema,
    cycle: z.number().int().min(0),
    seq: z.number().int().positive(),
    innings: inningsSchema,
    overIndex: z.number().int().min(0),
    legalBallNumber: z.number().int().min(1).max(6),
    batter: z.string().trim().min(1).max(80),
    nonStriker: z.string().trim().min(1).max(80),
    bowler: z.string().trim().min(1).max(80),
    batterRuns: z.number().int().min(0).max(6),
    extras: extrasSchema,
    extraRuns: z.number().int().min(0).max(20),
    totalRuns: z.number().int().min(0).max(26),
    isLegalDelivery: z.boolean(),
    wicket: wicketInputSchema
      .extend({ countsAsWicket: z.boolean() })
      .nullable(),
    occurredAt: z.string().datetime(),
  })
  .strict()
  .superRefine((event, context) => {
    const extraTotal =
      event.extras.byes +
      event.extras.legByes +
      event.extras.wides +
      event.extras.noBalls +
      event.extras.penalty;

    if (
      extraTotal !== event.extraRuns ||
      event.batterRuns + event.extraRuns !== event.totalRuns
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["totalRuns"],
        message: "The event run totals do not match its component runs.",
      });
    }

    const expectedLegal =
      event.extras.wides === 0 && event.extras.noBalls === 0;
    if (event.isLegalDelivery !== expectedLegal) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["isLegalDelivery"],
        message: "The legal-delivery flag does not match the extras.",
      });
    }

    if (
      event.wicket &&
      event.wicket.countsAsWicket !== (event.wicket.kind !== "retired_hurt")
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["wicket", "countsAsWicket"],
        message: "The wicket count does not match the dismissal kind.",
      });
    }
  });

export type BallEvent = z.infer<typeof ballEventSchema>;
