import { randomUUID } from "node:crypto";
import { z } from "zod";
import { ballEventSchema } from "@krikbuzz/contracts";
import { logger } from "../lib/logger.js";
import {
  getRedisCommandClient,
  getRedisSubscriberClient,
} from "../redis/connection.js";

const CHANNEL = "krikbuzz:realtime:v1";
const instanceId = randomUUID();

const chatMessageSchema = z
  .object({
    id: z.string().min(1),
    matchId: z.string().min(1).max(64),
    userId: z.string().min(1),
    userName: z.string().min(1).max(60),
    text: z.string().min(1).max(400),
    createdAt: z.string().datetime(),
  })
  .strict();

const commentarySchema = z
  .object({
    id: z.string().min(1),
    matchId: z.string().min(1).max(64),
    text: z.string().min(12).max(320),
    sourceSeq: z.number().int().positive(),
    innings: z.number().int().min(1).max(4),
    createdAt: z.string().datetime(),
  })
  .strict();

const leaderboardEntrySchema = z
  .object({
    userId: z.string().min(1),
    name: z.string().min(1).max(60),
    points: z.number().int().min(0),
    predictions: z.number().int().min(0),
    exactPredictions: z.number().int().min(0),
  })
  .strict();

export const realtimeEventSchema = z.union([
  ballEventSchema,
  z.object({ type: z.literal("chat"), message: chatMessageSchema }).strict(),
  z
    .object({ type: z.literal("commentary"), commentary: commentarySchema })
    .strict(),
  z
    .object({
      type: z.literal("leaderboard"),
      matchId: z.string().min(1).max(64),
      leaderboard: z.array(leaderboardEntrySchema).max(100),
    })
    .strict(),
  z.object({ type: z.literal("sync") }).strict(),
]);

const envelopeSchema = z
  .object({
    instanceId: z.string().uuid(),
    event: realtimeEventSchema,
  })
  .strict();

export type RealtimeEvent = z.infer<typeof realtimeEventSchema>;
export type RedisRealtimeEnvelope = z.infer<typeof envelopeSchema>;

/** Parse messages as untrusted input before they reach connected WebSocket clients. */
export function parseRealtimeEnvelope(
  value: unknown,
): RedisRealtimeEnvelope | null {
  const result = envelopeSchema.safeParse(value);
  return result.success ? result.data : null;
}

export async function connectRealtimeBus(
  onEvent: (event: RealtimeEvent) => void,
): Promise<void> {
  const subscriber = getRedisSubscriberClient();
  if (!subscriber) return;

  let subscriberReconnecting = false;
  subscriber.on("reconnecting", () => {
    subscriberReconnecting = true;
  });
  subscriber.on("ready", () => {
    if (!subscriberReconnecting) return;
    subscriberReconnecting = false;
    // Force local clients to reconnect so they replay missed balls from MongoDB.
    onEvent({ type: "sync" });
  });

  const publisher = getRedisCommandClient();
  let publisherReconnecting = false;
  publisher?.on("reconnecting", () => {
    publisherReconnecting = true;
  });
  publisher?.on("ready", () => {
    if (!publisherReconnecting) return;
    publisherReconnecting = false;
    onEvent({ type: "sync" });
    publishRealtimeEvent({ type: "sync" });
  });

  await subscriber.subscribe(CHANNEL, (message) => {
    let parsedJson: unknown;

    try {
      parsedJson = JSON.parse(message) as unknown;
    } catch {
      logger.warn("Ignored malformed JSON on the realtime Redis channel");
      return;
    }

    const envelope = parseRealtimeEnvelope(parsedJson);
    if (!envelope) {
      logger.warn("Ignored invalid event on the realtime Redis channel");
      return;
    }

    // The publishing API already delivered this event to its local peers.
    if (envelope.instanceId === instanceId) return;

    onEvent(envelope.event);
  });

  logger.info({ channel: CHANNEL }, "Realtime Redis subscription is active");
}

export function publishRealtimeEvent(event: RealtimeEvent): void {
  const publisher = getRedisCommandClient();
  if (!publisher?.isReady) return;

  const envelope: RedisRealtimeEnvelope = { instanceId, event };

  void publisher
    .publish(CHANNEL, JSON.stringify(envelope))
    .catch((error: unknown) => {
      logger.error(
        {
          message:
            error instanceof Error ? error.message : "Unknown publish error",
        },
        "Realtime event could not be published to Redis",
      );
    });
}
