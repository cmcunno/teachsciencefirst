// Blood Vessels & Tissue Fluid (A-level Biology, mass transport in animals)
// Tab 1 uses three.js (stored in ./vendor). Tabs 2–4 are drawn on a 2D canvas.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const ease = t => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const TAU = Math.PI * 2;
const rand = (a, b) => a + Math.random() * (b - a);

/* ================================================================== */
/* Shared state, theme and drawing helpers                              */
/* ================================================================== */
const S = { tab: 'structure', speed: 1, paused: false, step: { structure: 0, pressure: 0, beds: 0, fluid: 0 }, time: 0 };
const stage = $('#stage'), glCanvas = $('#gl'), c2 = $('#c2'), ctx = c2.getContext('2d');
const labelsEl = $('#labels'), leaders = $('#leaders');
let W = 1, H = 1, DPR = 1;

const CSS = {};
const THEME_KEYS = ['page', 'surface', 'sunken', 'ink', 'muted', 'faint', 'line', 'line-strong', 'accent', 'accent-soft', 'good', 'bad',
  'stage', 'stage-grid', 'blood', 'plasma', 'endo', 'elastic', 'muscle', 'collagen', 'cell', 'cell-edge', 'nucleus', 'fluid',
  'water', 'solute', 'protein', 'waste', 'lymph', 'oxygen'];
function readTheme() {
  const cs = getComputedStyle(document.documentElement);
  for (const k of THEME_KEYS) CSS[k] = cs.getPropertyValue('--' + k).trim();
}
readTheme();
function hexRgb(hex) {
  let h = hex.replace('#', ''); if (h.length === 3) h = h.split('').map(c => c + c).join('');
  const n = parseInt(h, 16); return [n >> 16 & 255, n >> 8 & 255, n & 255];
}
const rgba = (key, a) => { const [r, g, b] = hexRgb(CSS[key] || key); return `rgba(${r},${g},${b},${a})`; };
function mix(k1, k2, t) {
  const a = hexRgb(CSS[k1] || k1), b = hexRgb(CSS[k2] || k2);
  return `rgb(${a.map((v, i) => Math.round(lerp(v, b[i], t))).join(',')})`;
}
const FONT = '"Plus Jakarta Sans", system-ui, -apple-system, "Segoe UI", sans-serif';
function txt(s, x, y, { size = 13, weight = 600, color = 'ink', align = 'left', base = 'middle', alpha = 1 } = {}) {
  ctx.save(); ctx.globalAlpha *= alpha;
  ctx.font = `${weight} ${size}px ${FONT}`; ctx.fillStyle = CSS[color] || color; ctx.textAlign = align; ctx.textBaseline = base;
  ctx.fillText(s, x, y); ctx.restore();
}
function rr(x, y, w, h, r) { ctx.beginPath(); ctx.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2)); }
// A label "pill" like the HTML ones
function pill(s, x, y, { size = 12.5, hi = false, align = 'center', alpha = 1, color } = {}) {
  ctx.save(); ctx.globalAlpha *= alpha;
  ctx.font = `600 ${size}px ${FONT}`;
  const w = ctx.measureText(s).width + 16, h = size + 10;
  let x0 = align === 'center' ? x - w / 2 : align === 'right' ? x - w : x;
  x0 = clamp(x0, 4, W - w - 4);
  rr(x0, y - h / 2, w, h, h / 2);
  ctx.fillStyle = hi ? CSS.ink : color ? CSS[color] : CSS.surface; ctx.fill();
  if (!hi && !color) { ctx.strokeStyle = CSS.line; ctx.lineWidth = 1; ctx.stroke(); }
  ctx.fillStyle = hi ? CSS.page : color ? '#fff' : CSS.ink; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.fillText(s, x0 + 8, y + 0.5);
  ctx.restore();
  return { x: x0, w, h };
}
function arrow(x1, y1, x2, y2, color, width = 2, head = 7, alpha = 1) {
  const a = Math.atan2(y2 - y1, x2 - x1), L = Math.hypot(x2 - x1, y2 - y1);
  if (L < 2) return;
  const hd = Math.min(head, L * 0.6);
  ctx.save(); ctx.globalAlpha *= alpha; ctx.strokeStyle = ctx.fillStyle = CSS[color] || color; ctx.lineWidth = width; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2 - Math.cos(a) * hd * 0.8, y2 - Math.sin(a) * hd * 0.8); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x2, y2);
  ctx.lineTo(x2 - Math.cos(a - 0.45) * hd, y2 - Math.sin(a - 0.45) * hd);
  ctx.lineTo(x2 - Math.cos(a + 0.45) * hd, y2 - Math.sin(a + 0.45) * hd); ctx.closePath(); ctx.fill();
  ctx.restore();
}
function leader(x1, y1, x2, y2, alpha = 1) {
  ctx.save(); ctx.globalAlpha *= alpha; ctx.strokeStyle = CSS.faint; ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  ctx.fillStyle = CSS.ink; ctx.beginPath(); ctx.arc(x1, y1, 2.6, 0, TAU); ctx.fill(); ctx.restore();
}
function rbc2d(x, y, r, angle = 0, alpha = 1) {
  ctx.save(); ctx.globalAlpha *= alpha; ctx.translate(x, y); ctx.rotate(angle);
  ctx.fillStyle = CSS.blood; ctx.beginPath(); ctx.ellipse(0, 0, r, r * 0.72, 0, 0, TAU); ctx.fill();
  ctx.fillStyle = 'rgba(0,0,0,0.16)'; ctx.beginPath(); ctx.ellipse(0, 0, r * 0.45, r * 0.3, 0, 0, TAU); ctx.fill();
  ctx.restore();
}
function dot(x, y, r, color, alpha = 1) {
  ctx.save(); ctx.globalAlpha *= alpha; ctx.fillStyle = CSS[color] || color; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill(); ctx.restore();
}
// Free space for drawing: below the tools, above the caption card
function drawArea() {
  const capEl = $('#cap'), capH = capEl.offsetHeight;
  const top = W < 600 ? 52 : 58, bottom = H - capH - (W < 900 ? 18 : 30);
  return { x: W < 600 ? 10 : 22, y: top, w: W - (W < 600 ? 20 : 44), h: Math.max(120, bottom - top) };
}
// Axes for a small chart
function axes(b, { yMax, yStep, yLabel, xLabels, title, rightLabel }) {
  ctx.save();
  ctx.strokeStyle = CSS.line; ctx.lineWidth = 1;
  for (let v = 0; v <= yMax + 1e-6; v += yStep) {
    const y = b.y + b.h - v / yMax * b.h;
    ctx.beginPath(); ctx.moveTo(b.x, y); ctx.lineTo(b.x + b.w, y); ctx.stroke();
    txt(String(Math.round(v * 10) / 10), b.x - 6, y, { size: 11, weight: 500, color: 'faint', align: 'right' });
  }
  ctx.strokeStyle = CSS['line-strong']; ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(b.x, b.y + b.h); ctx.lineTo(b.x + b.w, b.y + b.h); ctx.stroke();
  if (title) txt(title, b.x, b.y - 12, { size: 12.5, weight: 700, color: 'muted' });
  if (yLabel) txt(yLabel, b.x - 6, b.y - 12, { size: 11, weight: 500, color: 'faint', align: 'right' });
  if (rightLabel) txt(rightLabel, b.x + b.w, b.y - 12, { size: 11.5, weight: 600, color: 'faint', align: 'right' });
  if (xLabels) {
    const tight = xLabels.length > 2 && b.w / xLabels.length < 82;
    xLabels.forEach(([s, x], i) => txt(s, x, b.y + b.h + 12 + (tight && i % 2 ? 13 : 0), { size: 11.5, weight: 500, color: 'muted', align: 'center' }));
  }
  ctx.restore();
}

/* ================================================================== */
/* Step player                                                         */
/* ================================================================== */
const TABS = {};
function curStep() { return TABS[S.tab].steps[S.step[S.tab]]; }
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
  T.applyStep?.(st, i);
}
function goStep(i) {
  const n = TABS[S.tab].steps.length;
  S.step[S.tab] = (i + n) % n;
  renderSteps();
}
$('#prevBtn').addEventListener('click', () => goStep(S.step[S.tab] - 1));
$('#nextBtn').addEventListener('click', () => goStep(S.step[S.tab] + 1));
$('#dots').addEventListener('click', e => { const b = e.target.closest('[data-go]'); if (b) goStep(+b.dataset.go); });
$('#capMin').addEventListener('click', () => {
  const min = $('#cap').classList.toggle('min');
  $('#capMin').textContent = min ? 'Show' : 'Hide';
  $('#capMin').setAttribute('aria-expanded', String(!min));
});
function buildStepLists() {
  for (const [key, T] of Object.entries(TABS)) {
    const ol = $(`[data-steps="${key}"]`);
    ol.innerHTML = T.steps.map((s, k) => `<li><button data-go="${k}">${s.title}</button></li>`).join('');
    ol.addEventListener('click', e => { const b = e.target.closest('[data-go]'); if (b) goStep(+b.dataset.go); });
  }
}

/* ================================================================== */
/* TAB 1 — Vessel structure (three.js)                                  */
/* ================================================================== */
const renderer = new THREE.WebGLRenderer({ canvas: glCanvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 100);
const controls = new OrbitControls(camera, glCanvas);
controls.enableDamping = true; controls.dampingFactor = 0.1; controls.enablePan = false;
controls.minDistance = 1.5; controls.maxDistance = 30;
scene.add(new THREE.HemisphereLight(0xffffff, 0x9a9088, 1.5));
const keyLight = new THREE.DirectionalLight(0xffffff, 2.1); keyLight.position.set(3, 8, 7); scene.add(keyLight);
const rimLight = new THREE.DirectionalLight(0xffffff, 0.6); rimLight.position.set(-6, 2, -5); scene.add(rimLight);

const LAYERS = {
  endo: { name: 'Endothelium', css: 'endo' },
  elastic: { name: 'Elastic layer', css: 'elastic' },
  muscle: { name: 'Smooth muscle', css: 'muscle' },
  collagen: { name: 'Collagen', css: 'collagen' },
};
const LAYER_ORDER = ['endo', 'elastic', 'muscle', 'collagen'];
const RBC_R = 0.13;
const VESSELS = [
  { key: 'artery', name: 'Artery', pos: [-2.35, 1.75], lumen: 0.5, layers: { endo: 0.05, elastic: 0.3, muscle: 0.27, collagen: 0.15 }, len: 3.6, n: 26, speed: 1.2, lumenLabel: 'Narrow lumen' },
  { key: 'arteriole', name: 'Arteriole', pos: [2.35, 1.75], lumen: 0.27, layers: { endo: 0.04, elastic: 0.05, muscle: 0.27, collagen: 0.07 }, len: 3.6, n: 10, speed: 0.9, lumenLabel: 'Lumen' },
  { key: 'capillary', name: 'Capillary', pos: [-2.35, -1.75], lumen: 0.16, layers: { endo: 0.035 }, len: 3.6, n: 5, speed: 0.32, lumenLabel: 'Red blood cells in single file' },
  { key: 'vein', name: 'Vein', pos: [2.35, -1.75], lumen: 0.9, layers: { endo: 0.04, elastic: 0.06, muscle: 0.1, collagen: 0.17 }, len: 3.6, n: 40, speed: 0.55, lumenLabel: 'Wide lumen' },
];

// A thick tube with a wedge cut away so the layers can be seen.
// The vessel runs along x; theta = 0 points up (+y), theta = 90° towards the viewer (+z).
// The wedge from 0° to 90° (top-front) is removed.
const CUT0 = Math.PI / 2, CUTL = Math.PI * 1.5;
function shellGeometry(len, x0 = 0, seg = 64, lseg = 1, c0 = CUT0, cl = CUTL) {
  const desc = [], index = [];
  function grid(nu, nv, f) {
    const base = desc.length;
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) desc.push(f(i / nu, j / nv));
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const a = base + j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1;
      index.push(a, c, b, b, c, d);
    }
  }
  const X = v => x0 + (v - 0.5) * len;
  grid(seg, lseg, (u, v) => [1, c0 + u * cl, X(v)]);    // outer surface
  grid(seg, lseg, (u, v) => [0, c0 + u * cl, X(v)]);    // inner surface
  for (const v of [0, 1]) grid(seg, 1, (u, w) => [w, c0 + u * cl, X(v)]);   // end rings
  for (const th of [c0, c0 + cl]) grid(1, lseg, (u, v) => [u, th, X(v)]); // cut faces
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(desc.length * 3), 3));
  geo.setIndex(index);
  geo.userData.desc = desc;
  return geo;
}
function setShell(geo, rIn, rOut, prof) {
  const p = geo.attributes.position.array, d = geo.userData.desc;
  for (let i = 0; i < d.length; i++) {
    const [s, th, x] = d[i], r = (rIn + (rOut - rIn) * s) * (prof ? prof(x) : 1);
    p[i * 3] = x; p[i * 3 + 1] = r * Math.cos(th); p[i * 3 + 2] = r * Math.sin(th);
  }
  geo.attributes.position.needsUpdate = true;
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
}
function rbcGeometry(R) {
  const pts = [], n = 16;
  for (let i = 0; i <= n; i++) {
    const rho = Math.sin(i / n * Math.PI / 2);
    pts.push(new THREE.Vector2(R * rho, R * Math.sqrt(Math.max(0, 1 - rho * rho)) * (0.1036 + 1.0013 * rho * rho - 0.5614 * rho ** 4) + 1e-4));
  }
  for (let i = n; i >= 0; i--) { const p = pts[i]; pts.push(new THREE.Vector2(p.x, -p.y)); }
  const g = new THREE.LatheGeometry(pts, 28);
  g.computeVertexNormals();
  return g;
}
const rbcGeo = rbcGeometry(RBC_R);
const rbcMat = new THREE.MeshStandardMaterial({ color: CSS.blood, roughness: 0.45 });
const valveMat = new THREE.MeshStandardMaterial({ color: 0xf6e4da, roughness: 0.5, side: THREE.DoubleSide, emissive: 0x000000 });
const cuspEdgeMat = new THREE.MeshStandardMaterial({ color: 0xc98a86, roughness: 0.5 });
const vesselRoot = new THREE.Group(); scene.add(vesselRoot);
// Skeletal (body) muscle around the vein, striped like the real tissue
const skTex = (() => {
  const c = document.createElement('canvas'); c.width = 256; c.height = 16; const g = c.getContext('2d');
  for (let x = 0; x < 256; x += 8) { g.fillStyle = x % 16 ? '#ffffff' : '#c9c9c9'; g.fillRect(x, 0, 8, 16); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 1); t.colorSpace = THREE.SRGBColorSpace; return t;
})();
const skMat = new THREE.MeshStandardMaterial({ color: CSS.muscle, map: skTex, roughness: 0.7 });
const VEIN = { XU: -1.15, XD: 0.95, C: -0.1, HW: 0.85, period: 4.4, sq: 0 };
const VBY_LUMEN_VEIN = 0.9;
const veinProfile = x => { const d = (x - VEIN.C) / VEIN.HW; return Math.abs(d) < 1 ? 1 - 0.36 * VEIN.sq * Math.cos(Math.PI / 2 * d) ** 2 : 1; };

function buildVessel(v) {
  v.group = new THREE.Group(); v.group.position.set(v.pos[0], v.pos[1], 0); vesselRoot.add(v.group);
  v.parts = [];   // {layer, mesh, rIn0, rOut0}
  let r = v.lumen;
  for (const key of LAYER_ORDER) {
    const t = v.layers[key]; if (!t) continue;
    const mat = new THREE.MeshStandardMaterial({ color: CSS[LAYERS[key].css], roughness: key === 'collagen' ? 0.85 : 0.6, side: THREE.DoubleSide });
    mat.userData.css = LAYERS[key].css;
    if (v.key === 'capillary') {
      // Endothelial cells with small gaps between them
      const cells = 5, gap = 0.05, cl = (v.len - gap * (cells - 1)) / cells;
      for (let k = 0; k < cells; k++) {
        const geo = shellGeometry(cl, -v.len / 2 + cl / 2 + k * (cl + gap));
        const mesh = new THREE.Mesh(geo, mat); v.group.add(mesh);
        v.parts.push({ layer: key, mesh, rIn0: r, rOut0: r + t });
      }
    } else {
      // the vein is cut in half lengthways, like a textbook section, so both valve pockets show
      const geo = v.key === 'vein' ? shellGeometry(v.len, 0, 48, 48, Math.PI, Math.PI) : shellGeometry(v.len, 0, 64, 1);
      const mesh = new THREE.Mesh(geo, mat); v.group.add(mesh);
      v.parts.push({ layer: key, mesh, rIn0: r, rOut0: r + t });
    }
    r += t;
  }
  v.outer = r;
  setVesselScale(v, 1);
  // Red blood cells
  v.rbcs = new THREE.InstancedMesh(rbcGeo, rbcMat, v.n); v.rbcs.frustumCulled = false; v.group.add(v.rbcs);
  v.cells = Array.from({ length: v.n }, (_, i) => ({
    x: v.key === 'capillary' ? -v.len / 2 + (i + 0.5) * v.len / v.n : rand(-v.len / 2, v.len / 2),
    rho: v.key === 'capillary' ? 0 : Math.sqrt(Math.random()), ang: rand(0, TAU),
    q: new THREE.Quaternion().setFromEuler(new THREE.Euler(rand(0, TAU), rand(0, TAU), rand(0, TAU))),
    spin: new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize(), w: rand(0.4, 1.4),
  }));
  // Vein: two semilunar valves (each with two cusps) and skeletal muscle on the outside
  if (v.key === 'vein') {
    v.valves = [VEIN.XU, VEIN.XD].map(x0 => ({
      x0, open: 1, fill: 0,
      cusps: [1, -1].map(sgn => {
        const geo = cuspGeometry(); v.group.add(new THREE.Mesh(geo, valveMat));
        const edge = new THREE.Mesh(new THREE.BufferGeometry(), cuspEdgeMat); v.group.add(edge);
        return { geo, sgn, edge };
      }),
    }));
    v.valves.forEach(updateValve);
    v.skm = [0, 1].map(k => { const m = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 24), skMat); v.group.add(m); return m; });
    v.cells.forEach(c => { c.rho0 = c.rho; c.jit = Math.random(); });
    // red cells that settle into each cusp's pocket when blood flows back
    v.pocket = new THREE.InstancedMesh(rbcGeo, rbcMat, POCKET_N * 4); v.pocket.frustumCulled = false; v.group.add(v.pocket);
    v.pocketQ = Array.from({ length: POCKET_N * 4 }, () => new THREE.Quaternion().setFromEuler(new THREE.Euler(rand(0, TAU), rand(0, TAU), rand(0, TAU))));
  }
}
// One cusp of a semilunar (pocket) valve. Its base is attached to the wall in a crescent;
// its free edge reaches across the lumen. Open: the cusp lies flat against the wall.
// Closed: the free edges meet in the middle and the cusp bellies out into a cup (the pocket).
const CUSP_U = 28, CUSP_T = 12, POCKET_N = 7;
function cuspGeometry() {
  const geo = new THREE.BufferGeometry(), idx = [];
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array((CUSP_U + 1) * (CUSP_T + 1) * 3), 3));
  for (let j = 0; j < CUSP_T; j++) for (let i = 0; i < CUSP_U; i++) {
    const a = j * (CUSP_U + 1) + i, b = a + 1, c = a + CUSP_U + 1, d = c + 1; idx.push(a, c, b, b, c, d);
  }
  geo.setIndex(idx);
  return geo;
}
const _edgePts = Array.from({ length: CUSP_T + 1 }, () => new THREE.Vector3());
function updateValve(V) {
  // Only the back half of each cusp is drawn (phi -90..0), matching the cut-away wall,
  // so the cusp is seen in section as a half-moon with its pocket behind it.
  const R = VBY_LUMEN_VEIN * 0.985, o = V.open, f = V.fill;
  for (const C of V.cusps) {
    const { geo, sgn, edge } = C, p = geo.attributes.position.array;
    const sec = C.sec || (C.sec = new Float32Array((CUSP_T + 1) * 2));
    for (let j = 0; j <= CUSP_T; j++) for (let i = 0; i <= CUSP_U; i++) {
      const phi = -Math.PI / 2 + Math.PI / 2 * i / CUSP_U, t = j / CUSP_T, cp = Math.cos(phi), sp = Math.sin(phi);
      const ax = V.x0 - 0.55 * R * cp, ay = R * cp, az = R * sp;                        // attached edge (crescent)
      const fx = V.x0 + 0.25 * R + 0.45 * R * o, fy = (0.03 + 0.8 * o) * R * cp, fz = R * sp; // free edge
      const belly = Math.sin(Math.PI * t) * cp * (1 - 0.8 * o);
      const x = lerp(ax, fx, t) - 0.3 * R * belly * (0.4 + 0.6 * f);
      const y = lerp(ay, fy, t) - 0.2 * R * belly * f;
      const k = (j * (CUSP_U + 1) + i) * 3;
      p[k] = x; p[k + 1] = sgn * y; p[k + 2] = lerp(az, fz, t) * (1 - 0.04 * belly);
      if (i === CUSP_U) { _edgePts[j].set(x, sgn * y, 0); sec[j * 2] = x; sec[j * 2 + 1] = sgn * y; }
    }
    geo.attributes.position.needsUpdate = true; geo.computeVertexNormals(); geo.computeBoundingSphere();
    edge.geometry.dispose();
    edge.geometry = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(_edgePts), 24, 0.04, 8, false);
  }
}
function setVesselScale(v, ls, prof) {
  // ls scales the lumen; each layer keeps the same cross-sectional area, so a stretched wall gets thinner
  // and a contracted muscle layer gets thicker.
  let r = v.lumen * ls; const done = {};
  for (const p of v.parts) {
    if (!done[p.layer]) { const out = Math.sqrt(r * r + p.rOut0 ** 2 - p.rIn0 ** 2); done[p.layer] = [r, out]; r = out; }
    [p._in, p._out] = done[p.layer];
    setShell(p.mesh.geometry, p._in, p._out, prof);
  }
  v.curLumen = v.lumen * ls; v.curOuter = r;
}
VESSELS.forEach(buildVessel);
const VBY = Object.fromEntries(VESSELS.map(v => [v.key, v]));

// HTML labels with leader lines
const L3 = { names: [], layers: [] };
function mkLabel(cls, html) { const el = document.createElement('div'); el.className = 'label ' + cls; el.innerHTML = html; labelsEl.appendChild(el); return el; }
VESSELS.forEach(v => L3.names.push({ v, el: mkLabel('name', v.name) }));
const layerLabels = LAYER_ORDER.map(k => ({ key: k, el: mkLabel('', `<span class="sw" style="background:var(--${LAYERS[k].css})"></span>${LAYERS[k].name}`) }));
const lumenLabel = mkLabel('', 'Lumen');
const valveLabel = mkLabel('', 'Valve');
const valveLabel2 = mkLabel('', 'Valve');
const muscleLabel = mkLabel('', '<span class="sw" style="background:var(--muscle)"></span>Skeletal muscle');
const gapLabel = mkLabel('', 'Gap between cells');

const ST = { view: 'all', hi: [], anim: null, labels: true, flow: true, phase: 0, constrict: 1, valveOpen: 1, cam: null };
const _v = new THREE.Vector3();
function project(p) { _v.copy(p).project(camera); return { x: (_v.x + 1) / 2 * W, y: (1 - _v.y) / 2 * H, behind: _v.z > 1 }; }

function frameCamera(instant = false) {
  const fov = THREE.MathUtils.degToRad(camera.fov / 2), tan = Math.tan(fov), aspect = W / H;
  const capF = clamp(($('#cap').offsetHeight + 24) / H, 0, 0.45), topF = 50 / H;
  let center, bw, bh, dir;
  if (ST.view === 'all') { center = new THREE.Vector3(0, 0.05, 0); bw = 9.6; bh = 7.6; dir = new THREE.Vector3(-0.28, 0.36, 1); }
  else {
    const v = VBY[ST.view];
    center = new THREE.Vector3(v.pos[0], v.pos[1] + 0.25, 0);
    const wide = v.key === 'capillary' ? 2.6 : v.len + 0.6;
    bw = wide; bh = 2 * v.outer + 1.6; dir = new THREE.Vector3(-0.32, 0.42, 1);
    if (v.key === 'capillary') bh = 1.7;
    if (v.key === 'vein') { bh = 2 * v.outer + 2.6; center.y -= 0.45; }
  }
  dir.normalize();
  const avail = 1 - capF - topF;
  const d = Math.max(bh / (2 * tan * avail), bw / (2 * tan * aspect)) * 1.04;
  const target = center.clone().add(new THREE.Vector3(0, -(capF - topF) * d * tan, 0));
  const pos = target.clone().addScaledVector(dir, d);
  if (instant) { camera.position.copy(pos); controls.target.copy(target); ST.cam = null; }
  else ST.cam = { fp: camera.position.clone(), ft: controls.target.clone(), tp: pos, tt: target, t: 0 };
}
function setStructView(view) {
  ST.view = view;
  VESSELS.forEach(v => v.group.visible = view === 'all' || v.key === view);
  $$('#vesselPick [data-vessel]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.vessel === view)));
  frameCamera();
}
$('#vesselPick').addEventListener('click', e => { const b = e.target.closest('[data-vessel]'); if (b) { ST.hi = []; ST.anim = null; setStructView(b.dataset.vessel); } });

// Heartbeat shape: quick stretch in systole, slower recoil in diastole
function beat(ph) {
  const b = 0.18, ts = 0.32;
  if (ph < ts) return b + (1 - b) * Math.sin(Math.PI / 2 * ph / ts);
  const k = 3.2, e1 = Math.exp(-k * (1 - ts));
  return b + (1 - b) * (Math.exp(-k * (ph - ts)) - e1) / (1 - e1);
}
const _q = new THREE.Quaternion(), _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _ax = new THREE.Vector3();
// Red cells in the vein follow the muscle-pump cycle
// Pocket cells: as a valve's fill rises they drift back from downstream and settle in the cup
// between the cusp and the wall, then wash out again when the valve opens.
const POCKET_SPOTS = Array.from({ length: POCKET_N }, (_, k) => ({ t: 0.18 + 0.68 * k / (POCKET_N - 1), s: k % 2 ? 0.62 : 0.34, z: -(0.1 + 0.16 * ((k * 3) % 4) / 3) }));
function updatePocketCells(v) {
  const R = VBY_LUMEN_VEIN; let n = 0;
  for (const V of v.valves) for (const C of V.cusps) {
    const wallY = Math.sign(C.sec[1]) * R * 0.93;
    POCKET_SPOTS.forEach((sp, k) => {
      const f = smooth(k / POCKET_N * 0.6, k / POCKET_N * 0.6 + 0.4, V.fill);   // fill in one by one
      const jf = Math.min(CUSP_T - 1, Math.floor(sp.t * CUSP_T)), ft = sp.t * CUSP_T - jf;
      const cx = lerp(C.sec[jf * 2], C.sec[jf * 2 + 2], ft), cy = lerp(C.sec[jf * 2 + 1], C.sec[jf * 2 + 3], ft);
      const tx = cx, ty = lerp(cy, wallY, sp.s);
      _p.set(lerp(V.x0 + 1.0 * R, tx, f), lerp(ty * 0.6, ty, f), sp.z);
      _s.setScalar(f > 0.02 ? 0.55 + 0.45 * f : 0);
      _m.compose(_p, v.pocketQ[n], _s); v.pocket.setMatrixAt(n++, _m);
    });
  }
  v.pocket.instanceMatrix.needsUpdate = true;
}
function updateVeinCells(v, dt) {
  const half = v.len / 2, { XU, XD } = VEIN, ph = VEIN.phase, R = VBY_LUMEN_VEIN;
  v.cells.forEach((c, i) => {
    let sp;
    const region = c.x < XU ? 'U' : c.x < XD ? 'M' : 'D';
    if (ph === 'squeeze') sp = region === 'U' ? 0 : region === 'M' ? 1.15 * VEIN.sq + 0.2 : 0.9;
    else if (ph === 'relax') sp = region === 'U' ? 0.85 : region === 'M' ? 0.5 : 0.08;
    else sp = 0.35;
    let nx = c.x + sp * dt;
    // closed valves block the way
    if (ph === 'squeeze' && region === 'U') nx = Math.min(nx, XU - 0.6 * R);
    if (ph === 'relax' && region === 'M') nx = Math.min(nx, XD - 0.6 * R);
    c.x = nx;
    if (c.x > half) c.x -= v.len; if (c.x < -half) c.x += v.len;
    const room = Math.max(0, v.curLumen * veinProfile(c.x) - RBC_R * 0.75), r = c.rho * room;
    _p.set(c.x, Math.cos(c.ang) * r, Math.sin(c.ang) * r);
    if (Math.abs(sp) > 0) { _q.setFromAxisAngle(c.spin, c.w * dt); c.q.premultiply(_q); }
    const edge = smooth(half, half - 0.18, Math.abs(c.x));
    _s.setScalar(edge); _m.compose(_p, c.q, _s); v.rbcs.setMatrixAt(i, _m);
  });
  v.rbcs.instanceMatrix.needsUpdate = true;
  updatePocketCells(v);
}
const Q_FACE_FLOW = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(1, 0, 0));

TABS.structure = {
  steps: [
    { title: 'Four types of blood vessel', view: 'all', hi: [], text: '<b>Arteries</b> carry blood away from the heart and branch into <b>arterioles</b>. These lead into <b>capillaries</b>, which join up and drain into <b>veins</b> that carry blood back to the heart. Each wall is built for its job.' },
    { title: 'Artery: the layers', view: 'artery', hi: ['endo', 'elastic', 'muscle', 'collagen'], text: 'An artery has a <b>thick wall</b> and a <b>narrow lumen</b>. From the inside out: a smooth <b>endothelium</b>, a thick <b>elastic layer</b>, a thick <b>muscle layer</b> and a tough outer layer of <b>collagen</b>.' },
    { title: 'Artery: the elastic layer', view: 'artery', hi: ['elastic'], anim: 'pulse', text: 'Each heartbeat forces blood in at high pressure. The <b>elastic layer stretches</b>, then <b>recoils</b> between beats. This keeps blood moving and <b>evens out the pressure</b> (see tab 2).' },
    { title: 'Artery: lining and outer layer', view: 'artery', hi: ['endo', 'collagen'], text: 'The <b>endothelium</b> is smooth, which reduces friction, and folded so it can unfold when the artery stretches. <b>Collagen</b> in the outer layer is tough, so the wall does not burst under high pressure.' },
    { title: 'Arteriole: the muscle layer', view: 'arteriole', hi: ['muscle'], anim: 'constrict', text: 'Arterioles have <b>more muscle and less elastic tissue</b> than arteries. When the muscle <b>contracts</b>, the lumen narrows (vasoconstriction) and less blood flows into the capillaries. When it <b>relaxes</b>, more blood flows through.' },
    { title: 'Capillary: built for exchange', view: 'capillary', hi: ['endo'], anim: 'gaps', text: 'The wall is just <b>one layer of flattened endothelial cells</b>, so the diffusion distance is short. <b>Gaps between the cells</b> let fluid out to form tissue fluid. The lumen is so narrow that red blood cells pass in <b>single file</b>, close to the wall.' },
    { title: 'Vein: wide lumen and valves', view: 'vein', hi: ['valves'], anim: 'valves', text: 'Blood in veins is at <b>low pressure</b>, so the wall is thin with little elastic or muscle tissue, and the <b>lumen is wide</b>. <b>Semilunar valves</b> stop backflow: when pressure drops, blood <b>fills the pockets</b> of the cusps and pushes them shut.' },
    { title: 'Vein: the muscle pump', view: 'vein', hi: ['pump'], anim: 'valves', text: '<b>Skeletal muscles</b> around the vein contract and <b>squeeze</b> it. Blood is pushed <b>towards the heart</b> through the valve ahead, while the valve behind <b>closes</b>. When the muscles relax, the vein refills from below.' },
    { title: 'Compare all four', view: 'all', hi: [], text: 'Compare the <b>wall thickness</b>, the <b>size of the lumen</b> and the <b>layers</b>. Drag to turn the models, or use <b>Look closer</b> to zoom in on one vessel.' },
  ],
  applyStep(st) { ST.hi = st.hi; ST.anim = st.anim || null; setStructView(st.view); },
  enter() { glCanvas.style.visibility = 'visible'; c2.style.visibility = 'hidden'; labelsEl.style.display = ''; frameCamera(true); },
  exit() { glCanvas.style.visibility = 'hidden'; labelsEl.style.display = 'none'; },
  frame(dt, rdt) {
    // camera move
    if (ST.cam) {
      ST.cam.t = Math.min(1, ST.cam.t + rdt / 0.9); const e = ease(ST.cam.t);
      camera.position.lerpVectors(ST.cam.fp, ST.cam.tp, e); controls.target.lerpVectors(ST.cam.ft, ST.cam.tt, e);
      if (ST.cam.t >= 1) ST.cam = null;
    }
    ST.phase = (ST.phase + dt / 1.0) % 1;   // one heartbeat per second at 1× speed
    const pulse = beat(ST.phase);
    // Artery stretches with each beat (more obvious in the elastic step)
    const art = VBY.artery, amp = ST.anim === 'pulse' ? 0.13 : 0.04;
    setVesselScale(art, 1 + amp * (pulse - 0.5));
    // Arteriole muscle contracts and relaxes in its step
    const arl = VBY.arteriole;
    const target = ST.anim === 'constrict' ? 0.78 + 0.32 * (0.5 + 0.5 * Math.sin(S.time * 1.1)) : 1;
    ST.constrict = lerp(ST.constrict, target, Math.min(1, dt * 3));
    setVesselScale(arl, ST.constrict);
    // Vein: the muscle pump cycle (squeeze → relax and refill → rest)
    const vein = VBY.vein, vt = S.time % VEIN.period;
    VEIN.phase = vt < 1.6 ? 'squeeze' : vt < 3.0 ? 'relax' : 'rest';
    VEIN.backflow = vt >= 1.6 && vt < 2.4;
    const sqT = VEIN.phase === 'squeeze' && ST.view === 'vein' ? 1 : 0;
    VEIN.sq = lerp(VEIN.sq, sqT, Math.min(1, dt * 3.2));
    const [vU, vD] = vein.valves;
    const k = Math.min(1, dt * 6);
    vU.open = lerp(vU.open, VEIN.phase === 'squeeze' ? 0 : 1, k);
    vD.open = lerp(vD.open, VEIN.phase === 'relax' ? 0 : 1, k);
    vU.fill = lerp(vU.fill, VEIN.phase === 'squeeze' ? 1 : 0, k);
    vD.fill = lerp(vD.fill, VEIN.phase === 'relax' ? 1 : 0, k);
    if (vein.group.visible) {
      vein.valves.forEach(updateValve);
      setVesselScale(vein, 1, veinProfile);
      const outerC = vein.outer * veinProfile(VEIN.C);
      const rx = VEIN.HW * 1.05 * (1 - 0.1 * VEIN.sq), th = 0.3 * (1 + 0.5 * VEIN.sq);
      vein.skm[0].scale.set(rx, th, 0.62); vein.skm[0].position.set(VEIN.C, -(outerC + th * 0.92), 0);
      vein.skm[1].scale.set(rx, 0.62, th); vein.skm[1].position.set(VEIN.C, 0, -(outerC + th * 0.92));
      vein.skm.forEach(m => m.visible = ST.view === 'vein');
    }

    // Highlights: the layer(s) in this step glow gently, the rest fade a little
    const glow = 0.18 + 0.14 * Math.sin(S.time * 3.2);
    for (const v of VESSELS) for (const p of v.parts) {
      const m = p.mesh.material, base = CSS[m.userData.css];
      const on = !ST.hi.length || ST.hi.includes(p.layer) || ST.hi.includes('valves') || ST.hi.includes('pump');
      m.color.set(base); if (!on) m.color.lerp(new THREE.Color(CSS.stage), 0.55);
      m.emissive.set(ST.hi.includes(p.layer) && ST.hi.length < 4 ? base : 0x000000); m.emissiveIntensity = glow;
    }
    valveMat.emissive.set(ST.hi.includes('valves') ? 0xf6e4da : 0x000000); valveMat.emissiveIntensity = glow * 1.5;
    skMat.emissive.set(ST.hi.includes('pump') ? CSS.muscle : 0x000000); skMat.emissiveIntensity = glow * 1.4;

    // Red blood cells
    for (const v of VESSELS) {
      let sp = v.speed;
      if (v.key === 'artery') sp *= 0.35 + 1.3 * (ST.phase < 0.32 ? Math.sin(Math.PI * ST.phase / 0.32) : 0) + 0.35 * pulse;
      if (v.key === 'arteriole') sp *= ST.constrict ** 2;
      if (v.key === 'vein') { if (v.group.visible) updateVeinCells(v, ST.flow ? dt : 0); continue; }
      if (!ST.flow) sp = 0;
      const half = v.len / 2, room = Math.max(0, v.curLumen - RBC_R * 0.75);
      v.cells.forEach((c, i) => {
        c.x += sp * dt;
        if (c.x > half) c.x -= v.len; if (c.x < -half) c.x += v.len;
        const r = c.rho * room;
        _p.set(c.x, Math.cos(c.ang) * r, Math.sin(c.ang) * r);
        if (v.key === 'capillary') _q.copy(Q_FACE_FLOW);
        else { _q.setFromAxisAngle(c.spin, c.w * dt * (Math.abs(sp) > 0 ? 1 : 0)); c.q.premultiply(_q); _q.copy(c.q); }
        const edge = smooth(half, half - 0.18, Math.abs(c.x));
        _s.setScalar(edge * (v.key === 'capillary' ? 0.95 : 1));
        _m.compose(_p, _q, _s); v.rbcs.setMatrixAt(i, _m);
      });
      v.rbcs.instanceMatrix.needsUpdate = true;
    }
    controls.update();
    renderer.render(scene, camera);
    this.labels();
  },
  labels() {
    const lines = [];
    const showNames = ST.view === 'all' && ST.labels;
    for (const { v, el } of L3.names) {
      const p = project(new THREE.Vector3(v.pos[0], v.pos[1] - v.outer - 0.38, 0));
      el.style.display = showNames ? '' : 'none';
      el.style.left = p.x + 'px'; el.style.top = p.y + 'px';
    }
    const v = ST.view === 'all' ? null : VBY[ST.view];
    const layerOn = !!v && ST.labels;
    // layer labels: anchored on the cut face, set in a row above the vessel
    const present = v ? v.parts.filter((p, i, a) => a.findIndex(q => q.layer === p.layer) === i) : [];
    const span = v ? Math.min(v.len - 0.8, 2.4) : 0;
    let topY = Infinity;
    if (v) for (const p of present) topY = Math.min(topY, project(new THREE.Vector3(v.pos[0], v.pos[1] + v.curOuter + 0.05, 0)).y);
    layerLabels.forEach(L => {
      const idx = present.findIndex(p => p.layer === L.key);
      if (!layerOn || idx < 0) { L.el.style.display = 'none'; return; }
      const part = present[idx], n = present.length;
      const ax = v.pos[0] + (n === 1 ? -0.6 : -span / 2 + span * idx / (n - 1));
      const a = project(new THREE.Vector3(ax, v.pos[1] + (part._in + part._out) / 2, 0));
      const lx = a.x, ly = topY - 26 - (idx % 2) * 30;
      L.el.style.display = ''; L.el.style.left = lx + 'px'; L.el.style.top = ly + 'px';
      L.el.classList.toggle('hi', ST.hi.includes(L.key) && ST.hi.length < 4);
      lines.push([a.x, a.y, lx, ly + 10]);
    });
    if (layerOn && v.key !== 'vein') {
      const a = project(new THREE.Vector3(v.pos[0] + (v.key === 'capillary' ? 0.55 : v.len / 2 - 0.75), v.pos[1], 0));
      lumenLabel.textContent = v.lumenLabel; lumenLabel.style.display = '';
      const below = project(new THREE.Vector3(v.pos[0] + (v.key === 'capillary' ? 0.55 : v.len / 2 - 0.75), v.pos[1] - v.curOuter - 0.25, 0.4));
      lumenLabel.style.left = a.x + 'px'; lumenLabel.style.top = below.y + 8 + 'px';
      lines.push([a.x, a.y, a.x, below.y - 2]);
    } else lumenLabel.style.display = 'none';
    if (layerOn && v.key === 'vein') {
      const yb = v.pos[1] - v.outer - 0.78;
      const [vU, vD] = v.valves;
      const put = (el, text, ax, ay, lx, hi) => {
        const a = project(new THREE.Vector3(v.pos[0] + ax, v.pos[1] + ay, 0)), b = project(new THREE.Vector3(v.pos[0] + lx, yb, 0.3));
        el.style.display = ''; el.textContent = text; el.style.left = b.x + 'px'; el.style.top = b.y + 10 + 'px';
        el.classList.toggle('hi', hi); lines.push([a.x, a.y, b.x, b.y]);
      };
      put(valveLabel2, vU.open > 0.5 ? 'Valve open' : 'Valve shut', VEIN.XU, -v.lumen * 0.55, VEIN.XU - 0.55, ST.hi.includes('valves'));
      put(valveLabel, vD.open > 0.5 ? 'Valve open' : VEIN.backflow ? 'Blood fills the pockets: valve shuts' : 'Valve shut', VEIN.XD + 0.15, -v.lumen * 0.55, VEIN.XD + 0.75, ST.hi.includes('valves'));
      const mb = project(new THREE.Vector3(v.pos[0] + VEIN.C, v.pos[1] - v.outer * veinProfile(VEIN.C) - 0.5, 0.3));
      const ml = project(new THREE.Vector3(v.pos[0] + VEIN.C, yb, 0.3));
      muscleLabel.style.display = ''; muscleLabel.style.left = ml.x + 'px'; muscleLabel.style.top = ml.y + 44 + 'px';
      muscleLabel.innerHTML = `<span class="sw" style="background:var(--muscle)"></span>${VEIN.phase === 'squeeze' ? 'Skeletal muscle contracts' : 'Skeletal muscle relaxed'}`;
      muscleLabel.classList.toggle('hi', ST.hi.includes('pump'));
      lines.push([mb.x, mb.y, ml.x, ml.y + 34]);
    } else { valveLabel.style.display = valveLabel2.style.display = muscleLabel.style.display = 'none'; }
    if (layerOn && v.key === 'capillary') {
      const cl = (v.len - 0.2) / 5;
      const a = project(new THREE.Vector3(v.pos[0] - v.len / 2 + cl * 2 + 0.075, v.pos[1] + v.curLumen + 0.02, 0));
      const b = project(new THREE.Vector3(v.pos[0] - 0.75, v.pos[1] - v.curOuter - 0.25, 0.4));
      gapLabel.style.display = ''; gapLabel.style.left = b.x - 40 + 'px'; gapLabel.style.top = b.y + 8 + 'px';
      lines.push([a.x, a.y, b.x - 40, b.y - 2]);
    } else gapLabel.style.display = 'none';
    leaders.innerHTML = lines.map(([x1, y1, x2, y2]) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="var(--faint)" stroke-width="1.3"/><circle cx="${x1}" cy="${y1}" r="3" fill="var(--ink)"/>`).join('');
  },
  recolor() {
    rbcMat.color.set(CSS.blood);  skMat.color.set(CSS.muscle);
    scene.background = new THREE.Color(CSS.stage);
  },
};
scene.background = new THREE.Color(CSS.stage);

/* ================================================================== */
/* TAB 2 — Pressure: elastic recoil and arteriole muscle (2D)           */
/* ================================================================== */
// A simple "Windkessel" model of the arteries: C·dP/dt = Q_in − P/R.
// C (compliance) comes from the elastic layer; Q_in is the pulse from the left ventricle.
const SV = 70, R_SYS = 1.25, P_VEIN = 8, MEAN_Q = 70 * SV / 60;
const PR = {
  e: 0.7, mus: 0, hr: 70, P: 90, Pcap: 35, beatT: 0, sys: 120, dia: 80, curMax: 0, curMin: 999,
  Qin: 0, Qout: MEAN_Q, dP: 0, bed: 1, simT: 0, sampleT: 0, trace: [], parts: [], autoMuscle: false, show: {},
};
const compliance = e => 0.3 + 1.3 * e;
const arterioleR = mus => 1 - 0.28 * mus;   // lumen radius factor
function prStep(h) {
  const T = 60 / PR.hr, ts = Math.min(0.32, 0.42 * T);
  PR.beatT += h; PR.simT += h;
  if (PR.beatT >= T) { PR.beatT -= T; if (PR.curMax > 0) { PR.sys = PR.curMax; PR.dia = PR.curMin; } PR.curMax = 0; PR.curMin = 999; }
  const Qmax = SV * Math.PI / (2 * ts);
  PR.Qin = PR.beatT < ts ? Qmax * Math.sin(Math.PI * PR.beatT / ts) : 0;
  PR.Qout = PR.P / R_SYS;
  PR.dP = (PR.Qin - PR.Qout) / compliance(PR.e);
  PR.P += PR.dP * h;
  // This capillary bed is fed through one arteriole. Narrower arteriole = more resistance (Poiseuille: R ∝ 1/r⁴).
  const rf = arterioleR(PR.mus), Ra = 2 / rf ** 4, Rc = 1;
  const target = P_VEIN + (PR.P - P_VEIN) * Rc / (Ra + Rc);
  PR.Pcap += (target - PR.Pcap) * Math.min(1, h / 0.45);   // arterioles damp out the pulses
  PR.bed = (PR.Pcap - P_VEIN) / Rc / 27.3;
  PR.curMax = Math.max(PR.curMax, PR.P); PR.curMin = Math.min(PR.curMin, PR.P);
}
function prSim(dt) {
  const n = Math.max(1, Math.ceil(dt / 0.002)), h = dt / n;
  for (let i = 0; i < n; i++) {
    prStep(h);
    PR.sampleT += h;
    if (PR.sampleT >= 1 / 90) {
      PR.sampleT = 0;
      PR.trace.push({ t: PR.simT, P: PR.P, F: PR.Qout / MEAN_Q * 100, sys: PR.Qin > 0 });
    }
  }
  while (PR.trace.length && PR.trace[0].t < PR.simT - 4.2) PR.trace.shift();
}
for (let i = 0; i < 5 / 0.002; i++) prStep(0.002);   // settle into a steady rhythm
for (let i = 0; i < 70; i++) PR.parts.push({ s: Math.random(), u: rand(-1, 1) });

function pressureLayout() {
  const A = drawArea();
  const sh = PR.show, charts = (sh.time ? 1 : 0) + (sh.along ? 1 : 0);
  const wide = A.w > 760;
  const vesselH = charts ? A.h * (A.h > 420 ? 0.5 : 0.46) : A.h * 0.82;
  const V = { x: A.x, y: A.y + (charts ? 0 : A.h * 0.06), w: A.w, h: vesselH };
  const cy0 = A.y + vesselH + 26, ch = A.h - vesselH - 40;
  let T = null, G = null;
  if (sh.time && sh.along && wide) { T = { x: A.x + 44, y: cy0, w: A.w * 0.56 - 60, h: ch }; G = { x: A.x + A.w * 0.56 + 44, y: cy0, w: A.w * 0.44 - 54, h: ch }; }
  else if (sh.time && sh.along) { T = { x: A.x + 44, y: cy0, w: A.w - 54, h: ch }; }
  else if (sh.time) T = { x: A.x + 44, y: cy0, w: A.w - 54, h: ch };
  else if (sh.along) G = { x: A.x + 44, y: cy0, w: A.w - 54, h: ch };
  return { V, T, G };
}

function drawPressure() {
  const { V, T, G } = pressureLayout();
  const hi = PR.hi;
  const dimOf = k => (!hi || hi === k ? 1 : 0.3);
  const cy = V.y + V.h * 0.52;
  const R0 = clamp(Math.min(V.h * 0.17, V.w * 0.05), 14, 46);
  const C = compliance(PR.e), Cmax = compliance(1);
  const stretch = clamp((PR.P - 70) / 60, -0.2, 1.8) * (C / Cmax);
  const rlA = R0 * (1 + 0.24 * stretch);
  const thin = R0 / rlA;
  const rf = arterioleR(PR.mus);
  const ra = R0 * 0.42 * rf;
  const hx = V.x + R0 * 1.7, xa0 = V.x + R0 * 3.1, xa1 = V.x + V.w * 0.56, xb0 = xa1 + V.w * 0.07, xb1 = V.x + V.w * 0.8, xR = V.x + V.w;
  const N = 140, xs = [], lum = [], thick = [];
  const ela = R0 * 0.34 * (0.2 + 0.8 * PR.e);
  for (let i = 0; i <= N; i++) {
    const x = lerp(xa0, xb1, i / N), b = smooth(xa1, xb0, x);
    xs.push(x); lum.push(lerp(rlA, ra, b));
    // arteriole muscle gets thicker as it contracts (same amount of muscle, narrower lumen)
    const muA = R0 * 0.36 * (0.42 / Math.max(0.3, rf)) ** 0.8;
    thick.push([lerp(R0 * 0.07 * thin, R0 * 0.05, b), lerp(ela * thin, R0 * 0.05, b), lerp(R0 * 0.22 * thin, muA, b), lerp(R0 * 0.12 * thin, R0 * 0.06, b)]);
  }
  const layerCol = [CSS.endo, PR.e < 0.25 ? mix('elastic', 'line-strong', 1 - PR.e * 4) : CSS.elastic, CSS.muscle, CSS.collagen];
  const layerDim = [1, dimOf('elastic'), hi === 'muscle' ? 1 : dimOf('elastic') === 1 && hi === 'elastic' ? 0.35 : dimOf('arteriole'), 1];

  // capillaries (fan)
  const nb = 5, sp = V.h * 0.12;
  ctx.save(); ctx.globalAlpha = dimOf('arteriole') === 1 || hi === 'muscle' ? 1 : 0.35;
  for (let k = 0; k < nb; k++) {
    ctx.beginPath(); ctx.moveTo(xb1 - 2, cy);
    ctx.quadraticCurveTo((xb1 + xR) / 2, cy, xR, cy + (k - 2) * sp);
    ctx.strokeStyle = CSS.endo; ctx.lineWidth = 9; ctx.stroke();
    ctx.strokeStyle = CSS.plasma; ctx.lineWidth = 5; ctx.stroke();
  }
  ctx.restore();

  // blood (lumen)
  ctx.beginPath(); xs.forEach((x, i) => ctx.lineTo(x, cy - lum[i])); for (let i = N; i >= 0; i--) ctx.lineTo(xs[i], cy + lum[i]); ctx.closePath();
  ctx.fillStyle = CSS.plasma; ctx.fill();

  // wall layers, top and bottom
  for (let k = 0; k < 4; k++) {
    ctx.save(); ctx.globalAlpha = hi ? (k === 1 ? dimOf('elastic') : hi === 'muscle' && k === 2 ? 1 : hi === 'heart' ? 0.35 : hi === 'elastic' ? 0.4 : hi === 'arteriole' ? 0.85 : 0.4) : 1;
    for (const sgn of [-1, 1]) {
      ctx.beginPath();
      xs.forEach((x, i) => { let off = lum[i]; for (let q = 0; q < k; q++) off += thick[i][q]; ctx.lineTo(x, cy + sgn * off); });
      for (let i = N; i >= 0; i--) { let off = lum[i]; for (let q = 0; q <= k; q++) off += thick[i][q]; ctx.lineTo(xs[i], cy + sgn * off); }
      ctx.closePath(); ctx.fillStyle = layerCol[k]; ctx.fill();
    }
    ctx.restore();
  }
  // glow on the highlighted layer
  if (hi === 'elastic' || hi === 'muscle') {
    const k = hi === 'elastic' ? 1 : 2;
    const from = hi === 'elastic' ? 0 : Math.floor(N * 0.45);
    const to = hi === 'elastic' ? Math.floor(N * 0.62) : N;
    ctx.save(); ctx.strokeStyle = CSS.ink; ctx.globalAlpha = 0.35 + 0.25 * Math.sin(S.time * 4); ctx.lineWidth = 1.5; ctx.setLineDash([4, 4]);
    for (const sgn of [-1, 1]) {
      ctx.beginPath();
      for (let i = from; i <= to; i++) { let off = lum[i]; for (let q = 0; q <= k; q++) off += thick[i][q]; ctx.lineTo(xs[i], cy + sgn * off); }
      ctx.stroke();
    }
    ctx.restore();
  }
  // Left ventricle
  const T0 = 60 / PR.hr, ts = Math.min(0.32, 0.42 * T0), squeeze = PR.Qin / (SV * Math.PI / (2 * ts));
  ctx.save(); ctx.globalAlpha = dimOf('heart');
  const hr = R0 * 1.45 * (1 - 0.16 * squeeze);
  ctx.beginPath(); ctx.ellipse(hx, cy, hr * 0.9, hr, 0, 0, TAU); ctx.fillStyle = CSS.muscle; ctx.fill();
  ctx.beginPath(); ctx.ellipse(hx, cy, hr * 0.55, hr * 0.68, 0, 0, TAU); ctx.fillStyle = CSS.plasma; ctx.fill();
  ctx.fillStyle = CSS.muscle; ctx.fillRect(hx + hr * 0.5, cy - R0 * 0.55, xa0 - hx - hr * 0.5 + 2, R0 * 1.1);
  ctx.fillStyle = CSS.plasma; ctx.fillRect(hx + hr * 0.4, cy - R0 * 0.38, xa0 - hx - hr * 0.4 + 3, R0 * 0.76);
  ctx.restore();
  if (W >= 600) txt(PR.Qin > 1 ? 'Systole: ventricle contracts' : 'Diastole: ventricle relaxes', hx - hr * 0.9, cy + R0 * 1.75 + 10, { size: 12.5, color: PR.Qin > 1 ? 'blood' : 'muted', alpha: dimOf('heart') === 1 ? 1 : 0.6 });

  // red blood cells
  const vA = 150 * (0.45 * PR.Qin / MEAN_Q + 0.55 * PR.Qout / MEAN_Q);
  const vB = 240 * PR.bed * rf * rf, vC = 60 * PR.bed;
  const xFor = s => lerp(xa0, xR, s);
  const lumAt = x => { const i = clamp(Math.round((x - xa0) / (xb1 - xa0) * N), 0, N); return lum[i]; };
  PR.parts.forEach(p => {
    const x = xFor(p.s);
    let y;
    if (x <= xb1) y = cy + p.u * Math.max(0, lumAt(x) - 6);
    else { const k = clamp(Math.floor((p.u + 1) / 2 * nb), 0, nb - 1), t = (x - xb1) / (xR - xb1); y = cy + t * t * (k - 2) * sp; }
    rbc2d(x, y, Math.min(6, R0 * 0.2), 0, x > xb1 ? 0.9 : 1);
  });
  PR.vel = { vA, vB, vC, xa0, xa1, xb0, xb1, xR };

  // stretch / recoil arrows on the artery
  if (PR.show.arrows) {
    let mode = null;
    if (PR.dP > 25) mode = 'out'; else if (PR.dP < -15 && PR.e > 0.15) mode = 'in';
    const outer = rlA + thick[10].reduce((a, b) => a + b, 0);
    if (mode) for (const fx of [0.2, 0.45, 0.7]) {
      const x = lerp(xa0, xa1, fx), L = mode === 'out' ? clamp(PR.dP / 12, 12, 28) : clamp(-PR.dP / 3, 10, 22);
      for (const sgn of [-1, 1]) {
        const y0 = cy + sgn * (outer + 4);
        if (mode === 'out') arrow(x, y0, x, y0 + sgn * L, 'ink', 2.6, 9);
        else arrow(x, y0 + sgn * L, x, y0, 'ink', 2.6, 9);
      }
    }
    const tag = PR.e < 0.2 ? (PR.Qin > 1 ? 'Stiff wall: hardly stretches' : 'Stiff wall: no recoil') : mode === 'out' ? 'Elastic layer stretches' : mode === 'in' ? 'Elastic layer recoils' : '';
    if (tag) pill(tag, lerp(xa0, xa1, 0.45), cy - outer - 34, { hi: true });
  }

  // labels
  const lab = (s, x, y, alpha = 1) => pill(s, x, y, { alpha });
  const top = cy - rlA - R0 * 0.85;
  if (!PR.show.arrows) lab('Artery', lerp(xa0, xa1, 0.45), top - 14, hi === 'heart' ? 0.5 : 1);
  lab('Arteriole', (xb0 + xb1) / 2, cy - ra - R0 * 0.55 - 20, hi && hi !== 'arteriole' && hi !== 'muscle' ? 0.5 : 1);
  lab('Capillaries', xR - 40, cy - 2 * sp - 22, hi && hi !== 'arteriole' && hi !== 'muscle' ? 0.5 : 1);
  if (hi === 'elastic' || hi === 'muscle') {
    const x = hi === 'elastic' ? lerp(xa0, xa1, 0.15) : lerp(xb0, xb1, 0.6);
    const i = clamp(Math.round((x - xa0) / (xb1 - xa0) * N), 0, N);
    const k = hi === 'elastic' ? 1 : 2; let off = lum[i]; for (let q = 0; q < k; q++) off += thick[i][q]; off += thick[i][k] / 2;
    const ly = cy + off + R0 * 0.9 + 16;
    leader(x, cy + off, x, ly - 10); pill(hi === 'elastic' ? 'Elastic layer' : 'Smooth muscle', x, ly, { hi: true });
  }
  // readout
  const rd = `Artery ${Math.round(PR.sys)}/${Math.round(PR.dia)} mmHg`;
  pill(rd, V.x, V.y + 12, { align: 'left', size: 13 });
  if (hi === 'muscle' || PR.show.bed) pill(`Flow into these capillaries: ${Math.round(PR.bed * 100)}%`, V.x, V.y + 42, { align: 'left', size: 13 });

  if (T) drawTimeChart(T);
  if (G) drawAlongChart(G);
}

function drawTimeChart(b) {
  const two = PR.show.flow, gap = 34;
  const h1 = two ? (b.h - gap) * 0.55 : b.h, h2 = two ? b.h - gap - h1 : 0;
  const B1 = { x: b.x, y: b.y + 4, w: b.w, h: h1 - 4 }, B2 = { x: b.x, y: b.y + h1 + gap, w: b.w, h: h2 };
  const win = 4, now = PR.simT, x0 = Math.floor(now / win) * win;
  const X = t => b.x + ((t - x0 + win) % win) / win * b.w;
  const yMax = 200;
  axes(B1, { yMax, yStep: 50, title: 'Pressure in the artery', yLabel: 'mmHg' });
  // normal range guide
  ctx.save(); ctx.setLineDash([5, 5]); ctx.strokeStyle = CSS.faint; ctx.lineWidth = 1;
  for (const v of [120, 80]) { const y = B1.y + B1.h - v / yMax * B1.h; ctx.beginPath(); ctx.moveTo(B1.x, y); ctx.lineTo(B1.x + B1.w, y); ctx.stroke(); }
  ctx.restore();
  txt('normal 120/80', B1.x + B1.w - 4, B1.y + B1.h - 120 / yMax * B1.h - 9, { size: 11, weight: 500, color: 'faint', align: 'right' });
  const sweep = (B, key, max, color) => {
    ctx.save(); ctx.beginPath(); ctx.rect(B.x, B.y - 2, B.w, B.h + 4); ctx.clip();
    // systole shading
    ctx.fillStyle = rgba('blood', 0.07);
    for (const s of PR.trace) if (s.sys) ctx.fillRect(X(s.t), B.y, b.w / (win * 90) + 0.8, B.h);
    ctx.strokeStyle = CSS[color]; ctx.lineWidth = 2.4; ctx.lineJoin = 'round'; ctx.beginPath();
    let lastX = null;
    for (const s of PR.trace) {
      const x = X(s.t), y = B.y + B.h - clamp(s[key], 0, max * 1.05) / max * B.h;
      if (lastX === null || x < lastX) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      lastX = x;
    }
    ctx.stroke();
    const xn = X(now); ctx.fillStyle = CSS.stage; ctx.fillRect(xn + 2, B.y - 2, 14, B.h + 4);
    ctx.restore();
  };
  sweep(B1, 'P', yMax, 'blood');
  if (two) {
    axes(B2, { yMax: 300, yStep: 100, title: 'Blood flowing on out of the artery', yLabel: '% of average' });
    sweep(B2, 'F', 300, 'accent');
  }
  txt('Shaded: systole', b.x + b.w, b.y - 8, { size: 11, weight: 500, color: 'faint', align: 'right' });
}

function drawAlongChart(b) {
  const cats = ['Aorta', 'Arteries', 'Arterioles', 'Capillaries', 'Venules', 'Veins', 'Venae cavae'];
  const n = cats.length, cw = b.w / n;
  const yMax = Math.max(140, Math.ceil((PR.sys + 10) / 20) * 20);
  axes(b, { yMax, yStep: yMax > 160 ? 40 : 20, title: 'Blood pressure around the circulation', yLabel: 'mmHg', xLabels: cats.map((c, i) => [c, b.x + cw * (i + 0.5)]) });
  const Pc = PR.Pcap;
  // [x position (in category units), max, min]
  const pts = [[0, PR.sys, PR.dia], [1, PR.sys * 1.02, PR.dia * 0.98], [2, PR.sys * 1.0, PR.dia * 0.97], [2.95, Pc + 4, Pc - 1.5], [3.05, Pc + 3, Pc - 1], [4, 16, 15], [5, 11, 10], [6, 6, 5.5], [7, 3, 2.5]];
  const X = u => b.x + u * cw, Y = v => b.y + b.h - clamp(v, 0, yMax) / yMax * b.h;
  ctx.beginPath(); pts.forEach(([u, mx]) => ctx.lineTo(X(u), Y(mx))); for (let i = pts.length - 1; i >= 0; i--) ctx.lineTo(X(pts[i][0]), Y(pts[i][2])); ctx.closePath();
  ctx.fillStyle = rgba('blood', 0.16); ctx.fill();
  // current pressure
  const f = clamp((PR.P - PR.dia) / Math.max(1, PR.sys - PR.dia), 0, 1);
  ctx.beginPath(); pts.forEach(([u, mx, mn]) => ctx.lineTo(X(u), Y(lerp(mn, mx, u < 2.9 ? f : 0.5)))); ctx.strokeStyle = CSS.blood; ctx.lineWidth = 2.4; ctx.stroke();
  // arteriole band highlight
  ctx.fillStyle = rgba('muscle', 0.08); ctx.fillRect(X(2), b.y, cw, b.h);
  txt('Pulses smoothed out', X(2.5), Y(PR.sys) - 14 < b.y + 6 ? b.y + 10 : Y(PR.sys) - 14, { size: 11.5, color: 'muted', align: 'center' });
}

TABS.pressure = {
  steps: [
    { title: 'Blood leaves the heart in pulses', hi: 'heart', show: {}, text: 'The left ventricle <b>contracts</b> (systole), forcing blood into the artery at high pressure, then <b>relaxes</b> (diastole). So blood enters the arteries in <b>pulses</b>, not as a steady stream.' },
    { title: 'The elastic layer stretches', hi: 'elastic', show: { time: true, arrows: true }, set: { e: 70, mus: 0 }, text: 'During systole the artery wall <b>stretches</b>. The elastic fibres store some of the energy, so the pressure does not rise as high as it otherwise would.' },
    { title: '…then recoils', hi: 'elastic', show: { time: true, flow: true, arrows: true }, text: 'During diastole the elastic layer <b>recoils</b>, squeezing blood onwards. So the pressure stays up and blood <b>keeps flowing between beats</b>. Watch the flow graph: it never drops to zero.' },
    { title: 'Without elastic tissue', hi: 'elastic', show: { time: true, flow: true, arrows: true }, set: { e: 3 }, text: 'A <b>stiff</b> artery (for example, hardened by atheroma) cannot stretch. Systolic pressure <b>shoots up</b>, diastolic pressure <b>falls</b>, and the flow almost <b>stops between beats</b>. Compare with the dashed normal lines.' },
    { title: 'Pressure falls and evens out', hi: 'arteriole', show: { along: true }, set: { e: 70, mus: 0 }, text: 'Pressure <b>falls</b> as blood moves away from the heart, most steeply in the narrow <b>arterioles</b>. Here the pulses are also <b>smoothed out</b>, so by the capillaries the pressure is low and steady and their thin walls are not damaged.' },
    { title: 'The muscle layer controls flow', hi: 'muscle', show: { along: true, bed: true }, auto: true, text: 'When the <b>muscle in the arteriole wall contracts</b>, the lumen narrows (vasoconstriction): resistance rises and <b>less blood</b> enters the capillaries. When it <b>relaxes</b> (vasodilation), more blood flows through, for example to working muscles.' },
    { title: 'Explore', hi: null, show: { time: true, flow: true, along: true, arrows: true, bed: true }, set: { mus: 0 }, text: 'Use the sliders to change the <b>elastic layer</b>, the <b>arteriole muscle</b> and the <b>heart rate</b>. Predict what will happen to the pressure and the flow before you move each one.' },
  ],
  applyStep(st) {
    PR.hi = st.hi; PR.show = st.show; PR.autoMuscle = !!st.auto;
    if (st.set) { if ('e' in st.set) setSlider('elastic', st.set.e); if ('mus' in st.set) setSlider('muscle', st.set.mus); }
  },
  enter() { glCanvas.style.visibility = 'hidden'; c2.style.visibility = 'visible'; },
  frame(dt) {
    if (PR.autoMuscle) { PR.mus = Math.sin(S.time * 0.7) * 0.9; $('#muscle').value = Math.round(PR.mus * 100); showPressureOutputs(); }
    prSim(dt);
    const v = PR.vel;
    if (v) PR.parts.forEach(p => {
      const x = lerp(v.xa0, v.xR, p.s), sp = x < v.xa1 ? v.vA : x < v.xb1 ? v.vB : v.vC;
      p.s += sp * dt / (v.xR - v.xa0);
      if (p.s > 1) { p.s -= 1; p.u = rand(-1, 1); }
    });
    drawPressure();
    if (Math.floor(S.time * 4) !== Math.floor((S.time - 0.016) * 4)) showPressureReadings();
  },
};
function setSlider(id, v) { const el = $('#' + id); el.value = v; el.dispatchEvent(new Event('input')); }
function showPressureOutputs() {
  $('#elasticOut').textContent = PR.e < 0.15 ? 'Stiff' : PR.e < 0.45 ? 'Low' : PR.e < 0.8 ? 'Normal' : 'High';
  $('#muscleOut').textContent = PR.mus < -0.3 ? 'Relaxed: dilated' : PR.mus > 0.3 ? 'Contracted: constricted' : 'Normal';
  $('#hrOut').textContent = PR.hr + ' beats/min';
}
function showPressureReadings() {
  $('#bpOut').textContent = `${Math.round(PR.sys)}/${Math.round(PR.dia)} mmHg`;
  $('#ppOut').textContent = `${Math.round(PR.sys - PR.dia)} mmHg`;
  $('#pcOut').textContent = `${Math.round(PR.Pcap)} mmHg`;
  $('#bedOut').textContent = `${Math.round(PR.bed * 100)}%`;
}
$('#elastic').addEventListener('input', e => { PR.e = e.target.value / 100; showPressureOutputs(); });
$('#muscle').addEventListener('input', e => { PR.mus = e.target.value / 100; showPressureOutputs(); });
$('#muscle').addEventListener('pointerdown', () => { PR.autoMuscle = false; });
$('#hr').addEventListener('input', e => { PR.hr = +e.target.value; showPressureOutputs(); });
showPressureOutputs(); showPressureReadings();

/* ================================================================== */
/* TAB 3 — Capillary beds and blood velocity (2D)                       */
/* ================================================================== */
const ONE = ['Aorta', 'Artery', 'Arteriole', 'Capillary', 'Venule', 'Vein', 'Vena cava'];
const LEVELS = [
  { name: 'Aorta', area: 4 }, { name: 'Arteries', area: 20 }, { name: 'Arterioles', area: 40 },
  { name: 'Capillaries', area: 2500 }, { name: 'Venules', area: 250 }, { name: 'Veins', area: 80 }, { name: 'Venae cavae', area: 8 },
];
const Q_CO = 83;   // cm³ of blood per second (5 dm³ per minute)
const CAP_LEN_MM = 0.8;
const BD = { open: 1, parts: [], spawn: 0, tracked: null, trail: [], ex: [], exSpawn: 0, show: {}, layout: null, rr: 0 };
const N_CAP = 7, CLOSE_ORDER = [0, 6, 3, 1, 5, 2, 4];
function bedAreas() { return LEVELS.map((l, i) => (i === 3 ? l.area * BD.open : l.area)); }
function openSet() { const k = Math.round(N_CAP * BD.open); return new Set(CLOSE_ORDER.slice(N_CAP - k)); }
function bedLayout() {
  const A = drawArea(), sh = BD.show;
  const bedH = sh.chart ? A.h * 0.56 : A.h * 0.88;
  const B = { x: A.x, y: A.y + (sh.chart ? 0 : A.h * 0.04), w: A.w, h: bedH };
  const C = sh.chart ? { x: A.x + 50, y: A.y + bedH + 34, w: A.w - 100, h: A.h - bedH - 52 } : null;
  const key = [B.x, B.y, B.w, B.h].map(Math.round).join();
  if (!BD.layout || BD.layout.key !== key) {
    const cy = B.y + B.h * 0.5, xb = B.x + B.w * 0.17, xm = B.x + B.w * 0.83;
    const paths = [];
    for (let i = 0; i < N_CAP; i++) {
      const spread = (i - (N_CAP - 1) / 2) / ((N_CAP - 1) / 2) * B.h * 0.4;
      const pts = [];
      for (let k = 0; k <= 80; k++) {
        const t = k / 80, env = Math.sin(Math.PI * t) ** 0.45;
        pts.push([lerp(xb, xm, t), cy + spread * env + Math.sin(TAU * 1.5 * t + i * 1.7) * B.h * 0.035 * Math.sin(Math.PI * t)]);
      }
      const cum = [0]; for (let k = 1; k < pts.length; k++) cum.push(cum[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]));
      paths.push({ pts, cum, len: cum[cum.length - 1] });
    }
    // body cells sit in the spaces between capillaries
    const cells = [], cr = clamp(B.h * 0.033, 8, 15);
    for (let y = B.y + cr + 4; y < B.y + B.h - cr; y += cr * 2.5) for (let x = xb + cr * 1.5; x < xm - cr; x += cr * 2.7) {
      const jx = x + ((Math.round(y) * 7) % 11 - 5) * 0.8;
      let dmin = Infinity;
      for (const p of paths) for (let k = 0; k < p.pts.length; k += 2) dmin = Math.min(dmin, Math.hypot(p.pts[k][0] - jx, p.pts[k][1] - y));
      const dArt = y > cy - cr * 2.2 && y < cy + cr * 2.2 && (jx < xb + 60 || jx > xm - 60);
      if (dmin > cr + 6 && !dArt) cells.push({ x: jx, y, r: cr * (0.85 + ((Math.round(x * 3) % 5) / 20)) });
    }
    BD.layout = { key, cy, xb, xm, paths, cells, cr };
  }
  return { B, C, L: BD.layout };
}
function pathPoint(p, s) {   // s in px along the path
  const c = p.cum; let lo = 0, hi = c.length - 1;
  s = clamp(s, 0, p.len);
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (c[m] < s) lo = m; else hi = m; }
  const f = (s - c[lo]) / Math.max(1e-6, c[hi] - c[lo]);
  return [lerp(p.pts[lo][0], p.pts[hi][0], f), lerp(p.pts[lo][1], p.pts[hi][1], f)];
}
// Real speeds (cm/s) at each level; on screen they are scaled down and compressed
function realSpeed(i) { return Q_CO / bedAreas()[i]; }
const SCREEN_V = { art: 230, cap: 34, ven: 80 };
function bedSim(dt) {
  const { B, L } = bedLayout();
  const open = [...openSet()];
  BD.spawn += dt;
  while (BD.spawn > 0.09) {
    BD.spawn -= 0.09;
    BD.rr = (BD.rr + 1) % open.length;
    const p = { seg: 0, x: B.x - 6, u: rand(-1, 1), cap: open[BD.rr % open.length], s: 0, tracked: false };
    if (!BD.tracked) { p.tracked = true; BD.tracked = p; BD.trail = []; }
    BD.parts.push(p);
  }
  const vCap = SCREEN_V.cap / BD.open;
  for (const p of BD.parts) {
    if (p.seg === 0) { p.x += SCREEN_V.art * dt; if (p.x >= L.xb) { p.seg = 1; p.s = 0; if (!openSet().has(p.cap)) p.cap = open[0]; } }
    else if (p.seg === 1) { p.s += vCap * dt; if (p.s >= L.paths[p.cap].len) { p.seg = 2; p.x = L.xm; } }
    else p.x += SCREEN_V.ven * dt;
  }
  BD.parts = BD.parts.filter(p => p.seg < 2 || p.x < B.x + B.w + 8);
  if (BD.tracked && !BD.parts.includes(BD.tracked)) BD.tracked = null;
  // exchange: oxygen/glucose out to cells, CO₂/waste back in
  if (BD.show.exchange && L.cells.length) {
    BD.exSpawn += dt;
    while (BD.exSpawn > 0.03) {
      BD.exSpawn -= 0.03;
      const capI = open[Math.floor(Math.random() * open.length)], path = L.paths[capI];
      const pt = pathPoint(path, rand(0.1, 0.9) * path.len);
      let best = null, bd = Infinity; for (const c of L.cells) { const d = Math.hypot(c.x - pt[0], c.y - pt[1]); if (d < bd) { bd = d; best = c; } }
      if (bd > L.cr * 4) continue;
      const out = Math.random() < 0.55;
      BD.ex.push({ from: out ? pt : [best.x, best.y], to: out ? [best.x + rand(-4, 4), best.y + rand(-4, 4)] : pt, t: 0, dur: rand(1.2, 2), out });
    }
  }
  BD.ex.forEach(e => e.t += dt); BD.ex = BD.ex.filter(e => e.t < e.dur);
}
function drawBeds() {
  const { B, C, L } = bedLayout(), sh = BD.show, open = openSet();
  const art = { r: clamp(B.h * 0.045, 8, 18) }, capW = clamp(B.h * 0.022, 4, 8);
  // tissue cells
  for (const c of L.cells) {
    ctx.beginPath(); ctx.ellipse(c.x, c.y, c.r, c.r * 0.82, 0, 0, TAU); ctx.fillStyle = CSS.cell; ctx.fill();
    ctx.strokeStyle = CSS['cell-edge']; ctx.lineWidth = 1; ctx.stroke();
    dot(c.x, c.y, c.r * 0.3, 'nucleus', 0.8);
  }
  // capillaries
  L.paths.forEach((p, i) => {
    const on = open.has(i);
    ctx.save(); ctx.globalAlpha = on ? 1 : 0.35; ctx.lineJoin = ctx.lineCap = 'round';
    ctx.beginPath(); p.pts.forEach(([x, y], k) => (k ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.strokeStyle = CSS.endo; ctx.lineWidth = capW * 2 + 4; ctx.stroke();
    ctx.strokeStyle = on ? CSS.plasma : CSS.sunken; ctx.lineWidth = capW * 2; ctx.stroke();
    ctx.restore();
    // precapillary sphincter
    const [sx, sy] = pathPoint(p, 18);
    ctx.save(); ctx.strokeStyle = CSS.muscle; ctx.lineWidth = on ? 2 : 4; ctx.globalAlpha = on ? 0.7 : 1;
    ctx.beginPath(); ctx.ellipse(sx, sy, 4, on ? capW + 4 : capW * 0.6 + 2, 0, 0, TAU); ctx.stroke(); ctx.restore();
  });
  // arteriole and venule
  const tube = (x1, x2, r, label) => {
    rr(x1, L.cy - r - 5, x2 - x1, 2 * r + 10, r); ctx.fillStyle = label === 'Arteriole' ? CSS.muscle : CSS.collagen; ctx.fill();
    rr(x1, L.cy - r, x2 - x1, 2 * r, r); ctx.fillStyle = CSS.plasma; ctx.fill();
  };
  tube(B.x - 20, L.xb + 6, art.r, 'Arteriole');
  tube(L.xm - 6, B.x + B.w + 20, art.r * 1.35, 'Venule');
  // exchange particles
  for (const e of BD.ex) {
    const f = ease(clamp(e.t / e.dur, 0, 1)), a = Math.min(1, e.t * 3, (e.dur - e.t) * 3);
    dot(lerp(e.from[0], e.to[0], f), lerp(e.from[1], e.to[1], f), 3.2, e.out ? 'oxygen' : 'waste', a);
  }
  // red blood cells
  for (const p of BD.parts) {
    let x, y, ang = 0;
    if (p.seg === 0) { x = p.x; y = L.cy + p.u * (art.r - 6); }
    else if (p.seg === 1) { [x, y] = pathPoint(L.paths[p.cap], p.s); const [x2, y2] = pathPoint(L.paths[p.cap], p.s + 2); ang = Math.atan2(y2 - y, x2 - x); }
    else { x = p.x; y = L.cy + p.u * (art.r * 1.35 - 6); }
    rbc2d(x, y, p.seg === 1 ? capW * 0.95 : Math.min(6, art.r * 0.42), ang);
    if (p.tracked) {
      BD.trail.push([x, y]); if (BD.trail.length > 70) BD.trail.shift();
      p._xy = [x, y];
    }
  }
  if (BD.show.track && BD.tracked?._xy) {
    ctx.save(); ctx.strokeStyle = CSS.ink; ctx.lineWidth = 1.6; ctx.setLineDash([3, 4]); ctx.globalAlpha = 0.6;
    ctx.beginPath(); BD.trail.forEach(([x, y], k) => (k ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke(); ctx.restore();
    const [x, y] = BD.tracked._xy;
    ctx.save(); ctx.strokeStyle = CSS.ink; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, 11, 0, TAU); ctx.stroke(); ctx.restore();
    const lvl = BD.tracked.seg === 0 ? 2 : BD.tracked.seg === 1 ? 3 : 4;
    BD.trackLevel = lvl;
    pill(`${ONE[lvl]}: ${fmtSpeed(realSpeed(lvl))}`, x, y - 26, { hi: true });
  } else BD.trackLevel = null;
  // labels
  pill('Arteriole', B.x + 50, L.cy - art.r - 22);
  pill('Venule', B.x + B.w - 46, L.cy - art.r * 1.35 - 22);
  pill('Capillary bed', (L.xb + L.xm) / 2, B.y + 8);
  if (BD.open < 1) {
    const closed = L.paths.findIndex((p, i) => !open.has(i));
    if (closed >= 0) { const [sx, sy] = pathPoint(L.paths[closed], 18); leader(sx, sy, sx + 40, sy - 26); pill('Sphincter closed', sx + 40, sy - 34); }
  }
  if (sh.inset) drawInset(B, L);
  if (C) drawBedChart(C);
}
function fmtSpeed(cms) { const mm = cms * 10; return mm >= 10 ? `${Math.round(mm)} mm/s` : mm >= 1 ? `${mm.toFixed(1)} mm/s` : `${mm.toFixed(2)} mm/s`; }
// Close-up of one capillary in cross-section
function drawInset(B, L) {
  const r = clamp(Math.min(B.h * 0.36, B.w * 0.17), 60, 130);
  const cx = B.x + B.w - r - 14, cy = B.y + r + 14;
  const path = L.paths[N_CAP - 2], [px, py] = pathPoint(path, path.len * 0.62);
  ctx.save(); ctx.strokeStyle = CSS.faint; ctx.setLineDash([4, 4]); ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(cx - r * 0.7, cy + r * 0.7); ctx.stroke(); ctx.restore();
  ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.fillStyle = CSS.surface; ctx.fill(); ctx.strokeStyle = CSS['line-strong']; ctx.lineWidth = 1.5; ctx.stroke(); ctx.clip();
  ctx.fillStyle = rgba('fluid', 0.7); ctx.fillRect(cx - r, cy - r, 2 * r, 2 * r);
  // a body cell close by
  ctx.beginPath(); ctx.ellipse(cx + r * 0.62, cy + r * 0.05, r * 0.32, r * 0.55, 0, 0, TAU); ctx.fillStyle = CSS.cell; ctx.fill(); ctx.strokeStyle = CSS['cell-edge']; ctx.stroke();
  // capillary: two endothelial cells with a gap
  const cr = r * 0.42, wt = r * 0.06;
  ctx.lineWidth = wt; ctx.strokeStyle = CSS.endo; ctx.lineCap = 'butt';
  ctx.beginPath(); ctx.arc(cx - r * 0.12, cy, cr, 0.12, Math.PI - 0.08); ctx.stroke();
  ctx.beginPath(); ctx.arc(cx - r * 0.12, cy, cr, Math.PI + 0.08, TAU - 0.12); ctx.stroke();
  ctx.beginPath(); ctx.arc(cx - r * 0.12, cy, cr - wt / 2, 0, TAU); ctx.fillStyle = CSS.plasma; ctx.fill();
  rbc2d(cx - r * 0.12, cy, cr * 0.88, 0.2);
  ctx.restore();
  txt('Close-up of one capillary', cx, cy - r - 10, { size: 12, color: 'muted', align: 'center' });
  const items = [['One cell thick: short diffusion distance', cx - r * 0.12, cy - cr], ['Red cell close to the wall', cx - r * 0.12, cy + cr * 0.5], ['Gap between cells', cx - r * 0.12 + cr, cy]];
  items.forEach(([s, ax, ay], k) => {
    const lx = cx - r - 12, ly = cy - r * 0.55 + k * 30;
    leader(ax, ay, lx, ly);
    pill(s, lx, ly, { align: 'right' });
  });
}
function drawBedChart(b) {
  const areas = bedAreas(), n = LEVELS.length, cw = b.w / n;
  const aMax = 2600, vMax = 25;
  axes(b, {
    yMax: aMax, yStep: 500, title: 'Total cross-sectional area', yLabel: 'cm²',
    xLabels: LEVELS.map((l, i) => [l.name, b.x + cw * (i + 0.5)]),
  });
  LEVELS.forEach((l, i) => {
    const h = areas[i] / aMax * b.h, x = b.x + cw * i + cw * 0.22;
    rr(x, b.y + b.h - h, cw * 0.56, h, 3); ctx.fillStyle = rgba('accent', BD.trackLevel === i ? 0.55 : 0.28); ctx.fill();
  });
  if (BD.show.vel) {
    // right axis
    ctx.save(); ctx.strokeStyle = CSS.blood; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(b.x + b.w, b.y); ctx.lineTo(b.x + b.w, b.y + b.h); ctx.stroke(); ctx.restore();
    for (let v = 0; v <= vMax; v += 5) txt(String(v), b.x + b.w + 6, b.y + b.h - v / vMax * b.h, { size: 11, weight: 500, color: 'blood' });
    txt(b.w < 520 ? 'Speed (cm/s)' : 'Speed of blood (cm/s)', b.x + b.w, b.y - 12, { size: 12.5, weight: 700, color: 'blood', align: 'right' });
    ctx.beginPath();
    LEVELS.forEach((l, i) => { const v = Q_CO / areas[i]; ctx.lineTo(b.x + cw * (i + 0.5), b.y + b.h - clamp(v, 0, vMax) / vMax * b.h); });
    ctx.strokeStyle = CSS.blood; ctx.lineWidth = 2.6; ctx.lineJoin = 'round'; ctx.stroke();
    LEVELS.forEach((l, i) => { const v = Q_CO / areas[i]; dot(b.x + cw * (i + 0.5), b.y + b.h - clamp(v, 0, vMax) / vMax * b.h, BD.trackLevel === i ? 6 : 3.5, 'blood'); });
  }
}
TABS.beds = {
  steps: [
    { title: 'An arteriole feeds a capillary bed', show: {}, text: 'Each arteriole branches into a network of capillaries called a <b>capillary bed</b>. Capillaries run between the cells of every tissue, so <b>no cell is far from a capillary</b>.' },
    { title: 'A huge total cross-sectional area', show: { chart: true }, text: 'Each capillary is tiny, but there are <b>so many</b> of them that their <b>total cross-sectional area</b> is far bigger than that of the arteries or veins.' },
    { title: 'So the blood slows right down', show: { chart: true, vel: true, track: true }, text: 'The same volume of blood passes each level every second. Spread over a much bigger area, it must move <b>more slowly</b>. Follow the ringed red cell: blood is <b>slowest in the capillaries</b>.' },
    { title: 'More time for exchange', show: { chart: true, vel: true, exchange: true }, text: 'Slow flow gives <b>more time for exchange</b>. Oxygen and glucose diffuse out to the cells; carbon dioxide and other waste diffuse back into the blood.' },
    { title: 'Why it is a good exchange surface', show: { inset: true, exchange: true }, text: 'Capillary beds have a <b>large surface area</b>, walls <b>one cell thick</b> (a short diffusion distance), red cells pressed <b>close to the wall</b>, <b>slow flow</b>, and <b>gaps</b> between the cells that let tissue fluid form.' },
    { title: 'Speeding up again', show: { chart: true, vel: true, track: true }, text: 'Capillaries join into <b>venules</b> and then veins. The total area gets smaller again, so the blood <b>speeds up</b> on its way back to the heart.' },
    { title: 'Explore', show: { chart: true, vel: true, track: true, exchange: true }, text: 'Close some capillaries with the <b>Capillaries open</b> slider. With fewer routes, blood moves <b>faster</b> through the open ones and has <b>less time</b> for exchange.' },
  ],
  applyStep(st) { BD.show = st.show; },
  enter() { glCanvas.style.visibility = 'hidden'; c2.style.visibility = 'visible'; },
  frame(dt) { bedSim(dt); drawBeds(); },
};
function showBedReadings() {
  $('#openOut').textContent = Math.round(BD.open * 100) + '%';
  $('#vArt').textContent = fmtSpeed(realSpeed(1));
  $('#vCap').textContent = fmtSpeed(realSpeed(3));
  $('#tCap').textContent = `about ${(CAP_LEN_MM / (realSpeed(3) * 10)).toFixed(1)} s`;
}
$('#open').addEventListener('input', e => { BD.open = e.target.value / 100; showBedReadings(); });
showBedReadings();

/* ================================================================== */
/* TAB 4 — Tissue fluid formation (2D)                                  */
/* ================================================================== */
const FL = { pa: 4.6, pv: 2.1, cp: 70, ct: 6, pi: 0, drain: 1, V: 1, parts: [], blood: [], spawn: {}, show: {}, hi: null };
const oncotic = c => 3.6 * c / 70;   // kPa, from protein concentration (g dm⁻³)
function fluidCalc(st = FL) {
  const piEff = st.pi + 0.5 * Math.max(0, st.V - 1);   // tissue fluid pressure rises as fluid builds up
  const pull = oncotic(st.cp) - oncotic(st.ct);
  const net = x => (st.pa + (st.pv - st.pa) * x - piEff) - pull;
  let F = 0, Rb = 0; const n = 60;
  for (let i = 0; i < n; i++) { const v = net((i + 0.5) / n) / n; if (v > 0) F += v; else Rb -= v; }
  const cross = (st.pa - st.pv) !== 0 ? clamp((st.pa - piEff - pull) / (st.pa - st.pv), 0, 1) : (net(0) > 0 ? 1 : 0);
  return { piEff, pull, net, F, Rb, cross };
}
const NORMAL = fluidCalc({ pa: 4.6, pv: 2.1, cp: 70, ct: 6, pi: 0, V: 1 });
const NET_NORMAL = NORMAL.F - NORMAL.Rb;
function fluidSim(dt) {
  const c = fluidCalc();
  const inflow = (c.F - c.Rb) / NET_NORMAL;
  FL.V = clamp(FL.V + 0.45 * (inflow - FL.drain * FL.V) * dt, 0.3, 3.5);
  FL.calc = c; FL.inflow = inflow;
}
function fluidLayout() {
  const A = drawArea(), chart = FL.show.chart;
  const topH = chart ? A.h * 0.69 : A.h * 0.92;
  const T = { x: A.x, y: A.y + (chart ? 0 : A.h * 0.04), w: A.w, h: topH };
  const C = chart ? { x: A.x + 46, y: A.y + topH + 30, w: A.w - 70, h: A.h - topH - 48 } : null;
  const x0 = T.x + T.w * 0.07, x1 = T.x + T.w * 0.93;
  const hl = clamp(T.h * 0.11, 16, 46), wt = clamp(hl * 0.22, 6, 10);
  const cy = T.y + T.h * 0.43;
  return { T, C, x0, x1, hl, wt, cy };
}
function fluidSpawn(dt, Lo) {
  const c = FL.calc, sh = FL.show;
  const xAt = f => lerp(Lo.x0, Lo.x1, f);
  // blood contents flow along the capillary
  if (!FL.blood.length) for (let i = 0; i < 40; i++) FL.blood.push({ f: Math.random(), u: rand(-1, 1), kind: i % 3 === 0 ? 'protein' : 'rbc' });
  FL.blood.forEach(b => { b.f += dt * (b.kind === 'rbc' ? 0.075 : 0.06); if (b.f > 1) { b.f -= 1; b.u = rand(-1, 1); } });
  const rate = (k, r) => { FL.spawn[k] = (FL.spawn[k] || 0) + r * dt; const n = Math.floor(FL.spawn[k]); FL.spawn[k] -= n; return n; };
  // water forced out where the net pressure is outwards
  if (sh.out) {
    const n = rate('out', 13 * c.F / NORMAL.F);
    for (let i = 0; i < n; i++) {
      let f, tries = 0; do { f = Math.random(); tries++; } while (c.net(f) <= 0 && tries < 20);
      if (c.net(f) <= 0) continue;
      const side = Math.random() < 0.5 ? -1 : 1;
      FL.parts.push({ kind: Math.random() < 0.3 ? 'solute' : 'water', x: xAt(f), y: Lo.cy + side * Lo.hl * rand(0.2, 0.8), side, phase: 'out', t: 0, dist: rand(26, 70) + (FL.V - 1) * 24, v: 34 + c.net(f) * 10 });
    }
    // proteins only escape if the capillary is leaky (shown by a high tissue protein setting)
    const leak = rate('leak', Math.max(0, FL.ct - 12) / 12);
    for (let i = 0; i < leak; i++) { const side = Math.random() < 0.5 ? -1 : 1; FL.parts.push({ kind: 'protein', x: xAt(rand(0.05, 0.6)), y: Lo.cy, side, phase: 'out', t: 0, dist: rand(30, 60), v: 26 }); }
  }
  // water returns by osmosis where the net pressure is inwards
  if (sh.back) {
    const n = rate('in', 13 * c.Rb / NORMAL.F);
    for (let i = 0; i < n; i++) {
      let f, tries = 0; do { f = Math.random(); tries++; } while (c.net(f) >= 0 && tries < 20);
      if (c.net(f) >= 0) continue;
      const side = Math.random() < 0.5 ? -1 : 1, d = rand(30, 70) + (FL.V - 1) * 24;
      FL.parts.push({ kind: Math.random() < 0.25 ? 'waste' : 'water', x: xAt(f), y: Lo.cy + side * (Lo.hl + Lo.wt + d), side, phase: 'in', t: 0, v: 30 + (-c.net(f)) * 10 });
    }
  }
  // excess tissue fluid drains into the lymph vessel
  if (sh.lymph) {
    const n = rate('lym', 5 * FL.drain * FL.V);
    for (let i = 0; i < n; i++) FL.parts.push({ kind: 'water', x: rand(Lo.x0 + (Lo.x1 - Lo.x0) * 0.35, Lo.x1 - 40), y: Lo.cy + Lo.hl + Lo.wt + rand(14, 40), side: 1, phase: 'lymph', t: 0, v: 40 });
  }
  if (FL.parts.length > 600) FL.parts.splice(0, FL.parts.length - 600);
}
function lymphGeom(Lo) {
  const by = Lo.T.y + Lo.T.h - 26;
  const start = [Lo.x0 + (Lo.x1 - Lo.x0) * 0.42, by - 8];
  return { by, start, end: [Lo.T.x + Lo.T.w, by - 8], r: 11 };
}
function fluidMove(dt, Lo) {
  const lg = lymphGeom(Lo);
  for (const p of FL.parts) {
    p.t += dt;
    if (p.phase === 'out') {
      const edge = Lo.cy + p.side * (Lo.hl + Lo.wt);
      const goal = edge + p.side * p.dist;
      p.y += p.side * p.v * dt; p.x += 6 * dt;
      if ((p.y - goal) * p.side > 0) { p.phase = 'tf'; p.t = 0; }
    } else if (p.phase === 'tf') {
      p.x += Math.sin(p.t * 2 + p.y) * 6 * dt; p.y += Math.cos(p.t * 1.7 + p.x) * 6 * dt;
    } else if (p.phase === 'in') {
      const goal = Lo.cy + p.side * Lo.hl * 0.4;
      p.y -= p.side * p.v * dt;
      if ((p.y - goal) * p.side < 0) { p.phase = 'blood'; p.t = 0; }
    } else if (p.phase === 'blood') { p.x += 60 * dt; }
    else if (p.phase === 'lymph') {
      // move down into the lymph vessel, then along it
      if (p.y < lg.by - 8) { p.y += p.v * dt; p.x += 8 * dt; }
      else { p.y = lerp(p.y, lg.by - 8, 0.2); p.x += 55 * dt; }
    }
  }
  FL.parts = FL.parts.filter(p => (p.phase === 'tf' ? p.t < 2 : p.phase === 'blood' ? p.t < 1.2 : p.t < 9) && p.x < Lo.T.x + Lo.T.w + 10);
}
function drawFluid() {
  const Lo = fluidLayout(), { T, x0, x1, hl, wt, cy } = Lo, c = FL.calc, sh = FL.show;
  const hi = FL.hi, dimFor = k => (!hi ? 1 : hi === k || (hi === 'contents' && (k === 'rbc' || k === 'protein')) ? 1 : 0.25);
  const swell = clamp(FL.V - 1, -0.6, 2.5);
  // tissue fluid around the cells
  ctx.fillStyle = rgba('fluid', clamp(0.45 + 0.18 * swell, 0.2, 0.95));
  ctx.fillRect(T.x, T.y, T.w, T.h);
  // body cells: spread further apart when tissue fluid builds up (oedema)
  const cw = clamp(T.w * 0.09, 46, 96), ch = clamp(T.h * 0.13, 24, 52), gapX = 16 + swell * 14, gapY = 12 + swell * 12;
  const rows = [];
  rows.push(cy - hl - wt - 14 - swell * 10 - ch / 2);
  rows.push(rows[0] - ch - gapY);
  rows.push(cy + hl + wt + 14 + swell * 10 + ch / 2);
  const lg = lymphGeom(Lo);
  ctx.save(); ctx.globalAlpha = hi && hi !== 'cells' ? 0.6 : 1;
  rows.forEach((ry, ri) => {
    if (ry - ch / 2 < T.y + 2 || ry + ch / 2 > lg.by - lg.r - 4 && ri === 2) return;
    for (let x = T.x + 10 + (ri % 2) * (cw / 2); x < T.x + T.w; x += cw + gapX) {
      rr(x, ry - ch / 2, cw, ch, 12); ctx.fillStyle = CSS.cell; ctx.fill(); ctx.strokeStyle = CSS['cell-edge']; ctx.lineWidth = 1; ctx.stroke();
      dot(x + cw / 2, ry, Math.min(cw, ch) * 0.16, 'nucleus', 0.75);
    }
  });
  ctx.restore();
  // lymph vessel (blind-ended) along the bottom
  ctx.save(); ctx.globalAlpha = dimFor('lymph') === 1 || hi === null ? 1 : 0.35;
  const lx0 = lg.start[0], lx1 = lg.end[0], ly = lg.by - 8, lr = lg.r;
  rr(lx0, ly - lr, lx1 - lx0 + 20, 2 * lr, lr); ctx.fillStyle = rgba('lymph', 0.18); ctx.fill(); ctx.strokeStyle = CSS.lymph; ctx.lineWidth = 2.5; ctx.stroke();
  // flaps at the openings
  for (let k = 0; k < 4; k++) { const fx = lx0 + 30 + k * 36; ctx.beginPath(); ctx.moveTo(fx, ly - lr); ctx.lineTo(fx + 10, ly - lr + 7); ctx.strokeStyle = CSS.lymph; ctx.lineWidth = 2; ctx.stroke(); }
  ctx.restore();
  // capillary wall: endothelial cells with gaps
  const grd = ctx.createLinearGradient(x0, 0, x1, 0);
  grd.addColorStop(0, CSS.plasma); grd.addColorStop(1, mix('plasma', 'stage', 0.35));
  ctx.fillStyle = grd; ctx.fillRect(x0, cy - hl, x1 - x0, 2 * hl);
  const cellL = 64, gap = 5;
  for (const sgn of [-1, 1]) for (let x = x0; x < x1; x += cellL + gap) {
    const w = Math.min(cellL, x1 - x);
    rr(x, sgn < 0 ? cy - hl - wt : cy + hl, w, wt, 3); ctx.fillStyle = CSS.endo; ctx.fill();
  }
  // tapering ends
  // blood contents
  for (const b of FL.blood) {
    const x = lerp(x0, x1, b.f), y = cy + b.u * hl * 0.6;
    if (b.kind === 'rbc') rbc2d(x, y, Math.min(13, hl * 0.4), 0, dimFor('rbc'));
    else dot(x, y, clamp(hl * 0.15, 4.5, 7), 'protein', dimFor('protein'));
  }
  // moving fluid and solutes
  for (const p of FL.parts) {
    const a = (p.phase === 'tf' ? Math.min(1, 2 - p.t) : p.phase === 'blood' ? Math.max(0, 1 - p.t) : 1);
    const k = p.kind;
    const dimk = k === 'water' ? (p.phase === 'lymph' ? dimFor('lymph') : dimFor('water')) : k === 'solute' ? dimFor('water') : k === 'protein' ? dimFor('protein') : dimFor('water');
    const sc = clamp(hl / 26, 1, 1.6);
    dot(p.x, p.y, (k === 'protein' ? 4.5 : k === 'solute' ? 2.6 : 2.3) * sc, k, a * dimk);
  }
  // net pressure arrows
  if (sh.arrows) {
    for (let k = 0; k < 7; k++) {
      const f = (k + 0.5) / 7, x = lerp(x0, x1, f), n = sh.pullKnown ? c.net(f) : (FL.pa + (FL.pv - FL.pa) * f) - c.piEff;
      if (!sh.pullKnown && n <= 0) continue;
      // arrow length is proportional to the net pressure at that point
      const L = clamp(Math.abs(n) * hl * 1.05, 8, hl * 2.8), aw = clamp(hl * 0.19, 4, 9), hd = aw * 3.6;
      for (const sgn of [-1, 1]) {
        const y0 = cy + sgn * (hl + wt + 4), col = n > 0 ? 'water' : 'protein';
        const [ya, yb] = n > 0 ? [y0, y0 + sgn * L] : [y0 + sgn * L, y0];
        arrow(x, ya, x, yb, 'surface', aw + 4, hd + 4, 0.85);
        arrow(x, ya, x, yb, col, aw, hd, 1);
      }
    }
  }
  // labels
  pill('Arterial end', x0 + 4, cy - hl - wt - 74, { align: 'left', color: 'blood' });
  pill('Venous end', x1 - 4, cy - hl - wt - 74, { align: 'right', color: 'collagen' });
  pill('Blood flow →', (x0 + x1) / 2, cy, { size: 11.5, alpha: 0.9 });
  pill('Lymph vessel', lg.start[0] + 70, lg.by - 8, { alpha: dimFor('lymph') === 1 || !hi ? 1 : 0.5 });
  if (hi === 'contents') pill('Red cells and plasma proteins are too big to leave', (x0 + x1) / 2, cy + hl + wt + 26, { hi: true });
  // tissue fluid gauge
  const gx = T.x + 6, gy = T.y + T.h - 50;
  const vol = FL.V, status = vol > 1.6 ? 'Swelling (oedema)' : vol > 1.2 ? 'Building up' : vol < 0.8 ? 'Less than normal' : 'Normal';
  if (sh.gauge) {
    rr(gx, gy, 210, 44, 10); ctx.fillStyle = CSS.surface; ctx.fill(); ctx.strokeStyle = CSS.line; ctx.lineWidth = 1; ctx.stroke();
    txt('Tissue fluid', gx + 10, gy + 13, { size: 11.5, color: 'muted' });
    txt(status, gx + 200, gy + 13, { size: 11.5, weight: 700, color: vol > 1.6 ? 'bad' : 'ink', align: 'right' });
    rr(gx + 10, gy + 26, 190, 8, 4); ctx.fillStyle = CSS.sunken; ctx.fill();
    rr(gx + 10, gy + 26, 190 * clamp(vol / 3, 0.02, 1), 8, 4); ctx.fillStyle = vol > 1.6 ? CSS.bad : CSS.water; ctx.fill();
    ctx.fillStyle = CSS.ink; ctx.fillRect(gx + 10 + 190 / 3, gy + 23, 1.5, 14);
  }
  if (Lo.C) drawFluidChart(Lo.C);
}
function drawFluidChart(b) {
  const c = FL.calc, sh = FL.show, yMax = 8;
  axes(b, { yMax, yStep: 2, title: 'Pressures along the capillary', yLabel: 'kPa', xLabels: [['Arterial end', b.x + 34], ['Venous end', b.x + b.w - 30]] });
  const X = f => b.x + f * b.w, Y = v => b.y + b.h - clamp(v, 0, yMax) / yMax * b.h;
  const push = f => FL.pa + (FL.pv - FL.pa) * f - c.piEff;
  if (sh.pull && sh.cross) {
    // shade the two regions
    ctx.save();
    ctx.beginPath(); for (let i = 0; i <= 50; i++) { const f = i / 50; ctx.lineTo(X(f), Y(Math.max(push(f), c.pull))); } for (let i = 50; i >= 0; i--) ctx.lineTo(X(i / 50), Y(c.pull)); ctx.closePath();
    ctx.fillStyle = rgba('water', 0.18); ctx.fill();
    ctx.beginPath(); for (let i = 0; i <= 50; i++) { const f = i / 50; ctx.lineTo(X(f), Y(Math.min(push(f), c.pull))); } for (let i = 50; i >= 0; i--) ctx.lineTo(X(i / 50), Y(c.pull)); ctx.closePath();
    ctx.fillStyle = rgba('protein', 0.16); ctx.fill();
    ctx.restore();
    if (c.cross > 0.02 && c.cross < 0.98) {
      const xc = X(c.cross);
      ctx.save(); ctx.setLineDash([4, 4]); ctx.strokeStyle = CSS.ink; ctx.beginPath(); ctx.moveTo(xc, b.y); ctx.lineTo(xc, b.y + b.h); ctx.stroke(); ctx.restore();
      txt('Fluid forced out', (b.x + xc) / 2, b.y + 10, { size: 12, weight: 700, color: 'water', align: 'center' });
      txt('Water returns', (xc + b.x + b.w) / 2, b.y + 10, { size: 12, weight: 700, color: 'protein', align: 'center' });
    }
  }
  ctx.beginPath(); for (let i = 0; i <= 50; i++) ctx.lineTo(X(i / 50), Y(push(i / 50)));
  ctx.strokeStyle = CSS.blood; ctx.lineWidth = 2.6; ctx.stroke();
  txt('Hydrostatic pressure (pushes fluid out)', X(0.02), Y(push(0.02)) - 12, { size: 12, weight: 700, color: 'blood' });
  if (sh.pull) {
    ctx.beginPath(); ctx.moveTo(X(0), Y(c.pull)); ctx.lineTo(X(1), Y(c.pull)); ctx.strokeStyle = CSS.protein; ctx.lineWidth = 2.6; ctx.stroke();
    txt('Pull of water potential (draws water in)', X(0.98), Y(c.pull) - 12, { size: 12, weight: 700, color: 'protein', align: 'right' });
  }
}
const PRESETS = {
  normal: { pa: 4.6, pv: 2.1, cp: 70, ct: 6, pi: 0, drain: 1 },
  highbp: { pa: 6.4, pv: 3.0, cp: 70, ct: 6, pi: 0, drain: 1 },
  lowprotein: { pa: 4.6, pv: 2.1, cp: 34, ct: 6, pi: 0, drain: 1 },
  leaky: { pa: 4.6, pv: 2.1, cp: 66, ct: 30, pi: 0, drain: 1 },
  lymph: { pa: 4.6, pv: 2.1, cp: 70, ct: 6, pi: 0, drain: 0.05 },
};
function applyPreset(name) {
  const p = PRESETS[name];
  for (const k of ['pa', 'pv', 'cp', 'ct', 'pi']) $('#' + k).value = p[k];
  Object.assign(FL, p);
  $$('#presets [data-preset]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.preset === name)));
  $$('[data-lymph]').forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.lymph === p.drain)));
  showFluidOutputs();
}
$('#presets').addEventListener('click', e => { const b = e.target.closest('[data-preset]'); if (b) applyPreset(b.dataset.preset); });
for (const k of ['pa', 'pv', 'cp', 'ct', 'pi']) $('#' + k).addEventListener('input', e => {
  FL[k] = +e.target.value;
  if (k === 'pa' && FL.pv > FL.pa) { FL.pv = FL.pa; $('#pv').value = FL.pv; }
  if (k === 'pv' && FL.pv > FL.pa) { FL.pa = FL.pv; $('#pa').value = FL.pa; }
  $$('#presets [data-preset]').forEach(b => b.setAttribute('aria-pressed', 'false'));
  showFluidOutputs();
});
document.addEventListener('click', e => {
  const b = e.target.closest('[data-lymph]'); if (!b) return;
  FL.drain = +b.dataset.lymph;
  $$('[data-lymph]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
  showFluidOutputs();
});
function showFluidOutputs() {
  $('#paOut').textContent = FL.pa.toFixed(1) + ' kPa';
  $('#pvOut').textContent = FL.pv.toFixed(1) + ' kPa';
  $('#cpOut').textContent = `${FL.cp} g dm⁻³`;
  $('#ctOut').textContent = `${FL.ct} g dm⁻³`;
  $('#piOut').textContent = FL.pi.toFixed(1) + ' kPa';
}
function showFluidReadings() {
  const c = FL.calc; if (!c) return;
  const f = v => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(1) + ' kPa';
  $('#netA').textContent = f(c.net(0)) + (c.net(0) > 0 ? ' out' : ' in');
  $('#netV').textContent = f(c.net(1)) + (c.net(1) > 0 ? ' out' : ' in');
  const ret = c.F > 0 ? Math.min(100, c.Rb / c.F * 100) : 100;
  $('#retOut').textContent = c.F > 0.001 ? Math.round(ret) + '%' : 'none forced out';
  const lym = c.F > 0.001 ? FL.drain * FL.V * NET_NORMAL / c.F * 100 : 0;
  $('#lymOut').textContent = Math.round(lym) + '%';
  const vol = FL.V, volEl = $('#volOut');
  volEl.textContent = vol > 1.6 ? 'Swelling (oedema)' : vol > 1.15 ? 'Building up' : vol < 0.85 ? 'Lower than normal' : 'Normal';
  volEl.classList.toggle('warn', vol > 1.6);
  // explanation
  const why = [];
  if (FL.pa > 5.2) why.push('<b>High blood pressure</b> at the arterial end forces <b>more fluid out</b>.');
  if (FL.pv > 2.8) why.push('Higher pressure at the venous end means <b>less water returns</b>.');
  if (FL.cp < 55) why.push('With <b>fewer plasma proteins</b>, the water potential of the blood is <b>less negative</b>, so <b>less water returns by osmosis</b>.');
  if (FL.cp > 85) why.push('<b>More plasma protein</b> lowers the water potential of the blood, so <b>more water returns</b>.');
  if (FL.ct > 14) why.push('<b>Proteins in the tissue fluid</b> lower its water potential, so <b>less water returns</b> to the blood.');
  if (FL.pi > 0.6) why.push('Higher <b>tissue fluid pressure</b> pushes back, so <b>less fluid is forced out</b>.');
  if (FL.drain < 0.5) why.push('<b>Lymph cannot drain away</b> the extra fluid, so it <b>builds up</b>.');
  let lead;
  if (vol > 1.6) lead = 'Tissue fluid is building up: <b>oedema</b> (swelling).';
  else if (vol > 1.15) lead = 'More tissue fluid is forming than is being removed.';
  else if (vol < 0.85) lead = 'Less tissue fluid is forming than normal.';
  else lead = 'Fluid formed at the arterial end is balanced by fluid returned at the venous end and drained as lymph.';
  const html = lead + (why.length ? `<ul>${why.map(w => `<li>${w}</li>`).join('')}</ul>` : '');
  if ($('#fluidNotice').innerHTML !== html) $('#fluidNotice').innerHTML = html;
}
TABS.fluid = {
  steps: [
    { title: 'Blood arrives at high pressure', show: { chart: true, arrows: false }, hi: null, text: 'At the <b>arterial end</b> of a capillary, the blood is under high <b>hydrostatic pressure</b> (about 4.6 kPa), produced by the heart contracting.' },
    { title: 'Fluid is forced out', show: { chart: true, arrows: true, out: true }, hi: 'water', text: 'The pressure forces <b>water</b> and small molecules (<b>glucose, amino acids, fatty acids, ions and oxygen</b>) out through the gaps in the capillary wall. This fluid is <b>tissue fluid</b>. It bathes the cells.' },
    { title: 'Cells and proteins stay behind', show: { chart: true, arrows: true, out: true }, hi: 'contents', text: '<b>Red blood cells</b>, platelets and large <b>plasma proteins</b> are too big to pass through the gaps, so they <b>stay in the blood</b>.' },
    { title: 'The blood has a lower water potential', show: { chart: true, arrows: true, out: true, pull: true }, hi: null, text: 'The plasma proteins left behind give the blood a <b>lower water potential</b> than the tissue fluid. This creates a pull that tends to draw water <b>back in by osmosis</b>.' },
    { title: 'Pressure falls along the capillary', show: { chart: true, arrows: true, out: true, pull: true, cross: true, pullKnown: true }, hi: null, text: 'As fluid is lost, the <b>hydrostatic pressure falls</b> along the capillary. Past the balance point, it is <b>smaller</b> than the pull of the water potential gradient.' },
    { title: 'Water returns by osmosis', show: { chart: true, arrows: true, out: true, back: true, pull: true, cross: true, pullKnown: true }, hi: null, text: 'At the <b>venous end</b>, water moves back into the capillary <b>by osmosis</b>, down its water potential gradient. Carbon dioxide and other waste diffuse back in too.' },
    { title: 'The rest drains into the lymph', show: { chart: true, arrows: true, out: true, back: true, lymph: true, pull: true, cross: true, pullKnown: true, gauge: true }, hi: 'lymph', text: 'Not all of the fluid returns. The rest drains into <b>lymph vessels</b> and is carried back to the blood, joining veins near the heart. If it builds up, the tissue swells (<b>oedema</b>).' },
    { title: 'Explore', show: { chart: true, arrows: true, out: true, back: true, lymph: true, pull: true, cross: true, pullKnown: true, gauge: true }, hi: null, text: 'Try a <b>situation</b> or change the blood and tissue fluid. Predict whether more or less tissue fluid will form, then watch the <b>arrows</b>, the <b>graph</b> and the <b>tissue fluid gauge</b>.' },
  ],
  applyStep(st) { FL.show = st.show; FL.hi = st.hi; if (!st.show.out) FL.parts = []; },
  enter() { glCanvas.style.visibility = 'hidden'; c2.style.visibility = 'visible'; },
  frame(dt) {
    fluidSim(dt);
    const Lo = fluidLayout();
    fluidSpawn(dt, Lo); fluidMove(dt, Lo);
    drawFluid();
    if (Math.floor(S.time * 4) !== Math.floor((S.time - 0.016) * 4)) showFluidReadings();
  },
};
showFluidOutputs(); fluidSim(0);

/* ================================================================== */
/* Quick questions                                                      */
/* ================================================================== */
const QUIZ = {
  structure: [
    ['Which feature of an artery wall helps to even out blood pressure?', ['The thick muscle layer', 'The elastic layer, which stretches and recoils', 'The valves'], 1, 'Elastic tissue stretches when the ventricle contracts and recoils when it relaxes, smoothing the pressure.'],
    ['Why do arterioles have a relatively thick muscle layer?', ['To withstand the highest pressure', 'To constrict or dilate, controlling blood flow into capillaries', 'To allow diffusion through the wall'], 1, 'Contracting narrows the lumen and reduces flow; relaxing widens it and increases flow.'],
    ['Why do veins have valves?', ['Blood pressure is low, so blood could flow backwards', 'Blood pressure is high', 'To speed blood up into the capillaries'], 0, 'The low pressure in veins means blood could flow back; valves close to prevent this.'],
  ],
  pressure: [
    ['What happens to blood pressure if the artery wall becomes stiffer?', ['Systolic rises and diastolic falls', 'Both fall', 'No change'], 0, 'Without stretch and recoil, pressure swings more: higher peaks and lower troughs.'],
    ['Why does arterial pressure not fall to zero between heartbeats?', ['The ventricle contracts all the time', 'The elastic layer recoils and pushes blood on', 'Valves in arteries hold it in'], 1, 'Recoil of the stretched elastic tissue maintains pressure during diastole.'],
    ['Where does blood pressure fall most steeply?', ['In the arteries', 'In the arterioles', 'In the veins'], 1, 'Narrow arterioles give high resistance, so pressure falls most across them.'],
  ],
  beds: [
    ['Why is blood flow slowest in the capillaries?', ['Each capillary is narrow', 'Their total cross-sectional area is the largest', 'They are furthest from the heart'], 1, 'The same volume flows per second through a much larger total area, so velocity falls.'],
    ['Slow flow in capillaries is useful because…', ['it gives more time for exchange', 'it stops red cells being damaged', 'it raises blood pressure'], 0, 'More time allows more diffusion of oxygen, glucose and carbon dioxide.'],
    ['Which is NOT a reason why capillary beds are good exchange surfaces?', ['A wall one cell thick', 'A large surface area', 'A thick muscle layer'], 2, 'Capillaries have no muscle layer; a thin wall gives a short diffusion distance.'],
  ],
  fluid: [
    ['At the arterial end, fluid leaves the capillary because…', ['the hydrostatic pressure is greater than the pull of the water potential gradient', 'the water potential of the blood is higher', 'plasma proteins pull it out'], 0, 'High hydrostatic pressure forces fluid out through gaps in the wall.'],
    ['Why does water return at the venous end?', ['The capillary wall pumps it in', 'Hydrostatic pressure is lower and plasma proteins give the blood a lower water potential', 'Tissue fluid has more proteins'], 1, 'Water moves in by osmosis once the hydrostatic pressure falls below the pull of the water potential gradient.'],
    ['A person with very low plasma protein develops swollen ankles. Why?', ['More red cells leave the blood', 'Less water returns to the blood by osmosis, so tissue fluid builds up', 'Their blood pressure rises'], 1, 'Fewer proteins make the water potential of the blood less negative, so less water returns.'],
  ],
};
for (const [key, qs] of Object.entries(QUIZ)) {
  const box = $(`[data-quiz="${key}"]`);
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
  if (t !== 'structure') { glCanvas.style.visibility = 'hidden'; labelsEl.style.display = 'none'; }
  TABS[t].enter();
  renderSteps();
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
  S.speed = +b.dataset.speed;
  $$('[data-speed]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
}));
function setPaused(p) {
  S.paused = p;
  $('#pauseBtn').innerHTML = p
    ? '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 5v14l12-7z"/></svg>'
    : '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>';
  $('#pauseBtn').setAttribute('aria-label', p ? 'Play' : 'Pause');
}
$('#pauseBtn').addEventListener('click', () => setPaused(!S.paused));
window.addEventListener('keydown', e => {
  if (/INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName || '')) return;
  if (e.key === 'Escape' && document.body.classList.contains('focus')) setFocus(false);
  else if (e.key === 'ArrowRight') goStep(S.step[S.tab] + 1);
  else if (e.key === 'ArrowLeft') goStep(S.step[S.tab] - 1);
  else if (e.key === 'p' || e.key === 'P') setPaused(!S.paused);
  else if (e.key === 'f' || e.key === 'F') setFocus(!document.body.classList.contains('focus'));
});
$$('[data-opt]').forEach(b => b.addEventListener('click', () => {
  const k = b.dataset.opt; ST[k] = !ST[k]; b.setAttribute('aria-checked', String(ST[k]));
}));
$('#themeBtn').addEventListener('click', () => {
  const dark = !document.documentElement.classList.contains('dark');
  document.documentElement.classList.toggle('dark', dark);
  try { localStorage.setItem('tsf_theme', dark ? 'dark' : 'light'); } catch { }
  readTheme(); TABS.structure.recolor();
});

function resize() {
  W = stage.clientWidth; H = stage.clientHeight; if (!W || !H) return;
  DPR = Math.min(devicePixelRatio || 1, 2);
  renderer.setSize(W, H, false);
  camera.aspect = W / H; camera.updateProjectionMatrix();
  c2.width = Math.round(W * DPR); c2.height = Math.round(H * DPR);
  if (S.tab === 'structure') frameCamera(true);
}
new ResizeObserver(resize).observe(stage);
new ResizeObserver(() => { if (S.tab === 'structure' && !ST.cam) frameCamera(true); }).observe($('#cap'));

let last = performance.now();
function loop(now) {
  const rdt = Math.min(0.05, (now - last) / 1000); last = now;
  const dt = S.paused ? 0 : rdt * S.speed;
  S.time += dt;
  if (S.tab !== 'structure') {
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.fillStyle = CSS.stage; ctx.fillRect(0, 0, W, H);
  }
  TABS[S.tab].frame(dt, rdt);
  requestAnimationFrame(loop);
}

buildStepLists();
resize();
const start = (location.hash || '').slice(1);
switchTab(TABS[start] ? start : 'structure');
requestAnimationFrame(loop);

// For automated checks only
window.__bv = { S, PR, BD, FL, ST, goStep, switchTab, setFocus };
