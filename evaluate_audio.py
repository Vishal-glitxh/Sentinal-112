"""Measure transcription and urgency retention using local synthetic audio."""
import argparse
import json
from pathlib import Path
import subprocess
import time
import unicodedata
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from uuid import uuid4

from triage import assess

CASES = Path(__file__).with_name("evaluation") / "cases.json"


def words(value):
    value = unicodedata.normalize("NFC", value.casefold())
    return "".join(
        " " if unicodedata.category(char)[0] in "PS" else char
        for char in value
    ).split()


def error_rate(reference, actual):
    row = list(range(len(actual) + 1))
    for i, expected in enumerate(reference, 1):
        next_row = [i]
        for j, observed in enumerate(actual, 1):
            next_row.append(min(row[j] + 1, next_row[-1] + 1, row[j - 1] + (expected != observed)))
        row = next_row
    return round(row[-1] / len(reference), 3) if reference else None


def synthesize(case, target):
    intermediate = target.with_suffix(".aiff")
    subprocess.run(["say", "-v", case["mac_voice"], "-o", str(intermediate), case["source"]], check=True)
    subprocess.run(["afconvert", "-f", "WAVE", "-d", "LEI16@16000", str(intermediate), str(target)], check=True)
    intermediate.unlink()


def transcribe(endpoint, path, language):
    boundary = uuid4().hex
    body = [
        f'--{boundary}\r\nContent-Disposition: form-data; name="audio"; filename="sample.wav"\r\n'
        'Content-Type: audio/wav\r\n\r\n'.encode() + path.read_bytes() + b"\r\n"
    ]
    if language:
        body.append(f'--{boundary}\r\nContent-Disposition: form-data; name="language"\r\n\r\n{language}\r\n'.encode())
    body.append(f"--{boundary}--\r\n".encode())
    request = Request(endpoint, data=b"".join(body), headers={
        "Content-Type": f"multipart/form-data; boundary={boundary}"
    })
    with urlopen(request, timeout=120) as response:
        return json.load(response)


def evaluate(case, sample, endpoint, language):
    start = time.monotonic()
    result = transcribe(endpoint, sample, language)
    seconds = round(time.monotonic() - start, 2)
    source_reference, source_actual = words(case["source"]), words(result["original"])
    translated = result["translation"] or ""
    observed = assess(translated or (result["original"] if result["language"] == "en" else ""), False)["urgency"]
    return {
        "case": case["id"],
        "voice_proxy": case.get("proxy", False),
        "mode": "hint" if language else "auto",
        "expected_language": case["language"],
        "reported_language": result["language"],
        "source_wer": error_rate(source_reference, source_actual),
        "source_cer": error_rate("".join(source_reference), "".join(source_actual)),
        "english_reference_wer": error_rate(words(case["english"]), words(translated)),
        "expected_priority": case["priority"],
        "observed_priority": observed,
        "priority_match": observed == case["priority"],
        "seconds": seconds,
        "original": result["original"],
        "translation": translated,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default="http://127.0.0.1:8013")
    parser.add_argument("--cases", type=Path, default=CASES, help="JSON case manifest.")
    parser.add_argument("--audio-dir", type=Path, default=Path(".sentinel-data/evaluation"))
    parser.add_argument("--synthesize", action="store_true", help="Generate macOS speech fixtures before testing.")
    parser.add_argument("--strict", action="store_true", help="Exit nonzero when an expected priority is missed.")
    args = parser.parse_args()
    if args.synthesize:
        args.audio_dir.mkdir(parents=True, exist_ok=True)
    missed = False
    for case in json.loads(args.cases.read_text(encoding="utf-8")):
        sample = args.audio_dir / f'{case["id"]}.wav'
        if args.synthesize:
            synthesize(case, sample)
        if not sample.is_file():
            parser.error(f"Missing {sample}. Use --synthesize on macOS or supply your own matching sample.")
        for hint in (None, case["language"]):
            try:
                row = evaluate(case, sample, args.url.rstrip("/") + "/api/transcribe", hint)
            except (HTTPError, OSError, ValueError) as error:
                parser.exit(2, f"{case['id']} ({'hint' if hint else 'auto'}): {error}\n")
            print(json.dumps(row, ensure_ascii=False), flush=True)
            missed |= not row["priority_match"]
    return int(args.strict and missed)


if __name__ == "__main__":
    raise SystemExit(main())
