// music + cursor hovering / rushing over REI / clicking: she must keep dancing, never surprised or annoyed
import { createREI } from '../../web/brain.js';
const S = { size: 1, animSpeed: 1, sens: 1, danceInt: .7, personality: process.argv[2] || 'calm', autonomous: true, mouse: true, sleepTimer: 40, autoMode: true };
const rei = createREI({ settings: S, rig: { HIP: 1.0104, LGX: .105, LGY: -.04, THIGH: .37, SHIN: .38 } });
const states = {}, faces = {}; let t = 0, beat = 0, bad = [];
for (let i = 0; i < 60 * 240; i++) {
  const dt = 1 / 60; t += dt; const playing = t > 5; if (playing) beat += dt * 140 / 60;
  const ph = Math.sin(t * 3), over = playing && (i % 600) < 400, rush = i % 97 === 0;
  const env = { now: t, dt, W: 1400, posX: 700, ppu: 84, playing, bpm: 140, beat: playing ? beat : undefined,
    audio: playing ? { rms: .25, peak: .6, clip: 0, bass: .6 + .3 * Math.max(0, Math.sin(beat * Math.PI)), mid: .4, high: .3 } : null,
    clipHold: false, dragging: false, airborne: false, sitStyle: 'edge', yawRel: 0,
    mouse: { x: 700 + ph * 30, idle: 0, near: true, close: over, over, dx: ph * .1, dy: 0, startle: rush } };
  if (playing && i % 31 === 0 && over) rei.event('click');
  const o = rei.update(dt, env);
  if (t > 12) { states[o.state] = (states[o.state] || 0) + 1; faces[o.expr || o.cell] = (faces[o.expr || o.cell] || 0) + 1;
    if (/surprised|annoyed/.test(o.state) || o.cell === 'annoyed') bad.push(`${t.toFixed(1)}s ${o.state} ${o.cell}`); }
}
console.log('states:', Object.entries(states).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${(v / 60).toFixed(0)}s`).join(', '));
console.log('anger/surprise while music + mouse on her:', bad.length ? bad.slice(0, 8).join(' | ') + ` (${bad.length} frames)` : 'none');
process.exit(bad.length ? 1 : 0);
