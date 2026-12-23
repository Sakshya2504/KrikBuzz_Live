import WebSocket from "ws";

interface MatchSummary {
  id: string;
  latestSeq: number;
}

interface MatchListResponse {
  matches: MatchSummary[];
}

interface BallMessage {
  type: "ball";
  seq: number;
  occurredAt: string;
}

interface ClientMetrics {
  connected: boolean;
  events: number;
  gaps: number;
  duplicates: number;
  errors: number;
  lastSeq: number;
}

const apiBaseUrl = (
  process.env.LOAD_API_URL ?? "http://localhost:4000"
).replace(/\/$/, "");
const clientsRequested = Number(process.env.LOAD_CLIENTS ?? 50);
const durationMs = Number(process.env.LOAD_DURATION_MS ?? 30_000);
const maxDelayMs = Number(process.env.LOAD_MAX_DELAY_MS ?? 1_000);
const connectionTimeoutMs = 12_000;

function percentile(values: number[], value: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((left, right) => left - right);
  const index = Math.min(
    sorted.length - 1,
    Math.ceil(value * sorted.length) - 1,
  );
  return sorted[index] ?? 0;
}

function assertLoadConfiguration(): void {
  if (
    !Number.isInteger(clientsRequested) ||
    clientsRequested < 1 ||
    clientsRequested > 500
  ) {
    throw new Error("LOAD_CLIENTS must be an integer from 1 to 500.");
  }
  if (
    !Number.isInteger(durationMs) ||
    durationMs < 5_000 ||
    durationMs > 600_000
  ) {
    throw new Error("LOAD_DURATION_MS must be between 5000 and 600000.");
  }
  if (!Number.isInteger(maxDelayMs) || maxDelayMs < 1) {
    throw new Error("LOAD_MAX_DELAY_MS must be a positive integer.");
  }
}

async function getDemoSequence(): Promise<number> {
  const response = await fetch(apiBaseUrl + "/api/matches", {
    headers: { Accept: "application/json" },
  });
  if (!response.ok)
    throw new Error("Could not load matches for the live feed test.");

  const payload = (await response.json()) as MatchListResponse;
  const demo = payload.matches.find((match) => match.id === "demo");
  if (!demo) throw new Error("The demo match does not exist.");
  return demo.latestSeq;
}

function makeWebSocketUrl(since: number): string {
  const url = new URL("/ws", apiBaseUrl);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  url.searchParams.set("matchId", "demo");
  url.searchParams.set("since", String(since));
  return url.toString();
}

async function run(): Promise<void> {
  assertLoadConfiguration();

  const startingSequence = await getDemoSequence();
  const socketUrl = makeWebSocketUrl(startingSequence);
  const latencies: number[] = [];
  const metrics: ClientMetrics[] = Array.from(
    { length: clientsRequested },
    () => ({
      connected: false,
      events: 0,
      gaps: 0,
      duplicates: 0,
      errors: 0,
      lastSeq: startingSequence,
    }),
  );
  const sockets: WebSocket[] = [];

  let stopAt = Number.POSITIVE_INFINITY;
  let openCount = 0;
  let resolveConnections: (() => void) | undefined;
  let rejectConnections: ((error: Error) => void) | undefined;

  const allConnected = new Promise<void>((resolve, reject) => {
    resolveConnections = resolve;
    rejectConnections = reject;
  });

  const connectionTimer = setTimeout(() => {
    rejectConnections?.(
      new Error("Not all WebSocket load clients connected in time."),
    );
  }, connectionTimeoutMs);

  metrics.forEach((client, index) => {
    const socket = new WebSocket(socketUrl);
    sockets.push(socket);

    socket.on("open", () => {
      client.connected = true;
      openCount += 1;
      if (openCount === clientsRequested) {
        clearTimeout(connectionTimer);
        resolveConnections?.();
      }
    });

    socket.on("message", (raw) => {
      let message: unknown;
      try {
        message = JSON.parse(raw.toString()) as unknown;
      } catch {
        client.errors += 1;
        return;
      }

      if (
        typeof message !== "object" ||
        message === null ||
        !("type" in message) ||
        message.type !== "ball"
      ) {
        return;
      }

      const event = message as BallMessage;
      if (
        !Number.isSafeInteger(event.seq) ||
        typeof event.occurredAt !== "string"
      ) {
        client.errors += 1;
        return;
      }

      if (event.seq <= client.lastSeq) {
        client.duplicates += 1;
        return;
      }
      if (event.seq !== client.lastSeq + 1) {
        client.gaps += 1;
      }

      client.lastSeq = event.seq;
      client.events += 1;

      const delay = Date.now() - Date.parse(event.occurredAt);
      if (Number.isFinite(delay) && delay >= 0) {
        latencies.push(delay);
      }
    });

    socket.on("error", () => {
      client.errors += 1;
      if (!client.connected) {
        rejectConnections?.(
          new Error("A WebSocket load client failed to connect."),
        );
      }
    });

    socket.on("close", () => {
      if (client.connected && Date.now() < stopAt) {
        client.errors += 1;
      }
    });
  });

  try {
    await allConnected;
    stopAt = Date.now() + durationMs;
    console.log(
      "Connected " +
        openCount +
        " clients. Measuring for " +
        durationMs +
        " ms.",
    );
    await new Promise((resolve) => setTimeout(resolve, durationMs));
  } finally {
    clearTimeout(connectionTimer);
    for (const socket of sockets) {
      if (
        socket.readyState === WebSocket.OPEN ||
        socket.readyState === WebSocket.CONNECTING
      ) {
        socket.close(1000, "Load test complete.");
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 300));
    for (const socket of sockets) socket.terminate();
  }

  const totalEvents = metrics.reduce((sum, client) => sum + client.events, 0);
  const totalGaps = metrics.reduce((sum, client) => sum + client.gaps, 0);
  const totalDuplicates = metrics.reduce(
    (sum, client) => sum + client.duplicates,
    0,
  );
  const totalErrors = metrics.reduce((sum, client) => sum + client.errors, 0);
  const report = {
    target: apiBaseUrl,
    clientsRequested,
    clientsConnected: openCount,
    durationMs,
    startingSequence,
    totalEvents,
    totalGaps,
    totalDuplicates,
    totalErrors,
    latencyMs: {
      samples: latencies.length,
      p50: percentile(latencies, 0.5),
      p95: percentile(latencies, 0.95),
      max: latencies.length > 0 ? Math.max(...latencies) : null,
      threshold: maxDelayMs,
    },
    perClient: {
      minEvents: Math.min(...metrics.map((client) => client.events)),
      maxEvents: Math.max(...metrics.map((client) => client.events)),
    },
  };

  console.log(JSON.stringify(report, null, 2));

  if (
    openCount !== clientsRequested ||
    totalEvents === 0 ||
    totalGaps > 0 ||
    totalErrors > 0 ||
    latencies.length === 0 ||
    percentile(latencies, 0.95) > maxDelayMs
  ) {
    process.exitCode = 1;
  }
}

run().catch((error: unknown) => {
  console.error(
    error instanceof Error ? error.message : "Live feed load test failed.",
  );
  process.exitCode = 1;
});
