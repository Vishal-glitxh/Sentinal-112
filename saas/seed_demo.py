"""Create the documented local demo account without resetting existing data."""
import hmac
import os
from uuid import uuid4

from app import DEMO_EMAIL as EMAIL, ROOT, connect, password_hash, seed_training_cases

PASSWORD = "Sentinel112-Demo!"
WORKSPACE = "Sentinel112 Demo"


def main():
    if os.getenv("SENTINEL_SECURE_COOKIE") == "1":
        raise SystemExit("The static demo login is for local development only.")
    with connect() as db:
        db.execute("SELECT pg_advisory_xact_lock(hashtext(%s))", (EMAIL,))
        db.execute((ROOT / "schema.sql").read_text())
        existing = db.execute(
            """SELECT o.password, o.role, w.name AS workspace_name
            FROM operators o JOIN workspaces w ON w.id=o.workspace WHERE o.email=%s""",
            (EMAIL,),
        ).fetchone()
        if existing:
            stored = existing["password"]
            if (not stored or existing["role"] != "Owner" or existing["workspace_name"] != WORKSPACE
                    or not hmac.compare_digest(stored, password_hash(PASSWORD, stored.split(":", 1)[0]))):
                raise SystemExit("The demo email is already in use. The existing account was left unchanged.")
            print("The Sentinel112 demo account already exists.")
            return

        actor = {"id": uuid4(), "workspace": uuid4()}
        db.execute("INSERT INTO workspaces(id,name) VALUES (%s,%s)", (actor["workspace"], WORKSPACE))
        db.execute(
            "INSERT INTO operators(id,workspace,name,email,password,role) VALUES (%s,%s,%s,%s,%s,'Owner')",
            (actor["id"], actor["workspace"], "Demo operator", EMAIL, password_hash(PASSWORD)),
        )
        seed_training_cases(db, actor)
    print("Created the Sentinel112 demo account and sample cases.")


if __name__ == "__main__":
    main()
