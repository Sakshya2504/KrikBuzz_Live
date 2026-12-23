import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { parseRealtimeEnvelope } from "./redis-bus.js";

test("the Redis bus accepts valid ball events", () => {
  const envelope = parseRealtimeEnvelope({
    instanceId: randomUUID(),
    event: {
      type: "ball",
      matchId: "demo",
      cycle: 0,
      seq: 10,
      innings: 1,
      overIndex: 1,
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
      occurredAt: new Date().toISOString(),
    },
  });

  assert.ok(envelope);
  assert.equal(envelope.event.type, "ball");
});

test("the Redis bus rejects malformed and untrusted event payloads", () => {
  assert.equal(
    parseRealtimeEnvelope({ instanceId: "not-a-uuid", event: {} }),
    null,
  );
  assert.equal(
    parseRealtimeEnvelope({
      instanceId: randomUUID(),
      event: {
        type: "chat",
        message: { text: "missing the rest of the message" },
      },
    }),
    null,
  );
});

test("the Redis bus accepts a synchronization signal after reconnect", () => {
  const envelope = parseRealtimeEnvelope({
    instanceId: randomUUID(),
    event: { type: "sync" },
  });

  assert.ok(envelope);
  assert.equal(envelope.event.type, "sync");
});
