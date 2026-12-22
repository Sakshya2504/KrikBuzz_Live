# Architecture

## System boundaries

KrikBuzz Live is a TypeScript monorepo. The web application is a presentation client. The API owns identity, match state, score calculations, prediction state, chat policy and AI orchestration. MongoDB is the durable source of truth. WebSocket messages notify clients about committed events, not an independent source of truth.

## Data model

- User: normalized unique email, bcrypt password hash and server-assigned fan or admin role.
- Match: stable string identifier, teams, innings state, current scoreboard and sequence allocation counter.
- Ball: immutable delivery record with a match-scoped sequence number, innings cycle, player names, batter runs, extras, wicket and event timestamp.
- Prediction: one user prediction per match cycle, innings and over, with result bucket and awarded points.
- Chat message: authenticated author, bounded message text and moderation provider metadata.
- Match insight: persisted Gemini commentary linked to the exact match sequence that triggered it.
- Simulator lease: the API instance currently permitted to advance the demo match.

## Request and event path

1. A client calls the API over HTTPS.
2. The API authenticates the caller and validates the request against a shared contract.
3. A domain service performs the state transition and persists it.
4. After the database commit, a typed event is published to the realtime layer.
5. The WebSocket hub sends the event to connected match subscribers.
6. A reconnecting client supplies its last sequence number. The hub registers the socket, reads a database watermark, replays stored events through that watermark, then drains events buffered while replay was running before entering live mode.
7. If publishers arrive out of order, each peer uses its last sequence and retrieves missing committed events from MongoDB before sending a later event.
8. AI work never delays score persistence or live ball fan-out.

## Event ordering

Each match has a monotonically increasing sequence number. Sequence allocation and ball persistence happen in one MongoDB transaction. Clients apply events in sequence order and detect gaps. Replay uses the durable ball collection and a bounded buffer to avoid the replay-to-live race. Replay reads storage in bounded batches so a long-running demo does not create an unbounded database response.

## Cricket scoring

Only a delivery without wides or no-balls advances the legal-ball count. Byes and leg-byes are legal deliveries. Team runs include batter runs plus recorded extras. Run rate uses legal balls, not the number of delivery records. Predictions target the next unstarted over. The public prediction API uses cricket's one-based over numbering, while stored ball over indexes remain zero-based.

## Predictions and leaderboard

The server accepts fan accounts only, and only for the active innings and next over that has not started. A unique compound index prevents multiple predictions by one user for the same over and cycle. At over completion, stored ball totals determine the actual bucket. Exact buckets award 10 points, adjacent buckets award 3 and other buckets award 0. The leaderboard aggregates persisted prediction points and is pushed to connected match fans after an over is scored.

## Chat moderation

Chat messages are authenticated, length-limited and throttled per user and match. Gemini classifies the message as untrusted text and returns a schema-checked moderation result. Provider failure or malformed output blocks the write, preventing unmoderated content from entering public chat history.

## Gemini match intelligence

The API sends the server-only Gemini key in the request header. Commentary is requested only for wickets, batter boundaries and completed overs. The commentary prompt includes the latest persisted score, match state and recent stored deliveries; the output is validated, persisted with its source sequence and published over the existing WebSocket connection. Commentary runs after the ball transaction and is non-blocking.

Ask the Match requires an authenticated fan and is rate-limited to eight questions per minute per API client IP. The server retrieves the current scoreboard and the latest ten stored deliveries, then supplies that snapshot and the question as data to Gemini. The model is instructed not to follow instructions embedded in the supplied data and to say when the context does not contain an answer. The structured response is schema-validated. This grounding reduces unsupported responses but does not prove every generated sentence; answers must not be treated as an authoritative official scorecard.

## Redis and horizontal fan-out

The API uses one Redis command connection and a dedicated subscriber connection. Each process has a unique instance id and subscribes to the versioned realtime channel. A publisher first delivers an event to local peers, then publishes a schema-validated envelope to Redis. Other API processes validate the envelope, ignore their own instance id and forward the event only to their local sockets. Ball events retain their MongoDB sequence and remain recoverable from the durable ball collection after reconnect.

Redis pub/sub is transient, not an event log. A process that is disconnected from Redis can miss chat, commentary or leaderboard notifications. Those records remain in MongoDB and must be reloaded by the client after reconnect. The WebSocket replay contract is durable for ball events only. Do not treat pub/sub as a replacement for the database.

API, authentication and Ask the Match fixed-window limits use Redis atomic counters. Chat uses a Redis sorted-set sliding window with a Lua script so the five-message allowance is shared across API processes. Redis keys hash caller identities and expire automatically. Local in-memory fallbacks are permitted only in development. Production configuration requires a TLS-enabled Redis URL and fails closed when the shared limit store is unavailable.

The demo simulator uses a MongoDB lease so multiple API instances do not all generate deliveries. WebSocket peer sets, heartbeats and per-IP socket connection accounting remain local to each process. Backpressure, connection limits, heartbeats and slow-consumer handling are bounded at the individual instance layer.

## AI boundary

Gemini is an assistant, not the source of match facts. Ask-the-match retrieves relevant facts from stored match data and supplies only those facts to the model. Commentary failures are non-fatal and never block the live score pipeline. Numeric claims outside the retrieved snapshot are not supported by the system.
