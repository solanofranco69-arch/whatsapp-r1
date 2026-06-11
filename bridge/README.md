# WhatsApp R1 — Bridge service

This service links **your** WhatsApp account as a *multi-device linked device*
(the same mechanism WhatsApp Web / WhatsApp Desktop use) via
[Baileys](https://github.com/WhiskeySockets/Baileys), and exposes a small,
token-protected API + WebSocket that the WhatsApp R1 creation talks to.

All real WhatsApp I/O (reading chats, sending text/voice) happens here. The R1's
on-device LLM is **never** used to send or fetch messages — only to draft and
edit text from real context.

---

## ⚠️ Read this first — Terms of Service & ban risk

> This uses an **unofficial client** of the WhatsApp multi-device protocol. It
> works like WhatsApp Web, but **automating WhatsApp this way is against
> WhatsApp's Terms of Service**, and there is a **nonzero risk your account is
> banned** — temporarily or permanently. There are no guarantees.
>
> Use an account you can afford to lose, keep automation gentle/human-paced, and
> understand you accept this risk. To unlink cleanly at any time, use the
> **Logout / unlink** steps below (or **WhatsApp → Settings → Linked Devices →
> remove this device** on your phone).

---

## What you need

- **Docker** (recommended), or **Node.js 20+** with **ffmpeg** on your PATH.
- A host the R1 can reach over the network (your PC on the same Wi‑Fi, a VPS, a
  tunnel like Cloudflare Tunnel / Tailscale / ngrok, etc.).
- Your phone with WhatsApp, to scan the pairing QR once.

> **HTTPS note:** the R1 webview is served over HTTPS (GitHub Pages), so browsers
> may block calls to an `http://` bridge (mixed content). For anything beyond a
> quick LAN test, put the bridge behind HTTPS (a tunnel does this for free).

## Quick start (Docker)

```bash
cd bridge
cp .env.example .env
# edit .env: set BRIDGE_TOKEN to a long random secret (openssl rand -hex 32)
./run.sh                # or:  docker compose up --build
```

Or run locally without Docker:

```bash
cd bridge
cp .env.example .env     # set BRIDGE_TOKEN
npm install
npm start                # needs Node 20+ and ffmpeg on PATH
```

The bridge listens on `http://<host>:8787`. Check it:

```bash
curl http://localhost:8787/health        # {"ok":true,"status":"waiting"}
```

### HTTPS via Cloudflare quick tunnel (optional)

Since the creation is served over HTTPS, the easiest way to get an `https://`
bridge URL is the bundled tunnel service:

```bash
docker compose --profile tunnel up -d
docker compose logs tunnel | grep trycloudflare   # → your public https:// URL
```

Enter that URL (plus your token) on the R1 Setup screen. **The quick-tunnel URL
changes every time the tunnel restarts** — re-check the logs and update the R1
settings after a restart. For a stable URL use a named Cloudflare Tunnel,
Tailscale, or a VPS with TLS.

### Corporate TLS interception / custom CA

If your network or antivirus intercepts TLS, `npm install` inside the Docker
build fails with `UNABLE_TO_VERIFY_LEAF_SIGNATURE` / self-signed-certificate
errors. Export your host's trusted root certificates as PEM `.crt` file(s) into
`bridge/certs/` (they are gitignored) and rebuild — they get merged into the
image's system CA store. With no certs present this is a no-op.

## Pairing walkthrough

1. Start the bridge. On first run it has no session, so it generates a pairing QR.
2. Open the **WhatsApp R1 creation** on your R1 and enter the **bridge URL** and
   **token** on the Setup screen. It connects and shows the **Pairing** screen.
3. On your **phone**: WhatsApp → **Settings → Linked Devices → Link a Device**.
4. Point your phone camera at the QR on the R1 screen. The QR auto-refreshes
   every ~20s as WhatsApp rotates it.
5. On success the R1 animates to your **Inbox**. The session is saved to
   `DATA_DIR`, so you stay linked across restarts — no re-scanning.

> Prefer to scan from your computer instead of the R1 during testing? Open
> `GET /pair` (with the bearer token) — it returns both the raw `payload` and a
> ready-to-render `qrSvg`.

## API

All endpoints except `/health` require `Authorization: Bearer <BRIDGE_TOKEN>`.

| Method | Path | Body / query | Returns |
| --- | --- | --- | --- |
| GET  | `/health` | — | `{ ok, status }` (no auth) |
| GET  | `/pair` | — | `{ status, payload, qrSvg }` |
| GET  | `/chats` | `?limit=20` | `{ chats: [{ id, name, preview, timestamp, unread, lastIsVoice }] }` |
| GET  | `/messages/:chatId` | `?limit=30` | `{ messages: [{ id, sender, senderName, text, timestamp, type, voiceSeconds, transcription, hasAudio, hasImage, status }] }` |
| GET  | `/media/:chatId/:messageId` | — | Voice notes as `audio/mpeg`, images as downscaled `image/jpeg` (cached; `/audio/...` is an alias). If the CDN copy expired, the phone is asked to re-upload it (phone must be online). |
| POST | `/send/text` | `{ chatId, text }` | `{ id, status, timestamp }` |
| POST | `/send/voice` | multipart `audio` + `chatId` | `{ id, status, timestamp }` |
| POST | `/logout` | — | `{ ok: true }` |

**WebSocket:** connect to `ws://<host>:8787/?token=<BRIDGE_TOKEN>`. Events:
`hello`, `qr`, `pair_success`, `connected`, `new_message`, `message_status`,
`transcription`, `disconnected`.

## Environment variables

| Var | Default | Purpose |
| --- | --- | --- |
| `PORT` | `8787` | Listen port |
| `BRIDGE_TOKEN` | — (**required**) | Shared bearer secret |
| `CORS_ORIGIN` | `*` | Allowed origin for the creation; pin to your Pages URL to tighten |
| `DATA_DIR` | `./data` | Where the WhatsApp session + chat cache persist |
| `STT_PROVIDER` | `none` | `none` \| `openai` \| `whispercpp` |
| `OPENAI_API_KEY` | — | For `openai` STT |
| `OPENAI_STT_MODEL` | `whisper-1` | OpenAI transcription model |
| `OPENAI_BASE_URL` | OpenAI | OpenAI-compatible STT endpoint |
| `WHISPERCPP_BIN` | `whisper-cli` | whisper.cpp binary path |
| `WHISPERCPP_MODEL` | — | whisper.cpp model path |
| `FFMPEG_BIN` | `ffmpeg` | ffmpeg path |

### Voice-note transcription

Incoming voice notes are transcribed server-side so the R1 can show the text.
Pick a provider:

- **`none`** (default) — no transcription; the R1 shows "🎤 Voice note".
- **`openai`** — set `OPENAI_API_KEY`. Sends audio to the Whisper endpoint.
- **`whispercpp`** — fully local. Build
  [whisper.cpp](https://github.com/ggerganov/whisper.cpp), set `WHISPERCPP_BIN`
  and `WHISPERCPP_MODEL`. (Not bundled in the Docker image to keep it small;
  mount the binary/model or extend the Dockerfile.)

New incoming voice notes are transcribed on arrival. Older untranscribed ones
are transcribed lazily when their conversation is opened (a few at a time);
results are pushed to connected clients as `transcription` WS events.

> **Note on messages synced before audio support:** voice notes stored by an
> older bridge version lack the media keys needed for download/playback. To
> backfill them, unlink (`POST /logout` or phone → Linked Devices) and re-scan
> the QR — the fresh history sync stores everything needed.

## Logout / unlink

- **From the R1:** Settings → Logout (calls `POST /logout`).
- **API:** `curl -X POST -H "Authorization: Bearer $BRIDGE_TOKEN" http://localhost:8787/logout`
- **From your phone (always works):** WhatsApp → Settings → Linked Devices →
  tap **WhatsApp R1** → **Log out**.

Logging out clears the saved session in `DATA_DIR/auth`. To wipe everything
(session + cached chats), stop the bridge and delete the `data/` folder.

## Limitations / notes

- Chat & message history is what Baileys syncs after linking, kept in a small
  JSON cache (`data/store.json`). Very large accounts should swap this for SQLite.
- This is **untested in CI here** — it was written to current Baileys patterns
  but you should expect to iterate on first deploy (Baileys' API moves fast; the
  version is pinned in `package.json`).
