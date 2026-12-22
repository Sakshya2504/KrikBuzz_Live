# Segment 4 implementation review

> Historical checkpoint: Segment 4 introduced the web match centre and Gemini match intelligence. Segment 5 subsequently added Redis fan-out and shared rate limits.

## Scope completed

- Replaced the temporary landing shell with a responsive React match centre connected to match, ball, chat, commentary and leaderboard APIs.
- Added live scoreboard updates, a 3D animated cricket-ball accent, a cycle-aware current-over tracker, a recent delivery feed, innings-aware score reset and WebSocket reconnect from the last applied sequence.
- Added fan sign-in and sign-up, fan-role-gated prediction submission, moderated chat, leaderboard display and a Gemini Ask the Match interface.
- Added a persisted match-insight model and a commentary endpoint.
- Added server-side Gemini commentary for wickets, boundaries and completed overs. Generation runs after the delivery transaction and cannot block the committed ball event.
- Added an authenticated, rate-limited Ask the Match endpoint. Its prompt contains the current match summary and recent persisted deliveries, and its structured answer is validated before returning.
- Added tests for commentary trigger rules, non-negative demo cycle validation and strict WebSocket replay serialization, plus an API test for unauthenticated Ask the Match access.
- Updated architecture, security and setup documentation.

## Design decisions

- Gemini credentials remain exclusively in the API environment.
- Commentary is generated only on noteworthy deliveries to avoid a model call for every simulator tick.
- Commentary is persisted with its source sequence so the UI can reconnect and reload it.
- Ask the Match uses a bounded server-side snapshot rather than trusting facts supplied by the browser.
- The React client keeps the short-lived Bearer token in memory; a page refresh requires a new sign-in.
- The visual design uses CSS motion and layered effects without adding a third-party animation runtime. Reduced-motion preferences are respected.

## Source-level review checklist

1. Authentication, API request bodies and model outputs are validated at their respective boundaries.
2. Gemini keys are referenced only in server-side code; no key is sent to the web client.
3. Commentary is scheduled after MongoDB commit and catches its own failures.
4. Ask the Match is authenticated, rate-limited, bounded and uses persisted match context.
5. WebSocket reconnection resumes from the last sequence accepted by the client, and duplicate ball messages are ignored.

## Verification status at the Segment 4 checkpoint

The repository execution environment was not available through the GitHub connector. Installation, build, type-check, tests, Gemini integration, browser rendering, mobile layout, index creation and WebSocket reconnection had not been run at that checkpoint.

## Current project status

Segment 5 has since added Redis pub/sub, shared Redis rate limits, readiness integration, operator load-test tooling and updated operations documentation. These additions are committed, but the overall project still requires runtime verification. See [Segment 5 review](SEGMENT_5_REVIEW.md).


## Local verification addendum - 2026-12-22

The operator confirmed that Gemini chat moderation worked after setting `GEMINI_MODEL=gemini-3.5-flash-lite` in the local API environment. A safe cricket message was approved, returned by the chat API and visible in persisted chat history. An earlier request using the prior model returned HTTP 429 on the Google AI Free tier; after changing to the model with available quota, the tested moderation request succeeded. Ask the Match and generated commentary were not separately measured in the captured integration run. See [Local Validation](LOCAL_VALIDATION.md).
