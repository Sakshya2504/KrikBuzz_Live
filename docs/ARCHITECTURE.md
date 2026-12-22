# Architecture

## System boundaries

KrikBuzz Live is a TypeScript monorepo. The React/Vite web client is a presentation layer. The Express API owns identity, authorization, match state, scoring, prediction decisions, chat moderation and AI orchestration. MongoDB is the durable source of truth. Redis coordinates transient realtime fan-out and shared rate limits.

## Runtime components

- **Web client:** fetches match and fan data, submits authenticated fan actions and consumes the WebSocket feed.
- **API process:** validates HTTP requests, authenticates callers, executes domain services and serves read-only WebSocket connections.
- **MongoDB:** stores users, matches, immutable balls, predictions, chat messages, match insights and simulator lease state.
- **Redis:** provides a command connection for counters and event publishing, plus a dedicated subscriber connection for cross-process event delivery.
- **Gemini:** moderates fan chat and generates selective commentary and match Q&A. API credentials remain server-side.

## External cricket provider boundary

The API reads CricketData's `currentMatches` endpoint server-side and caches the response for the configured TTL. Provider credentials never enter the browser bundle. A normalized provider fixture with exactly two teams is stored as a CricketData-sourced match record; the browser receives a provider snapshot timestamp, stale flag and quota metadata along with the match list.

A provider snapshot and a delivery event are different data types. Snapshot revisions have their own `providerSnapshotSeq`; they must never be assigned a ball sequence number or expanded into artificial delivery records. Snapshot-based AI notes are labelled separately from delivery commentary. Real-match ball tracking and over predictions remain unavailable until a verified provider ball-by-ball response has been mapped to the shared delivery contract and imported idempotently.

The dashboard prefers the real match centre when an active provider fixture is available and falls back to a clearly labelled simulator when it is not. A separate completed-real-results section is outside the Live/Demo mode switch, so completed fixtures returned by the provider remain visible in either mode. This feed is not a historical archive.

## Data model

- **User:** normalized unique email, display name, bcrypt password hash and server-controlled fan/admin role.
- **Match:** stable identifier, teams, active innings, batting team, demo cycle, score, next sequence, latest sequence, last started over and prediction lock version.
- **Ball:** immutable delivery record with match/cycle/sequence, innings, over/ball position, players, batter runs, extras, wicket and event timestamp.
- **Prediction:** one fan prediction per match cycle, innings and over, with selected bucket and awarded points.
- **Chat message:** authenticated author, bounded text and moderation metadata.
- **Match insight:** persisted Gemini commentary linked to the source delivery sequence.
- **Simulator lease:** identifies the API process allowed to advance the demo stream.

## Request and event path

1. A browser calls an API endpoint.
2. Authentication and route middleware enforce the required role; request bodies and identifiers are validated.
3. A service performs the state transition and writes it to MongoDB.
4. For ball events, the match scoreboard update and immutable ball insert occur in one MongoDB transaction.
5. After commit, the event is delivered to WebSocket peers connected to the publishing API process.
6. The publisher sends a schema-validated envelope to the Redis realtime channel.
7. Other API processes validate the envelope, ignore events they originated and dispatch valid events to their own connected peers.
8. A reconnecting browser supplies its last applied ball sequence. The WebSocket hub replays committed balls from MongoDB and then switches to live delivery.

AI commentary and prediction scoring are scheduled after the ball transaction and must not delay the immediate committed ball event.

## Event ordering and recovery

Each match has a monotonically increasing sequence number across innings and demo cycles. Ball sequence allocation and ball persistence happen in one MongoDB transaction. A WebSocket peer tracks the last sequence it sent and buffers newer events while replay is active. If a later event arrives before the expected sequence, the hub queries MongoDB for missing committed events before continuing.

Redis pub/sub is transient, not an event log. A process disconnected from Redis may miss chat, commentary or leaderboard notifications. Those records are persisted before publication, so clients should refresh the chat, commentary and leaderboard read endpoints after reconnect. Durable ball replay is backed by MongoDB; it is not backed by Redis.

The Redis bus uses a versioned channel and strict Zod validation for envelopes and individual event shapes. Each API process has an instance identifier so it can ignore its own publications. A Redis reconnect produces a synchronization signal to connected clients; clients reconnect to replay balls and reload persisted fan panels.

## Cricket scoring

Only a delivery without wides or no-balls advances the legal-ball count. Byes and leg-byes are legal deliveries. Team runs include batter runs plus recorded extras. Run rate uses legal balls, not the number of delivery records. Over index in stored events is zero-based; prediction API over numbering is one-based.

## Predictions and leaderboard

The server accepts fan accounts only and checks the current match innings and next unstarted over. A compound unique index prevents more than one prediction by a fan for a match cycle, innings and over. Prediction lock decisions are serialized against delivery writes using the match document transaction. At over completion, stored ball totals determine the actual bucket. Exact predictions award 10 points, adjacent buckets 3 and other buckets 0. The leaderboard aggregates persisted points and is broadcast to connected match fans.

## Chat moderation

Chat writes require an authenticated fan, strict bounded text and the shared sliding-window allowance of five messages per ten seconds per fan and match. Gemini classifies the text as untrusted content and returns a structured moderation result. Provider failure, timeout, missing credentials or malformed output blocks publication. The message is persisted before it is broadcast.

## Gemini match intelligence

The API calls Gemini through server-side HTTP requests. Commentary is triggered for wickets, batter boundaries and completed overs rather than every routine delivery. The prompt is grounded in a persisted match snapshot and recent deliveries. The output is schema-validated, saved in the match-insight collection and published over the realtime channel. Commentary errors are non-fatal.

Ask the Match requires an authenticated fan and has an eight-requests-per-minute per-user limit. The API retrieves the current match summary and recent stored deliveries, then supplies that snapshot with the fan question to Gemini. The model is instructed to report when the supplied context does not establish an answer. Grounding reduces unsupported responses but does not make model output authoritative.

## Redis and horizontal fan-out

The API uses a Redis command connection and a dedicated subscriber connection. API, authentication and Ask the Match limits use atomic Redis fixed-window counters. Chat uses an atomic Lua script over a Redis sorted set to enforce a rolling sliding window. Identities are hashed before they are incorporated into Redis keys, and keys expire automatically.

Redis is optional only for a single-process development run. In that mode, rate-limit fallbacks are process-local and no cross-process pub/sub is provided. Production requires a TLS Redis URL and protected rate-limited requests fail closed when Redis is unavailable.

WebSocket peer sets, socket connection counts, heartbeats and backpressure queues remain local to each API process. Redis distributes events between processes but does not coordinate socket connections or provide durable storage. The demo simulator uses a MongoDB lease so only one API process advances the demo.

## Readiness and lifecycle

The liveness endpoint is independent of storage and returns the required fixed response. Readiness checks MongoDB and, when configured, Redis. Startup connects to MongoDB, creates required indexes, connects Redis, bootstraps the optional admin and demo match, attaches WebSocket and Redis subscribers, then starts listening and launches the demo simulator. Shutdown stops the simulator, closes WebSocket peers, closes the HTTP server and disconnects MongoDB and Redis.

## Scaling boundary

The code contains Redis fan-out and shared request counters, but multi-process delivery, Redis outage recovery and target latency have not been load-verified. The default 50-client script is a single-endpoint WebSocket diagnostic; it does not by itself prove multi-instance Redis behavior or production capacity.
