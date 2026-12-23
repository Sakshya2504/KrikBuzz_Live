# Operations and deployment guide

## Local prerequisites

- Node.js 22 or newer.
- The Yarn version declared in the root \`package.json\`, activated through Corepack.
- Docker Engine and Docker Compose.
- Optional Gemini credentials for AI moderation, commentary and Ask the Match.

## Local startup

From the repository root:

\`\`\`sh
cp .env.example .env
yarn install
docker compose up -d --wait
yarn dev
\`\`\`

The Compose stack starts:

- MongoDB 8 as a single-node replica set, published only to \`127.0.0.1:27018\` (container port \`27018\`).
- Redis, published only to \`127.0.0.1:6380\` (container port \`6379\`), with a 128 MB memory cap and \`noeviction\` policy.

The local Redis instance has no authentication or TLS and persistence is disabled. The local MongoDB instance is also unauthenticated. These bindings are intentionally loopback-only and are not suitable for a shared network.

The API listens on port 4000 and Vite serves the client on port 5173 by default. The root \`.env.example\` uses \`mongodb://127.0.0.1:27018/krikbuzz?replicaSet=rs0\` and \`redis://127.0.0.1:6380\` to match these published host ports.

## Windows PowerShell startup

From the repository root, create the local environment file only when it does not already exist, then fill in the credentials you intend to use:

```powershell
if (-not (Test-Path .env)) {
    Copy-Item .env.example .env
}
```

This guard prevents a later setup run from overwriting an existing local `.env` file and its credentials.

Start the local infrastructure and both applications:

```powershell
docker compose up -d --wait
yarn dev
```

The API resolves the repository-root `.env` relative to its own module location, so startup does not depend on the shell's current working directory and does not require a manually set `DOTENV_CONFIG_PATH`. The root manifest pins Yarn through `packageManager` at 4.6.0.

For separate terminals, start the API and web app from the repository root:

```powershell
yarn workspace @krikbuzz/api dev
```

```powershell
yarn workspace @krikbuzz/web dev
```

Keep both terminals open while testing. Never commit the root `.env` file or paste its secrets into logs, issues or source control.

## Smoke checks

\`\`\`sh
curl http://localhost:4000/api/health
curl http://localhost:4000/api/ready
\`\`\`

Liveness should return HTTP 200 and exactly \`{"status":"ok"}\`. Readiness returns HTTP 200 when MongoDB and configured Redis are ready; otherwise it returns HTTP 503 with \`{"status":"unavailable"}\`.

The API startup sequence connects MongoDB, creates required collection indexes, connects Redis when configured, provisions the optional admin, ensures the demo match exists, attaches the realtime subscriber and WebSocket handler, then starts the HTTP listener and demo simulator. The operator re-ran dependency installation, type-check, tests, production build, formatting, API health/readiness, match listing and the CricketData route on 2026-12-23. The evidence and remaining limits are recorded in [Local Validation](LOCAL_VALIDATION.md).

## Environment configuration

The committed local Compose mapping uses MongoDB host port \`27018\` and Redis host port \`6380\`; keep \`MONGO_URI\` and \`REDIS_URL\` in the root \`.env\` aligned with those host ports. Inside the Redis container, Redis continues to listen on port \`6379\`.

Use \`.env.example\` as the local template. Important variables:

- \`NODE_ENV\`: set to \`production\` in production.
- \`API_PORT\`: API listener port.
- \`CORS_ORIGINS\`: comma-separated exact browser origins.
- \`TRUST_PROXY_HOPS\`: set only to the number of trusted proxies in front of the API.
- \`MONGO_URI\`: a transaction-capable MongoDB replica set or sharded cluster.
- \`REDIS_URL\`: local \`redis://\` or production TLS \`rediss://\`.
- \`JWT_SECRET\`: unique high-entropy secret; never use the example value in production.
- \`ADMIN_EMAIL\` and \`ADMIN_PASSWORD\`: configure together or leave both empty.
- \`GEMINI_API_KEY\` and \`GEMINI_MODEL\`: keep on the API server; both are required by the AI features.

Production environment validation requires a non-example JWT secret, TLS MongoDB, TLS Redis and Gemini credentials. The Redis endpoint must begin with \`rediss://\`.

## Shared Redis behavior

When \`REDIS_URL\` is set, each API instance opens a command client and a dedicated subscriber client. The subscriber listens on the versioned realtime channel. Publishers deliver events to their local sockets and publish validated event envelopes to Redis; other instances forward valid events to their own local sockets.

Redis is required for cross-instance pub/sub and shared rate limits. If it is not configured in development, rate limits fall back to in-process maps and each process only serves its own local sockets.

Redis pub/sub is transient. It is not a durable queue. Ball events are replayed from MongoDB using the client's last sequence cursor. Chat, commentary and leaderboard notifications missed during a Redis interruption should be recovered by refreshing their read endpoints. A Redis reconnect causes a synchronization signal so connected clients reconnect and replay.

## Rate-limit policy

| Scope         | Limit                       | Identity             |
| ------------- | --------------------------- | -------------------- |
| General API   | 240 requests per 60 seconds | Request IP           |
| Signup/login  | 20 attempts per 15 minutes  | Request IP           |
| Ask the Match | 8 requests per 60 seconds   | Authenticated fan id |
| Chat          | 5 messages per 10 seconds   | Fan id and match id  |

Fixed-window counters use atomic Redis increments and expiry. Chat uses an atomic sorted-set sliding window. In production, rate-limited requests fail closed when Redis is not ready or a Redis operation fails. Do not bypass this behavior to restore traffic.

## Operator-run WebSocket load check

Start the API and demo simulator, then run:

\`\`\`sh
yarn workspace @krikbuzz/api load:ws
\`\`\`

Defaults:

- 50 concurrent WebSocket clients.
- 30-second measurement window.
- 12-second connection deadline.
- 1,000 ms p95 event-age threshold.

Optional environment overrides:

- \`LOAD_API_URL\`
- \`LOAD_CLIENTS\` (1 to 500)
- \`LOAD_DURATION_MS\` (5,000 to 600,000)
- \`LOAD_MAX_DELAY_MS\` (positive integer)

The script connects to the \`demo\` feed from its current latest sequence and reports connected clients, total events, sequence gaps, duplicates, errors, p50/p95/max event age and per-client event counts. It exits non-zero for connection failures, no events, gaps, client errors or p95 above the configured threshold.

The recorded age is calculated from the persisted event's \`occurredAt\` timestamp to the load client's clock. It is not a pure network transit measurement; clock synchronization matters when client and API run on different machines. This single-endpoint test does not by itself prove multi-instance Redis fan-out or production capacity. Run separate multi-process tests before making horizontal-scaling claims.

Run load checks against a controlled environment, not a shared production match. Record API CPU and memory, Redis health and command latency, MongoDB connection/transaction metrics and the exact test configuration with each report.

## Production deployment checklist

- Use a transaction-capable, authenticated MongoDB deployment with TLS, private networking, backups and tested restore procedures.
- Use a managed Redis service with TLS, authentication/ACLs, private networking and capacity/eviction monitoring.
- Do not publish MongoDB or Redis ports to the public internet.
- Configure \`CORS_ORIGINS\` with exact production origins.
- Configure \`TRUST_PROXY_HOPS\` to match the verified ingress topology.
- Use the same JWT secret, MongoDB URI and Redis URL across API replicas.
- Store secrets in a deployment secret manager.
- Use an HTTPS ingress or reverse proxy that supports WebSocket upgrades.
- Allow graceful API shutdown and reconnecting WebSocket clients.
- Monitor Redis memory, evictions, clients, command latency and pub/sub subscribers.
- Monitor MongoDB connection-pool saturation, slow queries, transaction retries and storage capacity.
- Monitor Gemini failures, latency, rate limits and usage budgets.
- Retain logs and test reports without recording secrets or private credentials.

## Horizontal scaling notes

The simulator lease prevents every API replica from generating its own automatic demo deliveries. WebSocket socket sets and connection accounting remain local to each API process. Redis carries new events between instances; MongoDB remains authoritative for replay and persisted fan content.

A Redis interruption after startup makes readiness return 503 while Redis is unavailable. Protected rate-limited writes fail closed. A Redis connection failure during startup prevents the API from beginning to listen in production. Restore Redis connectivity and verify readiness before returning traffic.

## Recovery notes

**Redis unavailable:** Check service health, TLS certificate validity, ACL credentials, DNS, network policy and connection limits. Do not disable production rate limiting. After Redis is restored, confirm readiness and verify realtime subscribers are active. Clients should reconnect and reload persisted chat, commentary and leaderboard panels.

**API process restarted:** Clients reconnect with the last applied ball sequence. The hub replays committed balls from MongoDB. Fan-panel GET endpoints restore persisted non-ball content.

**MongoDB unavailable:** Readiness returns 503. Do not accept delivery writes until MongoDB transaction and index health are restored. Confirm replica-set health before returning traffic.

**Gemini unavailable:** Chat moderation fails closed. Commentary remains non-blocking and may be skipped. Ask the Match returns a service-unavailable response. Restore credentials/provider access and monitor model usage.

## Deployment boundary

The repository contains local database services, API runtime configuration, health/readiness checks, Redis integration, a WebSocket load-check script and operational documentation. It does not include a production cloud deployment, API/web container images, cloud manifests, automated migrations, CI/CD workflows, managed backups, observability dashboards or an executed disaster-recovery test. These must be provisioned and validated in the selected hosting environment.
