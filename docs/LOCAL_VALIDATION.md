# Local validation report

**Verification date:** 2026-12-22  
**Environment:** Windows PowerShell, Node.js 26.15.1, Yarn 4.6.0, Docker Desktop 4.103.0 (Engine 29.10.2)  
**Repository:** `Sakshya2504/KrikBuzz_Live`, local working copy under `S:\Hackathon\KrikBuzz_Live`

This report records the local checks completed during the development session. It is evidence of the tested local configuration only; it is not a production certification or a claim of production-scale capacity.

## Environment and startup

- Dependencies installed successfully with Yarn 4.6.0.
- TypeScript workspace type-check completed successfully.
- The API and Vite web application ran locally on ports 4000 and 5173.
- Docker Compose Redis and MongoDB services reached healthy status. Redis returned `PONG`; MongoDB replica-set status showed `PRIMARY`.
- The tested Compose mapping published Redis on host port `6380` (container port `6379`) and MongoDB on host port `27018` (container port `27018`). The root `.env` used matching URLs.
- On this Windows workstation, the API workspace needed the root env file path set explicitly before startup:

```powershell
$env:Path = "$env:APPDATA\npm;$env:Path"
$env:DOTENV_CONFIG_PATH = (Resolve-Path ".env").Path
yarn workspace @krikbuzz/api dev
```

The web app was started in a separate terminal with:

```powershell
$env:Path = "$env:APPDATA\npm;$env:Path"
yarn workspace @krikbuzz/web dev
```

The PATH adjustment is a workstation-specific workaround for a broken system Yarn shim; it is not required on every Windows installation. Keep `.env` local and never commit API keys or other secrets.

## Results

| Area                               | Result | Evidence / scope                                                                                                                                                                                                                                                       |
| ---------------------------------- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dependency installation            | Passed | `yarn install` completed successfully.                                                                                                                                                                                                                                 |
| Type checking                      | Passed | `yarn typecheck` exited successfully.                                                                                                                                                                                                                                  |
| API test suite                     | Passed | The API workspace test command completed successfully, as reported during the session. No test count was captured.                                                                                                                                                     |
| Cricket scoring                    | Passed | Scoring tests covered legal deliveries, wides, no-balls, dismissals, over formatting and run rate.                                                                                                                                                                     |
| Authentication and role protection | Passed | Signup, login and authenticated `/api/auth/me` worked; missing Bearer token returned 401; public signup with a caller-supplied admin role was rejected with 400.                                                                                                       |
| Fan prediction                     | Passed | A prediction was accepted for a dynamically detected next unstarted over.                                                                                                                                                                                              |
| Leaderboard                        | Passed | The leaderboard returned the test fan with 2 predictions, 6 points and 0 exact predictions at the captured check.                                                                                                                                                      |
| Gemini chat moderation             | Passed | With `GEMINI_MODEL=gemini-3.5-flash-lite`, a safe cricket chat message was approved, persisted and returned by the chat read endpoint. An earlier model request returned HTTP 429 on the Free tier; changing to the model above allowed the tested request to succeed. |
| Persistence across API restart     | Passed | The same persisted chat message ID remained after restarting only the API; leaderboard values remained 6 points and 2 predictions. MongoDB and Redis containers were left running.                                                                                     |
| WebSocket after API restart        | Passed | 5/5 clients connected for 10 seconds; 25 events received; 0 sequence gaps, 0 duplicates and 0 client errors. Reported event age: p50 3 ms, p95 4 ms, max 4 ms.                                                                                                         |
| Health and readiness               | Passed | `GET /api/health` and `GET /api/ready` both returned `{"status":"ok"}`; `GET /api/matches` returned the live demo match.                                                                                                                                               |
| Browser smoke checks               | Passed | The user reported that the homepage, scoreboard, automatic score progression, navigation and signup/login UI worked.                                                                                                                                                   |

### WebSocket measurement interpretation

The load script's latency value is event age, calculated from the ball event's `occurredAt` timestamp to the load client's clock. It is not a pure network transit or round-trip measurement. This run used five clients against one API endpoint and does not establish multi-instance Redis fan-out performance or production capacity.

### Gemini test scope

The safe-message moderation path was exercised end to end and persisted successfully. Ask the Match and generated commentary were not separately measured in the captured run. Gemini availability and quotas depend on the Google AI project and can change; HTTP 429 responses should be treated as provider quota/capacity failures, not as proof that the application code or model identifier is invalid.

## What remains unverified

The following were not established by this local verification:

- Production deployment, production TLS, secrets management or public ingress.
- Sustained or production-scale load, more than five concurrent WebSocket clients, or multi-process Redis fan-out.
- Integration with an external live cricket data provider. The current live demo scoreboard is simulator-generated.
- Backup/restore and disaster-recovery procedures.
- A production build/deployment pipeline, CI/CD or automated security scanning.
- Independent end-to-end evaluation of AI commentary and Ask the Match.

Run the build, formatting check and a larger controlled load test before release. Repeat the relevant tests after any source, dependency, infrastructure or environment change.

## Verification boundary after the final feature merges

This report records the local baseline run from 2026-12-22. It predates the final CricketData/live-first integration and the completed-real-results dashboard addition. The results above therefore must not be presented as a fresh validation of those later changes.

Before submission, update to the latest `main` and rerun `yarn typecheck`, `yarn test`, `yarn build` and `yarn format:check`. Also execute the provider-backed scenarios in [Test Plan](TEST_PLAN.md), including the completed-results section in both experience modes. Record the actual command output and date after the run; do not mark a check as passed based only on successful GitHub commits.
