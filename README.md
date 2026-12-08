# TRACE

TRACE is a campus lost-and-found pilot. It uses Supabase email/password authentication, a Python API, Supabase Postgres, and a private Supabase Storage bucket. It is not an emergency service and its matching scores are heuristic evidence summaries, not identity proof or authorization to release property.

## Security boundaries

- Every application API route except `/api/health` requires a Supabase access token. The API validates its signature, issuer, audience, expiry, and approved email domain.
- Report ownership is tied to the verified Supabase user ID. Only the owner or a staff account can open a private challenge or investigation for a lost report.
- `staff_users` is server-controlled. Staff membership is granted manually by an administrator; only staff can approve or complete a handover.
- Private clues and answer verifiers are never returned by report endpoints. Photo objects live in a private bucket; the API issues short-lived signed links only to the owner, staff, or authenticated users when the reporter explicitly shared the photo.
- Database tables have row-level security enabled and no client roles granted. The backend connects with a server-only database credential.
- Demo seeding and synthetic evaluation are disabled by default. The existing local `.data/` database is ignored and must never be copied into a real deployment.

## Supabase setup

1. Create a Supabase project and configure Auth email/password sign-in. Keep email confirmation enabled, set a password minimum of at least 12 characters, and configure password recovery.
2. Use an asymmetric JWT signing key supported by the Supabase JWKS endpoint (for example RS256 or ES256).
3. Configure the Auth Site URL and allowed redirect URL to the eventual Render HTTPS origin.
4. Create a **private** Storage bucket named `report-photos`, with a 2 MB limit and allowed MIME types `image/png`, `image/jpeg`, and `image/webp`. Do not add public access policies; uploads and signed URLs are issued by the backend.
5. Copy the Supabase Postgres connection string for the Render service. Use SSL. A Supabase pooler connection is appropriate for a long-running Render service when a direct connection is not reachable.
6. Configure `TRACE_ALLOWED_EMAIL_DOMAINS` and `VITE_ALLOWED_EMAIL_DOMAINS` to the same comma-separated, verified campus email domains (for example `university.edu`). The API fails closed when the server-side allowlist is empty.

## Render deployment

The [render.yaml](render.yaml) Blueprint builds the frontend and serves it from the authenticated API on the same origin. This avoids a separate browser/API origin and avoids CORS configuration.

1. Put this workspace in a private GitHub repository and connect that repository to Render.
2. Create the Render service from the Blueprint. Set the prompted secret values:
   - `DATABASE_URL`: Supabase Postgres connection string.
   - `SUPABASE_URL`: project URL.
   - `SUPABASE_SERVICE_ROLE_KEY`: server-only Supabase service role key. Never put it in a `VITE_` variable or browser code.
   - `TRACE_ALLOWED_EMAIL_DOMAINS`: approved campus email domains.
   - `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`: public Supabase client configuration used at frontend build time.
   - `VITE_ALLOWED_EMAIL_DOMAINS`: same domain list as the backend.
3. Confirm `TRACE_ENABLE_DEMO=false` in Render. Set Auth email templates and redirect URLs to the deployed HTTPS origin.
4. After the first successful startup creates the `staff_users` table, invite each staff member in Supabase Auth. Grant staff rights in the Supabase SQL Editor using that account's Auth user UUID:

   ```sql
   INSERT INTO public.staff_users (user_id, created_at)
   VALUES ('<auth-user-uuid>', now()::text)
   ON CONFLICT (user_id) DO NOTHING;
   ```

   Remove staff access with `DELETE FROM public.staff_users WHERE user_id = '<auth-user-uuid>';`.

5. Before accepting reports, configure Supabase database backups, Storage retention, Auth email delivery, and the institution's incident/contact process. Verify health, account registration and recovery, role restrictions, image access, and backup restoration in a non-production project.

The service refuses to start if database, Supabase server credentials, email-domain allowlist, or the built frontend are missing. No credentials are committed here. See [.env.example](.env.example) for variable names.

## Local checks

```powershell
npm install
npm test
npm run build
```

Tests use temporary SQLite databases and mocked identity/storage services; they do not prove that a live Supabase project or Render deployment is configured correctly. For local sign-in and API testing, supply the Supabase and database environment variables in the respective PowerShell process before starting Vite and the API.

The browser message **“Authentication is not configured”** means the frontend build did not receive its two public Supabase settings. In the workspace root, create a local `.env.local` file (it is ignored by Git) with values from Supabase **Project Settings → API**:

```dotenv
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_ANON_KEY=your-public-anon-key
VITE_ALLOWED_EMAIL_DOMAINS=university.edu
```

Replace the example domain with the approved campus domain, then stop and restart `npm run dev`. These `VITE_` values are compiled into the browser build; they are public client configuration, not server secrets. Never place `SUPABASE_SERVICE_ROLE_KEY` or `DATABASE_URL` in `.env.local` as a `VITE_` variable. For Render, set the three frontend values in the service environment and redeploy so the frontend is rebuilt with them. A real Supabase project and its server-side credentials are required; there is no authentication bypass or demo fallback.

## Operational limits and review

This code adds the technical baseline for a supervised pilot, not a certification of production safety. Before real personal information is accepted, the campus must review its privacy notice, consent, data-retention/deletion rules, access reviews, incident response, backup/restore, and applicable legal obligations. Disable Gemini until the institution has approved external image processing; its API key belongs only on the server. Matching is not calibrated on real cases and must never make the handover decision. Supabase, Render, email, and backup configuration must be tested with institution-owned accounts before launch.
