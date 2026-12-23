# CricketData live-match integration

## Current implementation

The API reads CricketData's `currentMatches` endpoint on the server. The provider key remains in the API environment and is never sent to the browser. The result is cached for the configured `CRICKET_API_CACHE_TTL_MS` period (20 minutes by default).

Matches with exactly two teams are upserted into MongoDB as match records with IDs prefixed by `cd_`. Existing match-specific services can use these IDs for:

- Fan chat and Gemini moderation
- Ask the Match, grounded in the latest persisted provider score snapshot
- Match-specific leaderboard reads
- AI match-state notes after meaningful provider score changes

The existing `demo` record and simulator remain separate. Provider results are shown as real-match data; simulator-generated scores are never mixed into those records. The provider's current-match feed is not a complete historical results archive.

## Ball-by-ball and prediction groundwork

The merged `main` branch includes:

- Provider event-key storage and a unique index for idempotent delivery ingestion.
- A canonical provider-delivery ingestion service that validates each event against the shared cricket scoring contract, writes genuine deliveries, publishes the existing WebSocket ball event, and scores a prediction only when the adapter marks an over complete.
- A real-match delivery tracker and over-prediction UI. They remain locked while `hasBallByBall=false`.
- Separate provider snapshot sequence and delivery sequence counters. Snapshot changes must never be represented as delivery sequence numbers.
- Match-format over limits for T20, ODI and Test prediction requests.

The ingestion service accepts normalized delivery events. The CricketData-specific payload mapper is not enabled yet because the authenticated Fantasy API response needs to be verified against an actual match payload before mapping fields such as legal-ball status, extras, wicket type and over completion. Do not fabricate these fields from score deltas.

## Provider endpoint and billing gate

CricketData documents Fantasy APIs separately from the free current-match snapshot API. Its Fantasy API documentation says Fantasy endpoints are available on paid plans; using them under Lifetime Free incurs a usage penalty. The provider's launch notice specifies 10 credits per Fantasy API hit on Lifetime Free and 1 credit per hit on a paid plan.

For that reason, Fantasy access is opt-in and disabled by default:

```env
CRICKET_FANTASY_API_ENABLED=false
CRICKET_FANTASY_API_ACKNOWLEDGED=false
CRICKET_FANTASY_BALLS_ENDPOINT=
```

The application includes two admin-only, manually invoked schema-inspection routes:

- `POST /api/cricket/:providerMatchId/fantasy-scorecard/inspect` calls the documented `match_scorecard` endpoint once.
- `POST /api/cricket/:providerMatchId/fantasy-balls/inspect` calls the endpoint slug configured in `CRICKET_FANTASY_BALLS_ENDPOINT`.

Both return a bounded response-shape summary (field paths and sample types/values), not the raw payload or API key. Neither route is polled automatically. Both are blocked unless the Fantasy API flags are explicitly enabled, the match is marked `fantasyEnabled=true`, and the ball-by-ball route additionally requires an endpoint slug from the authenticated provider documentation.

Do not enable this on a Lifetime Free key unless you knowingly accept the documented 10-credit usage penalty. Check the provider member area and plan before making the inspection call. The exact ball-by-ball endpoint slug and response schema must be confirmed in the authenticated provider documentation; a scorecard response alone must not be assumed to contain per-delivery events. Once found, set only the endpoint slug in `CRICKET_FANTASY_BALLS_ENDPOINT`, restart the API, then make one manually approved request to the inspector route.

## Completing the provider adapter

After the provider response shape and ball endpoint are confirmed:

1. Implement a schema-validated mapper from provider deliveries to `NormalizedProviderDelivery`.
2. Derive stable provider event keys and preserve source ordering.
3. Set `completesOver=true` only when the provider confirms that the over ended.
4. Call `importProviderDeliveries` with the normalized batch.
5. Verify idempotency by importing the same batch twice, and verify that only the first import inserts events.
6. Confirm the API's ball sequence, WebSocket replay, over tracker, and points scoring against a live match before setting the match's `hasBallByBall` capability.

## API surfaces

- `GET /api/cricket/live`: cached provider current-match snapshot, internal match IDs and per-match Fantasy availability.
- `GET /api/matches`: includes demo and persisted external match summaries with source, capability flags, and independent snapshot / delivery sequence values.
- Existing `/api/matches/:id/chat`, `/leaderboard`, `/commentary`, and `/ask` endpoints accept the persisted external match ID.
- `GET /api/matches/:id/balls` reports `ballByBallAvailable=false` and an empty ball list until validated provider deliveries are imported.

## Operational notes

- Keep `.env` out of Git and never expose `CRICKET_API_KEY` to Vite.
- The 20-minute current-match cache is conservative for the Lifetime Free 100-hit/day basic API allowance. Provider snapshots may be older than the provider's own latest data.
- The current external match panels poll KrikBuzz's own API for chat, leaderboard, commentary and imported deliveries; those requests do not consume CricketData hits.
- Provider snapshot revisions are never used as ball sequence numbers. Only validated provider deliveries can be sent through the existing ball replay WebSocket.

## Live-first / demo-fallback experience

The web client defaults to the real-match experience when the provider returns at least one active live match that can be mapped to an internal match record. In that mode, the real-match selector, score centre, fan zone, delivery tracker and prediction panel are shown; the standalone simulator arena is hidden.

A visible `TRY DEMO MODE` control lets a presenter open the simulator without mixing its data into the real match. `BACK TO LIVE MODE` returns to the first available active live fixture.

When there is no active provider live match, or the provider request fails without a usable cached response, the application automatically shows the simulator as a clearly labelled fallback. A stale cached snapshot is not treated as a fresh active live fixture; the UI stays on the labelled Demo experience until a fresh provider response confirms an active match. The provider is checked again on its normal polling cycle. Completed fixtures in cached data may still be visible, but the cache state must remain clearly labelled.

The **Recent completed real matches** section is rendered outside the Live/Demo mode conditional, so provider-reported completed results remain visible in either experience. It shows only completed fixtures returned by the current provider feed, with score, teams, status and venue when supplied. Calendar dates are not displayed in the latest UI. If a successful provider response contains no completed fixtures, the section presents an explicit empty state. The feed is not a historical archive. Provider terminal status text indicating a completed result takes precedence over the `matchStarted` flag when the client classifies fixtures.
