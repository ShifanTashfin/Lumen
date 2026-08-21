<div align="center">

# 👁️ Lumen
### point. tap. hear.

**A phone camera that speaks the world out loud — for people who can't see it.**

Built for the **PixelForge AI Hackathon** · No install · No account · Works in any browser

</div>

---

## ✨ What it does

Point your phone at what's in front of you, tap one big button (or hit <kbd>Space</kbd>), and Lumen **describes the scene out loud** — like a trusted friend narrating your surroundings in real time.

> Closest hazard first → the room around you → what's nearby → **one clear next move.**

No subscriptions. No dedicated hardware. Just a browser tab.

---

## 🎯 The problem

Visually impaired people constantly need a fast answer to *"what's in front of me right now?"* — a doorway, a curb, a person, a hazard. Existing tools ask for a paid app, a special device, or a full install.

**Lumen is a single web page.** Open it, allow the camera, tap the button.

---

## 🧠 How the AI works

| Step | What happens |
|---|---|
| **1. See** | Camera frame → downscaled → sent to `gemini-3.6-flash` with a prompt structured like a real orientation-and-mobility guide |
| **2. Think** | Hazard + direction + distance first, then the room, then nearby objects (nearest → farthest), then **one concrete instruction** on how to move |
| **3. Speak** | Text is chunked and sent to `gemini-3.1-flash-tts-preview` (voice: *Achernar* — soft, natural) — each chunk plays while the next generates, so there's no gap |
| **4. Fail safely** | If Gemini TTS ever fails, the browser's own voice picks up instantly — narration never just stops |

The spoken word is highlighted live on screen as it plays, and a short vibration cue fires on tap and when speech starts.

---

## 🛡️ Built to never go silent

This is a safety tool — so reliability isn't a nice-to-have. Every one of these was found and fixed against **real device testing**, not assumptions:

<table>
<tr><td width="26px">🗣️</td><td><b>Every tap always says something</b> — even on failure. No key, offline, rate-limited, camera not ready, a stuck request — every path is <i>spoken</i>, not just shown on screen. A blind user can't see error text, so a silent tap is indistinguishable from a broken one.</td></tr>
<tr><td>✂️</td><td><b>Narration never gets cut off.</b> The watchdog tracks <i>time since the last real progress</i> (15s), not total time since the tap — so a naturally long, successfully-playing description is never killed mid-sentence. A 90s backstop guards the rare pathological case.</td></tr>
<tr><td>🚦</td><td><b>Rate limits are respected before Google enforces them.</b> Requests are capped client-side under Gemini's real per-minute ceiling, and the budget survives a page reload — no more losing track mid-demo.</td></tr>
<tr><td>🔁</td><td><b>One smart retry, never a retry storm.</b> Network hiccups retry once with a smaller image; a bad key or dead model fails immediately instead of hammering something that can't succeed.</td></tr>
<tr><td>🧩</td><td><b>Chunk-level resilience.</b> If one speech chunk fails, the browser voice picks up just that sentence — the safety-critical last instruction never silently vanishes.</td></tr>
<tr><td>⏳</td><td><b>Silence ≠ broken.</b> A spoken "Still thinking…" cue fires (at zero extra API cost) if anything takes over 4 seconds, so a slow connection never reads as a freeze.</td></tr>
<tr><td>🛑</td><td><b>Stop always works.</b> The tap-to-stop path is a pure synchronous handler — it works even if everything else is stuck.</td></tr>
</table>

---

## 🚀 Running it locally

No build step. It's plain HTML, CSS, and JS.

```bash
# 1 — grab a free Gemini API key
open https://aistudio.google.com/apikey

# 2 — add it locally (this file is gitignored, your key stays on your machine)
cp config.example.js config.js
# → paste your key into config.js

# 3 — serve the folder (camera access needs https:// or localhost)
npx serve .
# or
python3 -m http.server 8000
```

Open the local URL on your phone or laptop, allow camera access, and tap the button. 🎉

---

## 🌐 Deploying

Drag-and-drop the whole folder — **including your filled-in `config.js`** — onto:

<div align="center">

[![Vercel](https://img.shields.io/badge/Deploy-Vercel-000000?style=for-the-badge&logo=vercel)](https://vercel.com/new)
[![Netlify](https://img.shields.io/badge/Deploy-Netlify-00C7B7?style=for-the-badge&logo=netlify&logoColor=white)](https://app.netlify.com/drop)

</div>

No config needed — it's static files, and both platforms give you HTTPS automatically (required for camera access).

> ⚠️ **Restrict your key before deploying.** Your deployed `config.js` ships the key to anyone who opens the page. In [Google AI Studio](https://aistudio.google.com/apikey) → your key → **Edit** → restrict to HTTP referrers → add your deployed domain (e.g. `https://your-app.netlify.app/*`). Now the key only works from your site, even if someone finds it.

---

## 📋 Good to know

- 📷 **Camera:** rear camera on phones/tablets, front + mirrored on laptops — detected by real touch capability, not OS sniffing. Desktop actively skips linked-phone virtual cameras (Phone Link, Continuity Camera, DroidCam...) so it always lands on your real webcam. Manual switch available in **Settings**.
- 🔊 **No hardware volume-button trigger** — browsers don't expose that event for security reasons. Use the on-screen button or <kbd>Space</kbd>.
- 👆 **Tap-to-describe only** — no background polling, so every Gemini call is a deliberate, visible action (kind to your free-tier quota).
- 🔐 `config.js` never reaches the public repo — only `config.example.js` (a placeholder) is committed.

---

<div align="center">

**Apache 2.0 Licensed** — see [`LICENSE`](./LICENSE)

*Made for the PixelForge AI Hackathon* 🏆

</div>
