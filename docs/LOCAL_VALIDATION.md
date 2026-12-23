# Local validation report

**Latest verification date:** 2026-12-23  
**Environment:** Windows PowerShell, Node.js 26.15.1, Yarn 4.6.0, Docker Desktop 4.103.0 (Engine 29.10.2)  
**Repository:** `Sakshya2504/KrikBuzz_Live`, local working copy under `S:\Hackathon\KrikBuzz_Live`

This report preserves the initial 22 December integration evidence and appends the 23 December merged-main regression run. The 23 December checks apply to main through PR #5, not to the separate final-audit branch. Evidence is limited to the tested local configuration; it is not a production certification or a claim of production-scale capacity.

## Environment and startup

- Dependencies installed successfully with Yarn 4.6.0.
- TypeScript workspace type-check completed successfully.
- The API and Vite web application ran locally on ports 4000 and 5173.
- Docker Compose Redis and MongoDB services reached healthy status. Redis returned `PONG`; MongoDB replica-set status showed `PRIMARY`.
- The tested Compose mapping published Redis on host port `6380` (container port `6379`) and MongoDB on host port `27018` (container port `27018`). The root `.env` used matching URLs.
  The earlier session used a workstation-specific PATH workaround and an explicit `DOTENV_CONFIG_PATH`. The current API resolves the repository-root `.env` relative to its own module, so the normal root command `yarn dev` starts the API and web app without manually setting `DOTENV_CONFIG_PATH`. Preserve an existing `.env` file when setting up a fresh checkout:

```powershell
if (-not (Test-Path .env)) {
    Copy-Item .env.example .env
}
docker compose up -d --wait
yarn dev
```

Keep `.env` local and never commit API keys or other secrets.

## Initial integration results - 22 December 2026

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

## What remained unverified after the initial integration run

The following were not established by this local verification:

- Production deployment, production TLS, secrets management or public ingress.
- Sustained or production-scale load, more than five concurrent WebSocket clients, or multi-process Redis fan-out.
- A real active CricketData fixture in Live mode. The provider currentMatches score-snapshot integration is now implemented, but no live fixture was available during the 23 December browser session; the demo fallback was shown.
- Backup/restore and disaster-recovery procedures.
- A production build/deployment pipeline, CI/CD or automated security scanning.
- Independent end-to-end evaluation of AI commentary and Ask the Match.

See the 23 December final merged-main regression addendum below for the build and formatting checks that were subsequently completed. A larger controlled load test and multi-process Redis check remain outstanding.

## Final merged-main regression addendum - 2026-12-23

After PR #5 was merged, the operator updated the local working copy and ran the full regression suite. The results were:

| Check                      | Result                                             |
| -------------------------- | -------------------------------------------------- |
| `yarn install --immutable` | PASS                                               |
| `git diff --check`         | PASS; only LF/CRLF normalization warnings appeared |
| `yarn typecheck`           | PASS                                               |
| `yarn test`                | PASS - 43 passed, 0 failed                         |
| `yarn build`               | PASS                                               |
| `yarn format:check`        | PASS after running `yarn format`                   |

The operator also reported successful Docker startup and successful responses from `GET /api/health`, `GET /api/ready`, `GET /api/matches` and `GET /api/cricket/live`. The browser opened the demo scoreboard and the score advanced automatically. No active real live fixture was available; the UI remained in Demo fallback. The current provider feed returned completed records and 25 completed fixtures were visible in the browser.

This validates the merged-main baseline through PR #5. It does not validate the additional stale-feed and provider-display hardening in the separate final-audit branch. Those branch changes must pass the same checks and browser tests before the submission tag is created.

## Remaining checks

- Verify the completed-result accordion, keyboard behavior and mobile layout on the final revision.
- Re-run provider status and stale-cache scenarios, including stale cache with an old live fixture and no cache after provider failure.
- Run the default 50-client WebSocket diagnostic and a two-process Redis fan-out/reconnect test if the evaluator requires these claims.
- Test Ask the Match and generated commentary independently, including provider quota failures.
- Capture current screenshots and a short demo recording from the final revision.
- Do not claim production deployment, public demo availability or production capacity without evidence.
