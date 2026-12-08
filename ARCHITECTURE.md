# TRACE Architecture

## Request Path

```text
React/Vite browser
  -> Vite same-origin proxy
  -> Python standard-library HTTP API
  -> SQLite public reports + isolated private details + claim/run records
  -> optional Gemini image analysis during report submission
```

The server binds to loopback by default. SQLite and uploads live in `.data/`. Public report serializers explicitly omit private clues, answer verifiers, and DNA. Uploaded image routes check the report's sharing-consent flag before serving bytes.

## Investigation Responsibilities

| Responsibility          | Implementation                            | Output                                                  |
| ----------------------- | ----------------------------------------- | ------------------------------------------------------- |
| Supervisor              | `/api/matches` orchestration              | Ranked candidates and abstention state                  |
| Vision                  | `analyze_image` at report submission      | Structured Object DNA or local fallback                 |
| Candidate retrieval     | `investigate`                             | Found reports ranked for one lost report                |
| Evidence analyst        | `rank_candidate`                          | Bounded heuristic score and supporting/missing evidence |
| Contradiction detective | `rank_candidate` contradiction checks     | Category, time, color, and protected-detail conflicts   |
| Verification            | `/api/challenge` and `/api/claims`        | Question prompt and private answer validation           |
| Recovery coordinator    | claim `approve` and `confirm` transitions | Pending review, approved handover, recovered            |

These are deterministic functions and explicit API stages, not independent LLM agents. Agent/run summaries are persisted without ownership answers. ADK is not part of this implementation.

## Matching and Evaluation

`backend/engine.py` produces a 0-100 compatibility score from category (22), color (up to 12), description overlap (up to 24), location (13), temporal compatibility (up to 12), and protected detail (27), with penalties for conflicts. Scores are heuristic and are not calibrated probabilities. Hard category and loss-after-discovery contradictions cap the candidate below the 48-point review threshold. A claim additionally requires a successful private answer and later human approval.

The lab builds the lost/found pairs from the current seeded fixture, runs both the TRACE scorer and a keyword/category/time/location baseline, and computes metrics from their actual ranks and labels. These numbers measure only the synthetic fixture. Latency is local scoring time for that fixture; Gemini request count is process-local and increases only when configured image analysis is attempted.

## Data Separation

- `reports`: public descriptions, category, color, location, timestamps, and photo-consent state.
- `private_details`: distinctive clues, question, salted PBKDF2 answer verifier, and DNA JSON.
- `claims`: status only; public responses do not include answer data.
- `agent_runs`: concise status summaries; never log submitted answers or private clues.
- `rate_limits`: hashed IP/report keys and attempt windows.

## Deployment Boundary

Loopback demo mode permits local staff approval. Any non-loopback bind requires `TRACE_STAFF_TOKEN`, and approval requests must include its bearer value; the token is never returned by configuration endpoints or written to agent logs. This is a shared-key gate, not individual staff identity. Claimant/report creation remains unauthenticated, and SQLite has no encrypted-at-rest or lifecycle controls. A real campus deployment still needs identity, role-based authorization, CSRF review, durable storage, retention policy, and security monitoring.
