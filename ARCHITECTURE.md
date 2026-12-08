# TRACE Architecture

## Render Request Path

```text
Browser
  -> Render web service (built React/Vite assets + Python HTTP API)
  -> API selects MongoDB when MONGODB_URI is configured
  -> Atlas collections: reports, private_details, claims, agent_runs, rate_limits, images
```

The API binds to Render's `PORT`. `TRACE_REQUIRE_MONGODB=true` makes startup fail rather than silently using ephemeral SQLite when MongoDB is absent. Local development and deterministic tests use SQLite by default. The `MONGODB_URI` is read only from the server process environment.

## Storage Responsibilities

- `reports` contain public report fields plus a photo-sharing flag.
- `private_details` isolate distinctive clues, question text, salted answer verifier, and Object DNA.
- `claims` track verification and handover state.
- `agent_runs` store privacy-safe execution summaries.
- `rate_limits` track failed verification windows.
- `images` hold bounded binary image data; API routes serve it only when the corresponding report opted into photo sharing.

The Mongo adapter creates indexes and uses Atlas persistence. The SQLite adapter mirrors the same operations for local development. The API serializer excludes private fields, but the service has no user authentication or authorization: anyone reaching it can access the public demo endpoints and invoke state-changing workflows.

## Matching and Recovery

The candidate ranker combines category, color, description, location, time, and protected-detail evidence. Scores are heuristic, bounded values, not probabilities. Hard category and impossible temporal contradictions are capped below the review threshold. A successful answer creates a pending claim; the API workflow requires an approval flag before completion, but there is no authenticated staff identity check. That workflow must not be trusted for real property handovers.

Gemini is optional and called server-side only for uploaded photos. Parsed Object DNA is type-checked and bounded. Without a Gemini key, local fallback remains available.

## Demo Deployment Boundary

The Render Blueprint builds the frontend and serves it with the API on the same origin. It requires `MONGODB_URI`, defaults to synthetic demo records, and exposes `/api/health` with the selected storage mode. MongoDB storage provides persistence, not access control. This deployment is for synthetic demonstration data only. Do not use real personal information until authentication, ownership checks, staff roles, retention controls, and a security review exist.
