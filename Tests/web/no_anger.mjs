// REI never gets angry by herself: 20 min of music / silence, clipping bursts, rapid clicks,
// cursor rushes, long drags, waking her up. 'annoyed' and 'cover_ears' only when played from the menu.
import { createREI } from '../../web/brain.js';
const S = { size: 1, animSpeed: 1, sens: 1, danceInt: .7, personality: process.argv[2] || 'calm', autonomous: true, mouse: true, sleepTimer: 40, autoMode: true };
const rei = createREI({ settings: S, rig: { HIP: 1.0104, LGX: .105, LGY: -.04, THIGH: .37, SHIN: .38 } });
let t = 0, beat = 0; const bad = [], seen = {};
for (let i = 0; i < 60 * 1200; i++) {
  const dt = 1 / 60; t += dt; const playing = (t % 240) > 90; if (playing) beat += dt * 140 / 60;
  const clip = playing && (t % 20) < 3, dragging = (t % 150) > 140, rush = i % 61 === 0;
  if (i % 9 === 0 && (t % 45) < 3) rei.event('click');            // bursts of rapid clicks
  const o = rei.update(dt, { now: t, dt, W: 1400, posX: 700, ppu: 84, playing, bpm: 140, beat: playing ? beat : undefined,
    audio: playing ? { rms: clip ? .9 : .25, peak: clip ? 1.4 : .6, clip: clip ? 50 : 0, bass: .6, mid: .4, high: .3 } : null,
    clipHold: clip, dragging, airborne: false, sitStyle: 'edge', yawRel: 0,
    mouse: { x: 700, idle: 0, near: true, close: true, over: true, dx: .1, dy: 0, startle: rush } });
  seen[o.state] = 1;
  if (/annoyed|cover_ears/.test(o.state) || o.cell === 'annoyed') bad.push(`${t.toFixed(1)}s ${o.state}/${o.cell}`);
}
rei.play('annoyed'); let manual = ''; for (let i = 0; i < 30; i++) manual = rei.update(1 / 60, { now: t += 1 / 60, dt: 1 / 60, W: 1400, posX: 700, ppu: 84, playing: false, mouse: null }).state;
console.log(`${S.personality}: angry frames on her own: ${bad.length}${bad.length ? ' — ' + bad.slice(0, 4).join(' | ') : ''} · menu 'annoyed' still plays: ${manual === 'annoyed'} · states seen: ${Object.keys(seen).length}`);
process.exit(bad.length || manual !== 'annoyed' ? 1 : 0);
