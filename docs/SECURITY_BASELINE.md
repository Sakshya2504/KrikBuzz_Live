# Security baseline

## Controls currently implemented

- CORS uses an explicit origin allowlist.
- Helmet supplies secure HTTP response headers.
- JSON request bodies have a 32 KB limit.
- A global API rate limit and an authentication-specific rate limit protect the API.
- Environment variables are parsed and validated at startup.
- Express framework fingerprinting is disabled.
- Errors use centralized responses and do not expose stack traces to clients.
- Passwords are hashed with bcrypt and are not selected in normal user queries.
- JWTs pin the HS256 algorithm, issuer and audience, expire after one hour, and contain no caller-controlled role.
- Authenticated requests reload the user and role from MongoDB, so role changes take effect immediately.
- Public signup strictly validates fields and always assigns the fan role.
- Admin provisioning is controlled by server-side environment credentials.
- Match sequence allocation, score mutation and ball insertion use one MongoDB transaction.
- Unique database indexes protect email uniqueness and per-match ball sequence uniqueness.
- The local MongoDB development port is bound to loopback only.
- Local environment files and secrets are excluded from Git.

## Controls planned for later segments

- Authenticated WebSocket handshakes, strict origin checks, message validation, per-user connection limits and heartbeat handling.
- Prediction locks enforced with server time and database constraints.
- Chat rate limits by authenticated user and match, plus moderation timeouts and safe fallback behavior.
- Gemini key confinement to the server, output validation, prompt-injection resistance and strict data grounding.
- Redis-backed distributed rate limits and WebSocket fan-out for multiple API instances.
- Production HTTPS, managed secrets, backups, dependency scanning, audit trails and monitoring.
- A production session strategy with token revocation or refresh-token rotation if long-lived sessions are required.

## Important operational notes

The development MongoDB service is intentionally unauthenticated and must remain bound to loopback. Do not expose it to a network. Use authenticated TLS-enabled MongoDB in production.

The example JWT secret is for local development only. Production startup rejects that exact value and requires a unique secret. Use a secret manager in shared environments.

Security controls reduce risk but cannot guarantee that software is completely free of vulnerabilities.
