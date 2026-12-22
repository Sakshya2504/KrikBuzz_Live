# Architecture

## System boundaries

KrikBuzz Live is a TypeScript monorepo. The web application is a presentation client. The API owns identity, match state, score calculations, prediction state, chat policy and AI orchestration. MongoDB is the durable source of truth. WebSocket messages notify clients about committed events, not an independent source of truth.

## Planned request path

1. A client calls the API over HTTPS.
2. The API authenticates the caller and validates the request against a shared contract.
3. A domain service performs the state transition and persists it.
4. After the database commit, an event is published to the realtime layer.
5. The WebSocket hub sends the event to authorized subscribers.
6. A reconnecting client requests all events after its last acknowledged sequence number.
7. AI commentary is generated asynchronously from a bounded, structured ball payload. AI output never delays scoring or event delivery.

## Event ordering

Each match has a monotonically increasing sequence number. Sequence allocation and ball persistence must be atomic. Clients apply events in sequence order and detect gaps. Replay reads from durable storage before switching the socket to live delivery, using a buffering or watermark strategy to avoid a race between replay and new deliveries.

## Workspace responsibilities

- `apps/web`: responsive React interface and browser connection state.
- `apps/api`: HTTP routes, WebSocket gateway, auth, domain services and persistence adapters.
- `packages/contracts`: validated shared request and event schemas.

## Scale path

A single API instance is the first milestone. Multiple instances will use Redis pub/sub for fan-out while MongoDB remains authoritative. Sticky sessions are not a substitute for shared event distribution. Backpressure, connection limits, heartbeat timeouts and slow-consumer handling are required before claiming large-scale capacity.

## AI boundary

Gemini is an assistant, not the source of match facts. Ask-the-match must retrieve relevant facts from stored match data and supply only those facts to the model. Numeric claims must be validated against retrieved context or answered deterministically. Commentary failures are non-fatal and never block the live score pipeline.
