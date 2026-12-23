# Test plan and execution record

**Execution date:** 2026-12-23  
**Environment:** Windows PowerShell, Node.js 26.15.1, Yarn 4.6.0, Docker Desktop 4.103.0 / Engine 29.10.2  
**Detailed results:** [Local Validation](LOCAL_VALIDATION.md)

## 1. Test objectives

Validate the local development stack and the core user journeys:

1. Install and type-check all workspaces.
2. Start MongoDB, Redis, API and web client.
3. Verify health/readiness and demo match reads.
4. Exercise authentication and fan-role authorization.
5. Verify cricket scoring logic and automated tests.
6. Submit a prediction and inspect the leaderboard.
7. Exercise Gemini chat moderation and persisted chat history.
8. Restart the API and verify durable records remain available.
9. Reconnect WebSocket clients and check delivery sequence integrity.

This plan separates automated tests from operator-run integration checks. The local run is not a production load, security certification or multi-instance validation.

## 2. Automated workspace checks

Run from the repository root:

```powershell
yarn install --immutable
yarn typecheck
yarn test
```

Additional release checks:

```powershell
yarn build
yarn format:check
```

**Latest recorded result (23 December 2026):** dependency installation, type-check, API test suite, production build and formatting check all passed. The API test suite reported 43 tests passed and 0 failed. `git diff --check` also passed; Git emitted only Windows LF/CRLF normalization warnings.

The scoring unit tests cover legal deliveries, wides, no-balls, dismissals, over formatting, run rate, stumping from a wide and invalid extras combinations. Additional API/service tests cover route validation, simulator behavior, predictions, rate limiting, Gemini response handling and Redis event schemas.

## 3. Start local infrastructure

The checked-in Compose file publishes MongoDB at host port 27018 and Redis at host port 6380. The containers use MongoDB port 27018 and Redis port 6379 internally.

```powershell
docker compose config
docker compose up -d
docker compose ps
docker compose exec redis redis-cli ping
docker compose exec mongodb mongosh --port 27018 --quiet --eval "printjson(rs.status().members.map(m => ({name:m.name,state:m.stateStr})))"
```

Expected service checks: Redis responds with `PONG`; the single-node MongoDB replica set reports `PRIMARY`; both Compose services become healthy.

The tested root `.env` used:

```dotenv
MONGO_URI=mongodb://127.0.0.1:27018/krikbuzz?replicaSet=rs0
REDIS_URL=redis://127.0.0.1:6380
GEMINI_MODEL=gemini-3.5-flash-lite
```

Set a valid `GEMINI_API_KEY` locally. Never commit the root `.env` or paste the key into logs, issues or source control. Free-tier Gemini quotas vary by project and model; HTTP 429 responses indicate a provider quota/capacity limit and may require waiting for quota reset or using another enabled model.

## 4. Start the API and web client on Windows

From the repository root, start both applications with the normal project command:

```powershell
yarn dev
```

The root command builds shared contracts and starts the API and web client. The API resolves the root `.env` file relative to its module, so this setup does not require a manually configured `DOTENV_CONFIG_PATH`.

For isolated troubleshooting, use two PowerShell terminals, both opened at the repository root:

```powershell
yarn workspace @krikbuzz/api dev
```

```powershell
yarn workspace @krikbuzz/web dev
```

Open `http://localhost:5173`. API base address: `http://localhost:4000`. Keep both terminals open during browser tests. Do not commit `.env` or paste API keys into test output.

## 5. API smoke checks

```powershell
$base = "http://localhost:4000"
Invoke-RestMethod "$base/api/health"
Invoke-RestMethod "$base/api/ready"
Invoke-RestMethod "$base/api/matches" | ConvertTo-Json -Depth 6
```

Expected health and readiness bodies are `{ "status": "ok" }`. The match list should include the demo match after API startup.

## 6. Authentication and authorization

Use a unique test email for each signup run. Do not reuse a production account.

```powershell
$email = "e2e.$([guid]::NewGuid().ToString('N'))@example.com"
$password = "KrikBuzz-E2E-2026!"
$signupBody = @{
    email = $email
    password = $password
    name = "E2E Test Fan"
} | ConvertTo-Json

$login = Invoke-RestMethod -Method Post -Uri "$base/api/auth/signup" -ContentType "application/json" -Body $signupBody
$headers = @{ Authorization = "Bearer $($login.token)" }

Invoke-RestMethod -Uri "$base/api/auth/me" -Headers $headers
```

Also verify that a protected request without a Bearer token returns 401 and that public signup rejects a caller-supplied `role: admin` field with 400. Public signup must always create a fan account.

## 7. Predictions, leaderboard and chat

Use `GET /api/matches` to read the live `demo` match and submit only against the next unstarted over. The simulator advances every two seconds, so fetch the current `innings` and `predictionOver` immediately before submission. A stale over is correctly rejected; retry only after fetching fresh match state.

Prediction buckets are `0-5`, `6-10` and `11+`. Exact prediction = 10 points; adjacent bucket = 3 points; otherwise = 0. Points are reflected after the over is resolved. Inspect:

```powershell
Invoke-RestMethod "$base/api/matches/demo/leaderboard" | ConvertTo-Json -Depth 6
```

With a valid Gemini key/model and remaining provider quota, submit a safe message:

```powershell
$chatBody = @{ text = "Great match! What an exciting performance." } | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri "$base/api/matches/demo/chat" -Headers $headers -ContentType "application/json" -Body $chatBody
Invoke-RestMethod "$base/api/matches/demo/chat" | ConvertTo-Json -Depth 6
```

Moderation is fail-closed. Missing credentials, provider errors, timeouts, malformed outputs or exhausted quota prevent unmoderated content from being stored as approved chat.

## 8. Persistence and WebSocket recovery

Capture the chat and leaderboard before restart. Restart only the API process; do not stop MongoDB or Redis. Once the API is ready, repeat the GET requests and compare persisted message identifiers and leaderboard totals.

For a controlled WebSocket check, run:

```powershell
$env:LOAD_CLIENTS = "5"
$env:LOAD_DURATION_MS = "10000"
$env:LOAD_MAX_DELAY_MS = "1000"
yarn workspace @krikbuzz/api load:ws
```

The recorded run connected 5/5 clients for 10 seconds and received 25 events, with zero sequence gaps, duplicates or client errors. Event-age measurements were p50 3 ms, p95 4 ms and max 4 ms. These figures are specific to that local run; event age is not pure network transit latency.

## 9. Real-match feed and experience-mode checks

These checks require `CRICKET_API_ENABLED=true` and a valid server-side `CRICKET_API_KEY`. The provider's current-match feed is cached; the returned data may therefore be older than the provider's latest score.

1. Call `GET /api/cricket/live` and verify the response source, `lastUpdatedAt`, `stale`, cache TTL, quota information and normalized match fields.
2. Verify a live fixture, an upcoming fixture and a completed fixture are classified consistently with the provider's `matchEnded` and status fields.
3. Confirm that the completed-real-results section shows provider-returned teams, scores and result status where those fields are available. Calendar dates should not appear in the final UI.
4. Open a completed result and confirm that its accessible detail panel shows the result, venue, format and innings scores. Toggle it closed again and repeat with another result.
5. Switch between Live and Demo modes when a live fixture exists. Confirm the completed-results section remains visible in both modes and demo-generated data is never presented as a real match.
6. Confirm that a successful feed with zero completed records shows a readable empty state.
7. Simulate a provider refresh failure after a successful fetch. Confirm the API marks cached data stale and the client does not present an old live fixture as a fresh Live match; the labelled Demo experience should be used.
8. Verify that matches without verified delivery records keep real-match ball tracking and over predictions locked.

Do not enable paid Fantasy endpoints for this test unless the account plan, endpoint and per-call billing have been reviewed. Never manufacture ball events from score snapshots.

## 10. Captured execution summary - 23 December 2026

| Check                                      | Recorded status                                       |
| ------------------------------------------ | ----------------------------------------------------- |
| Dependency install                         | PASS - immutable lockfile install                     |
| Workspace type-check                       | PASS                                                  |
| API test suite                             | PASS - 43 passed, 0 failed                            |
| Production build                           | PASS                                                  |
| Formatting check                           | PASS after formatting                                 |
| Git whitespace check                       | PASS; LF/CRLF warnings only                           |
| Docker and API startup                     | PASS as reported by operator                          |
| Health/readiness and match/provider routes | PASS                                                  |
| Demo browser smoke check                   | PASS; automatic score progression observed            |
| Current CricketData feed                   | PASS; API response and 25 completed fixtures observed |
| Active real Live mode                      | Not exercised; no active fixture was available        |
| Completed-result accordion after PR #5     | Pending fresh browser evidence                        |
| Stale-cache mode fallback                  | Pending final-audit branch verification               |
| 50-client WebSocket diagnostic             | Not run                                               |
| Multi-process Redis fan-out                | Not run                                               |

Earlier integration evidence remains recorded in [Local Validation](LOCAL_VALIDATION.md), including authentication, prediction, leaderboard, moderation persistence, API restart persistence and a five-client WebSocket check.
