# Security baseline

This document describes implemented application controls and the remaining operational work. It is not a security certification or a guarantee that the application is vulnerability-free.

## Identity and authorization

- Passwords are hashed with bcrypt; shared signup/login validation enforces bcrypt's 72-byte UTF-8 input limit.
- Password hashes are excluded from normal user query projections.
- JWT verification pins the signing algorithm, issuer and audience, and tokens expire after one hour.
- Authenticated requests reload the user's current role from MongoDB.
- Public signup uses a strict schema and always creates a fan; caller-supplied role fields are rejected.
- Admin provisioning uses server-side environment credentials and requires both admin variables together.
- Prediction, chat and Ask the Match writes require the fan role.
- Manual simulation requires the admin role.

## HTTP and browser boundary

- CORS uses an explicit origin allowlist for browser requests.
- Helmet supplies secure HTTP response headers.
- Express framework fingerprinting is disabled.
- JSON request bodies are limited to 32 KB.
- Centralized errors avoid returning stack traces to clients.
- The API uses explicit rate-limit middleware and reports limit headers and retry timing when blocked.
- Liveness and readiness routes are mounted before the general API rate limiter so service health remains observable during limiter outages.
- Proxy trust is disabled by default and must be configured to match the actual ingress topology.

Requests without an Origin header are accepted by the CORS middleware for non-browser clients. CORS is not an authentication control.

## Rate limiting and Redis

When Redis is configured:

- General API requests are limited to 240 per 60 seconds per request IP.
- Signup and login are limited to 20 attempts per 15 minutes per request IP.
- Ask the Match is limited to eight requests per 60 seconds per authenticated fan.
- Chat is limited to five messages per ten seconds per fan and match.

Fixed-window limits use atomic Redis counters with expiry. Chat uses a Redis sorted-set sliding window and an atomic Lua script. Redis keys hash caller identities. In-memory rate-limit fallbacks are used only when Redis is not configured in development.

Production startup requires a TLS Redis URL beginning with \`rediss://\`. Protected rate-limited requests fail closed when Redis is unavailable or the Redis operation fails. The local Compose Redis service has no authentication or TLS, has persistence disabled and binds only to loopback; it is development-only.

## MongoDB and scoring integrity

- Environment variables are validated at startup.
- Match sequence allocation, score mutation and ball insertion use one MongoDB transaction.
- Unique indexes protect email uniqueness, match ball sequence uniqueness, prediction uniqueness and commentary trigger uniqueness.
- The simulator uses a database lease to prevent multiple API instances from advancing the same demo stream.
- The database is the source of truth for scores, predictions, chat and commentary.

Production MongoDB must use authentication, TLS, private networking, appropriate backups and tested recovery procedures. The local database is unauthenticated and must not be exposed to a network.

## WebSocket and Redis event boundary

- WebSocket upgrades validate route, match identifier, sequence cursor and browser origin.
- Per-IP and total connection limits, handshake limits, payload limits, bounded pending queues and slow-client disconnects are applied per API process.
- WebSocket connections are read-only; all writes use authenticated HTTP routes.
- Redis event envelopes and nested event payloads are schema-validated before dispatch.
- Each publisher tags its process instance id so it does not echo its own events to local peers.
- Ball replay is served from MongoDB; pub/sub is transient and not the durable event store.
- Redis pub/sub does not centralize per-process socket counts, per-IP WebSocket limits or peer memory.

The WebSocket match feed is public and read-only. If the product changes to expose private match data, subscription authentication and authorization must be added before release.

## Gemini and AI safety

- Gemini API keys are referenced only by server-side code and are never sent to the browser.
- Chat moderation expects a structured model response and fails closed on missing credentials, provider errors, timeouts or malformed output.
- Commentary is scheduled after the score transaction and cannot block ball persistence or immediate ball fan-out.
- Ask the Match is authenticated, rate-limited and grounded in a server-retrieved match snapshot and recent stored deliveries.
- AI commentary and answers are generated text, not official match data. The persisted score and ball collections remain authoritative.

Grounded prompts reduce unsupported output but do not guarantee that a model response is factually perfect. Monitor provider usage, model behavior and failure rates.

## Secrets and deployment controls

- Local environment files and secrets must not be committed.
- The example JWT secret is for local development only. Production startup rejects that exact value and requires a unique secret.
- Production MongoDB must use TLS.
- Production Redis must use TLS and a \`rediss://\` URL.
- Store production database credentials, JWT secrets and Gemini keys in a secret manager.
- Keep MongoDB and Redis on private networking. Never expose either directly to the public internet.
- Set exact allowed browser origins and only trust known reverse proxies.

## Remaining operational work

The repository does not provision production infrastructure. Before deployment, complete:

- Production HTTPS and ingress configuration.
- Managed MongoDB/Redis access controls, backup and restore validation.
- Dependency and container scanning.
- Central logs, metrics, alerting and audit controls.
- Multi-process Redis fan-out and Redis outage/recovery tests.
- Slow-consumer, replay-race, authorization and load tests.
- AI prompt/output evaluations and usage budgets.
- Incident response and disaster-recovery runbooks.

No application build/test/deploy CI/CD pipeline or automated security-scanning workflow is configured. A separate GitHub Actions workflow builds the LaTeX documentation PDFs; it is not an application CI pipeline.

## Local verification addendum - 2026-12-23

The operator re-ran the workspace type-check, API tests (43 passed, 0 failed), production build, formatting check and `git diff --check`. The signup role restriction, protected-route authentication, API liveness/readiness, match listing and CricketData route had also been exercised locally. Earlier evidence records a safe Gemini moderation request and a five-client WebSocket recovery test. These local checks do not replace a production security assessment, dependency/container scanning, multi-process tests, the 50-client diagnostic or a penetration test. See [Local Validation](LOCAL_VALIDATION.md) and [Submission Readiness](SUBMISSION_READINESS.md).
