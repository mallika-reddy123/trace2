# TRACE

**Trustworthy Recovery & Adaptive Candidate Evaluation**

TRACE is a local-first campus lost-and-found investigation workbench. Its central rule is simple: similarity is not proof. Each candidate comes with inspectable supporting evidence, contradictions, unknowns, and a recommended next step. Ownership clues stay server-side, verification is rate-limited, and a staff approval step is required before a handover can be completed.

## The Demo

The seeded scenario contains two nearly identical synthetic wallets. The red-striped decoy conflicts with a protected clue; a different wallet has stronger evidence. Open the Evidence room, compare both candidates, and follow the evidence graph. TRACE displays a heuristic score, never a probability or authorization decision.

The workspace also includes seeded books, a water bottle, an ID card, headphones, and a bag. All seeded records and benchmark labels are synthetic. Metrics are calculated from the current local fixture and are not estimates of real-world performance.

## Capabilities

- Lost and found reports persist in SQLite; images are limited to 2 MB and PNG, JPEG, or WebP.
- Photos are private by default. A reporter must opt in before a public listing can serve an uploaded photo.
- Optional server-side Gemini image analysis separates observed, inferred, and uncertain attributes. Without a key, local reporting and matching still work.
- Matching combines category, color, description, location, time, and protected-detail evidence. Hard category and impossible-time contradictions cannot be promoted to a claim.
- Ownership answers are stored as salted PBKDF2-HMAC-SHA256 verifiers. Failed attempts persist and are throttled at five per IP/report per 15-minute window.
- A verified answer only opens a pending claim. Staff approval and a second confirmation are required to complete recovery.
- The calibration lab compares TRACE with a keyword/category/time/location baseline on the same labeled pairs and reports top-1, Recall@3, precision, false-positive/negative rates, abstention, latency, and Gemini request count.
- The responsive investigation room visualizes the selected report, candidate, evidence graph, contradictions, and unknowns.

## Requirements

- Node.js 20.19+ or 22.12+
- Python 3.9+
- No Python packages are needed. See [requirements.txt](requirements.txt).
- Gemini is optional. It requires a Google AI Studio API key, network access, and available quota. The app does not require Firebase, Google Cloud billing, or API credentials for its core demo.

## Run Locally (Windows PowerShell)

From the project directory, install the frontend once:

```powershell
npm install
```

In the first terminal, start the API:

```powershell
npm run api
```

In a second terminal, start Vite:

```powershell
npm run dev
```

Open the local URL printed by Vite (normally `http://localhost:5173`). The API binds to `127.0.0.1:8000`; Vite proxies `/api` and `/uploads` to it. SQLite data and uploads are stored under `.data/`, which is ignored by Git. Set `TRACE_DATA_DIR` before starting the API to move that directory.

## Network Deployment and Staff Approval

Loopback development does not need a staff token. Any non-loopback bind requires `TRACE_STAFF_TOKEN`; without it, the API refuses to start. When configured, the recovery desk requires the matching bearer token for staff approval. The browser keeps this key in memory only and sends it only with the approval request. Generate a local value in PowerShell with `$env:TRACE_STAFF_TOKEN = [guid]::NewGuid().ToString("N")`. Never commit the value. The included Render blueprint builds and serves the frontend with the API; its `/tmp` SQLite data is ephemeral and resets when the instance is replaced.

## Optional Gemini Vision

Set the key only in the API server's environment, never in the browser. In PowerShell, start the API from the same terminal where the variable is set:

```powershell
$env:GEMINI_API_KEY = "your-key"
$env:GEMINI_MODEL = "gemini-2.5-flash"
npm run api
```

`.env.example` documents supported variables; the app reads process environment variables directly and does not load a `.env` file. Gemini failures fall back to local mode. Image analysis is performed once at report submission, not on every candidate comparison. `GEMINI_API_KEY` is never returned by the API.

## Tests and Build

```powershell
npm test
npm run build
```

The deterministic tests use temporary SQLite databases and do not call Gemini. They cover ranking, hard contradictions, privacy isolation, photo consent, rate limiting, API validation, and staff-approved recovery. No real-world accuracy claim is made from the small synthetic fixture.

## Agent and Google Service Scope

TRACE uses explicit, inspectable Python responsibilities rather than pretending to run autonomous agents: image analysis, candidate retrieval, evidence scoring, contradiction checks, verification, and recovery coordination are separate functions/API steps with execution logs. Google ADK is not installed or required in this environment, so this demo does not claim ADK orchestration. Gemini is integrated through a server-side REST request when configured. SQLite is the no-cost, offline persistence path; Firebase is not wired because it would add configuration and cloud-service assumptions that are unnecessary for this demo.

See [ARCHITECTURE.md](ARCHITECTURE.md) for the data flow, scoring, and boundaries.

## Security and Limitations

This is a hackathon demonstration, not a production lost-property system. The API binds to loopback by default; non-loopback binding requires a server-side staff token and staff approval checks that token. The shared token is not an individual identity system, and claimant/report creation is not authenticated. Do not use real sensitive personal data. Production deployment needs authenticated claimant/staff identities, authorization on every private operation, encrypted storage and transport, retention controls, abuse monitoring, and a reviewed image-processing pipeline.

Private details are isolated from public report responses, and private photos are not served unless explicitly shared. Local SQLite files are **not encrypted at rest**. Report locations/descriptions are public in this single-user demo. Gemini is an external processor when enabled; obtain consent and review applicable data policies before sending photos.

Matching uses deterministic lexical overlap and configured heuristic weights. It has no image embeddings or learned calibration. Gemini Object DNA is stored with private report metadata and is not treated as proof. Candidate search is linear over the local found-report set; pagination and production-scale indexing are not implemented.

## GitHub Submission

This checkout is already a Git repository on `main`. Before submission, verify the destination is public, has one branch, contains no `.env`, `.data`, `node_modules`, build output, or binaries, and remains under the event's size limit. The current `.gitignore` excludes local state and generated files. To publish this working tree to a repository you own, update the existing `origin`, stage the full project, and push `main`:

```powershell
git remote set-url origin https://github.com/<account>/<repository>.git
git add -A
git commit -m "Build TRACE recovery investigation demo"
git push -u origin main
```
