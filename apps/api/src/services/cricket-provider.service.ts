import { z } from "zod";
import { env } from "../config/env.js";
import { AppError } from "../lib/app-error.js";
import { logger } from "../lib/logger.js";
import { MatchModel } from "../models/match.model.js";
import { scheduleExternalSnapshotCommentary } from "./gemini-match-intelligence.service.js";
import { statusFromProvider } from "./provider-match-status.js";

const providerScoreSchema = z
  .object({
    r: z.coerce.number().int().min(0).optional(),
    w: z.coerce.number().int().min(0).max(10).optional(),
    o: z.union([z.number(), z.string()]).nullish(),
    inning: z.string().nullish(),
  })
  .passthrough();

const providerTeamInfoSchema = z
  .object({
    name: z.string().nullish(),
    shortname: z.string().nullish(),
    img: z.string().nullish(),
  })
  .passthrough();

const providerMatchSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    matchType: z.string().nullish(),
    status: z.string().nullish(),
    venue: z.string().nullish(),
    date: z.string().nullish(),
    dateTimeGMT: z.string().nullish(),
    teams: z.array(z.string()).nullish(),
    teamInfo: z.array(providerTeamInfoSchema).nullish(),
    score: z.array(providerScoreSchema).nullish(),
    matchStarted: z.boolean().nullish(),
    matchEnded: z.boolean().nullish(),
    fantasyEnabled: z.boolean().nullish(),
  })
  .passthrough();

const providerResponseSchema = z
  .object({
    status: z.string(),
    data: z.array(providerMatchSchema).default([]),
    info: z
      .object({
        hitsToday: z.coerce.number().int().min(0).optional(),
        hitsLimit: z.coerce.number().int().min(0).optional(),
      })
      .passthrough()
      .nullish(),
  })
  .passthrough();

export interface LiveCricketMatch {
  id: string;
  internalMatchId: string | null;
  name: string;
  matchType: string | null;
  status: string | null;
  venue: string | null;
  date: string | null;
  dateTimeGMT: string | null;
  teams: string[];
  teamInfo: Array<{
    name: string | null;
    shortName: string | null;
    image: string | null;
  }>;
  score: Array<{
    runs: number | null;
    wickets: number | null;
    overs: string | null;
    inning: string | null;
  }>;
  matchStarted: boolean | null;
  matchEnded: boolean | null;
  fantasyEnabled: boolean;
  featureSupport: {
    scoreboard: boolean;
    fanChat: boolean;
    askMatch: boolean;
    leaderboard: boolean;
    verifiedBallByBall: boolean;
    overPredictions: boolean;
  };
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

function clean(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

function parseLegalBalls(overs: string | null): number {
  if (!overs) return 0;
  const match = /^(\d+)(?:\.(\d))?$/.exec(overs.trim());
  if (!match) return 0;

  const completedOvers = Number(match[1]);
  const ballsInOver = Number(match[2] ?? "0");
  if (
    !Number.isSafeInteger(completedOvers) ||
    !Number.isSafeInteger(ballsInOver) ||
    ballsInOver > 5
  )
    return 0;
  return completedOvers * 6 + ballsInOver;
}

function matchFormat(matchType: string | null): "T20" | "ODI" | "Test" {
  const value = (matchType ?? "").toLowerCase();
  if (value.includes("test")) return "Test";
  if (value.includes("odi")) return "ODI";
  return "T20";
}

function teamShortName(
  name: string,
  teamInfo: LiveCricketMatch["teamInfo"],
): string {
  const info = teamInfo.find(
    (team) => team.name?.toLowerCase() === name.toLowerCase(),
  );
  if (info?.shortName) return info.shortName.slice(0, 8).toUpperCase();
  const words = name.split(/\s+/).filter(Boolean);
  if (words.length > 1)
    return words
      .map((word) => word[0])
      .join("")
      .slice(0, 8)
      .toUpperCase();
  return (
    name
      .replace(/[^a-z0-9]/gi, "")
      .slice(0, 3)
      .toUpperCase() || "TEAM"
  );
}

function normalizeMatch(
  match: z.infer<typeof providerMatchSchema>,
): LiveCricketMatch {
  const teamInfo = (match.teamInfo ?? []).map((team) => ({
    name: clean(team.name),
    shortName: clean(team.shortname),
    image: clean(team.img),
  }));
  const teams =
    match.teams ??
    teamInfo
      .map((team) => team.name)
      .filter((name): name is string => Boolean(name));

  const normalized: LiveCricketMatch = {
    id: match.id,
    internalMatchId: "cd_" + match.id,
    name: match.name,
    matchType: clean(match.matchType),
    status: clean(match.status),
    venue: clean(match.venue),
    date: clean(match.date),
    dateTimeGMT: clean(match.dateTimeGMT),
    teams,
    teamInfo,
    score: (match.score ?? []).map((item) => ({
      runs: item.r ?? null,
      wickets: item.w ?? null,
      overs: item.o == null ? null : String(item.o),
      inning: clean(item.inning),
    })),
    matchStarted: match.matchStarted ?? null,
    matchEnded: match.matchEnded ?? null,
    fantasyEnabled: match.fantasyEnabled ?? false,
    featureSupport: {
      scoreboard: true,
      fanChat: true,
      askMatch: true,
      leaderboard: true,
      // CurrentMatches is a score snapshot endpoint. The app will not claim ball-level support
      // until a licensed Fantasy Ball-by-Ball adapter has been configured and verified.
      verifiedBallByBall: false,
      overPredictions: false,
    },
  };

  return normalized;
}

function scoreSnapshot(match: LiveCricketMatch) {
  const current = match.score.at(-1);
  const runs = current?.runs ?? 0;
  const wickets = Math.min(current?.wickets ?? 0, 10);
  const legalBalls = parseLegalBalls(current?.overs ?? null);
  const inningText = (current?.inning ?? "").toLowerCase();
  const inningsMatch = /inning\s*([1-4])/.exec(inningText);
  const innings = Number(
    inningsMatch?.[1] ?? Math.min(Math.max(match.score.length, 1), 4),
  );
  const teamIndex = match.teams.findIndex((team) =>
    inningText.includes(team.toLowerCase()),
  );
  const battingTeamIndex = teamIndex >= 0 ? teamIndex : (innings - 1) % 2;
  const runRate =
    legalBalls > 0 ? Number((runs / (legalBalls / 6)).toFixed(2)) : 0;
  const startedOverIndex =
    legalBalls === 0 ? -1 : Math.floor((legalBalls - 1) / 6);
  const startedAtValue = match.dateTimeGMT ?? match.date;
  const startedAt = startedAtValue ? new Date(startedAtValue) : null;

  return {
    runs,
    wickets,
    legalBalls,
    extras: 0,
    runRate,
    innings: Math.max(1, Math.min(4, innings)),
    battingTeamIndex,
    startedOverIndex,
    startedAt:
      startedAt && !Number.isNaN(startedAt.getTime()) ? startedAt : null,
    currentInning: current?.inning ?? null,
  };
}

async function persistProviderMatches(
  matches: LiveCricketMatch[],
  fetchedAt: Date,
): Promise<LiveCricketMatch[]> {
  const result: LiveCricketMatch[] = [];

  for (const providerMatch of matches) {
    if (providerMatch.teams.length !== 2) {
      result.push({ ...providerMatch, internalMatchId: null });
      continue;
    }

    const internalMatchId = "cd_" + providerMatch.id;
    const snapshot = scoreSnapshot(providerMatch);
    const teams = providerMatch.teams.map((name) => ({
      name: name.slice(0, 80),
      shortName: teamShortName(name, providerMatch.teamInfo),
    }));

    const existing = await MatchModel.findById(internalMatchId)
      .select(
        "latestSeq nextBallSeq providerSnapshotSeq hasBallByBall cycle predictionLockVersion startedOverIndex score innings battingTeamIndex status teams title",
      )
      .lean();

    const changed =
      !existing ||
      existing.score.runs !== snapshot.runs ||
      existing.score.wickets !== snapshot.wickets ||
      existing.score.legalBalls !== snapshot.legalBalls ||
      existing.innings !== snapshot.innings ||
      existing.battingTeamIndex !== snapshot.battingTeamIndex ||
      existing.status !== statusFromProvider(providerMatch) ||
      existing.title !== providerMatch.name ||
      existing.teams.some((team, index) => team.name !== teams[index]?.name);

    const providerSnapshotSeq = changed
      ? (existing?.providerSnapshotSeq ?? 0) + 1
      : (existing?.providerSnapshotSeq ?? 0);
    const latestSeq = existing?.hasBallByBall ? (existing.latestSeq ?? 0) : 0;

    await MatchModel.updateOne(
      { _id: internalMatchId },
      {
        $set: {
          title: providerMatch.name.slice(0, 120),
          format: matchFormat(providerMatch.matchType),
          status: statusFromProvider(providerMatch),
          source: "cricketdata",
          providerMatchId: providerMatch.id,
          providerUpdatedAt: fetchedAt,
          providerFantasyEnabled: providerMatch.fantasyEnabled,
          providerSnapshotSeq,
          hasBallByBall: existing?.hasBallByBall ?? false,
          teams,
          innings: snapshot.innings,
          battingTeamIndex: snapshot.battingTeamIndex,
          score: {
            runs: snapshot.runs,
            wickets: snapshot.wickets,
            legalBalls: snapshot.legalBalls,
            extras: existing?.hasBallByBall ? (existing.score.extras ?? 0) : 0,
            runRate: snapshot.runRate,
          },
          startedOverIndex:
            existing?.hasBallByBall && existing.innings === snapshot.innings
              ? (existing.startedOverIndex ?? snapshot.startedOverIndex)
              : snapshot.startedOverIndex,
          latestSeq,
          nextBallSeq: existing?.hasBallByBall
            ? (existing.nextBallSeq ?? latestSeq + 1)
            : 1,
          cycle: existing?.cycle ?? 0,
          predictionLockVersion: existing?.predictionLockVersion ?? 0,
          ...(snapshot.startedAt ? { startedAt: snapshot.startedAt } : {}),
        },
      },
      { upsert: true },
    );

    const oldOvers = existing?.score.legalBalls ?? 0;
    const crossedOver =
      Math.floor(snapshot.legalBalls / 6) > Math.floor(oldOvers / 6);
    const addedWicket = snapshot.wickets > (existing?.score.wickets ?? 0);
    const changedInnings =
      snapshot.innings !== (existing?.innings ?? snapshot.innings);
    const shouldGenerateSnapshotNote =
      statusFromProvider(providerMatch) === "live" &&
      providerMatch.score.length > 0 &&
      (!existing || crossedOver || addedWicket || changedInnings);

    if (changed && shouldGenerateSnapshotNote && providerSnapshotSeq > 0) {
      void scheduleExternalSnapshotCommentary(
        internalMatchId,
        providerSnapshotSeq,
      ).catch((error: unknown) => {
        logger.warn(
          {
            matchId: internalMatchId,
            sourceSeq: providerSnapshotSeq,
            message:
              error instanceof Error
                ? error.message
                : "Unknown commentary scheduling error",
          },
          "External match snapshot commentary could not be scheduled",
        );
      });
    }

    result.push({
      ...providerMatch,
      internalMatchId,
      featureSupport: {
        ...providerMatch.featureSupport,
        verifiedBallByBall: existing?.hasBallByBall ?? false,
        overPredictions:
          (existing?.hasBallByBall ?? false) &&
          statusFromProvider(providerMatch) === "live",
      },
    });
  }

  return result;
}

async function fetchProviderMatches(): Promise<ProviderCache> {
  const baseUrl = env.CRICKET_API_BASE_URL.endsWith("/")
    ? env.CRICKET_API_BASE_URL
    : env.CRICKET_API_BASE_URL + "/";
  const url = new URL("currentMatches", baseUrl);
  url.searchParams.set("apikey", env.CRICKET_API_KEY);
  url.searchParams.set("offset", "0");

  let response: Response;
  try {
    response = await fetch(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    logger.warn(
      "CricketData provider request failed before receiving a response",
    );
    throw new AppError(
      502,
      "CRICKET_PROVIDER_UNAVAILABLE",
      "The live cricket provider could not be reached.",
    );
  }

  if (!response.ok) {
    logger.warn(
      { statusCode: response.status },
      "CricketData provider returned an HTTP error",
    );
    throw new AppError(
      502,
      "CRICKET_PROVIDER_UNAVAILABLE",
      "The live cricket provider returned an unsuccessful response.",
    );
  }

  let rawPayload: unknown;
  try {
    rawPayload = await response.json();
  } catch {
    throw new AppError(
      502,
      "CRICKET_PROVIDER_INVALID_RESPONSE",
      "The live cricket provider returned invalid JSON.",
    );
  }

  const parsed = providerResponseSchema.safeParse(rawPayload);
  if (!parsed.success || parsed.data.status.toLowerCase() !== "success") {
    logger.warn(
      "CricketData provider response did not match the expected success format",
    );
    throw new AppError(
      502,
      "CRICKET_PROVIDER_INVALID_RESPONSE",
      "The live cricket provider returned an unexpected response.",
    );
  }

  const fetchedAt = new Date();
  const normalizedMatches = parsed.data.data.map(normalizeMatch);
  const persistedMatches = await persistProviderMatches(
    normalizedMatches,
    fetchedAt,
  );

  return {
    fetchedAt: fetchedAt.getTime(),
    matches: persistedMatches,
    quota: {
      hitsToday: parsed.data.info?.hitsToday ?? null,
      hitsLimit: parsed.data.info?.hitsLimit ?? null,
    },
  };
}

function toSnapshot(entry: ProviderCache, stale: boolean): LiveCricketSnapshot {
  return {
    source: "cricketdata.org",
    lastUpdatedAt: new Date(entry.fetchedAt).toISOString(),
    stale,
    cacheTtlMs: env.CRICKET_API_CACHE_TTL_MS,
    quota: entry.quota,
    matches: entry.matches,
  };
}

/**
 * Uses a process-local cache so browser clients never call the third-party API directly.
 * The default 20-minute TTL targets at most 72 requests/day on one continuously running API
 * process, leaving a small buffer within the lifetime-free plan's 100-hit daily allowance.
 */

function summarizeProviderShape(
  value: unknown,
  path: string,
  depth: number,
  budget: { remaining: number },
): unknown {
  if (budget.remaining <= 0) return { path, type: "truncated" };
  budget.remaining -= 1;

  if (value === null) return { path, type: "null" };
  if (Array.isArray(value)) {
    const first = value[0];
    return {
      path,
      type: "array",
      length: value.length,
      sample:
        first === undefined
          ? null
          : summarizeProviderShape(first, path + "[0]", depth + 1, budget),
    };
  }

  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).slice(
      0,
      40,
    );
    return {
      path,
      type: "object",
      keys: entries.map(([key]) => key),
      children:
        depth >= 5
          ? []
          : entries
              .slice(0, 20)
              .map(([key, child]) =>
                summarizeProviderShape(
                  child,
                  path + "." + key,
                  depth + 1,
                  budget,
                ),
              ),
    };
  }

  if (typeof value === "string") {
    return { path, type: "string", sample: value.slice(0, 100) };
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return { path, type: typeof value, sample: value };
  }
  return { path, type: typeof value };
}

/**
 * Performs one manually requested Fantasy scorecard read and returns only its
 * response shape, not the raw payload or API key. This is a schema discovery
 * step before any delivery ingestion is enabled.
 */
export async function inspectFantasyScorecard(
  providerMatchId: string,
): Promise<{
  providerMatchId: string;
  endpoint: "match_scorecard";
  inspectedAt: string;
  quota: {
    hitsToday: number | null;
    hitsLimit: number | null;
    credits: number | null;
  };
  responseShape: unknown;
}> {
  if (
    !env.CRICKET_FANTASY_API_ENABLED ||
    !env.CRICKET_FANTASY_API_ACKNOWLEDGED
  ) {
    throw new AppError(
      503,
      "FANTASY_API_DISABLED",
      "Fantasy API access is disabled. Enable it only after reviewing the provider's paid-plan and credit rules.",
    );
  }

  const match = await MatchModel.findOne({ providerMatchId })
    .select("providerFantasyEnabled")
    .lean();
  if (!match) {
    throw new AppError(
      404,
      "EXTERNAL_MATCH_NOT_FOUND",
      "The external match was not found in the current provider feed.",
    );
  }
  if (!match.providerFantasyEnabled) {
    throw new AppError(
      409,
      "FANTASY_DATA_UNAVAILABLE",
      "The provider does not mark Fantasy data as available for this match.",
    );
  }

  const baseUrl = env.CRICKET_API_BASE_URL.endsWith("/")
    ? env.CRICKET_API_BASE_URL
    : env.CRICKET_API_BASE_URL + "/";
  const url = new URL("match_scorecard", baseUrl);
  url.searchParams.set("apikey", env.CRICKET_API_KEY);
  url.searchParams.set("offset", "0");
  url.searchParams.set("id", providerMatchId);

  let response: Response;
  try {
    response = await fetch(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    logger.warn(
      { providerMatchId },
      "CricketData Fantasy scorecard request failed before a response",
    );
    throw new AppError(
      502,
      "FANTASY_PROVIDER_UNAVAILABLE",
      "The detailed scorecard provider could not be reached.",
    );
  }

  if (!response.ok) {
    logger.warn(
      { providerMatchId, statusCode: response.status },
      "CricketData Fantasy scorecard returned an HTTP error",
    );
    throw new AppError(
      502,
      "FANTASY_PROVIDER_UNAVAILABLE",
      "The detailed scorecard provider returned an unsuccessful response.",
    );
  }

  let raw: unknown;
  try {
    raw = await response.json();
  } catch {
    throw new AppError(
      502,
      "FANTASY_PROVIDER_INVALID_RESPONSE",
      "The detailed scorecard provider returned invalid JSON.",
    );
  }

  if (typeof raw !== "object" || raw === null || !("status" in raw)) {
    throw new AppError(
      502,
      "FANTASY_PROVIDER_INVALID_RESPONSE",
      "The detailed scorecard response is missing its status.",
    );
  }

  const payload = raw as {
    status?: unknown;
    data?: unknown;
    info?: { hitsToday?: unknown; hitsLimit?: unknown; credits?: unknown };
  };
  if (
    typeof payload.status !== "string" ||
    payload.status.toLowerCase() !== "success" ||
    payload.data === undefined
  ) {
    logger.warn(
      { providerMatchId },
      "CricketData Fantasy scorecard did not return a successful data payload",
    );
    throw new AppError(
      502,
      "FANTASY_PROVIDER_INVALID_RESPONSE",
      "The provider did not return a usable scorecard.",
    );
  }

  const budget = { remaining: 160 };
  return {
    providerMatchId,
    endpoint: "match_scorecard",
    inspectedAt: new Date().toISOString(),
    quota: {
      hitsToday:
        typeof payload.info?.hitsToday === "number"
          ? payload.info.hitsToday
          : null,
      hitsLimit:
        typeof payload.info?.hitsLimit === "number"
          ? payload.info.hitsLimit
          : null,
      credits:
        typeof payload.info?.credits === "number" ? payload.info.credits : null,
    },
    responseShape: summarizeProviderShape(payload.data, "data", 0, budget),
  };
}

/**
 * Manually inspects the configured Fantasy Ball-by-Ball endpoint one time.
 * The endpoint slug is read from server configuration, never supplied by a
 * browser request, so the API key cannot be redirected to another host.
 */
export async function inspectFantasyBallByBall(
  providerMatchId: string,
): Promise<{
  providerMatchId: string;
  endpoint: string;
  inspectedAt: string;
  quota: {
    hitsToday: number | null;
    hitsLimit: number | null;
    credits: number | null;
  };
  responseShape: unknown;
}> {
  if (
    !env.CRICKET_FANTASY_API_ENABLED ||
    !env.CRICKET_FANTASY_API_ACKNOWLEDGED
  ) {
    throw new AppError(
      503,
      "FANTASY_API_DISABLED",
      "Fantasy API access is disabled. Enable it only after reviewing the provider's paid-plan and credit rules.",
    );
  }
  if (!env.CRICKET_FANTASY_BALLS_ENDPOINT) {
    throw new AppError(
      503,
      "FANTASY_BALLS_ENDPOINT_NOT_CONFIGURED",
      "Set CRICKET_FANTASY_BALLS_ENDPOINT to the exact endpoint slug from your authenticated CricketData documentation.",
    );
  }

  const match = await MatchModel.findOne({ providerMatchId })
    .select("providerFantasyEnabled")
    .lean();
  if (!match) {
    throw new AppError(
      404,
      "EXTERNAL_MATCH_NOT_FOUND",
      "The external match was not found in the current provider feed.",
    );
  }
  if (!match.providerFantasyEnabled) {
    throw new AppError(
      409,
      "FANTASY_DATA_UNAVAILABLE",
      "The provider does not mark Fantasy data as available for this match.",
    );
  }

  const baseUrl = env.CRICKET_API_BASE_URL.endsWith("/")
    ? env.CRICKET_API_BASE_URL
    : env.CRICKET_API_BASE_URL + "/";
  const url = new URL(env.CRICKET_FANTASY_BALLS_ENDPOINT, baseUrl);
  url.searchParams.set("apikey", env.CRICKET_API_KEY);
  url.searchParams.set("offset", "0");
  url.searchParams.set("id", providerMatchId);

  let response: Response;
  try {
    response = await fetch(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    logger.warn(
      { providerMatchId, endpoint: env.CRICKET_FANTASY_BALLS_ENDPOINT },
      "CricketData Fantasy ball-by-ball request failed before a response",
    );
    throw new AppError(
      502,
      "FANTASY_PROVIDER_UNAVAILABLE",
      "The Fantasy ball-by-ball provider could not be reached.",
    );
  }

  if (!response.ok) {
    logger.warn(
      {
        providerMatchId,
        endpoint: env.CRICKET_FANTASY_BALLS_ENDPOINT,
        statusCode: response.status,
      },
      "CricketData Fantasy ball-by-ball returned an HTTP error",
    );
    throw new AppError(
      502,
      "FANTASY_PROVIDER_UNAVAILABLE",
      "The Fantasy ball-by-ball provider returned an unsuccessful response.",
    );
  }

  let raw: unknown;
  try {
    raw = await response.json();
  } catch {
    throw new AppError(
      502,
      "FANTASY_PROVIDER_INVALID_RESPONSE",
      "The Fantasy ball-by-ball provider returned invalid JSON.",
    );
  }

  if (typeof raw !== "object" || raw === null || !("status" in raw)) {
    throw new AppError(
      502,
      "FANTASY_PROVIDER_INVALID_RESPONSE",
      "The Fantasy ball-by-ball response is missing its status.",
    );
  }

  const payload = raw as {
    status?: unknown;
    data?: unknown;
    info?: { hitsToday?: unknown; hitsLimit?: unknown; credits?: unknown };
  };
  if (
    typeof payload.status !== "string" ||
    payload.status.toLowerCase() !== "success" ||
    payload.data === undefined
  ) {
    logger.warn(
      { providerMatchId, endpoint: env.CRICKET_FANTASY_BALLS_ENDPOINT },
      "CricketData Fantasy ball-by-ball did not return a successful data payload",
    );
    throw new AppError(
      502,
      "FANTASY_PROVIDER_INVALID_RESPONSE",
      "The provider did not return a usable ball-by-ball response.",
    );
  }

  const budget = { remaining: 320 };
  return {
    providerMatchId,
    endpoint: env.CRICKET_FANTASY_BALLS_ENDPOINT,
    inspectedAt: new Date().toISOString(),
    quota: {
      hitsToday:
        typeof payload.info?.hitsToday === "number"
          ? payload.info.hitsToday
          : null,
      hitsLimit:
        typeof payload.info?.hitsLimit === "number"
          ? payload.info.hitsLimit
          : null,
      credits:
        typeof payload.info?.credits === "number" ? payload.info.credits : null,
    },
    responseShape: summarizeProviderShape(payload.data, "data", 0, budget),
  };
}

export async function getLiveCricketSnapshot(): Promise<LiveCricketSnapshot> {
  if (!env.CRICKET_API_ENABLED) {
    throw new AppError(
      503,
      "CRICKET_PROVIDER_DISABLED",
      "The external live cricket feed is disabled.",
    );
  }

  if (cache && Date.now() - cache.fetchedAt < env.CRICKET_API_CACHE_TTL_MS) {
    return toSnapshot(cache, false);
  }

  if (!refreshPromise) {
    refreshPromise = fetchProviderMatches()
      .then((result) => {
        cache = result;
        return result;
      })
      .finally(() => {
        refreshPromise = undefined;
      });
  }

  try {
    return toSnapshot(await refreshPromise, false);
  } catch (error) {
    if (cache) {
      logger.warn(
        "Returning the last cached cricket feed because the provider refresh failed",
      );
      return toSnapshot(cache, true);
    }
    throw error;
  }
}
