"""Local transcription for reviewed incident records."""
from functools import lru_cache
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Lock

from fastapi import HTTPException, UploadFile

LIMIT = 12 * 1024 * 1024
EXTENSIONS = {".wav", ".mp3", ".m4a", ".ogg", ".webm", ".flac"}
lock = Lock()


@lru_cache(maxsize=1)
def model():
    from faster_whisper import WhisperModel
    return WhisperModel(os.getenv("SENTINEL_WHISPER_MODEL", "base"), device="cpu", compute_type="int8")


def transcribe(upload: UploadFile, language):
    extension = Path(upload.filename or "").suffix.lower()
    if extension not in EXTENSIONS:
        raise HTTPException(415, "Choose a WAV, MP3, M4A, OGG, WebM or FLAC file.")
    data = upload.file.read(LIMIT + 1)
    if not data or len(data) > LIMIT:
        raise HTTPException(400, "Choose an audio file no larger than 12 MB.")
    try:
        with TemporaryDirectory() as directory, lock:
            path = Path(directory) / ("call" + extension)
            path.write_bytes(data)
            engine = model()
            segments, info = engine.transcribe(str(path), language=language, vad_filter=True)
            original = " ".join(segment.text.strip() for segment in segments)
            translation = ""
            if original and info.language != "en":
                segments, _ = engine.transcribe(str(path), language=info.language, task="translate", vad_filter=True)
                translation = " ".join(segment.text.strip() for segment in segments)
            return {"transcript":original, "translation":translation, "language":info.language}
    except Exception as error:
        raise HTTPException(422, "Transcription failed. Review the audio format or enter a transcript manually.") from error
