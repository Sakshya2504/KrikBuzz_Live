# Segment 5 implementation review

## Scope implemented

- Added a local Redis service to Compose, bound to loopback with a bounded memory cap, \`noeviction\` policy and health check.
- Added the Node Redis client with dedicated command and subscriber connections, reconnect handling and graceful shutdown.
- Added a versioned Redis pub/sub bus with strict event-envelope validation and per-process origin ids.
- Added cross-process forwarding for ball, chat, commentary and leaderboard events.
- Kept MongoDB as the source of truth. Ball delivery replay remains backed by stored sequence numbers; Redis pub/sub is transient and is not described as a durable event log.
- Added synchronization signaling so clients reconnect after Redis subscriber/publisher reconnection and recover ball delivery from MongoDB.
- Replaced process-local general API, authentication and Ask the Match request limits with atomic Redis fixed-window counters.
- Replaced process-local fan chat throttling with an atomic Redis sorted-set sliding window.
- Kept in-memory rate-limit fallbacks for single-process local development only. Production configuration requires TLS Redis and rate-limited requests fail closed when Redis is unavailable.
- Added Redis-aware readiness checks while preserving the exact liveness contract.
- Added Redis event-envelope tests and shared rate-limit unit tests.
- Added an operator-run WebSocket load-check script with a default of 50 clients for 30 seconds.
- Updated README, API, architecture, data/scoring, security, operations and contributor documentation.

## Source-level review checklist

1. Redis connections are created when configured and closed during API shutdown.
2. Subscription traffic uses a dedicated connection; command and publish operations use a separate client.
3. Realtime envelopes are schema-validated and events from the originating process are not rebroadcast to its own peers.
4. Fixed and sliding rate limits use atomic Lua scripts and expire their keys.
5. Production configuration requires a \`rediss://\` URL; protected rate-limited requests fail closed if Redis is unavailable.
6. MongoDB remains authoritative for scores, balls, predictions, chat and commentary; Redis pub/sub is transient.
7. The load-check script reports client connection success, event counts, sequence gaps, duplicates, errors and event age.

## Verification status

The changes were reviewed at source level, but the repository editing environment could not execute the project. The following have not been run here:

- \`yarn install\`
- \`yarn build\`
- \`yarn typecheck\`
- \`yarn test\`
- Docker Compose startup and service health checks
- Redis Lua script integration against a live Redis server
- Two-process Redis fan-out/reconnect test
- The 50-client WebSocket load check
- Browser and Gemini integration checks

The p95 threshold in the load script is a configured diagnostic threshold, not a measured result or a proven service-level objective. The script measures event age from the persisted \`occurredAt\` timestamp; it does not isolate pure network transit latency.

## Production limitations

No production cloud environment was provisioned. No API/web container images, deployment manifests, managed database configuration, CI/CD workflow, backups, central metrics or executed disaster-recovery exercise were created. A cloud operator must configure and validate those items before production use.


## Local verification addendum - 2026-12-22

The local Compose Redis and MongoDB services reached healthy status; Redis returned `PONG` and MongoDB reported replica-set state `PRIMARY`. After an API restart, a five-client WebSocket diagnostic ran for 10 seconds: 5/5 clients connected, 25 events were received, and the script reported zero gaps, duplicates or client errors. Reported event age was p50 3 ms, p95 4 ms and maximum 4 ms. This was a single-API, five-client local diagnostic. The default 50-client run and multi-process Redis fan-out/reconnect test were not captured. See [Local Validation](LOCAL_VALIDATION.md).
