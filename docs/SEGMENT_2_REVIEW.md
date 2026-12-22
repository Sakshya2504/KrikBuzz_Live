# Segment 2 review record

## Scope delivered

- MongoDB connection lifecycle and explicit schema index creation.
- User, match and immutable ball data models.
- Signup, login, current-user endpoint, bcrypt password hashing and signed short-lived JWTs.
- Database-backed role lookup and an optional environment-provisioned admin account.
- Match listing and exclusive sequence-cursor ball history endpoint.
- Transactional delivery recording with sequence allocation and scoreboard updates.
- Shared request and event validation contracts.
- Legal-ball overs, extras, wickets and run-rate calculations.
- A local single-node MongoDB replica set for transaction support.
- API guard tests and pure cricket-scoring tests.

## Review pass 1: Architecture and module boundaries

Verified that HTTP routes call services, services own state transitions, Mongoose models own persistence shape, and the shared contracts package owns boundary validation. The web client does not calculate or submit authoritative score totals. The simulator and WebSocket publication are intentionally deferred to Segment 3.

## Review pass 2: Authentication and authorization

Verified that passwords are hashed with bcrypt, hashes are excluded from default query projections, JWT verification pins the signing algorithm, issuer and audience, and tokens expire after one hour. The current role is reloaded from MongoDB for each authenticated request. Public signup assigns the fan role and strict validation rejects caller-supplied role fields. Admin bootstrap requires both server-side environment credentials.

## Review pass 3: Persistence and concurrency

Verified that match-scoped sequence values are allocated from the match document, the match update and ball insert share one MongoDB transaction, and a unique compound index prevents duplicate sequence records. Required indexes are explicitly created during startup. Local MongoDB runs as a single-node replica set because standalone MongoDB does not support multi-document transactions.

## Review pass 4: Cricket scoring and contracts

Verified that wides and no-balls are not legal balls, byes and leg-byes are legal balls, total runs include batter runs and extras, wickets and run rate update from server calculations, and overs derive only from legal deliveries. The shared delivery schema rejects impossible combinations such as batter runs from a wide or simultaneous wide and no-ball extras. The ball event is validated before the transaction commits.

## Review pass 5: API safety and operations

Verified explicit CORS allowlisting, Helmet headers, request-size limits, global and authentication-specific rate limits, generic login errors, stable public error responses, environment validation, local database loopback binding and absence of CI/CD workflow files. Liveness retains the exact required health response while readiness is reported separately at `/api/ready`.

## Verification status

These five passes are source-level reviews. The repository editing connection cannot execute a local Node.js runtime, install packages or run MongoDB, so TypeScript compilation, dependency installation, API tests and transaction integration tests remain unverified here. They must be run locally before this segment is described as runtime-verified.

## Deferred to later segments

- Automatic `demo` ball simulator.
- WebSocket delivery, replay/live handoff and Redis pub/sub.
- Prediction locks, scoring, leaderboard and chat moderation.
- Gemini commentary, grounded Ask the Match and AI summaries.
- Load testing, production hosting and operational monitoring.
