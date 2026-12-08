"""Local-first TRACE API. Python standard library only; private clues stay in SQLite."""

import base64
import hashlib
import hmac
import ipaddress
import json
import mimetypes
import os
from pathlib import Path
import re
import secrets
import sqlite3
import threading
import time
from time import perf_counter
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.error import URLError
from urllib.parse import parse_qs, unquote, urlparse
from urllib.request import Request, urlopen
import uuid

from backend.engine import baseline_rank, rank_candidate

ROOT = Path(__file__).resolve().parents[1]
DATA_DIR = Path(os.environ.get("TRACE_DATA_DIR", ROOT / ".data"))
UPLOAD_DIR = DATA_DIR / "uploads"
DB_PATH = DATA_DIR / "trace.sqlite3"
DIST_DIR = ROOT / "dist"
MAX_BODY = 3 * 1024 * 1024
MAX_IMAGE = 2 * 1024 * 1024
DB_LOCK = threading.RLock()
GEMINI_CALLS = 0


class RateLimitError(ValueError):
    """An ownership challenge exceeded its allowed attempt window."""


def connect():
    connection = sqlite3.connect(DB_PATH, timeout=10)
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA foreign_keys = ON")
    return connection


@contextmanager
def database():
    connection = connect()
    try:
        with connection:
            yield connection
    finally:
        connection.close()


def iso_now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def configured_address():
    host = os.environ.get("TRACE_HOST", "127.0.0.1").strip()
    try:
        loopback = ipaddress.ip_address(host).is_loopback
    except ValueError:
        loopback = host.casefold() == "localhost"
    if not loopback and not os.environ.get("TRACE_STAFF_TOKEN", "").strip():
        raise RuntimeError("TRACE_STAFF_TOKEN is required when binding beyond loopback.")
    return host, int(os.environ.get("TRACE_PORT", os.environ.get("PORT", "8000")))


def _answer_hash(value):
    salt = secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac("sha256", (value or "").strip().casefold().encode(), salt.encode(), 200_000).hex()
    return f"{salt}${digest}"


def _answer_matches(value, stored):
    try:
        salt, expected = stored.split("$", 1)
    except ValueError:
        return False
    actual = hashlib.pbkdf2_hmac("sha256", (value or "").strip().casefold().encode(), salt.encode(), 200_000).hex()
    return hmac.compare_digest(actual, expected)


def init_db():
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    with DB_LOCK, database() as db:
        db.executescript("""
            CREATE TABLE IF NOT EXISTS reports (
                id TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK(kind IN ('lost','found')),
                category TEXT NOT NULL, color TEXT NOT NULL, description TEXT NOT NULL,
                location TEXT NOT NULL, occurred_at TEXT NOT NULL, image_url TEXT,
                image_public INTEGER NOT NULL DEFAULT 0,
                demo INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS private_details (
                report_id TEXT PRIMARY KEY REFERENCES reports(id) ON DELETE CASCADE,
                distinctive TEXT NOT NULL DEFAULT '', question TEXT NOT NULL DEFAULT '',
                answer_hash TEXT NOT NULL DEFAULT '', dna_json TEXT NOT NULL DEFAULT '{}'
            );
            CREATE TABLE IF NOT EXISTS claims (
                id TEXT PRIMARY KEY, lost_id TEXT NOT NULL, found_id TEXT NOT NULL,
                status TEXT NOT NULL, created_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS agent_runs (
                id INTEGER PRIMARY KEY AUTOINCREMENT, agent TEXT NOT NULL,
                status TEXT NOT NULL, summary TEXT NOT NULL, created_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS rate_limits (
                token TEXT PRIMARY KEY, attempts INTEGER NOT NULL, window_start REAL NOT NULL
            );
        """)
        report_columns = {row[1] for row in db.execute("PRAGMA table_info(reports)")}
        if "image_public" not in report_columns:
            db.execute("ALTER TABLE reports ADD COLUMN image_public INTEGER NOT NULL DEFAULT 0")
        if db.execute("SELECT COUNT(*) FROM reports WHERE demo=1").fetchone()[0] == 0:
            seed_demo(db)


def seed_demo(db):
    """A deterministic synthetic scenario: two similar wallets, one true match."""
    now = datetime.now(timezone.utc)
    seed = [
        ("demo-lost-wallet", "lost", "wallet", "forest green", "Small canvas wallet with brass snap and stitched edge", "North library", -22, "teal lining with tiny moon print", "What pattern is on the inside lining?", "teal moons"),
        ("demo-found-decoy", "found", "wallet", "forest green", "Small canvas wallet with brass snap and stitched edge", "North library", -18, "red striped lining", "", ""),
        ("demo-found-match", "found", "wallet", "forest green", "Small canvas wallet with brass snap and stitched edge", "North library", -20, "teal lining with tiny moon print", "", ""),
        ("demo-found-headphones", "found", "headphones", "black", "Over-ear headphones in a hard case", "Science building", -15, "silver star sticker on case", "", ""),
        ("demo-lost-book", "lost", "book", "blue", "Blue hardcover field notebook with a folded corner", "West quad", -36, "pressed fern between pages", "What is tucked between the pages?", "pressed fern"),
        ("demo-found-book", "found", "book", "blue", "Blue hardcover field notebook with folded corner", "West quad", -34, "pressed fern between pages", "", ""),
        ("demo-lost-bottle", "lost", "water bottle", "yellow", "Tall steel bottle with a black lid", "Art studio", -46, "small compass sticker", "What sticker is near the base?", "compass sticker"),
        ("demo-lost-id", "lost", "id card", "white", "Student ID card in a clear sleeve", "Main hall", -12, "small blue wave drawn on the back", "What is drawn on the back?", "blue wave"),
        ("demo-found-id", "found", "id card", "white", "Student ID card in a clear sleeve", "Main hall", -11, "small blue wave drawn on the back", "", ""),
        ("demo-lost-bag", "lost", "bag", "black", "Black canvas shoulder bag with a yellow patch", "East auditorium", -30, "inside pocket has red stitching", "What color is the stitching inside?", "red stitching"),
        ("demo-found-bag", "found", "bag", "black", "Black canvas shoulder bag with a yellow patch", "East auditorium", -29, "inside pocket has red stitching", "", ""),
    ]
    for (rid, kind, category, color, description, location, hours, distinctive, question, answer) in seed:
        when = (now.replace(microsecond=0) + timedelta(hours=hours)).isoformat()
        db.execute("INSERT INTO reports (id,kind,category,color,description,location,occurred_at,image_url,image_public,demo,created_at) VALUES (?,?,?,?,?,?,?,NULL,0,1,?)", (rid, kind, category, color, description, location, when, iso_now()))
        db.execute("INSERT INTO private_details VALUES (?,?,?,?,?)", (rid, distinctive, question, _answer_hash(answer), json.dumps({"category": category, "color": color, "shape": "compact" if category == "wallet" else "standard", "texture": "woven" if category == "wallet" else "smooth", "observed": [category, color], "inferred": [], "uncertain": ["material"]})))
    for name, summary in [("Supervisor", "Queued the wallet and notebook investigations"), ("Candidate retrieval", "Prefiltered 6 plausible found reports"), ("Evidence analyst", "Built evidence for the leading wallet candidates"), ("Contradiction detective", "Flagged a protected-detail conflict on the near-match")]:
        db.execute("INSERT INTO agent_runs(agent,status,summary,created_at) VALUES (?,?,?,?)", (name, "complete", summary, iso_now()))


def row_public(row):
    return {"id": row["id"], "kind": row["kind"], "category": row["category"], "color": row["color"], "description": row["description"], "location": row["location"], "occurredAt": row["occurred_at"], "imageUrl": row["image_url"] if row["image_public"] else None, "demo": bool(row["demo"]), "createdAt": row["created_at"]}


def report_private(db, report_id):
    row = db.execute("SELECT * FROM private_details WHERE report_id=?", (report_id,)).fetchone()
    if not row:
        return {}
    return {"distinctive": row["distinctive"], "question": row["question"], "answerHash": row["answer_hash"], "dna": json.loads(row["dna_json"] or "{}")}


def reports(db, kind=None):
    query = "SELECT * FROM reports"
    args = ()
    if kind in ("lost", "found"):
        query += " WHERE kind=?"
        args = (kind,)
    query += " ORDER BY created_at DESC"
    return [row_public(row) for row in db.execute(query, args)]


def get_report(db, report_id):
    row = db.execute("SELECT * FROM reports WHERE id=?", (report_id,)).fetchone()
    return row_public(row) if row else None


def record_agent(db, agent, status, summary):
    db.execute("INSERT INTO agent_runs(agent,status,summary,created_at) VALUES (?,?,?,?)", (agent, status, summary, iso_now()))
    db.execute("DELETE FROM agent_runs WHERE id NOT IN (SELECT id FROM agent_runs ORDER BY id DESC LIMIT 200)")


def investigate(db, lost_id):
    lost = get_report(db, lost_id)
    if not lost or lost["kind"] != "lost":
        raise ValueError("Lost report not found")
    lost_private = report_private(db, lost_id)
    candidates = []
    for found in reports(db, "found"):
        result = rank_candidate(lost, found, lost_private, report_private(db, found["id"]))
        candidates.append({**found, **result})
    candidates.sort(key=lambda item: (-item["score"], item["id"]))
    record_agent(db, "Supervisor", "complete", "Orchestrated a report investigation")
    record_agent(db, "Candidate retrieval", "complete", f"Ranked {len(candidates)} found reports")
    record_agent(db, "Evidence analyst", "complete", "Calculated inspectable evidence for candidate pairs")
    conflicts = sum(bool(candidate["contradictory"]) for candidate in candidates)
    record_agent(db, "Contradiction detective", "complete", f"Flagged contradictions on {conflicts} candidate(s)")
    threshold = 48
    return {"lost": lost, "candidates": candidates, "abstained": not candidates or candidates[0]["score"] < threshold, "threshold": threshold, "scoreNote": "Heuristic compatibility score, not a probability.", "suggested": candidates[0] if candidates and candidates[0]["score"] >= threshold else None}


def validate_dna(value):
    if not isinstance(value, dict):
        raise ValueError("Gemini Object DNA must be a JSON object.")

    def text(key, limit=80):
        item = value.get(key)
        return item.strip()[:limit] if isinstance(item, str) else None

    def words(key):
        items = value.get(key)
        if not isinstance(items, list):
            return []
        return [item.strip()[:100] for item in items[:12] if isinstance(item, str) and item.strip()]

    return {
        "category": text("category") or "uncertain",
        "colors": words("colors"),
        "shape": text("shape"),
        "texture": text("texture"),
        "material": text("material"),
        "brand": text("brand"),
        "patterns": words("patterns"),
        "observed": words("observed"),
        "inferred": words("inferred"),
        "uncertain": words("uncertain"),
    }


def analyze_image(image_bytes, mime, description):
    """Use Gemini only when configured; validate JSON and safely fall back locally."""
    global GEMINI_CALLS
    fallback = {"category": "item", "color": "uncertain", "shape": "uncertain", "texture": "uncertain", "material": "uncertain", "brand": None, "patterns": [], "observed": [], "inferred": [], "uncertain": ["category", "color", "material", "brand"]}
    key = os.environ.get("GEMINI_API_KEY", "").strip()
    if not key:
        fallback["mode"] = "local-fallback"
        return fallback
    model = os.environ.get("GEMINI_MODEL", "gemini-2.5-flash")
    prompt = "Analyze only visible object attributes. Return JSON with category, colors, shape, texture, material, brand, patterns, observed, inferred, uncertain. Never infer distinctive hidden ownership clues or serial numbers. Separate observed, inferred and uncertain. User description: " + description[:500]
    body = {"contents": [{"parts": [{"text": prompt}, {"inline_data": {"mime_type": mime, "data": base64.b64encode(image_bytes).decode("ascii")}}]}], "generationConfig": {"responseMimeType": "application/json"}}
    req = Request(f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={key}", data=json.dumps(body).encode(), headers={"Content-Type": "application/json"}, method="POST")
    GEMINI_CALLS += 1
    try:
        with urlopen(req, timeout=12) as response:
            result = json.loads(response.read(256 * 1024))
        raw = result["candidates"][0]["content"]["parts"][0]["text"]
        parsed = json.loads(raw)
        allowed = validate_dna(parsed)
        allowed["mode"] = "gemini"
        return allowed
    except (KeyError, ValueError, URLError, TimeoutError, OSError):
        fallback["mode"] = "local-fallback"
        return fallback


def metrics(db):
    started = perf_counter()
    pairs = []
    cases = [("demo-lost-wallet", "demo-found-match"), ("demo-lost-book", "demo-found-book"), ("demo-lost-bottle", None), ("demo-lost-id", "demo-found-id"), ("demo-lost-bag", "demo-found-bag")]
    found_items = [
        row_public(row)
        for row in db.execute(
            "SELECT * FROM reports WHERE kind='found' AND demo=1 ORDER BY created_at DESC"
        )
    ]
    for case_index, (lost_id, expected_id) in enumerate(cases, start=1):
        lost = get_report(db, lost_id)
        if lost:
            for candidate_index, found in enumerate(found_items, start=1):
                detailed = rank_candidate(lost, found, report_private(db, lost_id), report_private(db, found["id"]))
                baseline = baseline_rank(lost, found)
                pairs.append({"label": f"{lost['category']} L{case_index} → {found['category']} F{candidate_index}", "expected": found["id"] == expected_id if expected_id else False, "trace": detailed["score"], "baseline": baseline, "abstained": detailed["score"] < 48, "case": lost_id})
    positives = [p for p in pairs if p["expected"]]
    negatives = [p for p in pairs if not p["expected"]]
    trace_fp = sum(p["trace"] >= 48 for p in negatives)
    trace_fn = sum(p["trace"] < 48 for p in positives)
    top1_hits = 0
    recall3_hits = 0
    for lost_id, expected_id in cases:
        if not expected_id:
            continue
        ranked = sorted((pair for pair in pairs if pair["case"] == lost_id), key=lambda pair: (-pair["trace"], pair["label"]))
        top1_hits += bool(ranked and ranked[0]["expected"])
        recall3_hits += any(pair["expected"] for pair in ranked[:3])
    baseline_fp = sum(p["baseline"] >= 48 for p in negatives)
    latency_ms = round((perf_counter() - started) * 1000, 2)
    for pair in pairs:
        pair.pop("case", None)
    positive_cases = sum(bool(expected_id) for _, expected_id in cases)
    return {"dataset": "Synthetic labeled demonstration pairs", "sampleCount": len(pairs), "top1": round(top1_hits / max(1, positive_cases) * 100), "recallAt3": round(recall3_hits / max(1, positive_cases) * 100), "precision": round((len(positives) - trace_fn) / max(1, len(positives) - trace_fn + trace_fp) * 100), "falsePositiveRate": round(trace_fp / max(1, len(negatives)) * 100), "falseNegativeRate": round(trace_fn / max(1, len(positives)) * 100), "abstentionRate": round(sum(p["abstained"] for p in pairs) / max(1, len(pairs)) * 100), "latencyMs": latency_ms, "geminiRequests": GEMINI_CALLS, "pairs": pairs, "baselineFalsePositives": baseline_fp, "traceFalsePositives": trace_fp, "note": "Small synthetic fixture; measured locally, not a real-world accuracy claim."}


def _read_image(data_url):
    if data_url is None or data_url == "":
        return None, None
    if not isinstance(data_url, str):
        raise ValueError("Image upload must be a data URL string.")
    match = re.fullmatch(r"data:(image/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=\r\n]+)", data_url)
    if not match:
        raise ValueError("Upload a PNG, JPEG, or WebP image.")
    mime, encoded = match.groups()
    try:
        content = base64.b64decode(encoded, validate=True)
    except ValueError as exc:
        raise ValueError("The uploaded image is invalid.") from exc
    if not content or len(content) > MAX_IMAGE:
        raise ValueError("Images must be smaller than 2 MB.")
    signatures = {"image/png": content.startswith(b"\x89PNG\r\n\x1a\n"), "image/jpeg": content.startswith(b"\xff\xd8\xff"), "image/webp": content.startswith(b"RIFF") and content[8:12] == b"WEBP"}
    if not signatures[mime]:
        raise ValueError("Image content does not match its file type.")
    return mime, content


class Handler(BaseHTTPRequestHandler):
    server_version = "TRACE/1.0"

    def log_message(self, _fmt, *args):
        del _fmt
        # Do not log request bodies, clues, answers, or query parameters.
        print(f"{self.address_string()} {self.command} {self.path.split('?')[0]} {args[1] if len(args) > 1 else ''}")

    def send_json(self, status, value):
        payload = json.dumps(value, separators=(",", ":")).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(payload)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
        self.end_headers()
        self.wfile.write(payload)

    def body_json(self):
        if self.headers.get_content_type() != "application/json":
            raise ValueError("Content-Type must be application/json.")
        try:
            size = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            raise ValueError("Invalid request size")
        if size <= 0 or size > MAX_BODY:
            raise ValueError("Request must be smaller than 3 MB")
        try:
            data = json.loads(self.rfile.read(size))
        except RecursionError as exc:
            raise ValueError("JSON request body is too deeply nested.") from exc
        if not isinstance(data, dict):
            raise ValueError("Expected a JSON object")
        return data

    def do_GET(self):
        parsed = urlparse(self.path)
        if parsed.path.startswith("/uploads/"):
            name = Path(parsed.path.removeprefix("/uploads/")).name
            target = UPLOAD_DIR / name
            if target.is_file() and target.resolve().parent == UPLOAD_DIR.resolve():
                with DB_LOCK, database() as db:
                    public_image = db.execute("SELECT 1 FROM reports WHERE image_url=? AND image_public=1", (f"/uploads/{name}",)).fetchone()
                if not public_image:
                    self.send_json(404, {"error": "Not found"})
                    return
                content = target.read_bytes()
                self.send_response(200)
                self.send_header("Content-Type", mimetypes.guess_type(target.name)[0] or "application/octet-stream")
                self.send_header("X-Content-Type-Options", "nosniff")
                self.send_header("X-Frame-Options", "DENY")
                self.send_header("Referrer-Policy", "no-referrer")
                self.send_header("Content-Length", str(len(content)))
                self.end_headers()
                self.wfile.write(content)
                return
            self.send_json(404, {"error": "Not found"})
            return
        if parsed.path != "/api" and not parsed.path.startswith("/api/"):
            self.serve_static(parsed.path)
            return
        with DB_LOCK, database() as db:
            if parsed.path == "/api/health":
                value = {"ok": True, "mode": "gemini" if os.environ.get("GEMINI_API_KEY") else "local-demo"}
            elif parsed.path == "/api/reports":
                kind = parse_qs(parsed.query).get("kind", [None])[0]
                value = {"reports": reports(db, kind)}
            elif parsed.path == "/api/dashboard":
                all_reports = reports(db)
                lost_items = [r for r in all_reports if r["kind"] == "lost"]
                active_claims = [dict(row) for row in db.execute("SELECT id,lost_id,found_id,status,created_at FROM claims ORDER BY created_at DESC")]
                value = {"reports": all_reports, "claims": active_claims, "agents": [dict(row) for row in db.execute("SELECT agent,status,summary,created_at FROM agent_runs ORDER BY id DESC LIMIT 12")], "counts": {"lost": sum(r["kind"] == "lost" for r in all_reports), "found": sum(r["kind"] == "found" for r in all_reports), "recovered": sum(c["status"] == "recovered" for c in active_claims)}, "featuredLostId": "demo-lost-wallet" if any(r["id"] == "demo-lost-wallet" for r in lost_items) else (lost_items[0]["id"] if lost_items else None)}
            elif parsed.path == "/api/matches":
                lost_id = parse_qs(parsed.query).get("lost_id", [""])[0]
                value = investigate(db, lost_id)
            elif parsed.path == "/api/challenge":
                lost_id = parse_qs(parsed.query).get("lost_id", [""])[0]
                report = get_report(db, lost_id)
                if not report or report["kind"] != "lost":
                    self.send_json(404, {"error": "Lost report not found"})
                    return
                value = {"question": report_private(db, lost_id).get("question", "")}
            elif parsed.path == "/api/metrics":
                value = metrics(db)
            elif parsed.path == "/api/config":
                value = {"mode": "gemini" if os.environ.get("GEMINI_API_KEY") else "local-demo", "model": os.environ.get("GEMINI_MODEL", "gemini-2.5-flash"), "privacy": "Private details are isolated in SQLite and never returned by report endpoints.", "staffApprovalMode": "token-required" if os.environ.get("TRACE_STAFF_TOKEN") else "loopback-only"}
            else:
                self.send_json(404, {"error": "Not found"})
                return
        self.send_json(200, value)

    def serve_static(self, pathname):
        root = DIST_DIR.resolve()
        target = (root / unquote(pathname).lstrip("/")).resolve()
        try:
            target.relative_to(root)
        except ValueError:
            self.send_json(404, {"error": "Not found"})
            return
        if target.is_dir():
            target = target / "index.html"
        if not target.is_file():
            target = root / "index.html"
        if not target.is_file():
            self.send_json(404, {"error": "Frontend build not found"})
            return
        content = target.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", mimetypes.guess_type(target.name)[0] or "application/octet-stream")
        self.send_header("Content-Length", str(len(content)))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
        self.send_header("Content-Security-Policy", "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; script-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'")
        self.send_header("Cache-Control", "no-cache" if target.name == "index.html" else "public, max-age=31536000, immutable")
        self.end_headers()
        self.wfile.write(content)

    def do_POST(self):
        try:
            data = self.body_json()
            with DB_LOCK, database() as db:
                if self.path == "/api/reports":
                    result = self.create_report(db, data)
                    self.send_json(201, result)
                    return
                if self.path == "/api/claims":
                    self.send_json(201, self.create_claim(db, data))
                    return
                match = re.fullmatch(r"/api/claims/([a-f0-9-]+)/(approve|confirm)", self.path)
                if match:
                    if match.group(2) == "approve" and not self.authorized_staff():
                        self.send_json(403, {"error": "Staff authorization is required to approve this handover."})
                        return
                    self.send_json(200, self.update_claim(db, match.group(1), match.group(2), data))
                    return
            self.send_json(404, {"error": "Not found"})
        except RateLimitError as exc:
            self.send_json(429, {"error": str(exc)})
        except ValueError as exc:
            self.send_json(400, {"error": str(exc)})
        except (sqlite3.Error, OSError, KeyError) as exc:
            print(f"TRACE request failed: {type(exc).__name__}")
            self.send_json(500, {"error": "Request could not be completed. Please try again."})

    def create_report(self, db, data):
        kind = data.get("kind")
        raw_fields = [data.get(key, "") for key in ("category", "description", "location", "color")]
        if not isinstance(kind, str) or not all(isinstance(value, str) for value in raw_fields):
            raise ValueError("Report fields must be text.")
        category, description, location, color = (value.strip() for value in raw_fields)
        category = category.lower()
        color = color.lower()
        if kind not in ("lost", "found") or not category or len(category) > 50:
            raise ValueError("Choose a valid report type and category.")
        if not description or len(description) > 500 or not location or len(location) > 120 or len(color) > 40:
            raise ValueError("Add a description (max 500 characters), color, and location (max 120 characters).")
        raw_when = data.get("occurredAt", iso_now())
        if not isinstance(raw_when, str):
            raise ValueError("Provide a valid date and time.")
        when = raw_when[:40]
        try:
            datetime.fromisoformat(when.replace("Z", "+00:00"))
        except ValueError as exc:
            raise ValueError("Provide a valid date and time.") from exc
        details = data.get("privateDetails") or {}
        if not isinstance(details, dict):
            raise ValueError("Private details must be an object.")
        private_values = [details.get(key, "") for key in ("distinctive", "question", "answer")]
        if not all(isinstance(value, str) for value in private_values):
            raise ValueError("Private ownership fields must be text.")
        distinctive, question, answer = (value.strip() for value in private_values)
        distinctive = distinctive[:300]
        question = question[:200]
        answer = answer[:200]
        if kind == "lost" and (len(distinctive) < 3 or len(question) < 8 or len(answer) < 2):
            raise ValueError("Lost reports need a private identifying detail, question, and answer.")
        mime, image = _read_image(data.get("imageData"))
        share_image = data.get("shareImage", False)
        if not isinstance(share_image, bool):
            raise ValueError("Image-sharing consent must be true or false.")
        image_url = None
        dna = {"category": category, "colors": [color] if color else [], "observed": [category, color] if color else [category], "inferred": [], "uncertain": ["material", "brand"]}
        if image:
            image_url = "/uploads/" + uuid.uuid4().hex + {"image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp"}[mime]
            (UPLOAD_DIR / Path(image_url).name).write_bytes(image)
            dna = analyze_image(image, mime, description)
        rid = str(uuid.uuid4())
        db.execute("INSERT INTO reports (id,kind,category,color,description,location,occurred_at,image_url,image_public,demo,created_at) VALUES (?,?,?,?,?,?,?,?,?,0,?)", (rid, kind, category, color, description, location, when, image_url, int(bool(image and share_image)), iso_now()))
        db.execute("INSERT INTO private_details VALUES (?,?,?,?,?)", (rid, distinctive, question, _answer_hash(answer), json.dumps(dna)))
        db.execute("INSERT INTO agent_runs(agent,status,summary,created_at) VALUES (?,?,?,?)", ("Vision agent", "complete" if image else "skipped", "Extracted object attributes" if image else "No photo provided; visual extraction skipped", iso_now()))
        return {"report": get_report(db, rid), "dna": dna, "privacy": "Ownership clues and verification answers are not included in this response."}

    def create_claim(self, db, data):
        lost_id, found_id, answer = (data.get(key, "") for key in ("lostId", "foundId", "answer"))
        if not all(isinstance(value, str) for value in (lost_id, found_id, answer)):
            raise ValueError("Claim fields must be text.")
        answer = answer.strip()
        lost, found = get_report(db, lost_id), get_report(db, found_id)
        if not lost or lost["kind"] != "lost" or not found or found["kind"] != "found":
            raise ValueError("Choose a valid lost report and found item.")
        token = hashlib.sha256((self.client_address[0] + lost_id).encode()).hexdigest()
        now = time.time()
        row = db.execute("SELECT attempts,window_start FROM rate_limits WHERE token=?", (token,)).fetchone()
        if row and now - row["window_start"] < 900 and row["attempts"] >= 5:
            raise RateLimitError("Too many verification attempts. Try again in 15 minutes.")
        detail = report_private(db, lost_id)
        if not detail.get("answerHash") or not _answer_matches(answer, detail["answerHash"]):
            attempts = row["attempts"] + 1 if row and now - row["window_start"] < 900 else 1
            db.execute("INSERT OR REPLACE INTO rate_limits VALUES (?,?,?)", (token, attempts, row["window_start"] if row and now - row["window_start"] < 900 else now))
            self.add_agent(db, "Verification agent", "blocked", "Ownership response did not match")
            db.commit()
            raise ValueError("That answer does not match. No private details were revealed.")
        result = rank_candidate(lost, found, detail, report_private(db, found_id))
        if result["score"] < 48 or any(item["severity"] == "hard" for item in result["contradictory"]):
            raise ValueError("This candidate needs further review before an ownership claim can be opened.")
        claim_id = str(uuid.uuid4())
        db.execute("INSERT INTO claims VALUES (?,?,?,?,?)", (claim_id, lost_id, found_id, "pending_human_review", iso_now()))
        self.add_agent(db, "Verification agent", "complete", "Private answer validated; item remains locked for human review")
        self.add_agent(db, "Recovery coordinator", "queued", "Waiting for authorized human approval")
        return {"claim": {"id": claim_id, "lostId": lost_id, "foundId": found_id, "status": "pending_human_review"}, "verified": True, "humanApprovalRequired": True, "message": "Ownership detail verified. A staff member must approve the handover."}

    def add_agent(self, db, name, status, summary):
        db.execute("INSERT INTO agent_runs(agent,status,summary,created_at) VALUES (?,?,?,?)", (name, status, summary, iso_now()))

    def authorized_staff(self):
        staff_token = os.environ.get("TRACE_STAFF_TOKEN", "").strip()
        if staff_token:
            provided = self.headers.get("Authorization", "")
            return hmac.compare_digest(provided, f"Bearer {staff_token}")
        try:
            return (
                ipaddress.ip_address(self.client_address[0]).is_loopback
                and ipaddress.ip_address(self.server.server_address[0]).is_loopback
            )
        except ValueError:
            return False

    def update_claim(self, db, claim_id, action, data):
        claim = db.execute("SELECT * FROM claims WHERE id=?", (claim_id,)).fetchone()
        if not claim:
            raise ValueError("Recovery record not found.")
        if action == "approve":
            if data.get("humanApproval") is not True:
                raise ValueError("An authorized human must approve this handover.")
            if claim["status"] != "pending_human_review":
                raise ValueError("This recovery is not awaiting review.")
            status = "ready_for_handover"
            self.add_agent(db, "Recovery coordinator", "complete", "Human approved a staffed handover")
        else:
            if claim["status"] != "ready_for_handover":
                raise ValueError("A staff-approved handover is required first.")
            status = "recovered"
            self.add_agent(db, "Recovery coordinator", "complete", "Both parties confirmed the item was returned")
        db.execute("UPDATE claims SET status=? WHERE id=?", (status, claim_id))
        return {"claim": {"id": claim_id, "lostId": claim["lost_id"], "foundId": claim["found_id"], "status": status}}


def main():
    init_db()
    address = configured_address()
    server = ThreadingHTTPServer(address, Handler)
    print(f"TRACE API ready at http://{address[0]}:{address[1]} ({'Gemini enabled' if os.environ.get('GEMINI_API_KEY') else 'local demo'})")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nTRACE API stopping")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()