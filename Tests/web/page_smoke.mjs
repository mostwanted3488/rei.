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
// 1. idle life
track(20, 'idle'); ok('loads + 20 s idle', !errors.length, [...seen].join(', '));
// 2. music via the transport button
$('#bPlay').onclick(); seen.clear(); track(40, 'music');
ok('play: dances while music plays', [...seen].some(s => /^dance_|headbang/.test(s)), [...seen].join(', '));
ok('face cell changes (offset set)', D.faceTex && Number.isFinite(D.faceTex.offset.x));
seen.clear(); globalThis.__clip = true; for (let i = 0; i < 12; i++) { run(.125, 'clip'); seen.add(D.out.state); } globalThis.__clip = false; for (let i = 0; i < 8; i++) { run(.25, 'clip2'); seen.add(D.out.state); }
ok('digital clipping → she keeps dancing (no anger by default)', !seen.has('cover_ears') && !seen.has('annoyed'), [...seen].join(', '));
$('#bClip').onclick(); run(2, 'clipbtn'); ok('CLIP TEST button runs', !errors.length);
$('#bStop').onclick(); run(3, 'stop'); ok('stop', !errors.length, D.out.state);
// 3. mouse: hover/startle, click on REI, click elsewhere (click-to-move), drag & drop
const gl = $('#gl');
hitREI = false; fire(gl, 'pointermove', { clientX: 650, clientY: 400 }); run(.5, 'move');
hitREI = true; fire(gl, 'pointerdown', {}); fire(gl, 'pointerup', {}); run(2, 'clickREI'); ok('click on REI → reaction', !errors.length, D.out.state);
hitREI = false; const x0 = D.pos.x; fire(gl, 'pointerdown', { clientX: 200, clientY: 500 }); run(10, 'clickmove');
ok('click-to-move: walks to the click', Math.abs(D.pos.x - 200) < 10, `x ${x0.toFixed(0)} → ${D.pos.x.toFixed(0)}`);
hitREI = true; fire(gl, 'pointerdown', { clientX: 210, clientY: 600 }); hitREI = false;
for (let i = 0; i < 20; i++) { fire(gl, 'pointermove', { clientX: 210 + i * 20, clientY: 600 - i * 15 }); run(1 / 30, 'drag'); }
const dragged = D.out.state; fire(gl, 'pointerup', {}); run(3, 'drop');
ok('drag → dragged → landing (free placement keeps height)', dragged === 'dragged' && !errors.length, `${dragged} → ${D.out.state}, floorY ${D.B.floorY && D.B.floorY.toFixed(0)}`);
// 4. context menu: every entry except reset/reload
fire(document, 'contextmenu', { clientX: 300, clientY: 300 });
const menu = $('#menu'); const nItems = (menu.innerHTML.match(/data-i="(\d+)"/g) || []).length;
for (let i = 0; i < 20; i++) { if (!menu.innerHTML.includes(`data-i="${i}"`)) continue; if (/Reset all settings/.test(menu.innerHTML.split(`data-i="${i}"`)[1].split('</button>')[0])) continue;
  try { menu.onclick({ target: { dataset: { i: String(i) } } }); } catch (e) { errors.push('menu ' + i + ': ' + e.message); } run(1.5, 'menu' + i); fire(document, 'contextmenu', { clientX: 300, clientY: 300 }); }
ok('context menu: all ' + nItems + ' entries run', !errors.length);
// 5. every animation from the test menu (autonomy on, then off)
for (const auto of [true, false]) {
  D.S.autoMode = auto;
  const grid = $('#animGrid'); const names = [...(grid.innerHTML.matchAll(/data-a="([a-z_0-9]+)"/g))].map(m => m[1]);
  const played = new Set();
  for (const n of names) { grid.onclick({ target: { dataset: { a: n } } }); for (let k = 0; k < 6; k++) { run(.25, 'anim ' + n); if (D.out) played.add(D.out.state); } }
  ok(`test menu: ${names.length} animations played (autoMode ${auto})`, !errors.length, `${played.size} distinct states seen`);
}
D.S.autoMode = true;
// 6. expressions + headphones buttons
const eg = $('#exprGrid'); for (const m of eg.innerHTML.matchAll(/data-e="([a-z]+)"/g)) { eg.onclick({ target: { dataset: { e: m[1] } } }); run(.3, 'expr'); }
$('#hpOn').onclick(); run(1.5, 'hpOn'); $('#hpOff').onclick(); run(1.5, 'hpOff'); ok('expressions + headphones buttons', !errors.length);
// 7. every setting control built by buildCfg
let nCtl = 0;
for (const d of created.slice()) {
  if (!/class="sw|type="range"|<select|class="pbtn"/.test(d.innerHTML)) continue; nCtl++;
  try {
    if (d.innerHTML.includes('type="range"')) { const inp = d._kids['input']; const mn = +d.innerHTML.match(/min="([-\d.]+)"/)[1], mx = +d.innerHTML.match(/max="([-\d.]+)"/)[1];
      for (const v of [mn, mx, (mn + mx) / 2]) { inp.oninput({ target: { value: String(v) } }); run(.3, 'range'); } }
    else if (d.innerHTML.includes('class="sw')) { const b = d._kids['button']; if (b.onclick) { b.onclick({ target: b }); run(1, 'toggle'); b.onclick({ target: b }); run(.5, 'toggle2'); } }
    else if (d.innerHTML.includes('<select')) { const sl = d._kids['select']; for (const v of [...d.innerHTML.matchAll(/<option[^>]*>([^<]+)</g)].map(m => m[1])) { sl.onchange({ target: { value: v } }); run(.3, 'select'); } }
  } catch (e) { errors.push('setting: ' + e.message + ' in ' + d.innerHTML.slice(0, 60)); }
}
ok(`settings: ${nCtl} controls exercised (min / max / mid, toggles both ways, every option)`, !errors.length);
// 8. persistence + resize + long autonomous run with music
intervals.forEach(f => f()); const saved = JSON.parse(store['rei.state'] || 'null');
ok('settings saved to localStorage', !!(saved && saved.s && 'personality' in saved.s && saved.place), saved ? Object.keys(saved.s).length + ' keys + place' : 'nothing');
globalThis.innerWidth = 900; globalThis.innerHeight = 700; (_h.resize || []).forEach(f => f()); run(2, 'resize'); ok('window resize', !errors.length);
$('#bPlay').onclick(); seen.clear(); track(60, 'long music'); $('#bStop').onclick(); track(60, 'long silence');
ok('2 min autonomous session (music + silence)', !errors.length, [...seen].length + ' distinct states');
ok('FX buffer bounded', D.FX.length < 400, D.FX.length + ' live particles');
console.log(report.join('\n'));
console.log(errors.length ? '\nERRORS:\n' + errors.slice(0, 10).join('\n') : '\nno runtime errors');
