// rei. — behaviour engine for REI (DAW PET).
// Pure JS, no DOM / three.js: the same file drives the plugin page and the Node test-bench.
//
// Layers (top → bottom):
//   1. Reflex layer      : dragged / falling / landing / clipping            (priority 4)
//   2. Social layer      : clicks, hover, cursor startle                     (priority 3)
//   3. Activity planner  : hierarchical modes MUSIC / REST / CURIOUS / MOVE / SLEEP, utility-scored,
//                          with dwell times, cooldowns and bar-quantised switches when music plays
//   4. Motion layer      : snapshot cross-fades, foot planting (FK), breathing, gaze/head look
//   5. Face layer        : expression from mood + energy + state hints, blinks, saccades (independent of body)
// Needs: mood (valence/arousal), energy/fatigue, boredom, attention.

export const KEYS = ['hy','hx','hyw','hz','tx','tz','sx','sy','sz','nx','ny','nz','lsx','lsy','lsz','lex','rsx','rsy','rsz','rex',
  'llx','lly','llz','lkx','lfx','rlx','rly','rlz','rkx','rfx','sq'];
export const ANIMS = ['idle_standing','idle_sitting','idle_breathing','blink','walk','run','sit_down','stand_up','listen_music',
  'put_on_headphones','remove_headphones','headbang_soft','headbang_hard','dance_01','dance_02','dance_03','jump','celebrate',
  'surprised','annoyed','cover_ears','sleep','wake_up','dragged','falling','landing','wave','stretch','look_at_cursor','sit_on_edge','legs_swinging'];
export const FACE_CELLS = ['neutral','neutral_l','neutral_r','blink','happy','surprised','focus','tired','sleep','annoyed','excited','shy','yawn','focus_l','focus_r','half'];

const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const ss = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const sst = t => { t = clamp(t, 0, 1); return t * t * t * (t * (t * 6 - 15) + 10); };
const PI = Math.PI;
export function base() {
  return { hy:0,hx:0,hyw:0,hz:0,tx:0,tz:0,sx:0,sy:0,sz:0,nx:0,ny:0,nz:0,lsx:0,lsy:0,lsz:.2,lex:-.15,rsx:0,rsy:0,rsz:.2,rex:-.15,
           llx:0,lly:0,llz:.04,lkx:0,lfx:0,rlx:0,rly:0,rlz:.04,rkx:0,rfx:0,sq:1 };
}
export function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a);
  t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const noise = (t, s) => Math.sin(t * 1.13 + s) * .5 + Math.sin(t * 2.71 + s * 1.7) * .3 + Math.sin(t * 0.37 + s * 2.3) * .2;

/* ------------------------------------------------------------------ FK (feet) */
function E(x, y, z) { // three.js Euler 'XYZ' → Rx*Ry*Rz
  const a = Math.cos(x), b = Math.sin(x), c = Math.cos(y), d = Math.sin(y), e = Math.cos(z), f = Math.sin(z);
  return [c * e, -c * f, d,  a * f + b * e * d, a * e - b * f * d, -b * c,  b * f - a * e * d, b * e + a * f * d, a * c];
}
const mv = (m, v) => [m[0]*v[0]+m[1]*v[1]+m[2]*v[2], m[3]*v[0]+m[4]*v[1]+m[5]*v[2], m[6]*v[0]+m[7]*v[1]+m[8]*v[2]];
const add = (a, b) => [a[0]+b[0], a[1]+b[1], a[2]+b[2]];
export function feet(p, R) {
  const Hp = [p.tx, R.HIP + p.hy, p.tz], Rh = E(p.hx, p.hyw, p.hz), out = [];
  for (const s of [1, -1]) {
    const Rl = s > 0 ? E(p.llx, p.lly, p.llz) : E(p.rlx, -p.rly, -p.rlz);
    const Rk = E(s > 0 ? p.lkx : p.rkx, 0, 0), Rf = E(s > 0 ? p.lfx : p.rfx, 0, 0);
    for (const z of [R.HEEL, R.TOE]) {
      const v = add(Hp, mv(Rh, add([s * R.LGX, R.LGY, 0], mv(Rl, add([0, -R.THIGH, 0], mv(Rk, add([0, -R.SHIN, 0], mv(Rf, [0, R.SOLE, z]))))))));
      v[1] *= p.sq; out.push(v);
    }
  }
  return out; // [Lheel, Ltoe, Rheel, Rtoe] in root space (before yaw)
}
export const DEFAULT_RIG = { HIP: 1.0104, LGX: .105, LGY: -.04, THIGH: .37, SHIN: .38, SOLE: -.232, HEEL: -.15, TOE: .318 };

/* ------------------------------------------------------------------ poses */
export function beatPulse(b, lag = .06) { const f = ((b - lag) % 1 + 1) % 1; const s = .5 + .5 * Math.cos(f * PI * 2); return s * s; }
function idleBase(p, t, C) {
  const ph = C && C.music ? C.beat * PI / 8 : t * .55;           // weight shift locks to 4-bar phrases when music plays
  const w = Math.sin(ph);
  p.hz = .035 * w; p.sz = -.03 * w; p.nz = .04 * Math.sin(t * .41 + 1); p.llz = .05 + .03 * w; p.rlz = .05 - .03 * w;
  p.lsz = .2 + .02 * Math.sin(t * .9); p.rsz = .2 + .02 * Math.sin(t * .9 + 1); p.lsx = .04 * Math.sin(t * .6); p.rsx = -.04 * Math.sin(t * .6);
}
function sitHug(p) { Object.assign(p, { sx:.3, llx:-2.0, rlx:-2.0, lkx:2.2, rkx:2.2, llz:.07, rlz:.07, lsx:-.7, rsx:-.7, lsz:.25, rsz:.25, lex:-.2, rex:-.2, nx:-.15 }); }
function sitEdge(p, t, sw, R) {
  Object.assign(p, { hy:.14 - R.HIP, llx:-1.45, rlx:-1.45, lkx:1.45 + sw * Math.sin(t * 3.2), rkx:1.45 + sw * Math.sin(t * 3.2 + PI),
    lsx:.38, rsx:.38, lsz:.3, rsz:.3, lex:0, rex:0, sx:.06, llz:.08, rlz:.08 });
}
function sitAny(p, t, C, sw = .1) { C.sit === 'edge' ? sitEdge(p, t, sw, C.R) : sitHug(p); }
// Procedural gait: foot trajectories first (stance glued to the floor, swing arc), then 2-bone IK for hip/knee.
export const GAIT = { walk: { S: .46, beta: .6, lift: .085, hy: -.07, bob: .014, lean: .07, arm: 1.3 },
                      run:  { S: .62, beta: .52, lift: .16, hy: -.15, bob: .03, lean: .24, arm: 1.6 } };
function legIK(R, dy, dz) {
  const L1 = R.THIGH, L2 = R.SHIN, D = Math.min(Math.hypot(dy, dz), L1 + L2 - 1e-4);
  const t2 = Math.acos(clamp((D * D - L1 * L1 - L2 * L2) / (2 * L1 * L2), -1, 1));
  return [Math.atan2(-dz, -dy) - Math.atan2(L2 * Math.sin(t2), L1 + L2 * Math.cos(t2)), t2];
}
function walkPose(p, ph, run, R, r = 1) {          // r: stride ramp 0..1 (start / stop)
  const G0 = run ? GAIT.run : GAIT.walk, u0 = ((ph / (2 * PI)) % 1 + 1) % 1;
  const G = { S: G0.S * r, beta: G0.beta, lift: G0.lift * Math.min(1, r * 1.5), hy: G0.hy * Math.min(1, r * 1.3), bob: G0.bob * r, lean: G0.lean * r, arm: G0.arm };
  p.hy = G.hy - G.bob * Math.cos(4 * PI * (u0 - .3));
  const Hj = R.HIP + p.hy + R.LGY, zs = [];
  for (const side of [0, 1]) {
    const u = (u0 + side * .5) % 1; let z, y;
    if (u < G.beta) { z = G.S / 2 - G.S * (u / G.beta); y = 0; }
    else { const s = (u - G.beta) / (1 - G.beta), m = -G.S * (1 - G.beta) / G.beta;     // Hermite: lift-off and touch-down at ground speed
      const s2 = s * s, s3 = s2 * s; z = (2 * s3 - 3 * s2 + 1) * (-G.S / 2) + (s3 - 2 * s2 + s) * m + (-2 * s3 + 3 * s2) * (G.S / 2) + (s3 - s2) * m;
      y = G.lift * Math.sin(PI * s) * (1 - .25 * s); }
    const [t1, t2] = legIK(R, (-R.SOLE + y) - Hj, z - .02);
    if (side === 0) { p.llx = t1; p.lkx = t2; p.lfx = -(t1 + t2); } else { p.rlx = t1; p.rkx = t2; p.rfx = -(t1 + t2); }
    zs.push(z);
  }
  const k = 1 / G0.S;
  p.lsx = -zs[1] * k * G.arm * .55; p.rsx = -zs[0] * k * G.arm * .55;
  p.lex = run ? -1.2 : -.35; p.rex = p.lex; p.lsz = .18; p.rsz = .18;
  p.sx = G.lean; p.sy = (zs[0] - zs[1]) * k * .12; p.nz = .03 * Math.sin(ph); p.nx = run ? -.15 : -.02;
}
function kf(p, u, keys) {
  let i = 0; while (i < keys.length - 2 && u > keys[i + 1][0]) i++;
  const [t0, a] = keys[i], [t1, b] = keys[i + 1], f = sst((u - t0) / (t1 - t0)), B = base();
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) { const va = a[k] ?? B[k], vb = b[k] ?? B[k]; p[k] = va + (vb - va) * f; }
}
const JUMP = [[0, {}], [.22, { lkx:.75, rkx:.75, llx:-.38, rlx:-.38, lsx:.5, rsx:.5, lsz:.7, rsz:.7, sx:.15 }],
  [.38, { hy:.24, lkx:.2, rkx:.2, llx:-.1, rlx:-.1, lsz:2.0, rsz:2.0, lsx:-.2, rsx:-.2, nx:-.12, lfx:.25, rfx:.25 }],
  [.5, { hy:.42, lkx:.6, rkx:.6, llx:-.35, rlx:-.35, lsz:2.5, rsz:2.5, nx:-.15, lfx:.1, rfx:.1 }],
  [.6, { hy:.2, lkx:.3, rkx:.3, llx:-.15, rlx:-.15, lsz:2.0, rsz:2.0, nx:-.08 }],
  [.7, { lkx:.45, rkx:.45, llx:-.22, rlx:-.22, lsz:1.1, rsz:1.1, sx:.08 }],
  [.82, { lkx:.7, rkx:.7, llx:-.35, rlx:-.35, lsz:.5, rsz:.5, sx:.12 }], [1, {}]];
// ground: 'feet' (vertical + horizontal planting), 'vert' (vertical only), 'none', or fn(t,C)->[h,v]
const G_FEET = [1, 1], G_VERT = [0, 1], G_NONE = [0, 0];
const sitG = C => C.sit === 'edge' ? G_NONE : G_FEET;
const P_IDLE = 0, P_SPONT = 1, P_MUSIC = 2, P_SOCIAL = 3, P_REFLEX = 4;

export const STATES = {
  idle_standing:  { mode:'rest', g:G_FEET, emo:'auto', pose(p,t,C){ idleBase(p,t,C); } },
  idle_breathing: { mode:'rest', g:G_FEET, emo:'auto', pose(p,t,C){ idleBase(p,t,C); const b=Math.sin(t*2.4); p.sx+=.05*b; p.nx+=.03*b; p.lsz+=.03*b; p.rsz+=.03*b; p.hy+=.008*b; } },
  idle_sitting:   { mode:'rest', sit:1, g:sitG, emo:'auto', pose(p,t,C){ sitAny(p,t,C); p.nz=.08*Math.sin(t*.35); p.ny=.15*Math.sin(t*.23); p.sx+=.03*Math.sin(t*1.5); } },
  listen_sitting: { mode:'music', sit:1, g:sitG, emo:'focus', beat:1, pose(p,t,C){ sitAny(p,t,C,.06); const k=beatPulse(C.beat); p.nx+=.16*k*(.5+C.lvl); p.sx+=.05*k; p.nz=.07*Math.sin(C.beat*PI/2); } },
  sit_down:       { mode:'rest', sit:1, g:sitG, dur:1.0, fadeIn:.9, emo:'auto', pose(p,t,C){ sitAny(p,t,C); } },
  stand_up:       { mode:'rest', g:G_FEET, dur:.8, fadeIn:.75, emo:'auto', pose(p,t,C){ idleBase(p,t,C); } },
  sit_on_edge:    { mode:'rest', sit:1, g:G_NONE, emo:'auto', pose(p,t,C){ sitEdge(p,t,.12,C.R); } },
  legs_swinging:  { mode:'rest', sit:1, g:G_NONE, emo:'auto', pose(p,t,C){ sitEdge(p,t,.4,C.R); p.nz=.08*Math.sin(t*1.6); } },
  listen_music:   { mode:'music', g:G_FEET, emo:'focus', beat:1, pose(p,t,C){ idleBase(p,t,C); const k=beatPulse(C.beat),a=.1+.14*C.lvl; p.nx+=a*k; p.sx+=.03*k; p.ny=.08*Math.sin(C.beat*PI/2); p.lkx+=.07*k; p.rkx+=.07*k; p.llx-=.035*k; p.rlx-=.035*k; p.lsx=-.2; p.lex=-.35; } },
  headbang_soft:  { mode:'music', g:G_FEET, emo:'focus', beat:1, drain:.0006, pose(p,t,C){ idleBase(p,t,C); const k=beatPulse(C.beat); p.nx+=.3*k-.05; p.sx+=.08*k; p.lkx=p.rkx=.18*k; p.llx=p.rlx=-.09*k; p.lsz=p.rsz=.25+.08*k; p.lex=p.rex=-.4; p.nz=.1*Math.sin(C.beat*PI); } },
  headbang_hard:  { mode:'music', g:G_FEET, emo:'excited', beat:1, drain:.0035, pose(p,t,C){ const k=beatPulse(C.beat,.04); Object.assign(p,{nx:.55*k-.15,sx:.25*k,lkx:.4*k,rkx:.4*k,llx:-.2*k,rlx:-.2*k,lsx:-.4*k,rsx:-.4*k,lsz:.35,rsz:.35,lex:-.8,rex:-.8,llz:.12,rlz:.12}); } },
  dance_01:       { mode:'music', g:G_FEET, emo:'happy', beat:1, dance:1, drain:.0012, pose(p,t,C){ const I=C.I,s=Math.sin(C.beat*PI),k=beatPulse(C.beat);
    Object.assign(p,{hz:.1*s*I,hyw:.18*s*I,sz:-.14*s*I,nz:.16*s*I,nx:.1*k,llz:.1+.07*s,rlz:.1-.07*s,lkx:.3*k*Math.max(0,s)+.05,rkx:.3*k*Math.max(0,-s)+.05,llx:-.15*k*Math.max(0,s),rlx:-.15*k*Math.max(0,-s),lsz:.45+.35*s*I,rsz:.45-.35*s*I,lex:-.7,rex:-.7,lsx:-.35,rsx:-.35}); } },
  dance_02:       { mode:'music', g:G_FEET, emo:'excited', beat:1, dance:1, drain:.0012, pose(p,t,C){ const I=C.I,k=beatPulse(C.beat,.03),w=ss(.5+.5*Math.cos(PI*(C.beat-.15))),u=2.3+.35*k*I,lo=.6+.3*k;
    Object.assign(p,{lkx:.35*k,rkx:.35*k,llx:-.17*k,rlx:-.17*k,lsz:lerp(lo,u,w),rsz:lerp(u,lo,w),lex:-.35,rex:-.35,lsx:-.2,rsx:-.2,nx:.18*k-.05,nz:(.12-.24*w)*I,sz:(-.08+.16*w)*I}); } },
  dance_03:       { mode:'music', g:G_FEET, emo:'excited', beat:1, dance:1, drain:.0012, pose(p,t,C){ const I=C.I,s=Math.sin(C.beat*PI),k=beatPulse(C.beat);
    const cy=((C.beat-.1)%2+2)%2, eL=cy<1?Math.sin(PI*cy)**2:0, eR=cy>=1?Math.sin(PI*(cy-1))**2:0, tw=eL-eR;   // twist only on one foot
    Object.assign(p,{hyw:.42*tw*I,sy:-.2*tw*I,ny:-.25*tw,lsx:-.6+.5*tw,rsx:-.6-.5*tw,lex:-1.4,rex:-1.4,lsz:.4,rsz:.4,nx:.12*k,
      llx:-.6*eL*I,lkx:.6*eL*I,rlx:-.6*eR*I,rkx:.6*eR*I}); } },
  // --- extra dance moves (all beat-locked; envelopes are continuous so any move can blend into any other)
  dance_04:       { mode:'music', g:G_FEET, emo:'happy', beat:1, dance:1, drain:.0012, label:'clap step', pose(p,t,C){ const I=C.I,k=beatPulse(C.beat),s=Math.sin(C.beat*PI/2),cl=beatPulse(C.beat,.02);
    Object.assign(p,{hz:.06*s*I,sz:-.08*s*I,nz:.1*s,nx:.12*k-.03,lkx:.22*k,rkx:.22*k,llx:-.11*k,rlx:-.11*k,lsx:-.85,rsx:-.85,lsz:lerp(.35,-.12,cl),rsz:lerp(.35,-.12,cl),lex:-1.25,rex:-1.25}); } },
  dance_05:       { mode:'music', g:G_FEET, emo:'happy', beat:1, dance:1, drain:.0012, label:'arm wave', pose(p,t,C){ const I=C.I,b=C.beat,k=beatPulse(b),a=Math.sin(PI*b/2),c=Math.sin(PI*b/2+PI/2);
    Object.assign(p,{lsz:1.35+.35*a*I,rsz:1.35+.35*c*I,lex:-.45-.4*Math.max(0,a),rex:-.45-.4*Math.max(0,c),lsx:-.15,rsx:-.15,sz:.1*a*I,nz:-.12*a,ny:.15*a,lkx:.16*k,rkx:.16*k,llx:-.08*k,rlx:-.08*k,hz:.04*a}); } },
  dance_06:       { mode:'music', g:G_FEET, emo:'excited', beat:1, dance:1, drain:.0012, label:'bounce & point', pose(p,t,C){ const I=C.I,b=C.beat,k=beatPulse(b,.04),w=ss(.5+.5*Math.cos(PI*b/2)),up=2.45+.15*k;
    Object.assign(p,{lkx:.32*k*I,rkx:.32*k*I,llx:-.16*k*I,rlx:-.16*k*I,sx:.08*k,nx:.15*k-.08,lsz:lerp(.45,up,w),rsz:lerp(up,.45,w),lex:lerp(-1.1,-.15,w),rex:lerp(-.15,-1.1,w),lsx:-.25,rsx:-.25,nz:(w-.5)*.25,ny:(w-.5)*.4}); } },
  dance_07:       { mode:'music', g:G_FEET, emo:'happy', beat:1, dance:1, drain:.0012, label:'shoulder shimmy', pose(p,t,C){ const I=C.I,b=C.beat,sh=Math.sin(2*PI*b),sw=Math.sin(PI*b/2),k=beatPulse(b);
    Object.assign(p,{lsx:-.55+.22*sh*I,rsx:-.55-.22*sh*I,lsz:.3,rsz:.3,lex:-1.05,rex:-1.05,sy:.1*sh*I,sz:.05*sw,hz:.06*sw*I,nz:.14*sw,nx:.06*k,lkx:.12+.1*k,rkx:.12+.1*k,llx:-.06-.05*k,rlx:-.06-.05*k}); } },
  dance_08:       { mode:'music', g:G_FEET, emo:'excited', beat:1, dance:1, drain:.0012, label:'toe taps', pose(p,t,C){ const I=C.I,b=C.beat,cy=((b-.05)%2+2)%2,eL=cy<1?Math.sin(PI*cy)**2:0,eR=cy>=1?Math.sin(PI*(cy-1))**2:0,k=beatPulse(b);
    Object.assign(p,{llx:-.42*eL*I,lkx:.5*eL*I,rlx:-.42*eR*I,rkx:.5*eR*I,hz:.05*(eL-eR),sz:-.07*(eL-eR),lsx:-.35+.45*eR,rsx:-.35+.45*eL,lsz:.35,rsz:.35,lex:-.9,rex:-.9,nz:.12*(eL-eR),nx:.1*k}); } },
  celebrate:      { mode:'music', dur:2.2, emo:'excited', drain:.006, fx:'burst',
    g:(t)=>{ const j=(1-Math.cos(t*PI*3.6))/2*ss(t/.45)*ss((2.2-t)/.4); const w=1-ss((j-.05)/.25); return [w,w]; },
    pose(p,t){ const e=ss(t/.45)*ss((2.2-t)/.4), j=(1-Math.cos(t*PI*3.6))/2*e, cr=(1-j)*e; Object.assign(p,{hy:.22*j,lsz:lerp(.2,2.6+.2*Math.sin(t*14),e),rsz:lerp(.2,2.6+.2*Math.sin(t*14+1),e),lex:-.2,rex:-.2,lkx:.4*cr,rkx:.4*cr,llx:-.2*cr,rlx:-.2*cr,nx:-.15*e,sx:-.08*e}); } },
  jump:           { mode:'curious', dur:1.0, emo:'happy', drain:.006,
    g:(t)=>{ const air=ss((t-.28)/.1)*(1-ss((t-.62)/.08)); return [1-air,1-air]; },
    pose(p,t){ kf(p, t, JUMP); } },
  surprised:      { mode:'social', g:G_FEET, dur:1.2, emo:'surprised', fx:'!!', pose(p,t){ const b=Math.sin(Math.min(1,t/.3)*PI)*.6+.4*ss(1-(t-.4)/.8); Object.assign(p,{lsz:.2+.7*b,rsz:.2+.7*b,lsx:-.4*b,rsx:-.4*b,lex:-.15-.75*b,rex:-.15-.75*b,sx:-.12*b,nx:-.15*b,lfx:.1*b,rfx:.1*b}); } },
  annoyed:        { mode:'social', g:G_FEET, dur:2.4, emo:'annoyed', fx:'anger', pose(p,t,C){ idleBase(p,t,C); Object.assign(p,{lsx:-.45,rsx:-.45,lsz:-.32,rsz:-.32,lsy:.35,rsy:.35,lex:-1.55,rex:-1.55,nz:.12,ny:-.35,hz:.05,sx:-.04}); } },
  cover_ears:     { mode:'react', g:G_FEET, dur:2.4, emo:'annoyed', fx:'anger', pose(p,t){ const k=ss(t/.4); Object.assign(p,{lsz:lerp(.2,2.45,k),rsz:lerp(.2,2.45,k),lsx:-.25*k,rsx:-.25*k,lex:lerp(-.15,-.35,k),rex:lerp(-.15,-.35,k),sx:.15*k,lkx:.25*k,rkx:.25*k,llx:-.12*k,rlx:-.12*k,ny:.18*Math.sin(t*13)*Math.max(0,1-t/1.6),nx:.1*k}); } },
  wave:           { mode:'social', g:G_FEET, dur:2.2, emo:'happy', fx:'heart', pose(p,t,C){ idleBase(p,t,C); const k=ss(t/.5)*ss((2.2-t)/.5); p.rsz=lerp(.2,2.55+.28*Math.sin(t*10),k); p.rsx=-.2*k; p.rex=lerp(-.15,-.55,k); p.nz=.12*k; p.hz=-.04*k; } },
  stretch:        { mode:'rest', g:G_FEET, dur:2.8, emo:'yawn', pose(p,t){ const k=Math.sin(clamp(t/2.8,0,1)*PI); Object.assign(p,{lsz:lerp(.2,2.95,k),rsz:lerp(.2,2.95,k),lsx:-.15*k,rsx:-.15*k,lex:lerp(-.15,-.1,k),rex:lerp(-.15,-.1,k),sx:-.22*k,nx:-.25*k,lfx:.3*k,rfx:.3*k}); } },
  look_at_cursor: { mode:'curious', g:G_FEET, dur:2.8, emo:'auto', look:1.4, pose(p,t,C){ idleBase(p,t,C); p.sx-=.04; } },
  walk:           { mode:'move', g:G_VERT, emo:'auto', loco:1, drain:.003, pose(p,t,C){ walkPose(p,C.phase,false,C.R,C.gr ?? 1); } },
  run:            { mode:'move', g:G_VERT, emo:'happy', loco:1, drain:.01, pose(p,t,C){ walkPose(p,C.phase,true,C.R,C.gr ?? 1); } },
  sleep:          { mode:'sleep', sit:1, g:sitG, emo:'sleep', look:0, pose(p,t,C){ sitAny(p,t,C,0); const b=Math.sin(t*.9);
    if(C.sit==='edge'){p.nx=.55+.03*b;p.sx=.25+.02*b;p.nz=.2;} else {p.nx=.5+.03*b;p.sx=.38+.03*b;p.nz=.22;p.ny=.18;} } },
  wake_up:        { mode:'sleep', sit:1, g:sitG, dur:2.0, fadeIn:.5, emo:'tired', look:.3, pose(p,t,C){ sitAny(p,t,C,0); const k=ss(t/.6); p.nx=lerp(.5,-.05,k); p.sx=lerp(C.sit==='edge'?.25:.38,C.sit==='edge'?.06:.15,k);
    const r=Math.sin(clamp(t/2,0,1)*PI); p.rsx=lerp(C.sit==='edge'?.38:-.7,-1.5,r); p.rsz=lerp(.25,.45,r); p.rex=lerp(-.2,-1.9,r)+.15*Math.sin(t*14)*r; } },
  put_on_headphones:{ mode:'music', g:G_FEET, dur:1.2, emo:'happy', hp:'on', pose(p,t,C){ idleBase(p,t,C); const k=Math.sin(clamp(t/1.2,0,1)*PI); Object.assign(p,{lsz:lerp(.2,2.4,k),rsz:lerp(.2,2.4,k),lsx:-.3*k,rsx:-.3*k,lex:lerp(-.15,-.5,k),rex:lerp(-.15,-.5,k),nx:-.05*k}); } },
  remove_headphones:{ mode:'rest', g:G_FEET, dur:1.2, emo:'auto', hp:'off', pose(p,t,C){ idleBase(p,t,C); const k=Math.sin(clamp(t/1.2,0,1)*PI); Object.assign(p,{lsz:lerp(.2,2.4,k),rsz:lerp(.2,2.4,k),lsx:-.3*k,rsx:-.3*k,lex:lerp(-.15,-.5,k),rex:lerp(-.15,-.5,k)}); } },
  dragged:        { mode:'react', g:G_NONE, emo:'surprised', look:.4, pose(p,t){ const s=Math.sin(t*7); Object.assign(p,{llx:.45*s,rlx:-.45*s,lkx:.4+.3*Math.max(0,s),rkx:.4+.3*Math.max(0,-s),lsz:1.1+.15*Math.sin(t*5),rsz:1.1+.15*Math.sin(t*5+2),lsx:-.2,rsx:-.2,lex:-.5,rex:-.5,sx:.05,nx:.1,lfx:.3*s,rfx:-.3*s}); } },
  falling:        { mode:'react', g:G_NONE, emo:'surprised', look:0, pose(p,t){ Object.assign(p,{lsz:2.3+.25*Math.sin(t*16),rsz:2.1+.25*Math.sin(t*16+2),llx:.3,rlx:-.25,lkx:.5,rkx:.3,sx:-.12,nx:-.2}); } },
  landing:        { mode:'react', g:G_FEET, dur:.5, fadeIn:.06, emo:'surprised', pose(p,t){ const k=1-ss(t/.5); Object.assign(p,{sq:1-.18*k,lkx:.8*k,rkx:.8*k,llx:-.4*k,rlx:-.4*k,lsz:.2+.5*k,rsz:.2+.5*k,sx:.15*k}); } },
};
for (const k in STATES) { const s = STATES[k]; s.name = k; s.look = s.look ?? 1; }
export const DANCES = ['dance_01','dance_02','dance_03','dance_04','dance_05','dance_06','dance_07','dance_08'];
const MUSIC_LOOPS = new Set(['listen_music','listen_sitting','headbang_soft','headbang_hard',...DANCES]);

/* ------------------------------------------------------------------ music sense (adaptive) */
export class MusicSense {
  constructor() { this.reset(); }
  reset() { Object.assign(this, { rmsS:0,bassS:0,highS:0,midS:0,rmsM:0,highM:0,bassM:0,rmsRef:.05,bassRef:.1,highRef:.1,silentT:99,silent:true,
    quiet:0,loudT:0,wasLoud:false,everBass:false,lastClip:-99,lastDrop:-99,lvl:0,clipFlash:0,dropFlash:0,peak:0,mid:0,high:0,bass:0,
    section:'silence',sectionSince:0,pending:null,pendingT:0,slope:0,prevRmsM:0,events:[] }); }
  update(dt, now, a, sens = 1, clipHold = false, bpm = 120) {
    const k = tau => 1 - Math.exp(-dt / tau);
    this.events.length = 0;
    if (!a) { this.rmsS *= 1 - k(.3); this.bassS *= 1 - k(.3); this.highS *= 1 - k(.3); this.rmsM *= 1 - k(2); this.silentT += dt; this.silent = true;
      this.lvl *= 1 - k(.5); this.clipFlash *= .9; this.dropFlash *= .95; this.peak = this.bass = this.mid = this.high = 0; this.setSection('silence', now, 0); return this; }
    this.peak = a.peak; this.bass = a.bass; this.mid = a.mid; this.high = a.high;
    this.rmsS += (a.rms - this.rmsS) * k(.3); this.bassS += (a.bass - this.bassS) * k(.35); this.highS += (a.high - this.highS) * k(.3); this.midS += (a.mid - this.midS) * k(.3);
    this.rmsM += (a.rms - this.rmsM) * k(2); this.highM += (a.high - this.highM) * k(2); this.bassM += (a.bass - this.bassM) * k(2);
    if (!clipHold) { this.rmsRef = Math.max(this.rmsRef * Math.exp(-dt / 25), this.rmsS, .02); this.bassRef = Math.max(this.bassRef * Math.exp(-dt / 30), this.bassS, .08);
      this.highRef = Math.max(this.highRef * Math.exp(-dt / 30), this.highS, .05); }
    const sl = (this.rmsM - this.prevRmsM) / Math.max(dt, 1e-3) / Math.max(this.rmsRef, .02); this.prevRmsM = this.rmsM;
    this.slope += (sl - this.slope) * k(1.5);                                  // relative loudness trend (1/s)
    if (this.rmsS < .003) this.silentT += dt; else this.silentT = 0; this.silent = this.silentT > .6;
    if (a.clip > 2) { this.clipFlash = 1; if (now - this.lastClip > 6) { this.lastClip = now; this.events.push('clip'); } } else this.clipFlash *= .9;
    // drop = bass comes back after a real dip, once a groove has been established
    const loud = this.bassS > .55 * this.bassRef;
    if (!loud) this.quiet += dt;
    this.loudT = loud ? this.loudT + dt : Math.max(0, this.loudT - dt * .5); if (this.loudT > 2) this.everBass = true; if (this.quiet > 12) this.everBass = false;
    let drop = false;
    if (loud && !this.wasLoud) { if (this.everBass && this.quiet > 2 && now - this.lastDrop > 12) { drop = true; this.lastDrop = now; this.dropFlash = 1; this.events.push('drop'); } this.quiet = 0; }
    this.wasLoud = loud; this.dropFlash *= .97;
    this.lvl = clamp((.55 * (this.rmsS / this.rmsRef) + .45 * Math.min(1, this.rmsS * 6)) * sens, 0, 1.25);
    // section classifier with hysteresis
    let want;
    if (this.silent) want = 'silence';
    else if (drop || (this.section === 'drop' && now - this.sectionSince < Math.min(24, 8 * 240 / bpm) && (loud || this.quiet < 1.5))) want = 'drop';
    else if (!loud && this.quiet > 1 && (this.slope > .05 || this.highS > .85 * this.highRef) && this.rmsM > .35 * this.rmsRef) want = 'build';
    else if (this.rmsM < .45 * this.rmsRef || (!loud && this.quiet > 3)) want = this.everBass ? 'breakdown' : 'calm';
    else want = 'groove';
    this.setSection(want, now, drop ? 0 : 1.2);
    return this;
  }
  setSection(w, now, hold) {
    if (w === this.section) { this.pending = null; return; }
    if (this.pending !== w) { this.pending = w; this.pendingT = now; }
    if (now - this.pendingT >= hold) { this.section = w; this.sectionSince = now; this.pending = null; this.events.push('section:' + w); }
  }
}

/* ------------------------------------------------------------------ the character */
export function createREI(opt = {}) {
  const R = Object.assign({}, DEFAULT_RIG, opt.rig || {});
  const rnd = opt.rng || Math.random;
  const S = opt.settings || {};
  const set = k => S[k];
  const pr = (a, b) => a + rnd() * (b - a);
  const pickW = list => { let s = 0; for (const [, w] of list) s += Math.max(0, w); if (s <= 0) return null; let r = rnd() * s; for (const [n, w] of list) { r -= Math.max(0, w); if (r <= 0) return n; } return list[list.length - 1][0]; };
  const sense = new MusicSense();
  const PERS = { calm: { v: .12, a: .35, dance: 1, wander: 1, social: 1 }, shy: { v: .02, a: .25, dance: .75, wander: .6, social: .6 }, hyper: { v: .3, a: .62, dance: 1.35, wander: 1.7, social: 1.4 } };

  // ---- ground speed per radian of gait phase (exact: stride / stance duration)
  const WALK_K = GAIT.walk.S / (GAIT.walk.beta * 2 * PI), RUN_K = GAIT.run.S / (GAIT.run.beta * 2 * PI);

  const me = {
    R, S, sense, WALK_K, RUN_K,
    cur: { name: 'idle_standing', t: 0, since: 0, phase: 0 },
    fade: null, lastBlend: base(), anchor: null, plan: { until: 0, pri: P_IDLE }, cool: {}, manualUntil: 0,
    mood: { v: .12, a: .35 }, energy: .85, boredom: .2, attention: 0, silenceT: 0, musicT: 0, sleepT: 0, danceLoad: 0,
    hpK: 1, sitStyle: 'hug', sleepDebt: .3, walkTo: null, walkDir: 1, dropHoldBeat: -1, lastBar: -1, lastBeat: -1, lastHalf: -1,
    clicks: [], hoverT: 0, dragT: 0, wasDragging: false, pendingSocial: null,
    face: { expr: 'neutral', since: 0, override: null, until: 0, blinkT: 2, blinkLeft: 0, half: 0, gaze: 0, gazeT: .5 },
    look: { w: 0, x: 0, y: 0, hx: 0, hy: 0, wander: 0, wanderX: 0, wanderY: 0 },
    breath: 0, now: 0, events: [], stats: { switches: 0 }, log: opt.log || null,
  };

  const st = n => STATES[n];
  const gOf = (s, t, C) => typeof s.g === 'function' ? s.g(t, C) : s.g;
  const C = { beat: 0, lvl: 0, I: 1, music: false, sit: 'hug', R, phase: 0 };

  function evalPose(name, t) { const p = base(); STATES[name].pose(p, t, C); return p; }
  function footInfo(p) {                     // contact point of each foot = the lowest part of the sole
    const f = feet(p, R), out = [];
    for (let i = 0; i < 4; i += 2) { const h = f[i], t = f[i + 1], y = Math.min(h[1], t[1]); const wh = 1 - ss((h[1] - y) / .02), wt = 1 - ss((t[1] - y) / .02), s = wh + wt;
      out.push({ x: (h[0] * wh + t[0] * wt) / s, z: (h[2] * wh + t[2] * wt) / s, y }); }
    return out;
  }
  me.footInfo = footInfo;
  function footAvg(p) { const f = feet(p, R); return { x: (f[0][0] + f[1][0] + f[2][0] + f[3][0]) / 4, z: (f[0][2] + f[1][2] + f[2][2] + f[3][2]) / 4,
    minY: Math.min(f[0][1], f[1][1], f[2][1], f[3][1]) }; }

  function go(name, o = {}) {
    if (!STATES[name]) return false;
    if (me.cur.name === name && !o.restart) return false;
    const prevS = st(me.cur.name), nextS = st(name);
    const fromG = me.fade ? me.fade.gNow || gOf(prevS, me.cur.t, C) : gOf(prevS, me.cur.t, C);
    // fade length adapts to how far the pose has to travel (no limb may exceed ~3.2 rad/s, ~7 for reflexes)
    const tgt = evalPose(name, 0), from = me.lastBlend; let da = 0, dtr = 0;
    for (const k of KEYS) { const d = Math.abs(tgt[k] - from[k]); if (k === 'hy' || k === 'tx' || k === 'tz' || k === 'sq') dtr = Math.max(dtr, d); else da = Math.max(da, d); }
    const vmax = (o.pri ?? 0) >= P_REFLEX ? 7 : 3.2;
    const fd = Math.max(o.fade ?? nextS.fadeIn ?? .35, Math.min(1.4, Math.max(da * 1.875 / vmax, dtr * 1.875 / 1.0)));
    const fdur = nextS.dance && prevS.dance ? Math.max(fd, Math.min(.6, 30 / Math.max(60, me.bpm || 120))) : fd;   // move → move: at least half a beat   // starting to walk: short blend, the gait takes over
    me.fade = { from: Object.assign({}, me.lastBlend), t: 0, dur: fdur, fromG, gNow: fromG, dom: me.dom ?? 0, fromSit: !!prevS.sit,
      fromAnch: me.anch ? me.anch.map(a => ({ ...a })) : null };
    if (nextS.sit && !prevS.sit) me.sitStyle = o.sitStyle || me.sitStyleHint || 'hug';
    me.cur = { name, t: 0, since: me.now, phase: me.cur.phase };
    // re-anchor feet when coming back to the ground from a non-planted state
    const ng = gOf(nextS, 0, C);
    if (fromG[0] < .5 && ng[0] >= .5) me.anch = feet(evalPose(name, 0), R).map(v => ({ x: v[0], z: v[2] }));
    me.plan.pri = o.pri ?? me.plan.pri;
    if (o.until !== undefined) me.plan.until = o.until;
    if (nextS.fx) me.events.push({ type: nextS.fx });
    me.stats.switches++;
    if (me.log) me.log(me.now, name, o.why || '');
    return true;
  }

  // ------------------------------------------------ public API
  me.play = (name) => {           // test menu
    if (name === 'blink') { me.face.blinkLeft = .13; return; }
    if (name === 'walk' || name === 'run') me.walkTo = me.posX + (me.posX < me.W / 2 ? 1 : -1) * me.W * .35;
    if (name === 'put_on_headphones') me.hpK = Math.min(me.hpK, 0);
    if (name === 'remove_headphones') me.hpK = Math.max(me.hpK, 1);
    if (st(me.cur.name).sit && !st(name).sit && !['dragged', 'falling', 'landing', 'stand_up', 'wake_up'].includes(name)) { me.queue = name; name = 'stand_up'; }
    go(name, { restart: true, pri: P_SOCIAL, why: 'manual', fade: .25 });
    me.manualUntil = me.now + (st(name).dur ? st(name).dur / Math.max(.3, set('animSpeed') || 1) : 8) + (me.queue ? 1 : 0);
  };
  me.setExpr = (e, d = 4) => { me.face.override = e; me.face.until = me.now + d; };
  me.goTo = (x) => {               // click-to-move: walk (or run if far) to x on the current floor, then resume
    const far = Math.abs(x - me.posX) > .35 * me.W && me.energy > .3;
    me.play(far ? 'run' : 'walk'); me.walkTo = clamp(x, 60, me.W - 60); me.manualUntil = me.now + 60; me.userWalk = true;
  };
  me.event = (type, d = {}) => {
    const P = PERS[set('personality')] || PERS.calm;
    if (type === 'click') {
      if (me.playingNow && me.cur.name !== 'sleep') { me.mood.v = clamp(me.mood.v + .04, -1, 1); me.setExpr('happy', 1.2); return; }   // dancing: the mouse never interrupts her
      me.clicks = me.clicks.filter(t => me.now - t < 4); me.clicks.push(me.now);
      if (me.cur.name === 'sleep') { me.mood.v -= .12; me.mood.a += .2; me.pendingSocial = { name: 'wake_up', expr: 'annoyed', d: 1.5 }; return; }
      if (me.clicks.length >= 4) { me.mood.v -= .25; me.pendingSocial = { name: 'annoyed' }; me.clicks.length = 0; return; }
      me.mood.v += .06 * P.social; me.mood.a += .1;
      const happy = me.mood.v > .15 && me.energy > .3;
      const opts = set('personality') === 'shy' ? [['surprised', 1], ['look_at_cursor', 1]]
        : [['surprised', 1], ['wave', happy ? 1.2 : .4], ['jump', happy && me.energy > .4 ? .8 * P.social : 0]];
      me.pendingSocial = { name: pickW(opts), expr: set('personality') === 'shy' ? 'shy' : null, d: 2.5 };
    }
    if (type === 'landed') { me.mood.a += .1; if (me.dragT > 4) me.mood.v -= .1; }
  };

  // ------------------------------------------------ planner helpers
  const cooled = (n, s) => (me.cool[n] || -1e9) + s < me.now;
  const cool = n => { me.cool[n] = me.now; };
  const barSec = () => 240 / Math.max(40, me.bpm || 100);

  // ---- MUSIC: one repertoire. Every 2–4 bars REI picks her next move among ALL music-compatible animations
  //      (listening, headbangs, the 8 dance moves, jumps, celebrations, waves, looks, sitting to listen, walking on the beat…)
  function recentlyUsed(n, k = 2) { return (me.recent || []).slice(-k).includes(n); }
  function chooseMusic(env) {
    const P = PERS[set('personality')] || PERS.calm, sec = sense.section, E = me.energy, A = me.mood.a, V = me.mood.v, L = sense.lvl;
    const sitting = !!st(me.cur.name).sit, hot = sec === 'groove' || sec === 'drop', calm = sec === 'calm' || sec === 'breakdown' || sec === 'build';
    const m = env.mouse, recent = m && m.idle < 3, near = m && m.near;
    if (me.cur.name === 'sleep') return { n: 'wake_up', pri: P_MUSIC, why: 'music started' };
    if (me.hpK < .5 && !sitting) return { n: 'put_on_headphones', pri: P_MUSIC, why: 'music → headphones' };
    if (G_dropNow) { G_dropNow = false; if (E > .25 && !sitting) { me.dropHoldBeat = me.beat + 32; return { n: 'celebrate', pri: P_MUSIC, why: 'drop' }; } }
    const hype = me.beat < me.dropHoldBeat;
    // music = she dances, all the time. Every move of the repertoire is a dance figure; fatigue only softens the choice.
    if (sitting) return { n: 'stand_up', pri: P_MUSIC, why: 'music: gets up to dance' };
    const soft = E < .35;                                   // tired: lighter figures, never stops
    const moves = DANCES.map(n => [n, (HYPE.has(n) ? (soft ? .35 : hype ? 1.7 : .9 + A * .4) : (soft ? 1.4 : 1)) * (.6 + .8 * (set('danceInt') ?? .7))]);
    const wl = [
      ...moves,
      ['headbang_soft', sec === 'build' ? 1.6 : soft ? 1.2 : .7],
      ['headbang_hard', hot && E > .25 ? 1.3 + (hype ? .8 : 0) + L * .3 : 0],
      ['jump', hot && E > .25 && cooled('jump', 10) ? 1.8 * P.social : 0],
      ['celebrate', sec === 'drop' && !soft && cooled('celebrate', 20) ? .3 : 0],
      ['wave', near && V > .1 && cooled('wave', 20) ? .3 * P.social : 0],
      ['listen_music', calm && soft ? .35 : 0],              // only a breather in calm parts when exhausted, still nodding on the beat
    ].filter(([n]) => n !== me.cur.name && !recentlyUsed(n));
    const n = pickW(wl) || 'dance_01';
    const st_ = st(n);
    return { n, bars: st_.dur ? 0 : (rnd() < .65 ? 2 : 4), pri: P_MUSIC, why: (hype ? 'after drop · ' : '') + 'dance ' + sec };
  }
  let G_dropNow = false;
  const HYPE = new Set(['dance_02','dance_03','dance_06','dance_08']);
  function pickDance(hype) {
    const hist = me.danceHist || (me.danceHist = []);
    const E = me.energy;
    const wl = DANCES.filter(n => !hist.slice(-2).includes(n) && n !== me.cur.name)
      .map(n => [n, (hype ? (HYPE.has(n) ? 1.6 : .6) : (HYPE.has(n) ? .7 + me.mood.a : 1)) * (HYPE.has(n) && E < .4 ? .3 : 1)]);
    const n = pickW(wl) || 'dance_01'; hist.push(n); if (hist.length > 6) hist.shift(); return n;
  }
  me.pickDance = pickDance;

  function chooseRest(env) {
    const P = PERS[set('personality')] || PERS.calm, E = me.energy, sit = !!st(me.cur.name).sit;
    const ST = set('sleepTimer') ?? 40, sleepy = me.silenceT > ST && (me.sleepDebt > 1 || E < .3);
    if (me.cur.name === 'sleep') {
      if (me.sleepDebt <= 0 && E > .9 && rnd() < .3) return { n: 'wake_up', why: 'rested' };
      return { n: 'sleep', sec: 10, why: 'sleeping' };
    }
    if (sit) {
      if (sleepy || E < .12) return { n: 'sleep', sec: 20, why: 'drowsy' };
      if (me.sitT > pr(20, 45) && E > .5) return { n: 'stand_up', why: 'enough sitting' };
      return { n: me.sitStyle === 'edge' ? pickW([['legs_swinging', me.cur.name === 'legs_swinging' ? .3 : 1], ['sit_on_edge', me.cur.name === 'sit_on_edge' ? .3 : 1], ['idle_sitting', me.cur.name === 'idle_sitting' ? .3 : .8]]) : 'idle_sitting', sec: pr(8, 16), why: 'sitting' };
    }
    if (me.hpK > .5 && me.silenceT > pr(12, 20) && cooled('hp', 40)) { cool('hp'); return { n: 'remove_headphones', why: 'quiet' }; }
    if (sleepy || E < .2) return { n: 'sit_down', why: sleepy ? 'sleepy' : 'exhausted', sitStyle: me.sitStyleHint };
    const near = env.mouse && env.mouse.near, recent = env.mouse && env.mouse.idle < 4;
    const wl = [
      ['idle_standing', 1.0],
      ['idle_breathing', me.breath > .3 ? 2 : .35],
      ['sit_down', (1 - E) * 1.2 + (me.silenceT > 25 ? .4 : 0)],
      ['walk', set('autonomous') !== false && me.now > (me.stayUntil || 0) ? (.25 + me.boredom) * P.wander * (E > .3 ? 1 : .2) : 0],
      ['run', set('autonomous') !== false && me.now > (me.stayUntil || 0) && E > .6 && cooled('run', 90) ? (.1 + (me.mood.a > .5 ? .12 : 0)) * P.wander : 0],
      ['stretch', cooled('stretch', 45) ? .25 + (1 - E) * .5 : 0],
      ['look_at_cursor', cooled('look_at_cursor', 8) ? (recent ? .9 : .25) * P.social : 0],
      ['wave', cooled('wave', 40) && near && me.mood.v > 0 ? .5 * P.social : 0],
      ['jump', cooled('jump', 30) && me.mood.a > .55 && E > .55 ? .25 * P.social : 0],
      ['put_on_headphones', me.hpK < .5 && cooled('hp', 150) && E > .4 ? .08 : 0],
      ['annoyed', me.mood.v < -.15 && cooled('annoyed', 30) ? .6 : (cooled('annoyed', 240) ? .03 : 0)],   // grumpy moments (after clipping, long drags…)      // hums to herself with the headphones on for a while
    ].filter(([n]) => n.startsWith('idle') || !recentlyUsed(n, 1));
    const n = pickW(wl);
    if (n === 'put_on_headphones') cool('hp');
    if (n === 'walk' || n === 'run') {
      let tx;
      if (env.mouse && recent && rnd() < .4 * me.attention + .1) tx = env.mouse.x;               // curious: go see the cursor
      else tx = me.posX + (rnd() < .5 ? -1 : 1) * pr(.12, .4) * me.W;
      me.walkTo = clamp(tx, 80, me.W - 80);
      if (n === 'run') cool('run'); else if (Math.abs(me.walkTo - me.posX) > .3 * me.W && E > .6 && rnd() < .35 * P.wander) { cool('run'); return { n: 'run', sec: 30, why: 'far away: runs', pri: P_SPONT }; }
      if (Math.abs(me.walkTo - me.posX) < 40) return { n: 'idle_standing', sec: pr(3, 6), why: 'nowhere to go' };
      return { n, sec: 30, why: 'wander', pri: P_SPONT };
    }
    if (n === 'sit_down') return { n, why: 'rest', sitStyle: me.sitStyleHint };
    return { n, sec: n.startsWith('idle') ? pr(4, 10) : 0, why: 'spontaneous', pri: n.startsWith('idle') ? P_IDLE : P_SPONT };
  }

  function think(env, dt) {
    const curS = st(me.cur.name);
    // ---- reflex layer
    if (env.dragging) { me.wasDragging = true; if (me.cur.name !== 'dragged') go('dragged', { pri: P_REFLEX, fade: .12, why: 'picked up' }); return; }
    if (env.airborne) { me.wasAirborne = true; if (me.cur.name !== 'falling') go('falling', { pri: P_REFLEX, fade: .15, why: 'airborne' }); return; }
    const wasHeld = me.wasDragging || me.wasAirborne; me.wasDragging = !!env.dragging; me.wasAirborne = !!env.airborne;
    if (wasHeld && (me.cur.name === 'falling' || me.cur.name === 'dragged')) { go('landing', { pri: P_REFLEX, why: 'landed' }); me.event('landed'); return; }
    for (const ev of sense.events) {
      if (ev === 'clip' && me.cur.name !== 'sleep' && cooled('cover_ears', 8)) { cool('cover_ears'); me.mood.v -= .3; go('cover_ears', { pri: P_REFLEX, fade: .15, why: 'clipping' }); return; }
      if (ev === 'drop') G_dropNow = true;
    }
    // ---- social layer
    if (me.pendingSocial && set('mouse') !== false) {
      const s = me.pendingSocial; me.pendingSocial = null;
      if (curS.mode !== 'react' || !(curS.dur && me.cur.t < curS.dur)) {
        if (s.name === 'look_at_cursor') me.look.until = me.now + 3;
        go(s.name, { pri: P_SOCIAL, fade: .15, why: 'click', restart: true }); if (s.expr) me.setExpr(s.expr, s.d || 2); me.manualUntil = 0; return; }
    }
    if (env.mouse && env.mouse.startle && !env.playing && cooled('startle', 25) && me.cur.name !== 'sleep' && !curS.dur && set('mouse') !== false) {
      cool('startle'); go('surprised', { pri: P_SOCIAL, fade: .12, why: 'cursor rushed past' }); return; }
    // ---- one-shot in progress
    const busy = curS.dur && (me.cur.t < curS.dur || me.fade);
    if (busy) return;
    if (curS.dur && curS.next) { const n = curS.next(); if (n) { go(n, { why: 'chain', until: st(n).dance ? me.now + 2 * barSec() : undefined }); return; } }
    // ---- arrived at a destination: stop stepping in place
    if (curS.loco && me.walkTo === null && me.userWalk) { me.userWalk = false; me.manualUntil = 0; go('idle_standing', { why: 'arrived' }); me.plan.until = me.now + pr(4, 8); me.stayUntil = me.now + pr(25, 45); return; }
    // ---- manual (test menu) / autonomous off
    if (!set('autoMode')) {
      if (curS.loco && me.walkTo === null) { go('idle_standing', { why: 'arrived' }); return; }
      if (curS.dur) go(curS.sit && me.cur.name !== 'stand_up' ? (me.sitStyle === 'edge' ? 'legs_swinging' : 'idle_sitting') : 'idle_standing', { why: 'manual end' });
      return;
    }
    if (me.now < me.manualUntil && !curS.dur) return;
    // ---- planner (hierarchical: music vs non-music, then activity)
    const music = env.playing && !sense.silent;
    const held = me.now - me.cur.since;
    const planDone = (me.now >= me.plan.until && (curS.dur || held >= 1.5)) || (curS.dur && me.cur.t >= curS.dur);
    const musicFlip = music !== me.planMusic;
    const urgent = (music && (G_dropNow || me.cur.name === 'sleep' || (me.hpK < .5 && !curS.sit))) || (!music && MUSIC_LOOPS.has(me.cur.name) && me.silenceT > 1.5);
    if (!(planDone || urgent || (musicFlip && (music ? true : me.silenceT > 1.5)))) {
      // locomotion finished?
      if (curS.loco && me.walkTo === null) { /* fallthrough to replan */ } else return;
    }
    // quantise musical switches to the bar (except urgent ones)
    if (music && env.beatValid && !urgent && !curS.dur && !me.barEdge && MUSIC_LOOPS.has(me.cur.name)) return;
    me.planMusic = music;
    let c = music ? chooseMusic(env) : chooseRest(env);
    if (!c || !c.n) return;
    if (c.n === me.cur.name && STATES[c.n].dur) c = { n: 'idle_standing', sec: 3 };
    const dur = c.bars ? c.bars * barSec() : (c.sec ?? 0);
    if (c.n === me.cur.name) { me.plan.until = me.now + Math.max(2, dur); return; }
    if (['stretch','wave','jump','look_at_cursor','celebrate','annoyed'].includes(c.n)) cool(c.n);
    (me.recent || (me.recent = [])).push(c.n); if (me.recent.length > 8) me.recent.shift();
    go(c.n, { pri: c.pri ?? P_IDLE, why: c.why, sitStyle: c.sitStyle, until: me.now + Math.max(st(c.n).dur || 0, dur, 1.5) });
    if (c.then) me.thenState = c.then;
  }

  // chained one-shots
  STATES.sit_down.next = () => me.thenState ? (() => { const n = me.thenState; me.thenState = null; return n; })() : (me.sitStyle === 'edge' ? 'legs_swinging' : 'idle_sitting');
  STATES.stand_up.next = () => { if (me.queue) { const q = me.queue; me.queue = null; return q; } return 'idle_standing'; };
  STATES.wake_up.next = () => (me.playingNow ? 'stand_up' : (me.sitStyle === 'edge' ? 'legs_swinging' : 'idle_sitting'));
  STATES.put_on_headphones.next = () => me.playingNow ? 'listen_music' : 'idle_standing';
  STATES.remove_headphones.next = () => 'idle_standing';
  STATES.landing.next = () => 'idle_standing';
  STATES.celebrate.next = () => me.playingNow ? pickDance(true) : 'idle_breathing';
  STATES.cover_ears.next = () => me.playingNow ? 'listen_music' : 'idle_standing';

  // ------------------------------------------------ needs: mood / energy
  function needs(dt, env) {
    const P = PERS[set('personality')] || PERS.calm, s = st(me.cur.name), music = env.playing && !sense.silent;
    let dE = s.drain ? -s.drain : 0;
    if (me.cur.name === 'sleep') dE += .012; else if (s.sit) dE += .006; else if (s.mode === 'rest') dE += .0025; else if (!s.drain) dE += .0008;
    me.energy = clamp(me.energy + dE * dt, 0, 1);
    me.danceLoad = clamp(me.danceLoad + (s.dance || me.cur.name === 'headbang_hard' ? dt / 40 : -dt / 60), 0, 1);
    me.breath = clamp(me.breath + (s.drain && s.drain > .008 ? dt / 20 : -dt / 25), 0, 1);
    const ta = music ? clamp(.35 + .55 * sense.lvl, 0, 1) : (me.cur.name === 'sleep' ? .05 : P.a * (me.silenceT > 30 ? .7 : 1));
    me.mood.a += (ta * (.5 + .5 * me.energy) - me.mood.a) * (1 - Math.exp(-dt / 6));
    const tv = P.v + (music ? .18 : 0) + (me.energy < .25 ? -.1 : 0);
    me.mood.v += (tv - me.mood.v) * (1 - Math.exp(-dt / 25));
    me.mood.v = clamp(me.mood.v, -1, 1); me.mood.a = clamp(me.mood.a, 0, 1);
    me.boredom = clamp(me.boredom + (music ? -dt / 20 : (s.mode === 'rest' && !s.sit ? dt / 60 : -dt / 30)), 0, 1);
    if (env.mouse) {
      const m = env.mouse;
      me.attention = clamp(me.attention + (m.idle < 1.5 && m.near ? dt * .6 : -dt * .15), 0, 1);
      if (m.over && !env.dragging) { me.hoverT += dt; if (me.hoverT > 1.2) me.mood.v = clamp(me.mood.v + dt * .02, -1, 1); } else me.hoverT = 0;
    }
    if (env.dragging) { me.dragT += dt; me.mood.a = clamp(me.mood.a + dt * .1, 0, 1); if (me.dragT > 3) me.mood.v -= dt * .03; } else if (!env.airborne) me.dragT = 0;
    me.silenceT = music ? 0 : me.silenceT + dt; me.musicT = music ? me.musicT + dt : 0;
    me.sleepT = me.cur.name === 'sleep' ? me.sleepT + dt : 0;
    // sleep pressure: builds up in silence (≈ 3 × sleep timer awake), drains while asleep (≈ 75 s nap)
    const STm = set('sleepTimer') ?? 40;
    if (me.cur.name === 'sleep') me.sleepDebt -= dt / 75;
    else if (!music) me.sleepDebt += dt / (3 * STm) * (me.energy < .5 ? 1.6 : 1);
    else me.sleepDebt -= dt / 300;
    me.sleepDebt = clamp(me.sleepDebt, -.3, 1.6);
    me.sitT = s.sit ? (me.sitT || 0) + dt : 0;
  }

  // ------------------------------------------------ face layer (independent of the body)
  function faceLayer(dt, env) {
    const F = me.face, s = st(me.cur.name), P = PERS[set('personality')] || PERS.calm;
    let e;
    const strong = { sleep: 1, surprised: 1, annoyed: 1, yawn: 1 };
    if (F.override && me.now < F.until) e = F.override;
    else if (me.cur.name === 'dragged' && me.dragT > 3) e = 'annoyed';
    else if (strong[s.emo] && !(me.cur.name === 'surprised' && me.cur.t > 1)) e = s.emo;
    else {
      const V = me.mood.v, A = me.mood.a, E = me.energy;
      if (E < .18) e = 'tired';
      else if (V < -.3 && !(s.dance || s.mode === 'music')) e = 'annoyed';
      else if (s.emo === 'excited' || (A > .72 && V > .25 && s.mode === 'music')) e = 'excited';
      else if (s.emo === 'happy' || (V > .38 && (s.mode === 'social' || s.dance))) e = 'happy';
      else if (s.emo === 'focus') e = E < .35 ? 'tired' : 'focus';
      else if (s.emo === 'tired' || E < .3) e = 'tired';
      else e = 'neutral';
      if (set('personality') === 'shy' && env.mouse && env.mouse.close && e === 'neutral') e = 'shy';
      if (me.hoverT > 1.2 && V > -.1 && e === 'neutral') e = P.social > 1 ? 'happy' : 'shy';
    }
    if (e !== F.expr && (me.now - F.since > 1.6 || strong[e] || (F.override && me.now < F.until))) { F.expr = e; F.since = me.now; }
    // blinks: log-normal-ish intervals, doubles, more frequent when tired; extra blink on big gaze shifts
    F.blinkT -= dt;
    if (F.blinkT <= 0) { F.blinkLeft = .12; F.blinkT = rnd() < .16 ? .24 : Math.exp(pr(Math.log(1.6), Math.log(me.energy < .35 ? 3.5 : 6))); }
    F.blinkLeft = Math.max(0, F.blinkLeft - dt);
    // gaze saccades (eyes) — cursor if interesting, otherwise idle glances
    F.gazeT -= dt;
    if (F.gazeT <= 0) {
      const m = env.mouse;
      let g;
      if (m && me.look.w > .4) g = Math.abs(me.look.x) > .35 ? Math.sign(me.look.x) : 0;
      else g = rnd() < .55 ? 0 : (rnd() < .5 ? -1 : 1);
      if (g !== F.gaze && rnd() < .3) F.blinkLeft = Math.max(F.blinkLeft, .1);
      F.gaze = g; F.gazeT = pr(.5, 2.6);
    }
    // cell
    let cell = F.expr;
    const closedAlready = cell === 'sleep' || cell === 'happy' || cell === 'yawn';
    if (F.blinkLeft > 0 && !closedAlready) cell = (F.expr === 'tired' && F.blinkLeft < .04) ? 'half' : 'blink';
    else if ((cell === 'neutral' || cell === 'focus') && F.gaze) cell += F.gaze < 0 ? '_l' : '_r';
    else if (cell === 'tired' && Math.sin(me.now * .7) > .93) cell = 'half';
    return cell;
  }

  // ------------------------------------------------ head look (second-order follow)
  function lookLayer(dt, env) {
    const L = me.look, s = st(me.cur.name), m = env.mouse;
    let tx = 0, ty = 0, want = 0;
    const allow = s.look * (set('mouse') === false ? 0 : 1);
    if (m && allow > 0) {
      const interested = (m.near && m.idle < 2) || me.now < (L.until || 0) || me.cur.name === 'look_at_cursor' || (me.attention > .5 && m.idle < 4);
      if (interested) { want = Math.min(1, allow); tx = clamp(m.dx, -1, 1); ty = clamp(m.dy, -1, 1);
        if (set('personality') === 'shy' && m.close) { tx = -tx * .8; ty = .4; } }
    }
    if (!want && s.look > 0 && me.cur.name !== 'sleep') {          // idle glances around the studio
      L.wander -= dt; if (L.wander <= 0) { L.wanderX = rnd() < .5 ? 0 : pr(-.6, .6); L.wanderY = pr(-.2, .25); L.wander = pr(1.5, 5); }
      tx = L.wanderX; ty = L.wanderY; want = .45 * s.look;
    }
    const k = 1 - Math.exp(-dt * 5);
    L.w += (want - L.w) * k; L.x += (tx - L.x) * (1 - Math.exp(-dt * 7)); L.y += (ty - L.y) * (1 - Math.exp(-dt * 7));
    L.hx += (L.x - L.hx) * (1 - Math.exp(-dt * 4)); L.hy += (L.y - L.hy) * (1 - Math.exp(-dt * 4));   // head lags the eyes
  }

  // ------------------------------------------------ motion: blend + planting + overlays
  // planting applied to a single pose: legs counter the pelvis, soles level, support foot anchored, lowest sole on the floor
  function plant(p, g, dt) {
    if (g[0] > 0) { const w = g[0]; p.lly -= p.hyw * w; p.rly += p.hyw * w; p.llz -= p.hz * w; p.rlz += p.hz * w;
      p.lfx -= (p.hx + p.llx + p.lkx) * w; p.rfx -= (p.hx + p.rlx + p.rkx) * w; }
    const fp = feet(p, R), lo = Math.min(fp[0][1], fp[1][1], fp[2][1], fp[3][1]), c = fp.map(v => 1 - ss((v[1] - lo) / .012));
    const fc = [Math.max(c[0], c[1]), Math.max(c[2], c[3])];
    me.age = me.age || [0, 0];
    for (let i = 0; i < 2; i++) me.age[i] = fc[i] > .9 ? me.age[i] + dt : 0;
    if (!me.anch || g[0] < .05) me.anch = fp.map(v => ({ x: v[0], z: v[2] }));
    else {
      let ox = 0, oz = 0, ws = 0, dom = -1, wd = 0;
      for (let f = 0; f < 2; f++) {
        if (fc[f] <= .9 || me.age[f] < .02) continue;
        let fx = 0, fz = 0, n = 0;
        for (const j of [2 * f, 2 * f + 1]) if (c[j] > .5) { fx += me.anch[j].x - fp[j][0]; fz += me.anch[j].z - fp[j][2]; n++; }
        if (!n) continue;
        const w = Math.pow(Math.min(me.age[f], .35) + .02, 2); ox += w * fx / n; oz += w * fz / n; ws += w; if (w > wd) { wd = w; dom = f; }
      }
      if (ws > 0) { ox = clamp(ox / ws, -.5, .5) * g[0]; oz = clamp(oz / ws, -.5, .5) * g[0]; }
      me.dom = dom;
      p.tx += ox; p.tz += oz;
      for (let j = 0; j < 4; j++) { const f = j >> 1; if (c[j] < .5 || f !== dom) me.anch[j] = { x: fp[j][0] + ox, z: fp[j][2] + oz }; }
    }
    if (g[1] > 0) { const f2 = footAvg(p); p.hy -= f2.minY / p.sq * g[1]; }
    return p;
  }
  function motion(dt) {
    const s = st(me.cur.name);
    const gT = gOf(s, me.cur.t, C);
    let p = plant(evalPose(me.cur.name, me.cur.t), gT, dt), g = gT;
    if (me.fade) {
      me.fade.t += dt; const f = sst(me.fade.t / me.fade.dur), a = me.fade.from;
      for (const k of KEYS) p[k] = a[k] + (p[k] - a[k]) * f;
      g = [lerp(me.fade.fromG[0], gT[0], f), lerp(me.fade.fromG[1], gT[1], f)]; me.fade.gNow = g;
      if (me.fade.fromG[0] > .999 && gT[0] > .999 && me.fade.fromAnch && (s.sit || me.fade.fromSit)) {   // planted → planted: the support foot keeps its spot all along the blend
        const fp = feet(p, R), d = me.fade.dom < 0 ? 0 : me.fade.dom, A0 = me.fade.fromAnch; let ox = 0, oz = 0;
        for (const j of [2 * d, 2 * d + 1]) { ox += (A0[j].x - fp[j][0]) / 2; oz += (A0[j].z - fp[j][2]) / 2; }
        p.tx += clamp(ox, -.3, .3); p.tz += clamp(oz, -.3, .3);
      }
      const f2 = footAvg(p);
      if (me.fade.fromG[1] > .999 && gT[1] > .999) p.hy -= f2.minY / p.sq;      // grounded → grounded: soles stay exactly on the floor
      else if (gT[1] > .5 && f2.minY < 0) p.hy -= f2.minY / p.sq * f;           // dangling legs (edge seat) fade back above the floor
      me.fadeF = f; if (me.fade.t >= me.fade.dur) me.fade = null;
    }
    if (!me.fade) me.fadeF = 1;
    me.lastBlend = Object.assign({}, p);
    me.g = g;
    // overlays: breathing (faster after effort), micro motion, look
    const br = Math.sin(me.now * (1.6 + 1.6 * me.breath)) * (.016 + .03 * me.breath);
    p.sx += br; p.lsz += br * .5; p.rsz += br * .5;
    const asleep = me.cur.name === 'sleep';
    p.nx += noise(me.now * .5, 1) * .025 * (asleep ? .3 : 1); p.ny += noise(me.now * .4, 7) * .035 * (asleep ? 0 : 1);
    const L = me.look;
    p.ny += L.w * (L.hx * .75 - (me.yawRel || 0) * .5); p.nx += L.w * L.hy * .32; p.sy += L.w * L.hx * .12;
    return p;
  }

  // ------------------------------------------------ main update
  me.update = (dt, env) => {
    me.now = env.now; me.events = [];
    me.W = env.W || 1000; me.posX = env.posX ?? me.W / 2; me.sitStyleHint = env.sitStyle || 'hug'; me.yawRel = env.yawRel || 0;
    me.playingNow = !!env.playing;
    sense.update(dt, env.now, env.playing ? env.audio : null, set('sens') ?? 1, !!env.clipHold, env.bpm || 120);
    me.bpm = env.bpm || 100;
    const beatValid = env.playing && set('beatSync') !== false && env.beat !== undefined;
    me.beat = beatValid ? env.beat : (me.beat || 0) + dt * (me.bpm / 60);
    const bar = Math.floor(me.beat / 4); me.barEdge = bar !== me.lastBar; me.lastBar = bar;
    C.beat = me.beat; C.lvl = sense.lvl; C.I = .6 + .6 * (set('danceInt') ?? .7); C.music = env.playing && !sense.silent; C.sit = me.sitStyle;
    const sp = (set('animSpeed') ?? 1);
    // locomotion: gait phase locked to the tempo when music plays (steps on the beat)
    const s0 = st(me.cur.name);
    let walk = null;
    if (s0.loco) {
      const run = me.cur.name === 'run';
      let w = run ? 11 : 7.5;
      if (C.music && beatValid) { const bw = PI * me.bpm / 60; let best = w, bd = 1e9; for (const m of [.5, 1, 2, 4]) { const c = bw * m; if (Math.abs(Math.log(c / w)) < bd) { bd = Math.abs(Math.log(c / w)); best = c; } } w = best; }
      w *= sp; me.cur.phase += w * dt; C.phase = me.cur.phase;
      let dist = 0;
      if (me.walkTo !== null) { const d = me.walkTo - me.posX; me.walkDir = Math.sign(d) || 1; dist = Math.abs(d) / (env.ppu || 84); if (Math.abs(d) < 3) me.walkTo = null; }
      // stride ramps up over the first steps and down when arriving: body speed always equals foot speed
      const up = ss(me.cur.t / .6), down = clamp(dist / ((run ? GAIT.run.S : GAIT.walk.S) * 1.2), 0, 1);
      C.gr = Math.max(.02, Math.min(up, me.walkTo === null ? 0 : down));
      walk = me.walkTo === null ? null : { dir: me.walkDir, speed: (run ? RUN_K : WALK_K) * w * C.gr * (me.fadeF ?? 1) };
    }
    needs(dt, env);
    think(env, dt);
    const s = st(me.cur.name);
    me.cur.t += dt * sp;
    // headphones on/off progress
    if (s.hp === 'on') me.hpK = Math.max(me.hpK, ss((me.cur.t - .3) / .6));
    if (s.hp === 'off') me.hpK = Math.min(me.hpK, 1 - ss((me.cur.t - .3) / .6));
    lookLayer(dt, env);
    const cell = faceLayer(dt, env);
    const pose = motion(dt);
    // periodic FX
    const half = Math.floor(me.beat / 2);
    if (C.music && MUSIC_LOOPS.has(me.cur.name) && half !== me.lastHalf) me.events.push({ type: 'note' });
    me.lastHalf = half;
    if (me.cur.name === 'sleep' && (me.now - (me.lastZ || 0)) > 1.3) { me.lastZ = me.now; me.events.push({ type: 'zzz' }); }
    return {
      pose, cell, hpK: me.hpK, state: me.cur.name, mode: s.mode, walk: s.loco ? walk : null, walkDir: me.walkDir,
      energy: me.energy, mood: me.mood, section: sense.section, lvl: sense.lvl, sparkle: !!st(me.cur.name).dance && me.beat < me.dropHoldBeat,
      bounce: s.beat && C.music ? beatPulse(me.beat) : 0, events: me.events, ground: me.g, expr: me.face.expr,
    };
  };
  return me;
}
