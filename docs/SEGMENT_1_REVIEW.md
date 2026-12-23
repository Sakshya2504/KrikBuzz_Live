# Segment 1 review record

> Historical checkpoint: this file records the scope and review performed for Segment 1. The repository has since evolved through Segments 2–5. Current validation status is summarized at the end.

## Scope delivered

- Yarn workspace monorepo for the React client, Express API and shared contracts.
- Local MongoDB service with a persistent volume and loopback-only port binding.
- Validated API environment configuration and structured logging.
- Helmet, explicit CORS origins, JSON body limits, initial API rate limiting and centralized errors.
- Required health endpoint and initial API contract tests.
- Responsive client shell with a real API connectivity state, keyboard focus treatment and reduced-motion support.
- Architecture, contribution and security baseline documentation.

## Review passes

### Pass 1: Repository structure

Confirmed that each workspace has its own package manifest and TypeScript configuration. Root scripts build shared contracts before the API and web app. No workflow files or CI/CD configuration were added.

### Pass 2: API and security defaults

Reviewed middleware order, CORS origin allowlisting, proxy trust configuration, request size limits, rate-limit response shape, Helmet defaults, hidden framework fingerprint and non-sensitive public error messages. Local MongoDB is bound to loopback rather than all network interfaces.

### Pass 3: Contract consistency

Reviewed shared Zod schemas for match identifiers, innings, prediction buckets and ball event fields. Sequence numbers are positive integers. Delivery legality is explicit so wides and no-balls can be represented without advancing the legal-ball count.

### Pass 4: Client and accessibility

Reviewed mobile breakpoints, loading and offline API states, semantic landmarks, live status announcements, visible keyboard focus and reduced-motion handling. Decorative animation is hidden from assistive technology.

### Pass 5: Integration and operational setup

Reviewed workspace names, workspace dependency declaration, API proxy configuration, environment examples, local database configuration, ignore rules and documentation commands. No real credentials are stored in the repository.

## Deferred at the Segment 1 checkpoint

MongoDB connection lifecycle, persistent models, authentication, scoring, simulator, WebSocket delivery, predictions, moderation, Gemini integration, Redis, load testing and deployment were not part of the Segment 1 checkpoint. These capabilities were addressed in subsequent segments.

## Verification status

The Segment 1 review was source-level. Automated installation, build, type-check and test commands were not executed at that checkpoint.

## Current repository status

Segments 1–5 are now implemented in source and committed to \`main\`. This does not mean runtime validation is complete. See the root README and [Segment 5 review](SEGMENT_5_REVIEW.md) for the current outstanding validation list.

## Local verification addendum - 2026-12-22

The implementation was subsequently exercised in the local Windows development environment. Dependency installation and workspace type-check passed. The operator reported that the homepage, scoreboard, automatic demo-score progression, navigation and signup/login UI worked. Final API liveness and readiness checks both returned `{"status":"ok"}`. These are local checks after the later segments were integrated; they do not retroactively change the source-review-only status of the original Segment 1 checkpoint.
