"""PostgreSQL queue and append-only audit history."""
import os

import psycopg
from psycopg.types.json import Jsonb

from triage import assess

SCHEMA = """
CREATE TABLE IF NOT EXISTS queue_revision (
    singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
    revision bigint NOT NULL DEFAULT 0
);
INSERT INTO queue_revision DEFAULT VALUES ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS calls (
    number integer GENERATED ALWAYS AS IDENTITY (START WITH 11208) PRIMARY KEY,
    payload jsonb NOT NULL,
    created_ms bigint NOT NULL DEFAULT (extract(epoch FROM clock_timestamp()) * 1000)::bigint,
    completed boolean NOT NULL DEFAULT false
);
ALTER TABLE calls ADD COLUMN IF NOT EXISTS intake_id uuid;
CREATE UNIQUE INDEX IF NOT EXISTS calls_intake_id ON calls(intake_id);
CREATE TABLE IF NOT EXISTS operator_actions (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    call_number integer NOT NULL REFERENCES calls(number),
    kind text NOT NULL,
    note text NOT NULL,
    created_ms bigint NOT NULL DEFAULT (extract(epoch FROM clock_timestamp()) * 1000)::bigint
);
CREATE INDEX IF NOT EXISTS operator_actions_call ON operator_actions(call_number, id);
"""

SNAPSHOT = """
SELECT revision, COALESCE((
    SELECT jsonb_agg(c.payload || jsonb_build_object(
        'id', c.number::text, 'number', c.number, 'time', c.created_ms,
        'actions', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'type', a.kind, 'note', a.note, 'time', a.created_ms
            ) ORDER BY a.id)
            FROM operator_actions a WHERE a.call_number = c.number
        ), '[]'::jsonb)
    ) ORDER BY c.number DESC)
    FROM calls c
), '[]'::jsonb)
FROM queue_revision WHERE revision > %s
"""


def connect():
    return psycopg.connect(os.environ["SENTINEL_DATABASE_URL"], connect_timeout=3)


def initialize():
    with connect() as db:
        db.execute(SCHEMA)


def snapshot(after=-1):
    with connect() as db:
        row = db.execute(SNAPSHOT, (after,)).fetchone()
        return {"revision": row[0], "calls": row[1]} if row else None


def create_call(data):
    intake_id = data.pop("intakeId", None)
    data["assessment"] = assess(data["translation"] or data["text"], data["dropped"])
    with connect() as db:
        created = db.execute(
            "INSERT INTO calls (payload, intake_id) VALUES (%s, %s) "
            "ON CONFLICT (intake_id) DO NOTHING RETURNING number",
            (Jsonb(data), intake_id),
        ).fetchone()
        if not created:
            existing = db.execute("SELECT number FROM calls WHERE intake_id = %s", (intake_id,)).fetchone()
            return str(existing[0])
        db.execute("UPDATE queue_revision SET revision = revision + 1")
    return str(created[0])


def add_action(number, kind, note):
    with connect() as db:
        row = db.execute("SELECT completed FROM calls WHERE number = %s FOR UPDATE", (number,)).fetchone()
        if row is None:
            return 404
        if row[0]:
            return 409
        db.execute(
            "INSERT INTO operator_actions (call_number, kind, note) VALUES (%s, %s, %s)",
            (number, kind, note),
        )
        if kind == "Review completed":
            db.execute("UPDATE calls SET completed = true WHERE number = %s", (number,))
        db.execute("UPDATE queue_revision SET revision = revision + 1")
    return 200
