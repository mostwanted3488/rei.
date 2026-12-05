// Runs the REAL page script (web/index.html) in Node with a fake DOM / fake three.js / fake WebAudio.
// It does not check pixels; it checks that every code path runs without errors and produces sane values.
import fs from 'fs';
const ROOT = new URL('../../web/', import.meta.url);
let clock = 1000, rafCb = null, hitREI = false; const errors = [];
const intervals = [];
// ---------------- fake three.js ----------------
class V2 { constructor(x = 0, y = 0) { this.x = x; this.y = y; } set(x, y) { this.x = x; this.y = y; return this; } }
class V3 { constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
  set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; } copy(v) { return this.set(v.x, v.y, v.z); } clone() { return new V3(this.x, this.y, this.z); }
  add(v) { this.x += v.x; this.y += v.y; this.z += v.z; return this; } sub(v) { this.x -= v.x; this.y -= v.y; this.z -= v.z; return this; }
  multiplyScalar(s) { this.x *= s; this.y *= s; this.z *= s; return this; } divideScalar(s) { return this.multiplyScalar(1 / s); }
  addScaledVector(v, s) { this.x += v.x * s; this.y += v.y * s; this.z += v.z * s; return this; } length() { return Math.hypot(this.x, this.y, this.z); }
  setLength(l) { const n = this.length() || 1; return this.multiplyScalar(l / n); } applyQuaternion() { return this; } setScalar(s) { return this.set(s, s, s); }
  project(cam) { this.x = this.x / (cam.right || 1); this.y = this.y / (cam.top || 1); return this; } setFromMatrixPosition(m) { return this.set(m.x || 0, m.y || 0, m.z || 0); } }
class Rot { constructor() { this.x = this.y = this.z = 0; } set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; } }
class Obj { constructor() { this.position = new V3(); this.rotation = new Rot(); this.scale = new V3(1, 1, 1); this.children = []; this.parent = null; this.name = ''; this.userData = {}; this.visible = true; this.matrixWorld = {}; this.up = new V3(0, 1, 0); }
  add(c) { c.parent = this; this.children.push(c); return this; } traverse(f) { f(this); for (const c of this.children.slice()) c.traverse(f); }
  localToWorld(v) { let o = this; while (o) { v.add(o.position); o = o.parent; } return v; } getWorldPosition(v) { v.set(0, 0, 0); return this.localToWorld(v); }
  getWorldQuaternion(q) { return q; } updateMatrixWorld() {} lookAt() {} updateProjectionMatrix() {} }
class Mat { constructor(o = {}) { Object.assign(this, o); this.color = this.color || { setScalar() {} }; } }
class Tex { constructor() { this.offset = new V2(); this.repeat = new V2(1, 1); this.needsUpdate = false; } }
const THREE = { Vector2: V2, Vector3: V3, Box3: class { constructor() { this.min = new V3(); this.max = new V3(); } setFromObject() { this.min.set(-1, 0, -.5); this.max.set(1, 2.4, .5); return this; } }, Quaternion: class { invert() { return this; } }, Object3D: Obj, Scene: Obj, Group: Obj,
  Mesh: class extends Obj { constructor(g, m) { super(); this.geometry = g || { index: { count: 300 } }; this.material = m; this.isMesh = true; } },
  WebGLRenderer: class { setClearColor() {} setPixelRatio() {} setSize() {} render() {} },
  OrthographicCamera: class extends Obj { constructor(l, r, t, b) { super(); Object.assign(this, { left: l, right: r, top: t, bottom: b }); } },
  AmbientLight: Obj, DirectionalLight: Obj, MeshToonMaterial: Mat, MeshBasicMaterial: Mat, MeshLambertMaterial: Mat,
  DataTexture: Tex, CanvasTexture: Tex, CircleGeometry: class { constructor() { this.index = { count: 30 }; } },
  Raycaster: class { constructor() { this.ray = { intersectPlane: (pl, out) => out.set(0, 0, 0) }; } setFromCamera() {} intersectObject() { return hitREI ? [{ object: { userData: {} } }] : []; } },
  Plane: class { constructor(n, c) { this.normal = n; this.constant = c; } },
  BackSide: 1, NearestFilter: 1, LinearFilter: 2, LinearMipmapLinearFilter: 3, SRGBColorSpace: 's', RGBAFormat: 1 };
// GLTFLoader stub: rebuilds the node hierarchy of the real rei.json (single-primitive nodes ARE meshes, like the real loader)
class GLTFLoader { async parseAsync(buf) {
  const dv = new DataView(buf), jl = dv.getUint32(12, true), J = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, jl)));
  const mk = (i) => { const n = J.nodes[i]; let o; const prims = n.mesh !== undefined ? J.meshes[n.mesh].primitives : [];
    const mkMesh = p => { const m = J.materials[p.material]; const mat = new Mat({ name: m.name, map: m.pbrMetallicRoughness.baseColorTexture ? new Tex() : null, side: m.doubleSided ? 2 : 0 }); return new THREE.Mesh({ index: { count: J.accessors[p.indices].count } }, mat); };
    if (prims.length === 1) o = mkMesh(prims[0]); else { o = new Obj(); prims.forEach((p, k) => { const me = mkMesh(p); me.name = n.name + '_mesh_' + k; o.add(me); }); }
    o.name = n.name; o.position.set(...(n.translation || [0, 0, 0])); (n.children || []).forEach(c => o.add(mk(c))); return o; };
  const scene = new Obj(); scene.add(mk(0)); return { scene }; } }
// ---------------- fake DOM ----------------
const created = [], bySel = {};
const noop = () => {}; const ctx2d = { fillRect: noop, clearRect: noop, fillText: noop, beginPath: noop, fill: noop, stroke: noop, moveTo: noop, lineTo: noop, arc: noop, drawImage: noop };
function el(tag = 'div') {
  const kids = {};
  const e = { tagName: tag.toUpperCase(), style: {}, dataset: {}, hidden: false, textContent: '', innerHTML: '', value: '', width: 0, height: 0, _h: {},
    classList: { _s: new Set(), add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); }, toggle(c, f) { (f ?? !this._s.has(c)) ? this._s.add(c) : this._s.delete(c); }, contains(c) { return this._s.has(c); } },
    addEventListener(t, f) { (this._h[t] = this._h[t] || []).push(f); }, setPointerCapture() {}, getBoundingClientRect() { return { left: 0, top: 0, width: 200, height: 120 }; },
    querySelector(s) { return kids[s] || (kids[s] = el()); }, querySelectorAll() { return []; }, appendChild(c) { return c; }, remove() {}, closest() { return null; },
    setAttribute() {}, getContext() { return ctx2d; }, click() { this.onclick && this.onclick({ target: this }); }, get firstChild() { return this.querySelector('__first'); }, _kids: kids };
  return e;
}
const document = { body: el('body'), documentElement: el('html'), elementFromPoint: () => bySel['#gl'] || null, querySelector: s => bySel[s] || (bySel[s] = el()), querySelectorAll: () => [], createElement: t => { const e = el(t); created.push(e); return e; }, _h: {}, addEventListener(t, f) { (this._h[t] = this._h[t] || []).push(f); } };
const store = {}; const localStorage = { getItem: k => k in store ? store[k] : null, setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } };
// ---------------- fake WebAudio ----------------
const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} });
const node = () => { const n = { gain: param(), frequency: param(), detune: param(), Q: param(), connect: x => x, start() {}, stop() {}, type: '', loop: false, buffer: null,
  fftSize: 2048, smoothingTimeConstant: 0, minDecibels: 0, maxDecibels: 0,
  getFloatTimeDomainData(a) { const t = clock; for (let i = 0; i < a.length; i++) a[i] = .3 * Math.sin(i * .05 + t * 50) * (1 + Math.sin(t * 6)); if (globalThis.__clip) a[5] = a[6] = a[7] = 1.2; },
  getByteFrequencyData(a) { for (let i = 0; i < a.length; i++) a[i] = Math.max(0, 200 - i * .3 + 40 * Math.sin(clock * 12)); } }; return n; };
class AudioContext { constructor() { this.sampleRate = 48000; this.destination = node(); } get currentTime() { return clock; } resume() {}
  createGain() { return node(); } createAnalyser() { return node(); } createOscillator() { return node(); } createBiquadFilter() { return node(); } createBufferSource() { return node(); }
  createBuffer(c, n) { return { getChannelData: () => new Float32Array(n) }; } }
Object.assign(globalThis, { THREE_STUB: THREE, GLTF_STUB: GLTFLoader, document, localStorage, window: globalThis, innerWidth: 1400, innerHeight: 900, devicePixelRatio: 1, AudioContext,
  location: { reload() {}, search: process.env.REI_SEARCH || '' }, requestAnimationFrame: f => { rafCb = f; }, setInterval: (f, ms) => { intervals.push(f); return intervals.length; }, clearInterval() {},
  fetch: async (u) => ({ json: async () => JSON.parse(fs.readFileSync(new URL(u, ROOT))) }) });
const _h = {}; globalThis.addEventListener = (t, f) => { (_h[t] = _h[t] || []).push(f); };
Object.defineProperty(globalThis, 'performance', { value: { now: () => clock * 1000 }, configurable: true });
// ---------------- fake JUCE backend (plug-in mode) ----------------
const juceL = {}, sent = [];
const hostSaved = { state: '', spr: '' };
globalThis.__JUCE__ = { backend: {
  addEventListener(id, f) { (juceL[id] = juceL[id] || []).push(f); return [id, f]; },
  emitEvent(id, p) { sent.push([id, p]);
    if (id === 'reiHello') Promise.resolve().then(() => (juceL.reiInit || []).forEach(f => f({ ...hostSaved })));
    if (id === 'reiSave') Object.assign(hostSaved, p); } } };
const hostFrame = f => (juceL.reiFrame || []).forEach(cb => cb(f));
// ---------------- load the real page script ----------------
const html = fs.readFileSync(new URL('index.html', ROOT), 'utf8');
let src = html.match(/<script type="module">([\s\S]*?)<\/script>/)[1];
src = src.replace(/import \* as THREE from '[^']*';/, 'const THREE = globalThis.THREE_STUB;')
  .replace(/import \{GLTFLoader\} from '[^']*';/, 'const GLTFLoader = globalThis.GLTF_STUB;')
  .replace("from './brain.js';", `from 'file:///tmp/brain_under_test.mjs';`)
  .replace("from './host.js';", `from 'file:///tmp/host_under_test.mjs';`).replace(/while\(/g, 'while(globalThis.__w(\'page\')&&');
fs.writeFileSync('/tmp/host_under_test.mjs', fs.readFileSync(new URL('host.js', ROOT), 'utf8'));
{ let b = fs.readFileSync(new URL('brain.js', ROOT), 'utf8').replace(/while \(/g, "while (globalThis.__w('brain') && ");
  b = b.replace(/for \(let i = 0; i < 4; i\+\+\)/g, m => m); fs.writeFileSync('/tmp/brain_under_test.mjs', b); }
let __wc = 0; globalThis.__w = (where) => { if (++__wc > 2e6) { __wc = 0; throw new Error('runaway while-loop in ' + where); } return true; };
globalThis.__wreset = () => { __wc = 0; };
const tail = src.lastIndexOf('frame();');
src = src.slice(0, tail) + 'frame();\nglobalThis.__dbg={rei,get out(){return lastOut},pos,B,S,drag,phys,mouse,FX,A,get faceTex(){return faceTex}};\n' + src.slice(tail + 'frame();'.length);
fs.writeFileSync('/tmp/page_under_test.mjs', src);
await import('/tmp/page_under_test.mjs');
const D = globalThis.__dbg, $ = s => document.querySelector(s);
const run = (sec, label) => { for (let i = 0; i < sec * 30; i++) { clock += 1 / 30; const tt = Date.now(); globalThis.__wreset(); try { rafCb(); if (Date.now() - tt > 500) console.error('SLOW frame', label, Date.now() - tt, 'ms', D.out && D.out.state); } catch (e) { errors.push(label + ': ' + e.stack.split('\n').slice(0, 3).join(' | ')); return; }
  const p = D.out && D.out.pose; if (p) for (const k in p) if (!Number.isFinite(p[k])) { errors.push(label + ': non-finite pose ' + k); return; }
  if (!Number.isFinite(D.pos.x) || !Number.isFinite(D.pos.y)) { errors.push(label + ': position NaN'); return; } } };
const seen = new Set(), track = (sec, label) => { for (let i = 0; i < sec; i++) { run(1, label); if (D.out) seen.add(D.out.state); } };
const fire = (target, type, ev) => (target._h[type] || []).forEach(f => f(Object.assign({ button: 0, clientX: 600, clientY: 500, pointerId: 1, preventDefault() {}, target: target.closest ? target : el() }, ev)));
const report = []; const T0 = Date.now(); const ok = (name, cond, extra = '') => { const l = `${cond ? 'OK  ' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`; report.push(l); console.error(((Date.now() - T0) / 1000).toFixed(1) + 's', l); };
const OVL = /overlay=1/.test(process.env.REI_SEARCH || '');
// plug-in frames: the C++ side sends transport + read-only analysis every frame
let H = { hasTransport: true, playing: false, bpm: 140, ppq: 0, rms: 0, peak: 0, clip: 0, sr: 48000, fd: '' };
const fdB64 = lvl => { let s = ''; for (let i = 0; i < 1024; i++) s += String.fromCharCode(Math.max(0, Math.min(255, Math.round(lvl * (220 - i * .2) + 20 * Math.sin(clock * 9 + i))))); return btoa(s); };
const prun = (sec, label) => { for (let i = 0; i < sec * 30; i++) { if (H.playing) H.ppq += H.bpm / 60 / 30; const lvl = H.playing ? .8 + .2 * Math.sin(clock * 6) : 0;
  hostFrame({ ...H, ...(OVL ? { cx: 500 + 300 * Math.sin(clock * .7), cy: 600 } : {}), rms: H.playing ? .25 * lvl : 0, peak: H.playing ? .6 : 0, fd: fdB64(lvl) }); run(1 / 30, label); } };
const ptrack = (sec, label) => { for (let i = 0; i < sec; i++) { prun(1, label); if (D.out) seen.add(D.out.state); } };
ok('plug-in mode detected (body.plug)', document.body.classList.contains('plug'));
ok('asked the plug-in for its saved state', sent.some(e => e[0] === 'reiHello'));
ptrack(15, 'idle'); ok('idle 15 s with host stopped', !errors.length, [...seen].join(', '));
H.playing = true; seen.clear(); ptrack(40, 'host-play');
ok('host transport playing → dances', [...seen].some(s => /^dance_|headbang/.test(s)), [...seen].join(', '));
ok('BPM shown from host', String($('#iBpm').value) === '140', $('#iBpm').value);
ok('beat follows host ppq', Math.abs(D.A.bpm - 140) < .01);
seen.clear(); for (let i = 0; i < 12; i++) { H.clip = 40; prun(.125, 'clip'); seen.add(D.out.state); } H.clip = 0; for (let i = 0; i < 8; i++) { prun(.25, 'clip2'); seen.add(D.out.state); }
ok('host clipping → she keeps dancing (no anger by default)', !seen.has('cover_ears') && !seen.has('annoyed'), [...seen].join(', '));
H.playing = false; prun(3, 'stop'); ok('host stop', !errors.length, D.out.state);
fire(document, 'contextmenu', { clientX: 300, clientY: 300 }); const menu = $('#menu');
ok('menu has no Transport entry in the plug-in', !/Transport/.test(menu.innerHTML));
intervals.forEach(f => f()); ok('settings saved into the plug-in state', !!hostSaved.state && JSON.parse(hostSaved.state).s.size === 1, hostSaved.state.slice(0, 60) + '…');
D.S.size = 1.3; intervals.forEach(f => f()); ok('changed setting re-saved', JSON.parse(hostSaved.state).s.size === 1.3);
const nH = (globalThis.__wh = 0); prun(5, 'tail'); ok('no runtime errors', !errors.length, errors.slice(0, 3).join(' | '));
if (OVL) ok('overlay: visible/clickable areas sent to the plug-in', sent.some(e => e[0] === 'reiRects' && e[1].r.length >= 1), JSON.stringify((sent.filter(e => e[0] === 'reiRects').pop() || [0, {}])[1].r));
if (OVL) ok('overlay: hit state sent to the plug-in (click-through control)', sent.some(e => e[0] === 'reiHit'), sent.filter(e => e[0] === 'reiHit').map(e => e[1].on).join(','));
console.log(report.join('\n')); process.exit(report.some(l => l.startsWith('FAIL')) ? 1 : 0);
