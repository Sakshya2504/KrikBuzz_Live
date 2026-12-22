# Security baseline

## Controls currently implemented

- CORS uses an explicit origin allowlist.
- Helmet supplies secure HTTP response headers.
- JSON request bodies have a 32 KB limit.
- A global API rate limit and an authentication-specific rate limit protect the API.
- Environment variables are parsed and validated at startup.
- Express framework fingerprinting is disabled.
- Errors use centralized responses and do not expose stack traces to clients.
- Passwords are hashed with bcrypt and excluded from normal user query projections.
- JWTs pin the signing algorithm, issuer and audience, expire after one hour, and contain no caller-controlled role.
- Authenticated requests reload the user and role from MongoDB, so role changes take effect immediately.
- Public signup strictly validates fields and always assigns the fan role.
- Admin provisioning is controlled by server-side environment credentials.
- Match sequence allocation, score mutation and ball insertion use one MongoDB transaction.
- Unique database indexes protect email uniqueness and per-match ball sequence uniqueness.
- WebSocket upgrades enforce the configured browser-origin allowlist, validate match identifiers and sequence cursors, and apply connection and handshake limits.
- WebSocket frames are bounded, client writes are rejected, heartbeats remove stale connections, and slow clients are disconnected.
- Chat writes require authentication, have strict text validation and a five-message sliding window per user and match.
- Gemini moderation validates a structured result and fails closed on missing credentials, provider errors, timeouts or malformed output.
- The Gemini API key is used only on the server.
- The demo simulator uses a database lease so only one API instance generates the demo stream.
- The local MongoDB development port is bound to loopback only.
- Local environment files and secrets are excluded from Git.

## Controls planned for later segments

- Redis pub/sub for cross-instance WebSocket fan-out and shared distributed rate limiting.
- Prediction and chat abuse monitoring, account recovery and optional token revocation.
- Gemini commentary, grounded Ask the Match and innings summaries with strict output validation.
- Production HTTPS, managed secrets, backups, dependency scanning, audit trails and monitoring.
- Capacity tests, slow-consumer tests, replay race tests and incident response runbooks.

## Important operational notes

The development MongoDB service is intentionally unauthenticated and must remain bound to loopback. Do not expose it to a network. Use authenticated TLS-enabled MongoDB in production.

The example JWT secret is for local development only. Production startup rejects that exact value and requires a unique secret. Use a secret manager in shared environments.

Security controls reduce risk but cannot guarantee that software is completely free of vulnerabilities.
