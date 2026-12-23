# KrikBuzz Live

KrikBuzz Live is a mobile-first cricket match centre built with React, TypeScript, Express, MongoDB and Redis. It combines a live scoreboard, ball-by-ball delivery feed, fan predictions, moderated chat, a leaderboard and Gemini-powered match intelligence.

## Project status

All five implementation segments are committed to the \`main\` branch. This separates implementation completion from the local runtime checks recorded in [Local Validation](docs/LOCAL_VALIDATION.md); it is not a production certification.

| Segment    | Scope                                                                                                                                        | Status                                                                                      |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| 1          | Monorepo, client shell, API foundation and security defaults                                                                                 | Implemented                                                                                 |
| 2          | MongoDB persistence, authentication, roles, match reads and scoring engine                                                                   | Implemented                                                                                 |
| 3          | Demo simulator, WebSocket replay, predictions, leaderboard and moderated chat                                                                | Implemented                                                                                 |
| 4          | Responsive match centre, fan interactions and Gemini match intelligence                                                                      | Implemented                                                                                 |
| 5          | Redis pub/sub, shared rate limits, load-test tooling and operational documentation                                                           | Implemented                                                                                 |
| Validation | Local install, type-check, 43 API tests, production build, formatting, Docker/API smoke checks and demo browser flow | Merged-main baseline reported passing on 2026-12-23; final-audit branch still needs local verification |

## Real-match feed and completed results

The `main` branch includes a server-side CricketData current-match integration. The API caches provider snapshots and exposes real fixtures to the client, where fans can view current scores, match-specific chat, Ask the Match, leaderboards and AI match-state notes. A separate **Recent completed real matches** section remains visible in both Live and Demo modes.

The current provider endpoint supplies score snapshots, not verified delivery-by-delivery events. Real-match ball tracking and over predictions remain disabled until a licensed provider delivery endpoint has been verified and its payload adapter has been implemented. Do not treat score changes as individual balls. The built-in demo simulator remains separate and is clearly labelled as generated demo data.

Completed results are limited to matches returned by the provider's current-match feed; this is not a full historical results archive. See [CricketData Live Integration](docs/CRICKETDATA_LIVE_INTEGRATION.md) for cache behavior, provider limits, billing gates and capability boundaries.

## Technology

- **Web:** React, TypeScript and Vite
- **API:** Node.js, Express 5 and TypeScript
- **Data:** MongoDB with Mongoose
- **Realtime:** WebSockets with Redis pub/sub across API processes
- **AI:** Google Gemini for chat moderation, selective live commentary and Ask the Match
- **Contracts:** shared Zod schemas for request and event validation
- **Package manager:** Yarn 4 workspaces

## Requirements

- Node.js 22 or newer
- Yarn 4 through Corepack
- Docker Engine with the Docker Compose plugin
- A Gemini API key and a model enabled for the Google AI project, when AI features are to be used

The root package manifest pins Yarn through the \`packageManager\` field. Use Corepack to activate the declared package-manager version.

## Local setup

1. Clone the repository and open its root directory.
2. Copy \`.env.example\` to \`.env\` once, only if \`.env\` does not already exist; preserve your existing local secrets.
3. Keep the example JWT secret only for local development. Set \`GEMINI_API_KEY\` and \`GEMINI_MODEL\` to enable moderation, commentary and Ask the Match. To enable the real CricketData current-match snapshot feed, set \`CRICKET_API_ENABLED=true\` and add \`CRICKET_API_KEY\` to the API environment; never expose that key through a \`VITE_\` variable.
4. Install packages with \`yarn install\`.
5. Start MongoDB and Redis with \`docker compose up -d --wait\`.
6. Start both applications with \`yarn dev\`.

The local web app is served at \`http://localhost:5173\`. The API is served at \`http://localhost:4000\`. The default WebSocket URL is \`ws://localhost:4000/ws?matchId=demo&since=0\`. Compose publishes MongoDB on host port \`27018\` and Redis on host port \`6380\`; the matching local URIs are shown in \`.env.example\`. See [Operations](docs/OPERATIONS.md) for the verified Windows PowerShell startup commands.

The Compose MongoDB and Redis ports are bound to loopback. The local services are for development and are not configured with production authentication or TLS. Do not expose them to a network.

The setup and as-built implementation PDFs are generated from the checked-in LaTeX sources. The `Build LaTeX handoff PDFs` GitHub Actions workflow compiles both documents and publishes the PDF artifacts.

## Useful commands

| Command                                  | Purpose                                                                             |
| ---------------------------------------- | ----------------------------------------------------------------------------------- |
| \`yarn dev\`                             | Build shared contracts and start the API and web app                                |
| \`yarn build\`                           | Build contracts, API and web app                                                    |
| \`yarn typecheck\`                       | Type-check all workspaces                                                           |
| \`yarn test\`                            | Run the API, scoring, simulator, prediction, chat, rate-limit and Redis event tests |
| \`yarn format\`                          | Format repository files with Prettier                                               |
| \`yarn format:check\`                    | Check formatting without modifying files                                            |
| \`yarn workspace @krikbuzz/api load:ws\` | Run the default 50-client WebSocket feed check                                      |

The WebSocket check runs for 30 seconds by default. It reports connected clients, event counts, sequence gaps, duplicates, client errors and the age of received ball events. It is an operator-run diagnostic, not a CI gate. See [Operations](docs/OPERATIONS.md) before running it.

## Configuration

The root \`.env.example\` documents the supported variables:

| Variable                             | Purpose                                                                                  |
| ------------------------------------ | ---------------------------------------------------------------------------------------- |
| \`NODE_ENV\`                         | Runtime mode: development, test or production                                            |
| \`API_PORT\`                         | Express API port; defaults to 4000                                                       |
| \`CORS_ORIGINS\`                     | Comma-separated allowed browser origins                                                  |
| \`TRUST_PROXY_HOPS\`                 | Number of trusted reverse-proxy hops                                                     |
| \`MONGO_URI\`                        | MongoDB connection string; local default uses replica set \`rs0\` on host port \`27018\` |
| \`REDIS_URL\`                        | Redis URL; local Compose default is \`redis://127.0.0.1:6380\` (container port \`6379\`) |
| \`JWT_SECRET\`                       | Signing secret for short-lived access tokens                                             |
| \`ADMIN_EMAIL\`, \`ADMIN_PASSWORD\`  | Optional paired credentials for server-provisioned admin                                 |
| \`GEMINI_API_KEY\`, \`GEMINI_MODEL\` | Server-side Gemini credentials and model name                                            |
| \`VITE_API_BASE_URL\`                | Optional API base URL for the Vite client                                                |

Redis is optional for a single-process development run. Without it, the API uses process-local rate-limit state and does not provide cross-process pub/sub. Production configuration requires a TLS Redis URL beginning with \`rediss://\`.

In production, use authenticated, TLS-enabled MongoDB and Redis, private networking and a secret manager. The application validates that production MongoDB and Redis connections use TLS and rejects the development JWT secret.

## API overview

The complete request and event contract is documented in [API Reference](docs/API_REFERENCE.md).

| Method | Endpoint                               | Purpose                                                   |
| ------ | -------------------------------------- | --------------------------------------------------------- |
| GET    | \`/api/health\`                        | Liveness; returns exactly \`{"status":"ok"}\`             |
| GET    | \`/api/ready\`                         | Readiness for MongoDB and configured Redis                |
| POST   | \`/api/auth/signup\`                   | Create a fan account                                      |
| POST   | \`/api/auth/login\`                    | Authenticate and receive a Bearer token                   |
| GET    | \`/api/auth/me\`                       | Return the authenticated user                             |
| GET    | \`/api/matches\`                       | List match summaries and score state                      |
| GET    | \`/api/matches/:id/balls?since=<seq>\` | Read stored deliveries after an exclusive sequence cursor |
| GET    | \`/api/matches/:id/chat\`              | Read the latest fifty approved chat messages              |
| GET    | \`/api/matches/:id/commentary\`        | Read persisted commentary                                 |
| GET    | \`/api/matches/:id/leaderboard\`       | Read the prediction leaderboard                           |
| POST   | \`/api/matches/:id/predictions\`       | Submit a fan prediction                                   |
| POST   | \`/api/matches/:id/chat\`              | Submit a fan chat message for Gemini moderation           |
| POST   | \`/api/matches/:id/ask\`               | Ask a grounded match question                             |
| POST   | \`/api/matches/:id/simulate\`          | Admin-only manual demo delivery                           |

The WebSocket endpoint is \`/ws?matchId=<id>&since=<seq>\`. It replays committed ball events from MongoDB before switching to live events. Redis pub/sub forwards new ball, chat, commentary and leaderboard messages between API processes. See the API reference for event shapes and recovery behavior.

## Demo match

The API creates or ensures the \`demo\` match after connecting to MongoDB. The automatic simulator targets one delivery every two seconds, transitions between two innings and repeats the demo cycle indefinitely. The match-wide delivery sequence continues to increase across innings and cycles.

The simulator is a demonstration data generator, not a live external cricket data feed.

## Authentication and fan participation

Public signup always creates a fan account. Caller-supplied role fields are rejected. Admin access is provisioned from the server environment only when both \`ADMIN_EMAIL\` and \`ADMIN_PASSWORD\` are configured.

Prediction, chat and Ask the Match writes require an authenticated fan. The manual simulation endpoint requires an authenticated admin. The browser keeps its access token in React memory; a page refresh requires signing in again.

## Realtime, Redis and delivery guarantees

MongoDB is the durable source of truth for scores and ball events. Each match uses a monotonically increasing delivery sequence. Ball state and its immutable delivery record are written in one MongoDB transaction.

Redis pub/sub distributes newly published events to other API processes. Pub/sub is transient and is not a durable queue. Ball replay is recovered from MongoDB by sequence cursor. Chat, commentary and leaderboard notifications can be missed during a Redis interruption; persisted chat and commentary can be reloaded through their read endpoints, and leaderboard state can be re-fetched.

The client receives a synchronization signal after Redis reconnection and reconnects so it can replay missed balls. Per-process WebSocket connection limits and peer sets remain local to each API process.

## Rate limits

When Redis is configured, the API uses shared atomic counters for:

- General API requests: 240 requests per minute per client identity.
- Signup and login: 20 attempts per 15 minutes per client identity.
- Ask the Match: 8 questions per minute per authenticated fan.
- Chat: 5 messages per 10 seconds per fan and match, using a sliding window.

Development without Redis uses in-memory fallbacks. Production fails closed for protected rate-limited requests when the shared Redis store is unavailable.

## Gemini behavior

Gemini moderation is fail-closed: missing credentials, provider errors, timeouts or invalid responses prevent chat messages from being published. Live commentary is requested only for wickets, batter boundaries and completed overs. Commentary is persisted and generated asynchronously after the score transaction so model latency does not block ball recording.

Ask the Match receives a server-retrieved match snapshot and recent stored deliveries. The response is generated text, not an official scorecard. The model can still make mistakes, so do not rely on it as the authoritative source of match facts.

## System architecture

The browser is a presentation layer. The API is authoritative for identity, authorization, scoring, predictions, moderation and AI orchestration. MongoDB is the durable source of truth. Redis carries transient cross-process notifications and shared rate-limit state.

```mermaid
flowchart LR
  B[React and Vite browser] -->|HTTP JSON| A[Express 5 API]
  B <-->|Read-only WebSocket| A
  A <--> M[(MongoDB replica set)]
  A <--> R[(Redis pub/sub and rate limits)]
  A -->|Server-side HTTPS| C[CricketData currentMatches]
  A -->|Server-side HTTPS| G[Google Gemini]
  S[Demo simulator] --> A
```

Committed balls and scoreboard changes are written transactionally to MongoDB before realtime delivery. Redis pub/sub forwards validated event envelopes between API processes, while MongoDB provides durable ball replay by sequence. The built-in simulator creates the demo match; CricketData contributes score snapshots only.

## Validation and production readiness

The operator reported a merged-main regression run on 2026-12-23: immutable dependency installation, workspace type-check, 43 API tests (0 failures), production build, formatting check and Git whitespace check passed. Docker/API startup, health/readiness, match/provider routes and the demo browser flow also succeeded. No active real CricketData fixture was available during that browser session. The latest final-audit branch adds stale-feed and provider-display hardening; it is not yet locally verified. See [Local Validation](docs/LOCAL_VALIDATION.md) and [Submission Readiness](docs/SUBMISSION_READINESS.md).

No production cloud environment, managed database, backup plan, monitoring dashboard or disaster-recovery exercise is included. The recorded five-client WebSocket run is not a 50-client capacity benchmark and does not establish multi-instance Redis behavior.

## Submission packaging

The repository's implementation guide includes a project-authored acceptance checklist. It is not an organizer-issued rubric. No separate official organizer guidelines or submission portal requirements were supplied in the repository. The current packaging gaps are a fresh post-final-UI screenshot/demo recording, a public demo URL (if required), a 50-client load report (if required), multi-process Redis evidence, and final checks on the final merged commit.

## Documentation

- [API Reference](docs/API_REFERENCE.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Data Model and Scoring](docs/DATA_MODEL_AND_SCORING.md)
- [Operations and Deployment](docs/OPERATIONS.md)
- [Security Baseline](docs/SECURITY_BASELINE.md)
- [Local Validation Report](docs/LOCAL_VALIDATION.md)
- [Test Plan](docs/TEST_PLAN.md)
- [Final Submission Handoff](docs/FINAL_SUBMISSION.md)
- [Local Setup Guide (PDF)](KrikBuzz_Live_Local_Setup_Guide.pdf)
- [Implementation Guide (PDF)](Krikbuzz_Live_Implementation_Guide.pdf)
- [Local Setup Guide (LaTeX source)](KrikBuzz_Live_Local_Setup_Guide.tex)
- [Implementation Guide (LaTeX source)](Krikbuzz_Live_Implementation_Guide.tex)
- [Submission Readiness Matrix](docs/SUBMISSION_READINESS.md)
- [Submission Readiness Matrix](docs/SUBMISSION_READINESS.md)
- [Contributing](CONTRIBUTING.md)
- [Segment Review Records](docs/)
