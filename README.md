# TRACE

TRACE is a lost-and-found investigation demo with a React/Vite interface and a Python API. It supports MongoDB Atlas for hosted persistence and SQLite for local development and tests. The same Python process serves the built frontend and API on Render.

Matching scores are heuristic evidence summaries, not probabilities, identity proof, or authorization to release property. Reports, claims, uploads, and the demo workflow do **not** have user authentication or staff authorization. Deploy only as a synthetic-data demo; do not enter real personal information.

## Deploy on Render

The [render.yaml](render.yaml) Blueprint builds the frontend, installs the MongoDB driver, requires `MONGODB_URI`, and starts the Python API on Render's injected `PORT`.

1. Rotate the MongoDB Atlas database user's password if its connection string has ever been pasted into chat, a commit, or a public page. Do not reuse the exposed password.
2. In Atlas, create a database user with read/write access only to the `trace` database. In **Network Access**, allow the Render service's outbound IPs. For a temporary synthetic demo only, `0.0.0.0/0` can be used if Render's egress IP cannot be allowlisted; it permits connections from any IP, so use a strong new password and remove that rule after the demo. Do not use this shortcut for real personal data.
3. Ensure the source, including `backend/storage.py` and this `render.yaml`, is pushed to the GitHub repository.
4. In Render, choose **New → Blueprint**, connect the repository, and select this Blueprint. When prompted, enter the newly rotated Atlas connection string for `MONGODB_URI`. Enter it in Render's secret field only; never put it in source, `.env.example`, a `VITE_` variable, or a commit. Keep `MONGODB_DATABASE=trace` and `TRACE_REQUIRE_MONGODB=true`.
5. Deploy. In the Render logs, confirm the service starts successfully. Open `https://<your-service>.onrender.com/api/health`; the response should include `"storage":"mongodb"`. Open the root URL to check the UI, then submit a synthetic report and confirm it persists after a service restart.

Render may sleep an inactive free service, so the first request can take time. If MongoDB connection fails, check the URI, the rotated database user's password, Atlas Network Access, and Render logs. Do not paste the connection string into support chat or logs.

## Local Development

```powershell
npm ci
npm test
npm run build
npm run api
```

Run the Vite frontend separately with `npm run dev`. Without `MONGODB_URI`, the API uses local SQLite under `.data/`. To test MongoDB locally, set `MONGODB_URI` in the API terminal's environment; do not commit it. The ignored `.env.example` is documentation only; the app reads process environment variables directly.

Gemini image analysis is optional. Configure `GEMINI_API_KEY` on the server only after reviewing external image processing and consent. The core demo works without it.

## Verification

`npm test` runs deterministic tests using temporary SQLite databases and a mocked MongoDB adapter; it does not prove that a live Atlas cluster or Render deployment is configured correctly. `npm run build` checks TypeScript and creates `dist/`.

## Security and Limitations

This is a public demonstration service, not a production campus system. It currently has no authentication, authorization, roles, or per-user ownership checks. Anyone who can reach the deployment can use its report and workflow endpoints. `TRACE_ENABLE_DEMO=true` seeds synthetic records; it does not secure the service. Keep the demo synthetic and temporary.

MongoDB stores report, private-detail, claim, agent, rate-limit, and image records. Private fields are excluded from public report serializers, and photos are served only after explicit sharing consent. These controls do not replace authentication or access control. Before using real records, implement identity/role authorization, private database/network policies, backups and retention, incident response, institutional privacy review, and a security assessment. Human approval in this demo is a workflow state, not verified staff identity.
