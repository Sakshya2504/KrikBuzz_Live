# Security baseline

## Controls established in the foundation

- CORS uses an explicit origin allowlist.
- Helmet supplies secure HTTP response headers.
- JSON request bodies have a small fixed size limit.
- A global API rate limit protects the initial API surface.
- Environment variables are parsed and validated at startup.
- Express framework fingerprinting is disabled.
- Errors use a centralized handler and do not expose stack traces to clients.
- MongoDB is published only on the local loopback interface in Docker Compose.
- Secrets and local environment files are excluded from Git.

## Controls required in later segments

- Password hashing with a modern adaptive password hash.
- Short-lived access tokens, refresh token rotation and secure token storage.
- Server-side role enforcement and ownership checks.
- Query validation, database indexes and bounded pagination.
- Atomic per-match sequence allocation and idempotent ball writes.
- WebSocket origin checks, authentication, message validation, connection quotas and heartbeat handling.
- Prediction locks enforced with server time and database constraints.
- Chat rate limits by authenticated user and match, plus moderation timeouts and safe fallback behavior.
- Gemini key confinement to the server, output validation, prompt-injection resistance and strict data grounding.
- Production HTTPS, managed secrets, backups, dependency scanning and monitoring.

## Operational note

The local MongoDB credentials in `.env.example` are predictable by design and are not production credentials. Replace them before creating any shared environment.
