# Sentinel112 | Team ImpactX

**Intelligence that protects every call.**

The current submission build is the [Sentinel112 Operations Workspace](saas/README.md). Start there for installation, the local demo login and the operator walkthrough. The rest of this README describes the earlier prototype.

Sentinel112 is an emergency call assessment simulation for the MakeForBelagavi submission. It turns a fictional call transcript into an urgency recommendation, supporting evidence and suggested follow-up. Possible misuse is assessed separately. Only the operator can record a dispatch decision, and dispatch is simulated.

## Run the full-stack project in Visual Studio Code

Open the `Sentinel112` folder and use **Terminal → New Terminal**. Install Node.js, uv and Docker with Compose support. Then run:

```sh
npm ci
docker compose up -d --wait
export SENTINEL_DATABASE_URL='postgresql://sentinel112:sentinel112_local@127.0.0.1:55433/sentinel112'
npm run start:full
```

Open [the shared operator workspace](http://127.0.0.1:8013). The queue starts empty on a fresh database. Add a call in one browser tab and open a second tab to see the same queue and audit history. PostgreSQL keeps the history across application restarts. Press **Ctrl+C** to stop the application, then use `docker compose stop` to stop the database while retaining its volume.

You can use an existing PostgreSQL instance by setting `SENTINEL_DATABASE_URL` to a database reserved for Sentinel112. The application creates its tables on startup. The credentials in `compose.yaml` are for local development. This workspace binds to loopback and has no operator authentication. Use synthetic or consented inputs and keep the service local.

| Interface | Purpose |
|---|---|
| `GET /api/calls` | Read the shared queue and its revision |
| `POST /api/calls` | Store a transcript and compute a server-side assessment |
| `POST /api/calls/{number}/actions` | Append an operator action and optionally complete a review |
| `WS /api/queue` | Send the initial queue and subsequent revisions to open tabs |
| `POST /api/transcribe` | Transcribe a local audio upload and translate non-English speech into English |

The full stack uses FastAPI, PostgreSQL, WebSockets, and faster-whisper. The browser reconnects if the WebSocket drops. Audio is processed locally after the model is downloaded. Choose the source language if auto-detection is unreliable. Set `SENTINEL_WHISPER_MODEL` before starting the server to use a different faster-whisper model. Review and correct uploaded transcripts or generated translations before submitting the call for assessment. The offline dashboard and local server without a database remain available below.

## Live operator workflow

Open **Live intake → Play Kannada call** to hear a synthetic recording with timed Kannada and English captions. The provisional assessment changes as new evidence arrives. The replay ends with a dropped connection and an unverified location. Review the captions and select **Save to queue**, then record a callback or simulated dispatch from the selected call. Other workspaces receive the saved call and subsequent operator actions.

**Start microphone (English)** uses browser speech recognition when available and shows provisional assessment from confirmed speech. **Start typed intake** works without microphone support. You can end either intake or mark the connection dropped. The current transcript stays in the tab across a reload until it is saved. A retried save of the same live draft returns its existing call ID.

The replay captions are scripted. Live microphone recognition is English-only and may use the browser vendor's speech service. Use synthetic inputs. The reviewed upload workflow supports additional languages.

To verify the live workflow, point the browser test at a server using an empty verification database:

```sh
SENTINEL_TEST_URL=http://127.0.0.1:8014 node live-intake-test.mjs
```

## Run the demo in Visual Studio Code

Install Visual Studio Code, Node.js (which includes npm), and uv. Open a new terminal after installing them so it can find the commands.

1. In Visual Studio Code, choose **File → Open Folder…** and select the `Sentinel112` folder on your Desktop. Open the folder that contains `package.json`.
2. Choose **Terminal → New Terminal**. Run `node --version`, `npm --version`, and `uv --version` to check that the prerequisites are available.
3. In the same terminal, install the project dependencies and start the demo.

   ```sh
   npm ci
   npm start
   ```

4. Once the terminal shows that Uvicorn is running, open [the dashboard](http://127.0.0.1:8012) in your browser. Keep the terminal running while you use the demo. Press **Ctrl+C** in that terminal to stop it.

`npm start` builds the dashboard from source and starts the local Python 3.12 server with audio support. uv manages Python and its dependencies. The first transcription may need to download the speech model. After editing the source, stop the server and run `npm start` again to rebuild. If the terminal says port 8012 is already in use, check whether the dashboard is already running at the link above.

For an offline dashboard, open `dist/index.html` directly in a browser. Use fictional inputs. Call records and operator notes are stored in the browser profile.

## Suggested walkthrough

1. Open the initial road accident. Show the reported location, immediate priority and specific transcript evidence.
2. Run **Possible misuse + urgent cue**. Show that the misuse flag does not lower the immediate priority.
3. Select **Silent caller** and request a callback. Return to the road accident, add a note, authorise simulated dispatch and complete the review.
4. Open **Audit log** and **Evaluation**. The evaluation compares the rule output against eight predefined scenarios. Its results are not production accuracy estimates.
5. Run **Kannada road accident** to demonstrate how an original transcript and its English translation appear. This preset uses a scripted translation.

## Implemented stack

- React and CSS provide the operator dashboard. esbuild produces a self-contained HTML file.
- JavaScript assessment rules extract and display cues from simulated English transcripts. Related reports are suggested when the reported location and service agree.
- PostgreSQL retains calls and operator decisions in shared mode. Offline mode retains them in browser storage on the same browser and origin.
- Optional FastAPI and faster-whisper enable local upload of synthetic or consented audio. The first run can require internet access to download the speech model. Speech and translation quality vary by language and recording.
- Optional browser microphone transcription depends on browser support and permissions. Browser speech services may process audio remotely.

Qwen/Ollama, mapping, live telephony and external dispatch integration remain future work. This build does not connect to emergency services or make live dispatch decisions.

## Evaluate multilingual audio

Start the server, then run the synthetic smoke check on macOS:

```sh
python3 evaluate_audio.py --synthesize
```

The script tests each recording with auto-detection and with a language hint. It reports source word and character error rates, English reference word error, latency, and whether assessment preserved the expected priority. English word error measures agreement with one reference wording. Use `--strict` to fail on a missed priority, or provide your own manifest and matching WAV files via `--cases` and `--audio-dir`. The bundled Marathi smoke case uses a Hindi voice as a pronunciation proxy. Use a Marathi speaker for validation.

## Rebuild and verify

```sh
npm ci
npm test
npm run build
npx playwright install chromium
node browser-test.mjs
```

## Manual server setup (optional)

Use Python 3.12. Install the audio dependencies in a virtual environment, then start the service.

```sh
python3 -m venv .venv
. .venv/bin/activate
pip install -r requirements-audio.txt
uvicorn server:app --host 127.0.0.1 --port 8012
```

Open http://127.0.0.1:8012, select **Custom call**, and upload the included synthetic example at `submission-assets/simulated-accident.wav` or another fictional audio clip under 12 MB. The service returns the original transcript and, when applicable, an English translation. The dashboard assesses the returned text. You can also install `requirements.txt` for the local server without audio support.
