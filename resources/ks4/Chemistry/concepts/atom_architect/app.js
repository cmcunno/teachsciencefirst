// Atomic Architect (GCSE Chemistry 4.1.1: atomic structure)
// Everything is drawn with three.js (stored in ./vendor).
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const ease = t => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const TAU = Math.PI * 2;
const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
function seeded(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

/* ================================================================== */
/* Elements 1–20                                                       */
/* ================================================================== */
const EL = [null,
  ['H', 'Hydrogen', 1, 1, 1], ['He', 'Helium', 4, 1, 0], ['Li', 'Lithium', 7, 2, 1], ['Be', 'Beryllium', 9, 2, 2], ['B', 'Boron', 11, 2, 3],
  ['C', 'Carbon', 12, 2, 4], ['N', 'Nitrogen', 14, 2, 5], ['O', 'Oxygen', 16, 2, 6], ['F', 'Fluorine', 19, 2, 7], ['Ne', 'Neon', 20, 2, 0],
  ['Na', 'Sodium', 23, 3, 1], ['Mg', 'Magnesium', 24, 3, 2], ['Al', 'Aluminium', 27, 3, 3], ['Si', 'Silicon', 28, 3, 4], ['P', 'Phosphorus', 31, 3, 5],
  ['S', 'Sulfur', 32, 3, 6], ['Cl', 'Chlorine', 35, 3, 7], ['Ar', 'Argon', 40, 3, 0], ['K', 'Potassium', 39, 4, 1], ['Ca', 'Calcium', 40, 4, 2],
].map(e => e && { sym: e[0], name: e[1], A: e[2], period: e[3], group: e[4] });
const CAP = [2, 8, 8, 2];
function shellsOf(e) { const out = []; let r = e; for (const c of CAP) { if (r <= 0) break; const k = Math.min(r, c); out.push(k); r -= k; } if (r > 0) out[out.length - 1] += r; return out; }
const sup = n => String(n).replace(/[0-9+−-]/g, c => ({ 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹', '+': '⁺', '−': '⁻', '-': '⁻' }[c]));
const chargeStr = q => (q === 0 ? '' : (Math.abs(q) === 1 ? '' : Math.abs(q)) + (q > 0 ? '+' : '−'));

/* ================================================================== */
/* State                                                               */
/* ================================================================== */
const S = { tab: 'build', speed: 1, paused: false, t: 0, time: 0, step: { build: 0, isotopes: 0, shells: 0, scatter: 0, history: 0 } };
const OPT = { labels: true };
const stage = $('#stage'), glCanvas = $('#gl'), labelsEl = $('#labels'), leaders = $('#leaders'), hud = $('#hud');
let W = 1, H = 1;
const CSSV = {};
function readTheme() { const cs = getComputedStyle(document.documentElement); for (const k of ['proton', 'neutron', 'electron', 'alpha', 'gold']) CSSV[k] = cs.getPropertyValue('--' + k).trim(); }
readTheme();
const COL = { p: new THREE.Color(), n: new THREE.Color(), e: new THREE.Color(), a: new THREE.Color(), gold: new THREE.Color() };
function themeColours() { COL.p.set(CSSV.proton); COL.n.set(CSSV.neutron); COL.e.set(CSSV.electron); COL.a.set(CSSV.alpha); COL.gold.set(CSSV.gold); }
themeColours();

/* ================================================================== */
/* three.js set-up                                                     */
/* ================================================================== */
const renderer = new THREE.WebGLRenderer({ canvas: glCanvas, antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.1;
renderer.setClearColor(0x000000, 0);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 400);
const controls = new OrbitControls(camera, glCanvas);
controls.enableDamping = true; controls.dampingFactor = 0.08; controls.enablePan = false;
controls.minDistance = 3; controls.maxDistance = 140;
scene.add(new THREE.HemisphereLight(0xdfe9ff, 0x26303d, 1.3));
const key = new THREE.DirectionalLight(0xffffff, 2.6); key.position.set(5, 8, 10); scene.add(key);
const rim = new THREE.DirectionalLight(0x8fb8ff, 1.2); rim.position.set(-8, -3, -6); scene.add(rim);

// a faint field of stars/dust behind everything gives the stage depth
{
  const rnd = seeded(7), n = 600, pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { const r = 90 + rnd() * 60, a = rnd() * TAU, b = Math.acos(2 * rnd() - 1); pos.set([r * Math.sin(b) * Math.cos(a), r * Math.cos(b), r * Math.sin(b) * Math.sin(a)], i * 3); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  scene.add(new THREE.Points(g, new THREE.PointsMaterial({ color: 0x8aa0c0, size: 0.6, sizeAttenuation: true, transparent: true, opacity: 0.55, depthWrite: false })));
}

function canvasTex(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; }
const glowTex = canvasTex(128, 128, (g, w) => {
  const gr = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.18, 'rgba(255,255,255,0.75)'); gr.addColorStop(0.45, 'rgba(255,255,255,0.18)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, w, w);
});
// a sphere that is clear in the middle and stronger at the edge (electron clouds, positive "pudding")
function shellMat(color, base = 0.05, rimS = 0.55) {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) }, uBase: { value: base }, uRim: { value: rimS }, uOpacity: { value: 1 } },
    vertexShader: `varying vec3 vN; varying vec3 vV; void main() {
      vec4 p = vec4(position, 1.0); vec3 n = normal;
      #ifdef USE_INSTANCING
        p = instanceMatrix * p; n = mat3(instanceMatrix) * n;
      #endif
      vec4 mv = modelViewMatrix * p; vN = normalize(normalMatrix * n); vV = -mv.xyz; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform vec3 uColor; uniform float uBase; uniform float uRim; uniform float uOpacity; varying vec3 vN; varying vec3 vV;
      void main() { float f = 1.0 - abs(dot(normalize(vN), normalize(vV))); gl_FragColor = vec4(uColor, (uBase + uRim * pow(f, 2.2)) * uOpacity); }`,
    transparent: true, depthWrite: false,
  });
}
// glowing points (electrons, alpha particles, flashes)
function glowPoints(max, size) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(max * 3), 3));
  geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(max * 3), 3));
  const pts = new THREE.Points(geo, new THREE.PointsMaterial({ map: glowTex, size, sizeAttenuation: true, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  pts.frustumCulled = false; pts.renderOrder = 10; geo.setDrawRange(0, 0);
  return pts;
}

/* ================================================================== */
/* An atom: nucleus of protons and neutrons, electrons in shells        */
/* ================================================================== */
// close-packed lattice points sorted by distance from the centre: the first N make a round nucleus
const PACK = (() => {
  const pts = [], d = 0.56, rnd = seeded(3);
  for (let i = -5; i <= 5; i++) for (let j = -5; j <= 5; j++) for (let k = -5; k <= 5; k++) {
    if ((i + j + k) & 1) continue;
    const p = V3(i, j, k).multiplyScalar(d / Math.SQRT2);
    pts.push([p, p.length() + rnd() * 0.02]);
  }
  return pts.sort((a, b) => a[1] - b[1]).map(a => a[0]);
})();
const SHELL_R = [2.0, 3.15, 4.3, 5.45];
const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s3 = V3(), _c = new THREE.Color();
const AMBER = new THREE.Color('#ffb02e'), DIMC = new THREE.Color('#2a3240');

class Atom {
  constructor(parent, { maxN = 64, maxE = 24 } = {}) {
    this.group = new THREE.Group(); parent.add(this.group);
    this.p = 0; this.n = 0; this.e = 0; this.hl = null; this.eFade = 1; this.shellScale = 1; this.nucScale = 1; this.spin = 1; this.opacity = 1;
    this.nucMat = new THREE.MeshPhysicalMaterial({ roughness: 0.32, metalness: 0.0, clearcoat: 1, clearcoatRoughness: 0.18, sheen: 0.4, transparent: true });
    this.nuc = new THREE.InstancedMesh(new THREE.SphereGeometry(0.3, 28, 18), this.nucMat, maxN);
    this.nuc.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.nuc.count = 0; this.group.add(this.nuc);
    this.np = Array.from({ length: maxN }, () => ({ pos: V3(), s: 0, col: new THREE.Color() }));
    this.nucGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xff8a7a, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.group.add(this.nucGlow);
    // electrons: a small bright sphere with a glow
    this.eMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true });
    this.eMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.15, 16, 12), this.eMat, maxE + 8);
    this.eMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.eMesh.count = 0; this.group.add(this.eMesh);
    this.eGlow = glowPoints(maxE + 8, 1.2); this.group.add(this.eGlow);
    this.el = []; this.leaving = [];
    // shells
    this.rings = SHELL_R.map(r => {
      const pts = []; for (let i = 0; i <= 128; i++) pts.push(V3(Math.cos(i / 128 * TAU) * r, Math.sin(i / 128 * TAU) * r, 0));
      const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0x7fa6d6, transparent: true, opacity: 0, depthWrite: false }));
      this.group.add(l); return l;
    });
    this.ringOp = [0, 0, 0, 0];
    this.blob = null;   // a single "nucleus" sphere for early models
  }
  set(p, n, e, instant = false) {
    this.p = p; this.n = n;
    const N = p + n;
    for (let i = 0; i < N; i++) if (instant || this.np[i].s === 0) { this.np[i].pos.copy(PACK[i]); if (!instant) this.np[i].pos.multiplyScalar(1.6); }
    while (this.el.length < e) {
      const a = Math.random() * TAU, r = 9 + Math.random() * 3;
      this.el.push({ pos: instant ? V3() : V3(Math.cos(a) * r, Math.sin(a) * r, (Math.random() - 0.5) * 4), fresh: !instant });
    }
    while (this.el.length > e) { const x = this.el.pop(); this.leaving.push({ pos: x.pos.clone(), vel: x.pos.clone().normalize().multiplyScalar(9), t: 0 }); }
    this.e = e;
    if (instant) { this.frame(0, 0, true); }
  }
  nucRadius() { return Math.max(0.3, 0.3 * Math.cbrt((this.p + this.n) / 0.6)); }
  shellR(k) { return SHELL_R[k] * this.shellScale; }
  electronTarget(i, time, out) {
    const sh = shellsOf(this.e); let k = 0, j = i;
    while (k < sh.length && j >= sh[k]) { j -= sh[k]; k++; }
    const n = sh[k] || 1, w = this.spin * 0.55 / (k + 1);
    const a = TAU * j / n + k * 0.7 + time * w + (k === 0 ? Math.PI / 2 : 0);
    const r = this.shellR(k);
    return out.set(Math.cos(a) * r, Math.sin(a) * r, 0);
  }
  shellOf(i) { const sh = shellsOf(this.e); let k = 0, j = i; while (k < sh.length && j >= sh[k]) { j -= sh[k]; k++; } return k; }
  frame(dt, time, snap = false) {
    const N = this.p + this.n, kk = snap ? 1 : 1 - Math.exp(-dt * 6), op = this.opacity;
    // nucleus: protons spread evenly through the neutrons
    const cen = V3(); for (let i = 0; i < N; i++) cen.add(PACK[i]); if (N) cen.divideScalar(N);
    let pi = 0;
    for (let i = 0; i < N; i++) {
      const isP = Math.floor((i + 1) * this.p / N) > Math.floor(i * this.p / N); if (isP) pi++;
      const P = this.np[i];
      P.pos.lerp(_s3.copy(PACK[i]).sub(cen), kk);
      P.s = snap ? 1 : Math.min(1, P.s + dt * 3);
      const base = isP ? COL.p : COL.n;
      _c.copy(base); if (this.hl === 'p' && !isP) _c.lerp(DIMC, 0.65); if (this.hl === 'n' && isP) _c.lerp(DIMC, 0.65); if (this.hl === 'e') _c.lerp(DIMC, 0.5);
      P.col.lerp(_c, snap ? 1 : 1 - Math.exp(-dt * 8));
      const jig = 0.012 * Math.sin(time * 7 + i * 1.7);
      _m4.compose(_s3.copy(P.pos).multiplyScalar(this.nucScale).addScalar(jig), _q, V3(1, 1, 1).multiplyScalar(ease(P.s) * this.nucScale));
      this.nuc.setMatrixAt(i, _m4); this.nuc.setColorAt(i, P.col);
    }
    for (let i = N; i < this.np.length; i++) this.np[i].s = 0;
    this.nuc.count = N; this.nuc.instanceMatrix.needsUpdate = true; if (this.nuc.instanceColor) this.nuc.instanceColor.needsUpdate = true;
    this.nucMat.opacity = op; this.nuc.visible = !this.blob && op > 0.01;
    const nr = this.nucRadius() * this.nucScale;
    this.nucGlow.scale.setScalar(nr * 5); this.nucGlow.material.opacity = 0.3 * op * (N ? 1 : 0);
    // electrons
    const sh = shellsOf(this.e), pos = this.eGlow.geometry.attributes.position, col = this.eGlow.geometry.attributes.color;
    const outer = sh.length - 1;
    let c = 0;
    this.el.forEach((x, i) => {
      const tgt = this.electronTarget(i, time, _s3);
      x.pos.lerp(tgt, snap ? 1 : 1 - Math.exp(-dt * (x.fresh ? 3.2 : 9)));
      if (x.pos.distanceTo(tgt) < 0.05) x.fresh = false;
      _c.copy(COL.e); if (this.hl === 'outer' && this.shellOf(i) === outer) _c.copy(AMBER); if (this.hl === 'p' || this.hl === 'n') _c.lerp(DIMC, 0.25);
      _m4.compose(x.pos, _q, V3(1, 1, 1)); this.eMesh.setMatrixAt(c, _m4); this.eMesh.setColorAt(c, _c);
      const g = op * this.eFade; pos.setXYZ(c, x.pos.x, x.pos.y, x.pos.z); col.setXYZ(c, _c.r * g, _c.g * g, _c.b * g); c++;
    });
    this.leaving = this.leaving.filter(x => (x.t += dt) < 0.9);
    for (const x of this.leaving) {
      x.pos.addScaledVector(x.vel, dt); const f = 1 - x.t / 0.9;
      _m4.compose(x.pos, _q, V3(f, f, f)); this.eMesh.setMatrixAt(c, _m4); this.eMesh.setColorAt(c, COL.e);
      pos.setXYZ(c, x.pos.x, x.pos.y, x.pos.z); col.setXYZ(c, COL.e.r * f * op, COL.e.g * f * op, COL.e.b * f * op); c++;
    }
    this.eMesh.count = c; this.eMesh.instanceMatrix.needsUpdate = true; if (this.eMesh.instanceColor) this.eMesh.instanceColor.needsUpdate = true;
    this.eMat.opacity = op; this.eMesh.visible = op > 0.01;
    pos.needsUpdate = true; col.needsUpdate = true; this.eGlow.geometry.setDrawRange(0, c);
    // shell rings for the occupied shells
    this.rings.forEach((r, k) => {
      const want = (k < sh.length ? (this.hl === 'outer' && k === outer ? 0.85 : 0.38) : 0) * op;
      this.ringOp[k] = snap ? want : lerp(this.ringOp[k], want, 1 - Math.exp(-dt * 5));
      r.material.opacity = this.ringOp[k]; r.visible = this.ringOp[k] > 0.01;
      r.material.color.set(this.hl === 'outer' && k === outer ? 0xffb02e : 0x7fa6d6);
      r.scale.setScalar(this.shellScale);
    });
  }
  // world-space anchors for labels
  protonAt() { const N = this.p + this.n; for (let i = 0; i < N; i++) if (Math.floor((i + 1) * this.p / N) > Math.floor(i * this.p / N)) return this.np[i].pos.clone().multiplyScalar(this.nucScale).applyMatrix4(this.group.matrixWorld); return this.group.position.clone(); }
  neutronAt() { const N = this.p + this.n; for (let i = N - 1; i >= 0; i--) if (!(Math.floor((i + 1) * this.p / N) > Math.floor(i * this.p / N))) return this.np[i].pos.clone().multiplyScalar(this.nucScale).applyMatrix4(this.group.matrixWorld); return this.group.position.clone(); }
  electronAt(i = 0) { const x = this.el[Math.min(i, this.el.length - 1)]; return x ? x.pos.clone().applyMatrix4(this.group.matrixWorld) : this.group.position.clone(); }
  ringAt(k, ang = 0.6) { const r = this.shellR(k); return V3(Math.cos(ang) * r, Math.sin(ang) * r, 0).applyMatrix4(this.group.matrixWorld); }
  centre() { return V3().applyMatrix4(this.group.matrixWorld); }
}

/* ================================================================== */
/* Labels                                                               */
/* ================================================================== */
const labelEls = [];
let LABELS = [];
function setLabels(list) { LABELS = list || []; }
const _pv = V3();
function project(v) { _pv.copy(v).project(camera); return { x: (_pv.x + 1) / 2 * W, y: (1 - _pv.y) / 2 * H, z: _pv.z }; }
function drawLabels() {
  const lines = [];
  LABELS.forEach((L, i) => {
    let el = labelEls[i];
    if (!el) { el = document.createElement('div'); labelsEl.appendChild(el); labelEls[i] = el; }
    const show = (OPT.labels || L.always) && (L.when ? L.when() : true);
    if (!show) { el.style.display = 'none'; return; }
    const a = project(typeof L.at === 'function' ? L.at() : L.at);
    if (a.z > 1) { el.style.display = 'none'; return; }
    const html = typeof L.text === 'function' ? L.text() : L.text, cls = 'label ' + (L.cls || '');
    if (el._t !== html) { el.innerHTML = html; el._t = html; }
    if (el.className !== cls) el.className = cls;
    el.style.display = '';
    const k = Math.min(1, W / 900), hw = el.offsetWidth / 2 + 6;
    const x = clamp(a.x + (L.dx || 0) * k, hw, W - hw), y = clamp(a.y + (L.dy || 0) * Math.max(k, 0.7), 20, H - 20);
    el.style.left = x + 'px'; el.style.top = y + 'px';
    if ((L.dx || L.dy) && !L.noLine) lines.push([a.x, a.y, x, y]);
  });
  for (let i = LABELS.length; i < labelEls.length; i++) labelEls[i].style.display = 'none';
  leaders.innerHTML = lines.map(([x1, y1, x2, y2]) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="rgba(220,230,245,.55)" stroke-width="1.3"/><circle cx="${x1}" cy="${y1}" r="3" fill="#eef2f7"/>`).join('');
}

/* ================================================================== */
/* Camera                                                               */
/* ================================================================== */
const CAM = { from: null, to: null, t: 1 };
function camAt(target, dist, elev = 0, az = 0) {
  const e = elev * Math.PI / 180, a = az * Math.PI / 180;
  return [[target[0] + dist * Math.cos(e) * Math.sin(a), target[1] + dist * Math.sin(e), target[2] + dist * Math.cos(e) * Math.cos(a)], target];
}
function camGo([pos, target], instant = false) {
  const to = { p: V3(...pos), q: V3(...target) };
  const aspect = W / Math.max(1, H - capSpace());
  if (aspect < 1.25) to.p.sub(to.q).multiplyScalar(clamp(1.25 / aspect, 1, 2.3)).add(to.q);
  CAM.from = { p: camera.position.clone(), q: controls.target.clone() }; CAM.to = to; CAM.t = instant ? 1 : 0;
  if (instant) { camera.position.copy(to.p); controls.target.copy(to.q); }
}
controls.addEventListener('start', () => { CAM.t = 1; });
function updateCam(rdt) {
  if (CAM.t < 1 && CAM.to) { CAM.t = Math.min(1, CAM.t + rdt / 1.1); const k = ease(CAM.t); camera.position.lerpVectors(CAM.from.p, CAM.to.p, k); controls.target.lerpVectors(CAM.from.q, CAM.to.q, k); }
  controls.update();
}
const capSpace = () => ($('#cap').classList.contains('min') ? 70 : $('#cap').offsetHeight + (W < 900 ? 16 : 28));
function fitView() {
  const top = W < 900 ? 44 : 50, free = Math.max(H * 0.45, H - capSpace() - top);
  camera.setViewOffset(W, free, 0, -top, W, H); camera.updateProjectionMatrix();
}

/* ================================================================== */
/* Step player                                                          */
/* ================================================================== */
const TABS = {};
const curStep = () => TABS[S.tab].steps[S.step[S.tab]];
function renderSteps() {
  const T = TABS[S.tab], i = S.step[S.tab], st = T.steps[i], n = T.steps.length;
  $('#stepNum').textContent = T.stepLabel ? T.stepLabel(st, i) : `Step ${i + 1} of ${n}`;
  $('#stepTitle').textContent = st.title;
  $('#stepText').innerHTML = st.text;
  $('#prevBtn').disabled = i === 0;
  $('#nextBtn').textContent = i === n - 1 ? 'Start again ↺' : 'Next →';
  $('#dots').innerHTML = T.steps.map((s, k) => `<button aria-label="Step ${k + 1}: ${s.title}" ${k === i ? 'aria-current="step"' : ''} data-go="${k}"></button>`).join('');
  $$(`[data-steps="${S.tab}"] button`).forEach((b, k) => { if (k === i) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current'); b.classList.toggle('done', k < i); });
  S.t = 0;
  setLabels(st.labels ? st.labels() : []);
  T.applyStep?.(st, i);
  if (st.cam) camGo(typeof st.cam === 'function' ? st.cam() : st.cam);
}
function goStep(i) { const n = TABS[S.tab].steps.length; S.step[S.tab] = (i + n) % n; renderSteps(); }
$('#prevBtn').addEventListener('click', () => goStep(S.step[S.tab] - 1));
$('#nextBtn').addEventListener('click', () => goStep(S.step[S.tab] + 1));
$('#dots').addEventListener('click', e => { const b = e.target.closest('[data-go]'); if (b) goStep(+b.dataset.go); });
$('#capMin').addEventListener('click', () => {
  const min = $('#cap').classList.toggle('min');
  $('#capMin').textContent = min ? 'Show' : 'Hide'; $('#capMin').setAttribute('aria-expanded', String(!min)); fitView();
});
function buildStepLists() {
  for (const [k, T] of Object.entries(TABS)) {
    const ol = $(`[data-steps="${k}"]`); if (!ol) continue;
    ol.innerHTML = T.steps.map((s, j) => `<li><button data-go="${j}">${T.listTitle ? T.listTitle(s) : s.title}</button></li>`).join('');
    ol.addEventListener('click', e => { const b = e.target.closest('[data-go]'); if (b) goStep(+b.dataset.go); });
  }
}
function setHud(k, v, s = '') { const h = k ? `<div class="k">${k}</div><div class="v">${v}</div>${s ? `<div class="s">${s}</div>` : ''}` : ''; if (hud._h !== h) { hud.innerHTML = h; hud._h = h; } }

// mini periodic table (groups 1–7 and 0) used by two tabs
function buildPTable(box, onPick) {
  const cells = [];
  const head = ['1', '2', '3', '4', '5', '6', '7', '0'].map(g => `<div class="gh">${g}</div>`).join('');
  const colOf = z => { const g = EL[z].group; return g === 0 ? 8 : g; };
  for (let period = 1; period <= 4; period++) {
    const row = Array(8).fill('<div></div>');
    for (let z = 1; z <= 20; z++) if (EL[z].period === period) row[colOf(z) - 1] = `<button data-z="${z}" title="${EL[z].name}" aria-pressed="false"><small>${z}</small><b>${EL[z].sym}</b></button>`;
    cells.push(row.join(''));
  }
  box.innerHTML = head + cells.join('');
  box.addEventListener('click', e => { const b = e.target.closest('[data-z]'); if (b) onPick(+b.dataset.z); });
  return z => $$('[data-z]', box).forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.z === z)));
}

/* ================================================================== */
/* 1. Build an atom                                                     */
/* ================================================================== */
{
  const group = new THREE.Group(); scene.add(group);
  const atom = new Atom(group);
  const B = { p: 6, n: 6, e: 6 };
  atom.set(6, 6, 6, true);
  const markPT = buildPTable($('[data-ptable="build"]'), z => { B.p = z; B.e = z; B.n = EL[z].A - z; update(); });
  function update() {
    atom.set(B.p, B.n, B.e);
    const E = EL[B.p], q = B.p - B.e, A = B.p + B.n;
    $('#bP').textContent = B.p; $('#bN').textContent = B.n; $('#bE').textContent = B.e;
    $('#bA').textContent = A; $('#bZ').textContent = B.p; $('#bSym').textContent = E.sym; $('#bQ').textContent = chargeStr(q);
    $('#bName').textContent = `${E.name}-${A}`;
    $('#bType').textContent = q === 0 ? 'Atom: no overall charge' : q > 0 ? `Positive ion: lost ${q} electron${q > 1 ? 's' : ''}` : `Negative ion: gained ${-q} electron${q < -1 ? 's' : ''}`;
    $('#rZ').textContent = B.p; $('#rA').textContent = A; $('#rQ').textContent = q === 0 ? '0' : (q > 0 ? '+' : '−') + Math.abs(q);
    $('#rC').textContent = B.e ? shellsOf(B.e).join(',') : '–';
    $$('[data-add]').forEach(b => { const k = b.dataset.add, d = +b.dataset.d; b.disabled = k === 'p' ? (B.p + d < 1 || B.p + d > 20) : k === 'n' ? (B.n + d < 0 || B.n + d > 26) : (B.e + d < 0 || B.e + d > 20); });
    markPT(B.p);
  }
  $$('[data-add]').forEach(b => b.addEventListener('click', () => { B[b.dataset.add] += +b.dataset.d; update(); }));
  update();
  const name = () => { const q = B.p - B.e; return `${EL[B.p].sym}${q ? sup(chargeStr(q)) : ''}`; };
  TABS.build = {
    group, atom, B,
    steps: [
      { title: 'Build an atom', text: 'Use the <b>+</b> and <b>−</b> buttons to add or take away protons, neutrons and electrons. The number of <b>protons</b> decides which element it is.',
        cam: () => camAt([0, 0, 0], 17, 14, 8),
        labels: () => [{ text: () => `<b>${EL[B.p].name}</b>`, cls: 'big', at: () => V3(0, atom.shellR(Math.max(0, shellsOf(B.e).length - 1)) + 1.2, 0), always: true }] },
      { title: 'The nucleus', text: 'The <b>nucleus</b> is in the centre. It holds the <b>protons</b> (charge +1) and the <b>neutrons</b> (no charge). Almost all of the mass of the atom is in the nucleus.',
        cam: () => camAt([0, 0, 0], 8.5, 12, 18), hl: null, eFade: 0.12,
        labels: () => [
          { text: 'Proton (+1)', cls: 'p', at: () => atom.protonAt(), dx: -150, dy: -70, when: () => B.p > 0 },
          { text: 'Neutron (0)', cls: 'n', at: () => atom.neutronAt(), dx: 150, dy: 60, when: () => B.n > 0 },
          { text: 'Nucleus', at: () => V3(0, -atom.nucRadius(), 0), dx: -40, dy: 110 }] },
      { title: 'Electrons in shells', text: '<b>Electrons</b> (charge −1) move around the nucleus in <b>shells</b> (energy levels) at different distances from it. An electron has a very small mass.',
        cam: () => camAt([0, 0, 0], 17, 14, 8), hl: 'e',
        labels: () => [
          { text: 'Electron (−1)', cls: 'e', at: () => atom.electronAt(Math.max(0, B.e - 1)), dx: 120, dy: -60, when: () => B.e > 0 },
          ...[0, 1, 2, 3].map(k => ({ text: `Shell ${k + 1}`, cls: 'plain', at: () => atom.ringAt(k, -2.4), dx: -40, dy: 20, when: () => shellsOf(B.e).length > k, noLine: true }))] },
      { title: 'Atoms have no overall charge', text: 'In an atom the number of electrons is <b>equal</b> to the number of protons, so the charges cancel. Add or take away an electron and it becomes an <b>ion</b>, with an overall charge.',
        cam: () => camAt([0, 0, 0], 17, 14, 8),
        labels: () => [{ text: () => { const q = B.p - B.e; return q === 0 ? `${B.p} protons, ${B.e} electrons: no overall charge` : `${B.p} protons, ${B.e} electrons: ion ${name()}`; }, cls: 'hi', at: () => V3(0, -atom.shellR(Math.max(0, shellsOf(B.e).length - 1)) - 1.3, 0), always: true }] },
      { title: 'How big is an atom?', text: 'Atoms are tiny: the radius of an atom is about <b>0.1 nm</b> (1 × 10<sup>−10</sup> m). The radius of the nucleus is less than <b>1/10 000</b> of that, so most of an atom is <b>empty space</b>. The model on screen is not to scale.',
        cam: () => camAt([0, 0, 0], 40, 14, 8), dur: 4,
        labels: () => [{ text: 'Nucleus: really far smaller than this dot', at: () => V3(0, 0, 0), dx: 150, dy: -80 }, { text: 'Electrons', cls: 'e', at: () => atom.electronAt(0), dx: -110, dy: -50, when: () => B.e > 0 }] },
    ],
    applyStep(st) { atom.hl = st.hl || null; atom.eFade = st.eFade || 1; },
    frame(t, dt) {
      const big = S.step.build === 4;
      atom.shellScale = lerp(atom.shellScale, big ? 2.6 : 1, 1 - Math.exp(-dt * 2.5));
      atom.nucScale = lerp(atom.nucScale, big ? 0.25 : 1, 1 - Math.exp(-dt * 2.5));
      atom.frame(dt, S.time);
      group.rotation.y = Math.sin(S.time * 0.25) * 0.25;
      const q = B.p - B.e;
      setHud('', '');
      if (S.step.build === 3) setHud(q === 0 ? 'Atom' : 'Ion', name(), q === 0 ? 'protons = electrons' : q > 0 ? 'more protons than electrons' : 'more electrons than protons');
    },
  };
}

/* ================================================================== */
/* 2. Isotopes                                                          */
/* ================================================================== */
{
  const group = new THREE.Group(); scene.add(group);
  const ISO = {
    H: { z: 1, list: [[1, 99.98], [2, 0.02], [3, 0]] },
    Li: { z: 3, list: [[6, 7.5], [7, 92.5]] },
    B: { z: 5, list: [[10, 20], [11, 80]] },
    C: { z: 6, list: [[12, 98.9], [13, 1.1], [14, 0]] },
    Mg: { z: 12, list: [[24, 79], [25, 10], [26, 11]] },
    Cl: { z: 17, list: [[35, 75], [37, 25]] },
  };
  const I = { el: 'Cl', ab: 75 };
  const atoms = [0, 1, 2].map(() => new Atom(group));
  // a sample of 100 atoms for relative atomic mass
  const sample = new THREE.InstancedMesh(new THREE.SphereGeometry(0.42, 20, 14), new THREE.MeshPhysicalMaterial({ roughness: 0.35, clearcoat: 1 }), 100);
  sample.visible = false; group.add(sample);
  const SAMPLE_COLS = [new THREE.Color('#5cc8fa'), new THREE.Color('#ffb02e'), new THREE.Color('#c084fc')];
  const sampleOrder = (() => { const r = seeded(11), a = [...Array(100).keys()]; for (let i = 99; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; })();
  let sampleOn = 0;
  const abundances = () => { const L = ISO[I.el].list; return L.length === 2 ? [I.ab, 100 - I.ab] : L.map(x => x[1]); };
  const spacing = () => { const z = ISO[I.el].z, sh = shellsOf(z).length; return SHELL_R[sh - 1] * 2 + 2.2; };
  function layout(instant) {
    const L = ISO[I.el].list, z = ISO[I.el].z, sp = spacing();
    atoms.forEach((a, i) => {
      const on = i < L.length; a.group.visible = on; if (!on) return;
      a.group.position.x = (i - (L.length - 1) / 2) * sp;
      a.set(z, L[i][0] - z, z, instant);
    });
    $('#isoPick').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.el === I.el)));
    panel();
  }
  function panel() {
    const L = ISO[I.el].list, z = ISO[I.el].z, E = EL[z], ab = abundances();
    $('#isoTable').innerHTML = `<thead><tr><th>Isotope</th><th>p</th><th>n</th><th>e</th><th>Abundance</th></tr></thead><tbody>${L.map(([A], i) => `<tr><td><i style="background:${'#' + SAMPLE_COLS[i].getHexString()}"></i>${E.name}-${A}</td><td>${z}</td><td>${A - z}</td><td>${z}</td><td>${ab[i] === 0 ? 'trace' : ab[i] + '%'}</td></tr>`).join('')}</tbody>`;
    $('#abCtl').hidden = L.length !== 2;
    $('#abName').textContent = `${E.name}-${L[0][0]}`; $('#abOut').textContent = `${I.ab}% (${E.name}-${L[1] ? L[1][0] : ''}: ${100 - I.ab}%)`; $('#ab').value = I.ab;
    const ram = L.reduce((s, [A], i) => s + A * ab[i], 0) / 100;
    const terms = L.map(([A], i) => ab[i] ? `(${A} × ${ab[i]})` : null).filter(Boolean).join(' + ');
    $('#ramWork').innerHTML = `Relative atomic mass, A<sub>r</sub> = [${terms}] ÷ 100 = <b>${ram.toFixed(1)}</b>`;
  }
  $('#isoPick').innerHTML = Object.keys(ISO).map(k => `<button data-el="${k}" aria-pressed="false">${EL[ISO[k].z].name}</button>`).join('');
  $('#isoPick').addEventListener('click', e => { const b = e.target.closest('[data-el]'); if (!b) return; I.el = b.dataset.el; const L = ISO[I.el].list; if (L.length === 2) I.ab = L[0][1]; layout(false); camGo(curStep().cam()); setLabels(curStep().labels()); });
  $('#ab').addEventListener('input', e => { I.ab = +e.target.value; panel(); });
  const width = () => spacing() * ISO[I.el].list.length;
  const camWide = () => camAt([0, 0, 0], Math.max(18, width() * 1.25), 12, 0);
  const isoName = i => `${EL[ISO[I.el].z].name}-${ISO[I.el].list[i][0]}`;
  const nameLabels = () => ISO[I.el].list.map((L, i) => ({ text: () => `<b>${isoName(i)}</b>`, cls: 'big', at: () => atoms[i].centre().add(V3(0, -SHELL_R[shellsOf(ISO[I.el].z).length - 1] - 1.4, 0)), always: true }));
  TABS.isotopes = {
    group,
    steps: [
      { title: 'Isotopes', text: '<b>Isotopes</b> are atoms of the same element that have <b>different numbers of neutrons</b>. Pick an element to see its isotopes side by side.', cam: camWide, labels: nameLabels },
      { title: 'Same protons, same electrons', text: 'Isotopes of an element have the <b>same number of protons</b> (the same atomic number) and the <b>same number of electrons</b>, arranged the same way. So they react in the same way.', cam: camWide, hl: 'p',
        labels: () => [...nameLabels(), { text: () => `${ISO[I.el].z} proton${ISO[I.el].z > 1 ? 's' : ''} in each`, cls: 'p', at: () => atoms[0].protonAt(), dx: -60, dy: -90 }] },
      { title: 'Different neutrons', text: 'They have <b>different numbers of neutrons</b>, so they have different <b>mass numbers</b>.', cam: camWide, hl: 'n',
        labels: () => [...nameLabels(), ...ISO[I.el].list.map(([A], i) => ({ text: `${A - ISO[I.el].z} neutron${A - ISO[I.el].z === 1 ? '' : 's'}`, cls: 'n', at: () => atoms[i].centre(), dx: 0, dy: -95, when: () => true }))] },
      { title: 'Relative atomic mass', text: 'A sample of an element is a <b>mixture of its isotopes</b>. The <b>relative atomic mass</b> is the mean mass of its atoms, taking into account how common (abundant) each isotope is. Here are 100 atoms.',
        cam: () => camAt([0, 0, 0], 26, 18, 0), sample: true,
        labels: () => ISO[I.el].list.map((_, i) => ({ text: () => `${isoName(i)}: ${Math.round(abundances()[i])}`, cls: 'big', at: () => V3((i - (ISO[I.el].list.length - 1) / 2) * 9, -7.4, 0), always: true, when: () => abundances()[i] > 0 || i < 2 })) },
    ],
    applyStep(st) { atoms.forEach(a => { a.hl = st.hl || null; }); sampleOn = st.sample ? 1 : 0; },
    enter() { layout(true); },
    frame(t, dt) {
      const k = 1 - Math.exp(-dt * 4);
      atoms.forEach(a => { a.opacity = lerp(a.opacity, 1 - sampleOn, k); a.frame(dt, S.time); a.group.visible = a.group.visible && a.opacity > 0.02; });
      const L = ISO[I.el].list; atoms.forEach((a, i) => { a.group.visible = i < L.length && a.opacity > 0.02; });
      sample.visible = sampleOn > 0;
      if (sample.visible) {
        const ab = abundances(), cut = []; let acc = 0; ab.forEach(x => { acc += x; cut.push(Math.round(acc)); });
        const grow = clamp(t / 1.2, 0, 1);
        for (let i = 0; i < 100; i++) {
          const slot = sampleOrder[i], gx = slot % 10, gy = Math.floor(slot / 10);
          let iso = cut.findIndex(c => i < c); if (iso < 0) iso = 0;
          const A = L[iso][0], s = (0.8 + 0.2 * A / L[L.length - 1][0]) * ease(clamp(grow * 1.6 - (gy / 10) * 0.6, 0, 1));
          _m4.compose(V3((gx - 4.5) * 1.25, (4.5 - gy) * 1.25 + 0.8, Math.sin(i * 1.3 + S.time) * 0.1), _q, V3(s, s, s));
          sample.setMatrixAt(i, _m4); sample.setColorAt(i, SAMPLE_COLS[iso]);
        }
        sample.instanceMatrix.needsUpdate = true; sample.instanceColor.needsUpdate = true;
      }
      if (sampleOn) { const ab = abundances(), ram = L.reduce((s, [A], i) => s + A * ab[i], 0) / 100; setHud('Relative atomic mass', ram.toFixed(1), `${EL[ISO[I.el].z].name}`); }
      else setHud('', '');
      group.rotation.y = sampleOn ? 0 : Math.sin(S.time * 0.25) * 0.12;
    },
  };
}

/* ================================================================== */
/* 3. Electron shells                                                    */
/* ================================================================== */
{
  const group = new THREE.Group(); scene.add(group);
  const atom = new Atom(group);
  const SH = { z: 11 };
  const FILL = 0.42;   // seconds per electron
  const markPT = buildPTable($('[data-ptable="shells"]'), z => { SH.z = z; atom.set(z, EL[z].A - z, curStep().fill ? 0 : z, true); S.t = 0; panel(); setLabels(curStep().labels()); camGo(curStep().cam()); });
  function diagram(z) {
    const sh = shellsOf(z), R = [38, 62, 86, 110];
    let s = `<circle r="18" fill="${CSSV.proton}" opacity=".9"/><text y="5" text-anchor="middle" font-size="13" font-weight="700" fill="#fff">${EL[z].sym}</text>`;
    sh.forEach((n, k) => {
      s += `<circle r="${R[k]}" fill="none" stroke="currentColor" stroke-opacity=".35" stroke-width="1.5"/>`;
      for (let j = 0; j < n; j++) {
        let ang, off = 0;
        if (k === 0) ang = j === 0 ? -90 : 90;
        else { const side = j % 4; ang = -90 + side * 90; if (n > 4) off = j < 4 ? -9 : 9; else off = 0; }
        const a = ang * Math.PI / 180, x = Math.cos(a) * R[k] - Math.sin(a) * off, y = Math.sin(a) * R[k] + Math.cos(a) * off;
        const outer = k === sh.length - 1;
        s += `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)})" stroke="${outer ? '#e8930c' : CSSV.electron}" stroke-width="2.6" stroke-linecap="round"><path d="M-4 -4L4 4M4 -4L-4 4"/></g>`;
      }
    });
    $('#sDiagram').innerHTML = s;
  }
  function panel() {
    const z = SH.z, sh = shellsOf(z), E = EL[z];
    $('#sConfig').textContent = sh.join(',');
    $('#sOuter').textContent = sh[sh.length - 1]; $('#sGroup').textContent = E.group === 0 ? '0 (full outer shell)' : E.group;
    $('#sShells').textContent = sh.length; $('#sPeriod').textContent = E.period;
    diagram(z); markPT(z);
  }
  atom.set(11, 12, 0, true); panel();
  const sh = () => shellsOf(SH.z);
  const cam = () => camAt([0, 0, 0], 16 + sh().length * 2.2, 12, 6);
  const shellLabels = () => sh().map((n, k) => ({ text: () => `Shell ${k + 1}: ${atom.e >= sh().slice(0, k + 1).reduce((a, b) => a + b, 0) ? n : Math.max(0, atom.e - sh().slice(0, k).reduce((a, b) => a + b, 0))}`, cls: 'plain', at: () => atom.ringAt(k, -0.9 - k * 0.12), dx: 60 + k * 20, dy: 20 + k * 10, noLine: true }));
  TABS.shells = {
    group, atom,
    steps: [
      { title: 'Shells fill from the inside', text: 'Electrons go into the <b>lowest energy level</b> first: the shell <b>closest to the nucleus</b>. When a shell is full, the next electron starts a new shell further out. Press ↺ to watch again.', cam, labels: shellLabels, dur: 99, fill: true },
      { title: '2, then 8, then 8', text: 'For the first 20 elements, the first shell holds up to <b>2</b> electrons, the second up to <b>8</b> and the third up to <b>8</b>. We write the arrangement as numbers, for example sodium is <b>2,8,1</b>.', cam, labels: shellLabels },
      { title: 'Outer electrons and the group', text: 'The number of electrons in the <b>outer shell</b> is the same as the element\'s <b>group</b> number. Elements in the same group react in similar ways. Group 0 elements have a full outer shell.', cam, hl: 'outer',
        labels: () => [{ text: () => `Outer shell: ${sh()[sh().length - 1]} electron${sh()[sh().length - 1] > 1 ? 's' : ''} → Group ${EL[SH.z].group}`, cls: 'hi', at: () => atom.ringAt(sh().length - 1, 0.75), dx: 90, dy: -60 }] },
      { title: 'Number of shells and the period', text: 'The number of <b>occupied shells</b> is the same as the <b>period</b> (row) of the periodic table. Sodium has 3 shells, so it is in period 3.', cam,
        labels: () => [{ text: () => `${sh().length} shell${sh().length > 1 ? 's' : ''} → Period ${EL[SH.z].period}`, cls: 'hi', at: () => atom.ringAt(sh().length - 1, 2.3), dx: -80, dy: -60 }] },
    ],
    applyStep(st) { atom.hl = st.hl || null; atom.set(SH.z, EL[SH.z].A - SH.z, st.fill ? 0 : SH.z, !!st.fill); },
    enter() { atom.set(SH.z, EL[SH.z].A - SH.z, curStep().fill ? 0 : SH.z, true); },
    frame(t, dt) {
      if (curStep().fill) { const want = clamp(Math.floor((t - 0.4) / FILL) + 1, 0, SH.z); if (want !== atom.e) atom.set(SH.z, EL[SH.z].A - SH.z, want); }
      atom.frame(dt, S.time);
      group.rotation.y = Math.sin(S.time * 0.25) * 0.2;
      setHud(EL[SH.z].name, atom.e ? shellsOf(atom.e).join(',') : '–', `${atom.e} of ${SH.z} electrons`);
    },
  };
  TABS.shells.reset = () => { if (curStep().fill) atom.set(SH.z, EL[SH.z].A - SH.z, 0, true); };
}

/* ================================================================== */
/* 4. Alpha scattering                                                  */
/* ================================================================== */
{
  const group = new THREE.Group(); scene.add(group);
  const lab = new THREE.Group(), foilView = new THREE.Group(); group.add(lab, foilView);
  const SC = { view: 'lab', model: 'nuclear', firing: true, rate: 8, acc: 0, counts: { straight: 0, deflect: 0, back: 0 }, hl: null };
  // ---- the atoms in the foil (shared by both views) ----
  const D = 4, COLS = [-8, -4, 0, 4, 8], D0 = 0.008, R_ATOM = 2;
  const nucleiAt = (() => { const out = []; COLS.forEach((x, c) => { for (let y = -18; y <= 18; y += D) out.push(V3(x, y + (c % 2 ? D / 2 : 0), 0)); }); return out; })();
  // follow one alpha particle through the foil: it turns sharply only when it passes very close to a nucleus
  function alphaPath(y0) {
    const pts = [V3(-16, y0, 0)]; let p = pts[0].clone(), dir = V3(1, 0, 0);
    for (const cx of COLS) {
      if (dir.x <= 0) break;
      // nearest nucleus in this column to the line
      let best = null, bd = 1e9;
      for (const n of nucleiAt) { if (n.x !== cx) continue; const s = n.clone().sub(p).dot(dir); if (s <= 0) continue; const perp = n.clone().sub(p).addScaledVector(dir, -s); const d = perp.length(); if (d < bd) { bd = d; best = { n, s, perp }; } }
      if (!best) continue;
      const b = SC.model === 'nuclear' ? bd : Math.max(bd, R_ATOM);
      const theta = 2 * Math.atan(D0 / (2 * Math.max(b, 1e-5)));
      const closest = p.clone().addScaledVector(dir, best.s);
      const awaySign = Math.sign(dir.x * (-best.perp.y) - dir.y * (-best.perp.x)) || (Math.random() < 0.5 ? 1 : -1);
      p = closest; pts.push(p.clone());
      dir.applyAxisAngle(V3(0, 0, 1), awaySign * theta);
    }
    pts.push(p.clone().addScaledVector(dir, 40));
    const ang = Math.acos(clamp(dir.x, -1, 1)) * 180 / Math.PI;
    return { pts, ang, side: Math.sign(dir.y) || 1, dir };
  }
  const classify = a => (a < 10 ? 'straight' : a <= 90 ? 'deflect' : 'back');
  // ---- lab bench ----
  const RING = 9;
  {
    const lead = new THREE.Mesh(new THREE.BoxGeometry(2.6, 2.2, 2.2), new THREE.MeshStandardMaterial({ color: 0x4a5160, roughness: 0.7, metalness: 0.3 }));
    lead.position.set(-RING + 2.4, 0, 0); lab.add(lead);
    const hole = new THREE.Mesh(new THREE.CircleGeometry(0.25, 20), new THREE.MeshBasicMaterial({ color: 0x0a0d12 })); hole.rotation.y = Math.PI / 2; hole.position.set(-RING + 3.71, 0, 0); lab.add(hole);
    const src = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xffcf5a, transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending })); src.scale.setScalar(1.4); src.position.set(-RING + 3.8, 0, 0); lab.add(src);
    const foil = new THREE.Mesh(new THREE.BoxGeometry(0.06, 3.4, 3.4), new THREE.MeshStandardMaterial({ color: 0xe0b23a, metalness: 0.95, roughness: 0.25, emissive: 0x3a2a00, emissiveIntensity: 0.4 }));
    lab.add(foil);
    // detector screen: a ring around the foil, coloured in three zones
    const zone = (a0, a1, color) => {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(RING, RING, 1.6, 96, 1, true, a0, a1 - a0), new THREE.MeshStandardMaterial({ color, roughness: 0.6, side: THREE.DoubleSide, transparent: true, opacity: 0.28, emissive: color, emissiveIntensity: 0.15, depthWrite: false }));
      m.rotation.x = Math.PI / 2; lab.add(m); return m;
    };
    // cylinder theta starts at +z; rotated so it lies in the x-y plane. Build zones by angle from the beam (+x)
    lab.userData.zones = [];
    const toCyl = deg => (deg + 90) * Math.PI / 180;   // maps an angle from the beam to the cylinder's angle after it is turned flat
    const Z = [[-10, 10, '#3fb37f', 'straight'], [10, 90, '#e8a33a', 'deflect'], [-90, -10, '#e8a33a', 'deflect'], [90, 270, '#ef5b5b', 'back']];
    for (const [a0, a1, c, k] of Z) { const m = zone(toCyl(a0), toCyl(a1), c); m.userData.k = k; lab.userData.zones.push(m); }
    const chamber = new THREE.Mesh(new THREE.CylinderGeometry(RING + 0.9, RING + 0.9, 2.4, 96, 1, true), shellMat(0x9ec5ff, 0.02, 0.25)); chamber.rotation.x = Math.PI / 2; lab.add(chamber);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(RING + 1.2, RING + 1.2, 0.3, 96), new THREE.MeshStandardMaterial({ color: 0x1b2230, roughness: 0.8 })); base.rotation.x = Math.PI / 2; base.position.z = -1.35; lab.add(base);
  }
  // ---- inside the foil ----
  const nucMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.16, 16, 12), new THREE.MeshStandardMaterial({ color: 0xffd36b, emissive: 0xd4a72c, emissiveIntensity: 0.8 }), nucleiAt.length);
  nucleiAt.forEach((n, i) => { _m4.makeTranslation(n.x, n.y, n.z); nucMesh.setMatrixAt(i, _m4); });
  foilView.add(nucMesh);
  const nucGlow = glowPoints(nucleiAt.length, 1.4); nucleiAt.forEach((n, i) => { nucGlow.geometry.attributes.position.setXYZ(i, n.x, n.y, n.z); nucGlow.geometry.attributes.color.setXYZ(i, 0.9, 0.6, 0.15); }); nucGlow.geometry.setDrawRange(0, nucleiAt.length); foilView.add(nucGlow);
  const cloudMat = shellMat(0x6fa8ff, 0.015, 0.22), puddingMat = shellMat(0xff7a8a, 0.12, 0.45);
  const clouds = new THREE.InstancedMesh(new THREE.SphereGeometry(R_ATOM * 0.98, 32, 20), cloudMat, nucleiAt.length);
  const puddings = new THREE.InstancedMesh(new THREE.SphereGeometry(R_ATOM * 0.98, 32, 20), puddingMat, nucleiAt.length);
  nucleiAt.forEach((n, i) => { _m4.makeTranslation(n.x, n.y, n.z); clouds.setMatrixAt(i, _m4); puddings.setMatrixAt(i, _m4); });
  foilView.add(clouds, puddings);
  // embedded electrons for the plum pudding atoms
  const plumE = new THREE.InstancedMesh(new THREE.SphereGeometry(0.13, 10, 8), new THREE.MeshStandardMaterial({ color: 0x5cc8fa, emissive: 0x2a8fd0, emissiveIntensity: 0.8 }), nucleiAt.length * 6);
  { const r = seeded(5); let k = 0; nucleiAt.forEach(n => { for (let j = 0; j < 6; j++) { const a = r() * TAU, rr = 0.5 + r() * 1.2; _m4.makeTranslation(n.x + Math.cos(a) * rr, n.y + Math.sin(a) * rr, (r() - 0.5)); plumE.setMatrixAt(k++, _m4); } }); }
  foilView.add(plumE);
  // ---- alpha particles ----
  const MAXA = 160, alphas = [];
  const aPts = glowPoints(MAXA, 1.5); group.add(aPts);
  const aCore = new THREE.InstancedMesh(new THREE.SphereGeometry(0.12, 12, 8), new THREE.MeshBasicMaterial({ color: 0xfff1c2 }), MAXA); aCore.count = 0; group.add(aCore);
  const trailGeo = new THREE.BufferGeometry(); trailGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAXA * 2 * 3), 3)); trailGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(MAXA * 2 * 3), 3));
  const trails = new THREE.LineSegments(trailGeo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false })); trails.frustumCulled = false; group.add(trails);
  // flashes on the screen
  const MAXF = 80, flashes = []; const fPts = glowPoints(MAXF, 2.4); lab.add(fPts);
  // persistent marks: where particles landed (only for the lab view)
  const ZC = { straight: new THREE.Color('#5fe0a0'), deflect: new THREE.Color('#ffc160'), back: new THREE.Color('#ff7b7b') };
  function spawn() {
    if (alphas.length >= MAXA) return;
    const y0 = (Math.random() - 0.5) * 30, P = alphaPath(y0);
    if (SC.view === 'lab') {
      // in the lab the foil is tiny: the beam goes to the foil and leaves at the same angle it would inside the foil
      const a = P.ang * Math.PI / 180 * P.side, src = V3(-RING + 3.8, (Math.random() - 0.5) * 0.25, (Math.random() - 0.5) * 0.25), hit = V3(0, src.y * 0.4, src.z * 0.4);
      const out = V3(Math.cos(a), Math.sin(a), 0);
      alphas.push({ pts: [src, hit, hit.clone().addScaledVector(out, RING - 0.1)], seg: 0, u: 0, v: 13, k: classify(P.ang), lab: true, trail: [] });
    } else {
      alphas.push({ pts: P.pts, seg: 0, u: 0, v: 9, k: classify(P.ang), lab: false, trail: [] });
    }
  }
  function count(k) {
    SC.counts[k]++;
    const c = SC.counts, T = c.straight + c.deflect + c.back;
    $('#cS').textContent = c.straight; $('#cD').textContent = c.deflect; $('#cB').textContent = c.back; $('#cT').textContent = T;
    const pc = n => (T ? (n / T * 100).toFixed(1) + '%' : '–');
    $('#pS').textContent = pc(c.straight); $('#pD').textContent = pc(c.deflect); $('#pB').textContent = pc(c.back);
    const bars = $$('.counts .barw i'); [c.straight, c.deflect, c.back].forEach((n, i) => { bars[i].style.width = T ? `${Math.max(n ? 2 : 0, n / T * 100)}%` : '0'; });
  }
  function resetCounts() { SC.counts = { straight: 0, deflect: 0, back: 0 }; alphas.length = 0; flashes.length = 0; ['cS', 'cD', 'cB', 'cT'].forEach(id => { $('#' + id).textContent = '0'; }); ['pS', 'pD', 'pB'].forEach(id => { $('#' + id).textContent = '–'; }); $$('.counts .barw i').forEach(b => { b.style.width = '0'; }); }
  function setView(v) { SC.view = v; alphas.length = 0; $$('[data-sview]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.sview === v))); lab.visible = v === 'lab'; foilView.visible = v === 'atoms'; }
  function setModel(m) { SC.model = m; alphas.length = 0; resetCounts(); $$('[data-smodel]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.smodel === m))); }
  $$('[data-sview]').forEach(b => b.addEventListener('click', () => { setView(b.dataset.sview); camGo(viewCam()); setLabels(labelsFor()); }));
  $$('[data-smodel]').forEach(b => b.addEventListener('click', () => { setModel(b.dataset.smodel); setLabels(labelsFor()); }));
  $('#rate').addEventListener('input', e => { SC.rate = +e.target.value; $('#rateOut').textContent = SC.rate; });
  $('#fireBtn').addEventListener('click', () => { SC.firing = !SC.firing; $('#fireBtn').textContent = SC.firing ? 'Pause firing' : 'Start firing'; });
  $('#resetBtn').addEventListener('click', resetCounts);
  const viewCam = () => (SC.view === 'lab' ? camAt([0, 0, 0], 29, 14, -30) : camAt([0, 0, 0], 40, 0, 0));
  const labLabels = () => [
    { text: 'Source of alpha particles', at: V3(-RING + 2.4, 1.1, 0), dx: -40, dy: -70 },
    { text: 'Thin gold foil', at: V3(0, 1.7, 0), dx: 60, dy: -80 },
    { text: 'Screen: a flash where each particle hits', at: V3(RING * Math.cos(-0.9), RING * Math.sin(-0.9), 0.8), dx: 90, dy: 50 },
  ];
  const atomLabels = () => SC.model === 'nuclear'
    ? [{ text: 'Gold nucleus: tiny, positive, holds most of the mass', at: nucleiAt[22], dx: 140, dy: -150 }, { text: 'Mostly empty space', cls: 'plain', at: V3(-2, 0.1, 0), dx: 0, dy: 0, when: () => W > 640 }, { text: 'Alpha particles (+)', at: V3(-15, 0, 0), dx: 0, dy: -150, noLine: true }]
    : [{ text: 'Positive charge spread through the atom', at: nucleiAt[22].clone().add(V3(1.3, 0.8, 0)), dx: 140, dy: -150 }, { text: 'Electrons', cls: 'e', at: nucleiAt[22].clone().add(V3(-0.8, -0.6, 0)), dx: -120, dy: 150 }];
  const labelsFor = () => (SC.view === 'lab' ? labLabels() : atomLabels());
  TABS.scatter = {
    group, SC, nucleiAt,
    steps: [
      { title: 'The experiment', text: 'Scientists working with Rutherford fired <b>alpha particles</b> (small and <b>positively charged</b>) at a very thin sheet of <b>gold foil</b>. A screen round the foil gave a tiny flash of light wherever a particle hit it.', view: 'lab', model: 'nuclear' },
      { title: 'Most went straight through', text: 'Almost all of the alpha particles went <b>straight through</b> the foil. So most of an atom must be <b>empty space</b>.', view: 'lab', hl: 'straight' },
      { title: 'Some were deflected', text: 'A few were <b>deflected</b> (turned) through an angle. They must have passed close to something with a <b>positive charge</b> that repelled them.', view: 'lab', hl: 'deflect' },
      { title: 'A very few bounced back', text: 'A very small number <b>bounced back</b>. The positive charge and almost all the mass must be packed into a tiny centre: the <b>nucleus</b>.', view: 'lab', hl: 'back' },
      { title: 'Inside the foil: the nuclear model', text: 'Zoomed into the foil. Only a particle heading almost straight at a <b>nucleus</b> is turned sharply. Everything else passes through the empty space. This is the <b>nuclear model</b>.', view: 'atoms', model: 'nuclear' },
      { title: 'What the plum pudding model predicted', text: 'If the positive charge were <b>spread out</b> through the atom (the plum pudding model), it would be too weak to turn the particles: they would <b>all go straight through</b>. The results did not match, so the plum pudding model was replaced.', view: 'atoms', model: 'plum' },
    ],
    applyStep(st) {
      if (st.view && st.view !== SC.view) setView(st.view);
      if (st.model && st.model !== SC.model) setModel(st.model);
      SC.hl = st.hl || null;
      $$('.counts tr[data-c]').forEach(r => r.classList.toggle('hl', r.dataset.c === SC.hl));
      setLabels(labelsFor());
      camGo(viewCam());
    },
    enter() { setView(SC.view); },
    frame(t, dt) {
      if (SC.firing && dt > 0) { SC.acc += dt * SC.rate; while (SC.acc >= 1) { SC.acc -= 1; spawn(); } }
      const pos = aPts.geometry.attributes.position, col = aPts.geometry.attributes.color, tp = trailGeo.attributes.position, tc = trailGeo.attributes.color;
      let c = 0, tcI = 0;
      for (let i = alphas.length - 1; i >= 0; i--) {
        const a = alphas[i];
        let move = a.v * dt;
        while (move > 0 && a.seg < a.pts.length - 1) {
          const A = a.pts[a.seg], B = a.pts[a.seg + 1], L = A.distanceTo(B), left = L * (1 - a.u);
          if (move < left) { a.u += move / L; move = 0; } else { move -= left; a.seg++; a.u = 0; }
        }
        const done = a.seg >= a.pts.length - 1;
        const P = done ? a.pts[a.pts.length - 1] : a.pts[a.seg].clone().lerp(a.pts[a.seg + 1], a.u);
        a.trail.unshift(P.clone()); if (a.trail.length > 6) a.trail.pop();
        if (done || P.length() > 24) {
          alphas.splice(i, 1);
          if (a.lab) { flashes.push({ p: P.clone(), t: 0, k: a.k }); if (flashes.length > MAXF) flashes.shift(); }
          count(a.k);
          continue;
        }
        const glow = SC.hl && a.k !== SC.hl && a.lab ? 0.25 : 1;
        pos.setXYZ(c, P.x, P.y, P.z); col.setXYZ(c, 1 * glow, 0.78 * glow, 0.3 * glow);
        _m4.makeTranslation(P.x, P.y, P.z); aCore.setMatrixAt(c, _m4);
        const T = a.trail[a.trail.length - 1];
        tp.setXYZ(tcI, P.x, P.y, P.z); tc.setXYZ(tcI++, 1 * glow, 0.8 * glow, 0.35 * glow);
        tp.setXYZ(tcI, T.x, T.y, T.z); tc.setXYZ(tcI++, 0, 0, 0);
        c++;
      }
      pos.needsUpdate = col.needsUpdate = true; aPts.geometry.setDrawRange(0, c);
      aCore.count = c; aCore.instanceMatrix.needsUpdate = true;
      tp.needsUpdate = tc.needsUpdate = true; trailGeo.setDrawRange(0, tcI);
      // flashes fade over 2 s
      const fp = fPts.geometry.attributes.position, fc = fPts.geometry.attributes.color; let f = 0;
      for (let i = flashes.length - 1; i >= 0; i--) { const F = flashes[i]; F.t += dt; if (F.t > 2.2) { flashes.splice(i, 1); continue; } const k = (1 - F.t / 2.2) ** 1.5 * (SC.hl && F.k !== SC.hl ? 0.3 : 1); fp.setXYZ(f, F.p.x, F.p.y, F.p.z); fc.setXYZ(f, ZC[F.k].r * k, ZC[F.k].g * k, ZC[F.k].b * k); f++; }
      fp.needsUpdate = fc.needsUpdate = true; fPts.geometry.setDrawRange(0, f);
      lab.userData.zones.forEach(m => { m.material.opacity = SC.hl ? (m.userData.k === SC.hl ? 0.55 : 0.1) : 0.28; });
      const nuclear = SC.model === 'nuclear';
      nucMesh.visible = nucGlow.visible = clouds.visible = nuclear; puddings.visible = plumE.visible = !nuclear;
      const C = SC.counts, T = C.straight + C.deflect + C.back;
      setHud(nuclear ? 'Nuclear model' : 'Plum pudding model', `${T} fired`, T ? `${C.back} bounced back` : '');
    },
  };
}

/* ================================================================== */
/* 5. History of the atom                                               */
/* ================================================================== */
{
  const group = new THREE.Group(); scene.add(group);
  const models = [];
  const mk = () => { const g = new THREE.Group(); group.add(g); g.scale.setScalar(0.001); models.push(g); return g; };
  // 0 Dalton: solid sphere
  const dalton = mk();
  dalton.add(new THREE.Mesh(new THREE.SphereGeometry(2.6, 64, 40), new THREE.MeshPhysicalMaterial({ color: 0x8f9bb0, roughness: 0.28, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.15 })));
  // 1 Thomson: ball of positive charge with electrons in it
  const thomson = mk();
  thomson.add(new THREE.Mesh(new THREE.SphereGeometry(3, 64, 40), shellMat(0xff6f86, 0.16, 0.55)));
  const thE = []; { const r = seeded(9); for (let i = 0; i < 10; i++) { const m = new THREE.Mesh(new THREE.SphereGeometry(0.24, 18, 12), new THREE.MeshStandardMaterial({ color: 0x5cc8fa, emissive: 0x1f7fbf, emissiveIntensity: 0.7 })); const a = r() * TAU, b = Math.acos(2 * r() - 1), rr = 0.8 + r() * 1.7; m.position.set(rr * Math.sin(b) * Math.cos(a), rr * Math.cos(b), rr * Math.sin(b) * Math.sin(a)); thomson.add(m); thE.push(m); } }
  // 2 Rutherford: tiny nucleus, electrons anywhere round it, mostly empty space
  const ruth = mk();
  const rNuc = new THREE.Mesh(new THREE.SphereGeometry(0.32, 24, 16), new THREE.MeshStandardMaterial({ color: 0xff6b6b, emissive: 0xd03030, emissiveIntensity: 0.9 })); ruth.add(rNuc);
  const rGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xff7a6a, transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending })); rGlow.scale.setScalar(2.4); ruth.add(rGlow);
  ruth.add(new THREE.Mesh(new THREE.SphereGeometry(4.6, 48, 32), shellMat(0x6fa8ff, 0.01, 0.18)));
  const rE = []; { const r = seeded(4); for (let i = 0; i < 6; i++) { const m = new THREE.Mesh(new THREE.SphereGeometry(0.16, 14, 10), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0x5cc8fa, emissiveIntensity: 1 })); m.userData = { ax: V3(r() - 0.5, r() - 0.5, r() - 0.5).normalize(), r: 2 + r() * 2.3, ph: r() * TAU, w: 0.5 + r() * 0.6 }; ruth.add(m); rE.push(m); } }
  // 3 Bohr, 4 protons, 5 Chadwick: built from the shared atom model
  const bohrG = mk(), bohr = new Atom(bohrG);
  const blob = new THREE.Mesh(new THREE.SphereGeometry(0.55, 28, 18), new THREE.MeshStandardMaterial({ color: 0xff6b6b, emissive: 0xc02a2a, emissiveIntensity: 0.6, roughness: 0.4 })); bohrG.add(blob);
  bohr.blob = blob; bohr.set(6, 0, 6, true);
  const protG = mk(), prot = new Atom(protG); prot.set(6, 0, 0, true);
  const chadG = mk(), chad = new Atom(chadG); chad.set(6, 6, 6, true);
  const H5 = { from: -1, to: 0, k: 1 };
  const EVID = [
    '<b>Before 1897:</b> atoms were thought to be <b>tiny spheres that could not be divided</b> into anything smaller.',
    '<b>1897:</b> J.J. Thomson discovered the <b>electron</b>. Atoms must contain smaller, negative particles, so the atom could not be a solid sphere. The atom became a <b>ball of positive charge</b> with negative electrons in it: the <b>plum pudding model</b>.',
    '<b>1909–1911:</b> the <b>alpha particle scattering</b> experiment (see tab 4). Most particles passed straight through; a few bounced back. Rutherford concluded the mass is concentrated at the centre in a tiny, positive <b>nucleus</b>: the <b>nuclear model</b>.',
    '<b>1913:</b> Niels Bohr adapted the nuclear model. He suggested that <b>electrons orbit the nucleus at specific distances</b> (shells). His calculations agreed with experiments.',
    '<b>About 1920:</b> later experiments showed the positive charge of a nucleus is made of a <b>whole number of smaller particles</b>, each with the same positive charge. These were named <b>protons</b>.',
    '<b>1932:</b> about 20 years later, James Chadwick provided the evidence that <b>neutrons</b> exist in the nucleus. Together with electrons in shells, this is the model we use today.',
  ];
  const steps = [
    { year: 'Before 1897', who: 'Early ideas', title: 'Tiny solid spheres', text: 'Atoms were thought to be <b>tiny spheres</b> that <b>could not be divided</b>.', cam: camAt([0, 0, 0], 14, 10, 10),
      labels: () => [{ text: 'A solid sphere: nothing inside', at: V3(1.8, 1.6, 1.0), dx: 120, dy: -70 }] },
    { year: '1897', who: 'J.J. Thomson', title: 'The plum pudding model', text: 'The discovery of the <b>electron</b> led to the plum pudding model: a <b>ball of positive charge</b> with negative <b>electrons</b> embedded in it.', cam: camAt([0, 0, 0], 15, 10, 10),
      labels: () => [{ text: 'Ball of positive charge', at: V3(2.2, 1.9, 0.6), dx: 130, dy: -60 }, { text: 'Electrons (−)', cls: 'e', at: () => thE[0].getWorldPosition(V3()), dx: -130, dy: 70 }] },
    { year: '1911', who: 'Ernest Rutherford', title: 'The nuclear model', text: 'Alpha scattering showed that the mass is concentrated in a tiny, positive <b>nucleus</b> at the centre, with electrons around it. Most of the atom is <b>empty space</b>.', cam: camAt([0, 0, 0], 16, 10, 10),
      labels: () => [{ text: 'Tiny positive nucleus', cls: 'p', at: V3(0.3, 0.2, 0), dx: 130, dy: -80 }, { text: 'Electrons around it', cls: 'e', at: () => rE[1].getWorldPosition(V3()), dx: -120, dy: 60 }, { text: 'Mostly empty space', cls: 'plain', at: V3(-2.2, -2.6, 0), dx: 0, dy: 0 }] },
    { year: '1913', who: 'Niels Bohr', title: 'Electrons in shells', text: 'Bohr suggested that <b>electrons orbit the nucleus at specific distances</b>, in shells (energy levels).', cam: camAt([0, 0, 0], 13, 12, 8),
      labels: () => [{ text: 'Electrons in fixed shells', cls: 'e', at: () => bohr.ringAt(1, 0.6), dx: 120, dy: -60 }, { text: 'Nucleus', cls: 'p', at: V3(0, 0.5, 0), dx: -110, dy: -70 }] },
    { year: '~1920', who: 'Later experiments', title: 'Protons', text: 'The positive charge of the nucleus is made of a <b>whole number of smaller particles</b>, each with the same positive charge: <b>protons</b>.', cam: camAt([0, 0, 0], 6.5, 12, 10),
      labels: () => [{ text: 'Proton (+1)', cls: 'p', at: () => prot.protonAt(), dx: 120, dy: -70 }, { text: 'Charge of the nucleus = number of protons', cls: 'plain', at: V3(0, -1.3, 0), dx: 0, dy: 50, noLine: true }] },
    { year: '1932', who: 'James Chadwick', title: 'Neutrons', text: 'Chadwick showed that the nucleus also contains <b>neutrons</b>, with no charge. Protons and neutrons in the nucleus, electrons in shells: the model we use today.', cam: camAt([0, 0, 0], 14, 12, 8),
      labels: () => [{ text: 'Neutron (0)', cls: 'n', at: () => chad.neutronAt(), dx: 130, dy: -70 }, { text: 'Proton (+1)', cls: 'p', at: () => chad.protonAt(), dx: -130, dy: -60 }, { text: 'Electrons (−1)', cls: 'e', at: () => chad.electronAt(3), dx: 110, dy: 60 }] },
  ];
  TABS.history = {
    group,
    steps,
    stepLabel: (st, i) => `${st.year} · ${st.who}`,
    listTitle: s => `<span class="timeline-year">${s.year}</span> ${s.title}`,
    applyStep(st, i) { H5.from = H5.to; H5.to = i; H5.k = 0; $('#hEvidence').innerHTML = EVID[i]; },
    frame(t, dt) {
      H5.k = Math.min(1, H5.k + dt / 0.9);
      models.forEach((m, i) => {
        const on = i === H5.to ? ease(H5.k) : i === H5.from && H5.from !== H5.to ? 1 - ease(Math.min(1, H5.k * 1.6)) : 0;
        m.scale.setScalar(Math.max(0.001, on)); m.visible = on > 0.002;
      });
      group.rotation.y = H5.to <= 2 ? S.time * 0.15 : Math.sin(S.time * 0.3) * 0.35;
      rE.forEach(m => { const u = m.userData; const q = new THREE.Quaternion().setFromAxisAngle(u.ax, u.ph + S.time * u.w); m.position.copy(V3(u.r, 0, 0).applyQuaternion(q)); });
      bohr.frame(dt, S.time); prot.frame(dt, S.time); chad.frame(dt, S.time);
      setHud('', '');
    },
  };
}

/* ================================================================== */
/* Quick questions                                                      */
/* ================================================================== */
const QUIZ = {
  build: [
    ['An atom has 11 protons, 12 neutrons and 11 electrons. What is its mass number?', ['11', '23', '34'], 1, 'Mass number = protons + neutrons = 11 + 12 = 23.'],
    ['What decides which element an atom is?', ['The number of neutrons', 'The number of protons', 'The mass number'], 1, 'Every atom of an element has the same number of protons (the atomic number).'],
    ['An atom loses one electron. What does it become?', ['A positive ion', 'A negative ion', 'An isotope'], 0, 'It now has one more proton than electrons, so its overall charge is +1.'],
  ],
  isotopes: [
    ['Carbon-12 and carbon-14 are isotopes. What is different about them?', ['The number of protons', 'The number of neutrons', 'The number of electrons'], 1, 'Isotopes have different numbers of neutrons, so different mass numbers.'],
    ['Why do isotopes of an element react in the same way?', ['They have the same electron arrangement', 'They have the same mass', 'They have the same number of neutrons'], 0, 'Reactions depend on electrons, and isotopes have the same electrons.'],
    ['Chlorine is 75% chlorine-35 and 25% chlorine-37. What is its relative atomic mass?', ['36.0', '35.5', '35.0'], 1, '(35 × 75 + 37 × 25) ÷ 100 = 35.5'],
  ],
  shells: [
    ['What is the electronic structure of magnesium (12 electrons)?', ['2,8,2', '2,10', '8,4'], 0, 'First shell 2, second shell 8, then the remaining 2 go into the third shell.'],
    ['An element has the structure 2,8,7. Which group is it in?', ['Group 2', 'Group 3', 'Group 7'], 2, 'It has 7 electrons in its outer shell, so it is in Group 7 (it is chlorine).'],
    ['Which shell do electrons fill first?', ['The outermost shell', 'The shell closest to the nucleus', 'Any shell'], 1, 'The innermost shell is the lowest energy level, so it fills first.'],
  ],
  scatter: [
    ['Most alpha particles went straight through the gold foil. What does this show?', ['The atom is mostly empty space', 'The nucleus is negative', 'Atoms are solid'], 0, 'If they meet nothing, they pass straight through: most of the atom is empty.'],
    ['Why did a few alpha particles bounce back?', ['They hit electrons', 'They were repelled by a small, dense, positive nucleus', 'The foil was too thick'], 1, 'Only a concentrated positive charge with a lot of mass could turn them back.'],
    ['Which model did the experiment replace?', ['The Bohr model', 'The plum pudding model', 'The nuclear model'], 1, 'The plum pudding model predicted that all of them would go straight through.'],
  ],
  history: [
    ['What did the discovery of the electron lead to?', ['The plum pudding model', 'The nuclear model', 'The discovery of neutrons'], 0, 'Atoms had to contain negative electrons, so the plum pudding model was suggested.'],
    ['What did Niels Bohr suggest?', ['Atoms cannot be divided', 'Electrons orbit the nucleus at specific distances', 'The nucleus contains neutrons'], 1, 'He suggested electrons are in shells at fixed distances from the nucleus.'],
    ['Who provided the evidence for neutrons?', ['J.J. Thomson', 'Ernest Rutherford', 'James Chadwick'], 2, 'James Chadwick, in 1932.'],
  ],
};
for (const [k, qs] of Object.entries(QUIZ)) {
  const box = $(`[data-quiz="${k}"]`);
  box.innerHTML = qs.map(([q, opts], qi) => `<div class="q" data-q="${qi}"><p>${q}</p><div class="opts">${opts.map((o, oi) => `<button data-a="${oi}">${o}</button>`).join('')}</div><div class="fb" aria-live="polite"></div></div>`).join('');
  box.addEventListener('click', e => {
    const b = e.target.closest('[data-a]'); if (!b) return;
    const qEl = b.closest('.q'), [, , right, why] = qs[+qEl.dataset.q], a = +b.dataset.a;
    $$('button', qEl).forEach(x => x.classList.remove('right', 'wrong'));
    b.classList.add(a === right ? 'right' : 'wrong');
    qEl.querySelector('.fb').textContent = (a === right ? 'Yes. ' : 'Not quite. ') + why;
  });
}

/* ================================================================== */
/* Tabs, focus mode, speed, theme                                       */
/* ================================================================== */
function switchTab(t) {
  TABS[S.tab].exit?.();
  S.tab = t;
  $$('.tab').forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === t)));
  $$('.panel').forEach(p => p.classList.toggle('on', p.dataset.panel === t));
  for (const [k, T] of Object.entries(TABS)) T.group.visible = k === t;
  TABS[t].enter?.();
  renderSteps();
  const st = curStep(); if (st.cam) camGo(typeof st.cam === 'function' ? st.cam() : st.cam, true);
  try { history.replaceState(null, '', '#' + t); } catch { }
}
$$('.tab').forEach(b => b.addEventListener('click', () => switchTab(b.dataset.tab)));
function setFocus(on) {
  document.body.classList.toggle('focus', on);
  document.body.classList.remove('drawer');
  $('#backdrop').hidden = !on;
  $('#focusTxt').textContent = on ? 'Close' : 'Focus';
  $('#focusBtn').title = on ? 'Close focus view (Esc)' : 'Focus: open the animation on its own (Esc to close)';
}
$('#focusBtn').addEventListener('click', () => setFocus(!document.body.classList.contains('focus')));
$('#backdrop').addEventListener('click', () => setFocus(false));
$('#drawerBtn').addEventListener('click', () => document.body.classList.toggle('drawer'));
$$('[data-speed]').forEach(b => b.addEventListener('click', () => { S.speed = +b.dataset.speed; $$('[data-speed]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); }));
function setPaused(p) {
  S.paused = p;
  $('#pauseBtn').innerHTML = p ? '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 5v14l12-7z"/></svg>' : '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>';
  $('#pauseBtn').setAttribute('aria-label', p ? 'Play' : 'Pause');
}
const replay = () => { S.t = 0; TABS[S.tab].reset?.(); };
$('#pauseBtn').addEventListener('click', () => setPaused(!S.paused));
$('#replayBtn').addEventListener('click', replay);
window.addEventListener('keydown', e => {
  if (/INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName || '')) return;
  if (e.key === 'Escape' && document.body.classList.contains('focus')) setFocus(false);
  else if (e.key === 'ArrowRight') goStep(S.step[S.tab] + 1);
  else if (e.key === 'ArrowLeft') goStep(S.step[S.tab] - 1);
  else if (e.key === 'p' || e.key === 'P') setPaused(!S.paused);
  else if (e.key === 'r' || e.key === 'R') replay();
  else if (e.key === 'f' || e.key === 'F') setFocus(!document.body.classList.contains('focus'));
});
$$('[data-opt="labels"]').forEach(b => b.addEventListener('click', () => { OPT.labels = !OPT.labels; $$('[data-opt="labels"]').forEach(x => x.setAttribute('aria-checked', String(OPT.labels))); }));
$('#themeBtn').addEventListener('click', () => {
  const dark = !document.documentElement.classList.contains('dark');
  document.documentElement.classList.toggle('dark', dark);
  try { localStorage.setItem('tsf_theme', dark ? 'dark' : 'light'); } catch { }
  readTheme(); themeColours();
});

function resize() { W = stage.clientWidth; H = stage.clientHeight; if (!W || !H) return; renderer.setSize(W, H, false); camera.aspect = W / H; fitView(); }
new ResizeObserver(resize).observe(stage);
new ResizeObserver(() => fitView()).observe($('#cap'));

let last = performance.now();
function loop(now) {
  const rdt = Math.min(0.05, (now - last) / 1000); last = now;
  const dt = S.paused ? 0 : rdt * S.speed;
  S.time += dt; S.t += dt;
  const st = curStep();
  TABS[S.tab].frame(st.dur ? Math.min(S.t, st.dur) : S.t, dt);
  updateCam(rdt);
  renderer.render(scene, camera);
  drawLabels();
  requestAnimationFrame(loop);
}

buildStepLists();
resize();
const start = (location.hash || '').slice(1);
switchTab(TABS[start] ? start : 'build');
requestAnimationFrame(loop);

// For automated checks only
window.__aa = { S, TABS, camera, goStep, switchTab, setFocus, setPaused };
