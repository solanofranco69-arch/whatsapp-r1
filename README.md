# WhatsApp R1 — real linked device for the Rabbit R1

Link **your** WhatsApp account to your Rabbit R1 and use it for real: browse
conversations, read voice notes (transcribed), AI-draft replies in your style,
edit by voice, and send text **and** push-to-talk voice notes.

It has **two parts**:

| Part | Where it runs | What it does |
| --- | --- | --- |
| **[bridge/](bridge/)** | A host you control (Docker/Node) | Registers as a WhatsApp **linked device** (Baileys) and exposes a token-protected API/WebSocket. All real WhatsApp I/O happens here. |
| **[creation/](creation/)** | The R1 webview (240×320) | The UI: Pairing, Inbox, Conversation, Draft, Voice Note, Confirm. Talks only to your bridge; uses the on-device LLM **only** for drafting/summarizing/voice-edit. |

> **Why a bridge?** The R1's LLM can't read or send WhatsApp — asking it to do so
> just produces hallucinated chats. Real messaging requires a WhatsApp client,
> which is what the bridge is.

---

## ⚠️ Terms of Service & ban risk

This uses an **unofficial** WhatsApp multi-device client. It works like WhatsApp
Web, but **automating WhatsApp violates its Terms of Service** and carries a
**nonzero risk of your account being banned**. Use an account you accept that
risk for. Clean unlink instructions are in [bridge/README.md](bridge/README.md).

---

## Two different QR codes (don't mix them up)

1. **Creation-install QR** — `qr.png` (run `python make_qr.py`). Encodes the
   rabbit creation metadata and points at the hosted creation. Scan it on the
   **R1** to install the app. *(Same format as the r1-app fix: JSON metadata, not
   a bare URL.)*
2. **WhatsApp-pairing QR** — generated **at runtime by the bridge** and shown on
   the app's **Pairing** screen. Scan it with your **iPhone** (WhatsApp → Linked
   Devices) to link your account. This one cannot be pre-generated.

## End-to-end setup

1. **Deploy the bridge** (see [bridge/README.md](bridge/README.md)):
   ```bash
   cd bridge && cp .env.example .env   # set BRIDGE_TOKEN
   ./run.sh                            # docker compose up --build
   ```
   Expose it over HTTPS for the R1 (a tunnel like Cloudflare/Tailscale/ngrok is
   easiest; the R1 webview is HTTPS and will block plain `http://`).
2. **Install the creation** on the R1: scan `qr.png`, or open the hosted URL:
   `https://solanofranco69-arch.github.io/whatsapp-r1/creation/`
3. **Configure** on the app's Setup screen: enter your bridge URL + token.
4. **Pair WhatsApp**: the app shows the pairing QR → on your iPhone, WhatsApp →
   Settings → Linked Devices → Link a Device → scan it.
5. You land in your **Inbox**. 🎉

## Controls (R1)

- **Scroll wheel** moves the selection highlight (and scrolls history in a chat).
- **Side button** activates the highlighted item / the footer's shown action.
- **Hold side button** = push-to-talk: record a voice note, or dictate a draft edit.
- Desktop testing: **↑/↓** = wheel, **Space** = side, **hold Space** = long-press.

## Demo mode

With no bridge configured, the app runs in **Demo Mode** (clearly badged) with
mock chats so you can explore the UI. It **never** falls back to demo data when a
configured bridge fails — it shows the real error instead.

## Status & honesty

This was built to current Baileys/R1 patterns but **has not been run end-to-end
in this environment** (no Node here; pairing needs a live WhatsApp connection).
Expect a round of iteration on first deploy. Platform-specific hooks
(`CreationVoiceHandler`, `sttEnded`, hardware events, `creationStorage`) are
feature-detected and degrade, but verify the names against your firmware.

## Layout

```
whatsapp-r1/
├─ bridge/          Node + Baileys service (Docker, README, .env.example)
├─ creation/        R1 webview app (index.html, css/, js/)
├─ ui-design.md     design tokens
├─ make_qr.py       generate the creation-install QR
└─ index.html       redirect → creation/
```
