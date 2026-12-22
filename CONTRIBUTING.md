# Contributing to KrikBuzz Live

## Working principles

- Keep business logic on the server. The browser is never authoritative for roles, scores, prediction outcomes or moderation decisions.
- Validate untrusted input at HTTP and WebSocket boundaries.
- Prefer small modules with clear responsibilities over large route files.
- Add comments when they explain why a non-obvious decision exists. Avoid comments that merely restate the code.
- Never commit credentials, tokens, private user data or production exports.
- Keep accessibility, keyboard navigation and reduced-motion preferences in scope while building UI.
- Do not add a CI or CD workflow without an explicit project decision.

## Change quality

Before marking a segment complete, review correctness, security, maintainability, integration and user experience. Run relevant local checks when a runtime is available, and record anything that could not be run.

## Commits

Group related work into meaningful commits. Do not create a commit for every small file change.
