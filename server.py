"""Optional local FastAPI server for the downloadable simulation."""
from functools import lru_cache
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Lock

from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.responses import FileResponse

BASE = Path(__file__).resolve().parent
MAX_AUDIO_BYTES = 12 * 1024 * 1024
AUDIO_EXTENSIONS = {".wav", ".mp3", ".m4a", ".ogg", ".webm", ".flac"}
app = FastAPI(title="Sentinel112 simulation")
model_lock = Lock()


@lru_cache(maxsize=1)
def speech_model():
    from faster_whisper import WhisperModel
    return WhisperModel("base", device="cpu", compute_type="int8")


@app.get("/")
def dashboard():
    return FileResponse(BASE / "dist" / "index.html", media_type="text/html")


@app.get("/api/capabilities")
def capabilities():
    from importlib.util import find_spec
    return {"audio": find_spec("faster_whisper") is not None}


@app.post("/api/transcribe")
def transcribe(audio: UploadFile = File(...)):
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
            segments, info = model.transcribe(str(path), vad_filter=True, beam_size=3)
            original = " ".join(segment.text.strip() for segment in segments).strip()
            translation = ""
            if info.language != "en" and original:
                segments, _ = model.transcribe(str(path), task="translate", vad_filter=True, beam_size=3)
                translation = " ".join(segment.text.strip() for segment in segments).strip()
            return {"original": original, "translation": translation, "language": info.language}
    except ImportError as error:
        raise HTTPException(503, "Install the optional audio dependencies.") from error
    except Exception as error:
        raise HTTPException(422, "Could not transcribe this file. Check the audio format and model availability.") from error
