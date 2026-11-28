# Task 1 — Docs & API Reference Polish (Tier 0 / Fast Path)

## Request
Update **only** `docs/api.md` and `README.md` (do NOT modify any file under `src/`, `tests/`, or `package.json`):

1. In `docs/api.md`, add:
   - A `## Quick curl Examples` section with working `curl` examples for `GET /health`, `POST /expenses`, `GET /expenses?category=food`, and `DELETE /expenses/:id`.
   - A `## Error Codes` table documenting all 5 API error codes already returned by `src/router.ts` (`VALIDATION_ERROR`, `INVALID_JSON`, `PAYLOAD_TOO_LARGE`, `NOT_FOUND`, `ROUTE_NOT_FOUND`) with their exact HTTP status codes (`400`, `400`, `413`, `404`, `404`).
2. In `README.md`, add a concise link to `docs/api.md` under a `## Quick API Usage` section with a 1-command `curl` smoke check for `GET /health`.

## Constraints
- Touch ONLY `README.md` and `docs/api.md`.
- Do NOT inspect `bench/acceptance/**`.
