import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AppError } from "../lib/app-error.js";
import { consumeChatAllowance } from "./chat-rate-limit.service.js";

describe("fan chat sliding window", () => {
  it("allows five messages and blocks the sixth within ten seconds", () => {
    const user = `user-${Date.now()}-${Math.random()}`;
    const match = `match-${Date.now()}`;
    const start = 1_000_000;

    for (let index = 0; index < 5; index += 1) {
      consumeChatAllowance(user, match, start + index * 100);
    }

    assert.throws(
      () => consumeChatAllowance(user, match, start + 900),
      (error: unknown) => error instanceof AppError && error.statusCode === 429
    );
  });

  it("allows a message once the oldest entry leaves the ten-second window", () => {
    const user = `user-window-${Date.now()}`;
    const match = `match-window-${Date.now()}`;
    const start = 2_000_000;

    for (let index = 0; index < 5; index += 1) {
      consumeChatAllowance(user, match, start + index * 100);
    }

    assert.doesNotThrow(() => consumeChatAllowance(user, match, start + 10_001));
  });
});
