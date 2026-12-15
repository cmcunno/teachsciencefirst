// Meiosis & Variation (GCSE Biology 4.6.1.2)
// Everything is drawn with three.js (stored in ./vendor); chromosomes and cells are built in code.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const ease = t => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const TAU = Math.PI * 2;
const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
function seeded(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

/* ================================================================== */
/* State and theme                                                     */
/* ================================================================== */
const S = { tab: 'chromosomes', speed: 1, paused: false, t: 0, time: 0,
  step: { chromosomes: 0, karyotype: 0, meiosis: 0, assortment: 0, crossing: 0, fertilisation: 0 } };
const OPT = { labels: true };
const stage = $('#stage'), glCanvas = $('#gl'), labelsEl = $('#labels'), leaders = $('#leaders'), hud = $('#hud');
let W = 1, H = 1;

const CSS = {};
function readTheme() {
  const cs = getComputedStyle(document.documentElement);
  for (const k of ['mum', 'dad', 'membrane', 'nuc', 'cell', 'ink', 'faint', 'stage']) CSS[k] = cs.getPropertyValue('--' + k).trim();
}
readTheme();
const COL = { mum: new THREE.Color(), dad: new THREE.Color(), membrane: new THREE.Color(), nuc: new THREE.Color(), cell: new THREE.Color() };
function themeColours() { for (const k in COL) COL[k].set(CSS[k]); }
themeColours();
const isDark = () => document.documentElement.classList.contains('dark');

/* ================================================================== */
/* three.js set-up                                                     */
/* ================================================================== */
const renderer = new THREE.WebGLRenderer({ canvas: glCanvas, antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
renderer.setClearColor(0x000000, 0);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 200);
const controls = new OrbitControls(camera, glCanvas);
controls.enableDamping = true; controls.dampingFactor = 0.08; controls.enablePan = false;
controls.minDistance = 4; controls.maxDistance = 40;
scene.add(new THREE.HemisphereLight(0xffffff, 0x8a7f74, 1.25));
const key = new THREE.DirectionalLight(0xffffff, 2.2); key.position.set(4, 7, 9); scene.add(key);
const rim = new THREE.DirectionalLight(0xbcd2ff, 0.9); rim.position.set(-6, -2, -6); scene.add(rim);

// Translucent membrane: faint in the middle, stronger at the edge (like a real cell under a microscope)
function membraneMat(color, base = 0.05, rimStrength = 0.55) {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: color }, uBase: { value: base }, uRim: { value: rimStrength }, uOpacity: { value: 1 } },
    vertexShader: `varying vec3 vN; varying vec3 vV;
      void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = -mv.xyz; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform vec3 uColor; uniform float uBase; uniform float uRim; uniform float uOpacity; varying vec3 vN; varying vec3 vV;
      void main() { float f = 1.0 - abs(dot(normalize(vN), normalize(vV))); float a = uBase + uRim * pow(f, 2.4);
        gl_FragColor = vec4(uColor * (0.75 + 0.45 * f), a * uOpacity);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
  });
}

/* ---------- a tube with a changing path: one chromatid or DNA thread ---------- */
const NR = 14;
class Strand {
  constructor(n = 56, parent) {
    this.n = n; const rings = n + 1;
    const geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(rings * NR * 3); this.col = new Float32Array(rings * NR * 3);
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    const idx = [];
    for (let i = 0; i < n; i++) for (let j = 0; j < NR; j++) {
      const a = i * NR + j, b = i * NR + (j + 1) % NR, c = a + NR, d = b + NR;
      idx.push(a, c, b, b, c, d);
    }
    geo.setIndex(idx);
    this.geo = geo;
    this.mat = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.48, metalness: 0, clearcoat: 0.35, clearcoatRoughness: 0.4, sheen: 0.4, sheenRoughness: 0.6, emissive: 0xffffff, emissiveIntensity: 0 });
    this.mesh = new THREE.Mesh(geo, this.mat); this.mesh.frustumCulled = false; this.mesh.userData.strand = this;
    this.P = Array.from({ length: rings }, () => V3());
    this.R = new Float32Array(rings);
    this.C = Array.from({ length: rings }, () => new THREE.Color());
    parent?.add(this.mesh);
  }
  set opacity(o) {
    const t = o < 0.999; this.mat.opacity = o; this.mesh.visible = o > 0.01;
    if (this.mat.transparent !== t) { this.mat.transparent = t; this.mat.depthWrite = !t; this.mat.needsUpdate = true; }
  }
  glow(v) { this.mat.emissiveIntensity = v; }
  update() {
    const { n, P, R, C, pos, col } = this;
    const T = V3(), N = V3(), B = V3(), tmp = V3();
    for (let i = 0; i <= n; i++) {
      T.subVectors(P[Math.min(n, i + 1)], P[Math.max(0, i - 1)]);
      if (T.lengthSq() < 1e-12) T.set(0, 1, 0);
      T.normalize();
      if (i === 0) { tmp.set(0, 0, 1); if (Math.abs(T.dot(tmp)) > 0.9) tmp.set(1, 0, 0); N.crossVectors(T, tmp).normalize(); }
      else { N.addScaledVector(T, -N.dot(T)); if (N.lengthSq() < 1e-10) N.set(T.y, -T.x, 0); N.normalize(); }
      B.crossVectors(T, N);
      const r = R[i], c = C[i];
      for (let j = 0; j < NR; j++) {
        const th = j / NR * TAU, cs = Math.cos(th), sn = Math.sin(th), k = (i * NR + j) * 3;
        pos[k] = P[i].x + r * (cs * N.x + sn * B.x); pos[k + 1] = P[i].y + r * (cs * N.y + sn * B.y); pos[k + 2] = P[i].z + r * (cs * N.z + sn * B.z);
        col[k] = c.r; col[k + 1] = c.g; col[k + 2] = c.b;
      }
    }
    this.geo.attributes.position.needsUpdate = true; this.geo.attributes.color.needsUpdate = true;
    this.geo.computeVertexNormals();
    this.geo.boundingSphere = null; this.geo.boundingBox = null;   // recomputed when a click needs them
  }
}
// radius along a chromatid: rounded ends and a narrow centromere
function rodRadius(s, r0, cen, pinch = 0.3) {
  const e = 0.07, x = Math.min(s, 1 - s), cap = x < e ? Math.sqrt(Math.max(0, 1 - (1 - x / e) ** 2)) : 1;
  return r0 * cap * (1 - pinch * Math.exp(-(((s - cen) / 0.035) ** 2)));
}
// light and dark bands, like a stained chromosome; the same pattern for both members of a pair
function bandsFor(seed, count = 7) {
  const R = seeded(seed * 7919 + 3), out = [];
  for (let i = 0; i < count; i++) { const c = 0.08 + 0.84 * R(); out.push([c - 0.018 - 0.02 * R(), c + 0.018 + 0.02 * R(), 0.55 + 0.3 * R()]); }
  return out;
}
const _c = new THREE.Color(), WHITE = new THREE.Color(1, 1, 1), DARK = new THREE.Color(0.08, 0.06, 0.1);
function bandShade(s, bands) { for (const [a, b, k] of bands) if (s > a && s < b) return k; return 0; }
/* Lay one chromatid along a path.
   c: centromere point; ax: unit axis (s = 1 end); pp: unit sideways (towards the sister)
   o: { len, cen, r0, side (-1 | 0 | 1), spread, trail: Vector3, wob, ph } */
function placeRod(st, c, ax, pp, o) {
  const n = st.n, zAx = V3().crossVectors(ax, pp);
  for (let i = 0; i <= n; i++) {
    const s = i / n, along = (s - o.cen) * o.len, a = Math.abs(along) / o.len;
    const off = o.side * (o.r0 * 0.9 + (o.spread || 0) * 0.42 * o.len * a ** 1.15);
    const p = st.P[i].copy(c).addScaledVector(ax, along).addScaledVector(pp, off);
    if (o.trail) p.addScaledVector(o.trail, (2 * a) ** 1.4);
    if (o.wob) p.addScaledVector(zAx, o.wob * Math.sin(s * 9 + (o.ph || 0)));
    st.R[i] = rodRadius(s, o.r0, o.cen, o.pinch ?? 0.3);
  }
}
// colour a chromatid: base colour, bands, optional swapped tail (crossing over) and allele bands
function paintRod(st, base, bands, swap) {
  const n = st.n;
  for (let i = 0; i <= n; i++) {
    const s = i / n;
    const own = swap && s > swap.at ? swap.col : base;
    const c = st.C[i].copy(own);
    const k = bandShade(s, bands); if (k) c.lerp(DARK, k * 0.45);
    if (swap?.loci) for (const L of swap.loci) if (Math.abs(s - L) < 0.022) c.lerp(WHITE, 0.62);
  }
}

/* ---------- a cell that can pinch in two (two overlapping spheres) ---------- */
class Cell {
  constructor(parent, axis = 'x', color = COL.membrane) {
    this.nY = 80; this.nT = 40;
    const geo = new THREE.BufferGeometry(), v = (this.nY + 1) * this.nT;
    this.pos = new Float32Array(v * 3); geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    const idx = [];
    for (let i = 0; i < this.nY; i++) for (let j = 0; j < this.nT; j++) {
      const a = i * this.nT + j, b = i * this.nT + (j + 1) % this.nT; idx.push(a, a + this.nT, b, b, a + this.nT, b + this.nT);
    }
    geo.setIndex(idx); this.geo = geo;
    this.mat = membraneMat(color);
    this.mesh = new THREE.Mesh(geo, this.mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 5;
    if (axis === 'x') this.mesh.rotation.z = Math.PI / 2;
    parent.add(this.mesh); this.a = -1; this.R = -1;
  }
  set(a, R) {
    if (Math.abs(a - this.a) < 1e-4 && Math.abs(R - this.R) < 1e-4) return;
    this.a = a; this.R = R;
    const { nY, nT, pos } = this, L = a + R;
    for (let i = 0; i <= nY; i++) {
      const u = i / nY, y = -L * Math.cos(u * Math.PI);            // more rings near the poles
      const rr = i === 0 || i === nY ? 0 : Math.sqrt(Math.max(0, R * R - (Math.abs(y) - a) ** 2));
      for (let j = 0; j < nT; j++) {
        const th = j / nT * TAU, k = (i * nT + j) * 3;
        pos[k] = rr * Math.cos(th); pos[k + 1] = y; pos[k + 2] = rr * Math.sin(th);
      }
    }
    this.geo.attributes.position.needsUpdate = true; this.geo.computeVertexNormals();
  }
  set opacity(o) { this.mat.uniforms.uOpacity.value = o; this.mesh.visible = o > 0.01; }
}
function sphereShell(parent, r, color, base = 0.06, rimS = 0.5) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 64, 48), membraneMat(color, base, rimS));
  m.renderOrder = 4; parent.add(m); return m;
}
const setOpacity = (m, o) => { m.material.uniforms.uOpacity.value = o; m.visible = o > 0.01; };

// Thin lines from the ends of the cell to the chromosomes (the fibres that pull them apart)
class Fibres {
  constructor(parent, max = 24) {
    this.geo = new THREE.BufferGeometry(); this.arr = new Float32Array(max * 6);
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.arr, 3));
    this.mat = new THREE.LineBasicMaterial({ color: 0x9aa7b4, transparent: true, opacity: 0.5, depthWrite: false });
    this.lines = new THREE.LineSegments(this.geo, this.mat); this.lines.frustumCulled = false; parent.add(this.lines);
  }
  set(pairs, opacity) {
    this.arr.fill(0); pairs.forEach(([a, b], i) => { this.arr.set([a.x, a.y, a.z, b.x, b.y, b.z], i * 6); });
    this.geo.setDrawRange(0, pairs.length * 2); this.geo.attributes.position.needsUpdate = true;
    this.mat.opacity = opacity * (isDark() ? 0.45 : 0.55); this.lines.visible = opacity > 0.01 && pairs.length > 0;
  }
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
    const html = typeof L.text === 'function' ? L.text() : L.text;
    const cls = 'label ' + (L.cls || '');
    if (el._t !== html) { el.innerHTML = html; el._t = html; }
    if (el.className !== cls) el.className = cls;
    el.style.display = '';
    const k = Math.min(1, W / 900), hw = el.offsetWidth / 2 + 6;
    const x = clamp(a.x + (L.dx || 0) * k, hw, W - hw), y = clamp(a.y + (L.dy || 0) * Math.max(k, 0.7), 20, H - 20);
    el.style.left = x + 'px'; el.style.top = y + 'px';
    el.style.opacity = L.alpha ? L.alpha() : '';
    if ((L.dx || L.dy) && !L.noLine) lines.push([a.x, a.y, x, y]);
  });
  for (let i = LABELS.length; i < labelEls.length; i++) labelEls[i].style.display = 'none';
  leaders.innerHTML = lines.map(([x1, y1, x2, y2]) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="var(--faint)" stroke-width="1.3"/><circle cx="${x1}" cy="${y1}" r="3" fill="var(--ink)"/>`).join('');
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
  if (CAM.t < 1 && CAM.to) {
    CAM.t = Math.min(1, CAM.t + rdt / 1.1); const k = ease(CAM.t);
    camera.position.lerpVectors(CAM.from.p, CAM.to.p, k); controls.target.lerpVectors(CAM.from.q, CAM.to.q, k);
  }
  controls.update();
}
const capSpace = () => ($('#cap').classList.contains('min') ? 70 : $('#cap').offsetHeight + (W < 900 ? 16 : 28));
// keep the view centred in the space above the caption card (and below the top tools)
function fitView() {
  const top = W < 900 ? 44 : 50, free = Math.max(H * 0.45, H - capSpace() - top);
  camera.setViewOffset(W, free, 0, -top, W, H); camera.updateProjectionMatrix();
}
// keyframes: [[t, value], ...] -> eased value at time t (numbers or arrays)
function kf(t, frames) {
  if (t <= frames[0][0]) return frames[0][1];
  for (let i = 1; i < frames.length; i++) {
    const [t1, v1] = frames[i], [t0, v0] = frames[i - 1];
    if (t <= t1) { const k = ease((t - t0) / (t1 - t0 || 1)); return Array.isArray(v0) ? v0.map((a, j) => lerp(a, v1[j], k)) : lerp(v0, v1, k); }
  }
  return frames[frames.length - 1][1];
}
const lerpV = (a, b, k) => V3().lerpVectors(a, b, k);
const AXY = ang => V3(Math.cos(ang), Math.sin(ang), 0);
const PXY = ang => V3(-Math.sin(ang), Math.cos(ang), 0);

/* ================================================================== */
/* Step player                                                          */
/* ================================================================== */
const TABS = {};
const curStep = () => TABS[S.tab].steps[S.step[S.tab]];
function renderSteps() {
  const T = TABS[S.tab], i = S.step[S.tab], st = T.steps[i], n = T.steps.length;
  $('#stepNum').textContent = `Step ${i + 1} of ${n}`;
  $('#stepTitle').textContent = st.title;
  $('#stepText').innerHTML = st.text;
  $('#prevBtn').disabled = i === 0;
  $('#nextBtn').textContent = i === n - 1 ? 'Start again ↺' : 'Next →';
  $('#dots').innerHTML = T.steps.map((s, k) => `<button aria-label="Step ${k + 1}: ${s.title}" ${k === i ? 'aria-current="step"' : ''} data-go="${k}"></button>`).join('');
  $$(`[data-steps="${S.tab}"] button`).forEach((b, k) => {
    if (k === i) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
    b.classList.toggle('done', k < i);
  });
  S.t = 0;
  setLabels(st.labels ? st.labels() : []);
  T.applyStep?.(st, i);
  if (st.cam) camGo(st.cam);
}
function goStep(i) { const n = TABS[S.tab].steps.length; S.step[S.tab] = (i + n) % n; renderSteps(); }
$('#prevBtn').addEventListener('click', () => goStep(S.step[S.tab] - 1));
$('#nextBtn').addEventListener('click', () => goStep(S.step[S.tab] + 1));
$('#dots').addEventListener('click', e => { const b = e.target.closest('[data-go]'); if (b) goStep(+b.dataset.go); });
$('#capMin').addEventListener('click', () => {
  const min = $('#cap').classList.toggle('min');
  $('#capMin').textContent = min ? 'Show' : 'Hide';
  $('#capMin').setAttribute('aria-expanded', String(!min));
  fitView();
});
function buildStepLists() {
  for (const [k, T] of Object.entries(TABS)) {
    const ol = $(`[data-steps="${k}"]`);
    ol.innerHTML = T.steps.map((s, j) => `<li><button data-go="${j}">${s.title}</button></li>`).join('');
    ol.addEventListener('click', e => { const b = e.target.closest('[data-go]'); if (b) goStep(+b.dataset.go); });
  }
}
function setHud(k, v, s = '') { const h = `<div class="k">${k}</div><div class="v">${v}</div>${s ? `<div class="s">${s}</div>` : ''}`; if (hud._h !== h) { hud.innerHTML = h; hud._h = h; } }
const M_ = '<span class="m">', D_ = '<span class="d">', _E = '</span>';

/* ================================================================== */
/* A chromosome made of two sister chromatids                           */
/* ================================================================== */
class Chromosome {
  constructor(parent, { len, cen, r0 = 0.1, parent: who, bands, n = 56 }) {
    Object.assign(this, { len, cen, r0, who, bands });
    this.a = new Strand(n, parent); this.b = new Strand(n, parent);
    this.swap = null;
  }
  get base() { return this.who === 'mum' ? COL.mum : COL.dad; }
  // c: centromere, ang: axis angle in the x–y plane, copied: 0..1 sister visible, spread: X shape
  pose(c, ang, { copied = 1, spread = 0.6, trail = null, wob = 0.025, ph = 0, swapA = null, swapB = null, opacity = 1 } = {}) {
    const ax = AXY(ang), pp = PXY(ang), o = { len: this.len, cen: this.cen, r0: this.r0, spread, trail, wob, ph };
    const side = copied > 0.01 ? 1 : 0;
    placeRod(this.a, c, ax, pp, { ...o, side: -side * Math.min(1, copied * 1.5) });
    placeRod(this.b, c, ax, pp, { ...o, side: side * Math.min(1, copied * 1.5), ph: ph + 1.7 });
    paintRod(this.a, this.base, this.bands, swapA); paintRod(this.b, this.base, this.bands, swapB);
    this.a.opacity = opacity; this.b.opacity = opacity * clamp(copied * 3, 0, 1);
    this.a.update(); if (copied > 0.01) this.b.update();
  }
  visible(v) { this.a.mesh.visible = this.b.mesh.visible = v; }
}

/* ================================================================== */
/* TAB 1 — Chromosomes appear and are copied                           */
/* ================================================================== */
const g1 = new THREE.Group(); scene.add(g1);
const C1 = {
  cell: sphereShell(g1, 3.6, COL.cell, 0.03, 0.5),
  nuc: sphereShell(g1, 2.3, COL.nuc, 0.06, 0.6),
  list: [
    { key: 'Lm', who: 'mum', len: 1.55, cen: 0.38, seed: 1, c: V3(-0.85, 0.55, 0.2), ang: 1.15, pair: V3(-1.05, 0.15, 0) },
    { key: 'Ld', who: 'dad', len: 1.55, cen: 0.38, seed: 1, c: V3(0.95, 0.45, -0.3), ang: 1.95, pair: V3(-0.38, 0.15, 0) },
    { key: 'Sm', who: 'mum', len: 0.95, cen: 0.3, seed: 2, c: V3(-0.35, -0.95, 0.35), ang: 0.25, pair: V3(0.55, 0.0, 0) },
    { key: 'Sd', who: 'dad', len: 0.95, cen: 0.3, seed: 2, c: V3(0.75, -0.85, -0.1), ang: 2.7, pair: V3(1.2, 0.0, 0) },
  ],
};
C1.list.forEach((c, i) => {
  c.ch = new Chromosome(g1, { len: c.len, cen: c.cen, r0: 0.11, parent: c.who, bands: bandsFor(c.seed), n: 90 });
  c.ph = [i * 1.3, i * 2.1 + 0.5, i * 0.7 + 1.1];
});
// long, loosely tangled thread inside the nucleus
function threadPoint(c, s, k) {
  const ax = AXY(c.ang), pp = PXY(c.ang), L = 2.0 + c.len * 0.4;
  return c.c.clone().addScaledVector(ax, (s - 0.5) * L)
    .addScaledVector(pp, 0.42 * Math.sin(7.3 * s + c.ph[0] + k) + 0.2 * Math.sin(17 * s + c.ph[1]))
    .add(V3(0, 0, 0.45 * Math.sin(9.1 * s + c.ph[2] + k * 0.6)));
}
function chromosomesState(step, t) {
  // u: how condensed (0 thread, 1 chromosome); copy: progress of copying (0..1); arr: move into pairs
  let u = 0, copy = 0, arr = 0;
  if (step === 1) copy = smooth(0.6, 4.6, t);
  if (step === 2) { copy = 1; u = smooth(0.4, 4.4, t); }
  if (step >= 3) { copy = 1; u = 1; arr = step === 3 ? smooth(0.4, 3.2, t) : 1; }
  const wig = S.time * 0.6;
  for (const c of C1.list) {
    const ch = c.ch, n = ch.a.n;
    const cen = lerpV(c.c, c.pair, arr), ang = lerp(c.ang, Math.PI / 2, arr);
    const ax = AXY(ang), pp = PXY(ang);
    for (const [st, side] of [[ch.a, -1], [ch.b, 1]]) {
      for (let i = 0; i <= n; i++) {
        const s = i / n;
        // thread: wiggles a little while loose
        const th = threadPoint(c, s, (1 - u) * 0.12 * Math.sin(wig + s * 4));
        if (side === 1) th.addScaledVector(pp, 0.11).z += 0.04;
        // condensed chromosome
        const along = (s - ch.cen) * ch.len, a = Math.abs(along) / ch.len;
        const rod = cen.clone().addScaledVector(ax, along).addScaledVector(pp, side * (ch.r0 * 0.9 + 0.42 * 0.95 * ch.len * a ** 1.15));
        const p = st.P[i].lerpVectors(th, rod, ease(u));
        // coiling while it condenses
        const coil = Math.sin(Math.PI * u) * 0.1;
        p.x += coil * Math.cos(s * 55 + side); p.z += coil * Math.sin(s * 55 + side);
        const rThread = 0.03, rRod = rodRadius(s, ch.r0, ch.cen, 0.3);
        let r = lerp(rThread, rRod, ease(u));
        if (side === 1) r *= smooth(s - 0.05, s, copy) ;      // the copy is made along the thread
        st.R[i] = r;
      }
      paintRod(st, ch.base, u > 0.3 ? ch.bands : [], null);
      st.opacity = 1;
      st.update();
    }
    ch.b.mesh.visible = copy > 0.001;
  }
  setOpacity(C1.nuc, step >= 3 ? 1 - 0.7 * arr : 1);
}
TABS.chromosomes = {
  group: g1,
  steps: [
    { title: 'DNA in the nucleus', dur: 3, cam: camAt([0, 0, 0], 11, 12, 8),
      text: 'Inside the <b>nucleus</b>, the genetic material is <b>DNA</b>. It is organised into <b>chromosomes</b>: very long, thin threads. Most of the time they are too thin to see.',
      labels: () => [
        { text: 'Nucleus', at: V3(1.6, 1.6, 0), dx: 90, dy: -50 },
        { text: 'Chromosomes: long, thin threads of DNA', at: () => C1.list[1].ch.a.P[60], dx: 120, dy: 70 },
        { text: 'Cell membrane', at: V3(-2.6, -2.4, 0.6), dx: -60, dy: 40 }] },
    { title: 'The DNA is copied', dur: 5.5, cam: camAt([0, 0, 0], 9, 14, 12),
      text: 'Before a cell divides, it <b>copies its genetic information</b>. Each chromosome is copied, so there are now <b>two identical copies</b> lying side by side.',
      labels: () => [{ text: 'A copy is made along each chromosome', at: () => C1.list[0].ch.b.P[Math.round(90 * clamp(smooth(0.6, 4.6, S.t), 0.1, 0.9))], dx: -120, dy: -70 }] },
    { title: 'Chromosomes coil up', dur: 5, cam: camAt([0, 0, 0], 8, 10, 6),
      text: 'Each long thread <b>coils up</b> tightly, so the chromosomes become short and thick. Now we can see them. Each one is an <b>X shape</b>: two identical copies joined in the middle.',
      labels: () => [
        { text: 'Two identical copies', at: () => C1.list[0].ch.b.P[80], dx: -110, dy: -60, when: () => S.t > 4 },
        { text: 'Joined here', at: () => C1.list[1].ch.a.P[Math.round(90 * 0.38)], dx: 110, dy: -60, when: () => S.t > 4 }] },
    { title: 'Chromosomes come in pairs', dur: 3.6, cam: camAt([0.1, 0.1, 0], 7.5, 6, 0),
      text: 'Chromosomes come in <b>pairs</b>. One of each pair came from the <b>mother</b> (red) and one from the <b>father</b> (blue). The two in a pair are the same size and carry the <b>same genes</b>. A human body cell has <b>23 pairs: 46 chromosomes</b>.',
      labels: () => [
        { text: 'Pair 1', at: V3(-0.72, 1.35, 0), dx: 0, dy: -40, when: () => S.t > 2.6 },
        { text: 'Pair 2', at: V3(0.88, 0.75, 0), dx: 0, dy: -40, when: () => S.t > 2.6 },
        { text: `${M_}From the mother${_E}`, at: V3(-1.05, -0.7, 0), dx: -70, dy: 50, when: () => S.t > 2.6 },
        { text: `${D_}From the father${_E}`, at: V3(1.2, -0.55, 0), dx: 70, dy: 50, when: () => S.t > 2.6 }] },
  ],
  frame(t) {
    const i = S.step.chromosomes; chromosomesState(i, t);
    const hudTxt = [['Chromosomes', 'Long thin threads', 'Too thin to see'], ['Copying', 'Each chromosome copied', 'Two identical copies of each'],
      ['Chromosomes', '4 in this cell', 'Each made of two copies'], ['Chromosomes', '2 pairs = 4', 'Human body cell: 23 pairs = 46']][i];
    setHud(...hudTxt);
  },
};

/* ================================================================== */
/* TAB 2 — Karyotype: pairs from two gametes                           */
/* ================================================================== */
const g2 = new THREE.Group(); scene.add(g2);
// relative sizes (millions of base pairs) and centromere positions of human chromosomes
const HUMAN = [[249, .49], [243, .39], [198, .46], [191, .27], [181, .27], [171, .36], [159, .37], [146, .31], [141, .34], [136, .3], [135, .39], [133, .27],
  [115, .14], [107, .15], [102, .17], [90, .41], [83, .31], [80, .23], [59, .45], [64, .44], [47, .26], [51, .27]];
const XCHR = [156, .39], YCHR = [57, .22];
const ROWS = [[1, 2, 3, 4, 5], [6, 7, 8, 9, 10, 11, 12], [13, 14, 15, 16, 17, 18], [19, 20, 21, 22, 23]];
const ROW_Y = [3.05, 1.35, -0.25, -1.75], COL_W = 1.02, SCALE = 1.55 / 249;
const K = { sex: 'XX', rods: [], pick: null, pickT: 0, egg: sphereShell(g2, 1.7, COL.nuc, 0.06, 0.6), sperm: sphereShell(g2, 1.7, COL.nuc, 0.06, 0.6), zyg: sphereShell(g2, 2.5, COL.nuc, 0.05, 0.6), nums: [] };
function chrInfo(num, who) {
  if (num <= 22) return { mb: HUMAN[num - 1][0], cen: HUMAN[num - 1][1], name: String(num) };
  if (who === 'dad' && K.sex === 'XY') return { mb: YCHR[0], cen: YCHR[1], name: 'Y' };
  return { mb: XCHR[0], cen: XCHR[1], name: 'X' };
}
function karyoSlot(num) {
  const r = ROWS.findIndex(row => row.includes(num)), row = ROWS[r], j = row.indexOf(num);
  return { x: (j - (row.length - 1) / 2) * COL_W, y: ROW_Y[r] };
}
{
  for (const who of ['mum', 'dad']) for (let num = 1; num <= 23; num++) {
    const st = new Strand(40, g2), R = seeded(num * 31 + (who === 'mum' ? 7 : 101));
    const home = who === 'mum' ? V3(2.6, 0, 0) : V3(-2.6, 0, 0);
    const rnd = () => { const v = V3(R() * 2 - 1, R() * 2 - 1, R() * 2 - 1); return v.lengthSq() > 1 ? rnd() : v; };
    K.rods.push({ st, who, num, scatter: home.clone().add(rnd().multiplyScalar(1.05)), zyg: rnd().multiplyScalar(1.7), ang: R() * TAU, ang2: R() * TAU, ph: R() * 6 });
  }
  for (let num = 1; num <= 23; num++) K.nums.push(num);
}
function karyoState(step, t) {
  // phase 0: in two gametes; 1: joined in one nucleus; 2: sorted
  const join = step === 0 ? 0 : step === 1 ? smooth(0.5, 3.5, t) : 1;
  const sort = step < 2 ? 0 : step === 2 ? smooth(0.5, 4.5, t) : 1;
  setOpacity(K.egg, (1 - join) * (1 - sort)); setOpacity(K.sperm, (1 - join) * (1 - sort));
  setOpacity(K.zyg, smooth(0.5, 1, join) * (1 - sort));
  K.egg.position.set(lerp(2.6, 0.9, join), 0, 0); K.sperm.position.set(lerp(-2.6, -0.9, join), 0, 0);
  const focus = step === 3 ? 1 : step === 4 ? 23 : null;
  K.rods.forEach((r, i) => {
    const info = chrInfo(r.num, r.who), len = info.mb * SCALE;
    const slot = karyoSlot(r.num), side = r.who === 'mum' ? -1 : 1;
    const sortP = V3(slot.x + side * 0.17, slot.y, 0);
    const gamP = r.scatter.clone().add(V3(0, 0, 0)), zygP = r.zyg.clone();
    // stagger the flight so it reads as sorting, not a jump
    const kS = smooth(i % 23 / 23 * 0.45, i % 23 / 23 * 0.45 + 0.55, sort);
    const p0 = lerpV(gamP, zygP, ease(join));
    const p = lerpV(p0, sortP, ease(kS));
    const scl = lerp(0.62, 1, kS);
    const ang = lerp(r.ang + Math.sin(S.time * 0.3 + r.ph) * 0.15 * (1 - kS), Math.PI / 2 + (r.who === 'mum' ? 0 : 0), kS);
    const ax = AXY(ang);
    // tilt out of the screen a little while loose
    ax.z = (1 - kS) * Math.sin(r.ang2) * 0.8; ax.normalize();
    const pp = V3().crossVectors(ax, V3(0, 0, 1)).normalize();
    // In the karyotype the short arm (p) is at the top
    placeRod(r.st, p, ax.clone().multiplyScalar(-1), pp, { len: len * scl, cen: info.cen, r0: 0.075 * lerp(0.8, 1, kS), side: 0, wob: 0.02 * (1 - kS), ph: r.ph, pinch: 0.32 });
    paintRod(r.st, r.who === 'mum' ? COL.mum : COL.dad, bandsFor(info.name === 'Y' ? 99 : info.name === 'X' ? 98 : r.num, Math.round(4 + len * 6)), null);
    let o = 1;
    const hiNum = K.pick ? K.pick.num : focus;
    if (hiNum && sort > 0.99) o = r.num === hiNum ? 1 : 0.22;
    r.st.opacity = o;
    r.st.glow(K.pick && r.num === K.pick.num ? 0.08 + 0.06 * Math.sin(S.time * 5) : 0);
    r.st.update();
  });
}
function karyoInfo() {
  const el = $('#karyoInfo'), p = K.pick;
  if (!p) { el.innerHTML = S.step.karyotype >= 2 ? 'Click any chromosome to find its partner.' : 'When the chromosomes are sorted into pairs, <b>click any chromosome</b> to find its partner.'; return; }
  const name = chrInfo(p.num, p.who).name, other = p.who === 'mum' ? 'dad' : 'mum', oName = chrInfo(p.num, other).name;
  const from = w => (w === 'mum' ? `${M_}the mother (egg)${_E}` : `${D_}the father (sperm)${_E}`);
  el.innerHTML = p.num === 23
    ? `This is the <b>${name}</b> chromosome from ${from(p.who)}. Its partner is the <b>${oName}</b> from ${from(other)}. These are the <b>sex chromosomes</b>: ${K.sex === 'XX' ? 'XX makes this person female' : 'XY makes this person male'}.`
    : `This is <b>chromosome ${name}</b> from ${from(p.who)}. Its partner is the other chromosome ${name}, from ${from(other)}. They are the same size, with the same banding, because they carry the <b>same genes in the same places</b>.`;
}
const pairLabel = num => `${num <= 22 ? num : K.sex === 'XX' ? 'XX' : 'XY'}`;
TABS.karyotype = {
  group: g2,
  steps: [
    { title: 'Two gametes', dur: 2, cam: camAt([0, 0, 0], 13, 8, 0),
      text: 'An <b>egg</b> and a <b>sperm</b> are <b>gametes</b>. Each has a <b>single set</b> of chromosomes: 23 in humans, one of each kind. They are drawn to scale from real human chromosomes.',
      labels: () => [
        { text: `${M_}Egg nucleus: 23${_E}`, at: V3(2.6, 1.7, 0), dx: 0, dy: -36 },
        { text: `${D_}Sperm nucleus: 23${_E}`, at: V3(-2.6, 1.7, 0), dx: 0, dy: -36 }] },
    { title: 'Fertilisation joins them', dur: 4.5, cam: camAt([0, 0, 0], 12, 8, 0),
      text: 'At <b>fertilisation</b> the two nuclei join. The new cell has <b>23 + 23 = 46</b> chromosomes: two full sets, one from each parent.',
      labels: () => [{ text: '46 chromosomes', at: V3(0, 2.5, 0), dx: 0, dy: -36, when: () => S.t > 3 }] },
    { title: 'Sort them into pairs', dur: 5.5, cam: camAt([0, 0.6, 0], 12.5, 0, 0),
      text: 'Scientists photograph the chromosomes and <b>sort them into pairs</b> by size and the pattern of bands. This picture is a <b>karyotype</b>. Every pair has one chromosome from the egg and one from the sperm.',
      labels: () => K.nums.map(num => ({ text: () => pairLabel(num), cls: 'num', at: () => { const s = karyoSlot(num); return V3(s.x, s.y - 0.92, 0); }, when: () => S.t > 4.5, always: true })) },
    { title: 'One from each parent', dur: 2, cam: camAt([0, 2.6, 0], 7, 0, 0),
      text: 'Look at <b>pair 1</b>. Both chromosomes are the same size, with the same bands in the same places. They carry the <b>same genes</b>, but one came from the <b>mother</b> and one from the <b>father</b>, so the versions of each gene can differ.',
      labels: () => [
        { text: `${M_}From the mother${_E}`, at: V3(-2.17, 3.4, 0), dx: -90, dy: -30 },
        { text: `${D_}From the father${_E}`, at: V3(-1.83, 3.4, 0), dx: 90, dy: -30 },
        { text: 'Same bands = same genes', at: V3(-2.0, 2.5, 0), dx: 0, dy: 90 }] },
    { title: 'The sex chromosomes', dur: 2, cam: camAt([1.8, -1.6, 0], 6.5, 0, 0),
      text: 'Pair 23 decides sex. A female has <b>XX</b>; a male has <b>XY</b>, and the Y is much smaller. Switch between them in the panel, then <b>click any chromosome</b> to find its partner.',
      labels: () => [
        { text: `${M_}X${_E}`, at: () => V3(karyoSlot(23).x - 0.17, -1.55, 0), dx: -70, dy: -30 },
        { text: () => (K.sex === 'XX' ? `${D_}X${_E}` : `${D_}Y${_E}`), at: () => V3(karyoSlot(23).x + 0.17, -1.6, 0), dx: 70, dy: -30 }] },
  ],
  applyStep() { K.pick = null; karyoInfo(); stage.classList.toggle('pick', S.step.karyotype >= 2); },
  frame(t) {
    const i = S.step.karyotype; karyoState(i, t);
    setHud(...[['Each gamete', '23 chromosomes', 'A single set'], ['Fertilised egg', t > 3 ? '46 chromosomes' : '23 + 23', 'Two sets: 23 pairs'],
      ['Karyotype', '23 pairs', 'Sorted by size and bands'], ['Pair 1', 'One from each parent', 'Same genes, same places'], ['Pair 23', K.sex === 'XX' ? 'XX: female' : 'XY: male', 'The sex chromosomes']][i]);
  },
  exit() { stage.classList.remove('pick'); },
};
$$('[data-sex]').forEach(b => b.addEventListener('click', () => {
  K.sex = b.dataset.sex; $$('[data-sex]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); karyoInfo();
}));
// click a chromosome to find its partner
const ray = new THREE.Raycaster(), _m = new THREE.Vector2();
let downAt = null;
glCanvas.addEventListener('pointerdown', e => { downAt = [e.clientX, e.clientY]; });
glCanvas.addEventListener('pointerup', e => {
  if (!downAt || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 6) return;
  if (S.tab !== 'karyotype' || S.step.karyotype < 2) return;
  const r = glCanvas.getBoundingClientRect();
  _m.set((e.clientX - r.left) / r.width * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(_m, camera);
  const hit = ray.intersectObjects(K.rods.map(k => k.st.mesh))[0];
  const rod = hit && K.rods.find(k => k.st.mesh === hit.object);
  K.pick = rod && !(K.pick === rod) ? rod : null;
  karyoInfo();
});

/* ================================================================== */
/* TAB 3 — Meiosis overview (a model cell with 2 pairs)                */
/* ================================================================== */
const g3 = new THREE.Group(); scene.add(g3);
const M3 = {
  cell: new Cell(g3, 'x'), cA: new Cell(g3, 'y'), cB: new Cell(g3, 'y'),
  nuc: sphereShell(g3, 1.9, COL.nuc, 0.05, 0.55),
  gnuc: [0, 1, 2, 3].map(() => sphereShell(g3, 0.95, COL.nuc, 0.05, 0.5)),
  fib: new Fibres(g3),
  chr: {
    Lm: new Chromosome(g3, { len: 1.3, cen: 0.38, r0: 0.1, parent: 'mum', bands: bandsFor(1) }),
    Ld: new Chromosome(g3, { len: 1.3, cen: 0.38, r0: 0.1, parent: 'dad', bands: bandsFor(1) }),
    Sm: new Chromosome(g3, { len: 0.8, cen: 0.3, r0: 0.1, parent: 'mum', bands: bandsFor(2, 4) }),
    Sd: new Chromosome(g3, { len: 0.8, cen: 0.3, r0: 0.1, parent: 'dad', bands: bandsFor(2, 4) }),
  },
};
M3.cA.mesh.position.x = -2.45; M3.cB.mesh.position.x = 2.45;
// where each chromosome sits at each stage: [x, y], axis angle
const MEI = {
  P0: { Lm: [[-0.75, 0.55], 1.2], Ld: [[0.85, 0.35], 1.95], Sm: [[-0.45, -0.85], 0.3], Sd: [[0.8, -0.85], 2.6] },
  // lined up in pairs across the middle (mother's long one on the left, mother's short one on the right)
  P2: { Lm: [[-0.42, 0.9], Math.PI / 2], Ld: [[0.42, 0.9], Math.PI / 2], Sm: [[0.42, -0.9], Math.PI / 2], Sd: [[-0.42, -0.9], Math.PI / 2] },
  // after the first division: one of each pair in each new cell
  P3: { Lm: [[-2.45, 0.55], Math.PI / 2], Sd: [[-2.45, -0.75], Math.PI / 2], Ld: [[2.45, 0.55], Math.PI / 2], Sm: [[2.45, -0.75], Math.PI / 2] },
  // lined up across the middle of each new cell, ready for the second division
  P4: { Lm: [[-3.65, 0], 0], Sd: [[-2.0, 0], 0], Ld: [[1.25, 0], 0], Sm: [[2.9, 0], 0] },
};
const GY = 1.75;   // gametes sit at y = ±GY in each half
// crossing over in the long pair: tips swap between the two inner chromatids
const SWAP_AT = 0.74;
function meiosisState(step, t) {
  const C = M3.chr, fibres = [];
  let cellA = 0, cellR = 3.15, second = 0, b2 = 0, R2 = 2.2;
  const swapK = step === 2 ? smooth(3.6, 4.2, t) : step > 2 ? 1 : 0;
  const glowK = step === 2 ? Math.max(0, 1 - Math.abs(t - 4.0) / 0.6) : 0;
  setOpacity(M3.nuc, step === 0 ? 1 : step === 1 ? 1 : step === 2 ? 1 - smooth(0.2, 1.4, t) : 0);
  for (const [k, ch] of Object.entries(C)) {
    let p, ang, copied = 1, spread = 0.55, trail = null, single = false;
    const P0 = MEI.P0[k], P2 = MEI.P2[k], P3 = MEI.P3[k], P4 = MEI.P4[k];
    const sA = k === 'Lm' ? null : null;
    let swapA = null, swapB = null;
    if (k === 'Lm') swapB = swapK > 0.5 ? { at: SWAP_AT, col: COL.dad } : null;      // mother's inner chromatid gets a blue tip
    if (k === 'Ld') swapA = swapK > 0.5 ? { at: SWAP_AT, col: COL.mum } : null;      // father's inner chromatid gets a red tip
    if (step === 0) { p = V3(...P0[0]); ang = P0[1]; copied = 0; }
    else if (step === 1) { p = V3(...P0[0]); ang = P0[1]; copied = smooth(0.6, 3.4, t); spread = 0.6 * copied; }
    else if (step === 2) {
      const k2 = smooth(1.0, 3.2, t); p = lerpV(V3(...P0[0]), V3(...P2[0]), k2); ang = lerp(P0[1], P2[1], k2); spread = lerp(0.6, 0.35, k2);
      // pairs come close together, so the inner chromatids touch
      if (k2 > 0.99) for (const side of [-1, 1]) fibres.push([V3(side * 3.0, 0, 0), p]);
    } else if (step === 3) {
      const m = smooth(0.5, 3.0, t); p = lerpV(V3(...P2[0]), V3(...P3[0]), m); ang = P2[1]; spread = lerp(0.35, 0.5, m);
      const dir = Math.sign(P3[0][0]); trail = V3(-dir * 0.28 * Math.sin(Math.PI * m), 0, 0);
      cellA = 2.45 * smooth(2.2, 4.6, t); cellR = lerp(3.15, 2.25, smooth(2.2, 4.6, t));
      if (m < 0.98) fibres.push([V3(dir * 3.0, 0, 0), p]);
    } else {
      // second division
      const r = step === 4 ? smooth(0.4, 2.0, t) : 1, sp = step === 4 ? smooth(2.4, 4.6, t) : 1;
      second = 1; b2 = GY * (step === 4 ? smooth(4.0, 6.2, t) : 1); R2 = lerp(2.25, 1.55, step === 4 ? smooth(4.0, 6.2, t) : 1);
      p = lerpV(V3(...P3[0]), V3(...P4[0]), r); ang = lerp(P3[1], P4[1], r);
      single = sp > 0;
      const cx = P4[0][0];
      // each copy goes to a different new cell
      const settle = step === 5 ? 1 : smooth(5.0, 6.4, t);
      const sideX = k[0] === 'L' ? -0.4 : 0.4;
      const yA = -GY * sp, yB = GY * sp;
      const pa = V3(cx, yA, 0), pb = V3(cx, yB, 0);
      // in a gamete: stand the chromosome upright, side by side
      const gx = (cx < 0 ? -2.45 : 2.45) + sideX;
      pa.x = lerp(pa.x, gx, settle); pb.x = lerp(pb.x, gx, settle);
      const angS = lerp(ang, Math.PI / 2, settle);
      const tr = 0.3 * Math.sin(Math.PI * sp) * (1 - settle);
      const o = { len: ch.len, cen: ch.cen, r0: ch.r0, spread: 0, wob: 0.02 };
      if (sp > 0 && sp < 0.98 && step === 4) { fibres.push([V3(cx < 0 ? -2.45 : 2.45, -2.0, 0), pa], [V3(cx < 0 ? -2.45 : 2.45, 2.0, 0), pb]); }
      if (!single) {
        ch.pose(p, ang, { copied: 1, spread: 0.5, swapA, swapB });
      } else {
        const ax = AXY(angS), pp = PXY(angS);
        placeRod(ch.a, pa, ax, pp, { ...o, side: lerp(-1, 0, sp), trail: V3(0, tr, 0) });
        placeRod(ch.b, pb, ax, pp, { ...o, side: lerp(1, 0, sp), trail: V3(0, -tr, 0), ph: 1.7 });
        paintRod(ch.a, ch.base, ch.bands, swapA); paintRod(ch.b, ch.base, ch.bands, swapB);
        ch.a.opacity = ch.b.opacity = 1; ch.a.update(); ch.b.update();
      }
      continue;
    }
    ch.pose(p, ang, { copied, spread, trail, swapA, swapB });
    ch.a.glow(k === 'Ld' ? glowK * 0.22 : 0); ch.b.glow(k === 'Lm' ? glowK * 0.22 : 0);
  }
  M3.cell.set(cellA, cellR); M3.cell.opacity = second ? 0 : 1;
  for (const c of [M3.cA, M3.cB]) { c.set(b2, R2); c.opacity = second ? 1 : 0; }
  const gn = step === 5 ? smooth(1.4, 2.6, t) : 0;
  M3.gnuc.forEach((m, i) => { m.position.set(i < 2 ? -2.45 : 2.45, i % 2 ? GY : -GY, 0); setOpacity(m, gn); });
  M3.fib.set(fibres, 1);
}
const GAMETE_POS = [V3(-2.45, GY, 0), V3(2.45, GY, 0), V3(-2.45, -GY, 0), V3(2.45, -GY, 0)];
TABS.meiosis = {
  group: g3,
  steps: [
    { title: 'A cell that makes gametes', dur: 2, cam: camAt([0, 0, 0], 11.5, 6, 0),
      text: 'Cells in the <b>reproductive organs</b> (testes and ovaries) divide by <b>meiosis</b> to make gametes. This model cell has <b>2 pairs</b> of chromosomes. A human cell has 23 pairs.',
      labels: () => [
        { text: 'Long pair', at: () => M3.chr.Lm.a.P[40], dx: -110, dy: -60 },
        { text: 'Short pair', at: () => M3.chr.Sd.a.P[40], dx: 110, dy: 60 },
        { text: 'Nucleus', at: V3(1.3, 1.3, 0), dx: 90, dy: -50 }] },
    { title: 'Copies are made', dur: 4, cam: camAt([0, 0, 0], 10, 6, 0),
      text: 'First, <b>copies of the genetic information are made</b>. Each chromosome now has two identical copies, joined in the middle.',
      labels: () => [{ text: 'Two identical copies', at: () => M3.chr.Ld.b.P[50], dx: 100, dy: -60, when: () => S.t > 3 }] },
    { title: 'Pairs line up together', dur: 5.2, cam: camAt([0, 0, 0], 10, 6, 0),
      text: 'The chromosomes find their partners. Each <b>pair lines up side by side</b> across the middle of the cell. Partners can <b>swap sections</b> here (see tab 5).',
      labels: () => [
        { text: 'A pair, side by side', at: V3(0, 0.9, 0), dx: -120, dy: -80, when: () => S.t > 3.2 },
        { text: 'Sections swap', at: () => M3.chr.Lm.b.P[50], dx: 120, dy: 90, when: () => S.t > 4.2 }] },
    { title: 'First division: pairs separate', dur: 5.2, cam: camAt([0, 0, 0], 12.5, 6, 0),
      text: 'The cell <b>divides</b>. The two chromosomes of each pair are pulled to <b>opposite ends</b>, so each new cell gets <b>one chromosome from each pair</b>.',
      labels: () => [
        { text: 'One from each pair', at: V3(-2.45, -0.2, 0), dx: -40, dy: 120, when: () => S.t > 4 },
        { text: 'One from each pair', at: V3(2.45, -0.2, 0), dx: 40, dy: 120, when: () => S.t > 4 }] },
    { title: 'Second division: copies separate', dur: 6.6, cam: camAt([0, 0, 0], 13, 6, 0),
      text: 'Each new cell <b>divides again</b>. This time the two <b>copies</b> of each chromosome are pulled apart. The cell divides <b>twice</b> in total.',
      labels: () => [{ text: 'The copies are pulled apart', at: V3(-2.45, 1.2, 0), dx: -60, dy: -70, when: () => S.t > 2.6 && S.t < 5.5 }] },
    { title: 'Four gametes', dur: 3, cam: camAt([0, 0, 0], 13, 6, 0),
      text: 'There are now <b>four gametes</b>, each with its own nucleus. Each has a <b>single set</b> of chromosomes: one from each pair (2 here, 23 in humans). Look at the colours: <b>all four are genetically different</b>.',
      labels: () => GAMETE_POS.map((p, i) => ({ text: `Gamete ${i + 1}`, at: p.clone().add(V3(0, -0.95, 0)), dx: 0, dy: 26, noLine: true, when: () => S.t > 2 })) },
  ],
  frame(t) {
    const i = S.step.meiosis; meiosisState(i, t);
    const cells = i < 3 ? 1 : i === 3 ? (t > 4.6 ? 2 : 1) : i === 4 ? (t > 6.2 ? 4 : 2) : 4;
    const model = i < 3 || (i === 3 && t < 4.6) ? 4 : 2, human = model === 4 ? 46 : 23;
    $('#mCells').textContent = cells; $('#mModel').textContent = model; $('#mHuman').textContent = human;
    setHud(['Cell', 'Copies made', 'Pairs line up', 'First division', 'Second division', 'Gametes'][i],
      `${cells} cell${cells > 1 ? 's' : ''} · ${model} chromosomes each`, `In humans: ${human} in each cell`);
  },
};

/* ================================================================== */
/* TAB 4 — Independent assortment                                       */
/* ================================================================== */
const g4 = new THREE.Group(); scene.add(g4);
const A4 = { n: 2, flip: [0, 0, 0], show: [0, 0, 0], divide: 0, divTarget: 0, user: false,
  cell: new Cell(g4, 'x'), fib: new Fibres(g4),
  pairs: [0, 1, 2].map(k => ({
    len: [1.25, 0.95, 0.65][k], mum: null, dad: null,
  })) };
A4.pairs.forEach((p, k) => {
  p.mum = new Chromosome(g4, { len: p.len, cen: 0.36, r0: 0.1, parent: 'mum', bands: bandsFor(k + 1, 5) });
  p.dad = new Chromosome(g4, { len: p.len, cen: 0.36, r0: 0.1, parent: 'dad', bands: bandsFor(k + 1, 5) });
});
const pairY = (k, n) => (n === 1 ? 0 : n === 2 ? [0.9, -0.9][k] : [1.45, 0, -1.4][k]);
function assortState(dt) {
  // flips swing round smoothly (through the depth of the cell)
  for (let k = 0; k < 3; k++) A4.show[k] += (A4.flip[k] - A4.show[k]) * Math.min(1, dt * 3.2);
  if (A4.user) A4.divide += clamp(A4.divTarget - A4.divide, -dt / 3.6, dt / 3.6);
  const d = A4.divide, move = smooth(0, 0.55, d), split = smooth(0.4, 1, d);
  const fibres = [];
  A4.pairs.forEach((p, k) => {
    const on = k < A4.n; p.mum.visible(on); p.dad.visible(on); if (!on) return;
    const y = pairY(k, A4.n), phi = Math.PI * ease(clamp(A4.show[k], 0, 1));
    for (const [ch, s0] of [[p.mum, -1], [p.dad, 1]]) {
      const sx = s0 * Math.cos(phi), sz = s0 * Math.sin(phi) * -1;
      const x = lerp(sx * 0.42, Math.sign(sx || s0) * 2.45, move), z = lerp(sz * 0.42, 0, move);
      const c = V3(x, y, z);
      ch.pose(c, Math.PI / 2, { copied: 1, spread: lerp(0.35, 0.5, move), trail: V3(-Math.sign(sx) * 0.25 * Math.sin(Math.PI * move), 0, 0) });
      if (d < 0.02 || move < 0.98) fibres.push([V3(Math.sign(sx || s0) * 3.0, 0, 0), c]);
    }
  });
  A4.cell.set(2.45 * split, lerp(3.15, 2.25, split));
  A4.fib.set(fibres, d > 0 ? 1 - smooth(0.5, 0.7, d) : 1);
}
// the set each new cell receives: bit k = 1 means the father's chromosome of pair k
const leftSet = () => A4.flip.slice(0, A4.n).map(f => (f ? 1 : 0));
const comboKey = arr => arr.join('');
function renderChips() {
  const n = A4.n, total = 2 ** n, L = leftSet(), Rt = L.map(b => 1 - b);
  $('#combos').textContent = total.toLocaleString('en-GB');
  $('#pairsOut').textContent = n;
  const on = new Set([comboKey(L), comboKey(Rt)]);
  let html = '';
  for (let c = 0; c < total; c++) {
    const bits = Array.from({ length: n }, (_, k) => (c >> (n - 1 - k)) & 1);
    const bars = bits.map((b, k) => `<i style="height:${Math.round(A4.pairs[k].len * 26)}px;background:var(--${b ? 'dad' : 'mum'})"></i>`).join('');
    const isOn = on.has(comboKey(bits));
    html += `<div class="chip${isOn ? ' on' : ''}"><div class="bars">${bars}</div><span>${isOn ? 'This cell' : `Type ${c + 1}`}</span></div>`;
  }
  $('#chips').innerHTML = html;
  $('#chipNote').innerHTML = `This line-up gives <b>2 of the ${total}</b> possible kinds of gamete. Flip a pair, or line up at random, to get others.`;
  $('#flips').innerHTML = A4.pairs.slice(0, n).map((p, k) => `<button class="btn small" data-flip="${k}" aria-pressed="${!!A4.flip[k]}">Flip pair ${k + 1}</button>`).join('');
}
$('#flips').addEventListener('click', e => { const b = e.target.closest('[data-flip]'); if (!b) return; const k = +b.dataset.flip; A4.flip[k] = A4.flip[k] ? 0 : 1; A4.divTarget = 0; A4.user = true; renderChips(); });
$('#pairs').addEventListener('input', e => { A4.n = +e.target.value; A4.divTarget = 0; A4.divide = 0; A4.user = true; renderChips(); setLabels(curStep().labels()); });
$('#shuffleBtn').addEventListener('click', () => {
  const old = comboKey(leftSet());
  do { for (let k = 0; k < 3; k++) A4.flip[k] = Math.random() < 0.5 ? 1 : 0; } while (A4.n > 1 && comboKey(leftSet()) === old);
  A4.divTarget = 0; A4.user = true; renderChips();
});
$('#divideBtn').addEventListener('click', () => { A4.divTarget = A4.divide > 0.5 ? 0 : 1; A4.user = true; $('#divideBtn').textContent = A4.divTarget ? 'Join back together' : 'Divide the cell'; });
const setsHtml = bits => bits.map((b, k) => (b ? `${D_}${k + 1}${_E}` : `${M_}${k + 1}${_E}`)).join(' ');
TABS.assortment = {
  group: g4,
  steps: [
    { title: 'Pairs line up in the middle', dur: 2, cam: camAt([0, 0, 0], 10.5, 6, 0), preset: { n: 2, flip: [0, 0, 0], div: 0 },
      text: 'In meiosis each pair of chromosomes lines up across the middle of the cell. One partner faces each end. Which way round each pair lines up is <b>random</b>.',
      labels: () => [
        { text: `${M_}From the mother${_E}`, at: () => A4.pairs[0].mum.a.P[45], dx: -120, dy: -50 },
        { text: `${D_}From the father${_E}`, at: () => A4.pairs[0].dad.b.P[45], dx: 120, dy: -50 }] },
    { title: 'Either way round', dur: 4, cam: camAt([0, 0, 0], 10.5, 16, 20), preset: { n: 2, flip: [0, 0, 0], div: 0, flipAt: [1.2, 1] },
      text: 'Pair 2 has <b>flipped</b>. It is just as likely to line up this way. Each pair lines up <b>independently</b> of the others: this is <b>independent assortment</b>.',
      labels: () => [{ text: 'Pair 2 lines up the other way', at: () => A4.pairs[1].dad.a.P[20], dx: 130, dy: 60, when: () => S.t > 2.5 }] },
    { title: 'Different mixes in each cell', dur: 4.5, cam: camAt([0, 0, 0], 12, 6, 0), preset: { n: 2, flip: [0, 1, 0], div: 1 },
      text: 'When the cell divides, each new cell gets <b>one from each pair</b>: a <b>mix</b> of the mother\'s and the father\'s chromosomes. Which mix depends on how the pairs lined up.',
      labels: () => [
        { text: () => `New cell: ${setsHtml(leftSet())}`, at: V3(-2.45, -1.9, 0), dx: 0, dy: 40, when: () => A4.divide > 0.9 },
        { text: () => `New cell: ${setsHtml(leftSet().map(b => 1 - b))}`, at: V3(2.45, -1.9, 0), dx: 0, dy: 40, when: () => A4.divide > 0.9 }] },
    { title: 'More pairs, more combinations', dur: 2, cam: camAt([0, 0, 0], 11, 6, 0), preset: { n: 3, flip: [0, 1, 1], div: 0 },
      text: 'With <b>3 pairs</b> there are 2 × 2 × 2 = <b>8</b> possible gametes. Humans have <b>23 pairs</b>, so independent assortment alone gives 2<sup>23</sup>: over <b>8 million</b> different gametes.',
      labels: () => [] },
    { title: 'Try it yourself', dur: 1, cam: camAt([0, 0, 0], 11, 6, 0), preset: null,
      text: 'Use the panel: change the number of pairs, <b>flip</b> any pair or line them up at random, then <b>divide the cell</b>. The gametes it makes are highlighted.',
      labels: () => [] },
  ],
  applyStep(st) {
    A4.user = false;
    if (st.preset) {
      A4.n = st.preset.n; A4.flip = [...st.preset.flip]; A4.show = [...st.preset.flip]; A4.divTarget = A4.divide = 0;
      $('#pairs').value = A4.n;
    }
    $('#divideBtn').textContent = st.preset?.div ? 'Join back together' : 'Divide the cell';
    renderChips();
  },
  frame(t, dt) {
    const st = curStep();
    if (st.preset?.flipAt && !A4.user) { const want = t > st.preset.flipAt[0] ? 1 : 0; if (A4.flip[st.preset.flipAt[1]] !== want) { A4.flip[st.preset.flipAt[1]] = want; renderChips(); } }
    if (st.preset && !A4.user) A4.divide = A4.divTarget = st.preset.div ? smooth(0.4, 4.0, t) : 0;
    assortState(dt);
    const total = 2 ** A4.n;
    setHud('Independent assortment', `${A4.n} pair${A4.n > 1 ? 's' : ''} → ${total} kinds of gamete`, 'Humans: 23 pairs → 8,388,608');
  },
};

/* ================================================================== */
/* TAB 5 — Crossing over                                                */
/* ================================================================== */
const g5 = new THREE.Group(); scene.add(g5);
const LOCI = [{ s: 0.13, m: 'A', d: 'a' }, { s: 0.55, m: 'B', d: 'b' }, { s: 0.86, m: 'C', d: 'c' }];
const XO_AT = { none: null, end: 0.71, mid: 0.4 };
const X5 = { mode: 'end', len: 3.1, cen: 0.3, r0: 0.13,
  // 0: mother's outer, 1: mother's inner, 2: father's inner, 3: father's outer
  st: [0, 1, 2, 3].map(() => new Strand(110, g5)) };
const xoAt = () => XO_AT[X5.mode];
function alleleString(i) {
  const at = xoAt(), mumSide = i < 2, inner = i === 1 || i === 2;
  return LOCI.map(L => { const swapped = at != null && inner && L.s > at; const fromMum = mumSide !== swapped; return { ch: fromMum ? L.m : L.d, mum: fromMum }; });
}
const alleleHtml = i => alleleString(i).map(a => (a.mum ? `${M_}${a.ch}${_E}` : `${D_}${a.ch}${_E}`)).join(' ');
function crossingState(step, t) {
  const at = xoAt();
  // close: homologues together; cross: inner chromatids bend over; swap: tips exchange; apart / gametes
  let close = 0, cross = 0, swap = 0, apart = 0, gam = 0;
  if (step === 0) close = smooth(0.6, 3.4, t);
  if (step === 1) { close = 1; cross = at == null ? 0 : smooth(0.4, 2.6, t); }
  if (step === 2) { close = 1; cross = at == null ? 0 : 1; swap = at == null ? 0 : smooth(1.0, 1.6, t); }
  if (step >= 3) { close = 1; swap = at == null ? 0 : 1; cross = at == null ? 0 : 1 - smooth(0.3, 1.8, t); apart = smooth(0.3, 2.4, t); gam = smooth(2.6, 4.8, t); if (step === 4) { cross = 0; apart = 1; gam = 1; } }
  const glow = step === 2 ? Math.max(0, 1 - Math.abs(t - 1.3) / 0.7) : 0;
  const n = X5.st[0].n, top = 1.15;
  const homX = lerp(1.45, 0.4, close);
  X5.st.forEach((st, i) => {
    const mumSide = i < 2, inner = i === 1 || i === 2, hs = mumSide ? -1 : 1;
    const sister = (i === 0 || i === 2) ? -1 : 1;              // left or right within its pair
    const spread = lerp(0.5, 0.0, close);
    const cx0 = hs * lerp(homX, 1.45, apart);
    const gx = [-2.7, -0.9, 0.9, 2.7][i];
    for (let j = 0; j <= n; j++) {
      const s = j / n, along = (s - X5.cen) * X5.len, a = Math.abs(along) / X5.len;
      let x = cx0 + sister * (X5.r0 * 0.95 + spread * 0.42 * X5.len * a ** 1.15);
      let z = 0;
      if (inner && at != null) {
        const bump = Math.exp(-(((s - at) / 0.075) ** 2)) * cross;
        // the two inner chromatids bend towards each other and cross, one over the other
        x += -hs * (homX - X5.r0 * 0.95) * bump; z += (mumSide ? 0.16 : -0.16) * bump;
      }
      // in the gametes each chromatid stands on its own
      x = lerp(x, gx, ease(gam));
      const y = top - along;
      X5.st[i].P[j].set(x, y, z + 0.02 * Math.sin(s * 9 + i));
      st.R[j] = rodRadius(s, X5.r0, X5.cen, 0.28 * (1 - ease(gam) * 0.2));
    }
    const base = mumSide ? COL.mum : COL.dad, other = mumSide ? COL.dad : COL.mum;
    paintRod(st, base, [], { at: inner && at != null && swap > 0.5 ? at : 2, col: other, loci: LOCI.map(L => L.s) });
    st.glow(inner ? glow * 0.3 : 0); st.opacity = 1; st.update();
  });
}
function crossingPanel() {
  const at = xoAt();
  $('#xoGametes').innerHTML = [0, 1, 2, 3].map(i => {
    const isNew = at != null && (i === 1 || i === 2);
    return `<div class="${isNew ? 'new' : ''}"><b>${alleleHtml(i)}</b><small>${isNew ? 'New combination' : i < 2 ? "Like the mother's" : "Like the father's"}</small></div>`;
  }).join('');
  $('#xoNote').innerHTML = at == null
    ? 'With no crossing over, the gametes are only like the mother\'s (A B C) or the father\'s (a b c) chromosome: just <b>2 kinds</b>.'
    : `Crossing over makes <b>new combinations</b> of alleles, so this one pair can give <b>4 kinds</b> of gamete. Where it happens is random, so the combinations vary.`;
  $$('[data-xo]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.xo === X5.mode)));
}
$$('[data-xo]').forEach(b => b.addEventListener('click', () => { X5.mode = b.dataset.xo; crossingPanel(); }));
const locusAt = (i, L) => () => X5.st[i].P[Math.round(L.s * X5.st[i].n)];
TABS.crossing = {
  group: g5,
  steps: [
    { title: 'Partners line up closely', dur: 3.8, cam: camAt([0, 0, 0], 8.5, 4, 0),
      text: 'Here is one pair. Both partners carry the same genes in the same places, but they can have <b>different alleles</b>: the mother\'s <b>A B C</b> and the father\'s <b>a b c</b>. In meiosis they line up <b>very closely</b>.',
      labels: () => LOCI.flatMap(L => [
        { text: `${M_}${L.m}${_E}`, cls: 'allele', at: locusAt(0, L), dx: -46, dy: 0 },
        { text: `${D_}${L.d}${_E}`, cls: 'allele', at: locusAt(3, L), dx: 46, dy: 0 }]) },
    { title: 'Chromatids cross over', dur: 3, cam: camAt([0, -0.2, 0], 7.5, 4, 18),
      text: 'Two of the chromatids <b>cross over</b> each other. One belongs to the mother\'s chromosome and one to the father\'s.',
      labels: () => [{ text: 'Crossing point', at: () => X5.st[1].P[Math.round((xoAt() ?? 0.7) * 110)], dx: 120, dy: 40, when: () => xoAt() != null && S.t > 2 }] },
    { title: 'Sections swap over', dur: 3, cam: camAt([0, -0.2, 0], 7.5, 4, 18),
      text: 'The chromatids <b>break and swap sections</b>. The alleles below the crossing point have changed places. This is <b>crossing over</b> (swapping over).',
      labels: () => [{ text: 'Swapped sections', at: () => X5.st[2].P[Math.round(0.9 * 110)], dx: 120, dy: 30, when: () => xoAt() != null && S.t > 1.4 }] },
    { title: 'Four different gametes', dur: 5.2, cam: camAt([0, 0, 0], 9.5, 4, 0),
      text: 'Each of the four chromatids goes into a different gamete. Two carry <b>new combinations</b> of alleles that neither parent\'s chromosome had. Crossing over adds <b>variation</b>.',
      labels: () => [0, 1, 2, 3].map(i => ({ text: () => alleleHtml(i), cls: 'gam', at: () => X5.st[i].P[X5.st[i].n], dx: 0, dy: 34, noLine: true, when: () => S.t > 4.6 })) },
    { title: 'Compare: no crossing over', dur: 1, cam: camAt([0, 0, 0], 9.5, 4, 0),
      text: 'Choose <b>No crossing</b> in the panel: only 2 kinds of gamete. Choose <b>Near the end</b> or <b>Further up</b>: the crossing point changes which alleles are swapped. Then press ↺ on an earlier step to watch it.',
      labels: () => [0, 1, 2, 3].map(i => ({ text: () => alleleHtml(i), cls: 'gam', at: () => X5.st[i].P[X5.st[i].n], dx: 0, dy: 34, noLine: true })) },
  ],
  applyStep() { crossingPanel(); },
  frame(t) {
    const i = S.step.crossing; crossingState(i, t);
    const at = xoAt();
    setHud('Crossing over', at == null ? 'No swap: 2 kinds of gamete' : i < 2 ? 'One pair, side by side' : 'New allele combinations', 'Adds to the variation from independent assortment');
  },
};

/* ================================================================== */
/* TAB 6 — Fertilisation, mitosis and an embryo                         */
/* ================================================================== */
const g6 = new THREE.Group(); scene.add(g6);
const F6 = {
  egg: sphereShell(g6, 2.45, COL.cell, 0.05, 0.6),
  zona: sphereShell(g6, 2.75, COL.membrane, 0.02, 0.28),
  eggNuc: sphereShell(g6, 0.75, COL.nuc, 0.08, 0.55),
  spNuc: sphereShell(g6, 0.45, COL.nuc, 0.08, 0.55),
  sperm: new THREE.Group(),
  tail: new Strand(70),
  chr: [
    new Chromosome(g6, { len: 0.85, cen: 0.38, r0: 0.075, parent: 'mum', bands: bandsFor(1, 4) }),
    new Chromosome(g6, { len: 0.55, cen: 0.3, r0: 0.075, parent: 'mum', bands: bandsFor(2, 3) }),
    new Chromosome(g6, { len: 0.85, cen: 0.38, r0: 0.075, parent: 'dad', bands: bandsFor(1, 4) }),
    new Chromosome(g6, { len: 0.55, cen: 0.3, r0: 0.075, parent: 'dad', bands: bandsFor(2, 3) }),
  ],
  cells: null, N: 32,
};
F6.egg.position.x = F6.zona.position.x = 1.2;
{
  const head = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 28), new THREE.MeshPhysicalMaterial({ color: 0xe9e2f2, roughness: 0.35, clearcoat: 0.5 }));
  head.scale.set(0.36, 0.24, 0.26); F6.sperm.add(head);
  const mid = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 0.42, 16), new THREE.MeshStandardMaterial({ color: 0xcdbfd8, roughness: 0.5 }));
  mid.rotation.z = Math.PI / 2; mid.position.x = -0.5; F6.sperm.add(mid);
  F6.sperm.add(F6.tail.mesh); F6.tail.mat.color = new THREE.Color(0xffffff);
  g6.add(F6.sperm);
  const geo = new THREE.SphereGeometry(1, 40, 28), mat = new THREE.MeshPhysicalMaterial({ roughness: 0.42, clearcoat: 0.3, transparent: true, opacity: 0.92, sheen: 0.5 });
  F6.cells = new THREE.InstancedMesh(geo, mat, F6.N); F6.cells.frustumCulled = false;
  F6.cells.instanceMatrix.setUsage(THREE.DynamicDrawUsage); g6.add(F6.cells);
}
// positions of cells in an embryo after g divisions (each cell splits in two, along x, y, z in turn)
const AXES = [V3(1, 0, 0), V3(0, 1, 0), V3(0, 0, 1)];
const cellR = g => 1.55 * 2 ** (-g / 3);
function cellPositions(G) {
  const g = Math.floor(G), f = G - g;
  let pts = [V3(1.2, 0, 0)];
  for (let k = 1; k <= Math.min(g + 1, 5); k++) {
    const kk = k <= g ? 1 : ease(f), d = cellR(k) * 1.02 * kk, ax = AXES[(k - 1) % 3];
    const next = [];
    for (const p of pts) { next.push(p.clone().addScaledVector(ax, -d), p.clone().addScaledVector(ax, d)); }
    pts = next;
  }
  // pack them a little, like a real ball of cells
  const c = V3(1.2, 0, 0), maxR = 2.25;
  return pts.map(p => { const v = p.clone().sub(c); const L = v.length(); if (L > 0.01 && G >= 3) v.multiplyScalar(lerp(1, Math.min(1, (maxR - cellR(Math.min(5, g + 1))) / L), smooth(3, 5, G))); return v.add(c); });
}
const TYPE_COL = [new THREE.Color('#e07a5f'), new THREE.Color('#7b9e4f'), new THREE.Color('#5e7fc0'), new THREE.Color('#c79a3a')];
const _mtx = new THREE.Matrix4(), _q = new THREE.Quaternion(), _sv = V3();
function fertState(step, t) {
  const time = S.time;
  // sperm swims in
  const swim = step === 0 ? smooth(0.3, 5.4, t) : 1;
  const enter = step === 1 ? smooth(0.3, 2.0, t) : step > 1 ? 1 : 0;
  const fuse = step === 1 ? smooth(2.0, 4.6, t) : step > 1 ? 1 : 0;
  const G = step < 2 ? 0 : step === 2 ? 3 * smooth(0.6, 7.2, t) : step === 3 ? 3 + 2 * smooth(0.4, 4.8, t) : 5;
  const diff = step === 4 ? smooth(0.5, 3.5, t) : 0;
  const sp = lerpV(V3(-7.5, 0.6, 0.4), V3(-1.42, 0.25, 0), swim);
  F6.sperm.position.copy(lerpV(sp, V3(-0.6, 0.15, 0), enter)); F6.sperm.visible = enter < 0.98;
  // whip-like tail
  const tn = F6.tail.n, amp = 0.22 * (1 - enter);
  for (let i = 0; i <= tn; i++) {
    const s = i / tn, x = -0.7 - s * 3.2;
    F6.tail.P[i].set(x, amp * s ** 1.2 * Math.sin(s * 9 - time * 14), amp * 0.5 * s * Math.cos(s * 9 - time * 14));
    F6.tail.R[i] = 0.05 * (1 - s * 0.75) * (s > 0.985 ? 0.4 : 1);
    F6.tail.C[i].setRGB(0.88, 0.85, 0.93);
  }
  F6.tail.opacity = 1 - enter; F6.tail.update();
  F6.sperm.children[0].material.opacity = 1;
  // nuclei and chromosomes
  const eggN = V3(1.2, 0, 0), spN = lerpV(V3(-0.2, 0.15, 0), V3(1.2, 0, 0), fuse);
  const zyg = G > 0.02;
  F6.spNuc.position.copy(spN); setOpacity(F6.spNuc, enter * (1 - smooth(0.6, 1, fuse)) * (zyg ? 0 : 1));
  F6.eggNuc.position.copy(eggN); F6.eggNuc.scale.setScalar(lerp(1, 1.25, fuse)); setOpacity(F6.eggNuc, zyg ? 0 : 1);
  setOpacity(F6.egg, zyg ? 1 - smooth(0, 0.3, G) : 1);
  const pairUp = smooth(0.6, 1, fuse);
  F6.chr.forEach((ch, i) => {
    const mum = i < 2, home = mum ? eggN : spN;
    const loose = home.clone().add(V3(i % 2 ? 0.26 : -0.22, i % 2 ? -0.18 : 0.14, 0).multiplyScalar(mum ? 1 : 0.6));
    const pair = eggN.clone().add(V3(i % 2 ? 0.35 : -0.35, 0, 0)).add(V3(mum ? -0.11 : 0.11, 0, 0));
    const c = lerpV(loose, pair, pairUp);
    ch.pose(c, lerp([1.25, 0.35, 2.1, 2.9][i], Math.PI / 2, pairUp), { copied: 0, wob: 0.015, opacity: zyg ? 0 : (mum ? 1 : enter) });
    ch.visible(!zyg && (mum || enter > 0.05));
  });
  // ball of cells
  F6.cells.visible = zyg;
  if (zyg) {
    const pts = cellPositions(G), g = Math.floor(G), f = G - g, r = lerp(cellR(g), cellR(Math.min(5, g + 1)), g >= 5 ? 0 : ease(f));
    F6.cells.count = pts.length;
    pts.forEach((p, i) => {
      const wob = 1 + 0.03 * Math.sin(time * 1.3 + i);
      _mtx.compose(p, _q, _sv.setScalar(r * 0.98 * wob)); F6.cells.setMatrixAt(i, _mtx);
      const type = TYPE_COL[(Math.atan2(p.y, p.z) + Math.PI) / TAU * 4 | 0 % 4] || TYPE_COL[0];
      _c.copy(COL.cell).lerp(type, diff * 0.85); F6.cells.setColorAt(i, _c);
    });
    F6.cells.instanceMatrix.needsUpdate = true; if (F6.cells.instanceColor) F6.cells.instanceColor.needsUpdate = true;
  }
  return { cells: zyg ? Math.min(32, 2 ** Math.floor(G + 0.5)) : 1, G };
}
TABS.fertilisation = {
  group: g6,
  steps: [
    { title: 'Two gametes', dur: 5.6, cam: camAt([-1.6, 0, 0], 13, 10, 0),
      text: 'A <b>sperm</b> swims to an <b>egg</b>. Each gamete has a <b>single set</b> of chromosomes: 23 in humans (2 in this model).',
      labels: () => [
        { text: `${M_}Egg: 23 chromosomes${_E}`, at: V3(1.2, 2.5, 0), dx: 60, dy: -40 },
        { text: `${D_}Sperm: 23 chromosomes${_E}`, at: () => F6.sperm.position.clone(), dx: -40, dy: -70 }] },
    { title: 'Fertilisation', dur: 5.2, cam: camAt([0.6, 0, 0], 8.5, 10, 0),
      text: 'The sperm enters and the two nuclei <b>join</b>. The full number of chromosomes is <b>restored</b>: 23 + 23 = <b>46</b>, in 23 pairs.',
      labels: () => [{ text: 'Chromosomes pair up', at: V3(1.2, 0.5, 0), dx: 110, dy: -70, when: () => S.t > 4.2 }] },
    { title: 'The new cell divides by mitosis', dur: 7.6, cam: camAt([1.2, 0, 0], 10, 12, 10),
      text: 'The fertilised egg divides by <b>mitosis</b>: 1 → 2 → 4 → 8 cells. Mitosis makes <b>identical</b> cells, so every cell has the same <b>46 chromosomes</b>.',
      labels: () => [{ text: 'Each cell: the same 46 chromosomes', at: V3(1.2, 1.1, 0.8), dx: 120, dy: -60, when: () => S.t > 2.5 }] },
    { title: 'The number of cells increases', dur: 5.2, cam: camAt([1.2, 0, 0], 10, 12, 10),
      text: 'Mitosis carries on, so the <b>number of cells increases</b>. The embryo becomes a ball of cells, and then it keeps growing.',
      labels: () => [] },
    { title: 'Cells differentiate', dur: 4, cam: camAt([1.2, 0, 0], 10, 20, 35),
      text: 'As the embryo develops, cells <b>differentiate</b>: they become <b>specialised</b> to do different jobs, such as nerve, muscle and skin cells.',
      labels: () => [{ text: 'Cells become specialised', at: V3(1.2, 1.9, 0.6), dx: 120, dy: -60, when: () => S.t > 2 }] },
  ],
  frame(t) {
    const i = S.step.fertilisation, r = fertState(i, t);
    const chrom = i === 0 ? '23 in each gamete' : i === 1 ? (t > 3.4 ? '46' : '23 + 23') : '46';
    $('#fCells').textContent = i === 0 ? '2 gametes' : r.cells; $('#fChrom').textContent = chrom;
    setHud(['Gametes', 'Fertilisation', 'Mitosis', 'Embryo', 'Differentiation'][i], i === 0 ? '23 + 23' : i === 1 ? (t > 3.4 ? '46 chromosomes' : '23 + 23') : `${r.cells} cell${r.cells > 1 ? 's' : ''} · 46 each`,
      i < 2 ? 'Fertilisation restores the full number' : 'Mitosis copies all 46 into every cell');
  },
};

/* ================================================================== */
/* Quick questions                                                      */
/* ================================================================== */
const QUIZ = {
  chromosomes: [
    ['What happens to the genetic information before a cell divides?', ['It is copied', 'It is halved', 'It is destroyed'], 0, 'Each chromosome is copied, so there are two identical copies joined together.'],
    ['Why can we only see chromosomes clearly when a cell is dividing?', ['They are made then', 'They coil up and become short and thick', 'They leave the nucleus'], 1, 'Most of the time they are long, thin threads; they coil up before the cell divides.'],
    ['How many chromosomes are in a human body cell?', ['23', '46', '92'], 1, '23 pairs: 46 chromosomes. One of each pair came from each parent.'],
  ],
  karyotype: [
    ['How many chromosomes are in a human egg cell?', ['23', '46', '22'], 0, 'Gametes have a single set: one of each of the 23 kinds.'],
    ['In each pair of chromosomes in a body cell…', ['both came from the mother', 'one came from each parent', 'both came from the father'], 1, 'One came from the egg and one from the sperm.'],
    ['Which pair of sex chromosomes does a male have?', ['XX', 'XY', 'YY'], 1, 'Males are XY; females are XX.'],
  ],
  meiosis: [
    ['Where does meiosis happen in humans?', ['In all body cells', 'In the testes and ovaries', 'In the brain'], 1, 'Cells in the reproductive organs divide by meiosis to form gametes.'],
    ['How many times does the cell divide in meiosis?', ['Once', 'Twice', 'Four times'], 1, 'It divides twice, making four gametes.'],
    ['A cell with 46 chromosomes divides by meiosis. Each gamete has…', ['46 chromosomes', '23 chromosomes', '92 chromosomes'], 1, 'Meiosis halves the number: each gamete has a single set of 23.'],
  ],
  assortment: [
    ['Independent assortment means that…', ['each pair lines up either way round, at random', 'chromosomes swap sections', 'gametes are identical'], 0, 'Each pair lines up independently, so gametes get different mixes of chromosomes.'],
    ['How many kinds of gamete can a cell with 3 pairs make by independent assortment?', ['3', '6', '8'], 2, '2 × 2 × 2 = 8.'],
    ['Why does independent assortment cause variation?', ['It makes new genes', 'Each gamete gets a different mix of the mother\'s and father\'s chromosomes', 'It doubles the chromosome number'], 1, 'Different mixes mean genetically different gametes, so offspring vary.'],
  ],
  crossing: [
    ['During crossing over…', ['whole chromosomes swap cells', 'partner chromosomes swap sections', 'chromosomes are copied'], 1, 'Chromatids of a pair break and swap sections, mixing the alleles.'],
    ['A chromosome has alleles A B C, its partner has a b c. After crossing over near the end, a gamete could be…', ['A B c', 'A A B', 'A b B'], 0, 'The section near the end swaps, so C and c change places.'],
    ['Why does crossing over increase variation?', ['It makes new combinations of alleles', 'It adds more chromosomes', 'It stops mutations'], 0, 'Gametes can carry combinations of alleles that neither parent\'s chromosome had.'],
  ],
  fertilisation: [
    ['What does fertilisation restore?', ['The single set of chromosomes', 'The full number of chromosomes', 'The cell membrane'], 1, '23 + 23 = 46: the full number, in 23 pairs.'],
    ['After fertilisation, the new cell divides by…', ['meiosis', 'mitosis', 'fertilisation'], 1, 'Mitosis makes identical cells, so the number of cells increases.'],
    ['What happens as the embryo develops?', ['Cells differentiate', 'Cells lose chromosomes', 'Cells divide by meiosis'], 0, 'Cells become specialised to do different jobs.'],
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
  renderSteps();
  camGo(curStep().cam, true);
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
$$('[data-speed]').forEach(b => b.addEventListener('click', () => {
  S.speed = +b.dataset.speed; $$('[data-speed]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
}));
function setPaused(p) {
  S.paused = p;
  $('#pauseBtn').innerHTML = p
    ? '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 5v14l12-7z"/></svg>'
    : '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>';
  $('#pauseBtn').setAttribute('aria-label', p ? 'Play' : 'Pause');
}
const replay = () => { S.t = 0; if (S.tab === 'assortment') { const st = curStep(); if (st.preset) TABS.assortment.applyStep(st); } };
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
$$('[data-opt="labels"]').forEach(b => b.addEventListener('click', () => {
  OPT.labels = !OPT.labels; $$('[data-opt="labels"]').forEach(x => x.setAttribute('aria-checked', String(OPT.labels)));
}));
$('#themeBtn').addEventListener('click', () => {
  const dark = !document.documentElement.classList.contains('dark');
  document.documentElement.classList.toggle('dark', dark);
  try { localStorage.setItem('tsf_theme', dark ? 'dark' : 'light'); } catch { }
  readTheme(); themeColours();
});

function resize() {
  W = stage.clientWidth; H = stage.clientHeight; if (!W || !H) return;
  renderer.setSize(W, H, false);
  camera.aspect = W / H; fitView();
}
new ResizeObserver(resize).observe(stage);
new ResizeObserver(() => fitView()).observe($('#cap'));

let last = performance.now();
function loop(now) {
  const rdt = Math.min(0.05, (now - last) / 1000); last = now;
  const dt = S.paused ? 0 : rdt * S.speed;
  S.time += dt; S.t += dt;
  const st = curStep();
  TABS[S.tab].frame(Math.min(S.t, st.dur), dt);
  updateCam(rdt);
  renderer.render(scene, camera);
  drawLabels();
  requestAnimationFrame(loop);
}

buildStepLists();
resize();
const start = (location.hash || '').slice(1);
switchTab(TABS[start] ? start : 'chromosomes');
requestAnimationFrame(loop);

// For automated checks only
window.__me = { S, K, A4, X5, camera, goStep, switchTab, setFocus, setPaused };
