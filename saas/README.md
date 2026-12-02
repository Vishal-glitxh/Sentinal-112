# Sentinel112 · Operations workspace

A separate React and FastAPI application with PostgreSQL-backed accounts, workspace-scoped incident records, and WebSocket updates.

## Run locally

Open this `saas` folder in Visual Studio Code. In its terminal, with Node.js, uv and Docker Compose installed, run:

```sh
npm ci
docker compose up -d --wait
export SENTINEL_SAAS_DATABASE_URL='postgresql://sentinel112:sentinel_saas_local@127.0.0.1:55434/sentinel112_saas'
npm run seed:demo
npm start
```

Open [localhost:8017](http://127.0.0.1:8017/). **Open training workspace** creates an isolated, seeded session without creating a password. **Create workspace** creates a persistent owner account. Owners can create single-use invitation codes from **Team**. Another operator can use a code from the sign-in screen to join that workspace.

You may set `SENTINEL_SAAS_DATABASE_URL` to your own development PostgreSQL database instead. Use a separate database from the earlier prototype. The server creates the tables at startup. The provided credentials and loopback address are for local development.

## Static demo login

On the [sign-in page](http://127.0.0.1:8017/), enter these local training credentials.

| Field | Value |
|---|---|
| Email | `demo@sentinel112.test` |
| Password | `Sentinel112-Demo!` |
| Workspace | Sentinel112 Demo |
| Role | Owner |

The demo includes three fictional cases. If you set up a fresh database, run `npm run seed:demo` once with the same `SENTINEL_SAAS_DATABASE_URL` used by `npm start`. The command can be rerun without resetting cases or operator actions. These shared credentials are for local training only.

## Operator workflow

1. In **Intake**, enter a transcript, play the synthetic Kannada recording, use a supported browser's English microphone recognition, or upload a synthetic or consented recording.
2. Review the transcript and, for non-English audio, the English translation. Confirm the location where available, mark a dropped connection if applicable, and create the case.
3. Use **Mine** or **Unassigned** to find cases. Claim an unassigned case or hand one you own to another operator. Workspace owners can assign or unassign active cases. Assignment changes are audited and shared with open workspaces.
4. In the queue, review the urgency and evidence. Record a callback, simulated dispatch, or closure with a rationale. The audit entry identifies the signed-in operator. Other operators in the same workspace see saved changes.
5. Use the **Audit trail** for the most recent 200 events. The underlying database retains all entries.

Faster-whisper runs on the server. The first upload may download the configured model. Set `SENTINEL_WHISPER_MODEL` to change it. The Kannada replay uses human-written captions. Browser microphone recognition may use a browser service, and model-generated translations require review.

## Makeathon review

Present the Operations Workspace as a working training prototype. A quick walkthrough is **Intake → Play Kannada recording → Create case → Record decision → Audit trail**. It shows urgency changing as evidence arrives, disconnected-call recovery, and a named operator decision. The [Team ImpactX cover](../submission-assets/Sentinel112_Cover_ImpactX.png) and [original proposal](../submission-assets/Sentinel112_Proposal_ImpactX.pdf) are also in this repository. The proposal describes the planned scope. This README documents the implemented application.

## Verification and deployment

Run `npm run build` to regenerate the browser bundle. Node and Python dependencies are pinned in `package-lock.json` and `requirements.lock`. Run `npm test` against the running local server to verify account and workspace isolation, one-time invitations, concurrent case claims, handoffs, and audited decisions. The test creates synthetic workspaces and operators.

This is a local training application. Before public deployment, add HTTPS, enable secure cookies with `SENTINEL_SECURE_COOKIE=1`, and add sign-in abuse protection, account recovery, retention and backup policies. Emergency dispatch, billing and native-language performance validation are outside this release.
