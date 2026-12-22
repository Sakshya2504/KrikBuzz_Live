# Segment 2 review record

> Historical checkpoint: this file records the scope and review performed for Segment 2. Later segments extended the implementation.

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

Verified that HTTP routes call services, services own state transitions, Mongoose models own persistence shape, and the shared contracts package owns boundary validation. The web client does not calculate or submit authoritative score totals. The simulator and WebSocket publication were intentionally deferred to Segment 3.

## Review pass 2: Authentication and authorization

Verified that passwords are hashed with bcrypt, hashes are excluded from default user query projections, JWT verification pins the signing algorithm, issuer and audience, and tokens expire after one hour. The current role is reloaded from MongoDB for each authenticated request. Public signup assigns the fan role and strict validation rejects caller-supplied role fields. Admin bootstrap requires both server-side environment credentials.

## Review pass 3: Persistence and concurrency

Verified that match-scoped sequence values are allocated from the match document, the match update and ball insert share one MongoDB transaction, and a unique compound index prevents duplicate sequence records. Required indexes are explicitly created during startup. Local MongoDB runs as a single-node replica set because standalone MongoDB does not support multi-document transactions.

## Review pass 4: Cricket scoring and contracts

Verified that wides and no-balls are not legal balls, byes and leg-byes are legal balls, total runs include batter runs and extras, wickets and run rate update from server calculations, and overs derive only from legal deliveries. The shared delivery schema rejects impossible combinations such as batter runs from a wide or simultaneous wide and no-ball extras. The ball event is validated before the transaction commits.

## Review pass 5: API safety and operations

At this checkpoint the API used explicit CORS allowlisting, Helmet headers, request-size limits, global and authentication-specific rate limits, generic login errors, stable public error responses, environment validation, local database loopback binding and no CI/CD workflow. Liveness retained the exact required health response while readiness was reported separately at \`/api/ready\`.

## Deferred at the Segment 2 checkpoint

The automatic demo simulator, WebSocket delivery/replay, prediction lock and scoring, leaderboard, chat moderation, Gemini commentary and Q&A, Redis scale-out and load testing were not part of this checkpoint. These were addressed in later segments.

## Verification status

This was a source-level review. The repository editing connection could not run Node.js, install packages or start MongoDB, so TypeScript compilation, API tests and transaction integration tests remained unverified at that checkpoint.

## Current repository status

The current implementation includes the later simulator, realtime hub, fan features, Gemini integrations and Redis-based shared rate limits. Runtime validation remains pending; see [Operations](OPERATIONS.md) and [Segment 5 review](SEGMENT_5_REVIEW.md).


## Local verification addendum - 2026-12-22

The API test suite completed successfully in the local environment (test count not captured). The operator verified signup, login, authenticated current-user retrieval, rejection of missing Bearer authentication (401) and rejection of caller-supplied admin role during public signup (400). Scoring tests and the integrated demo match reads were reported as passing. Persistence after an API restart is recorded in [Local Validation](LOCAL_VALIDATION.md). These results validate the current integrated application, not only the historical Segment 2 checkpoint.
