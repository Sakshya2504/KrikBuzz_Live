# KrikBuzz Live

A mobile-first cricket match centre built with the MERN stack, real-time delivery streaming and Gemini-powered match intelligence.

## Project status

Development is organized into five reviewed segments.

| Segment | Scope | Status |
| --- | --- | --- |
| 1 | Monorepo, client shell, API foundation and security defaults | Implemented, runtime verification pending |
| 2 | MongoDB persistence, authentication, roles, match reads and scoring engine | Implemented, runtime verification pending |
| 3 | Live simulator, WebSocket replay, predictions, leaderboard and moderated chat | Implemented, runtime verification pending |
| 4 | Premium live match UI, fan interactions, Gemini commentary and grounded Ask the Match | Implemented, runtime verification pending |
| 5 | Redis fan-out, shared rate limits, load validation and operational hardening | Implemented, runtime verification pending |

## Technology

- Web: React, TypeScript and Vite
- API: Node.js, Express 5 and TypeScript
- Data: MongoDB with Mongoose
- Realtime: WebSockets with Redis pub/sub for cross-instance fan-out
- AI: Google Gemini through server-side moderation, commentary and match Q&A
- Contracts: shared Zod schemas for runtime validation

## Requirements

- Node.js 22 or newer
- Yarn 4 through Corepack
- Docker with the Compose plugin
- A Gemini API key and model enabled for your account

## First-time setup

1. Copy .env.example to .env.
2. Replace the development JWT secret before using any shared environment.
3. Add GEMINI_API_KEY and GEMINI_MODEL to the API environment. These enable chat moderation, live commentary and Ask the Match.
4. Install dependencies with yarn install.
5. Start the local MongoDB replica set and Redis service with docker compose up -d --wait.
6. Start the API and web app with yarn dev.

The web app runs at http://localhost:5173. The API runs at http://localhost:4000. The WebSocket endpoint is ws://localhost:4000/ws?matchId=demo&since=0.

The local database is unauthenticated but bound to loopback only. Do not expose it to a network. Use authenticated, TLS-enabled MongoDB in production.

## Useful commands

| Command | Purpose |
| --- | --- |
| yarn dev | Start the API and web app |
| yarn build | Build contracts, API and web app |
| yarn typecheck | Type-check all workspaces |
| yarn test | Run API, scoring, simulator, prediction, chat, Redis event validation and rate-limit tests |
| yarn workspace @krikbuzz/api load:ws | Connect 50 WebSocket clients and measure live feed latency and sequence gaps |
| yarn format | Format the repository |
| yarn format:check | Check formatting without changing files |

## API contracts

- GET /api/health returns exactly { "status": "ok" }.
- GET /api/ready reports whether MongoDB is connected.
- POST /api/auth/signup accepts { "email", "password", "name" }.
- POST /api/auth/login accepts { "email", "password" }.
- Both auth routes return { "token", "user" }. Public signup always creates a fan.
- GET /api/auth/me requires a Bearer token and returns the current server-side user and role.
- GET /api/matches returns persisted match summaries, current score and the next prediction window.
- GET /api/matches/:id/balls?since=<seq> returns stored balls with seq > since, ordered ascending.
- GET /api/matches/:id/commentary returns the latest persisted Gemini commentary entries.
- POST /api/matches/:id/predictions requires a fan Bearer token and accepts { "innings", "over", "bucket" }. over is one-based, so 1 means the first over.
- GET /api/matches/:id/leaderboard returns the match leaderboard.
- GET /api/matches/:id/chat returns the latest fifty approved messages.
- POST /api/matches/:id/chat requires a fan Bearer token and accepts { "text" }. Gemini moderation must approve the message or the API fails closed.
- POST /api/matches/:id/ask requires a fan Bearer token and accepts { "question" }. Gemini receives the current persisted score and the latest ten stored deliveries as grounding context. The endpoint is rate-limited.
- POST /api/matches/:id/simulate requires an admin Bearer token and advances the demo by one delivery.
- /ws?matchId=<id>&since=<seq> replays all committed missed balls before sending live ball messages. Chat, leaderboard and commentary updates are also delivered on this socket.

The API uses Redis pub/sub to fan out committed ball, chat, commentary and leaderboard events across API instances. Shared Redis counters enforce the API, authentication and Ask the Match limits. Chat uses an atomic Redis sorted-set sliding window. If Redis is not configured, a single-process in-memory fallback is used for local development only. Production startup requires a TLS-enabled Redis URL.

The demo simulator begins after the API connects to MongoDB and ensures the demo match exists. It targets one delivery every two seconds and cycles through two innings indefinitely while keeping the match-wide sequence number increasing.

## Segment 4 experience

The web client now includes a live scoreboard, current-over tracker, recent ball feed, responsive fan zone, prediction form, moderated chat, leaderboard, Gemini commentary feed and Ask the Match panel. It reconnects to the WebSocket stream from the last applied sequence so the server can replay any missed deliveries.

The client keeps its Bearer token in React memory only. Refreshing the page ends the browser session and requires signing in again; the token is not stored in local or session storage.

Gemini commentary is generated for wickets, boundaries and completed overs. It is deliberately non-blocking: a provider timeout or failure never delays the committed ball or live scoreboard. Ask the Match is an authenticated, bounded question endpoint. Its answer is generated from a match snapshot and recent persisted deliveries; facts outside that context should be reported as unavailable.

## Admin account

An administrator is provisioned only when both ADMIN_EMAIL and ADMIN_PASSWORD are set in the API environment. Public signup always creates a fan account and rejects extra role fields. Keep admin credentials only in your local .env file or a production secret manager.

## Security and operational limits

The API uses explicit CORS allowlisting, Helmet, bounded JSON bodies, rate limits, bcrypt password hashing, signed short-lived JWTs, database-backed roles, strict schema validation, transactional score writes and centralized error responses. Gemini moderation fails closed. Gemini keys stay on the server. This is a defence-in-depth baseline, not a guarantee that software can never be attacked.

WebSocket peer sets remain local to each API process, while Redis pub/sub forwards new events between processes. Ball delivery replay remains backed by MongoDB. Redis pub/sub is transient, so chat and commentary history must be reloaded from their read APIs after reconnect. Shared rate limits use Redis atomic operations; production fails closed when Redis is unavailable. A successful load test is required before making latency or capacity claims.

No CI or CD workflow is configured as part of this project. The WebSocket load check is an explicit operator-run command and is not a deployment gate.
