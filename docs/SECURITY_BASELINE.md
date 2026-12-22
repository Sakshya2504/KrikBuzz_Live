# Security baseline

## Controls currently implemented

- CORS uses an explicit origin allowlist.
- Helmet supplies secure HTTP response headers.
- JSON request bodies have a 32 KB limit.
- Global API, authentication and Ask the Match limits use atomic Redis counters shared across API instances.
- Chat uses a Redis sorted-set sliding window, enforcing five messages per user and match every ten seconds across API instances.
- Development may use bounded process-local rate-limit state when Redis is not configured; production requires TLS-enabled Redis and fails closed on store outages.
- Environment variables are parsed and validated at startup.
- Express framework fingerprinting is disabled.
- Errors use centralized responses and do not expose stack traces to clients.
- Passwords are hashed with bcrypt and excluded from normal user query projections.
- JWTs pin the signing algorithm, issuer and audience, expire after one hour, and contain no caller-controlled role.
- Authenticated requests reload the user and role from MongoDB, so role changes take effect immediately.
- Public signup strictly validates fields and always assigns the fan role.
- Admin provisioning is controlled by server-side environment credentials.
- Match sequence allocation, score mutation and ball insertion use one MongoDB transaction.
- Unique database indexes protect email uniqueness, per-match ball sequence uniqueness and one generated commentary item per source delivery.
- WebSocket upgrades enforce the configured browser-origin allowlist, validate match identifiers and sequence cursors, and apply per-process connection and handshake limits.
- Realtime events forwarded by Redis are parsed against strict schemas before they are sent to local WebSocket peers.
- WebSocket frames are bounded, client writes are rejected, heartbeats remove stale connections, and slow clients are disconnected.
- Prediction, chat and Ask the Match writes require a fan role. Chat writes also have strict text validation and a five-message sliding window per user and match.
- Gemini moderation validates a structured result and fails closed on missing credentials, provider errors, timeouts or malformed output.
- Ask the Match validates a bounded question, applies a dedicated request limit and supplies only a server-retrieved match snapshot to Gemini.
- Commentary runs after a committed delivery, is schema-validated and cannot block score persistence or WebSocket ball delivery.
- The Gemini API key is used only on the server.
- The browser keeps its short-lived Bearer token in memory instead of persistent browser storage.
- The demo simulator uses a database lease so only one API instance generates the demo stream.
- The local MongoDB development port is bound to loopback only.
- Local environment files and secrets are excluded from Git.

## Controls planned for later segments

- Prediction and chat abuse monitoring, account recovery and optional token revocation.
- Production HTTPS, managed secrets, backups, dependency scanning, audit trails and monitoring.
- Measured multi-process Redis fan-out tests, slow-consumer tests, replay race tests and incident response runbooks.
- Review and verification of AI prompt handling, output quality and provider usage budgets under production load.

## Important operational notes

The development MongoDB service is intentionally unauthenticated and must remain bound to loopback. Do not expose it to a network. Use authenticated TLS-enabled MongoDB in production.

The example JWT secret is for local development only. Production startup rejects that exact value and requires a unique secret. Use a secret manager in shared environments.

Production Redis must use a rediss:// endpoint, private networking, authentication and provider-side access controls. Never expose Redis directly to the public internet. The local Compose Redis port is bound to loopback and does not enable authentication; it is for local development only.

Gemini output is model-generated text, not an official score feed. Commentary and Q&A use server-supplied match data, but factual accuracy must still be monitored. Never expose the Gemini API key or return it to the browser.

Security controls reduce risk but cannot guarantee that software is completely free of vulnerabilities.
