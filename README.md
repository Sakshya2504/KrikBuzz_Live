# KrikBuzz Live

A mobile-first cricket match centre built with the MERN stack, real-time delivery streaming and Gemini-powered match intelligence.

## Project status

Development is organized into five reviewed segments.

| Segment | Scope | Status |
| --- | --- | --- |
| 1 | Monorepo, client shell, API foundation and security defaults | Implemented, runtime verification pending |
| 2 | MongoDB persistence, authentication, roles, match reads and scoring engine | Implemented, runtime verification pending |
| 3 | Live simulator, WebSocket delivery and replay, predictions and chat | Planned |
| 4 | Premium match UI, 3D interactions and Gemini features | Planned |
| 5 | Hardening, tests, load validation and deployment | Planned |

## Technology

- Web: React, TypeScript and Vite
- API: Node.js, Express 5 and TypeScript
- Data: MongoDB with Mongoose
- Realtime: WebSockets, with Redis pub/sub for horizontal fan-out
- AI: Google Gemini through the official Google Gen AI SDK
- Contracts: shared Zod schemas for runtime validation

## Requirements

- Node.js 22 or newer
- Yarn 4 through Corepack
- Docker with the Compose plugin

## First-time setup

1. Copy `.env.example` to `.env`.
2. Replace the development JWT secret before using any shared environment.
3. Install dependencies with `yarn install`.
4. Start the local MongoDB replica set and wait for it to become healthy with `docker compose up -d --wait`.
5. Start the API and web app with `yarn dev`.

The web app runs at `http://localhost:5173`. The API runs at `http://localhost:4000`.

The local database is intentionally unauthenticated but bound to loopback only. Do not expose this development database to a network. Use an authenticated, TLS-enabled MongoDB deployment in production.

## Useful commands

| Command | Purpose |
| --- | --- |
| `yarn dev` | Start the API and web app |
| `yarn build` | Build contracts, API and web app |
| `yarn typecheck` | Type-check all workspaces |
| `yarn test` | Run API and cricket scoring tests |
| `yarn format` | Format the repository |
| `yarn format:check` | Check formatting without changing files |

## Segment 2 API contracts

- `GET /api/health` returns exactly `{ "status": "ok" }`.
- `GET /api/ready` reports whether MongoDB is connected.
- `POST /api/auth/signup` accepts `{ "email", "password", "name" }`.
- `POST /api/auth/login` accepts `{ "email", "password" }`.
- Both auth routes return `{ "token", "user" }`. The user role is assigned by the server.
- `GET /api/auth/me` requires a Bearer token and returns the current server-side user and role.
- `GET /api/matches` returns stored matches, including score, overs and run rate.
- `GET /api/matches/:id/balls?since=<seq>` returns every stored delivery after the requested sequence in ascending order.

The `demo` match is seeded on API startup. Segment 3 adds the automatic delivery simulator and WebSocket stream.

## Admin account

An administrator is provisioned only when both `ADMIN_EMAIL` and `ADMIN_PASSWORD` are set in the API environment. Public signup always creates a fan account and rejects any extra role field. Keep admin credentials only in your local `.env` file or a production secret manager.

## Security

The API uses explicit CORS allowlisting, Helmet, bounded JSON bodies, request rate limiting, bcrypt password hashing, signed short-lived JWTs, database-backed role checks, strict schema validation and centralized error responses. This is a defence-in-depth baseline, not a guarantee that software can never be attacked.

No CI or CD workflow is configured as part of this project.
