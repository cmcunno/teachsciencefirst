// Antimicrobials & Aseptic Technique (A-level Biology required practical)
// Tabs 1, 2 and 4 use three.js (stored in ./vendor). All the models are built in code below.
// Tab 3 draws the plate on a 2D canvas with a ruler you can move.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const ease = t => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const TAU = Math.PI * 2;
// small seeded random numbers, so a plate looks the same every time it is drawn
function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

/* ================================================================== */
/* Shared state and theme                                              */
/* ================================================================== */
const S = { tab: 'method', speed: 1, paused: false, step: { method: 0, lab: 0, measure: 0, check: 0 }, time: 0 };
const OPT = { labels: true, microbes: true, diff: false };
const stage = $('#stage'), glCanvas = $('#gl'), c2 = $('#c2'), ctx = c2.getContext('2d');
const labelsEl = $('#labels'), leaders = $('#leaders'), hud = $('#hud');
let W = 1, H = 1, DPR = 1;
const CSS = {};
const THEME_KEYS = ['page', 'surface', 'sunken', 'ink', 'muted', 'faint', 'line', 'line-strong', 'accent', 'accent-soft', 'good', 'bad', 'stage', 'stage-grid', 'anti'];
function readTheme() { const cs = getComputedStyle(document.documentElement); for (const k of THEME_KEYS) CSS[k] = cs.getPropertyValue('--' + k).trim(); }
readTheme();
const FONT = '"Plus Jakarta Sans", system-ui, -apple-system, "Segoe UI", sans-serif';
const isDark = () => document.documentElement.classList.contains('dark');

/* ================================================================== */
/* The science: growth of the lawn and size of each zone               */
/* ================================================================== */
const MICROBES = {
  ecoli: { name: 'E. coli', tmin: 8, topt: 37, tmax: 45, lawn: '#f3efe4', speck: ['#fbf9f3', '#e2dccd', '#ebe5d6'],
    note: 'Gram negative. An outer membrane keeps some antibiotics, such as penicillin, out of the cell.' },
  mluteus: { name: 'M. luteus', tmin: 10, topt: 30, tmax: 39, lawn: '#f6df63', speck: ['#fbe98c', '#e9c94a', '#f1d75a'],
    note: 'Gram positive. A thick cell wall but no outer membrane. Its colonies are yellow.' },
};
const ANTIBIOTICS = [
  { name: 'Sterile water', short: 'W', d: { ecoli: 6, mluteus: 6 } },
  { name: 'Penicillin', short: 'P', d: { ecoli: 6, mluteus: 29 } },
  { name: 'Streptomycin', short: 'S', d: { ecoli: 19, mluteus: 16 } },
  { name: 'Tetracycline', short: 'T', d: { ecoli: 21, mluteus: 25 } },
];
const MIC = { ecoli: 12, mluteus: 6 };     // lowest antiseptic concentration (%) that stops growth
const DISC_MM = 6, PLATE_MM = 90, LAWN_R = 42.5, DISC_RING = 23;
const DISC_POS = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]) => [a * DISC_RING / Math.SQRT2, b * DISC_RING / Math.SQRT2]);
const LETTERS = ['A', 'B', 'C', 'D'];

const LAB = { microbe: 'ecoli', iv: 'conc', conc: [0, 25, 50, 100], temp: 25, hours: 0, seed: 7,
  ase: { bench: true, sterile: true, lid: true, tape: true } };

// growth rate relative to 25 °C
function rate(m, T) {
  const M = MICROBES[m];
  const r = T => (T <= M.tmin || T >= M.tmax ? 0 : T <= M.topt ? (T - M.tmin) / (M.topt - M.tmin) : (M.tmax - T) / (M.tmax - M.topt));
  return r(T) / r(25);
}
// how dense the lawn is (0 to 1) after a number of hours
function lawnAt(m, T, hours) {
  const e = hours * rate(m, T), f = x => 1 / (1 + Math.exp(-(x - 15) / 3.2)), f0 = f(0);
  return clamp((f(e) - f0) / (1 - f0), 0, 1);
}
// final diameter of the clear zone (mm), including the 6 mm disc
function zoneDiameter(m, iv, k, conc, T) {
  let d;
  if (iv === 'type') d = ANTIBIOTICS[k].d[m];
  else d = conc > MIC[m] ? DISC_MM + 5.2 * Math.log(conc / MIC[m]) : DISC_MM;
  // cooler plates: bacteria grow more slowly, so the antimicrobial spreads further before the lawn forms
  const fT = clamp(1 + 0.012 * (25 - T), 0.82, 1.2);
  return DISC_MM + (d - DISC_MM) * fT;
}
// The plate as it is now: zones, discs and any contamination
function plateModel(hours = LAB.hours, C = LAB) {
  const m = C.microbe, R = rng(C.seed * 7919 + 3);
  const lawn = lawnAt(m, C.temp, hours);
  const discs = DISC_POS.map(([x, y], k) => {
    const ideal = zoneDiameter(m, C.iv, k, C.conc[k], C.temp);
    const jitter = ideal > DISC_MM + 0.5 ? (R() - 0.5) * 1.2 : 0;
    const d = Math.round((ideal + jitter) * 10) / 10;
    return { x, y, d, label: C.iv === 'type' ? ANTIBIOTICS[k].short : LETTERS[k], ph: [R() * TAU, R() * TAU] };
  });
  return { lawn, discs, microbe: m, contam: contaminants(C), hours };
}
function contaminants(C = LAB) {
  const R = rng(C.seed * 31 + 11), out = [];
  const spot = () => { for (;;) { const a = R() * TAU, r = Math.sqrt(R()) * 38; const x = Math.cos(a) * r, y = Math.sin(a) * r; if (DISC_POS.every(([dx, dy]) => Math.hypot(x - dx, y - dy) > 5)) return [x, y]; } };
  const add = (n, kind, rmin, rmax, colors) => { for (let i = 0; i < n; i++) { const [x, y] = spot(); out.push({ x, y, r: rmin + R() * (rmax - rmin), kind, color: colors[Math.floor(R() * colors.length)], ph: R() * TAU }); } };
  if (!C.ase.bench) add(3, 'colony', 1.2, 2.2, ['#f4f1e8', '#e9dcc0']);
  if (!C.ase.sterile) {
    add(3, 'colony', 1.5, 2.6, ['#e98a84', '#f2b25c', '#f4f1e8']);
    // some land inside the zones: these microbes are not affected by the antimicrobial
    DISC_POS.slice(2).forEach(([x, y]) => out.push({ x: x + 4.5, y: y - 2.5, r: 1.6, kind: 'colony', color: '#e98a84', ph: 0 }));
  }
  if (!C.ase.lid) { add(3, 'mould', 3, 5.5, ['#7f9a5a', '#6f8bb0', '#9aa86a']); add(2, 'colony', 1.2, 2, ['#f4f1e8']); }
  if (!C.ase.tape) {
    for (let i = 0; i < 2; i++) { const y = -20 + i * 34 + (R() - 0.5) * 8; out.push({ x: -36, y, x2: 36, y2: y + (R() - 0.5) * 14, kind: 'smear', r: 2.2, ph: R() * TAU }); }
    add(1, 'mould', 3, 4, ['#7f9a5a']);
  }
  return out;
}

/* ================================================================== */
/* Painting a plate onto a canvas (used as the agar texture)           */
/* ================================================================== */
const TEX = 1024, PX = TEX / PLATE_MM;
const lawnPatterns = {};
function lawnPattern(m) {
  if (lawnPatterns[m]) return lawnPatterns[m];
  const c = document.createElement('canvas'); c.width = c.height = TEX; const g = c.getContext('2d'), M = MICROBES[m], R = rng(m.length * 97);
  g.fillStyle = M.lawn; g.fillRect(0, 0, TEX, TEX);
  for (let i = 0; i < 14; i++) {   // gentle mottling
    const x = R() * TEX, y = R() * TEX, r = 60 + R() * 160, gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, R() < 0.5 ? 'rgba(255,255,255,0.08)' : 'rgba(120,90,30,0.04)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  for (let i = 0; i < 14000; i++) { g.fillStyle = M.speck[i % 3]; g.globalAlpha = 0.35 + R() * 0.5; g.beginPath(); g.arc(R() * TEX, R() * TEX, 0.6 + R() * 1.6, 0, TAU); g.fill(); }
  g.globalAlpha = 1;
  return (lawnPatterns[m] = c);
}
const tmpC = document.createElement('canvas'); tmpC.width = tmpC.height = TEX; const tmpG = tmpC.getContext('2d');
const mm = v => TEX / 2 + v * PX;
// zig-zag path of the loop across the plate (mm), up to fraction u of the way
const STREAK_ROWS = 10;
function streakPath(u) {
  const pts = [], n = STREAK_ROWS, s = u * n;
  for (let r = 0; r <= Math.min(n - 1, Math.floor(s)); r++) {
    const y = -36 + 72 * r / (n - 1), w = Math.sqrt(Math.max(0, 40 * 40 - y * y)), f = r < Math.floor(s) ? 1 : s - r;
    const x0 = r % 2 ? w : -w, x1 = r % 2 ? -w : w;
    pts.push([x0, y], [lerp(x0, x1, f), y]);
  }
  return pts;
}
function streakPoint(u) { const p = streakPath(Math.max(0.001, u)); return p[p.length - 1]; }
// outline of a zone: very slightly uneven, like a real one
function zonePath(g, z, R, grow = 0) {
  g.beginPath();
  for (let i = 0; i <= 72; i++) {
    const a = i / 72 * TAU, w = 1 + 0.012 * Math.sin(3 * a + z.ph[0]) + 0.008 * Math.sin(7 * a + z.ph[1]);
    const r = (R * w + grow) * PX, x = mm(z.x) + Math.cos(a) * r, y = mm(z.y) + Math.sin(a) * r;
    i ? g.lineTo(x, y) : g.moveTo(x, y);
  }
  g.closePath();
}
/* P: { lawn 0–1, discs [{x,y,d,label}], discsShown, contam, streak 0–2 (loop passes), diff 0–1, hours } */
function paintPlate(g, P) {
  g.clearRect(0, 0, TEX, TEX);
  // agar
  const ag = g.createRadialGradient(TEX / 2, TEX / 2, 0, TEX / 2, TEX / 2, TEX / 2);
  ag.addColorStop(0, '#d9bc6c'); ag.addColorStop(0.9, '#d2b262'); ag.addColorStop(1, '#bf9f55');
  g.fillStyle = ag; g.fillRect(0, 0, TEX, TEX);
  const shown = P.discsShown ?? 4;
  // streaks of culture left by the loop (two passes, the second at right angles)
  if (P.streak > 0 && P.lawn < 0.6) {
    g.save(); g.globalAlpha = 0.7 * (1 - P.lawn / 0.6); g.strokeStyle = '#f8edc6'; g.lineWidth = 1.3 * PX; g.lineCap = g.lineJoin = 'round';
    [0, 1].forEach(pass => {
      const u = clamp(P.streak - pass, 0, 1); if (u <= 0) return;
      g.beginPath();
      streakPath(u).forEach(([x, y], i) => { const [X, Y] = pass ? [y, -x] : [x, y]; i ? g.lineTo(mm(X), mm(Y)) : g.moveTo(mm(X), mm(Y)); });
      g.stroke();
    });
    g.restore();
  }
  // lawn, with the zones cut out
  if (P.lawn > 0.003) {
    tmpG.globalCompositeOperation = 'source-over'; tmpG.clearRect(0, 0, TEX, TEX);
    tmpG.save(); tmpG.beginPath(); tmpG.arc(TEX / 2, TEX / 2, LAWN_R * PX, 0, TAU); tmpG.clip();
    tmpG.drawImage(lawnPattern(P.microbe), 0, 0); tmpG.restore();
    tmpG.globalCompositeOperation = 'destination-out';
    P.discs.forEach((z, k) => {
      if (k >= shown) return;
      tmpG.globalAlpha = 0.45; zonePath(tmpG, z, z.d / 2, 0.35); tmpG.fill();
      tmpG.globalAlpha = 1; zonePath(tmpG, z, z.d / 2); tmpG.fill();
    });
    // condensation drips carry bacteria across the zones
    tmpG.globalCompositeOperation = 'source-over';
    for (const c of P.contam || []) if (c.kind === 'smear') {
      tmpG.save(); tmpG.globalAlpha = 0.85; tmpG.strokeStyle = MICROBES[P.microbe].lawn; tmpG.lineWidth = c.r * 2 * PX; tmpG.lineCap = 'round';
      tmpG.beginPath(); tmpG.moveTo(mm(c.x), mm(c.y));
      tmpG.bezierCurveTo(mm(c.x * 0.3), mm(c.y + 6 * Math.sin(c.ph)), mm(c.x2 * 0.3), mm(c.y2 - 6), mm(c.x2), mm(c.y2)); tmpG.stroke(); tmpG.restore();
    }
    g.save(); g.globalAlpha = Math.min(1, P.lawn * 1.05); g.drawImage(tmpC, 0, 0); g.restore();
  }
  // where the antimicrobial has spread (concentration falls with distance from the disc)
  if (P.diff > 0) {
    P.discs.forEach((z, k) => {
      if (k >= shown || z.d <= DISC_MM + 0.2) return;
      const reach = (DISC_MM / 2 + (z.d / 2 - DISC_MM / 2) * 1.6) * P.diff;
      const gr = g.createRadialGradient(mm(z.x), mm(z.y), DISC_MM / 2 * PX, mm(z.x), mm(z.y), Math.max(DISC_MM / 2 + 0.1, reach) * PX);
      gr.addColorStop(0, 'rgba(47,127,193,0.55)'); gr.addColorStop(0.6, 'rgba(47,127,193,0.22)'); gr.addColorStop(1, 'rgba(47,127,193,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(mm(z.x), mm(z.y), reach * PX, 0, TAU); g.fill();
    });
  }
  // contaminant colonies and moulds
  const cg = P.lawn > 0 ? smooth(0.15, 0.9, P.lawn) : 0;
  if (cg > 0) for (const c of P.contam || []) {
    if (c.kind === 'smear') continue;
    const r = c.r * cg * PX, x = mm(c.x), y = mm(c.y);
    if (c.kind === 'mould') {
      g.save(); g.globalAlpha = 0.95;
      for (let i = 0; i < 40; i++) { const a = i / 40 * TAU + c.ph; g.strokeStyle = 'rgba(250,250,245,0.8)'; g.lineWidth = 1.4; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * r * (0.9 + 0.2 * Math.sin(i * 1.7)), y + Math.sin(a) * r * (0.9 + 0.2 * Math.sin(i * 1.7))); g.stroke(); }
      const gr = g.createRadialGradient(x, y, 0, x, y, r * 0.75); gr.addColorStop(0, c.color); gr.addColorStop(1, 'rgba(255,255,255,0.7)');
      g.fillStyle = gr; g.beginPath(); g.arc(x, y, r * 0.75, 0, TAU); g.fill(); g.restore();
    } else {
      g.save(); g.fillStyle = 'rgba(0,0,0,0.12)'; g.beginPath(); g.arc(x + 1.5, y + 2, r, 0, TAU); g.fill();
      const gr = g.createRadialGradient(x - r * 0.3, y - r * 0.3, 0, x, y, r); gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.4, c.color); gr.addColorStop(1, c.color);
      g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); g.restore();
    }
  }
  // the paper discs
  P.discs.forEach((z, k) => {
    if (k >= shown) return;
    const x = mm(z.x), y = mm(z.y), r = DISC_MM / 2 * PX;
    g.save(); g.fillStyle = 'rgba(0,0,0,0.16)'; g.beginPath(); g.arc(x + 2, y + 3, r, 0, TAU); g.fill();
    g.fillStyle = '#fbfbf8'; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
    g.strokeStyle = 'rgba(0,0,0,0.12)'; g.lineWidth = 2; g.stroke();
    g.fillStyle = '#3a4250'; g.font = `700 ${Math.round(r * 0.95)}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(z.label, x, y + 1);
    g.restore();
  });
}

/* ================================================================== */
/* Step player                                                         */
/* ================================================================== */
const TABS = {};
function renderSteps() {
  const T = TABS[S.tab], i = S.step[S.tab], st = T.steps[i], n = T.steps.length;
  $('#stepNum').textContent = `Step ${i + 1} of ${n}`;
  $('#stepTitle').textContent = st.title;
  $('#stepText').innerHTML = typeof st.text === 'function' ? st.text() : st.text;
  $('#prevBtn').disabled = i === 0;
  $('#nextBtn').textContent = i === n - 1 ? 'Start again ↺' : 'Next →';
  $('#dots').innerHTML = T.steps.map((s, k) => `<button aria-label="Step ${k + 1}: ${s.title}" ${k === i ? 'aria-current="step"' : ''} data-go="${k}"></button>`).join('');
  $$(`[data-steps="${S.tab}"] button`).forEach((b, k) => {
    if (k === i) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
    b.classList.toggle('done', k < i);
  });
  T.applyStep?.(st, i);
}
function goStep(i) { const n = TABS[S.tab].steps.length; S.step[S.tab] = (i + n) % n; renderSteps(); }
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
/* three.js scene: bench, lights, camera                               */
/* ================================================================== */
const renderer = new THREE.WebGLRenderer({ canvas: glCanvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(34, 1, 0.5, 400);
const controls = new OrbitControls(camera, glCanvas);
controls.enableDamping = true; controls.dampingFactor = 0.1; controls.enablePan = false;
controls.minDistance = 6; controls.maxDistance = 140; controls.maxPolarAngle = Math.PI * 0.47;
scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8178, 1.4));
const keyLight = new THREE.DirectionalLight(0xffffff, 2.0); keyLight.position.set(-20, 60, 40); scene.add(keyLight);
const rim = new THREE.DirectionalLight(0xffffff, 0.5); rim.position.set(30, 20, -40); scene.add(rim);
const flameLight = new THREE.PointLight(0x6f9cff, 0, 30); scene.add(flameLight);

// The lab bench: a long worktop with a tiled wall behind it
const benchMat = new THREE.MeshStandardMaterial({ color: 0x39414b, roughness: 0.75 });
const bench = new THREE.Mesh(new THREE.BoxGeometry(340, 4, 70), benchMat); bench.position.set(0, -2, -5); scene.add(bench);
const wallTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
  g.fillStyle = '#e9e6df'; g.fillRect(0, 0, 128, 128); g.strokeStyle = '#d3cfc6'; g.lineWidth = 3; g.strokeRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(34, 6); t.colorSpace = THREE.SRGBColorSpace; return t;
})();
const wall = new THREE.Mesh(new THREE.PlaneGeometry(340, 60), new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.9 })); wall.position.set(0, 30, -40); scene.add(wall);
function setBackground() { scene.background = new THREE.Color(CSS.stage); scene.fog = new THREE.Fog(CSS.stage, 120, 320); }
setBackground();

/* ---------- materials ---------- */
const MAT = {
  glass: new THREE.MeshStandardMaterial({ color: 0xe4f1f4, transparent: true, opacity: 0.26, roughness: 0.05, metalness: 0.1, depthWrite: false, side: THREE.DoubleSide }),
  glassEdge: new THREE.MeshStandardMaterial({ color: 0xcfe2e8, transparent: true, opacity: 0.5, roughness: 0.1, depthWrite: false, side: THREE.DoubleSide }),
  metal: new THREE.MeshStandardMaterial({ color: 0xb9bec4, roughness: 0.3, metalness: 0.85 }),
  dark: new THREE.MeshStandardMaterial({ color: 0x23272d, roughness: 0.6 }),
  white: new THREE.MeshStandardMaterial({ color: 0xf4f2ee, roughness: 0.6 }),
  agarSide: new THREE.MeshStandardMaterial({ color: 0xe3c97f, transparent: true, opacity: 0.85, roughness: 0.3 }),
  broth: new THREE.MeshStandardMaterial({ color: 0xd4b75a, transparent: true, opacity: 0.8, roughness: 0.2 }),
  ethanol: new THREE.MeshStandardMaterial({ color: 0xdbeef5, transparent: true, opacity: 0.35, roughness: 0.05, depthWrite: false }),
  pink: new THREE.MeshStandardMaterial({ color: 0xd9579a, transparent: true, opacity: 0.6, roughness: 0.1, depthWrite: false }),
  cap: new THREE.MeshStandardMaterial({ color: 0x2f62b8, roughness: 0.45 }),
  tape: new THREE.MeshStandardMaterial({ color: 0xf1e3a0, transparent: true, opacity: 0.85, roughness: 0.6, side: THREE.DoubleSide }),
  plastic: new THREE.MeshStandardMaterial({ color: 0xf3f6f7, transparent: true, opacity: 0.8, roughness: 0.3 }),
  cloth: new THREE.MeshStandardMaterial({ color: 0x4e8fd0, roughness: 0.95 }),
  bag: new THREE.MeshStandardMaterial({ color: 0xf08a24, transparent: true, opacity: 0.75, roughness: 0.6, side: THREE.DoubleSide }),
  flameOuter: new THREE.MeshBasicMaterial({ color: 0x4d7dff, transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false }),
  flameInner: new THREE.MeshBasicMaterial({ color: 0x1d4cff, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false }),
  burn: new THREE.MeshBasicMaterial({ color: 0xffa43a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }),
};
const lathe = (pts, mat, seg = 64) => new THREE.Mesh(new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg), mat);
const cyl = (r, h, mat, seg = 40, open = false) => new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, seg, 1, open), mat);
const box = (w, h, d, mat) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

/* ---------- a Petri dish of agar ---------- */
function makeDish() {
  const root = new THREE.Group(), flip = new THREE.Group(); root.add(flip); flip.position.y = 0.72;
  const body = new THREE.Group(); body.position.y = -0.72; flip.add(body);
  body.add(lathe([[0, 0], [4.5, 0], [4.5, 1.25], [4.42, 1.25], [4.42, 0.07], [0, 0.07]], MAT.glass));
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = TEX;
  const tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const agarMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.35 });
  const top = new THREE.Mesh(new THREE.CircleGeometry(4.41, 72), agarMat); top.rotation.x = -Math.PI / 2; top.position.y = 0.62; body.add(top);
  const bot = new THREE.Mesh(new THREE.CircleGeometry(4.41, 72), agarMat); bot.rotation.x = Math.PI / 2; bot.position.y = 0.075; body.add(bot);
  const side = cyl(4.41, 0.55, MAT.agarSide, 72, true); side.position.y = 0.345; body.add(side);
  // lid, hinged at the back so it can be lifted at an angle
  const lidPivot = new THREE.Group(); lidPivot.position.set(0, 0.45, -4.66); body.add(lidPivot);
  const lid = lathe([[0, 1.42], [4.66, 1.42], [4.66, 0.45], [4.58, 0.45], [4.58, 1.36], [0, 1.36]], MAT.glass); lid.position.set(0, -0.45, 4.66); lidPivot.add(lid);
  const lidRim = new THREE.Mesh(new THREE.TorusGeometry(4.66, 0.03, 6, 96), MAT.glassEdge); lidRim.rotation.x = Math.PI / 2; lidRim.position.set(0, 0.97, 4.66); lidPivot.add(lidRim);
  const baseRim = new THREE.Mesh(new THREE.TorusGeometry(4.5, 0.03, 6, 96), MAT.glassEdge); baseRim.rotation.x = Math.PI / 2; baseRim.position.y = 0.01; body.add(baseRim);
  // two short strips of tape, or tape all the way round (a mistake)
  const tapes = [-1, 1].map(s => { const t = box(0.06, 1.25, 1.6, MAT.tape); t.position.set(s * 4.69, 0.75, 0); body.add(t); return t; });
  const seal = cyl(4.7, 0.7, MAT.tape, 72, true); seal.position.y = 0.8; seal.visible = false; body.add(seal);
  // label written on the base
  const labelTex = canvasTex(512, 512, (g, w, h) => {
    g.translate(w / 2, h / 2); g.font = `600 34px "Comic Sans MS", "Segoe Print", cursive`; g.fillStyle = '#1d3a8a'; g.textAlign = 'center';
    const arc = (s, r, a0) => { [...s].forEach((ch, i) => { g.save(); g.rotate(a0 + i * 0.085); g.translate(0, -r); g.fillText(ch, 0, 0); g.restore(); }); };
    arc('E. coli  25°C  10 Dec', 214, -0.75);
  });
  const label = new THREE.Mesh(new THREE.CircleGeometry(4.4, 48), new THREE.MeshBasicMaterial({ map: labelTex, transparent: true, depthWrite: false, opacity: 0 }));
  label.rotation.x = Math.PI / 2; label.position.y = -0.005; body.add(label);
  return { root, flip, body, lidPivot, canvas, g: canvas.getContext('2d'), tex, tapes, seal, label, last: '' };
}
function updateDish(D, P) {
  const key = JSON.stringify([P.lawn.toFixed(3), P.discsShown ?? 4, P.streak?.toFixed(3), P.diff?.toFixed(2), P.discs.map(d => d.d + d.label), P.microbe, P.contam.length, P.contam[0]?.x]);
  if (key === D.last) return; D.last = key;
  paintPlate(D.g, P); D.tex.needsUpdate = true;
}

/* ---------- Bunsen burner ---------- */
function makeBunsen() {
  const g = new THREE.Group();
  const base = cyl(2.6, 0.7, MAT.dark, 48); base.position.y = 0.35; g.add(base);
  const barrel = cyl(0.55, 11.5, MAT.metal); barrel.position.y = 6.4; g.add(barrel);
  const collar = cyl(0.72, 1.1, MAT.metal); collar.position.y = 1.9; g.add(collar);
  const hole = cyl(0.25, 0.1, MAT.dark, 16); hole.rotation.z = Math.PI / 2; hole.position.set(0.72, 1.9, 0); g.add(hole);
  const inlet = cyl(0.22, 3, MAT.metal, 16); inlet.rotation.z = Math.PI / 2; inlet.position.set(-1.8, 1.0, 0); g.add(inlet);
  const hose = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(-3.2, 1, 0), new THREE.Vector3(-6, 0.4, 2), new THREE.Vector3(-10, 0.3, -6), new THREE.Vector3(-12, 0.3, -30)]), 40, 0.35, 10), new THREE.MeshStandardMaterial({ color: 0xc8582f, roughness: 0.6 }));
  g.add(hose);
  const flame = new THREE.Group(); flame.position.y = 12.15; g.add(flame);
  const outer = new THREE.Mesh(new THREE.ConeGeometry(0.85, 6.5, 32, 1, true), MAT.flameOuter); outer.position.y = 3.25; flame.add(outer);
  const inner = new THREE.Mesh(new THREE.ConeGeometry(0.5, 2.3, 32, 1, true), MAT.flameInner); inner.position.y = 1.15; flame.add(inner);
  return { g, flame, on: 0, top: 12.15 };
}
/* ---------- glass universal bottle of broth culture ---------- */
function makeBottle() {
  const g = new THREE.Group();
  g.add(lathe([[0, 0], [1.4, 0], [1.45, 0.3], [1.45, 6.2], [1.0, 6.9], [0.85, 7.1], [0.85, 8.2], [0.75, 8.2], [0.75, 7.15], [1.35, 6.2], [1.35, 0.1], [0, 0.1]], MAT.glass));
  const broth = cyl(1.34, 3.2, MAT.broth, 40); broth.position.y = 1.7; g.add(broth);
  const cap = new THREE.Group(); cap.position.y = 7.6; g.add(cap);
  const c = cyl(1.0, 1.2, MAT.cap, 40); c.position.y = 0.6; cap.add(c);
  const lbl = new THREE.Mesh(new THREE.CylinderGeometry(1.47, 1.47, 2.2, 40, 1, true, -0.9, 1.8), new THREE.MeshStandardMaterial({ map: canvasTex(256, 128, (x, w, h) => { x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.fillStyle = '#222'; x.font = 'italic 700 40px Georgia'; x.textAlign = 'center'; x.fillText('E. coli', w / 2, 58); x.font = '600 26px sans-serif'; x.fillText('broth culture', w / 2, 98); }) }));
  lbl.position.y = 3.6; g.add(lbl);
  return { g, cap, neck: new THREE.Vector3(0, 8.2, 0) };
}
/* ---------- inoculating loop: the ring is at the origin, the wire and handle run along +x ---------- */
function makeLoop() {
  const g = new THREE.Group();
  const wire = new THREE.MeshStandardMaterial({ color: 0x9a9da2, roughness: 0.35, metalness: 0.8, emissive: 0xff4a10, emissiveIntensity: 0 });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.045, 8, 28), wire); ring.rotation.x = Math.PI / 2; g.add(ring);
  const w = cyl(0.045, 6, wire, 8); w.rotation.z = Math.PI / 2; w.position.x = 0.28 + 3; g.add(w);
  const handle = cyl(0.32, 8, new THREE.MeshStandardMaterial({ color: 0x2b3a55, roughness: 0.5 }), 20); handle.rotation.z = Math.PI / 2; handle.position.x = 0.28 + 6 + 4; g.add(handle);
  const film = new THREE.Mesh(new THREE.CircleGeometry(0.25, 20), new THREE.MeshStandardMaterial({ color: 0xe9d68a, transparent: true, opacity: 0.75, side: THREE.DoubleSide }));
  film.rotation.x = -Math.PI / 2; film.visible = false; g.add(film);
  return { g, wire, film, setGlow(v) { wire.emissiveIntensity = v * 2.2; wire.color.setRGB(lerp(0.6, 1, v), lerp(0.62, 0.35, v), lerp(0.64, 0.2, v)); } };
}
/* ---------- forceps ---------- */
function makeForceps() {
  const g = new THREE.Group();
  [-1, 1].forEach(s => { const a = box(0.12, 10, 0.32, MAT.metal); a.position.set(s * 0.22, 5, 0); a.rotation.z = s * 0.025; g.add(a); });
  const burn = new THREE.Mesh(new THREE.ConeGeometry(0.4, 2, 16, 1, true), MAT.burn.clone()); burn.position.y = 1; g.add(burn);
  const disc = cyl(0.3, 0.06, MAT.white, 24); disc.rotation.x = Math.PI / 2; disc.position.set(0, -0.1, 0); disc.visible = false; g.add(disc);
  return { g, burn, disc };
}
/* ---------- beaker (ethanol or disinfectant) ---------- */
function makeBeaker(liquidMat, r = 2.4, h = 6.5, level = 3) {
  const g = new THREE.Group();
  g.add(lathe([[0, 0], [r, 0], [r, h], [r + 0.25, h + 0.1], [r - 0.08, h + 0.1], [r - 0.08, 0.1], [0, 0.1]], MAT.glass));
  const liq = cyl(r - 0.1, level, liquidMat, 40); liq.position.y = level / 2 + 0.1; g.add(liq);
  return { g, top: h };
}
/* ---------- spotting tile with discs soaking in each solution ---------- */
function makeTile() {
  const g = new THREE.Group();
  const t = box(10, 0.8, 3.4, MAT.white); t.position.y = 0.4; g.add(t);
  const tints = [0xe8f3f8, 0xbcd8ee, 0x86b9e3, 0x4d93d2];
  const wells = tints.map((c, k) => {
    const x = -3.6 + k * 2.4;
    const w = cyl(0.9, 0.05, new THREE.MeshStandardMaterial({ color: c, roughness: 0.2 }), 32); w.position.set(x, 0.81, 0); g.add(w);
    const d = cyl(0.3, 0.06, MAT.white, 24); d.position.set(x, 0.85, 0); g.add(d);
    return { x, disc: d };
  });
  return { g, wells };
}
const makeCloth = () => { const m = box(5, 0.35, 3.6, MAT.cloth); m.geometry.translate(0, 0.17, 0); return m; };
function makeSpray() {
  const g = new THREE.Group();
  const b = cyl(1.5, 7, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4 }), 32); b.position.y = 3.5; g.add(b);
  const lbl = new THREE.Mesh(new THREE.CylinderGeometry(1.52, 1.52, 3, 32, 1, true, -0.8, 1.6), new THREE.MeshStandardMaterial({ map: canvasTex(256, 128, (x, w, h) => { x.fillStyle = '#2b8048'; x.fillRect(0, 0, w, h); x.fillStyle = '#fff'; x.font = '700 34px sans-serif'; x.textAlign = 'center'; x.fillText('Disinfectant', w / 2, 74); }) }));
  lbl.position.y = 3.4; g.add(lbl);
  const neck = cyl(0.6, 1.2, MAT.dark, 20); neck.position.y = 7.6; g.add(neck);
  const head = box(1.1, 1.4, 3, MAT.dark); head.position.set(0, 8.7, 0.8); g.add(head);
  const nozzle = cyl(0.2, 0.6, MAT.dark, 12); nozzle.rotation.x = Math.PI / 2; nozzle.position.set(0, 8.9, 2.5); g.add(nozzle);
  return g;
}
function makeIncubator() {
  const g = new THREE.Group(), shell = new THREE.MeshStandardMaterial({ color: 0xeeece6, roughness: 0.6, side: THREE.DoubleSide });
  const w = 26, h = 16, d = 16, t = 0.8;
  [[0, h / 2, -d / 2, w, h, t], [-w / 2, h / 2, 0, t, h, d], [w / 2, h / 2, 0, t, h, d], [0, h, 0, w, t, d], [0, 0, 0, w, t, d]].forEach(([x, y, z, a, b, c]) => { const m = box(a, b, c, shell); m.position.set(x, y, z); g.add(m); });
  const door = box(w - 1, h - 1, 0.2, new THREE.MeshStandardMaterial({ color: 0xcfe3ea, transparent: true, opacity: 0.16, roughness: 0.05, depthWrite: false })); door.position.set(0, h / 2, d / 2); g.add(door);
  const shelf = box(w - 2, 0.25, d - 2, MAT.metal); shelf.position.y = 4; g.add(shelf);
  const dispC = document.createElement('canvas'); dispC.width = 256; dispC.height = 96;
  const dispT = new THREE.CanvasTexture(dispC); dispT.colorSpace = THREE.SRGBColorSpace;
  const disp = new THREE.Mesh(new THREE.PlaneGeometry(5, 1.9), new THREE.MeshBasicMaterial({ map: dispT })); disp.position.set(w / 2 - 4, h + 1.6, d / 2 - 0.5); g.add(disp);
  const dispBox = box(6, 2.6, 1, MAT.dark); dispBox.position.set(w / 2 - 4, h + 1.6, d / 2 - 1.1); g.add(dispBox);
  const setTemp = T => { const x = dispC.getContext('2d'); x.fillStyle = '#10161c'; x.fillRect(0, 0, 256, 96); x.fillStyle = T > 30 ? '#ff6b5e' : '#6df0a0'; x.font = '700 60px monospace'; x.textAlign = 'center'; x.fillText(`${T.toFixed(1)}°C`, 128, 70); dispT.needsUpdate = true; };
  setTemp(25);
  return { g, shelfY: 4.13, setTemp };
}
function makeRuler3D() {
  const tex = canvasTex(1024, 160, (x, w, h) => {
    x.fillStyle = 'rgba(255,255,255,0.9)'; x.fillRect(0, 0, w, h); x.fillStyle = '#1c2430'; x.font = '600 26px sans-serif'; x.textAlign = 'center';
    for (let i = 0; i <= 150; i++) { const X = 12 + i * (w - 24) / 150, L = i % 10 === 0 ? 60 : i % 5 === 0 ? 42 : 26; x.fillRect(X - 1, 0, 2, L); if (i % 10 === 0) x.fillText(String(i / 10), X, 96); }
  });
  const m = new THREE.Mesh(new THREE.BoxGeometry(15.6, 0.08, 2.4), [MAT.plastic, MAT.plastic, new THREE.MeshStandardMaterial({ map: tex, transparent: true, opacity: 0.92 }), MAT.plastic, MAT.plastic, MAT.plastic]);
  return m;
}
function makeBag() { return lathe([[0, 0], [5.5, 0.2], [6.5, 4], [6.2, 10], [5.6, 12], [5.8, 12.4]], MAT.bag, 40); }

/* ---------- microbes in the air (exaggerated) ---------- */
const AIR_N = 160;
const airGeo = new THREE.BufferGeometry(); airGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(AIR_N * 3), 3));
const airDot = canvasTex(64, 64, (g) => { const gr = g.createRadialGradient(32, 32, 0, 32, 32, 30); gr.addColorStop(0, 'rgba(120,170,60,1)'); gr.addColorStop(0.5, 'rgba(110,160,50,0.85)'); gr.addColorStop(1, 'rgba(110,160,50,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); });
const air = new THREE.Points(airGeo, new THREE.PointsMaterial({ map: airDot, size: 0.9, transparent: true, depthWrite: false, opacity: 0.9 }));
air.frustumCulled = false; scene.add(air);
const airP = Array.from({ length: AIR_N }, () => ({ p: new THREE.Vector3((Math.random() - 0.5) * 50, Math.random() * 24, (Math.random() - 0.5) * 30 - 2), v: new THREE.Vector3() }));
function updateAir(dt, flamePos, flameOn) {
  const a = airGeo.attributes.position.array;
  airP.forEach((q, i) => {
    const p = q.p, dx = flamePos.x - p.x, dz = flamePos.z - p.z, dxz = Math.hypot(dx, dz);
    // gentle drift
    q.v.x += (Math.random() - 0.5) * dt * 1.2; q.v.z += (Math.random() - 0.5) * dt * 1.2; q.v.y += (Math.random() - 0.52) * dt * 1.2;
    if (flameOn > 0.3) {
      // air is drawn in towards the flame and rises above it (convection)
      const pull = 3.2 * flameOn / (1 + dxz * 0.12);
      if (p.y < flamePos.y + 6) { q.v.x += dx / (dxz + 0.1) * pull * dt; q.v.z += dz / (dxz + 0.1) * pull * dt; }
      const col = Math.exp(-(dxz * dxz) / 30);
      q.v.y += (2 + 30 * col) * flameOn * dt * (p.y > flamePos.y - 6 ? 1 : 0.35);
    }
    q.v.multiplyScalar(1 - dt * 1.4);
    p.addScaledVector(q.v, dt * 4);
    if (p.y > 34 || p.y < 0.3 || Math.abs(p.x) > 30 || p.z > 16 || p.z < -22) { p.set((Math.random() - 0.5) * 50, 1 + Math.random() * 18, (Math.random() - 0.5) * 30 - 2); q.v.set(0, 0, 0); }
    a[i * 3] = p.x; a[i * 3 + 1] = p.y; a[i * 3 + 2] = p.z;
  });
  airGeo.attributes.position.needsUpdate = true;
}

/* ---------- labels ---------- */
const labelEls = [];
let LABELS = [];
function setLabels(list) { LABELS = list || []; }
function project(v) { const p = v.clone().project(camera); return { x: (p.x + 1) / 2 * W, y: (1 - p.y) / 2 * H, z: p.z }; }
function drawLabels() {
  const lines = [], on = OPT.labels && glCanvas.style.visibility !== 'hidden';
  LABELS.forEach((L, i) => {
    let el = labelEls[i];
    if (!el) { el = document.createElement('div'); el.className = 'label'; labelsEl.appendChild(el); labelEls[i] = el; }
    const show = on && (L.when ? L.when() : true);
    if (!show) { el.style.display = 'none'; return; }
    const a = project(typeof L.at === 'function' ? L.at() : L.at);
    if (a.z > 1) { el.style.display = 'none'; return; }
    const txt = typeof L.text === 'function' ? L.text() : L.text;
    if (el._t !== txt) { el.textContent = txt; el._t = txt; }
    el.style.display = '';
    const k = Math.min(1, W / 900), hw = el.offsetWidth / 2 + 6;
    const x = clamp(a.x + (L.dx || 0) * k, hw, W - hw), y = clamp(a.y + (L.dy || 0) * Math.max(k, 0.7), 60, H - 40);
    el.style.left = x + 'px'; el.style.top = y + 'px';
    el.classList.toggle('hi', !!L.hi);
    if (L.dx || L.dy) lines.push([a.x, a.y, x, y]);
  });
  for (let i = LABELS.length; i < labelEls.length; i++) labelEls[i].style.display = 'none';
  leaders.innerHTML = on ? lines.map(([x1, y1, x2, y2]) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="var(--faint)" stroke-width="1.3"/><circle cx="${x1}" cy="${y1}" r="3" fill="var(--ink)"/>`).join('') : '';
}

/* ---------- camera moves ---------- */
const CAM = { from: null, to: null, t: 1 };
function camGo(pos, target, instant = false) {
  const to = { p: new THREE.Vector3(...pos), q: new THREE.Vector3(...target) };
  // fit wider shots on narrow screens
  const aspect = W / H; if (aspect < 1.1) to.p.sub(to.q).multiplyScalar(clamp(1.05 / aspect, 1, 2)).add(to.q);
  CAM.from = { p: camera.position.clone(), q: controls.target.clone() }; CAM.to = to; CAM.t = instant ? 1 : 0;
  if (instant) { camera.position.copy(to.p); controls.target.copy(to.q); }
}
controls.addEventListener('start', () => { CAM.t = 1; });
function updateCam(rdt) {
  if (CAM.t < 1 && CAM.to) {
    CAM.t = Math.min(1, CAM.t + rdt / 1.2); const k = ease(CAM.t);
    camera.position.lerpVectors(CAM.from.p, CAM.to.p, k); controls.target.lerpVectors(CAM.from.q, CAM.to.q, k);
  }
  controls.update();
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
const setPos = (o, v) => o.position.set(v[0], v[1], v[2]);
// camera looking at a target from a distance, raised by an angle (degrees), turned by an azimuth
function camAt(target, dist, elev, az = 0) {
  const e = elev * Math.PI / 180, a = az * Math.PI / 180;
  return [[target[0] + dist * Math.cos(e) * Math.sin(a), target[1] + dist * Math.sin(e), target[2] + dist * Math.cos(e) * Math.cos(a)], target];
}
// keep the 3D view centred in the space above the caption card
function fitView() {
  const c = S.tab === 'measure' ? 0 : $('#cap').offsetHeight + (W < 900 ? 16 : 28);
  const free = Math.max(H * 0.45, H - c);
  camera.setViewOffset(W, free, 0, 0, W, H); camera.updateProjectionMatrix();
}

/* ================================================================== */
/* TAB 1 — The aseptic method, step by step                            */
/* ================================================================== */
const methodG = new THREE.Group(); scene.add(methodG);
const M = {
  dish: makeDish(), bunsen: makeBunsen(), bottle: makeBottle(), loop: makeLoop(), fc: makeForceps(),
  eth: makeBeaker(MAT.ethanol, 2.4, 6.5, 3.2), jar: makeBeaker(MAT.pink, 2.8, 8, 4.5), tile: makeTile(), cloth: makeCloth(), spray: makeSpray(),
  inc: makeIncubator(), ruler: makeRuler3D(), bag: makeBag(),
};
const mist = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({ color: 0xcfe6f3, size: 0.35, transparent: true, opacity: 0.8, depthWrite: false }));
mist.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(60 * 3), 3)); mist.frustumCulled = false;
const HOME = {
  bunsen: [-11, 0, -4], bottle: [8, 0, -7], eth: [13, 0, -1], jar: [19, 0, -9], tile: [9, 0, 7], spray: [-21, 0, 3], cloth: [-17, 0, 7],
  inc: [40, 0, -12], bag: [24, 0, -6], fc: [13.9, 0.4, -0.4], loop: [-2, 9, 8],
};
methodG.add(M.dish.root, M.bunsen.g, M.bottle.g, M.loop.g, M.fc.g, M.eth.g, M.jar.g, M.tile.g, M.cloth, M.spray, M.inc.g, M.ruler, M.bag, mist);
for (const k of ['bunsen', 'bottle', 'eth', 'jar', 'tile', 'spray', 'inc', 'bag']) setPos(M[k].g || M[k], HOME[k]);
const FLAME = new THREE.Vector3(HOME.bunsen[0], 14.2, HOME.bunsen[2]);     // the hottest part of the flame
const METHOD_CFG = { microbe: 'ecoli', iv: 'conc', conc: [0, 25, 50, 100], temp: 25, seed: 7, ase: { bench: true, sterile: true, lid: true, tape: true } };
const discWorld = k => new THREE.Vector3(DISC_POS[k][0] / 10, 0.62, DISC_POS[k][1] / 10);
const dishTop = () => M.dish.root.position.clone().add(new THREE.Vector3(0, 1.45, 0));

function methodWorld(i) {
  const D = M.dish;
  setPos(D.root, [0, 0, 0]); D.body.rotation.y = 0; D.lidPivot.rotation.x = 0;
  D.flip.rotation.x = i >= 8 ? Math.PI : 0;
  D.tapes.forEach(t => { t.visible = i >= 7 || i === 0; t.scale.set(1, 1, 1); });
  D.label.material.opacity = i >= 8 ? 1 : 0;
  M.bunsen.on = i >= 2 && i <= 7 ? 1 : 0;
  const L = M.loop; L.g.visible = i >= 3 && i <= 5; setPos(L.g, HOME.loop); L.g.rotation.set(0, 0, 0.35); L.setGlow(0); L.film.visible = i === 5;
  setPos(M.fc.g, HOME.fc); M.fc.g.rotation.set(0, 0, 0); M.fc.g.visible = i >= 6 && i <= 7; M.fc.burn.material.opacity = 0; M.fc.disc.visible = false;
  M.tile.wells.forEach(w => (w.disc.visible = i <= 5));
  M.tile.g.visible = i >= 5 && i <= 7;
  setPos(M.bottle.g, HOME.bottle); M.bottle.g.rotation.set(0, 0, 0); M.bottle.cap.position.set(0, 7.6, 0); M.bottle.cap.rotation.set(0, 0, 0);
  M.bottle.g.visible = i >= 3 && i <= 7;
  setPos(M.cloth, HOME.cloth); M.cloth.visible = i === 1 || i === 9;
  M.spray.visible = i === 1; M.spray.rotation.set(0, 0, 0); setPos(M.spray, HOME.spray);
  M.jar.g.visible = i >= 3 && i <= 9; M.eth.g.visible = i >= 6 && i <= 7;
  M.ruler.visible = false; M.bag.visible = i === 9; mist.visible = false;
  M.inc.g.visible = i >= 7;
  // plate as it is at the start of this step
  const P = plateModel(i === 0 ? 48 : 0, METHOD_CFG);
  P.discsShown = i === 0 || i > 6 ? 4 : 0; P.streak = i > 5 ? 2 : 0; P.diff = 0;
  return P;
}
function holdOver(obj, k, t, frames) { setPos(obj, kf(t, frames)); }

const METHOD_STEPS = [
  { title: 'The investigation', period: 10, cam: camAt([0, 0.5, 0.5], 24, 55),
    text: 'Bacteria are streaked over the whole agar surface to make a <b>lawn</b>. Paper <b>discs</b> soaked in an antimicrobial are placed on top. Where the antimicrobial stops growth, a clear <b>zone of inhibition</b> forms. The bigger the zone, the more the bacteria were affected.',
    why: '<b>Aseptic technique</b> means working so that <b>only the bacteria you want</b> grow on the plate, and so that they <b>do not escape</b> into the lab.',
    labels: () => [
      { text: 'Lawn of bacteria', at: new THREE.Vector3(0.5, 0.65, 3.2), dx: 120, dy: 70 },
      { text: 'Clear zone of inhibition', at: discWorld(3).add(new THREE.Vector3(0.75, 0, 0.3)), dx: 150, dy: -10 },
      { text: 'Disc soaked in antimicrobial', at: discWorld(2), dx: -150, dy: 60 },
      { text: 'Control disc (sterile water): no zone', at: discWorld(0), dx: -110, dy: -70 },
    ],
    run() {} },
  { title: 'Disinfect the bench', period: 7, cam: camAt([-3, 3, 2], 58, 34),
    text: 'Wash your hands, then <b>disinfect the bench</b> and leave it to work for a few minutes. This kills microorganisms on the surface that could get onto the plate.',
    why: 'Microbes on the bench or your hands could <b>contaminate</b> the plate and grow alongside the bacteria you are testing.',
    labels: () => [{ text: 'Disinfectant', at: () => M.spray.position.clone().add(new THREE.Vector3(0, 8, 0)), dx: -60, dy: -50 }, { text: 'Wipe the whole work area', at: () => M.cloth.position, dx: 40, dy: 70 }],
    run(t) {
      setPos(M.spray, kf(t, [[0, HOME.spray], [0.6, [-12, 9, 6]], [2.2, [-12, 9, 6]], [2.8, HOME.spray]]));
      M.spray.rotation.x = kf(t, [[0, 0], [0.6, 0.5], [2.2, 0.5], [2.8, 0]]);
      mist.visible = t > 0.8 && t < 2.6;
      const a = mist.geometry.attributes.position.array;
      for (let n = 0; n < 60; n++) { const f = ((t * 1.8 + n / 60) % 1); a[n * 3] = -12 + (Math.sin(n * 7.1) * 3) * f; a[n * 3 + 1] = 10 - 9.5 * f; a[n * 3 + 2] = 9 + f * 6 + Math.cos(n * 3.3) * 2 * f; }
      mist.geometry.attributes.position.needsUpdate = true;
      const w = smooth(2.6, 6.6, t), sweep = Math.sin(w * Math.PI * 6);
      setPos(M.cloth, t < 2.6 ? HOME.cloth : [lerp(-17, 14, w), 0, 7 + sweep * 3]);
      M.cloth.rotation.y = sweep * 0.3;
    } },
  { title: 'Light a Bunsen burner', period: 7, cam: camAt([-7, 9, -3], 50, 14, 10),
    text: 'Work <b>close to a Bunsen burner</b> with a blue flame. The flame heats the air above it, which <b>rises</b>. Air, and the microbes it carries, flows up and <b>away from the plate</b> instead of settling on it.',
    why: 'This rising current of air (<b>convection</b>) carries airborne microbes away from your work. The flame is also used to <b>sterilise</b> equipment.',
    labels: () => [{ text: 'Blue flame', at: FLAME, dx: -110, dy: -10 }, { text: 'Hot air rises: microbes are carried up and away', at: FLAME.clone().add(new THREE.Vector3(0, 9, 0)), dx: 160, dy: -10, when: () => OPT.microbes }, { text: 'Work near the flame', at: () => M.dish.root.position.clone().add(new THREE.Vector3(0, 1.4, 0)), dx: 90, dy: 40 }],
    run(t) { M.bunsen.on = smooth(0.4, 1.0, t); } },
  { title: 'Flame the loop', period: 7, cam: camAt([-7, 10, -2], 34, 16, 10),
    text: 'Hold the <b>inoculating loop</b> in the hottest part of the flame, just above the blue cone, until the whole wire <b>glows red hot</b>. Then let it cool for a few seconds. Do not put it down or blow on it.',
    why: 'Red heat <b>kills all microorganisms</b> on the wire. It must cool before it touches the culture, or the heat would kill the bacteria you want to grow. Putting it down or blowing on it would contaminate it again.',
    labels: () => [{ text: 'Red hot: every microbe on the wire is killed', at: () => M.loop.g.position.clone(), dx: -150, dy: 60, when: () => loopGlow > 0.5 }, { text: 'Cooling: held still, not put down', at: () => M.loop.g.position.clone(), dx: 140, dy: 60, when: () => t3 > 4.2 }],
    run(t) {
      t3 = t;
      const L = M.loop, inF = [FLAME.x, FLAME.y - 0.2, FLAME.z], back = [FLAME.x - 4.2, FLAME.y - 1.3, FLAME.z];
      setPos(L.g, kf(t, [[0, HOME.loop], [0.8, inF], [1.4, inF], [3.0, back], [3.6, [-3, 10, 2]], [7, [-3, 10, 2]]]));
      L.g.rotation.z = 0.35;
      loopGlow = smooth(0.9, 1.6, t) * (1 - smooth(3.3, 5.4, t));
      L.setGlow(loopGlow);
    } },
  { title: 'Take a sample of the culture', period: 9, cam: camAt([-2, 8, -4], 46, 18, 4),
    text: 'Loosen the lid of the culture bottle and hold it in your little finger, so it never touches the bench. <b>Pass the neck of the bottle through the flame</b>, dip the cooled loop into the culture, flame the neck again and replace the lid.',
    why: 'Heating the neck kills microbes on the rim, and the upward current of warm air stops microbes from the air <b>falling into the culture</b>.',
    labels: () => [{ text: 'Neck passed through the flame', at: FLAME, dx: -140, dy: 30, when: () => M.bottle.g.rotation.z > 0.6 }, { text: 'Lid held, not put down', at: () => M.bottle.cap.getWorldPosition(new THREE.Vector3()), dx: 110, dy: -40, when: () => M.bottle.cap.position.y > 8 }, { text: 'A film of culture in the loop', at: () => M.loop.g.position.clone(), dx: 120, dy: -40, when: () => M.loop.film.visible }],
    run(t) {
      const B = M.bottle, near = [-4.0, 8.8, -4], past = [-5.9, 8.8, -4], down = [4, 0, -5];
      setPos(B.g, kf(t, [[0, HOME.bottle], [1.0, HOME.bottle], [1.8, near], [2.5, past], [3.2, down], [5.4, down], [6.0, near], [6.6, past], [7.2, down]]));
      B.g.rotation.z = kf(t, [[1.0, 0], [1.8, 0.9], [2.5, 0.9], [3.2, 0], [5.4, 0], [6.0, 0.9], [6.6, 0.9], [7.2, 0]]);
      // the cap is lifted off and held, then screwed back on
      const capUp = kf(t, [[0.2, 0], [0.9, 1], [7.3, 1], [8.0, 0]]);
      B.cap.position.set(capUp * 1.6, 7.6 + capUp * 2.4, capUp * 1.2); B.cap.rotation.z = -capUp * 0.6;
      // the loop dips into the broth, tip down
      const L = M.loop, hold = [-3, 10, 2];
      setPos(L.g, kf(t, [[0, hold], [3.2, hold], [3.8, [4, 9.5, -5]], [4.2, [4, 2.2, -5]], [4.6, [4, 2.2, -5]], [5.1, [4, 10, -5]], [5.6, [1, 9, 1]], [9, [1, 9, 1]]]));
      L.g.rotation.z = kf(t, [[3.2, 0.35], [3.8, 1.25], [5.1, 1.25], [5.6, 0.35]]);
      L.film.visible = t > 4.4;
    } },
  { title: 'Streak the plate', period: 12.5, cam: camAt([2, 3, 0], 32, 40, 8),
    text: 'Lift the lid <b>only slightly, at an angle</b>. Streak the loop gently <b>back and forth across the whole agar</b>, turn the plate through 90° and streak again, so the bacteria will grow as an even <b>lawn</b>. Close the lid, then <b>flame the loop</b> before putting it down.',
    why: 'A small gap for a short time means fewer airborne microbes can <b>settle on the agar</b>. Close streaks in two directions give an even lawn, so zones are fair to compare. Flaming the loop afterwards kills the bacteria left on it.',
    labels: () => [{ text: 'Lid lifted at an angle', at: () => new THREE.Vector3(0, 3.2, 3.2), dx: 140, dy: -50, when: () => M.dish.lidPivot.rotation.x < -0.2 }, { text: 'Turn the plate 90° and streak again', at: () => new THREE.Vector3(0, 0.7, 0), dx: -150, dy: 70, when: () => t5 > 4.6 && t5 < 8.6 }, { text: 'Flame the loop again', at: FLAME, dx: -120, dy: -20, when: () => t5 > 9.6 }],
    run(t, P) {
      t5 = t;
      const L = M.loop, D = M.dish;
      D.lidPivot.rotation.x = kf(t, [[0.4, 0], [0.9, -0.55], [8.6, -0.55], [9.1, 0]]);
      D.body.rotation.y = -Math.PI / 2 * smooth(4.5, 5.2, t);
      const u1 = smooth(1.2, 4.4, t), u2 = smooth(5.3, 8.4, t);
      P.streak = u1 + u2;
      L.film.visible = t < 8.6;
      if (t > 1.2 && t < 8.4 && !(t > 4.4 && t < 5.3)) {
        // the tip follows the zig-zag: second pass in world space while the plate is turned
        const [x, y] = streakPoint(t < 4.4 ? u1 : u2);
        L.g.position.set(x / 10, 0.68, y / 10); L.g.rotation.z = 0.35;
      } else setPos(L.g, kf(t, [[0, [1, 9, 1]], [1.2, [-1.74, 0.68, -3.6]], [4.4, [-1.74, 0.68, 3.6]], [4.85, [-1.74, 2.5, 0]], [5.3, [-1.74, 0.68, -3.6]], [8.4, [-1.74, 0.68, 3.6]], [9.2, [-2, 9, 2]], [9.8, [FLAME.x, FLAME.y - 0.2, FLAME.z]], [11.2, [FLAME.x - 3.5, FLAME.y - 1, FLAME.z]], [12.5, HOME.loop]]));
      loopGlow = smooth(9.8, 10.3, t) * (1 - smooth(11.2, 12.4, t)); L.setGlow(loopGlow);
    } },
  { title: 'Place the discs', period: 13, cam: camAt([1, 3, 1], 46, 38),
    text: 'Sterilise <b>forceps</b> by dipping them in ethanol and flaming them. Use them to place each <b>paper disc</b> (soaked in a different concentration) onto the agar, well apart. One disc is soaked in <b>sterile water</b> as a <b>control</b>.',
    why: 'Spacing the discs out stops the zones overlapping. The <b>control</b> shows that the paper disc itself does not stop growth: any zone is caused by the antimicrobial.',
    labels: () => [{ text: 'Discs soaking in each concentration', at: () => new THREE.Vector3(HOME.tile[0], 1, HOME.tile[2]), dx: 60, dy: 60 }, { text: 'Control: sterile water', at: () => new THREE.Vector3(HOME.tile[0] - 3.6, 1, HOME.tile[2]), dx: -100, dy: 50 }, { text: 'Sterile forceps', at: () => M.fc.g.position.clone().add(new THREE.Vector3(0, 6, 0)), dx: -90, dy: -40, when: () => t6 > 2.6 }],
    run(t, P) {
      t6 = t;
      const F = M.fc, inF = [FLAME.x, FLAME.y - 0.6, FLAME.z];
      F.burn.material.opacity = smooth(1.3, 1.6, t) * (1 - smooth(2.2, 2.6, t)) * (0.75 + 0.25 * Math.sin(t * 40));
      let shown = 0; F.disc.visible = false; let lid = 0;
      if (t < 2.6) setPos(F.g, kf(t, [[0, HOME.fc], [0.5, [HOME.fc[0], 11, HOME.fc[2]]], [1.2, inF], [1.6, inF], [2.2, [-4, 10, 2]], [2.6, [-4, 10, 2]]]));
      else if (t > 12.6) setPos(F.g, kf(t, [[12.6, [2, 9, 3]], [13, HOME.fc]]));
      else {
        const k = Math.min(3, Math.floor((t - 2.6) / 2.5)), u = t - 2.6 - k * 2.5;
        const well = new THREE.Vector3(HOME.tile[0] + M.tile.wells[k].x, 0.95, HOME.tile[2]), dst = discWorld(k);
        const prev = k === 0 ? [-4, 10, 2] : [discWorld(k - 1).x, 5, discWorld(k - 1).z];
        setPos(F.g, kf(u, [[0, prev], [0.5, [well.x, 4, well.z]], [0.8, [well.x, well.y, well.z]], [1.1, [well.x, 5, well.z]], [1.7, [dst.x, 3, dst.z]], [1.95, [dst.x, 0.66, dst.z]], [2.25, [dst.x, 5, dst.z]]]));
        F.disc.visible = u > 0.8 && u < 1.95;
        lid = kf(u, [[1.1, 0], [1.5, -0.55], [2.05, -0.55], [2.45, 0]]);
        shown = k + (u >= 1.95 ? 1 : 0);
        M.tile.wells.forEach((w, j) => (w.disc.visible = j > k || (j === k && u < 0.8)));
      }
      if (t > 12.6) { shown = 4; M.tile.wells.forEach(w => (w.disc.visible = false)); }
      M.dish.lidPivot.rotation.x = lid;
      P.discsShown = shown;
    } },
  { title: 'Tape the lid, label, turn over', period: 7, cam: camAt([0, 1.5, 0], 28, 45),
    text: 'Fix the lid with <b>two short strips of tape</b>, not all the way round. Turn the plate <b>upside down</b> and <b>label the base</b> (the side with the agar) around the edge.',
    why: 'Taping stops the lid coming off, but a gap lets <b>oxygen</b> in. Sealing it completely could allow <b>anaerobic bacteria</b>, including many pathogens, to grow. Upside down, <b>condensation</b> cannot drip onto the agar and spread the bacteria.',
    labels: () => [{ text: 'Two strips of tape only', at: () => M.dish.tapes[1].getWorldPosition(new THREE.Vector3()), dx: 120, dy: -40 }, { text: 'Upside down', at: () => dishTop(), dx: -120, dy: -50, when: () => M.dish.flip.rotation.x > 3 }, { text: 'Label on the base, at the edge', at: () => new THREE.Vector3(-2.5, 1.45, -3), dx: -90, dy: -60, when: () => M.dish.label.material.opacity > 0.5 }],
    run(t) {
      const D = M.dish;
      D.tapes.forEach((tp, k) => tp.scale.set(1, 1, Math.max(0.001, smooth(0.2 + k * 0.7, 0.8 + k * 0.7, t))));
      D.flip.rotation.x = Math.PI * smooth(2.0, 3.4, t);
      setPos(D.root, [0, Math.sin(Math.PI * smooth(2.0, 3.4, t)) * 3, 0]);
      D.label.material.opacity = smooth(3.8, 5.4, t);
      M.bunsen.on = 1 - smooth(5.6, 6.4, t);
    } },
  { title: 'Incubate at 25 °C', period: 10, cam: camAt([40, 8, -10], 48, 14, -8),
    text: 'Incubate the plate <b>upside down at 25 °C</b> for <b>48 hours</b>. The bacteria divide and form a lawn, except where the antimicrobial has spread far enough to stop them.',
    why: 'In a school lab the maximum is <b>25 °C</b>. Human pathogens grow best at body temperature (37 °C), so a cooler incubator makes it <b>less likely that harmful bacteria grow</b>.',
    labels: () => [{ text: 'Lawn grows; clear zones appear', at: () => M.dish.root.position.clone().add(new THREE.Vector3(1.5, 1.5, 1)), dx: -170, dy: -80, when: () => incHours > 14 }, { text: 'Incubator at 25 °C', at: () => new THREE.Vector3(HOME.inc[0] + 9, 17.6, HOME.inc[2] + 7.5), dx: 110, dy: -30 }],
    run(t, P) {
      const on = [HOME.inc[0], HOME.inc[1] + M.inc.shelfY, HOME.inc[2] + 1];
      setPos(M.dish.root, kf(t, [[0, [0, 0, 0]], [0.6, [0, 6, 0]], [1.6, [on[0], on[1] + 6, 6]], [2.4, on]]));
      incHours = 48 * smooth(2.6, 8.4, t);
      Object.assign(P, plateModel(incHours, METHOD_CFG)); P.discsShown = 4; P.streak = 2; P.diff = 0;
    } },
  { title: 'Measure, then dispose safely', period: 10, cam: camAt([6, 2, -1], 36, 36),
    text: 'Measure the <b>diameter</b> of each clear zone with a ruler, <b>across the base</b>, without opening the plate (tab 3). Afterwards, put used plates in a bag to be <b>autoclaved</b>, and disinfect the bench again.',
    why: 'Keeping the lid on stops the bacteria you grew from <b>escaping</b>. An autoclave heats everything to <b>121 °C under pressure</b>, which kills all microbes, including spores.',
    labels: () => [{ text: 'Measure through the base, lid on', at: () => M.ruler.position.clone(), dx: -140, dy: -60, when: () => M.ruler.visible }, { text: 'Autoclave bag', at: () => new THREE.Vector3(HOME.bag[0], 11, HOME.bag[2]), dx: 80, dy: -50 }, { text: 'Disinfect the bench again', at: () => M.cloth.position, dx: -40, dy: 60, when: () => t9 > 6 }],
    run(t, P) {
      t9 = t;
      Object.assign(P, plateModel(48, METHOD_CFG)); P.discsShown = 4; P.streak = 2; P.diff = 0;
      M.ruler.visible = t < 3.3;
      const d3 = discWorld(3), half = zoneDiameter('ecoli', 'conc', 3, 100, 25) / 20;
      M.ruler.position.set(d3.x - half + 7.8 - 0.06 + Math.sin(t * 1.5) * 0.02, 1.5, d3.z);   // zero mark at the zone edge (plate is upside down)
      setPos(M.dish.root, kf(t, [[3.4, [0, 0, 0]], [4.2, [4, 9, -2]], [5.0, [HOME.bag[0], 9, HOME.bag[2]]], [5.6, [HOME.bag[0], 3, HOME.bag[2]]]]));
      M.dish.root.visible = t < 5.7;
      const w = smooth(6, 9.6, t), sweep = Math.sin(w * Math.PI * 6);
      setPos(M.cloth, t < 6 ? HOME.cloth : [lerp(-17, 12, w), 0, 7 + sweep * 3]);
    } },
];
let t3 = 0, t5 = 0, t6 = 0, t9 = 0, incHours = 0, loopGlow = 0;
const methodPlate = { P: null, i: -1, t: 0 };
TABS.method = {
  steps: METHOD_STEPS,
  enter() { methodG.visible = true; },
  exit() { methodG.visible = false; M.dish.root.visible = true; hud.classList.remove('on'); },
  applyStep(st, i) {
    methodPlate.i = i; methodPlate.t = 0; M.dish.root.visible = true;
    camGo(...st.cam); setLabels(st.labels());
    $('#whyNote').innerHTML = st.why;
  },
  frame(dt) {
    const i = methodPlate.i, st = METHOD_STEPS[i];
    methodPlate.t = (methodPlate.t + dt) % st.period;
    const P = methodWorld(i);
    st.run(methodPlate.t, P);
    updateDish(M.dish, P);
    animateFlame(M.bunsen, S.time);
    // incubator display and time
    if (i === 8) { hud.innerHTML = `<div>Incubator <b>25 °C</b></div><div>Time <b>${Math.round(incHours)} h</b></div>`; hud.classList.add('on'); }
    else hud.classList.remove('on');
    air.visible = OPT.microbes && i >= 2 && i <= 6;
    if (air.visible) updateAir(dt, FLAME, M.bunsen.on);
  },
};
function animateFlame(B, time) {
  B.flame.visible = B.on > 0.02;
  const f = 1 + Math.sin(time * 31) * 0.04 + Math.sin(time * 17) * 0.03;
  B.flame.scale.set(B.on, B.on * f, B.on);
  flameLight.position.copy(B.g.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 14, 0)));
  flameLight.intensity = B.on * 60;
}

/* ================================================================== */
/* TAB 2 — Investigate: change the variables and incubate              */
/* ================================================================== */
const labG = new THREE.Group(); labG.position.set(-70, 0, 0); scene.add(labG); labG.visible = false;
const LD = makeDish(); labG.add(LD.root);
LD.tapes.forEach(t => (t.visible = true));
const card = box(20, 0.1, 16, new THREE.MeshStandardMaterial({ color: 0x15181c, roughness: 0.9 })); card.position.y = -0.04; labG.add(card);
LD.root.position.y = 0.02;
const labWorld = (x, y) => new THREE.Vector3(-70 + x / 10, 0.68, y / 10);
let labPlay = null;     // hours we are incubating towards
let labPlate = plateModel();
function refreshLab() {
  labPlate = plateModel(LAB.hours);
  labPlate.discsShown = 4; labPlate.streak = 2;
  labPlate.diff = OPT.diff ? Math.min(1, Math.sqrt(LAB.hours / 20) + 0.15) : 0;
  updateDish(LD, labPlate);
  showLabOutputs();
}
const isContaminated = () => Object.values(LAB.ase).some(v => !v);
function showLabOutputs() {
  $('#tempOut').textContent = `${LAB.temp} °C`;
  $('#timeOut').textContent = `${Math.round(LAB.hours)} h`;
  $('#temp').value = LAB.temp; $('#time').value = Math.round(LAB.hours);
  const tw = $('#tempWarn');
  tw.hidden = LAB.temp <= 25;
  tw.textContent = 'Above 25 °C is not allowed in school labs: bacteria that cause disease in humans could grow.';
  $('#microbeNote').textContent = MICROBES[LAB.microbe].note;
  $$('.discctl').forEach((row, k) => { row.querySelector('output').textContent = `${LAB.conc[k]}%`; row.querySelector('input').value = LAB.conc[k]; });
  $('#concCtl').hidden = LAB.iv !== 'conc'; $('#typeCtl').hidden = LAB.iv !== 'type';
  $$('[data-microbe]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.microbe === LAB.microbe)));
  $$('[data-iv]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.iv === LAB.iv)));
  $$('[data-ase]').forEach(b => b.setAttribute('aria-checked', String(LAB.ase[b.dataset.ase])));
  $('#incBtn').textContent = labPlay != null ? 'Incubating…' : LAB.hours >= 48 ? 'Incubate again from 0 h' : 'Incubate for 48 hours';
  $('#labNotice').innerHTML = labNoticeText();
}
function labNoticeText() {
  const P = labPlate, m = MICROBES[LAB.microbe];
  const lines = [];
  if (LAB.hours < 1) lines.push('The plate has just been set up. <b>Incubate it</b> to see the bacteria grow.');
  else if (P.lawn < 0.25 && LAB.hours >= 40) lines.push(`At <b>${LAB.temp} °C</b> the bacteria grow very slowly (or not at all), so there is hardly any lawn. Zones cannot be measured.`);
  else if (P.lawn < 0.5) lines.push('The lawn is still thin. Keep incubating.');
  if (isContaminated() && P.lawn > 0.3) lines.push('<b>Contaminated.</b> Other microbes are growing on the plate, some inside the zones. These results are <b>not valid</b>, and unknown microbes could be harmful.');
  if (P.lawn >= 0.5 && !isContaminated()) {
    if (LAB.iv === 'conc') {
      const ok = P.discs.filter(d => d.d > DISC_MM + 0.5).length;
      lines.push(ok ? `The <b>higher the concentration</b>, the further the antiseptic spreads before it is too dilute to work, so the <b>larger the zone</b>. Below about ${MIC[LAB.microbe]}% it has no effect on <i>${m.name}</i>.` : 'None of the discs has a zone: the concentrations are too low to stop growth.');
    } else {
      lines.push(LAB.microbe === 'ecoli'
        ? '<b>Penicillin</b> has no effect on <i>E. coli</i>: its outer membrane stops penicillin reaching the cell wall. Streptomycin and tetracycline work on both bacteria.'
        : '<i>M. luteus</i> is very sensitive to <b>penicillin</b>, which stops it building its cell wall.');
    }
    if (LAB.temp < 22) lines.push('At this lower temperature the zones are a little <b>larger</b>: the bacteria grow more slowly, so the antimicrobial spreads further before the lawn forms.');
  }
  return lines.join('<br><br>');
}
function labLabels() {
  const L = [];
  labPlate.discs.forEach((d, k) => {
    const name = LAB.iv === 'type' ? ANTIBIOTICS[k].name : `${LAB.conc[k]}%`;
    L.push({ text: k === 0 && LAB.iv === 'conc' ? `${LETTERS[k]}: ${name} (control)` : `${d.label}: ${name}`, at: labWorld(d.x, d.y), dx: d.x < 0 ? -110 : 110, dy: d.y < 0 ? -50 : 50 });
  });
  L.push({ text: 'Lawn of bacteria', at: labWorld(0, 30), dx: 0, dy: 90, when: () => labPlate.lawn > 0.4 });
  L.push({ text: 'Antimicrobial spreading through the agar', at: () => { const d = labPlate.discs[3]; return labWorld(d.x - d.d * 0.5, d.y); }, dx: -10, dy: 120, when: () => OPT.diff, hi: true });
  const first = kind => labPlate.contam.find(c => c.kind === kind);
  [['colony', 'Contaminant colony'], ['mould', 'Mould from the air'], ['smear', 'Condensation drip spread bacteria']].forEach(([k, txt]) => {
    L.push({ text: txt, at: () => { const c = first(k); return c ? labWorld(c.kind === 'smear' ? c.x * 0.3 : c.x, c.y) : labWorld(0, 0); }, dx: 0, dy: -70, when: () => !!first(k) && labPlate.lawn > 0.35, hi: true });
  });
  return L;
}
TABS.lab = {
  steps: [
    { title: 'Plan the investigation', text: () => `Choose what to change (the <b>independent variable</b>): the <b>concentration</b> of an antiseptic, or the <b>type of antibiotic</b>. You will measure the <b>diameter of each zone</b>. Keep everything else the same: the bacterium, volume of culture, depth of agar, size of disc, soaking time, temperature and incubation time.`, hours: 0 },
    { title: 'Incubate the plate', text: 'Incubate for <b>48 hours at 25 °C</b>. Watch the lawn grow. Where the antimicrobial is concentrated enough, the bacteria cannot grow, leaving a clear zone.', hours: 48 },
    { title: 'The antimicrobial spreads', text: 'The antimicrobial <b>diffuses</b> out of the disc into the agar, so its concentration falls with distance. At the <b>edge of the zone</b>, it is just too dilute to stop the bacteria growing.', diff: true },
    { title: 'Compare the zones', text: 'A <b>larger zone</b> usually means the bacteria are more affected. The <b>control</b> has no zone, which shows the paper disc does not stop growth. But zone size also depends on <b>how fast</b> each substance diffuses through agar.', diff: false },
    { title: 'Change the temperature', text: 'Try the <b>temperature</b> slider. Cold plates barely grow in 48 hours. Above 25 °C is not allowed in a school lab. Note: in a real investigation temperature is a <b>control variable</b>, kept the same for every plate.' },
    { title: 'When aseptic technique slips', text: 'Here the lid was <b>opened too wide, for too long</b>. Microbes from the air landed on the agar. Try the other <b>Aseptic technique</b> switches to see what each mistake does, then turn them all back on.', slip: true },
    { title: 'Explore', text: 'Change the bacterium, the discs and the temperature, then incubate. When you have a good plate, go to <b>tab 3</b> to measure the zones.' },
  ],
  enter() { labG.visible = true; camGo(...camAt([-70, 0, 0.5], 21, 62), true); refreshLab(); },
  exit() { labG.visible = false; hud.classList.remove('on'); labPlay = null; },
  applyStep(st) {
    camGo(...camAt([-70, 0, 0.5], 21, 62));
    if (st.hours === 0) { LAB.hours = 0; labPlay = null; }
    if (st.hours === 48 && LAB.hours < 48) { labPlay = 48; }
    if (st.diff !== undefined) { OPT.diff = st.diff; $$('[data-opt="diff"]').forEach(b => b.setAttribute('aria-checked', String(OPT.diff))); if (st.diff && LAB.hours < 48) labPlay = 48; }
    if (st.slip && !isContaminated()) { LAB.ase.lid = false; if (LAB.hours < 48) labPlay = 48; }
    setLabels(labLabels()); refreshLab();
  },
  frame(dt) {
    if (labPlay != null) {
      LAB.hours = Math.min(labPlay, LAB.hours + dt * 8);
      if (LAB.hours >= labPlay) labPlay = null;
      refreshLab();
    }
    hud.innerHTML = `<div>Temperature <b>${LAB.temp} °C</b></div><div>Time <b>${Math.round(LAB.hours)} h</b></div>`;
    hud.classList.add('on');
  },
};
// panel controls
$$('[data-microbe]').forEach(b => b.addEventListener('click', () => { LAB.microbe = b.dataset.microbe; refreshLab(); setLabels(labLabels()); }));
$$('[data-iv]').forEach(b => b.addEventListener('click', () => { LAB.iv = b.dataset.iv; refreshLab(); setLabels(labLabels()); }));
$$('.discctl input').forEach(inp => inp.addEventListener('input', () => { LAB.conc[+inp.dataset.disc] = +inp.value; refreshLab(); setLabels(labLabels()); }));
$('#temp').addEventListener('input', e => { LAB.temp = +e.target.value; refreshLab(); });
$('#time').addEventListener('input', e => { LAB.hours = +e.target.value; labPlay = null; refreshLab(); });
$('#incBtn').addEventListener('click', () => { if (LAB.hours >= 48) LAB.hours = 0; labPlay = 48; refreshLab(); });
$('#resetPlate').addEventListener('click', () => { LAB.seed = 1 + Math.floor(Math.random() * 9999); LAB.hours = 0; labPlay = null; measureReset(); refreshLab(); });
$$('[data-ase]').forEach(b => b.addEventListener('click', () => { const k = b.dataset.ase; LAB.ase[k] = !LAB.ase[k]; refreshLab(); }));

/* ================================================================== */
/* TAB 3 — Measure the zones with a ruler                              */
/* ================================================================== */
const mCanvas = document.createElement('canvas'); mCanvas.width = mCanvas.height = TEX; const mG = mCanvas.getContext('2d');
let mKey = '';
const RULER_PARK = { x: 63, y: -52, ang: Math.PI / 2 };
const MS = { zoom: 1, cx: 0, cy: 0, ruler: { ...RULER_PARK }, drag: null, anim: null, vals: ['', '', '', ''], marks: [null, null, null, null] };
function measurePlate() {
  const P = plateModel(LAB.hours); P.discsShown = 4; P.streak = 2; P.diff = 0;
  const key = JSON.stringify([P.lawn.toFixed(3), P.discs.map(d => d.d), P.microbe, P.contam.length, LAB.seed]);
  if (key !== mKey) { mKey = key; paintPlate(mG, P); }
  return P;
}
function mView() {
  const capH = $('#cap').offsetHeight, top = W < 700 ? 96 : 84, bottom = H - capH - 22;
  const h = Math.max(160, bottom - top), fit = Math.min((W - 24) / 128, h / 116);
  return { s: fit * MS.zoom, ox: W / 2 - 5 * fit * MS.zoom, oy: top + h / 2 };
}
const toScr = (V, x, y) => [V.ox + (x - MS.cx) * V.s, V.oy + (y - MS.cy) * V.s];
const toMM = (V, X, Y) => [MS.cx + (X - V.ox) / V.s, MS.cy + (Y - V.oy) / V.s];
const RL = 100, RW = 16;   // ruler: 10 cm long, 16 mm wide
function rulerLocal(x, y) { const r = MS.ruler, dx = x - r.x, dy = y - r.y, c = Math.cos(r.ang), s = Math.sin(r.ang); return [dx * c + dy * s, -dx * s + dy * c]; }
function drawMeasure() {
  const V = mView(), P = measurePlate(), s = V.s;
  ctx.save();
  // dark card behind the plate makes the zones easier to see
  const [px, py] = toScr(V, 0, 0);
  ctx.fillStyle = isDark() ? '#0d1014' : '#1b1f24'; ctx.beginPath(); ctx.roundRect(px - 56 * s, py - 56 * s, 126 * s, 112 * s, 10 * s); ctx.fill();
  // plate (seen from below through the base) and its glass rim
  ctx.save(); ctx.beginPath(); ctx.arc(px, py, 44.2 * s, 0, TAU); ctx.clip();
  ctx.drawImage(mCanvas, px - 45 * s, py - 45 * s, 90 * s, 90 * s); ctx.restore();
  ctx.strokeStyle = 'rgba(220,235,240,0.75)'; ctx.lineWidth = Math.max(1.5, 0.8 * s); ctx.beginPath(); ctx.arc(px, py, 45 * s, 0, TAU); ctx.stroke();
  ctx.strokeStyle = 'rgba(220,235,240,0.35)'; ctx.lineWidth = Math.max(1, 0.4 * s); ctx.beginPath(); ctx.arc(px, py, 46.6 * s, 0, TAU); ctx.stroke();
  // guide: a line through the centre of a disc (steps 2 and 3)
  const st = S.step.measure;
  if (st === 1 || st === 2) {
    const d = P.discs[3], [dx, dy] = toScr(V, d.x, d.y);
    ctx.setLineDash([6, 5]); ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(dx - (d.d / 2 + 6) * s, dy); ctx.lineTo(dx + (d.d / 2 + 6) * s, dy); ctx.stroke(); ctx.setLineDash([]);
  }
  drawRuler(V);
  ctx.restore();
  // short hint for a first-time user
  if (MS.zoom < 1.05 && st < 3) {
    ctx.font = `600 12.5px ${FONT}`; ctx.fillStyle = CSS.muted; ctx.textAlign = 'center';
    const hint = W < 700 ? 'Drag the ruler. Drag its round handle to turn it.' : 'Drag the ruler to move it. Drag the round handle to turn it. Scroll or use ＋ to zoom.';
    ctx.fillText(hint, W / 2, W < 700 ? 80 : 66);
  }
  return P;
}
function drawRuler(V) {
  const r = MS.ruler, s = V.s, [x0, y0] = toScr(V, r.x, r.y);
  ctx.save(); ctx.translate(x0, y0); ctx.rotate(r.ang);
  ctx.fillStyle = 'rgba(255,255,255,0.74)'; ctx.strokeStyle = 'rgba(40,50,60,0.55)'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.roundRect(-5 * s, 0, (RL + 10) * s, RW * s, 1.2 * s); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#111820';
  const lw = clamp(0.1 * s, 1, 2.2);
  for (let i = 0; i <= RL; i++) {
    const L = i % 10 === 0 ? 6 : i % 5 === 0 ? 4.5 : 2.8;
    ctx.fillRect(i * s - lw / 2, 0, lw, L * s);
    if (i < RL && s >= 6) ctx.fillRect((i + 0.5) * s - lw / 2, 0, lw, 1.7 * s);
    if (i % 10 === 0) { ctx.font = `700 ${clamp(3.2 * s, 9, 30)}px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.fillText(String(i / 10), i * s, 7.2 * s); }
  }
  ctx.font = `600 ${clamp(2.4 * s, 8, 22)}px ${FONT}`; ctx.textAlign = 'left'; ctx.fillText('cm', (RL - 6) * s, 11.5 * s);
  // rotate handle
  ctx.fillStyle = CSS.accent; ctx.beginPath(); ctx.arc((RL + 9) * s, RW / 2 * s, Math.max(9, 3.2 * s), 0, TAU); ctx.fill();
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc((RL + 9) * s, RW / 2 * s, Math.max(4.5, 1.6 * s), -2.2, 1.6); ctx.stroke();
  ctx.restore();
}
// pointer: move or turn the ruler, pan the view
c2.addEventListener('pointerdown', e => {
  if (S.tab !== 'measure') return;
  const V = mView(), [x, y] = toMM(V, e.offsetX, e.offsetY), [a, b] = rulerLocal(x, y);
  const hr = Math.max(9, 3.2 * V.s) / V.s;
  if (Math.hypot(a - (RL + 9), b - RW / 2) < hr * 1.4) MS.drag = { kind: 'turn', off: Math.atan2(RW / 2, RL + 9) };
  else if (a > -5 && a < RL + 5 && b > -1.5 && b < RW + 1) MS.drag = { kind: 'move', x, y, rx: MS.ruler.x, ry: MS.ruler.y };
  else MS.drag = { kind: 'pan', X: e.offsetX, Y: e.offsetY, cx: MS.cx, cy: MS.cy };
  MS.anim = null; MS.rulerAnim = null; c2.setPointerCapture(e.pointerId); c2.classList.add('dragging');
});
c2.addEventListener('pointermove', e => {
  if (!MS.drag || S.tab !== 'measure') return;
  const V = mView(), [x, y] = toMM(V, e.offsetX, e.offsetY), D = MS.drag;
  if (D.kind === 'move') { MS.ruler.x = D.rx + x - D.x; MS.ruler.y = D.ry + y - D.y; }
  else if (D.kind === 'turn') MS.ruler.ang = Math.atan2(y - MS.ruler.y, x - MS.ruler.x) - D.off;
  else { MS.cx = D.cx - (e.offsetX - D.X) / V.s; MS.cy = D.cy - (e.offsetY - D.Y) / V.s; }
});
const endDrag = () => { MS.drag = null; c2.classList.remove('dragging'); };
c2.addEventListener('pointerup', endDrag); c2.addEventListener('pointercancel', endDrag);
c2.addEventListener('wheel', e => {
  if (S.tab !== 'measure') return; e.preventDefault();
  const V = mView(), [x, y] = toMM(V, e.offsetX, e.offsetY);
  setZoom(MS.zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15), x, y, e.offsetX, e.offsetY);
}, { passive: false });
function setZoom(z, x, y, X, Y) {
  const V0 = mView(); MS.zoom = clamp(z, 1, 8);
  const V = mView();
  if (x !== undefined) { MS.cx = x - (X - V.ox) / V.s; MS.cy = y - (Y - V.oy) / V.s; }
  if (MS.zoom === 1) { MS.cx = 0; MS.cy = 0; }
  void V0;
}
function viewTo(zoom, cx, cy) { MS.anim = { from: [MS.zoom, MS.cx, MS.cy], to: [zoom, cx, cy], t: 0 }; }
$$('[data-zoom]').forEach(b => b.addEventListener('click', () => {
  const z = b.dataset.zoom;
  if (z === 'fit') viewTo(1, 0, 0);
  else viewTo(clamp(MS.zoom * (z === 'in' ? 1.5 : 1 / 1.5), 1, 8), MS.cx, MS.cy);
}));
function buildDiscJump() {
  $('#discJump').innerHTML = LETTERS.map((L, k) => `<button class="tool" data-jump="${k}" title="Zoom to disc ${L}">${L}</button>`).join('');
  $$('[data-jump]').forEach(b => b.addEventListener('click', () => { const d = DISC_POS[+b.dataset.jump]; viewTo(3.2, d[0], d[1]); }));
}
buildDiscJump();
function measureReset() { MS.ruler = { ...RULER_PARK }; MS.vals = ['', '', '', '']; MS.marks = [null, null, null, null]; buildResults(); }
const ivName = k => LAB.iv === 'type' ? ANTIBIOTICS[k].name : `${LAB.conc[k]}%`;
const area = d => Math.PI * (d / 2) ** 2;
const half = v => Math.round(v * 2) / 2;   // nearest 0.5 mm: the ruler's resolution
const fmtHalf = v => half(v).toFixed(1);
function buildResults() {
  $('#ivHead').textContent = LAB.iv === 'type' ? 'Antibiotic' : 'Conc.';
  $('#resBody').innerHTML = LETTERS.map((L, k) => `<tr><td>${L}</td><td>${ivName(k)}</td><td><input type="number" inputmode="decimal" min="0" max="90" step="0.5" data-val="${k}" value="${MS.vals[k]}" aria-label="Diameter of zone ${L} in mm"> <span class="mark" data-mark="${k}"></span></td><td data-area="${k}"></td></tr>`).join('');
  $$('[data-val]').forEach(inp => {
    inp.addEventListener('input', () => { MS.vals[+inp.dataset.val] = inp.value; MS.marks[+inp.dataset.val] = null; showResults(); });
    // snap a typed reading to the nearest 0.5 mm when the box is left
    inp.addEventListener('change', () => { const v = parseFloat(inp.value); if (isFinite(v) && v > 0) { inp.value = MS.vals[+inp.dataset.val] = fmtHalf(v); showResults(); } });
  });
  showResults();
}
function showResults() {
  LETTERS.forEach((L, k) => {
    const v = parseFloat(MS.vals[k]), a = $(`[data-area="${k}"]`), m = $(`[data-mark="${k}"]`);
    a.textContent = isFinite(v) && v > 0 ? area(half(v)).toFixed(1) : '';
    m.textContent = MS.marks[k] === true ? '✓' : MS.marks[k] === false ? '✗' : '';
    m.style.color = MS.marks[k] ? 'var(--good)' : 'var(--bad)';
  });
  drawChart();
}
$('#checkBtn').addEventListener('click', () => {
  const P = measurePlate(); let right = 0, done = 0; const off = [];
  P.discs.forEach((d, k) => {
    const v = parseFloat(MS.vals[k]); if (!isFinite(v)) { MS.marks[k] = null; return; }
    done++; MS.marks[k] = Math.abs(half(v) - half(d.d)) <= 0.5; if (MS.marks[k]) right++; else off.push(LETTERS[k]);
  });
  showResults();
  $('#resFb').innerHTML = !done ? 'Type a diameter for at least one disc first.'
    : `${right} of ${done} within 0.5 mm (one ruler division) of the true value.` + (off.length ? ` Check disc ${off.join(', ')} again: line the ruler up through the <b>centre of the disc</b>, from one edge of the clear zone to the other. A disc with no zone is just the disc: 6 mm.` : ' Well measured.');
});
$('#showBtn').addEventListener('click', () => {
  const P = measurePlate();
  MS.vals = P.discs.map(d => fmtHalf(d.d)); MS.marks = [null, null, null, null];
  buildResults(); $('#resFb').textContent = 'These are the true diameters, rounded to the nearest 0.5 mm: the resolution of the ruler.';
});
function drawChart() {
  const cv = $('#chart'), r = cv.getBoundingClientRect(); if (!r.width) return;
  const dpr = Math.min(devicePixelRatio || 1, 2); cv.width = r.width * dpr; cv.height = r.height * dpr;
  const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, r.width, r.height);
  const pts = LETTERS.map((L, k) => ({ k, v: parseFloat(MS.vals[k]) })).filter(p => isFinite(p.v) && p.v > 0).map(p => ({ ...p, a: area(half(p.v)) }));
  const b = { x: 46, y: 14, w: r.width - 60, h: r.height - 50 };
  const aMax = Math.max(200, ...pts.map(p => p.a)), step = aMax > 600 ? 200 : 100, top = Math.ceil(aMax / step) * step;
  g.font = `500 11px ${FONT}`; g.fillStyle = CSS.faint; g.strokeStyle = CSS.line; g.lineWidth = 1; g.textAlign = 'right'; g.textBaseline = 'middle';
  for (let v = 0; v <= top; v += step) { const y = b.y + b.h - v / top * b.h; g.beginPath(); g.moveTo(b.x, y); g.lineTo(b.x + b.w, y); g.stroke(); g.fillText(v, b.x - 6, y); }
  g.save(); g.translate(12, b.y + b.h / 2); g.rotate(-Math.PI / 2); g.textAlign = 'center'; g.fillText('Zone area / mm²', 0, 0); g.restore();
  g.textAlign = 'center'; g.textBaseline = 'top';
  if (LAB.iv === 'conc') {
    const X = c => b.x + c / 100 * b.w;
    for (let c = 0; c <= 100; c += 25) g.fillText(c, X(c), b.y + b.h + 6);
    g.fillText('Concentration / %', b.x + b.w / 2, b.y + b.h + 22);
    const sorted = pts.map(p => ({ x: X(LAB.conc[p.k]), y: b.y + b.h - p.a / top * b.h })).sort((p, q) => p.x - q.x);
    g.strokeStyle = CSS.accent; g.lineWidth = 2; g.beginPath(); sorted.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.stroke();
    g.fillStyle = CSS.accent; sorted.forEach(p => { g.beginPath(); g.arc(p.x, p.y, 4, 0, TAU); g.fill(); });
  } else {
    const bw = b.w / 4;
    LETTERS.forEach((L, k) => { g.fillStyle = CSS.faint; g.fillText(ANTIBIOTICS[k].short === 'W' ? 'Water' : ANTIBIOTICS[k].name.slice(0, 6) + '.', b.x + bw * (k + 0.5), b.y + b.h + 6); });
    g.fillStyle = CSS.accent; pts.forEach(p => { const h = p.a / top * b.h; g.fillRect(b.x + bw * (p.k + 0.2), b.y + b.h - h, bw * 0.6, h); });
  }
  if (!pts.length) { g.fillStyle = CSS.faint; g.textBaseline = 'middle'; g.fillText('Your results will be plotted here', b.x + b.w / 2, b.y + b.h / 2); }
}
function measureNotice() {
  const P = measurePlate();
  let h = '';
  if (P.lawn < 0.5) h = 'This plate has not grown a lawn yet, so there are no zones to measure. <button class="btn small primary" id="incNow" style="margin-top:8px">Incubate it for 48 hours</button>';
  else if (MS.autoInc && S.step.measure === 0) h = `Your plate from tab 2 has been incubated for <b>48 hours at ${LAB.temp} °C</b>. Measure each zone and record it in the table.`;
  else if (isContaminated()) h = '<b>This plate is contaminated</b>, so its results are not valid. In a real lab you would discard it and set up a new plate with better aseptic technique.';
  else h = LAB.iv === 'conc'
    ? '<b>Conclusion:</b> describe the trend in zone area as concentration increases. Explain it using <b>diffusion</b> through the agar. To make the results more <b>repeatable</b>, set up three plates and calculate a <b>mean</b> for each concentration.'
    : '<b>Conclusion:</b> which antibiotic produced the largest zone? Remember that zone size also depends on how fast each antibiotic <b>diffuses</b> through agar, not only on how well it kills the bacteria.';
  $('#measureNotice').innerHTML = h;
  $('#incNow')?.addEventListener('click', () => { LAB.hours = 48; LAB.temp = clamp(LAB.temp, 20, 25); refreshLab(); measureNotice(); });
}
TABS.measure = {
  steps: [
    { title: 'Keep the lid on', text: 'Turn the plate over and measure <b>through the base</b>. Do <b>not</b> open the lid. A dark background makes the edges of the zones easier to see.', view: [1, 0, 0] },
    { title: 'Line up the ruler', text: 'Drag the ruler so its edge runs <b>through the centre of the disc</b>. Put the <b>zero</b> at one edge of the clear zone.', view: [1, 0, 0], demo: true },
    { title: 'Read the diameter', text: 'Read where the <b>other edge</b> of the zone meets the ruler, to the nearest <b>0.5 mm</b>. Measure each zone twice, at right angles, and take the mean. Record it in the table.', view: [3.2, DISC_POS[3][0], DISC_POS[3][1]], demo: true },
    { title: 'Work out the area', text: 'Area of a circle = <b>πr²</b>, where r = diameter ÷ 2. For example, a 14 mm zone has r = 7 mm, so area = π × 7² = <b>153.9 mm²</b>. The table does this for you once you type each diameter.', view: [1, 0, 0] },
    { title: 'Draw a conclusion', text: 'Use the graph to describe the pattern. Explain it using what happens to the antimicrobial as it <b>diffuses</b> into the agar.', view: [1, 0, 0] },
  ],
  enter() {
    glCanvas.style.visibility = 'hidden'; stage.classList.add('measure'); c2.style.pointerEvents = 'auto';
    if (LAB.hours < 48) { LAB.hours = 48; labPlay = null; refreshLab(); MS.autoInc = true; }
    buildResults(); measureNotice();
  },
  exit() { glCanvas.style.visibility = ''; stage.classList.remove('measure'); c2.style.pointerEvents = 'none'; },
  applyStep(st) {
    viewTo(...st.view);
    if (st.demo) {
      const d = measurePlate().discs[3];
      const to = { x: d.x - d.d / 2, y: d.y, ang: 0 };
      MS.rulerAnim = { from: { ...MS.ruler }, to, t: 0 };
    }
    measureNotice();
  },
  frame(dt, rdt) {
    if (MS.anim) { MS.anim.t = Math.min(1, MS.anim.t + rdt / 0.8); const k = ease(MS.anim.t); [MS.zoom, MS.cx, MS.cy] = MS.anim.from.map((v, i) => lerp(v, MS.anim.to[i], k)); if (MS.anim.t >= 1) MS.anim = null; }
    if (MS.rulerAnim) { const A = MS.rulerAnim; A.t = Math.min(1, A.t + rdt / 1.0); const k = ease(A.t); for (const key of ['x', 'y', 'ang']) MS.ruler[key] = lerp(A.from[key], A.to[key], k); if (A.t >= 1) MS.rulerAnim = null; }
    drawMeasure();
  },
};

/* ================================================================== */
/* TAB 4 — Check understanding: spot the mistakes, then questions      */
/* ================================================================== */
const checkG = new THREE.Group(); checkG.position.set(95, 0, 0); scene.add(checkG); checkG.visible = false;
const C = {
  bunsen: makeBunsen(), dish: makeDish(), bottle: makeBottle(), sealed: makeDish(), inc: makeIncubator(),
  spray: makeSpray(), jar: makeBeaker(MAT.pink, 2.8, 8, 4.5), eth: makeBeaker(MAT.ethanol, 2.4, 6.5, 3.2), fc: makeForceps(),
};
const lidLoose = lathe([[0, 1.42], [4.66, 1.42], [4.66, 0.45], [4.58, 0.45], [4.58, 1.36], [0, 1.36]], MAT.glass);
lidLoose.rotation.x = Math.PI; lidLoose.position.set(-8, 1.42, 6);
const capLoose = cyl(1.0, 1.2, MAT.cap, 40); capLoose.rotation.z = Math.PI / 2; capLoose.position.set(12, 1.0, -2);
checkG.add(C.bunsen.g, C.dish.root, C.bottle.g, C.sealed.root, C.inc.g, C.spray, C.jar.g, C.eth.g, C.fc.g, lidLoose, capLoose);
setPos(C.bunsen.g, [-14, 0, -6]); C.bunsen.on = 0;
setPos(C.dish.root, [0, 0, 3]); C.dish.lidPivot.visible = false; C.dish.tapes.forEach(t => (t.visible = false));
setPos(C.bottle.g, [9, 0, -5]); C.bottle.cap.visible = false;
setPos(C.sealed.root, [-3, 0, -10]); C.sealed.tapes.forEach(t => (t.visible = false)); C.sealed.seal.visible = true;
setPos(C.inc.g, [32, 0, -14]); C.inc.setTemp(37);
setPos(C.spray, [-24, 0, 2]); setPos(C.jar.g, [20, 0, 4]); setPos(C.eth.g, [-21, 0, 10]);
setPos(C.fc.g, [-20.6, 0.4, 10.3]); C.fc.g.rotation.z = -0.12;
(() => {
  const P = plateModel(0, METHOD_CFG); P.discsShown = 0; P.streak = 0; P.diff = 0; updateDish(C.dish, P);
  const Q = plateModel(48, METHOD_CFG); Q.discsShown = 4; Q.streak = 2; Q.diff = 0; updateDish(C.sealed, Q);
})();
const SPOTS = [
  { id: 'lid', objs: [C.dish.root, lidLoose], mistake: true, at: [-6, 3, 6], title: 'Lid taken off the plate',
    why: 'The lid was taken off and left on the bench, so microbes from the air and the bench can land on the agar. Lift the lid only slightly, at an angle, and close it quickly.' },
  { id: 'bottle', objs: [C.bottle.g, capLoose], mistake: true, at: [10, 9, -5], title: 'Bottle open, lid on the bench',
    why: 'The culture is open to the air and the lid has touched the bench. Hold the lid in your little finger, flame the neck and replace the lid straight away.' },
  { id: 'bunsen', objs: [C.bunsen.g], mistake: true, at: [-14, 13, -6], title: 'Bunsen burner not lit',
    why: 'With no flame there is no rising air to carry microbes away from the plate, and nothing to sterilise the equipment with.' },
  { id: 'sealed', objs: [C.sealed.root], mistake: true, at: [-3, 1.6, -10], title: 'Sealed all round, not upside down',
    why: 'Taping all the way round keeps oxygen out, so anaerobic bacteria (including many pathogens) could grow. Use two short strips. Stored the right way up, condensation drips onto the agar.' },
  { id: 'inc', objs: [C.inc.g], mistake: true, at: [42, 17.6, -6.5], title: 'Incubator at 37 °C',
    why: 'In school, plates are incubated at 25 °C at most. 37 °C is body temperature, ideal for bacteria that cause disease in humans.' },
  { id: 'spray', objs: [C.spray], mistake: false, at: [-24, 9, 2], title: 'Disinfectant spray', why: 'This is fine: the bench should be disinfected before and after.' },
  { id: 'jar', objs: [C.jar.g], mistake: false, at: [20, 9, 4], title: 'Pot of disinfectant', why: 'This is fine: used equipment goes straight into disinfectant.' },
  { id: 'eth', objs: [C.eth.g, C.fc.g], mistake: false, at: [-21, 8, 10], title: 'Forceps in ethanol', why: 'This is fine: forceps are kept in ethanol and flamed before use.' },
];
const found = new Set(); let lastClick = null;
const ray = new THREE.Raycaster(), ptr = new THREE.Vector2();
let downAt = null;
glCanvas.addEventListener('pointerdown', e => { downAt = [e.clientX, e.clientY]; });
glCanvas.addEventListener('pointerup', e => {
  if (S.tab !== 'check' || !downAt || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 6) return;
  const r = glCanvas.getBoundingClientRect(); ptr.set((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1);
  ray.setFromCamera(ptr, camera);
  let best = null;
  for (const sp of SPOTS) for (const o of sp.objs) { const h = ray.intersectObject(o, true)[0]; if (h && (!best || h.distance < best.d)) best = { sp, d: h.distance }; }
  if (!best) return;
  lastClick = { sp: best.sp, until: S.time + 4 };
  if (best.sp.mistake) found.add(best.sp.id);
  showSpots(); setLabels(checkLabels()); renderSteps();
});
const spotAt = sp => new THREE.Vector3(95 + sp.at[0], sp.at[1], sp.at[2]);
function checkLabels() {
  const reveal = S.step.check === 1;
  return SPOTS.map(sp => ({ text: sp.title, at: spotAt(sp), dx: 0, dy: -40, hi: sp.mistake,
    when: () => (sp.mistake && (found.has(sp.id) || reveal)) || (lastClick && lastClick.sp === sp && S.time < lastClick.until) }));
}
function showSpots() {
  const n = SPOTS.filter(s => s.mistake && found.has(s.id)).length;
  $('#spotScore').textContent = `${n} of 5`;
  const shown = SPOTS.filter(s => s.mistake && (found.has(s.id) || S.step.check === 1));
  $('#spotList').innerHTML = (lastClick && !lastClick.sp.mistake ? `<p style="margin:0 0 8px"><b>${lastClick.sp.title}.</b> ${lastClick.sp.why}</p>` : '') +
    shown.map(s => `<p style="margin:0 0 8px"><b style="color:var(--ink)">${s.title}.</b> ${s.why}</p>`).join('');
}
TABS.check = {
  steps: [
    { title: 'Spot the mistakes', text: () => { const n = SPOTS.filter(s => s.mistake && found.has(s.id)).length; return n >= 5 ? '<b>All 5 found.</b> Read why each is a mistake in the panel, then try the questions.' : `This student has made <b>5 mistakes</b> in their aseptic technique. Click on each one. Drag to look around. <b>Found: ${n} of 5.</b>`; } },
    { title: 'All the mistakes', text: 'Here are all five mistakes. Each one could let <b>other microbes contaminate the plate</b>, or let the <b>bacteria escape</b>. Now answer the questions in the panel.' },
  ],
  enter() { checkG.visible = true; camGo(...camAt([105, 5, -4], 70, 30), true); },
  exit() { checkG.visible = false; },
  applyStep() { camGo(...camAt([105, 5, -4], 70, 30)); setLabels(checkLabels()); showSpots(); },
  frame() { animateFlame(C.bunsen, S.time); if (lastClick && S.time > lastClick.until && !lastClick.sp.mistake) { lastClick = null; showSpots(); } },
};

/* ---------- questions ---------- */
const QUIZ = [
  ['Why is the neck of the culture bottle passed through a Bunsen flame?', ['To warm the culture so the bacteria grow faster', 'To kill microorganisms on the rim, and make air move up and away from the opening', 'To dissolve the agar'], 1, 'Heat kills microbes on the neck, and the rising air stops airborne microbes entering.'],
  ['Why must the loop cool before it is dipped into the culture?', ['A hot loop would kill the bacteria it picks up', 'A hot loop would melt the bottle', 'A hot loop is not sterile'], 0, 'The heat would kill the bacteria you are trying to grow, giving a patchy lawn.'],
  ['Why is the lid taped with two short strips rather than all the way round?', ['So it is easy to open later', 'So oxygen can get in, which stops anaerobic bacteria (including many pathogens) growing', 'So the agar does not dry out'], 1, 'Sealing the plate would create anaerobic conditions, which favour some dangerous bacteria.'],
  ['Why are plates incubated at 25 °C in a school, not 37 °C?', ['Bacteria do not grow at 37 °C', '25 °C reduces the risk of growing bacteria that cause disease in humans', 'It makes the zones smaller'], 1, 'Human pathogens are adapted to grow best at body temperature, about 37 °C.'],
  ['Why is a disc soaked in sterile water included?', ['As a control, to show the paper disc itself does not stop growth', 'To keep the agar moist', 'To give a bigger zone to compare with'], 0, 'If the control has no zone, any zone around the other discs is caused by the antimicrobial.'],
  ['A zone of inhibition has a diameter of 14 mm. What is its area?', ['44 mm²', '154 mm²', '616 mm²'], 1, 'r = 7 mm, so area = π × 7² ≈ 154 mm². (616 mm² comes from using the diameter instead of the radius.)'],
  ['Penicillin gives a large zone with M. luteus but no zone with E. coli. Why?', ['E. coli is Gram negative: its outer membrane stops penicillin reaching the cell wall', 'E. coli has no cell wall', 'Penicillin cannot diffuse through agar'], 0, 'Penicillin stops cell wall formation, but cannot cross the outer membrane of Gram-negative bacteria.'],
  ['Antibiotic X gives a bigger zone than antibiotic Y. Why can you not be sure X is more effective?', ['X may diffuse through agar faster than Y', 'The discs were different colours', 'Zones always shrink after 48 hours'], 0, 'Zone size depends on how far a substance diffuses as well as how well it works, for example because of the size of its molecules.'],
];
const quizState = QUIZ.map(() => ({ first: null }));
(() => {
  const box = $('[data-quiz="check"]');
  box.innerHTML = QUIZ.map(([q, opts], qi) => `<div class="q" data-q="${qi}"><p>${qi + 1}. ${q}</p><div class="opts">${opts.map((o, oi) => `<button data-a="${oi}">${o}</button>`).join('')}</div><div class="fb" aria-live="polite"></div></div>`).join('');
  box.addEventListener('click', e => {
    const b = e.target.closest('[data-a]'); if (!b) return;
    const qEl = b.closest('.q'), qi = +qEl.dataset.q, [, , right, why] = QUIZ[qi], a = +b.dataset.a;
    if (quizState[qi].first === null) quizState[qi].first = a === right;
    $$('button', qEl).forEach(x => x.classList.remove('right', 'wrong'));
    b.classList.add(a === right ? 'right' : 'wrong');
    qEl.querySelector('.fb').textContent = (a === right ? 'Yes. ' : 'Not quite. ') + why;
    const done = quizState.filter(s => s.first !== null), score = done.filter(s => s.first).length;
    $('#quizScore').textContent = `${score} / ${QUIZ.length} right first time`;
  });
})();

/* ================================================================== */
/* Tabs, focus mode, speed, theme, main loop                           */
/* ================================================================== */
function switchTab(t) {
  TABS[S.tab].exit?.();
  S.tab = t;
  $$('.tab').forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === t)));
  $$('.panel').forEach(p => p.classList.toggle('on', p.dataset.panel === t));
  setLabels([]);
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
  const k = b.dataset.opt; OPT[k] = !OPT[k];
  $$(`[data-opt="${k}"]`).forEach(x => x.setAttribute('aria-checked', String(OPT[k])));
  if (k === 'diff') { refreshLab(); if (S.tab === 'lab') setLabels(labLabels()); }
}));
$('#themeBtn').addEventListener('click', () => {
  const dark = !document.documentElement.classList.contains('dark');
  document.documentElement.classList.toggle('dark', dark);
  try { localStorage.setItem('tsf_theme', dark ? 'dark' : 'light'); } catch { }
  readTheme(); setBackground(); if (S.tab === 'measure') drawChart();
});

function resize() {
  W = stage.clientWidth; H = stage.clientHeight; if (!W || !H) return;
  DPR = Math.min(devicePixelRatio || 1, 2);
  renderer.setSize(W, H, false);
  camera.aspect = W / H; camera.updateProjectionMatrix();
  c2.width = Math.round(W * DPR); c2.height = Math.round(H * DPR);
  const st = TABS[S.tab]?.steps[S.step[S.tab]];
  fitView();
  if (S.tab === 'method' && st) camGo(...st.cam, true);
  if (S.tab === 'measure') drawChart();
}
new ResizeObserver(resize).observe(stage);

let last = performance.now();
function loop(now) {
  const rdt = Math.min(0.05, (now - last) / 1000); last = now;
  const dt = S.paused ? 0 : rdt * S.speed;
  S.time += dt;
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0); ctx.clearRect(0, 0, W, H);
  if (S.tab === 'measure') { ctx.fillStyle = CSS.stage; ctx.fillRect(0, 0, W, H); }
  TABS[S.tab].frame(dt, rdt);
  if (S.tab !== 'measure') { fitView(); updateCam(rdt); renderer.render(scene, camera); drawLabels(); }
  else { leaders.innerHTML = ''; labelEls.forEach(el => (el.style.display = 'none')); }
  requestAnimationFrame(loop);
}

c2.style.pointerEvents = 'none';
methodG.visible = false;
buildStepLists();
resize();
refreshLab();
const start = (location.hash || '').slice(1);
switchTab(TABS[start] ? start : 'method');
requestAnimationFrame(loop);

// For automated checks only
window.__ab = { S, LAB, MS, OPT, goStep, switchTab, setFocus, plateModel, found };
