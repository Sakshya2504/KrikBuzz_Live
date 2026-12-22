import assert from "node:assert/strict";
import test from "node:test";
import { ballEventSchema } from "@krikbuzz/contracts";
import { shouldGenerateCommentary } from "./gemini-match-intelligence.service.js";

test("commentary is scheduled for wickets, boundaries and completed overs", () => {
  assert.equal(
    shouldGenerateCommentary({
      wicket: { kind: "bowled", playerOut: "Batter", countsAsWicket: true },
      batterRuns: 0,
      isLegalDelivery: true,
      legalBallNumber: 2
    }),
    true
  );
  assert.equal(
    shouldGenerateCommentary({
      wicket: null,
      batterRuns: 4,
      isLegalDelivery: true,
      legalBallNumber: 4
    }),
    true
  );
  assert.equal(
    shouldGenerateCommentary({
      wicket: null,
      batterRuns: 1,
      isLegalDelivery: true,
      legalBallNumber: 6
    }),
    true
  );
});

test("routine dot balls do not schedule a Gemini call", () => {
  assert.equal(
    shouldGenerateCommentary({
      wicket: null,
      batterRuns: 0,
      isLegalDelivery: true,
      legalBallNumber: 2
    }),
    false
  );
});

test("ball events include a non-negative demo cycle number", () => {
  const event = ballEventSchema.parse({
    type: "ball",
    matchId: "demo",
    cycle: 3,
    seq: 42,
    innings: 1,
    overIndex: 0,
    legalBallNumber: 1,
    batter: "Aarav Sharma",
    nonStriker: "Kabir Singh",
    bowler: "Arjun Mehta",
    batterRuns: 1,
    extras: { byes: 0, legByes: 0, wides: 0, noBalls: 0, penalty: 0 },
    extraRuns: 0,
    totalRuns: 1,
    isLegalDelivery: true,
    wicket: null,
    occurredAt: new Date().toISOString()
  });

  assert.equal(event.cycle, 3);
  assert.throws(() => ballEventSchema.parse({ ...event, cycle: -1 }));
});
