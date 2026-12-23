import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import {
  clearLocalRateLimitState,
  consumeFixedWindow,
  consumeSlidingWindow,
} from "./rate-limit.service.js";

test("fixed-window throttling blocks the first request above the limit", async () => {
  clearLocalRateLimitState();
  const identity = "fixed-" + randomUUID();
  const start = 1_000_000;

  assert.equal(
    (await consumeFixedWindow("test", identity, 2, 60_000, start)).allowed,
    true,
  );
  assert.equal(
    (await consumeFixedWindow("test", identity, 2, 60_000, start + 1))
      .remaining,
    0,
  );
  const blocked = await consumeFixedWindow(
    "test",
    identity,
    2,
    60_000,
    start + 2,
  );

  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterMs > 0);
  assert.equal(
    (await consumeFixedWindow("test", identity, 2, 60_000, start + 60_001))
      .allowed,
    true,
  );
});

test("sliding-window throttling expires entries individually", async () => {
  clearLocalRateLimitState();
  const identity = "sliding-" + randomUUID();
  const start = 2_000_000;

  for (let index = 0; index < 3; index += 1) {
    assert.equal(
      (
        await consumeSlidingWindow(
          "test",
          identity,
          3,
          10_000,
          start + index * 100,
        )
      ).allowed,
      true,
    );
  }

  const blocked = await consumeSlidingWindow(
    "test",
    identity,
    3,
    10_000,
    start + 350,
  );
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterMs > 0);

  const available = await consumeSlidingWindow(
    "test",
    identity,
    3,
    10_000,
    start + 10_001,
  );
  assert.equal(available.allowed, true);
});

test("different identities receive independent counters", async () => {
  clearLocalRateLimitState();

  const first = await consumeFixedWindow("test", "first", 1, 60_000, 5_000);
  const second = await consumeFixedWindow("test", "second", 1, 60_000, 5_000);

  assert.equal(first.allowed, true);
  assert.equal(second.allowed, true);
});
