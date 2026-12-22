import { AppError } from "../lib/app-error.js";

const WINDOW_MS = 10_000;
const MAX_MESSAGES = 5;
const messageTimesByUserAndMatch = new Map<string, number[]>();

/**
 * Keep a strict sliding window for each signed-in user and match.
 * This process-local guard is suitable for the single-instance milestone.
 * A shared Redis limiter will replace it when multi-instance scaling is enabled.
 */
export function consumeChatAllowance(userId: string, matchId: string, now = Date.now()): void {
  const key = `${matchId}:${userId}`;
  const recentTimes = (messageTimesByUserAndMatch.get(key) ?? [])
    .filter((timestamp) => now - timestamp < WINDOW_MS);

  if (recentTimes.length >= MAX_MESSAGES) {
    throw new AppError(429, "CHAT_RATE_LIMITED", "You can send at most 5 messages every 10 seconds.");
  }

  recentTimes.push(now);
  messageTimesByUserAndMatch.set(key, recentTimes);

  // Prune inactive entries when the map grows, keeping memory bounded.
  if (messageTimesByUserAndMatch.size > 5_000) {
    for (const [storedKey, timestamps] of messageTimesByUserAndMatch) {
      if (timestamps.every((timestamp) => now - timestamp >= WINDOW_MS)) {
        messageTimesByUserAndMatch.delete(storedKey);
      }
    }
  }
}
