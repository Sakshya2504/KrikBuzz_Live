# Segment 3 review record

## Scope implemented

- Always-on demo simulator that targets one delivery every two seconds.
- MongoDB lease so only one API instance owns demo simulation at a time.
- Automatic innings transitions after ten wickets or twenty legal overs, with the sequence counter continuing across innings and demo cycles.
- Native WebSocket hub at `/ws?matchId=<id>&since=<seq>`.
- Durable replay from MongoDB before a new connection switches to live delivery.
- Per-peer sequence tracking, duplicate suppression, missing-sequence recovery and bounded pending queues.
- Heartbeats, bounded payloads, origin allowlisting, handshake throttling and slow-client disconnects.
- Prediction submission, unique one-per-user-per-over storage, over-start locking and scoring after over completion.
- Public prediction requests use one-based cricket over numbers.
- Match leaderboard aggregation and realtime leaderboard updates.
- Persistent fan chat, Gemini moderation, sliding-window rate limiting and chat fan-out.
- Admin-only one-ball simulation endpoint.
- Tests for simulator input validity, prediction points and chat rate limits.

## Review pass 1: Simulator and innings lifecycle

Verified that the generated delivery payload is passed through the shared validation schema. The simulator invokes the transactional scoring service and publishes only the committed event. A database lease prevents multiple application instances from generating the same demo stream. A match cycle distinguishes repeated demo innings for prediction uniqueness while the public ball sequence stays monotonic. Shutdown waits for an active delivery transaction before releasing its lease.

## Review pass 2: WebSocket ordering and replay

Verified that each peer is registered before the replay watermark is read, publications received during replay are buffered, stored events are sent in ascending sequence order, and duplicate buffered events are discarded. Live publication uses each peer's last sequence and retrieves missing committed records from MongoDB before sending a later event. Replay reads bounded batches. Pending event count and buffered bytes are bounded.

## Review pass 3: Prediction correctness

Verified that the server accepts only the active innings and next over that has not started, serializes prediction lock updates against ball transactions, and relies on a compound unique index to prevent duplicate predictions. Exact bucket predictions receive 10 points, adjacent buckets receive 3 and other buckets receive 0. Over totals are calculated from persisted delivery totals. Scoring is scheduled after a committed ball and does not delay the immediate ball fan-out path.

## Review pass 4: Chat and moderation safety

Verified authenticated chat writes, a maximum of five messages in a rolling ten-second window per user and match, message length validation, Gemini structured-result validation and fail-closed moderation. The Gemini key remains server-side. Chat is persisted before it is broadcast, and public history returns only the latest fifty messages.

## Review pass 5: Integration and operational review

Verified that the HTTP server attaches the WebSocket upgrade handler before listening, starts the simulator only after MongoDB and the demo match are ready, stops the simulator and sockets during shutdown, and exposes the admin simulator route behind authentication and server-side role checks. Existing demo records are migrated to the new cycle fields without resetting the score. No CI/CD workflow files were introduced.

## Verification status

These are source-level review passes. The connected GitHub editing environment cannot run Node.js, MongoDB, install packages or open live WebSocket clients. Build, type-check, API tests, database transaction tests, Gemini moderation tests and the 50-client one-second fan-out benchmark remain unexecuted and must be run in a runtime environment before this segment is called runtime-verified.

## Known limitations for follow-up

- WebSocket fan-out and chat rate limiting are process-local. Redis pub/sub and a shared distributed limiter are needed for multi-instance realtime guarantees.
- Public live score sockets are read-only. All writes remain authenticated HTTP calls.
- Gemini chat posting is intentionally unavailable until a valid server-side Gemini key and model are configured.
- A two-second simulator target is not a proven three-second delivery SLA under load.
