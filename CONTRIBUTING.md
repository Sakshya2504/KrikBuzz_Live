# Contributing to KrikBuzz Live

This guide describes the conventions for changing the current five-segment implementation.

## Working principles

- Keep business logic on the server. The browser is never authoritative for roles, scores, prediction outcomes or moderation decisions.
- Validate untrusted input at HTTP, Redis and WebSocket boundaries.
- Keep MongoDB as the durable source of truth. Redis pub/sub is a transient notification path, not a replacement for persisted state.
- Prefer small modules with clear responsibilities over large route files.
- Add comments when they explain why a non-obvious decision exists. Avoid comments that merely restate the code.
- Never commit credentials, tokens, private user data, production exports or local environment files.
- Keep keyboard access, semantic markup, mobile layouts and reduced-motion preferences in scope while building the UI.
- Do not introduce CI or CD workflows unless the repository owner explicitly decides to do so.

## Repository layout

- \`apps/web\`: React and Vite client.
- \`apps/api\`: Express API, MongoDB models, services, WebSocket hub, Redis integration and load-check script.
- \`packages/contracts\`: shared Zod schemas and TypeScript types.
- \`docs\`: API, architecture, data/scoring, operations, security and segment review records.

## Change workflow

1. Read the relevant API contract and architecture documentation before changing data or event shapes.
2. Make the smallest coherent change that preserves server-side authorization and persistence invariants.
3. Update the API reference, architecture or operational notes whenever behavior, environment variables, endpoints, event payloads or deployment assumptions change.
4. Add or update tests for input validation, scoring, authorization, concurrency, Redis event validation and failure handling as appropriate.
5. Review error paths, timeouts, reconnect behavior, rate-limit identities, database transaction boundaries and logging for accidental secret exposure.
6. Update the corresponding segment review record when a planned segment scope or verification result changes.

## Local validation

Use Node.js 22 or newer and the Yarn version declared in the root package manifest.

\`\`\`sh
yarn install
docker compose up -d --wait
yarn build
yarn typecheck
yarn test
yarn format:check
\`\`\`

Start the API and web app with \`yarn dev\`. Verify \`/api/health\` and \`/api/ready\` before testing fan functionality.

For the WebSocket load diagnostic:

\`\`\`sh
yarn workspace @krikbuzz/api load:ws
\`\`\`

The default check uses 50 clients for 30 seconds. It is an operator-run test, not an automated deployment gate. See [Operations](docs/OPERATIONS.md) for limits and interpretation.

## Realtime and persistence invariants

- Ball sequence numbers are monotonically increasing per match.
- Ball state and the matching ball record are committed in one MongoDB transaction.
- WebSocket replay uses an exclusive \`since\` cursor and reads committed balls from MongoDB.
- Redis realtime envelopes must pass the shared runtime schema before dispatch.
- The Redis publisher must not rebroadcast its own event to local peers.
- Chat and commentary are persisted before publication.
- Redis pub/sub events are transient. Reconnect handling must refresh persisted non-ball panels where needed.
- Prediction uniqueness and lock decisions must be enforced by server-side state and database constraints.

## Security invariants

- Signup always assigns the fan role; never trust a role from the request body.
- Fan actions require a database-backed fan role.
- Admin-only operations require a database-backed admin role.
- Gemini credentials stay on the server.
- Gemini moderation must fail closed.
- Production must use TLS-enabled MongoDB and Redis and a non-development JWT secret.
- Production rate-limited writes must fail closed when Redis is unavailable.

## Commits and review

Group related work into meaningful commits rather than committing every small edit. Before marking work complete, review correctness, security, maintainability, API compatibility, mobile usability and operational documentation. Run local checks whenever a runtime is available, and record exactly which checks were not run.

There is currently no CI/CD workflow in the repository. Do not describe an operator-run test as an automated CI gate.
