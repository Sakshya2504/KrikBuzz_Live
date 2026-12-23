import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { describe, it } from "node:test";
import { AppError } from "../lib/app-error.js";
import { consumeChatAllowance } from "./chat-rate-limit.service.js";

describe("fan chat sliding window", () => {
  it("allows five messages and blocks the sixth within ten seconds", async () => {
    const user = "user-" + randomUUID();
    const match = "match-" + randomUUID();
    const start = 1_000_000;

    for (let index = 0; index < 5; index += 1) {
      await consumeChatAllowance(user, match, start + index * 100);
    }

    await assert.rejects(
      () => consumeChatAllowance(user, match, start + 900),
      (error: unknown) => error instanceof AppError && error.statusCode === 429,
    );
  });

  it("allows a message once the oldest entry leaves the ten-second window", async () => {
    const user = "user-" + randomUUID();
    const match = "match-" + randomUUID();
    const start = 2_000_000;

    for (let index = 0; index < 5; index += 1) {
      await consumeChatAllowance(user, match, start + index * 100);
    }

    await assert.doesNotReject(() =>
      consumeChatAllowance(user, match, start + 10_001),
    );
  });
});
