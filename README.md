# KrikBuzz Live

A mobile-first cricket match centre built with the MERN stack, real-time delivery streaming and Gemini-powered match intelligence.

## Project status

Development is organized into five reviewed segments.

| Segment | Scope | Status |
| --- | --- | --- |
| 1 | Monorepo, client shell, API foundation and security defaults | Implemented, runtime verification pending |
| 2 | MongoDB persistence, authentication, roles, match reads and scoring engine | Implemented, runtime verification pending |
| 3 | Live simulator, WebSocket replay, predictions, leaderboard and moderated chat | Implemented, runtime verification pending |
| 4 | Premium match UI, 3D interactions, Gemini commentary and grounded Ask the Match | Planned |
| 5 | Hardening, load validation, Redis scale-out and deployment | Planned |

## Technology

- Web: React, TypeScript and Vite
- API: Node.js, Express 5 and TypeScript
- Data: MongoDB with Mongoose
- Realtime: WebSockets, with Redis pub/sub planned for horizontal fan-out
- AI: Google Gemini through server-side moderation and later match intelligence features
- Contracts: shared Zod schemas for runtime validation

## Requirements

- Node.js 22 or newer
- Yarn 4 through Corepack
- Docker with the Compose plugin
- A Gemini API key and model enabled for your account to post moderated chat

## First-time setup

1. Copy `.env.example` to `.env`.
2. Replace the development JWT secret before using any shared environment.
3. Add `GEMINI_API_KEY` and `GEMINI_MODEL` to your local API environment to enable chat posting.
4. Install dependencies with `yarn install`.
5. Start the local MongoDB replica set and wait for it to become healthy with `docker compose up -d --wait`.
6. Start the API and web app with `yarn dev`.

The web app runs at `http://localhost:5173`. The API runs at `http://localhost:4000`. The WebSocket endpoint is `ws://localhost:4000/ws?matchId=demo&since=0`.

The local database is unauthenticated but bound to loopback only. Do not expose it to a network. Use authenticated, TLS-enabled MongoDB in production.

## Useful commands

| Command | Purpose |
| --- | --- |
| `yarn dev` | Start the API and web app |
| `yarn build` | Build contracts, API and web app |
| `yarn typecheck` | Type-check all workspaces |
| `yarn test` | Run API, scoring, simulator, prediction and chat limiter tests |
| `yarn format` | Format the repository |
| `yarn format:check` | Check formatting without changing files |

## Segment 2 API contracts

- `GET /api/health` returns exactly `{ "status": "ok" }`.
- `GET /api/ready` reports whether MongoDB is connected.
- `POST /api/auth/signup` accepts `{ "email", "password", "name" }`.
- `POST /api/auth/login` accepts `{ "email", "password" }`.
- Both auth routes return `{ "token", "user" }`. Public signup always creates a fan.
- `GET /api/auth/me` requires a Bearer token and returns the current server-side user and role.

## Segment 3 API contracts

- `GET /api/matches` returns persisted matches and score summaries.
- `GET /api/matches/:id/balls?since=<seq>` returns stored balls with `seq > since`, ordered ascending.
- `POST /api/matches/:id/predictions` requires a Bearer token and accepts `{ "innings", "over", "bucket" }`. `over` is one-based, so `1` means the first over.
- `GET /api/matches/:id/leaderboard` returns the match leaderboard.
- `GET /api/matches/:id/chat` returns the latest fifty approved messages.
- `POST /api/matches/:id/chat` requires a Bearer token and accepts `{ "text" }`. Gemini moderation must approve the message or the API fails closed.
- `POST /api/matches/:id/simulate` requires an admin Bearer token and advances the demo by one delivery.
- `/ws?matchId=<id>&since=<seq>` replays all committed missed balls before sending live ball messages. Chat and leaderboard updates are also delivered on this socket.

The demo simulator begins after the API connects to MongoDB and ensures the `demo` match exists. It targets one delivery every two seconds and cycles through two innings indefinitely while keeping the match-wide sequence number increasing.

## Admin account

An administrator is provisioned only when both `ADMIN_EMAIL` and `ADMIN_PASSWORD` are set in the API environment. Public signup always creates a fan account and rejects extra role fields. Keep admin credentials only in your local `.env` file or a production secret manager.

## Security

The API uses explicit CORS allowlisting, Helmet, bounded JSON bodies, rate limits, bcrypt password hashing, signed short-lived JWTs, database-backed roles, strict schema validation, transactional score writes and centralized error responses. Gemini moderation fails closed. This is a defence-in-depth baseline, not a guarantee that software can never be attacked.

WebSocket fan-out and chat rate limits are currently process-local. Redis-based coordination and load testing remain follow-up work before multi-instance or large-scale capacity claims.

No CI or CD workflow is configured as part of this project.
