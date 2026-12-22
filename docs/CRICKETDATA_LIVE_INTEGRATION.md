# CricketData live-match integration

## Current implementation

The API reads CricketData's `currentMatches` endpoint on the server. The provider key remains in the API environment and is never sent to the browser. The result is cached for the configured `CRICKET_API_CACHE_TTL_MS` period (20 minutes by default on the free-plan configuration).

Matches with exactly two teams are also upserted into MongoDB as match records with IDs prefixed by `cd_`. This allows existing match-scoped services to work without changing their storage keys:

- Match-specific fan chat and moderation
- Ask the Match, grounded in the latest persisted provider score snapshot
- Match-specific leaderboard reads
- AI match-state notes after meaningful provider score changes, when Gemini is configured

The existing `demo` record and simulator remain separate and unchanged.

## Important data-source boundary

`currentMatches` supplies a score snapshot (runs, wickets, overs, status and teams). It is not a verified delivery event stream. Therefore external match records currently set `hasBallByBall=false`, the API rejects over predictions for those records, and the UI does not present snapshot changes as real deliveries.

The demo's ball tracker and over predictions continue to operate only on the demo match. Do not create `BallModel` records from score deltas: a provider snapshot can skip deliveries or multiple overs, which would fabricate delivery-level data and make over scoring unreliable.

## What is needed to finish full live-match parity

CricketData documents its Fantasy APIs separately for detailed scorecards and ball-by-ball data. The provider currently marks per-match availability with `fantasyEnabled`. Before enabling real-match ball tracking and over predictions:

1. Confirm the account's Fantasy API entitlement and trial/credit rules.
2. Obtain the provider's current ball-by-ball endpoint and response schema from its authenticated member API documentation or support.
3. Validate the response with a real match payload and map each delivery to the existing delivery contract, including extras, legal-ball status and wickets.
4. Persist deliveries idempotently, advance match sequence cursors only for genuine provider events, and score predictions only after a provider-confirmed over is complete.
5. Enable `hasBallByBall` only after the adapter has passed fixture tests and an end-to-end live-match validation.

Do not enable the Fantasy API automatically on a Lifetime Free key. The provider lists Fantasy API as Trial Mode for that plan and has documented a 10-credit charge per Fantasy API hit for Lifetime Free accounts. Check the member dashboard before turning on polling.

## API surfaces

- `GET /api/cricket/live`: cached provider current-match snapshot plus internal match IDs and feature support indicators.
- `GET /api/matches`: includes demo and persisted external match summaries with their source and feature capability flags.
- Existing `/api/matches/:id/chat`, `/leaderboard`, `/commentary`, and `/ask` endpoints accept the persisted external match ID.
- `GET /api/matches/:id/balls` reports `ballByBallAvailable=false` and an empty ball list until verified deliveries are connected.

## Operational notes

- Keep `.env` out of Git and never expose `CRICKET_API_KEY` to Vite.
- The 20-minute in-process cache is deliberately conservative for the 100-hit/day Lifetime Free quota. It can make the displayed provider score older than the provider's own data.
- The current external match panels poll KrikBuzz's own API for chat, leaderboard and AI notes; those requests do not consume CricketData hits.
- External snapshot revision numbers are not ball sequence numbers. Do not connect the external match IDs to the existing ball-replay WebSocket until a distinct snapshot event contract is implemented.
