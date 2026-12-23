import { AppError } from "../lib/app-error.js";
import { consumeSlidingWindow } from "./rate-limit.service.js";

const WINDOW_MS = 10_000;
const MAX_MESSAGES = 5;

/** Enforces the chat allowance across every API instance when Redis is configured. */
export async function consumeChatAllowance(
  userId: string,
  matchId: string,
  now = Date.now(),
): Promise<void> {
  const result = await consumeSlidingWindow(
    "chat",
    matchId + ":" + userId,
    MAX_MESSAGES,
    WINDOW_MS,
    now,
  );

  if (!result.allowed) {
    throw new AppError(
      429,
      "CHAT_RATE_LIMITED",
      "You can send at most 5 messages every 10 seconds.",
    );
  }
}
