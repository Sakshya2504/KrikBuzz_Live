import { createHash, randomUUID } from "node:crypto";
import { AppError } from "../lib/app-error.js";
import { env } from "../config/env.js";
import { getRedisCommandClient } from "../redis/connection.js";

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterMs: number;
}

interface FixedWindowState {
  count: number;
  resetAt: number;
}

const fixedWindows = new Map<string, FixedWindowState>();
const slidingWindows = new Map<string, number[]>();

const fixedWindowScript = [
  "local count = redis.call('INCR', KEYS[1])",
  "if count == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end",
  "local ttl = redis.call('PTTL', KEYS[1])",
  "return { count, ttl }",
].join("\n");

const slidingWindowScript = [
  "local key = KEYS[1]",
  "local redisTime = redis.call('TIME')",
  "local now = tonumber(redisTime[1]) * 1000 + math.floor(tonumber(redisTime[2]) / 1000)",
  "local windowMs = tonumber(ARGV[1])",
  "local limit = tonumber(ARGV[2])",
  "local member = ARGV[3]",
  "redis.call('ZREMRANGEBYSCORE', key, '-inf', now - windowMs)",
  "local count = redis.call('ZCARD', key)",
  "if count >= limit then",
  "  local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')",
  "  local retryAfter = 0",
  "  if oldest[2] then retryAfter = math.max(1, tonumber(oldest[2]) + windowMs - now) end",
  "  redis.call('PEXPIRE', key, windowMs)",
  "  return { 0, count, retryAfter }",
  "end",
  "redis.call('ZADD', key, now, member)",
  "redis.call('PEXPIRE', key, windowMs)",
  "return { 1, count + 1, 0 }",
].join("\n");

function makeRedisKey(scope: string, identity: string): string {
  const digest = createHash("sha256").update(identity).digest("hex");
  return "krikbuzz:rate-limit:v1:" + scope + ":" + digest;
}

function requireRedisOrLocalFallback(): boolean {
  const redis = getRedisCommandClient();
  if (redis?.isReady) return true;

  if (env.isProduction) {
    throw new AppError(
      503,
      "RATE_LIMIT_STORE_UNAVAILABLE",
      "The shared rate limit service is temporarily unavailable.",
    );
  }

  return false;
}

function pruneLocalWindows(now: number): void {
  if (fixedWindows.size + slidingWindows.size <= 10_000) return;

  for (const [key, state] of fixedWindows) {
    if (state.resetAt <= now) fixedWindows.delete(key);
  }

  for (const [key, timestamps] of slidingWindows) {
    const recent = timestamps.filter((timestamp) => now - timestamp < 60_000);
    if (recent.length === 0) slidingWindows.delete(key);
    else slidingWindows.set(key, recent);
  }
}

/** Atomic fixed-window counter shared across all API instances when Redis is enabled. */
export async function consumeFixedWindow(
  scope: string,
  identity: string,
  limit: number,
  windowMs: number,
  now = Date.now(),
): Promise<RateLimitResult> {
  if (
    !scope ||
    !identity ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    windowMs < 1
  ) {
    throw new Error(
      "Rate limit scope, identity, limit and window must be valid.",
    );
  }

  if (requireRedisOrLocalFallback()) {
    const redis = getRedisCommandClient()!;
    const key = makeRedisKey("fixed:" + scope, identity);
    let raw: number[];
    try {
      raw = (await redis.eval(fixedWindowScript, {
        keys: [key],
        arguments: [String(windowMs)],
      })) as number[];
    } catch {
      throw new AppError(
        503,
        "RATE_LIMIT_STORE_UNAVAILABLE",
        "The shared rate limit service is temporarily unavailable.",
      );
    }

    const count = Number(raw[0]);
    const ttl = Math.max(1, Number(raw[1]));

    if (!Number.isFinite(count) || !Number.isFinite(ttl)) {
      throw new AppError(
        503,
        "RATE_LIMIT_STORE_UNAVAILABLE",
        "The shared rate limit service returned an invalid result.",
      );
    }

    return {
      allowed: count <= limit,
      remaining: Math.max(0, limit - count),
      retryAfterMs: count > limit ? ttl : 0,
    };
  }

  const key = scope + ":" + identity;
  let state = fixedWindows.get(key);
  if (!state || state.resetAt <= now) {
    state = { count: 0, resetAt: now + windowMs };
  }

  state.count += 1;
  fixedWindows.set(key, state);
  pruneLocalWindows(now);

  return {
    allowed: state.count <= limit,
    remaining: Math.max(0, limit - state.count),
    retryAfterMs: state.count > limit ? Math.max(1, state.resetAt - now) : 0,
  };
}

/** Atomic sliding-window counter used for the fan chat allowance. */
export async function consumeSlidingWindow(
  scope: string,
  identity: string,
  limit: number,
  windowMs: number,
  now = Date.now(),
): Promise<RateLimitResult> {
  if (
    !scope ||
    !identity ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    windowMs < 1
  ) {
    throw new Error(
      "Rate limit scope, identity, limit and window must be valid.",
    );
  }

  if (requireRedisOrLocalFallback()) {
    const redis = getRedisCommandClient()!;
    const key = makeRedisKey("sliding:" + scope, identity);
    let raw: number[];
    try {
      raw = (await redis.eval(slidingWindowScript, {
        keys: [key],
        arguments: [String(windowMs), String(limit), randomUUID()],
      })) as number[];
    } catch {
      throw new AppError(
        503,
        "RATE_LIMIT_STORE_UNAVAILABLE",
        "The shared rate limit service is temporarily unavailable.",
      );
    }

    const allowed = Number(raw[0]) === 1;
    const count = Number(raw[1]);
    const retryAfterMs = Math.max(0, Number(raw[2]));

    if (!Number.isFinite(count) || !Number.isFinite(retryAfterMs)) {
      throw new AppError(
        503,
        "RATE_LIMIT_STORE_UNAVAILABLE",
        "The shared rate limit service returned an invalid result.",
      );
    }

    return {
      allowed,
      remaining: Math.max(0, limit - count),
      retryAfterMs,
    };
  }

  const key = scope + ":" + identity;
  const recent = (slidingWindows.get(key) ?? []).filter(
    (timestamp) => now - timestamp < windowMs,
  );

  if (recent.length >= limit) {
    const retryAfterMs = Math.max(1, (recent[0] ?? now) + windowMs - now);
    slidingWindows.set(key, recent);
    pruneLocalWindows(now);

    return { allowed: false, remaining: 0, retryAfterMs };
  }

  recent.push(now);
  slidingWindows.set(key, recent);
  pruneLocalWindows(now);

  return {
    allowed: true,
    remaining: Math.max(0, limit - recent.length),
    retryAfterMs: 0,
  };
}

/** Readiness exposes an outage instead of silently disabling production throttles. */
export function isRateLimitStoreReady(): boolean {
  return !env.REDIS_URL
    ? !env.isProduction
    : Boolean(getRedisCommandClient()?.isReady);
}

export function clearLocalRateLimitState(): void {
  fixedWindows.clear();
  slidingWindows.clear();
}
