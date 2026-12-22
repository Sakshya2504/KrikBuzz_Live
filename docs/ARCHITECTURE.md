# Architecture

## System boundaries

KrikBuzz Live is a TypeScript monorepo. The web application is a presentation client. The API owns identity, match state, score calculations, prediction state, chat policy and AI orchestration. MongoDB is the durable source of truth. WebSocket messages notify clients about committed events, not an independent source of truth.

## Data model

- User: normalized unique email, bcrypt password hash and server-assigned fan or admin role.
- Match: stable string identifier, teams, innings state, current scoreboard and sequence allocation counter.
- Ball: immutable delivery record with a match-scoped sequence number, player names, batter runs, extras, wicket and event timestamp.

A unique compound index on match identifier and sequence prevents duplicate sequence assignments. The match row is updated in the same MongoDB transaction as the ball insert. Local development uses a single-node replica set so transaction semantics match production MongoDB deployments.

## Request path

1. A client calls the API over HTTPS.
2. The API authenticates the caller and validates the request against a shared contract.
3. A domain service performs the state transition and persists it.
4. After the database commit, an event is published to the realtime layer.
5. The WebSocket hub sends the event to authorized subscribers.
6. A reconnecting client requests every event after its last acknowledged sequence number.
7. AI commentary is generated asynchronously from a bounded, structured ball payload. AI output never delays scoring or event delivery.

## Event ordering

Each match has a monotonically increasing sequence number. Sequence allocation and ball persistence happen in one MongoDB transaction. Clients apply events in sequence order and detect gaps. Replay reads from durable storage before switching the socket to live delivery, with a buffering or watermark strategy to avoid a race between replay and new deliveries.

## Cricket scoring

Only a delivery without wides or no-balls advances the legal-ball count. Byes and leg-byes are legal deliveries. Team runs include batter runs plus all recorded extras. Run rate uses legal balls, not the number of delivery records. The scoring service owns these calculations and the browser cannot submit a score total.

## Scale path

A single API instance is the first milestone. Multiple instances will use Redis pub/sub for fan-out while MongoDB remains authoritative. Sticky sessions are not a substitute for shared event distribution. Backpressure, connection limits, heartbeat timeouts and slow-consumer handling are required before claiming large-scale capacity.

## AI boundary

Gemini is an assistant, not the source of match facts. Ask-the-match must retrieve relevant facts from stored match data and supply only those facts to the model. Numeric claims must be validated against retrieved context or answered deterministically. Commentary failures are non-fatal and never block the live score pipeline.
