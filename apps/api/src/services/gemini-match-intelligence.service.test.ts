import assert from "node:assert/strict";
import test from "node:test";
import { ballEventSchema } from "@krikbuzz/contracts";
import { toBallEvent } from "../realtime/hub.js";
import { shouldGenerateCommentary } from "./gemini-match-intelligence.service.js";

test("commentary is scheduled for wickets, boundaries and completed overs", () => {
  assert.equal(
    shouldGenerateCommentary({
      wicket: { kind: "bowled", playerOut: "Batter", countsAsWicket: true },
      batterRuns: 0,
      isLegalDelivery: true,
      legalBallNumber: 2,
    }),
    true,
  );
  assert.equal(
    shouldGenerateCommentary({
      wicket: null,
      batterRuns: 4,
      isLegalDelivery: true,
      legalBallNumber: 4,
    }),
    true,
  );
  assert.equal(
    shouldGenerateCommentary({
      wicket: null,
      batterRuns: 1,
      isLegalDelivery: true,
      legalBallNumber: 6,
    }),
    true,
  );
});

test("routine dot balls do not schedule a Gemini call", () => {
  assert.equal(
    shouldGenerateCommentary({
      wicket: null,
      batterRuns: 0,
      isLegalDelivery: true,
      legalBallNumber: 2,
    }),
    false,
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
    occurredAt: new Date().toISOString(),
  });

  assert.equal(event.cycle, 3);
  assert.throws(() => ballEventSchema.parse({ ...event, cycle: -1 }));
});

test("replay serialization strips MongoDB metadata from strict ball events", () => {
  const now = new Date();
  const persistedBall = {
    matchId: "demo",
    cycle: 2,
    seq: 90,
    innings: 2,
    overIndex: 3,
    legalBallNumber: 4,
    batter: "Aarav Sharma",
    nonStriker: "Kabir Singh",
    bowler: "Arjun Mehta",
    batterRuns: 4,
    extras: { byes: 0, legByes: 0, wides: 0, noBalls: 0, penalty: 0 },
    extraRuns: 0,
    totalRuns: 4,
    isLegalDelivery: true,
    wicket: null,
    occurredAt: now,
    _id: "mongo-document-id",
    createdAt: now,
    updatedAt: now,
  } as Parameters<typeof toBallEvent>[0];

  const event = toBallEvent(persistedBall);
  assert.equal(event.cycle, 2);
  assert.equal(event.seq, 90);
  assert.equal("_id" in event, false);
  assert.equal("createdAt" in event, false);
});
