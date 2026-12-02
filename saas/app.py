"""Sentinel112 multi-workspace operator service."""
import asyncio
from contextlib import asynccontextmanager
import hashlib
import hmac
import os
from pathlib import Path
import re
import secrets
from typing import Literal
from uuid import UUID, uuid4

from fastapi import FastAPI, File, Form, HTTPException, Request, Response, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
import psycopg
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb
from pydantic import BaseModel, Field

from audio import transcribe

ROOT = Path(__file__).resolve().parent
COOKIE = "sentinel_session"
DEMO_EMAIL = "demo@sentinel112.test"
MAX_MULTIPART_BYTES = 12 * 1024 * 1024 + 256 * 1024


def connect():
    return psycopg.connect(os.environ["SENTINEL_SAAS_DATABASE_URL"], row_factory=dict_row, connect_timeout=4)


@asynccontextmanager
async def startup(_):
    with connect() as db:
        db.execute((ROOT / "schema.sql").read_text())
    yield


app = FastAPI(title="Sentinel112 Workspace", lifespan=startup)


@app.middleware("http")
async def request_policy(request, call_next):
    if request.method == "POST":
        origin = request.headers.get("origin")
        if origin and origin.rstrip("/") != str(request.base_url).rstrip("/"):
            return JSONResponse({"detail": "Request origin is not allowed."}, 403)
    if request.url.path == "/api/transcribe":
        size = request.headers.get("content-length", "")
        if size.isdecimal() and int(size) > MAX_MULTIPART_BYTES:
            return JSONResponse({"detail": "Choose an audio file no larger than 12 MB."}, 413)
    response = await call_next(request)
    if request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    response.headers["X-Content-Type-Options"] = "nosniff"
    return response


@app.exception_handler(RequestValidationError)
async def invalid_input(_request, _error):
    return JSONResponse({"detail": "Check the entered fields and try again."}, 422)


@app.exception_handler(psycopg.OperationalError)
async def database_unavailable(_request, _error):
    return JSONResponse({"detail": "The workspace database is temporarily unavailable."}, 503)


class Credentials(BaseModel):
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=12, max_length=128)


class Registration(Credentials):
    name: str = Field(min_length=2, max_length=80)
    workspace: str = Field(default="", max_length=80)
    invite: str = Field(default="", max_length=120)


class Intake(BaseModel):
    client_id: UUID | None = None
    title: str = Field(min_length=2, max_length=100)
    source: Literal["Operator entry", "Recorded scenario", "Microphone", "Uploaded audio"] = "Operator entry"
    transcript: str = Field(max_length=30000)
    translation: str = Field(default="", max_length=30000)
    location: str = Field(default="", max_length=150)
    language: Literal["English","Kannada","Hindi","Marathi","Other"] = "English"
    dropped: bool = False


class Decision(BaseModel):
    action: Literal["Callback requested", "Simulated dispatch authorised", "Review closed"]
    note: str = Field(min_length=3, max_length=1000)


class Assignment(BaseModel):
    assignee: UUID | None
    expected: UUID | None


def token_hash(value):
    return hashlib.sha256(value.encode()).hexdigest()


def password_hash(password, salt=None):
    salt = salt or secrets.token_hex(16)
    digest = hashlib.scrypt(password.encode(), salt=bytes.fromhex(salt), n=16384, r=8, p=1)
    return f"{salt}:{digest.hex()}"


def identify(db, token):
    if not token:
        return None
    return db.execute(
        """SELECT o.id, o.name, o.role, o.workspace, w.name AS workspace_name
        FROM sessions s JOIN operators o ON o.id=s.operator JOIN workspaces w ON w.id=o.workspace
        WHERE s.token=%s AND s.expires > now()""", (token_hash(token),)
    ).fetchone()


def require(db, request):
    actor = identify(db, request.cookies.get(COOKIE))
    if not actor:
        raise HTTPException(401, "Sign in to access your workspace.")
    return actor


def issue_session(db, response, operator):
    token = secrets.token_urlsafe(32)
    db.execute("INSERT INTO sessions(token,operator) VALUES (%s,%s)", (token_hash(token), operator))
    response.set_cookie(COOKIE, token, httponly=True, samesite="lax", secure=os.getenv("SENTINEL_SECURE_COOKIE") == "1", max_age=43200)


def advance(db, workspace):
    db.execute("UPDATE workspaces SET revision=revision+1 WHERE id=%s", (workspace,))


NEGATED = re.compile(r"\b(?:no(?: sign of)?|not(?: an?| reporting an?)?|without(?: an?)?)\s+$", re.I)


def stated_match(pattern, text):
    return next((match for match in re.finditer(rf"\b(?:{pattern})\b", text, re.I)
                 if not NEGATED.search(text[max(0, match.start() - 32):match.start()])), None)


def assess(text):
    rules = [
        ("Medical emergency", r"unconscious|not breathing|heavy bleeding|cardiac arrest", "Immediate"),
        ("Fire or rescue", r"fire|explosion|trapped", "Immediate"),
        ("Police assistance", r"stabbing|shooting|assault|weapon", "Immediate"),
        ("Smoke reported", r"smoke", "Priority review"),
        ("Road incident", r"accident|collision|crash|injur\w*", "Priority review"),
    ]
    matched = [(label, match[0], level) for label, pattern, level in rules
               if (match := stated_match(pattern, text))]
    priority = next((level for _, _, level in matched if level == "Immediate"),
                    "Priority review" if matched else "Needs review")
    return priority, [{"label": label, "quote": quote} for label, quote, _ in matched]


def add_case(db, actor, intake):
    if not intake.title.strip():
        raise HTTPException(422, "Enter a case title.")
    translation = intake.translation.strip() if intake.language != "English" else ""
    if intake.language != "English" and intake.transcript.strip() and not translation:
        raise HTTPException(422, "Review and enter an English translation before creating this case.")
    text = translation or (intake.transcript if intake.language == "English" else "")
    priority, evidence = assess(text)
    misuse = re.search(r"\b(prank|wrong number|diall?ed accidentally)\b", text, re.I)
    if misuse:
        evidence.append({"label":"Possible misuse", "quote":misuse[0]})
    incident = intake.client_id or uuid4()
    created = db.execute(
        """INSERT INTO cases(id,workspace,title,source,transcript,translation,location,language,priority,evidence,dropped)
        VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) ON CONFLICT (id) DO NOTHING RETURNING id""",
        (incident, actor["workspace"], intake.title.strip(), intake.source, intake.transcript,
         translation, intake.location.strip(), intake.language, priority, Jsonb(evidence), intake.dropped)
    ).fetchone()
    if created is None:
        if db.execute("SELECT id FROM cases WHERE workspace=%s AND id=%s", (actor["workspace"], incident)).fetchone():
            return incident
        raise HTTPException(409, "Start a new intake and try again.")
    db.execute("INSERT INTO audit(workspace,subject,actor,action,note) VALUES (%s,%s,%s,'Case created','')",
               (actor["workspace"], incident, actor["id"]))
    advance(db, actor["workspace"])
    return incident


@app.api_route("/", methods=["GET", "HEAD"], include_in_schema=False)
def index():
    return FileResponse(ROOT / "dist" / "index.html")


@app.get("/api/session")
def session(request: Request):
    with connect() as db:
        return {"operator": identify(db, request.cookies.get(COOKIE))}


@app.post("/api/register", status_code=201)
def register(data: Registration, response: Response):
    email, name = data.email.strip().lower(), data.name.strip()
    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email) or len(name) < 2:
        raise HTTPException(422, "Enter a valid email and an operator name.")
    try:
        with connect() as db:
            identity = uuid4()
            if data.invite.strip():
                invite = db.execute("DELETE FROM invites WHERE code=%s AND expires>now() RETURNING workspace",
                                    (token_hash(data.invite.strip()),)).fetchone()
                if not invite:
                    raise HTTPException(422, "The invitation is invalid, expired, or has already been used.")
                workspace, role = invite["workspace"], "Operator"
            else:
                if len(data.workspace.strip()) < 2:
                    raise HTTPException(422, "Enter a workspace name.")
                workspace, role = uuid4(), "Owner"
                db.execute("INSERT INTO workspaces(id,name) VALUES (%s,%s)", (workspace, data.workspace.strip()))
            db.execute("INSERT INTO operators VALUES (%s,%s,%s,%s,%s,%s)",
                       (identity, workspace, name, email, password_hash(data.password), role))
            issue_session(db, response, identity)
    except psycopg.errors.UniqueViolation as error:
        raise HTTPException(409, "An account with this email already exists.") from error
    return {"ready": True}


@app.post("/api/login")
def login(data: Credentials, response: Response):
    if os.getenv("SENTINEL_SECURE_COOKIE") == "1" and data.email.strip().lower() == DEMO_EMAIL:
        raise HTTPException(401, "The training account is available in local development only.")
    with connect() as db:
        found = db.execute("SELECT id,password FROM operators WHERE email=%s", (data.email.strip().lower(),)).fetchone()
        stored = found["password"] if found else None
        candidate = password_hash(data.password, stored.split(":", 1)[0] if stored else "0" * 32)
        if not stored or not hmac.compare_digest(stored, candidate):
            raise HTTPException(401, "Email or password is incorrect.")
        issue_session(db, response, found["id"])
    return {"ready": True}


@app.post("/api/logout")
def logout(request: Request, response: Response):
    token = request.cookies.get(COOKIE)
    if token:
        with connect() as db:
            db.execute("DELETE FROM sessions WHERE token=%s", (token_hash(token),))
    response.delete_cookie(COOKIE)
    return {"ready": True}


def seed_training_cases(db, actor):
    for sample in [
        Intake(title="Welfare check", transcript="My neighbour hasn’t answered the door since yesterday.", location="Jayanagar", source="Recorded scenario"),
        Intake(title="Smoke at commercial building", transcript="There is smoke near the main entrance. I don’t know if anyone is inside.", location="Market Road", source="Recorded scenario"),
        Intake(title="Road traffic collision", transcript="Two vehicles have collided near the main road. One person is unconscious. I can’t confirm the exact address.",
               location="Main road, junction unconfirmed", dropped=True, source="Recorded scenario"),
    ]:
        add_case(db, actor, sample)


@app.post("/api/training")
def training(response: Response):
    if os.getenv("SENTINEL_SECURE_COOKIE") == "1":
        raise HTTPException(403, "Training workspaces are available in local development only.")
    with connect() as db:
        actor = {"id": uuid4(), "workspace": uuid4()}
        db.execute("INSERT INTO workspaces(id,name) VALUES (%s,'Operations training')", (actor["workspace"],))
        db.execute("INSERT INTO operators(id,workspace,name,role) VALUES (%s,%s,'Training operator','Owner')",
                   (actor["id"], actor["workspace"]))
        seed_training_cases(db, actor)
        issue_session(db, response, actor["id"])
    return {"ready": True}


def workspace_state(db, actor, after=-1):
    workspace = actor["workspace"]
    state = db.execute("SELECT revision FROM workspaces WHERE id=%s AND revision>%s", (workspace,after)).fetchone()
    if not state:
        return None
    state["cases"] = db.execute(
        """SELECT c.*, o.name AS assignee_name FROM cases c
        LEFT JOIN operators o ON o.id=c.assignee AND o.workspace=c.workspace
        WHERE c.workspace=%s ORDER BY c.created DESC, c.number DESC""", (workspace,)
    ).fetchall()
    state["audit"] = db.execute(
        """SELECT a.id,a.subject,a.action,a.note,a.created,o.name AS actor,c.number
        FROM audit a JOIN operators o ON o.id=a.actor JOIN cases c ON c.id=a.subject
        WHERE a.workspace=%s ORDER BY a.id DESC LIMIT 200""", (workspace,)
    ).fetchall()
    return state


@app.get("/api/workspace")
def read_workspace(request: Request):
    with connect() as db:
        db.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
        actor = require(db, request)
        return workspace_state(db, actor)


@app.post("/api/cases", status_code=201)
def create_case(request: Request, intake: Intake):
    with connect() as db:
        actor = require(db, request)
        return {"id": add_case(db, actor, intake)}


@app.post("/api/transcribe")
def audio_upload(request: Request, file: UploadFile = File(...),
                 language: Literal["en","kn","hi","mr"] | None = Form(None)):
    with connect() as db:
        require(db, request)
    return transcribe(file, language)


@app.post("/api/cases/{incident}/assignment")
def assign_case(request: Request, incident: UUID, data: Assignment):
    with connect() as db:
        actor = require(db, request)
        workspace = actor["workspace"]
        case = db.execute(
            "SELECT state,assignee FROM cases WHERE id=%s AND workspace=%s FOR UPDATE",
            (incident, workspace)
        ).fetchone()
        if not case:
            raise HTTPException(404, "Case not found.")
        if case["state"] == "Closed":
            raise HTTPException(409, "Closed cases cannot be reassigned.")
        current = case["assignee"]
        if current != data.expected:
            raise HTTPException(409, "Assignment changed. Review the current assignee and try again.")
        can_claim = current is None and data.assignee == actor["id"]
        if actor["role"] != "Owner" and current != actor["id"] and not can_claim:
            raise HTTPException(403, "Only the assignee or an owner can hand off this case.")
        if current == data.assignee:
            return {"ready": True}
        note = "Returned to the unassigned queue."
        action = "Case unassigned"
        if data.assignee:
            member = db.execute("SELECT name FROM operators WHERE id=%s AND workspace=%s",
                                (data.assignee, workspace)).fetchone()
            if not member:
                raise HTTPException(422, "Select an operator in this workspace.")
            note = f"Assigned to {member['name']}."
            action = "Case handed off" if current else "Case assigned"
        db.execute("UPDATE cases SET assignee=%s WHERE id=%s", (data.assignee, incident))
        db.execute("INSERT INTO audit(workspace,subject,actor,action,note) VALUES (%s,%s,%s,%s,%s)",
                   (workspace, incident, actor["id"], action, note))
        advance(db, workspace)
    return {"ready": True}


@app.post("/api/cases/{incident}/actions")
def decision(request: Request, incident: UUID, data: Decision):
    if len(data.note.strip()) < 3:
        raise HTTPException(422, "Record the reason for this decision.")
    with connect() as db:
        actor = require(db, request)
        case = db.execute("SELECT state,assignee FROM cases WHERE id=%s AND workspace=%s FOR UPDATE",
                          (incident, actor["workspace"])).fetchone()
        if not case:
            raise HTTPException(404, "Case not found.")
        if case["state"] == "Closed":
            raise HTTPException(409, "This case is already closed.")
        if case["assignee"] and case["assignee"] != actor["id"] and actor["role"] != "Owner":
            raise HTTPException(403, "Only the assignee or a workspace owner can record this decision.")
        state = {"Review closed": "Closed", "Callback requested": "Callback pending",
                 "Simulated dispatch authorised": "Dispatch authorised"}[data.action]
        db.execute("UPDATE cases SET state=%s WHERE id=%s", (state, incident))
        db.execute("INSERT INTO audit(workspace,subject,actor,action,note) VALUES (%s,%s,%s,%s,%s)",
                   (actor["workspace"], incident, actor["id"], data.action, data.note.strip()))
        advance(db, actor["workspace"])
    return {"ready": True}


@app.get("/api/team")
def team(request: Request):
    with connect() as db:
        actor = require(db, request)
        return db.execute("SELECT id,name,role FROM operators WHERE workspace=%s ORDER BY role,name",
                          (actor["workspace"],)).fetchall()


@app.post("/api/invite", status_code=201)
def invite(request: Request):
    with connect() as db:
        actor = require(db, request)
        if actor["role"] != "Owner":
            raise HTTPException(403, "Only workspace owners can invite operators.")
        code = secrets.token_urlsafe(18)
        db.execute("INSERT INTO invites(code,workspace) VALUES (%s,%s)", (token_hash(code), actor["workspace"]))
    return {"code": code}


def socket_state(token, revision):
    with connect() as db:
        db.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
        actor = identify(db, token)
        return (False, None) if not actor else (True, workspace_state(db, actor, revision))


@app.websocket("/api/live")
async def live(socket: WebSocket):
    origin = socket.headers.get("origin")
    if origin and origin.split("://", 1)[-1] != socket.headers.get("host"):
        await socket.close(1008)
        return
    token = socket.cookies.get(COOKIE)
    revision = -1
    await socket.accept()
    try:
        while True:
            valid, state = await asyncio.to_thread(socket_state, token, revision)
            if not valid:
                await socket.close(1008)
                return
            if state:
                revision = state["revision"]
                await socket.send_json(jsonable_encoder(state))
            try:
                message = await asyncio.wait_for(socket.receive(), timeout=1)
                if message["type"] == "websocket.disconnect":
                    return
            except TimeoutError:
                pass
    except WebSocketDisconnect:
        pass
    except psycopg.OperationalError:
        await socket.close(1011)
