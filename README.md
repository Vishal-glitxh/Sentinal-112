# Sentinel112 | Team ImpactX

**Intelligence that protects every call.**

Sentinel112 is an emergency call assessment simulation for the MakeForBelagavi submission. It turns a fictional call transcript into an urgency recommendation, supporting evidence and suggested follow-up. Possible misuse is assessed separately. Only the operator can record a dispatch decision, and dispatch is simulated.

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
- Browser storage retains records and operator decisions on the same browser and origin.
- Optional FastAPI and faster-whisper enable local upload of synthetic or consented audio. The first run can require internet access to download the speech model. Speech and translation quality vary by language and recording.
- Optional browser microphone transcription depends on browser support and permissions. Browser speech services may process audio remotely.

Qwen/Ollama, WebSockets, PostgreSQL, mapping, live telephony and external dispatch integration were proposed as future work. This build does not connect to emergency services or make live dispatch decisions.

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
