# Operations and deployment checklist

## Local services

1. Copy .env.example to .env.
2. Keep the local JWT secret for local development only. Do not reuse it in shared environments.
3. Run 'docker compose up -d --wait' to start MongoDB and Redis.
4. Run 'yarn install', then 'yarn dev'.
5. Verify GET /api/health returns { "status": "ok" } and GET /api/ready returns { "status": "ok" }.

Redis is optional only for a single-process local development run. When REDIS_URL is set, the API connects to Redis and uses it for cross-instance event fan-out and shared rate limits.

## Production environment

Set the following values through the deployment platform's secret manager or environment configuration:

- NODE_ENV=production
- A unique high-entropy JWT_SECRET
- A TLS-enabled MONGO_URI with authentication and backups
- A TLS-enabled REDIS_URL beginning with rediss://
- GEMINI_API_KEY and GEMINI_MODEL
- Exact browser origins in CORS_ORIGINS
- TRUST_PROXY_HOPS to match the verified reverse proxy topology

Do not publish MongoDB or Redis ports. Put both data services on private networking. Enable Redis authentication and ACLs. Store database credentials and model API keys in a managed secret store. Configure TLS termination at a trusted ingress or reverse proxy and forward only validated proxy headers.

Redis is a required production dependency. A Redis outage makes /api/ready return 503 and causes protected rate-limited writes to fail closed. Ball score persistence remains in MongoDB. Pub/sub notifications are transient; after a client reconnects it should reload chat, commentary and leaderboard history through their read APIs. Ball delivery replay uses the stored sequence cursor and is durable.

## Horizontal scaling

- Run at least one MongoDB replica set with transaction support.
- Run a shared authenticated Redis service with TLS.
- Run multiple stateless API processes behind a load balancer with WebSocket upgrade support and connection affinity where required by the platform.
- Keep the simulator lease enabled so only one process advances the demo match.
- Use the same JWT secret, MongoDB URI and Redis URL for all API replicas.
- Allow WebSocket clients to reconnect and replay from their last applied ball sequence.
- Monitor Redis memory, evictions, connection count, command latency and pub/sub subscriber counts.
- Monitor MongoDB transaction retries, connection pool saturation and slow queries.
- Configure a rolling shutdown grace period longer than the API's in-flight request deadline.

Redis pub/sub distributes new events; it is not a durable queue. The MongoDB ball collection remains the source for replay. Chat and commentary are persisted before they are published.

## Operator-run WebSocket load check

Start the API and local simulator, then run:

'yarn workspace @krikbuzz/api load:ws'

The default check opens 50 WebSocket clients for 30 seconds and reports event counts, sequence gaps, duplicates, errors and p50/p95/max delivery age. The p95 target defaults to 1,000 ms. Configure LOAD_API_URL, LOAD_CLIENTS, LOAD_DURATION_MS and LOAD_MAX_DELAY_MS to adjust the run.

The command exits non-zero when clients fail to connect, no ball events arrive, a sequence gap or client error occurs, or the measured p95 exceeds the configured threshold. Run it against a controlled environment, not a shared production match. Record CPU, memory, Redis and MongoDB metrics with each run. Do not claim a latency or capacity objective has passed until the test has been executed and its report retained.

## Recovery notes

Redis unavailable: Check the managed service health, TLS certificate validity, ACL user, DNS, private-network rules and connection limits. /api/ready should report 503. Do not disable production rate limiting to restore writes. Restore Redis connectivity, verify readiness, then re-check protected endpoints.

API process restarted: Clients reconnect to /ws with their last applied sequence. The server replays committed balls from MongoDB. Clients then refresh chat, commentary and leaderboard read APIs to recover transient notifications missed during the outage.

MongoDB unavailable: Readiness returns 503. Do not accept ball writes until transactions and indexes are available again. Confirm replica-set health before returning traffic.

## Deployment boundary

This repository includes local MongoDB and Redis services, environment validation, health/readiness behavior and an operator-run WebSocket load check. It does not include a production cloud deployment, Docker application images, automated migration jobs, CI/CD workflows, backups, observability dashboards or an executed disaster-recovery test. Those must be configured and validated in the selected hosting environment.
