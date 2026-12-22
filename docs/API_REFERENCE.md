# API and realtime reference

Base API URL in local development: \`http://localhost:4000\`.

Unless noted otherwise, responses are JSON. Validation failures use the centralized error shape:

\`\`\`json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "The request body is invalid."
  }
}
\`\`\`

## Health

### \`GET /api/health\`

Liveness endpoint. It deliberately does not depend on MongoDB or Redis.

Response:

\`\`\`json
{ "status": "ok" }
\`\`\`

### \`GET /api/ready\`

Readiness endpoint. MongoDB must be connected. If Redis is configured, both Redis clients must be ready as well.

Response is \`{"status":"ok"}\` with HTTP 200 or \`{"status":"unavailable"}\` with HTTP 503.

## Authentication

### \`POST /api/auth/signup\`

Creates a fan account. The strict request schema accepts only the following fields:

\`\`\`json
{
  "email": "fan@example.com",
  "password": "a-long-enough-password",
  "name": "Cricket Fan"
}
\`\`\`

Public signup always assigns the \`fan\` role. A caller cannot create an administrator by adding a role field.

### \`POST /api/auth/login\`

Request:

\`\`\`json
{
  "email": "fan@example.com",
  "password": "a-long-enough-password"
}
\`\`\`

Both signup and login return \`{ "token": "...", "user": { ... } }\`. Send the token on protected routes using \`Authorization: Bearer <token>\`.

### \`GET /api/auth/me\`

Requires a Bearer token and returns the authenticated user loaded from the database, including its current server-side role.

Admin provisioning is configured separately through the paired \`ADMIN_EMAIL\` and \`ADMIN_PASSWORD\` environment variables.

## Matches and ball history

### \`GET /api/matches\`

Returns \`{ "matches": [...] }\`. A match summary includes its identifier, title, format, status, teams, innings, batting team index, demo cycle, score, next prediction over, whether the prediction window is open, latest sequence and start time.

Score includes runs, wickets, legal balls, extras, run rate and formatted overs.

### \`GET /api/matches/:id/balls?since=<seq>\`

Returns:

\`\`\`json
{
  "balls": [
    {
      "type": "ball",
      "matchId": "demo",
      "cycle": 0,
      "seq": 12,
      "innings": 1,
      "overIndex": 1,
      "legalBallNumber": 3,
      "batter": "Aarav Sharma",
      "nonStriker": "Kabir Singh",
      "bowler": "Arjun Mehta",
      "batterRuns": 4,
      "extras": {
        "byes": 0,
        "legByes": 0,
        "wides": 0,
        "noBalls": 0,
        "penalty": 0
      },
      "extraRuns": 0,
      "totalRuns": 4,
      "isLegalDelivery": true,
      "wicket": null,
      "occurredAt": "2026-01-01T00:00:00.000Z"
    }
  ]
}
\`\`\`

The \`since\` cursor is exclusive: \`since=12\` returns records with \`seq > 12\`, in ascending sequence order. Stored ball \`overIndex\` is zero-based. \`legalBallNumber\` is the displayed legal ball position within that over. Wides and no-balls can produce delivery events without advancing the legal-ball count.

## External CricketData feed

### `GET /api/cricket/live`

Returns the server-cached CricketData `currentMatches` snapshot. The API key is read only by the backend and is never sent to the browser. The response includes the provider update time, cache TTL, stale-cache flag, quota metadata and normalized current fixtures.

The response's `matches` array includes provider match identifiers, teams, status, score snapshots, `fantasyEnabled` metadata and feature capability flags. Matches with two teams are persisted with an internal id prefixed by `cd_`; the corresponding records appear in `GET /api/matches` with `source: "cricketdata"`. The endpoint is unavailable when `CRICKET_API_ENABLED=false`.

Provider score snapshots are not delivery events. A `fantasyEnabled` flag does not mean that the application has verified ball-by-ball access. Real-match ball tracking and over predictions stay disabled until actual provider deliveries have been mapped, validated and imported.

The provider's current-match feed is not a complete historical match archive. The dashboard's Recent completed real matches section shows completed fixtures only when the provider includes them in this feed; it remains visible in both Live and Demo experience modes.

### Admin-only Fantasy schema inspection

The following manual endpoints require a valid admin Bearer token, `CRICKET_FANTASY_API_ENABLED=true`, `CRICKET_FANTASY_API_ACKNOWLEDGED=true`, an eligible provider match and valid server-side configuration:

- `POST /api/cricket/:providerMatchId/fantasy-scorecard/inspect`
- `POST /api/cricket/:providerMatchId/fantasy-balls/inspect`

These endpoints can consume paid provider credits. They are not polled automatically and should only be used after reviewing the provider account's plan and endpoint documentation. The ball-by-ball inspector also requires `CRICKET_FANTASY_BALLS_ENDPOINT` to be set to the exact documented endpoint slug. The endpoints return bounded response-shape summaries, not raw provider payloads or API credentials.

## Predictions and leaderboard

### \`POST /api/matches/:id/predictions\`

Requires an authenticated fan. Request:

\`\`\`json
{
  "innings": 1,
  "over": 2,
  "bucket": "6-10"
}
\`\`\`

The public API uses one-based over numbers. Allowed buckets are \`0-5\`, \`6-10\` and \`11+\`. Only the next unstarted over is open. One prediction is allowed per fan, match cycle, innings and over.

Scoring: exact bucket = 10 points, adjacent bucket = 3 points, otherwise = 0.

### \`GET /api/matches/:id/leaderboard\`

Returns \`{ "leaderboard": [...] }\` with user id, display name, points, prediction count and exact-prediction count.

## Fan chat and commentary

### \`GET /api/matches/:id/chat\`

Returns the latest fifty persisted chat messages, ordered oldest to newest within the returned page.

### \`POST /api/matches/:id/chat\`

Requires an authenticated fan. Request:

\`\`\`json
{ "text": "What a shot!" }
\`\`\`

Messages are length-limited, rate-limited to five per fan per match in a rolling ten-second window and submitted to Gemini moderation. A message is persisted and broadcast only when moderation approves it. Moderation errors fail closed.

### \`GET /api/matches/:id/commentary\`

Returns the latest twenty persisted AI commentary entries. Each entry includes its source sequence and innings.

### \`POST /api/matches/:id/ask\`

Requires an authenticated fan. Request:

\`\`\`json
{ "question": "What changed in the last over?" }
\`\`\`

Questions must contain 8 to 500 characters. The endpoint is limited to eight requests per authenticated fan per minute. The server retrieves a match snapshot and recent persisted deliveries before calling Gemini. The response is \`{ "answer": "...", "asOfSeq": 123 }\`.

The model response is generated prose, not an official scorecard. Treat MongoDB-backed match data as authoritative.

## Admin simulation

### \`POST /api/matches/:id/simulate\`

Requires an authenticated admin. Advances the selected live match by one simulated delivery and returns the committed ball event. This route is not available to fan accounts.

## WebSocket

Connect to:

\`\`\`text
ws://localhost:4000/ws?matchId=demo&since=0
\`\`\`

Use \`wss://\` behind HTTPS in production. The socket is a public read-only match feed; client frames are rejected. Writes use the authenticated HTTP endpoints.

Supported event messages:

- \`{ "type": "ball", ... }\`: committed delivery with match, cycle, sequence, batter/bowler, runs, extras, wicket and timestamp.
- \`{ "type": "chat", "message": { ... } }\`: newly persisted approved chat message.
- \`{ "type": "commentary", "commentary": { ... } }\`: persisted AI commentary.
- \`{ "type": "leaderboard", "matchId": "...", "leaderboard": [ ... ] }\`: refreshed match leaderboard.
- \`{ "type": "sync" }\`: internal synchronization signal. The client should reconnect with its last applied ball sequence.

The server registers a peer before reading the replay watermark, replays committed ball events in sequence order from MongoDB and then drains events buffered during replay. If a sequence gap appears during live delivery, the server attempts recovery from MongoDB.

Redis pub/sub forwards new events between API processes but is not durable. Ball events can be replayed from MongoDB. After reconnect, clients should reload chat, commentary and leaderboard through their GET endpoints to recover notifications missed during a Redis interruption.

## Rate limits

When Redis is configured, the following limits are shared across API processes:

| Scope | Limit | Identity |
| --- | --- | --- |
| General API | 240 per 60 seconds | Request IP |
| Signup and login | 20 per 15 minutes | Request IP |
| Ask the Match | 8 per 60 seconds | Authenticated fan id |
| Chat | 5 per 10 seconds | Fan id and match id |

Redis unavailability causes rate-limited writes to fail with a service-unavailable response in production. Development without Redis uses process-local counters and is not suitable for horizontally scaled deployments.
