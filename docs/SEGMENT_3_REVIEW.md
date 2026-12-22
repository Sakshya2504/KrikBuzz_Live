# Segment 3 review record

> Historical checkpoint: this file records Segment 3 as implemented before the Redis scale-out work in Segment 5.

## Scope implemented

- Always-on demo simulator targeting one delivery every two seconds.
- MongoDB lease so only one API instance owns demo simulation at a time.
- Automatic innings transitions after ten wickets or twenty legal overs, with the sequence counter continuing across innings and demo cycles.
- Native WebSocket hub at \`/ws?matchId=<id>&since=<seq>\`.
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

Verified that generated delivery payloads pass through the shared validation schema. The simulator invokes the transactional scoring service and publishes only committed events. A database lease prevents multiple application instances from generating the same demo stream. A match cycle distinguishes repeated demo innings for prediction uniqueness while the public ball sequence stays monotonic. Shutdown waits for an active delivery transaction before releasing its lease.

## Review pass 2: WebSocket ordering and replay

Verified that each peer is registered before the replay watermark is read, publications received during replay are buffered, stored events are sent in ascending sequence order and duplicate buffered events are discarded. Live publication uses each peer's last sequence and retrieves missing committed records from MongoDB before sending a later event. Replay reads bounded batches. Pending event count and buffered bytes are bounded.

## Review pass 3: Prediction correctness

Verified that the server accepts only the active innings and next over that has not started, serializes prediction lock updates against ball transactions, and relies on a compound unique index to prevent duplicate predictions. Exact bucket predictions receive 10 points, adjacent buckets receive 3 and other buckets receive 0. Over totals are calculated from persisted delivery totals. Scoring is scheduled after a committed ball and does not delay the immediate ball fan-out path.

## Review pass 4: Chat and moderation safety

Verified authenticated chat writes, a maximum of five messages in a rolling ten-second window per user and match, message length validation, Gemini structured-result validation and fail-closed moderation. The Gemini key remains server-side. Chat is persisted before it is broadcast, and public history returns only the latest fifty messages.

## Review pass 5: Integration and operational review

Verified that the HTTP server attaches the WebSocket upgrade handler before listening, starts the simulator only after MongoDB and the demo match are ready, stops the simulator and sockets during shutdown, and exposes the admin simulator route behind authentication and server-side role checks. Existing demo records are migrated to the new cycle fields without resetting the score. No CI/CD workflow files were introduced.

## Limitations at the Segment 3 checkpoint

At the Segment 3 checkpoint, WebSocket peer sets and chat rate limits were process-local. Cross-instance fan-out and shared counters were not yet implemented. WebSocket clients were read-only; writes used authenticated HTTP requests. A two-second simulator target was not a proven delivery SLA under load.

## Superseding Segment 5 work

Segment 5 added Redis pub/sub for cross-process ball, chat, commentary and leaderboard fan-out, plus shared Redis rate limits for API, authentication, Ask the Match and chat. Per-process WebSocket peer sets and socket connection limits remain local. Redis pub/sub remains transient; MongoDB is still the durable source for ball replay and persisted fan content.

## Verification status

The review passes were source-level. Runtime installation, compilation, tests, Redis integration, database transaction checks, Gemini moderation and the 50-client load check remain to be executed in a runtime environment.


## Local verification addendum - 2026-12-22

The operator submitted a fan prediction successfully and read the leaderboard. The captured leaderboard snapshot contained 2 predictions, 6 points and 0 exact predictions for the E2E test fan. A safe chat message was approved by Gemini moderation and persisted. The same message ID and leaderboard totals were present after restarting only the API process. The recorded checks are detailed in [Local Validation](LOCAL_VALIDATION.md). The sample leaderboard does not independently prove every scoring branch (10/3/0); those scoring rules remain covered by service/unit tests and the documented domain contract.
