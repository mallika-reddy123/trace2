"""Storage adapters for local SQLite and hosted MongoDB deployments."""

from contextlib import contextmanager
import json
import os
from pathlib import Path
import sqlite3

_mongo_client = None
_mongo_uri = None


def _client(uri):
    global _mongo_client, _mongo_uri
    if _mongo_client is None or _mongo_uri != uri:
        from pymongo import MongoClient

        if _mongo_client is not None:
            _mongo_client.close()
        _mongo_client = MongoClient(
            uri,
            appname="TRACE",
            connectTimeoutMS=8000,
            serverSelectionTimeoutMS=8000,
        )
        _mongo_client.admin.command("ping")
        _mongo_uri = uri
    return _mongo_client


@contextmanager
def open_store(db_path, upload_dir, mongo_uri="", mongo_database="trace"):
    if mongo_uri:
        client = _client(mongo_uri)
        yield MongoStore(client[mongo_database])
        return

    Path(db_path).parent.mkdir(parents=True, exist_ok=True)
    Path(upload_dir).mkdir(parents=True, exist_ok=True)
    connection = sqlite3.connect(db_path, timeout=10)
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA foreign_keys = ON")
    try:
        with connection:
            yield SQLiteStore(connection, Path(upload_dir))
    finally:
        connection.close()


class SQLiteStore:
    def __init__(self, connection, upload_dir):
        self.connection = connection
        self.upload_dir = upload_dir

    def commit(self):
        self.connection.commit()

    def initialize(self):
        self.connection.executescript("""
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
        columns = {row[1] for row in self.connection.execute("PRAGMA table_info(reports)")}
        if "image_public" not in columns:
            self.connection.execute("ALTER TABLE reports ADD COLUMN image_public INTEGER NOT NULL DEFAULT 0")

    def count_demo(self):
        return self.connection.execute("SELECT COUNT(*) FROM reports WHERE demo=1").fetchone()[0]

    def put_report(self, report):
        self.connection.execute(
            "INSERT INTO reports (id,kind,category,color,description,location,occurred_at,image_url,image_public,demo,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
            (report["id"], report["kind"], report["category"], report["color"], report["description"], report["location"], report["occurred_at"], report.get("image_url"), int(report.get("image_public", False)), int(report.get("demo", False)), report["created_at"]),
        )

    def report_record(self, report_id):
        row = self.connection.execute("SELECT * FROM reports WHERE id=?", (report_id,)).fetchone()
        return dict(row) if row else None

    def list_reports(self, kind=None):
        if kind in ("lost", "found"):
            rows = self.connection.execute("SELECT * FROM reports WHERE kind=? ORDER BY created_at DESC", (kind,))
        else:
            rows = self.connection.execute("SELECT * FROM reports ORDER BY created_at DESC")
        return [dict(row) for row in rows]

    def put_private(self, report_id, details):
        self.connection.execute(
            "INSERT INTO private_details VALUES (?,?,?,?,?)",
            (report_id, details.get("distinctive", ""), details.get("question", ""), details.get("answer_hash", ""), json.dumps(details.get("dna", {}))),
        )

    def private_details(self, report_id):
        row = self.connection.execute("SELECT * FROM private_details WHERE report_id=?", (report_id,)).fetchone()
        if not row:
            return {}
        return {"distinctive": row["distinctive"], "question": row["question"], "answerHash": row["answer_hash"], "dna": json.loads(row["dna_json"] or "{}")}

    def add_agent(self, agent, status, summary, created_at):
        self.connection.execute("INSERT INTO agent_runs(agent,status,summary,created_at) VALUES (?,?,?,?)", (agent, status, summary, created_at))
        self.connection.execute("DELETE FROM agent_runs WHERE id NOT IN (SELECT id FROM agent_runs ORDER BY id DESC LIMIT 200)")

    def list_agents(self, limit=12):
        rows = self.connection.execute("SELECT agent,status,summary,created_at FROM agent_runs ORDER BY id DESC LIMIT ?", (limit,))
        return [dict(row) for row in rows]

    def list_claims(self):
        rows = self.connection.execute("SELECT id,lost_id,found_id,status,created_at FROM claims ORDER BY created_at DESC")
        return [dict(row) for row in rows]

    def public_image_exists(self, image_url):
        return self.connection.execute("SELECT 1 FROM reports WHERE image_url=? AND image_public=1", (image_url,)).fetchone() is not None

    def save_image(self, name, content, content_type):
        (self.upload_dir / name).write_bytes(content)

    def load_image(self, name):
        path = self.upload_dir / name
        if not path.is_file() or path.resolve().parent != self.upload_dir.resolve():
            return None
        import mimetypes

        return path.read_bytes(), mimetypes.guess_type(path.name)[0] or "application/octet-stream"

    def rate_limit(self, token):
        row = self.connection.execute("SELECT attempts,window_start FROM rate_limits WHERE token=?", (token,)).fetchone()
        return dict(row) if row else None

    def set_rate_limit(self, token, attempts, window_start):
        self.connection.execute("INSERT OR REPLACE INTO rate_limits VALUES (?,?,?)", (token, attempts, window_start))

    def put_claim(self, claim):
        self.connection.execute("INSERT INTO claims VALUES (?,?,?,?,?)", (claim["id"], claim["lost_id"], claim["found_id"], claim["status"], claim["created_at"]))

    def claim(self, claim_id):
        row = self.connection.execute("SELECT * FROM claims WHERE id=?", (claim_id,)).fetchone()
        return dict(row) if row else None

    def update_claim(self, claim_id, status):
        self.connection.execute("UPDATE claims SET status=? WHERE id=?", (status, claim_id))


class MongoStore:
    def __init__(self, database):
        self.database = database

    def commit(self):
        return None

    def initialize(self):
        self.database.reports.create_index("id", unique=True)
        self.database.reports.create_index([("kind", 1), ("created_at", -1)])
        self.database.private_details.create_index("report_id", unique=True)
        self.database.claims.create_index("id", unique=True)
        self.database.agent_runs.create_index("created_at", name="agent_created_at")
        self.database.rate_limits.create_index("token", unique=True)

    def count_demo(self):
        return self.database.reports.count_documents({"demo": True})

    def put_report(self, report):
        self.database.reports.replace_one({"id": report["id"]}, report, upsert=True)

    def report_record(self, report_id):
        return self.database.reports.find_one({"id": report_id}, {"_id": False})

    def list_reports(self, kind=None):
        query = {"kind": kind} if kind in ("lost", "found") else {}
        return list(self.database.reports.find(query, {"_id": False}).sort("created_at", -1))

    def put_private(self, report_id, details):
        document = {"report_id": report_id, **details}
        self.database.private_details.replace_one({"report_id": report_id}, document, upsert=True)

    def private_details(self, report_id):
        row = self.database.private_details.find_one({"report_id": report_id}, {"_id": False})
        if not row:
            return {}
        return {"distinctive": row.get("distinctive", ""), "question": row.get("question", ""), "answerHash": row.get("answer_hash", ""), "dna": row.get("dna", {})}

    def add_agent(self, agent, status, summary, created_at):
        self.database.agent_runs.insert_one({"agent": agent, "status": status, "summary": summary, "created_at": created_at})
        excess = list(self.database.agent_runs.find({}, {"_id": True}).sort("created_at", -1).skip(200))
        if excess:
            self.database.agent_runs.delete_many({"_id": {"$in": [item["_id"] for item in excess]}})

    def list_agents(self, limit=12):
        projection = {"_id": False, "agent": True, "status": True, "summary": True, "created_at": True}
        return list(self.database.agent_runs.find({}, projection).sort("created_at", -1).limit(limit))

    def list_claims(self):
        projection = {"_id": False, "id": True, "lost_id": True, "found_id": True, "status": True, "created_at": True}
        return list(self.database.claims.find({}, projection).sort("created_at", -1))

    def public_image_exists(self, image_url):
        return self.database.reports.find_one({"image_url": image_url, "image_public": True}, {"_id": True}) is not None

    def save_image(self, name, content, content_type):
        from bson.binary import Binary

        self.database.images.replace_one({"_id": name}, {"content": Binary(content), "content_type": content_type}, upsert=True)

    def load_image(self, name):
        row = self.database.images.find_one({"_id": name}, {"_id": False})
        return (bytes(row["content"]), row["content_type"]) if row else None

    def rate_limit(self, token):
        row = self.database.rate_limits.find_one({"token": token}, {"_id": False})
        return {"attempts": row["attempts"], "window_start": row["window_start"]} if row else None

    def set_rate_limit(self, token, attempts, window_start):
        self.database.rate_limits.replace_one({"token": token}, {"token": token, "attempts": attempts, "window_start": window_start}, upsert=True)

    def put_claim(self, claim):
        self.database.claims.insert_one(claim)

    def claim(self, claim_id):
        return self.database.claims.find_one({"id": claim_id}, {"_id": False})

    def update_claim(self, claim_id, status):
        self.database.claims.update_one({"id": claim_id}, {"$set": {"status": status}})