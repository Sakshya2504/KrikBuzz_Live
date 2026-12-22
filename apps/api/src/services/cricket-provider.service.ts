import { z } from "zod";
import { env } from "../config/env.js";
import { AppError } from "../lib/app-error.js";
import { logger } from "../lib/logger.js";

const providerScoreSchema = z.object({
  r: z.coerce.number().int().min(0).optional(),
  w: z.coerce.number().int().min(0).max(10).optional(),
  o: z.union([z.number(), z.string()]).optional(),
  inning: z.string().optional()
}).passthrough();

const providerTeamInfoSchema = z.object({
  name: z.string().optional(),
  shortname: z.string().optional(),
  img: z.string().optional()
}).passthrough();

const providerMatchSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  matchType: z.string().optional(),
  status: z.string().optional(),
  venue: z.string().optional(),
  date: z.string().optional(),
  dateTimeGMT: z.string().optional(),
  teams: z.array(z.string()).optional(),
  teamInfo: z.array(providerTeamInfoSchema).optional(),
  score: z.array(providerScoreSchema).optional(),
  matchStarted: z.boolean().optional(),
  matchEnded: z.boolean().optional()
}).passthrough();

const providerResponseSchema = z.object({
  status: z.string(),
  data: z.array(providerMatchSchema).default([]),
  info: z.object({
    hitsToday: z.coerce.number().int().min(0).optional(),
    hitsLimit: z.coerce.number().int().min(0).optional()
  }).passthrough().optional()
}).passthrough();

export interface LiveCricketMatch {
  id: string;
  name: string;
  matchType: string | null;
  status: string | null;
  venue: string | null;
  date: string | null;
  dateTimeGMT: string | null;
  teams: string[];
  teamInfo: Array<{ name: string | null; shortName: string | null; image: string | null }>;
  score: Array<{ runs: number | null; wickets: number | null; overs: string | null; inning: string | null }>;
  matchStarted: boolean | null;
  matchEnded: boolean | null;
}

interface ProviderCache {
  fetchedAt: number;
  matches: LiveCricketMatch[];
  quota: { hitsToday: number | null; hitsLimit: number | null };
}

export interface LiveCricketSnapshot {
  source: "cricketdata.org";
  lastUpdatedAt: string;
  stale: boolean;
  cacheTtlMs: number;
  quota: { hitsToday: number | null; hitsLimit: number | null };
  matches: LiveCricketMatch[];
}

let cache: ProviderCache | undefined;
let refreshPromise: Promise<ProviderCache> | undefined;

function clean(value: string | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

function normalizeMatch(match: z.infer<typeof providerMatchSchema>): LiveCricketMatch {
  const teamInfo = (match.teamInfo ?? []).map((team) => ({
    name: clean(team.name),
    shortName: clean(team.shortname),
    image: clean(team.img)
  }));

  return {
    id: match.id,
    name: match.name,
    matchType: clean(match.matchType),
    status: clean(match.status),
    venue: clean(match.venue),
    date: clean(match.date),
    dateTimeGMT: clean(match.dateTimeGMT),
    teams: match.teams ?? teamInfo.map((team) => team.name).filter((name): name is string => Boolean(name)),
    teamInfo,
    score: (match.score ?? []).map((item) => ({
      runs: item.r ?? null,
      wickets: item.w ?? null,
      overs: item.o === undefined ? null : String(item.o),
      inning: clean(item.inning)
    })),
    matchStarted: match.matchStarted ?? null,
    matchEnded: match.matchEnded ?? null
  };
}

async function fetchProviderMatches(): Promise<ProviderCache> {
  const url = new URL("currentMatches", env.CRICKET_API_BASE_URL.endsWith("/")
    ? env.CRICKET_API_BASE_URL
    : env.CRICKET_API_BASE_URL + "/");
  url.searchParams.set("apikey", env.CRICKET_API_KEY);
  url.searchParams.set("offset", "0");

  let response: Response;
  try {
    response = await fetch(url, { method: "GET", headers: { Accept: "application/json" }, signal: AbortSignal.timeout(10_000) });
  } catch {
    logger.warn("CricketData provider request failed before receiving a response");
    throw new AppError(502, "CRICKET_PROVIDER_UNAVAILABLE", "The live cricket provider could not be reached.");
  }

  if (!response.ok) {
    logger.warn({ statusCode: response.status }, "CricketData provider returned an HTTP error");
    throw new AppError(502, "CRICKET_PROVIDER_UNAVAILABLE", "The live cricket provider returned an unsuccessful response.");
  }

  let rawPayload: unknown;
  try {
    rawPayload = await response.json();
  } catch {
    throw new AppError(502, "CRICKET_PROVIDER_INVALID_RESPONSE", "The live cricket provider returned invalid JSON.");
  }

  const parsed = providerResponseSchema.safeParse(rawPayload);
  if (!parsed.success || parsed.data.status.toLowerCase() !== "success") {
    logger.warn("CricketData provider response did not match the expected success format");
    throw new AppError(502, "CRICKET_PROVIDER_INVALID_RESPONSE", "The live cricket provider returned an unexpected response.");
  }

  return {
    fetchedAt: Date.now(),
    matches: parsed.data.data.map(normalizeMatch),
    quota: {
      hitsToday: parsed.data.info?.hitsToday ?? null,
      hitsLimit: parsed.data.info?.hitsLimit ?? null
    }
  };
}

function toSnapshot(entry: ProviderCache, stale: boolean): LiveCricketSnapshot {
  return {
    source: "cricketdata.org",
    lastUpdatedAt: new Date(entry.fetchedAt).toISOString(),
    stale,
    cacheTtlMs: env.CRICKET_API_CACHE_TTL_MS,
    quota: entry.quota,
    matches: entry.matches
  };
}

/**
 * Uses a process-local cache so browser clients never call the third-party API directly.
 * The default 15-minute TTL is intentionally conservative for the free 100-hit/day plan.
 */
export async function getLiveCricketSnapshot(): Promise<LiveCricketSnapshot> {
  if (!env.CRICKET_API_ENABLED) {
    throw new AppError(503, "CRICKET_PROVIDER_DISABLED", "The external live cricket feed is disabled.");
  }

  if (cache && Date.now() - cache.fetchedAt < env.CRICKET_API_CACHE_TTL_MS) {
    return toSnapshot(cache, false);
  }

  if (!refreshPromise) {
    refreshPromise = fetchProviderMatches().then((result) => {
      cache = result;
      return result;
    }).finally(() => {
      refreshPromise = undefined;
    });
  }

  try {
    return toSnapshot(await refreshPromise, false);
  } catch (error) {
    if (cache) {
      logger.warn("Returning the last cached cricket feed because the provider refresh failed");
      return toSnapshot(cache, true);
    }
    throw error;
  }
}
