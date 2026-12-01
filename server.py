"""Optional local FastAPI server for the downloadable simulation."""
import asyncio
import os
from contextlib import asynccontextmanager
from functools import lru_cache
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Lock
from typing import Literal
from uuid import UUID

from fastapi import FastAPI, File, Form, HTTPException, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
import psycopg

import storage

BASE = Path(__file__).resolve().parent
MAX_AUDIO_BYTES = 12 * 1024 * 1024
AUDIO_EXTENSIONS = {".wav", ".mp3", ".m4a", ".ogg", ".webm", ".flac"}
@asynccontextmanager
async def lifespan(_app):
    if os.getenv("SENTINEL_DATABASE_URL"):
        await asyncio.to_thread(storage.initialize)
    yield


app = FastAPI(title="Sentinel112", lifespan=lifespan)


class CallInput(BaseModel):
    intakeId: UUID | None = None
    title: str = Field(min_length=1, max_length=100)
    language: str = Field(min_length=1, max_length=40)
    text: str = Field(max_length=30000)
    translation: str = Field(default="", max_length=30000)
    dropped: bool = False
    generatedTranslation: bool = False


class ActionInput(BaseModel):
    type: Literal["Callback requested", "Simulated dispatch authorised", "Review completed"]
    note: str = Field(default="", max_length=500)

model_lock = Lock()


@lru_cache(maxsize=1)
def speech_model():
    from faster_whisper import WhisperModel
    return WhisperModel(os.getenv("SENTINEL_WHISPER_MODEL", "base"), device="cpu", compute_type="int8")


@app.get("/")
def dashboard():
    return FileResponse(BASE / "dist" / "index.html", media_type="text/html")


@app.get("/api/capabilities")
def capabilities():
    from importlib.util import find_spec
    return {"audio": find_spec("faster_whisper") is not None, "persistentQueue": bool(os.getenv("SENTINEL_DATABASE_URL"))}


def database_operation(operation, *args):
    if not os.getenv("SENTINEL_DATABASE_URL"):
        raise HTTPException(503, "The shared queue is not configured.")
    try:
        return operation(*args)
    except psycopg.OperationalError as error:
        raise HTTPException(503, "The shared queue is temporarily unavailable.") from error


@app.get("/api/calls")
def calls():
    return database_operation(storage.snapshot)


@app.post("/api/calls", status_code=201)
def create_call(call: CallInput):
    return {"id": database_operation(storage.create_call, call.model_dump(mode="json"))}


@app.post("/api/calls/{number}/actions")
def record_action(number: int, action: ActionInput):
    status = database_operation(storage.add_action, number, action.type, action.note.strip())
    if status != 200:
        raise HTTPException(status, "Call not found." if status == 404 else "This review is already complete.")
    return {"recorded": True}


@app.websocket("/api/queue")
async def queue_updates(socket: WebSocket):
    origin = socket.headers.get("origin")
    if not os.getenv("SENTINEL_DATABASE_URL") or (origin and origin.split("://", 1)[-1] != socket.headers.get("host")):
        await socket.close(code=1008)
        return
    await socket.accept()
    revision = -1
    try:
        while True:
            state = await asyncio.to_thread(storage.snapshot, revision)
            if state:
                revision = state["revision"]
                await socket.send_json(state)
            try:
                message = await asyncio.wait_for(socket.receive(), timeout=1)
                if message["type"] == "websocket.disconnect":
                    return
            except TimeoutError:
                continue
    except WebSocketDisconnect:
        return
    except psycopg.OperationalError:
        await socket.close(code=1011)



@app.post("/api/transcribe")
def transcribe(
    audio: UploadFile = File(...),
    language: Literal["en", "kn", "hi", "mr"] | None = Form(default=None),
):
    suffix = Path(audio.filename or "").suffix.lower()
    if suffix not in AUDIO_EXTENSIONS:
        raise HTTPException(415, "Use WAV, MP3, M4A, OGG, WebM or FLAC.")
    data = audio.file.read(MAX_AUDIO_BYTES + 1)
    if not data or len(data) > MAX_AUDIO_BYTES:
        raise HTTPException(400, "Provide an audio file under 12 MB.")
    try:
        with TemporaryDirectory() as folder, model_lock:
            path = Path(folder) / ("simulation" + suffix)
            path.write_bytes(data)
            model = speech_model()
            segments, info = model.transcribe(str(path), language=language, vad_filter=True, beam_size=3)
            original = " ".join(segment.text.strip() for segment in segments).strip()
            translation = ""
            if info.language != "en" and original:
                segments, _ = model.transcribe(str(path), task="translate", language=info.language, vad_filter=True, beam_size=3)
                translation = " ".join(segment.text.strip() for segment in segments).strip()
            return {"original": original, "translation": translation, "language": info.language}
    except ImportError as error:
        raise HTTPException(503, "Install the optional audio dependencies.") from error
    except Exception as error:
        raise HTTPException(422, "Could not transcribe this file. Check the audio format and model availability.") from error
