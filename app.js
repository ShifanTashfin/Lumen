// elements
const video = document.getElementById('video');
const canvas = document.getElementById('canvas');
const beaconBtn = document.getElementById('beaconBtn');
const panelText = document.getElementById('panelText');
const statusPill = document.getElementById('statusPill');
const statusDot = document.getElementById('statusDot');
const statusText = document.getElementById('statusText');
const ttsAudio = document.getElementById('ttsAudio');

const settingsBtn = document.getElementById('settingsBtn');
const drawer = document.getElementById('drawer');
const drawerBackdrop = document.getElementById('drawerBackdrop');
const drawerSave = document.getElementById('drawerSave');
const voiceRate = document.getElementById('voiceRate');
const switchCamDrawerBtn = document.getElementById('switchCamDrawerBtn');

// key comes from config.js, gitignored so it never hits the repo
const apiKey = (typeof GEMINI_API_KEY !== 'undefined' && GEMINI_API_KEY !== 'PASTE_YOUR_KEY_HERE')
  ? GEMINI_API_KEY
  : '';
let rate = parseFloat(localStorage.getItem('lumen_rate') || '1.1');
let busy = false;
let currentStream = null;
let videoDevices = [];
let currentDeviceIndex = 0;
let lastCameraFacing = 'user';

voiceRate.value = rate;

// ===================== camera =====================

function preferredFacingMode() {
  const ua = navigator.userAgent || '';
  // pointer/hover check catches phones+tablets on any OS, not just UA sniffing
  const isTouchPrimary = window.matchMedia && window.matchMedia('(pointer: coarse) and (hover: none)').matches;
  const isMobileUA = /Android|iPhone|iPod|iPad|Mobile|Tablet|Silk|Kindle/i.test(ua);
  const isTouchMac = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1; // iPadOS reports as Mac
  return (isTouchPrimary || isMobileUA || isTouchMac) ? 'environment' : 'user';
}

// skip any linked-phone virtual cams (Phone Link, Continuity Camera, DroidCam, Camo...)
const PHONE_LINK_PATTERN = /phone|iphone|android|continuity|camo|droidcam|epoccam|link to windows|ivcam|virtual/i;
const BACK_HINTS = /back|rear|environment/i;
const FRONT_HINTS = /front|user|face|integrated|built.?in|facetime/i;

async function listVideoDevices() {
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices.filter(d => d.kind === 'videoinput');
  } catch {
    return [];
  }
}

// if we already have permission, labels are visible right away and we can
// grab the right device directly without ever touching the phone-link cam
async function selectCamera(desiredFacing) {
  let devices = await listVideoDevices();
  const hasLabels = devices.some(d => d.label);

  if (!hasLabels) {
    // first time ever asking — one unavoidable generic request
    let temp;
    try {
      temp = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: desiredFacing } }, audio: false });
    } catch {
      temp = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
    }
    const label = temp.getVideoTracks()[0]?.label || '';
    if (!PHONE_LINK_PATTERN.test(label)) return temp;
    temp.getTracks().forEach(t => t.stop());
    devices = await listVideoDevices();
  }

  const nonPhoneLink = devices.filter(d => !PHONE_LINK_PATTERN.test(d.label || ''));
  const pool = nonPhoneLink.length ? nonPhoneLink : devices;

  const hints = desiredFacing === 'environment' ? BACK_HINTS : FRONT_HINTS;
  pool.sort((a, b) => {
    const aScore = hints.test(a.label || '') ? 0 : 1;
    const bScore = hints.test(b.label || '') ? 0 : 1;
    return aScore - bScore;
  });

  for (const device of pool) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: device.deviceId
          ? { deviceId: { exact: device.deviceId } }
          : { facingMode: { ideal: desiredFacing } },
        audio: false
      });
      const label = stream.getVideoTracks()[0]?.label || '';
      if (PHONE_LINK_PATTERN.test(label)) {
        stream.getTracks().forEach(t => t.stop());
        continue;
      }
      return stream;
    } catch {
      continue;
    }
  }

  return navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: desiredFacing } }, audio: false });
}

function applyStream(stream, mirror) {
  if (currentStream) currentStream.getTracks().forEach(t => t.stop());
  currentStream = stream;
  video.classList.remove('ready');
  video.srcObject = stream;
  video.classList.toggle('mirror', !!mirror);
}

video.addEventListener('loadedmetadata', () => {
  video.classList.add('ready'); // wait for real dimensions before showing — no flash
});

async function startCamera() {
  setStatus('idle', 'Starting camera…');
  const facingMode = preferredFacingMode();
  lastCameraFacing = facingMode;
  try {
    const stream = await selectCamera(facingMode);
    applyStream(stream, facingMode === 'user');
    setStatus('idle', 'Ready');
    await refreshDeviceList();
  } catch (err) {
    setStatus('error', 'Camera blocked — tap to retry');
    panelText.textContent = "Lumen can't reach the camera. Check your browser's camera permission for this site, then tap the status bar to retry.";
  }
}

async function refreshDeviceList() {
  const devices = await listVideoDevices();
  videoDevices = devices.filter(d => !PHONE_LINK_PATTERN.test(d.label || ''));
  if (!videoDevices.length) videoDevices = devices;
  switchCamDrawerBtn.hidden = videoDevices.length < 2;
  const activeId = currentStream && currentStream.getVideoTracks()[0]?.getSettings().deviceId;
  const idx = videoDevices.findIndex(d => d.deviceId === activeId);
  if (idx > -1) currentDeviceIndex = idx;
}

async function switchCamera() {
  if (videoDevices.length < 2) return;
  currentDeviceIndex = (currentDeviceIndex + 1) % videoDevices.length;
  const next = videoDevices[currentDeviceIndex];
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { deviceId: { exact: next.deviceId } },
      audio: false
    });
    const label = (next.label || '').toLowerCase();
    const looksFront = FRONT_HINTS.test(label) || (!BACK_HINTS.test(label) && lastCameraFacing === 'user');
    if (BACK_HINTS.test(label)) lastCameraFacing = 'environment';
    else if (FRONT_HINTS.test(label)) lastCameraFacing = 'user';
    applyStream(stream, looksFront);
  } catch {
    setStatus('error', 'Switch failed');
  }
}

switchCamDrawerBtn.addEventListener('click', switchCamera);

statusPill.addEventListener('click', () => {
  if (statusDot.classList.contains('error')) startCamera();
});

function setStatus(state, text) {
  statusDot.className = 'status-dot' + (state === 'live' ? ' live' : state === 'error' ? ' error' : '');
  statusText.textContent = text;
}

// ===================== frame capture =====================
// downscale before sending — faster round trip, cheaper per call
const MAX_DIM = 640;
const MAX_DIM_RETRY = 480; // smaller/more compressed on retry — a weak
// connection that timed out once needs a lighter upload, not an identical one

function captureFrame(maxDim = MAX_DIM, quality = 0.75) {
  const vw = video.videoWidth, vh = video.videoHeight;
  if (!vw || !vh) return null;
  const scale = Math.min(1, maxDim / Math.max(vw, vh));
  const w = Math.round(vw * scale), h = Math.round(vh * scale);
  canvas.width = w;
  canvas.height = h;
  canvas.getContext('2d').drawImage(video, 0, 0, w, h);
  return canvas.toDataURL('image/jpeg', quality).split(',')[1];
}

// ===================== gemini vision =====================

const GEMINI_URL = key => `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.6-flash:generateContent?key=${key}`;

// hazard first (safety-critical, matches real orientation & mobility guiding practice),
// then a fuller picture of the room, then everything else, then one instruction —
// with an explicit length target so it's neither a one-liner nor a wall of text
const NARRATION_PROMPT = `You are a warm, attentive human guide walking beside a blind person, describing their surroundings in real time so they can move confidently and safely. Looking at this single photo taken from their point of view, describe the scene like a caring, detail-oriented companion would — in 6 to 9 natural, flowing sentences, roughly 90 to 160 words. Don't pad it with filler, but don't give a one-line summary either — every sentence should add real, useful detail.

Structure it like this:
1. Start immediately with the single closest obstacle or hazard directly ahead — name it, its direction (left, right, or straight ahead), and its distance (close, a few steps away, farther off). This comes first because it matters most for safety.
2. Then paint a fuller picture of the overall setting — what kind of space it is and what's generally in it.
3. Go through the other notable objects, furniture, people, doors, stairs, curbs, or readable text/signage, each with a clear direction relative to the person, roughly ordered nearest to farthest. Only describe what you can clearly and confidently see — never guess at or invent anything blurry, out of frame, or far to the side.
4. End with one clear, concrete instruction on how to move forward from here — which direction to step or turn, how far, and around what. Not a vague safety platitude like "proceed with caution" — an actual next move, e.g. "step slightly left to go around the table, then you're clear to keep walking forward" or "stop here — there's a curb right at your feet."

Speak naturally and warmly, like a trusted friend guiding them — not a robot listing facts. No preamble, no "I see" or "the image shows" — begin directly with the description.`;

async function callGemini(attempt = 0) {
  // fresh capture each attempt: the scene may have moved while the first
  // attempt was in flight, and a retry uses a smaller/lighter image so a
  // weak connection that timed out once gets a real shot at succeeding
  const imageBase64 = attempt === 0 ? captureFrame() : captureFrame(MAX_DIM_RETRY, 0.6);
  if (!imageBase64) throw new Error('Camera not ready');
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch(GEMINI_URL(apiKey), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        contents: [{
          parts: [
            { text: NARRATION_PROMPT },
            { inline_data: { mime_type: 'image/jpeg', data: imageBase64 } }
          ]
        }],
        generationConfig: {
          maxOutputTokens: 550,
          temperature: 0.2,
          thinkingConfig: { thinkingLevel: 'low' } // minimizes hidden reasoning tokens — faster, and stops them eating the visible answer's budget
        }
      })
    });
    clearTimeout(timeoutId);
    if (!res.ok) {
      const errBody = await res.text();
      throw new Error(`API ${res.status}: ${errBody.slice(0, 140)}`);
    }
    return await res.json();
  } catch (err) {
    clearTimeout(timeoutId);
    // only retry a genuine network/timeout hiccup — a bad key, missing model,
    // or rate limit will just fail the same way again, so don't waste time on it
    const transient = err.name === 'AbortError' || /failed to fetch|network/i.test(err.message || '');
    if (transient && attempt < 1) return callGemini(attempt + 1);
    throw err;
  }
}

// Real usage data showed 429s at ~35 total requests in a day — nowhere near
// any published daily cap. That means the free tier's binding constraint
// here is a low PER-MINUTE limit, not a daily one, and each tap already
// costs multiple Gemini calls (1 vision + ~1-2 TTS chunks). So the budget
// paces taps further apart rather than just capping a count.
//
// MAX_PER_MINUTE is set deliberately *under* Gemini's real per-minute cap,
// so our own throttle trips first with a calm "catching a breath" message
// instead of the app ever surfacing a genuine 429 from Google.
const MIN_GAP_MS = 2500;
const MAX_PER_MINUTE = 4;

// Persisted to localStorage: an in-memory-only log forgets everything on a
// page reload, even though Google's server-side per-minute window hasn't
// reset — so a reload mid-testing let a request through that then got a
// real 429. Loading the recent log back in on startup keeps the client's
// own budget honest across reloads.
const REQUEST_LOG_KEY = 'lumen_request_log';

function loadRequestLog() {
  try {
    const raw = JSON.parse(localStorage.getItem(REQUEST_LOG_KEY) || '[]');
    const now = Date.now();
    // only the last 60s is ever relevant to the budget — no point carrying
    // forward anything older, even if storage somehow has stale entries
    return Array.isArray(raw) ? raw.filter(t => typeof t === 'number' && now - t <= 60000) : [];
  } catch {
    return []; // storage unavailable/blocked — falls back to in-memory-only throttling
  }
}

function saveRequestLog() {
  try { localStorage.setItem(REQUEST_LOG_KEY, JSON.stringify(requestTimestamps)); } catch { /* ignore — throttle still works for this session */ }
}

const requestTimestamps = loadRequestLog();
let lastRequestAt = requestTimestamps.length ? requestTimestamps[requestTimestamps.length - 1] : 0;

function withinBudget() {
  const now = Date.now();
  if (now - lastRequestAt < MIN_GAP_MS) return false;
  while (requestTimestamps.length && now - requestTimestamps[0] > 60000) requestTimestamps.shift();
  return requestTimestamps.length < MAX_PER_MINUTE;
}

// MASTER_DEADLINE_MS now measures "no genuine progress for N seconds", not
// total narration time — see bumpWatchdog(). A ~130-word narration alone
// takes ~45-50s to speak at normal pace, so a flat total-time deadline here
// was cutting off nearly every multi-sentence narration partway through.
// 15s of true silence (no vision result, no chunk starting, no audio tick)
// is a much tighter, more honest "actually stuck" signal.
const MASTER_DEADLINE_MS = 15000;
// Last-resort circuit breaker only — not the primary mechanism. Guards
// against a pathological "always juuust barely progressing" case. 90s is
// intentionally generous; it should essentially never fire in practice.
const ABSOLUTE_DEADLINE_MS = 90000;
const STALE_ON_VISIBLE_MS = 45000;
// set after a 429 from the vision call so repeated taps during an active
// rate-limit window get a calm status message instead of hammering the API
let visionCooldownUntil = 0;
let operationStartedAt = 0;
let absoluteDeadlineAt = 0;
let watchdogInterval = null;

function stopWatchdog() {
  if (watchdogInterval) {
    clearInterval(watchdogInterval);
    watchdogInterval = null;
  }
}

// Called at every point where genuine progress happens (vision result in,
// a chunk's audio starting, an active chunk still ticking along) so the
// "no progress" deadline never fires against a narration that is actually,
// continuously succeeding — only a real stall goes untouched long enough
// to hit MASTER_DEADLINE_MS.
function bumpWatchdog() {
  operationStartedAt = Date.now();
}

function recoverFromStuckState(reason) {
  console.warn('Lumen recoverFromStuckState:', reason);
  stopWatchdog();
  operationStartedAt = 0;
  absoluteDeadlineAt = 0;
  stopPlayback();
  busy = false;
  beaconBtn.classList.remove('busy');
  beaconBtn.classList.remove('speaking');
  setStatus('error', 'Error');
  announce('That took too long — tap the button to try again.');
  clearHighlight();
}

function startWatchdog() {
  stopWatchdog();
  operationStartedAt = Date.now();
  // poll every ~1s against a wall-clock deadline — far more robust against
  // iOS Safari throttling a single long-delay setTimeout into never firing
  watchdogInterval = setInterval(() => {
    if (!operationStartedAt) return;
    const noProgress = Date.now() - operationStartedAt >= MASTER_DEADLINE_MS;
    // absolute ceiling is a pure backstop against pathological "always
    // juuust barely progressing" cases — should essentially never fire
    const pastAbsoluteCeiling = absoluteDeadlineAt && Date.now() >= absoluteDeadlineAt;
    if (noProgress || pastAbsoluteCeiling) {
      recoverFromStuckState(pastAbsoluteCeiling && !noProgress ? 'absolute-ceiling' : 'deadline');
    }
  }, 1000);
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  if (!busy || !operationStartedAt) return;
  if (Date.now() - operationStartedAt > STALE_ON_VISIBLE_MS) {
    recoverFromStuckState('visible-stale');
  }
});

async function describeScene() {
  if (busy) return;
  if (!apiKey) {
    setStatus('error', 'No API key');
    announce('No Gemini API key found. Add it to config.js and reload.');
    return;
  }
  if (!navigator.onLine) {
    setStatus('error', 'Error');
    announce("You're offline — reconnect and try again.");
    return;
  }
  if (Date.now() < visionCooldownUntil) {
    const secsLeft = Math.ceil((visionCooldownUntil - Date.now()) / 1000);
    setStatus('error', 'Rate limited');
    announce(`Gemini's rate limit is still active — try again in about ${secsLeft} seconds.`);
    return;
  }
  if (!withinBudget()) {
    announce('Catching a breath — try again in a few seconds.');
    return;
  }

  const imageBase64 = captureFrame();
  if (!imageBase64) {
    announce("Camera isn't ready yet — one second.");
    return;
  }

  busy = true;
  lastRequestAt = Date.now();
  requestTimestamps.push(lastRequestAt);
  saveRequestLog();
  beaconBtn.classList.add('busy');
  setStatus('live', 'Describing');
  playbackToken++;
  const myToken = playbackToken;
  resetDescription();
  absoluteDeadlineAt = Date.now() + ABSOLUTE_DEADLINE_MS; // set once, never reset — pure backstop
  startWatchdog();

  // if a slow connection makes this take a while, say so — out loud, not
  // just as on-screen text. A blind user staring at silence for 10-25s has
  // no way to tell "still working" from "frozen," and this costs no Gemini
  // calls at all since it uses the browser's own speech engine.
  const reassureTimer = setTimeout(() => {
    if (myToken === playbackToken) {
      setStatus('live', 'Still thinking…');
      try {
        speechSynthesis.cancel();
        speechSynthesis.speak(new SpeechSynthesisUtterance('Still thinking…'));
      } catch { /* speechSynthesis unsupported — status text is the fallback */ }
    }
  }, 4000);

  let hadError = false;
  try {
    const data = await callGemini();
    if (myToken !== playbackToken) return;
    bumpWatchdog(); // vision call succeeded — real progress, reset the "no progress" clock
    const parts = data?.candidates?.[0]?.content?.parts || [];
    const description = parts.map(p => p.text || '').join('').trim()
      || "Couldn't make that out — try pointing a little closer.";
    clearTimeout(reassureTimer);
    speechSynthesis.cancel(); // stop any "still thinking" cue before real narration starts
    if (myToken === playbackToken) await speak(description, myToken);
    // last-resort safety net: if nothing ever actually got spoken (e.g. every
    // TTS path failed and speechSynthesis itself is unsupported), announce()
    // still shows the text and makes one more attempt to speak it — a tap
    // should never end in total silence with no on-screen text either.
    if (myToken === playbackToken && !currentDescriptionLength) announce(description);
  } catch (err) {
    console.error(err);
    if (myToken === playbackToken) {
      hadError = true;
      speechSynthesis.cancel(); // stop any "still thinking" cue before announcing the problem
      setStatus('error', 'Error');
      const raw = (err && err.message) || '';
      let hint = "Couldn't reach Gemini — check your internet connection, or that your site's exact URL is on the allowed list for the API key.";
      if (/API 40[13]/.test(raw)) hint = "Gemini rejected the API key — check it's correct in config.js and that this site's exact URL is on its allowed list.";
      else if (/API 404/.test(raw)) hint = "Gemini couldn't find that model — it may not be enabled for this API key yet, or it's been retired.";
      else if (/API 429/.test(raw)) {
        const looksDaily = /day|daily|perday/i.test(raw);
        visionCooldownUntil = Date.now() + (looksDaily ? 5 * 60000 : 65000);
        hint = looksDaily
          ? "Gemini's free daily limit is used up — it resets at midnight Pacific, or add billing in Google AI Studio for higher limits."
          : "Gemini's per-minute limit was hit — wait about a minute and try again.";
      }
      else if (!navigator.onLine) hint = "You're offline — reconnect and try again.";
      // announced out loud, not just shown — a blind user has no way to see
      // this text, so a tap that only updates the panel is a silent failure
      announce(hint);
    }
  } finally {
    clearTimeout(reassureTimer);
    // only this request may clear busy — a stale finally must not unlock
    // (or worse, block) a newer tap that already took over
    if (myToken === playbackToken) {
      stopWatchdog();
      operationStartedAt = 0;
      absoluteDeadlineAt = 0;
      busy = false;
      beaconBtn.classList.remove('busy');
      beaconBtn.classList.remove('speaking');
      // don't clobber an Error status we just set above — only settle back
      // to Ready when this request actually succeeded
      if (!hadError && ttsAudio.paused && !speechSynthesis.speaking) setStatus('idle', 'Ready');
      clearHighlight();
    }
  }
}

// ===================== description text + live word sync =====================
// splits text into word spans so we can highlight + auto-scroll to whatever
// word is roughly being spoken right now, based on playback position
let currentDescriptionLength = 0;
// cached once per renderDescription() so highlightAt() never has to touch
// the DOM to search — critical on wide/laptop layouts with lots of spans
let currentSpans = [];

function renderDescription(text) {
  panelText.innerHTML = '';
  currentDescriptionLength = text.length;
  currentSpans = [];
  activeSpanEl = null;
  activeSpanIndex = -1;
  const tokens = text.split(/(\s+)/);
  let pos = 0;
  tokens.forEach(token => {
    if (/^\s+$/.test(token)) {
      panelText.appendChild(document.createTextNode(token));
    } else if (token.length) {
      const span = document.createElement('span');
      span.textContent = token;
      const start = pos, end = pos + token.length;
      span.dataset.start = start;
      span.dataset.end = end;
      panelText.appendChild(span);
      currentSpans.push({ start, end, el: span });
    }
    pos += token.length;
  });
}

function resetDescription() {
  panelText.innerHTML = '';
  currentDescriptionLength = 0;
  currentSpans = [];
  activeSpanEl = null;
  activeSpanIndex = -1;
}

let activeSpanEl = null;
let activeSpanIndex = -1;
// Speech only ever moves forward, so on every tick we first check if we're
// still inside the currently-active span (the common case — zero DOM work),
// and otherwise scan forward from there rather than re-querying the whole
// DOM. Only the (at most) two spans that actually change get touched.
function highlightAt(charIndex) {
  if (!currentSpans.length) return;
  if (activeSpanIndex > -1) {
    const cur = currentSpans[activeSpanIndex];
    if (charIndex >= cur.start && charIndex < cur.end) return; // unchanged, skip all DOM work
  }
  const startFrom = activeSpanIndex > -1 ? activeSpanIndex : 0;
  let idx = -1;
  for (let i = startFrom; i < currentSpans.length; i++) {
    if (charIndex >= currentSpans[i].start && charIndex < currentSpans[i].end) { idx = i; break; }
  }
  if (idx === -1) {
    // charIndex went backwards (rare — e.g. a seek) — fall back to a full scan
    for (let i = 0; i < startFrom; i++) {
      if (charIndex >= currentSpans[i].start && charIndex < currentSpans[i].end) { idx = i; break; }
    }
  }
  if (idx === -1 || idx === activeSpanIndex) return;
  if (activeSpanEl) activeSpanEl.classList.remove('active');
  const matched = currentSpans[idx];
  matched.el.classList.add('active');
  matched.el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
  activeSpanEl = matched.el;
  activeSpanIndex = idx;
}

function clearHighlight() {
  if (activeSpanEl) activeSpanEl.classList.remove('active');
  activeSpanEl = null;
  activeSpanIndex = -1;
}

function buzz(pattern) {
  if ('vibrate' in navigator) {
    try { navigator.vibrate(pattern); } catch { /* not supported, skip */ }
  }
}

// ===================== gemini text-to-speech =====================
// real generated audio instead of the browser's speechSynthesis — this is
// what actually fixes the mobile cutoff bug and the robotic desktop voice,
// since neither one ever touches the flaky built-in speech engine
const GEMINI_TTS_URL = key => `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-tts-preview:generateContent?key=${key}`;

// Gemini TTS (especially preview models) can have a much tighter rate limit
// than the vision call. Once we see a 429 from it, stop spending time/quota
// retrying it and go straight to the browser voice for a while — this is
// what keeps a rate-limited session usable instead of stalling every tap.
const TTS_COOLDOWN_MS = 180000;
let ttsCooldownUntil = 0;

async function synthesizeSpeech(text, attempt = 0) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 6000);
  try {
    const res = await fetch(GEMINI_TTS_URL(apiKey), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        contents: [{ parts: [{ text: `Say this gently and clearly, at an unhurried, natural pace, the way someone would quietly read directions to a friend: ${text}` }] }],
        generationConfig: {
          responseModalities: ['AUDIO'],
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Achernar' } } }
        }
      })
    });
    clearTimeout(timeoutId);
    if (!res.ok) {
      const errBody = await res.text();
      if (res.status === 429) ttsCooldownUntil = Date.now() + TTS_COOLDOWN_MS;
      throw new Error(`TTS ${res.status}: ${errBody.slice(0, 140)}`);
    }
    const data = await res.json();
    const part = data?.candidates?.[0]?.content?.parts?.[0];
    const inline = part?.inlineData || part?.inline_data;
    if (!inline?.data) throw new Error('TTS returned no audio');
    return { base64: inline.data, mimeType: inline.mimeType || inline.mime_type || 'audio/L16;rate=24000' };
  } catch (err) {
    clearTimeout(timeoutId);
    const transient = err.name === 'AbortError' || /failed to fetch|network/i.test(err.message || '');
    if (transient && attempt < 1) return synthesizeSpeech(text, attempt + 1); // 1 retry — fail fast
    throw err;
  }
}

// Gemini TTS returns raw 16-bit PCM — wrap it in a WAV header so <audio> can play it
function pcmBase64ToWavBlob(base64, sampleRate, numChannels = 1, bitsPerSample = 16) {
  const binary = atob(base64);
  const pcmBytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) pcmBytes[i] = binary.charCodeAt(i);

  const blockAlign = numChannels * bitsPerSample / 8;
  const byteRate = sampleRate * blockAlign;
  const buffer = new ArrayBuffer(44 + pcmBytes.length);
  const view = new DataView(buffer);

  const writeStr = (offset, str) => { for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i)); };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + pcmBytes.length, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeStr(36, 'data');
  view.setUint32(40, pcmBytes.length, true);
  new Uint8Array(buffer, 44).set(pcmBytes);

  return new Blob([buffer], { type: 'audio/wav' });
}

function parseSampleRate(mimeType) {
  const match = /rate=(\d+)/.exec(mimeType || '');
  return match ? Number(match[1]) : 24000;
}

// iOS blocks .play() unless it's unlocked by a real user gesture first —
// same rule as speechSynthesis. Fire a silent clip synchronously on first tap.
const SILENT_WAV = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=';
let audioUnlocked = false;
function unlockAudio() {
  if (audioUnlocked) return;
  try {
    ttsAudio.src = SILENT_WAV;
    const p = ttsAudio.play();
    if (p && p.catch) p.catch(() => {});
  } catch { /* ignore */ }
  audioUnlocked = true;
}

let currentAudioUrl = null;
let playbackToken = 0; // bumped on every stop/new speak — lets stale chunk loops know to bail out
function stopPlayback() {
  playbackToken++;
  ttsAudio.pause();
  ttsAudio.currentTime = 0;
  if (currentAudioUrl) { URL.revokeObjectURL(currentAudioUrl); currentAudioUrl = null; }
  speechSynthesis.cancel();
  clearHighlight();
}

function playAudioBlob(blob, charOffset = 0, chunkLength = currentDescriptionLength, myToken = playbackToken) {
  return new Promise((resolve) => {
    if (currentAudioUrl) URL.revokeObjectURL(currentAudioUrl);
    currentAudioUrl = URL.createObjectURL(blob);
    ttsAudio.src = currentAudioUrl;
    ttsAudio.playbackRate = rate;

    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(safetyTimer);
      ttsAudio.removeEventListener('timeupdate', onTimeUpdate);
      ttsAudio.removeEventListener('ended', onEnded);
      ttsAudio.removeEventListener('error', onEnded);
      ttsAudio.removeEventListener('pause', onPause);
      resolve();
    };

    const onTimeUpdate = () => {
      if (myToken !== playbackToken) { finish(); return; }
      bumpWatchdog(); // audio is actively advancing — keeps a single long chunk from tripping the deadline
      if (!ttsAudio.duration) return;
      const ratio = ttsAudio.currentTime / ttsAudio.duration;
      highlightAt(charOffset + Math.floor(ratio * chunkLength));
    };
    const onEnded = () => finish();
    const onPause = () => { if (myToken !== playbackToken) finish(); };

    // Hard safety net: if playback ever silently stalls (malformed audio,
    // a backgrounded tab, a browser quirk) this guarantees we move on
    // instead of hanging forever — this is what was causing the freeze.
    const safetyTimer = setTimeout(finish, Math.max(6000, chunkLength * 80));

    ttsAudio.addEventListener('timeupdate', onTimeUpdate);
    ttsAudio.addEventListener('ended', onEnded);
    ttsAudio.addEventListener('error', onEnded);
    ttsAudio.addEventListener('pause', onPause);

    ttsAudio.play().catch(finish);
  });
}

// Preview TTS models can silently truncate a single long request, so we
// still split into a few chunks rather than sending the whole thing in one
// call — but keep chunks reasonably large (2-3 sentences) rather than tiny,
// since every extra chunk is another full network round trip. Fewer round
// trips means fewer places for a slow/flaky connection to cause a stall.
function splitIntoChunks(text, maxChars = 600) {
  const sentences = text.match(/[^.!?]+[.!?]+(\s+|$)/g) || [text];
  const chunks = [];
  let current = '';
  for (const s of sentences) {
    if (current && (current + s).length > maxChars) {
      chunks.push(current.trim());
      current = s;
    } else {
      current += s;
    }
  }
  if (current.trim()) chunks.push(current.trim());
  return chunks;
}

async function speakChunksWithGemini(text, myToken) {
  const chunks = splitIntoChunks(text);
  let offset = 0;
  const chunkOffsets = chunks.map(c => { const o = offset; offset += c.length + 1; return o; });

  let anyPlayed = false;
  let nextPromise = synthesizeSpeech(chunks[0]).catch(err => ({ error: err }));

  for (let i = 0; i < chunks.length; i++) {
    if (myToken !== playbackToken) return; // cancelled — a stop or a newer speak() took over
    const chunkReassure = setTimeout(() => {
      if (myToken === playbackToken) setStatus('live', 'Still thinking…');
    }, 3500);
    const result = await nextPromise;
    clearTimeout(chunkReassure);
    if (myToken !== playbackToken) return;

    if (i + 1 < chunks.length) {
      // prefetch next chunk while this one plays — failures here are caught
      // the same way, so one bad chunk never blocks the ones after it
      nextPromise = synthesizeSpeech(chunks[i + 1]).catch(err => ({ error: err }));
    }

    if (result.error) {
      console.warn(`Chunk ${i + 1}/${chunks.length} failed via Gemini, speaking it with the browser voice instead:`, result.error);
      if (!anyPlayed) {
        buzz([20, 30, 20]);
        beaconBtn.classList.add('speaking');
        renderDescription(text);
        anyPlayed = true;
      }
      setStatus('live', 'Speaking');
      bumpWatchdog(); // this chunk's audio is about to actually start — real progress
      // don't drop this sentence — a skipped LAST chunk would silently lose
      // the safety-critical "how to move forward" instruction the prompt
      // always puts at the end
      await speakChunkViaBrowserVoice(chunks[i], chunkOffsets[i], myToken);
      if (myToken !== playbackToken) return;
      continue;
    }

    const blob = pcmBase64ToWavBlob(result.base64, parseSampleRate(result.mimeType));
    if (!anyPlayed) {
      buzz([20, 30, 20]);
      beaconBtn.classList.add('speaking');
      renderDescription(text);
      anyPlayed = true;
    }
    setStatus('live', 'Speaking'); // reassert after any "Still thinking…" wait
    bumpWatchdog(); // this chunk's audio is about to actually start — real progress
    await playAudioBlob(blob, chunkOffsets[i], chunks[i].length, myToken);
    if (myToken !== playbackToken) return;
  }

  if (!anyPlayed) throw new Error('All TTS chunks failed'); // triggers the browser-voice fallback in speak()
}

// browser TTS as a last-resort fallback if the Gemini TTS call itself fails
const FEMALE_VOICE_PATTERN = /female|zira|samantha|victoria|susan|karen|moira|tessa|fiona|serena|allison|ava|emma|joanna|salli|kimberly|ivy|aria|jenny|natasha|olivia/i;
const NATURAL_VOICE_PATTERN = /natural|neural|online/i;
let cachedVoice = null;
function pickVoice() {
  const voices = speechSynthesis.getVoices();
  if (!voices.length) return null;
  const enVoices = voices.filter(v => /^en/i.test(v.lang));
  const pool = enVoices.length ? enVoices : voices;
  return pool.find(v => NATURAL_VOICE_PATTERN.test(v.name) && FEMALE_VOICE_PATTERN.test(v.name))
      || pool.find(v => NATURAL_VOICE_PATTERN.test(v.name))
      || pool.find(v => FEMALE_VOICE_PATTERN.test(v.name))
      || pool.find(v => v.localService)
      || pool[0];
}
if ('speechSynthesis' in window) {
  cachedVoice = pickVoice();
  speechSynthesis.onvoiceschanged = () => { cachedVoice = pickVoice(); };
}

// Guarantees SOMETHING is always spoken out loud, on every single tap —
// including every guard clause and every failure path. Silent on-screen
// text is functionally invisible to a blind user: a tap that only updates
// panelText looks, from their perspective, exactly like a tap that did
// nothing at all. This never touches Gemini quota — it's pure browser
// speechSynthesis, so it works even when Gemini itself is fully down.
function announce(text) {
  renderDescription(text);
  if (!('speechSynthesis' in window)) return;
  try {
    speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.rate = rate;
    utter.pitch = 1.05;
    const voice = cachedVoice || pickVoice();
    if (voice) utter.voice = voice;
    speechSynthesis.speak(utter);
  } catch { /* speechSynthesis unsupported/blocked — the on-screen text is the fallback */ }
}

// used when a single Gemini TTS chunk fails mid-narration — speaks just
// that chunk's text via the browser voice, keeping highlighting in sync
// via charOffset, without disturbing the rest of the already-in-progress
// narration (no re-render, no re-vibrate, no cancelling other speech)
function speakChunkViaBrowserVoice(chunkText, charOffset, myToken) {
  return new Promise((resolve) => {
    if (!('speechSynthesis' in window)) { resolve(); return; }
    const utter = new SpeechSynthesisUtterance(chunkText);
    utter.rate = rate;
    utter.pitch = 1.05;
    const voice = cachedVoice || pickVoice();
    if (voice) utter.voice = voice;
    utter.onboundary = (e) => {
      if (myToken === playbackToken && typeof e.charIndex === 'number') highlightAt(charOffset + e.charIndex);
    };
    const done = () => resolve();
    utter.onend = done;
    utter.onerror = done;
    speechSynthesis.speak(utter);
  });
}

let keepAliveTimer = null;
function speakWithBrowserFallback(text) {
  return new Promise((resolve) => {
    if (!('speechSynthesis' in window)) { resolve(); return; }
    speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.rate = rate;
    utter.pitch = 1.05;
    const voice = cachedVoice || pickVoice();
    if (voice) utter.voice = voice;
    utter.onstart = () => {
      buzz([20, 30, 20]);
      beaconBtn.classList.add('speaking');
      setStatus('live', 'Speaking');
      renderDescription(text);
      bumpWatchdog(); // this is the whole-narration fallback path — starting is real progress too
      clearInterval(keepAliveTimer);
      keepAliveTimer = setInterval(() => { // Chrome's long-utterance cutoff bug workaround
        if (speechSynthesis.speaking && !speechSynthesis.paused) { speechSynthesis.pause(); speechSynthesis.resume(); }
      }, 5000);
    };
    utter.onboundary = (e) => { bumpWatchdog(); if (typeof e.charIndex === 'number') highlightAt(e.charIndex); };
    const done = () => { clearInterval(keepAliveTimer); resolve(); };
    utter.onend = done;
    utter.onerror = done;
    speechSynthesis.speak(utter);
  });
}

// speaks a complete, already-known string via Gemini TTS, falling back to
// the browser voice if that fails — used by the non-streaming safety path
async function speak(text, myToken) {
  if (Date.now() < ttsCooldownUntil) {
    // Gemini TTS quota was exhausted recently — don't waste time retrying it,
    // go straight to the browser voice until the cooldown clears
    await speakWithBrowserFallback(text);
    return;
  }
  try {
    await speakChunksWithGemini(text, myToken);
  } catch (err) {
    console.error('Gemini TTS failed, falling back to browser voice:', err);
    if (myToken === playbackToken) await speakWithBrowserFallback(text);
  }
}

// ===================== beacon =====================

function setPressed(isPressed) {
  beaconBtn.classList.toggle('pressed', isPressed);
}
beaconBtn.addEventListener('pointerdown', () => setPressed(true));
beaconBtn.addEventListener('pointerup', () => setPressed(false));
beaconBtn.addEventListener('pointerleave', () => setPressed(false));
beaconBtn.addEventListener('pointercancel', () => setPressed(false));

beaconBtn.addEventListener('click', () => {
  // fully synchronous stop path — never awaits, never reads async state
  const shouldStop = busy || !ttsAudio.paused || speechSynthesis.speaking;
  unlockAudio();
  buzz(15);
  if (shouldStop) {
    stopWatchdog();
    operationStartedAt = 0;
    absoluteDeadlineAt = 0;
    stopPlayback();
    busy = false;
    beaconBtn.classList.remove('speaking');
    beaconBtn.classList.remove('busy');
    setStatus('idle', 'Ready');
    return;
  }
  describeScene();
});

document.addEventListener('keydown', (e) => {
  if (e.code === 'Space' && document.activeElement.tagName !== 'INPUT') {
    e.preventDefault();
    beaconBtn.click();
  }
});

// ===================== settings drawer =====================

function openDrawer() {
  drawer.classList.add('open');
  drawerBackdrop.classList.add('open');
}
function closeDrawer() {
  drawer.classList.remove('open');
  drawerBackdrop.classList.remove('open');
}

settingsBtn.addEventListener('click', openDrawer);
drawerBackdrop.addEventListener('click', closeDrawer);

drawerSave.addEventListener('click', () => {
  unlockAudio();
  rate = parseFloat(voiceRate.value);
  localStorage.setItem('lumen_rate', rate);
  closeDrawer();
});

// ===================== init =====================
startCamera();
if (!apiKey) {
  setStatus('error', 'No API key');
  renderDescription('No Gemini API key found. Add it to config.js and reload.');
}
