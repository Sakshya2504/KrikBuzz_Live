import { createClient, type RedisClientType } from "redis";
import { env } from "../config/env.js";
import { logger } from "../lib/logger.js";

type RedisClient = RedisClientType<{}, {}, {}, 3, {}>;

let commandClient: RedisClient | undefined;
let subscriberClient: RedisClient | undefined;

function createRedisClient(): RedisClient {
  const client = createClient({
    url: env.REDIS_URL,
    socket: {
      connectTimeout: 5_000,
      reconnectStrategy: (retries) => Math.min(retries * 250, 5_000),
    },
  });

  client.on("error", (error: Error) => {
    logger.error({ message: error.message }, "Redis connection error");
  });

  client.on("reconnecting", () => {
    logger.warn("Redis connection is reconnecting");
  });

  return client;
}

/**
 * Redis is mandatory in production and optional for a single-process local run.
 * The command connection handles rate limits and publishing. A duplicate
 * connection is reserved for subscription traffic.
 */
export async function connectRedis(): Promise<void> {
  if (!env.REDIS_URL) return;
  if (commandClient?.isReady && subscriberClient?.isReady) return;

  commandClient = createRedisClient();
  subscriberClient = commandClient.duplicate();

  subscriberClient.on("error", (error: Error) => {
    logger.error(
      { message: error.message },
      "Redis subscriber connection error",
    );
  });

  try {
    await commandClient.connect();
    await subscriberClient.connect();
    logger.info("Redis command and subscriber connections are ready");
  } catch (error) {
    await disconnectRedis();
    throw error;
  }
}

export function getRedisCommandClient(): RedisClient | undefined {
  return commandClient;
}

export function getRedisSubscriberClient(): RedisClient | undefined {
  return subscriberClient;
}

export function isRedisReady(): boolean {
  if (!env.REDIS_URL) return !env.isProduction;
  return Boolean(commandClient?.isReady && subscriberClient?.isReady);
}

export async function disconnectRedis(): Promise<void> {
  const clients = [subscriberClient, commandClient].filter(
    (client): client is RedisClient => Boolean(client),
  );

  subscriberClient = undefined;
  commandClient = undefined;

  await Promise.allSettled(
    clients.map(async (client) => {
      if (client.isOpen) {
        await client.quit();
      } else {
        client.destroy();
      }
    }),
  );

  if (clients.length > 0) {
    logger.info("Redis connections closed");
  }
}
