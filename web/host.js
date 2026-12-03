// rei. — bridge between the page and the plug-in (JUCE WebBrowserComponent).
// In a normal browser this module does nothing (inPlugin = false) and the page keeps its
// simulated DAW. Inside the plug-in, the C++ side sends one 'reiFrame' event per frame with
// the host transport and a read-only analysis of the track's audio.
const J = (typeof window !== 'undefined' && window.__JUCE__ && window.__JUCE__.backend) || null;
export const inPlugin = !!J;

export const HOST = {
  playing: false, hasTransport: false, bpm: 120, ppq: 0, t: 0, startT: 0,
  rms: 0, peak: 0, clip: 0, sr: 48000, fd: new Uint8Array(1024), frames: 0,
  state: null, spr: null, cx: null, cy: null,
};

if (J) {
  J.addEventListener('reiFrame', f => {
    const now = performance.now() / 1000;
    HOST.hasTransport = !!f.hasTransport;
    HOST.bpm = f.bpm > 20 && f.bpm < 400 ? f.bpm : 120;
    if (HOST.hasTransport) {
      HOST.playing = !!f.playing;
      HOST.ppq = +f.ppq || 0;
    } else {
      // no transport (standalone app): music = signal present, beat from the wall clock
      const was = HOST.playing;
      HOST.playing = f.rms > 0.003 || (was && now - HOST.lastSig < 1.5);
      if (!was && HOST.playing) HOST.startT = now;
      HOST.ppq = (now - HOST.startT) * HOST.bpm / 60;
    }
    if (f.rms > 0.003) HOST.lastSig = now;
    HOST.t = now;
    if (typeof f.cx === 'number') { HOST.cx = f.cx; HOST.cy = f.cy; }
    HOST.rms = +f.rms || 0; HOST.peak = +f.peak || 0; HOST.clip = f.clip | 0; HOST.sr = f.sr || 48000;
    if (f.fd) { const s = atob(f.fd), n = Math.min(s.length, HOST.fd.length); for (let i = 0; i < n; i++) HOST.fd[i] = s.charCodeAt(i); }
    HOST.frames++;
  });
  // JS errors are forwarded to the plug-in log (useful when testing in a DAW)
  const log = m => { try { J.emitEvent('reiLog', { msg: String(m).slice(0, 2000) }); } catch (e) {} };
  window.addEventListener('error', e => log(`error: ${e.message} @ ${e.filename}:${e.lineno}`));
  window.addEventListener('unhandledrejection', e => log(`promise: ${e.reason && (e.reason.stack || e.reason.message) || e.reason}`));
  HOST.log = log;
}

/** Waits for the plug-in's saved state (settings + spectrum box) before the page restores itself. */
export function hostInit() {
  if (!J) return Promise.resolve();
  return new Promise(res => {
    let done = false;
    J.addEventListener('reiInit', d => {
      if (done) return; done = true;
      HOST.state = d && typeof d.state === 'string' && d.state ? d.state : null;
      HOST.spr = d && typeof d.spr === 'string' && d.spr ? d.spr : null;
      res();
    });
    J.emitEvent('reiHello', {});
    setTimeout(() => { if (!done) { done = true; res(); } }, 1500);
  });
}

/** Stores the settings inside the DAW project (plug-in state). */
export function hostSave(state, spr) {
  if (!J) return;
  if (state !== undefined) HOST.state = state;
  if (spr !== undefined) HOST.spr = spr;
  try { J.emitEvent('reiSave', { state: HOST.state || '', spr: HOST.spr || '' }); } catch (e) {}
}

/** Beats (quarter notes) since the song start, extrapolated between plug-in frames. */
export function hostBeats() {
  if (!HOST.playing) return 0;
  return HOST.ppq + Math.min(0.25, performance.now() / 1000 - HOST.t) * HOST.bpm / 60;
}

/** Overlay: tells the plug-in whether the cursor is over REI or the UI (else clicks go to the DAW). */
export function hostHit(on) {
  if (!J) return;
  try { J.emitEvent('reiHit', { on: !!on }); } catch (e) {}
}

/** Overlay (Windows): the areas that must stay visible and clickable, [[x, y, w, h], ...] in CSS px. */
export function hostRects(r) {
  if (!J) return;
  try { J.emitEvent('reiRects', { r }); } catch (e) {}
}
