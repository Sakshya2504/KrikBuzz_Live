# KrikBuzz Live

A mobile-first cricket match centre built with the MERN stack, real-time delivery streaming and Gemini-powered match intelligence.

## Project status

Development is organized into five reviewed segments. Segment 1 establishes the monorepo, local development environment, API foundation, shared event contracts and security defaults. Match workflows are added in later segments.

## Technology

- Web: React, TypeScript and Vite
- API: Node.js, Express 5 and TypeScript
- Data: MongoDB with Mongoose, introduced with the data layer
- Realtime: WebSockets, with Redis pub/sub for horizontal fan-out
- AI: Google Gemini through the official Google Gen AI SDK
- Contracts: shared Zod schemas for runtime validation

## Requirements

- Node.js 22 or newer
- Yarn 4 through Corepack
- Docker with the Compose plugin, for local MongoDB

## First-time setup

1. Copy `.env.example` to `.env`. Keep the example credentials local only.
2. Install dependencies with `yarn install`.
3. Start MongoDB with `docker compose up -d`.
4. Start the API and web app with `yarn dev`.

The web app runs at `http://localhost:5173`. The API runs at `http://localhost:4000`.

## Commands

| Command | Purpose |
| --- | --- |
| `yarn dev` | Start the API and web app |
| `yarn build` | Build contracts, API and web app |
| `yarn typecheck` | Type-check all workspaces |
| `yarn test` | Run API tests |
| `yarn format` | Format the repository |
| `yarn format:check` | Check formatting without changing files |

## Layout

```text
apps/api/              Express API and server-side logic
apps/web/              React client
packages/contracts/    Shared runtime schemas and TypeScript types
docs/                  Architecture and security notes
```

## Configuration

The root `.env.example` documents local development settings. Never commit a real `.env`, Gemini key, JWT secret or database credential. Production secrets belong in a deployment platform secret manager.

The Gemini model name is left configurable. Select a model currently enabled for the target Google AI account when AI integration is implemented.

## Security posture

Security is a layered engineering requirement, not a promise that software can never be attacked. The API starts with explicit CORS allowlisting, Helmet headers, bounded JSON payloads, request rate limiting, environment validation, hidden framework fingerprints and centralized error handling. Authentication, authorization, persistence safeguards, moderation and production deployment controls are implemented in their respective segments.

## Development workflow

A segment is complete only after implementation, review and available verification are documented. Changes are committed in meaningful batches. No CI or CD workflow is configured or intentionally run as part of this project.

## License

All rights reserved unless a license is added by the repository owner.
