import type { Server as HttpServer, IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import { WebSocket, WebSocketServer } from "ws";
import {
  ballEventSchema,
  matchIdSchema,
  type BallEvent,
} from "@krikbuzz/contracts";
import { env } from "../config/env.js";
import { logger } from "../lib/logger.js";
import { BallModel } from "../models/ball.model.js";
import { MatchModel } from "../models/match.model.js";
import {
  connectRealtimeBus,
  publishRealtimeEvent as publishToRedis,
  type RealtimeEvent,
} from "./redis-bus.js";

interface ChatBroadcast {
  id: string;
  matchId: string;
  userId: string;
  userName: string;
  text: string;
  createdAt: string;
}

interface CommentaryBroadcast {
  id: string;
  matchId: string;
  text: string;
  sourceSeq: number;
  innings: number;
  createdAt: string;
}

interface MatchPeer {
  socket: WebSocket;
  matchId: string;
  ip: string;
  lastSeq: number;
  replaying: boolean;
  draining: boolean;
  alive: boolean;
  removed: boolean;
  pending: Map<number, BallEvent>;
}

const peersByMatch = new Map<string, Set<MatchPeer>>();
const connectionCountByIp = new Map<string, number>();
const handshakeTimesByIp = new Map<string, number[]>();

const MAX_CONNECTIONS_PER_IP = 120;
const MAX_TOTAL_CONNECTIONS = 20_000;
const MAX_HANDSHAKES_PER_MINUTE = 180;
const MAX_PENDING_EVENTS = 2_000;
const MAX_BUFFERED_BYTES = 1_000_000;
const REPLAY_BATCH_SIZE = 500;

function rejectUpgrade(socket: Duplex, status: number, reason: string): void {
  socket.write(
    "HTTP/1.1 " + status + " " + reason + "\r\nConnection: close\r\n\r\n",
  );
  socket.destroy();
}

function originIsAllowed(request: IncomingMessage): boolean {
  const origin = request.headers.origin;
  return !origin || env.corsOrigins.includes(origin);
}

function acceptHandshake(ip: string): boolean {
  const now = Date.now();
  const recent = (handshakeTimesByIp.get(ip) ?? []).filter(
    (time) => now - time < 60_000,
  );

  if (recent.length >= MAX_HANDSHAKES_PER_MINUTE) return false;
  if ((connectionCountByIp.get(ip) ?? 0) >= MAX_CONNECTIONS_PER_IP)
    return false;

  recent.push(now);
  handshakeTimesByIp.set(ip, recent);

  if (handshakeTimesByIp.size > 5_000) {
    for (const [storedIp, times] of handshakeTimesByIp) {
      if (times.every((time) => now - time >= 60_000))
        handshakeTimesByIp.delete(storedIp);
    }
  }

  return true;
}

function addPeer(peer: MatchPeer): void {
  const peers = peersByMatch.get(peer.matchId) ?? new Set<MatchPeer>();
  peers.add(peer);
  peersByMatch.set(peer.matchId, peers);
  connectionCountByIp.set(peer.ip, (connectionCountByIp.get(peer.ip) ?? 0) + 1);
}

function removePeer(peer: MatchPeer): void {
  if (peer.removed) return;
  peer.removed = true;

  const peers = peersByMatch.get(peer.matchId);
  peers?.delete(peer);
  if (peers?.size === 0) peersByMatch.delete(peer.matchId);

  const nextCount = Math.max(0, (connectionCountByIp.get(peer.ip) ?? 1) - 1);
  if (nextCount === 0) connectionCountByIp.delete(peer.ip);
  else connectionCountByIp.set(peer.ip, nextCount);
}

function sendJson(socket: WebSocket, payload: unknown): void {
  if (socket.readyState !== WebSocket.OPEN) return;

  if (socket.bufferedAmount > MAX_BUFFERED_BYTES) {
    socket.close(1013, "Client is too slow. Reconnect to replay missed balls.");
    return;
  }

  socket.send(JSON.stringify(payload));
}

export function toBallEvent(ball: {
  matchId: string;
  cycle: number;
  seq: number;
  innings: number;
  overIndex: number;
  legalBallNumber: number;
  batter: string;
  nonStriker: string;
  bowler: string;
  batterRuns: number;
  extras: {
    byes: number;
    legByes: number;
    wides: number;
    noBalls: number;
    penalty: number;
  };
  extraRuns: number;
  totalRuns: number;
  isLegalDelivery: boolean;
  wicket?: {
    kind: string;
    playerOut: string;
    countsAsWicket: boolean;
  } | null;
  occurredAt: Date;
}): BallEvent {
  // Build the public event field by field so MongoDB metadata never leaks into the strict contract.
  return ballEventSchema.parse({
    type: "ball",
    matchId: ball.matchId,
    cycle: ball.cycle,
    seq: ball.seq,
    innings: ball.innings,
    overIndex: ball.overIndex,
    legalBallNumber: ball.legalBallNumber,
    batter: ball.batter,
    nonStriker: ball.nonStriker,
    bowler: ball.bowler,
    batterRuns: ball.batterRuns,
    extras: ball.extras,
    extraRuns: ball.extraRuns,
    totalRuns: ball.totalRuns,
    isLegalDelivery: ball.isLegalDelivery,
    wicket: ball.wicket ?? null,
    occurredAt: ball.occurredAt.toISOString(),
  });
}

async function drainPeer(peer: MatchPeer): Promise<void> {
  if (
    peer.draining ||
    peer.replaying ||
    peer.socket.readyState !== WebSocket.OPEN
  )
    return;

  peer.draining = true;
  try {
    while (peer.socket.readyState === WebSocket.OPEN) {
      const expectedSeq = peer.lastSeq + 1;
      const nextEvent = peer.pending.get(expectedSeq);

      if (nextEvent) {
        peer.pending.delete(expectedSeq);
        sendJson(peer.socket, nextEvent);
        peer.lastSeq = nextEvent.seq;
        continue;
      }

      const pendingSequences = [...peer.pending.keys()];
      const firstPendingSeq =
        pendingSequences.length > 0
          ? Math.min(...pendingSequences)
          : Number.POSITIVE_INFINITY;
      if (!Number.isFinite(firstPendingSeq) || firstPendingSeq <= expectedSeq)
        break;

      // A later publisher may arrive first. Recover missing committed events from MongoDB.
      const missing = await BallModel.find({
        matchId: peer.matchId,
        seq: { $gte: expectedSeq, $lt: firstPendingSeq },
      })
        .sort({ seq: 1 })
        .limit(REPLAY_BATCH_SIZE)
        .lean();

      if (missing.length === 0) break;

      for (const storedBall of missing) {
        if (storedBall.seq !== peer.lastSeq + 1) {
          peer.socket.close(1011, "The stored event sequence contains a gap.");
          return;
        }
        sendJson(peer.socket, toBallEvent(storedBall));
        peer.lastSeq = storedBall.seq;
      }

      for (const seq of peer.pending.keys()) {
        if (seq <= peer.lastSeq) peer.pending.delete(seq);
      }
    }
  } catch (error) {
    logger.error(
      {
        message:
          error instanceof Error ? error.message : "Unknown replay drain error",
      },
      "WebSocket delivery drain failed",
    );
    peer.socket.close(1011, "Unable to synchronize the live feed.");
  } finally {
    peer.draining = false;
  }
}

async function replayBeforeLive(peer: MatchPeer): Promise<void> {
  try {
    const match = await MatchModel.findById(peer.matchId)
      .select("latestSeq")
      .lean();
    if (!match) {
      peer.socket.close(1008, "Match not found.");
      return;
    }
    if (peer.lastSeq > match.latestSeq) {
      peer.socket.close(1008, "The supplied sequence is ahead of the match.");
      return;
    }

    while (peer.socket.readyState === WebSocket.OPEN) {
      const snapshot = await MatchModel.findById(peer.matchId)
        .select("latestSeq")
        .lean();
      if (!snapshot) {
        peer.socket.close(1008, "Match not found.");
        return;
      }

      const storedBalls = await BallModel.find({
        matchId: peer.matchId,
        seq: { $gt: peer.lastSeq, $lte: snapshot.latestSeq },
      })
        .sort({ seq: 1 })
        .limit(REPLAY_BATCH_SIZE)
        .lean();

      for (const storedBall of storedBalls) {
        if (storedBall.seq !== peer.lastSeq + 1) {
          peer.socket.close(1011, "The stored event sequence contains a gap.");
          return;
        }
        sendJson(peer.socket, toBallEvent(storedBall));
        peer.lastSeq = storedBall.seq;
      }

      // Drop copies that were both read from storage and received during replay.
      for (const seq of peer.pending.keys()) {
        if (seq <= peer.lastSeq) peer.pending.delete(seq);
      }

      const hasQueuedNewerEvent = peer.pending.size > 0;
      if (peer.lastSeq >= snapshot.latestSeq && !hasQueuedNewerEvent) {
        peer.replaying = false;
        void drainPeer(peer);
        return;
      }

      if (storedBalls.length === REPLAY_BATCH_SIZE) continue;

      if (peer.lastSeq < snapshot.latestSeq && storedBalls.length === 0) {
        peer.socket.close(1011, "The stored event sequence contains a gap.");
        return;
      }
    }
  } catch (error) {
    logger.error(
      {
        message:
          error instanceof Error ? error.message : "Unknown replay error",
      },
      "WebSocket replay failed",
    );
    peer.socket.close(1011, "Unable to replay missed deliveries.");
  }
}

function queueBall(peer: MatchPeer, event: BallEvent): void {
  if (event.seq <= peer.lastSeq) return;

  peer.pending.set(event.seq, event);
  if (peer.pending.size > MAX_PENDING_EVENTS) {
    peer.socket.close(
      1013,
      "Too many queued events. Reconnect to replay the feed.",
    );
    return;
  }

  if (!peer.replaying) void drainPeer(peer);
}

interface LeaderboardEntry {
  userId: string;
  name: string;
  points: number;
  predictions: number;
  exactPredictions: number;
}

/** Dispatch a validated event to the sockets connected to this API process. */
function dispatchRealtimeEvent(event: RealtimeEvent): void {
  if (event.type === "sync") {
    for (const peers of peersByMatch.values()) {
      for (const peer of peers) sendJson(peer.socket, event);
    }
    return;
  }

  if (event.type === "ball") {
    for (const peer of peersByMatch.get(event.matchId) ?? [])
      queueBall(peer, event);
    return;
  }

  if (event.type === "chat") {
    for (const peer of peersByMatch.get(event.message.matchId) ?? [])
      sendJson(peer.socket, event);
    return;
  }

  if (event.type === "commentary") {
    for (const peer of peersByMatch.get(event.commentary.matchId) ?? [])
      sendJson(peer.socket, event);
    return;
  }

  for (const peer of peersByMatch.get(event.matchId) ?? [])
    sendJson(peer.socket, event);
}

export function publishBall(event: BallEvent): void {
  dispatchRealtimeEvent(event);
  publishToRedis(event);
}

export function publishChatMessage(message: ChatBroadcast): void {
  const event: RealtimeEvent = { type: "chat", message };
  dispatchRealtimeEvent(event);
  publishToRedis(event);
}

export function publishCommentary(commentary: CommentaryBroadcast): void {
  const event: RealtimeEvent = { type: "commentary", commentary };
  dispatchRealtimeEvent(event);
  publishToRedis(event);
}

export function publishLeaderboard(
  matchId: string,
  leaderboard: LeaderboardEntry[],
): void {
  const event: RealtimeEvent = { type: "leaderboard", matchId, leaderboard };
  dispatchRealtimeEvent(event);
  publishToRedis(event);
}

export async function attachRealtime(server: HttpServer): Promise<() => void> {
  const webSocketServer = new WebSocketServer({
    noServer: true,
    maxPayload: 1_024,
    perMessageDeflate: false,
  });

  await connectRealtimeBus(dispatchRealtimeEvent);

  server.on("upgrade", (request, socket, head) => {
    const url = new URL(request.url ?? "/", "http://localhost");

    if (url.pathname !== "/ws") {
      rejectUpgrade(socket, 404, "Not Found");
      return;
    }

    if (!originIsAllowed(request)) {
      rejectUpgrade(socket, 403, "Forbidden");
      return;
    }

    const matchId = matchIdSchema.safeParse(url.searchParams.get("matchId"));
    const sinceText = url.searchParams.get("since") ?? "0";
    const since = /^(0|[1-9]\d*)$/.test(sinceText)
      ? Number(sinceText)
      : Number.NaN;
    const ip = request.socket.remoteAddress ?? "unknown";
    const totalConnections = [...connectionCountByIp.values()].reduce(
      (sum, count) => sum + count,
      0,
    );

    if (!matchId.success || !Number.isSafeInteger(since) || since < 0) {
      rejectUpgrade(socket, 400, "Bad Request");
      return;
    }

    if (!acceptHandshake(ip) || totalConnections >= MAX_TOTAL_CONNECTIONS) {
      rejectUpgrade(socket, 429, "Too Many Requests");
      return;
    }

    webSocketServer.handleUpgrade(request, socket, head, (webSocket) => {
      const peer: MatchPeer = {
        socket: webSocket,
        matchId: matchId.data,
        ip,
        lastSeq: since,
        replaying: true,
        draining: false,
        alive: true,
        removed: false,
        pending: new Map(),
      };

      addPeer(peer);
      webSocket.on("pong", () => {
        peer.alive = true;
      });

      webSocket.on("message", () => {
        webSocket.close(1008, "This connection is read-only.");
      });

      webSocket.on("close", () => removePeer(peer));
      webSocket.on("error", (error) => {
        logger.debug(
          { message: error.message, matchId: peer.matchId },
          "WebSocket client error",
        );
        removePeer(peer);
      });

      void replayBeforeLive(peer);
    });
  });

  const heartbeat = setInterval(() => {
    for (const peers of peersByMatch.values()) {
      for (const peer of peers) {
        if (!peer.alive) {
          peer.socket.terminate();
          continue;
        }
        peer.alive = false;
        peer.socket.ping();
      }
    }
  }, 30_000);

  return () => {
    clearInterval(heartbeat);
    for (const peers of peersByMatch.values()) {
      for (const peer of peers) {
        peer.socket.close(1001, "Server is shutting down.");
        removePeer(peer);
      }
    }
    webSocketServer.close();
  };
}
