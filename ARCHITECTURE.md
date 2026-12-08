# TRACE Architecture

## Production pilot request path

```text
Browser
  -> Supabase Auth email/password session
  -> same-origin Render service (React build + Python API)
  -> API validates Supabase JWT with the project's JWKS
  -> Supabase Postgres (server-only connection; RLS enabled, client roles revoked)
  -> private Supabase Storage bucket (server-side service role)
```

The browser receives only the Supabase public client key. It sends its short-lived access token as a bearer token to the API. The backend validates token signature, issuer, audience, expiry, and email-domain allowlist before reading application data. Staff membership is looked up in the server-only `staff_users` table; editable user metadata is not an authorization source.

## Data ownership and access

- `reports.owner_user_id` binds each lost or found report to the authenticated user who submitted it. Report descriptions are visible to signed-in campus users; private clue text and verifier hashes are stored separately and never serialized.
- Only the lost-report owner or staff may request its ownership challenge or candidate investigation. Claim creation requires the same owner and a compatible found report.
- `claims.owner_user_id` scopes claimant-visible recovery status. Staff can review all claims and are the only accounts permitted to approve or complete a handover.
- `agent_runs.user_id` scopes activity summaries; summaries must not contain answers or private clues.
- `staff_users` is populated by an administrator in Supabase SQL Editor. Do not grant the browser roles access to this table.
- Public photo access requires explicit report consent. The bucket remains private; the API issues time-limited signed URLs only to permitted viewers.

The backend creates the application tables on startup, enables Postgres row-level security, and revokes direct `anon`/`authenticated` table access. The API uses a server-side Postgres connection, so client traffic must never receive its credentials. The local SQLite database is only retained as a test adapter; production startup requires `DATABASE_URL` and never seeds demo records.

## Authentication

Supabase Auth handles passwords, email confirmation, session refresh, and password recovery. The frontend uses `@supabase/supabase-js`; the Python API verifies asymmetric Supabase tokens with PyJWT and the Supabase JWKS endpoint. Only configured email domains are accepted. Email confirmation must stay enabled in the Supabase project.

Staff verification is server-side: `staff_users.user_id` is matched against the verified JWT subject. A request body flag or `user_metadata` value cannot grant staff access. The Render API keeps the Supabase service role key and database URL out of the browser.

## Storage and deployment

The one-service Render Blueprint builds Vite and serves `dist/` from the Python API so UI and API share an origin. Postgres and images are persisted in Supabase; the API signs Storage URLs for one hour. Create the bucket as private with the documented size/type limits. Configure backups and retention independently in Supabase.

Required deployment configuration is listed in `.env.example` and documented in `README.md`. `TRACE_ENABLE_DEMO` defaults off; synthetic metrics are unavailable in the live UI. The `/api/health` route is an unauthenticated liveness check only, not a database or dependency readiness guarantee.

## Workflow boundaries

Evidence scores are deterministic heuristics, not probabilities or decisions. A verified private answer opens a pending claim; an authorized staff account must approve it and record completion. Gemini image analysis is optional, external processing, and should remain disabled unless the institution approves its use and consent flow.

## Pilot limitations

This architecture is a technical baseline for a supervised pilot, not a production security certification. Institutional privacy/legal review, email delivery, rate-limit/abuse monitoring, backup restoration, storage deletion/retention, support, and incident response remain operational requirements. The small synthetic fixture does not establish accuracy on real reports.
