// Pondweed Photosynthesis (GCSE Biology required practical)
// The experiment works exactly as before: bubble rate = 3 per second × (10 / distance)²,
// bubbles are counted when they reach the surface (3 s after they form), and a run lasts 30 s.
// The bench, lamp, beaker and pondweed are drawn with three.js (stored in ./vendor).
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const ease = t => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const TAU = Math.PI * 2;
const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/* ================================================================== */
/* Experiment (same rules as the original simulation)                  */
/* ================================================================== */
const MIN_DISTANCE_CM = 10, MAX_DISTANCE_CM = 50;
const MAX_RATE_BUBBLES_PER_SEC = 3;
const BUBBLE_GENERATION_INTERVAL_S = 0.1;
const MAX_TIME_SEC = 30;
const BUBBLE_RISE_S = 3;
const calculateBubbleRate = d => MAX_RATE_BUBBLES_PER_SEC * (MIN_DISTANCE_CM / Math.max(MIN_DISTANCE_CM, d)) ** 2;

const E = { d: 10, running: false, paused: false, t: 0, gen: 0, count: 0, bubbles: [], results: [], graph: false };

const el = {
  slider: $('#distance-slider'), sliderOut: $('#slider-value'), timer: $('#timer-display'), timeBar: $('#timeBar'), counter: $('#bubble-counter'),
  start: $('#start-button'), pause: $('#pause-button'), stop: $('#stop-button'),
  body: $('#results-body'), empty: $('#emptyMsg'), chartBox: $('#results-chart-container'), chartCanvas: $('#results-chart'),
  toggle: $('#toggle-view-button'), clear: $('#clear-results-button'), print: $('#print-results-button'),
  lightBar: $('#lightBar'), lightOut: $('#lightOut'), hint: $('#hint'),
};

function setDistance(d) {
  if (E.running && !E.paused) return;
  E.d = clamp(Math.round(d), MIN_DISTANCE_CM, MAX_DISTANCE_CM);
  el.slider.value = E.d; el.sliderOut.textContent = `${E.d} cm`;
  const rel = (MIN_DISTANCE_CM / E.d) ** 2;
  el.lightBar.style.width = `${rel * 100}%`;
  el.lightOut.textContent = `${Math.round(rel * 100)}%`;
}
function startExperiment() {
  if (E.running) return;
  Object.assign(E, { running: true, paused: false, t: 0, gen: 0, count: 0 });
  E.bubbles.length = 0;
  el.counter.textContent = '0';
  el.start.disabled = true; el.pause.disabled = false; el.stop.disabled = false; el.slider.disabled = true; el.pause.textContent = 'Pause';
  el.hint.style.opacity = 0;
  if (VIEW.current === 'bench') setView('close');
}
function togglePauseExperiment() {
  if (!E.running) return;
  E.paused = !E.paused;
  el.pause.textContent = E.paused ? 'Resume' : 'Pause';
  el.slider.disabled = !E.paused;
}
function stopExperiment() {
  if (!E.running) return;
  addResultToTableAndData(E.d, E.count);
  E.running = false; E.paused = false; E.t = 0;
  el.timer.textContent = '0.0s'; el.timeBar.style.width = '0';
  el.start.disabled = false; el.pause.disabled = true; el.stop.disabled = true; el.slider.disabled = false; el.pause.textContent = 'Pause';
}
function bumpCounter() { el.counter.classList.remove('bump'); void el.counter.offsetWidth; el.counter.classList.add('bump'); }
function stepExperiment(dt) {
  const live = E.running && !E.paused;
  if (E.running && E.paused) return;            // paused: everything waits, including the rising bubbles
  if (live) {
    E.t += dt; E.gen += dt;
    const rate = calculateBubbleRate(E.d);
    while (E.gen >= BUBBLE_GENERATION_INTERVAL_S) {
      E.gen -= BUBBLE_GENERATION_INTERVAL_S;
      if (Math.random() < rate * BUBBLE_GENERATION_INTERVAL_S) spawnBubble();
    }
  }
  for (let i = E.bubbles.length - 1; i >= 0; i--) {
    const b = E.bubbles[i]; b.age += dt;
    if (b.age >= BUBBLE_RISE_S) {
      E.bubbles.splice(i, 1); popAt(b);
      if (live) { E.count++; el.counter.textContent = E.count; bumpCounter(); }
    }
  }
  if (live) {
    if (E.t >= MAX_TIME_SEC) { E.t = MAX_TIME_SEC; el.timer.textContent = `${E.t.toFixed(1)}s`; stopExperiment(); }
    else { el.timer.textContent = `${E.t.toFixed(1)}s`; el.timeBar.style.width = `${E.t / MAX_TIME_SEC * 100}%`; }
  }
}

/* ---------- results table, graph and printing ---------- */
let chart = null;
function addResultToTableAndData(distance, count) {
  const rec = { x: distance, y: count };
  E.results.push(rec); E.results.sort((a, b) => a.x - b.x);
  renderTable(rec);
  if (E.graph) generateGraph();
}
function renderTable(fresh) {
  el.body.innerHTML = E.results.map(r => `<tr class="${r === fresh ? 'new' : ''}"><td>${r.x}</td><td>${r.y}</td></tr>`).join('');
  el.empty.hidden = E.results.length > 0;
}
function clearResults() { E.results = []; renderTable(); if (chart) { chart.destroy(); chart = null; } if (E.graph) generateGraph(); }
const cssVar = k => getComputedStyle(document.documentElement).getPropertyValue('--' + k).trim();
function generateGraph() {
  if (chart) chart.destroy();
  if (!window.Chart) return;
  const ink = cssVar('muted'), grid = cssVar('line'), acc = cssVar('accent');
  chart = new Chart(el.chartCanvas.getContext('2d'), {
    type: 'scatter',
    data: { datasets: [{ label: `Bubbles produced in ${MAX_TIME_SEC} s`, data: E.results.map(r => ({ x: r.x, y: r.y })), backgroundColor: acc, borderColor: acc, showLine: true, tension: 0.1, pointRadius: 5, pointHoverRadius: 7 }] },
    options: {
      responsive: true, maintainAspectRatio: false, animation: { duration: 400 },
      scales: {
        x: { type: 'linear', min: 0, max: MAX_DISTANCE_CM, title: { display: true, text: 'Distance (cm)', color: ink }, ticks: { color: ink }, grid: { color: grid } },
        y: { beginAtZero: true, title: { display: true, text: `Bubbles produced in ${MAX_TIME_SEC} seconds`, color: ink }, ticks: { color: ink }, grid: { color: grid } },
      },
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => `${c.parsed.y} bubbles at ${c.parsed.x} cm` } } },
    },
  });
}
function toggleResultsView() {
  E.graph = !E.graph;
  el.chartBox.style.display = E.graph ? 'block' : 'none';
  el.toggle.textContent = E.graph ? 'Hide graph' : 'Show graph';
  if (E.graph) generateGraph();
}
function printResults() {
  const tableHtml = $('#results-table').outerHTML;
  const w = window.open('', '_blank', 'height=600,width=800');
  if (!w) { alert('Please allow pop-ups for this website to print results.'); return; }
  const styles = '<style>body{font-family:sans-serif;margin:20px}table{border-collapse:collapse;width:90%;margin-bottom:30px;page-break-inside:avoid}th,td{border:1px solid #ccc;padding:6px;text-align:center}th{background:#f2f2f2}h2{text-align:center}@media print{body{margin:10mm}}</style>';
  const one = `<h2>Pondweed Experiment Results</h2>${tableHtml}`;
  const sep = '<hr style="border:none;border-top:1px dashed #ccc;margin:40px 0">';
  w.document.open();
  w.document.write(`<html><head><title>Pondweed Experiment Results</title>${styles}</head><body>${one}${sep}${one}${sep}${one}<\/body><\/html>`);
  w.document.close();
  w.onload = () => setTimeout(() => { w.focus(); w.print(); }, 250);
}

el.slider.addEventListener('input', e => setDistance(+e.target.value));
el.start.addEventListener('click', startExperiment);
el.pause.addEventListener('click', togglePauseExperiment);
el.stop.addEventListener('click', stopExperiment);
el.clear.addEventListener('click', clearResults);
el.toggle.addEventListener('click', toggleResultsView);
el.print.addEventListener('click', printResults);

/* ---------- focus (open one card on its own) ---------- */
let focused = null;
function setFocus(id) {
  if (focused) $('#' + focused).classList.remove('focused');
  focused = focused === id ? null : id;
  if (focused) $('#' + focused).classList.add('focused');
  $('#backdrop').hidden = !focused;
  $$('[data-focus]').forEach(b => { const on = b.dataset.focus === focused; const s = b.querySelector('span'); if (s) s.textContent = on ? 'Close' : 'Focus'; });
  setTimeout(() => { resize(); chart?.resize(); }, 30);
}
$$('[data-focus]').forEach(b => b.addEventListener('click', () => setFocus(b.dataset.focus)));
$('#backdrop').addEventListener('click', () => setFocus(focused));
window.addEventListener('keydown', e => { if (e.key === 'Escape' && focused) setFocus(focused); });

/* ================================================================== */
/* 3D lab bench                                                         */
/* ================================================================== */
const stage = $('#stage'), canvas = $('#gl'), labelsEl = $('#labels'), leaders = $('#leaders');
let W = 1, H = 1;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.setClearColor(0, 0);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(30, 1, 0.5, 600);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true; controls.dampingFactor = 0.08; controls.enablePan = false;
controls.minDistance = 14; controls.maxDistance = 160; controls.maxPolarAngle = Math.PI * 0.49;

const hemi = new THREE.HemisphereLight(0xeef4ff, 0x6b5a48, 0.9); scene.add(hemi);
const room = new THREE.DirectionalLight(0xffffff, 0.9); room.position.set(-20, 60, 50); scene.add(room);

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
// Glass: faint in the middle, brighter at the edges, like real glassware
function glassMat(color = 0xdfeef5, base = 0.05, rim = 0.55) {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) }, uBase: { value: base }, uRim: { value: rim } },
    vertexShader: `varying vec3 vN; varying vec3 vV;
      void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = -mv.xyz; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform vec3 uColor; uniform float uBase; uniform float uRim; varying vec3 vN; varying vec3 vV;
      void main() { float f = 1.0 - abs(dot(normalize(vN), normalize(vV))); float a = uBase + uRim * pow(f, 3.0);
        gl_FragColor = vec4(uColor * (0.9 + 0.3 * f), a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
  });
}

/* ---------- bench ---------- */
const benchTex = canvasTex(1024, 256, (g, w, h) => {
  g.fillStyle = '#b98a5e'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 260; i++) {
    const y = Math.random() * h; g.strokeStyle = `rgba(${90 + Math.random() * 40},${55 + Math.random() * 30},${30},${0.08 + Math.random() * 0.12})`;
    g.lineWidth = 0.6 + Math.random() * 2.2; g.beginPath(); g.moveTo(0, y);
    for (let x = 0; x <= w; x += 32) g.lineTo(x, y + Math.sin(x / 90 + i) * 2.5);
    g.stroke();
  }
});
benchTex.wrapS = benchTex.wrapT = THREE.RepeatWrapping; benchTex.repeat.set(2, 1);
const bench = new THREE.Mesh(new THREE.BoxGeometry(150, 3, 52), new THREE.MeshStandardMaterial({ map: benchTex, roughness: 0.62 }));
bench.position.set(-22, -1.5, 2); bench.receiveShadow = true; scene.add(bench);

/* ---------- ruler along the bench: zero at the pondweed ---------- */
const RULER_Z = 8.5;
{
  const len = 60, tex = canvasTex(3000, 150, (g, w, h) => {
    g.fillStyle = '#f2df9a'; g.fillRect(0, 0, w, h);
    const px = w / len; g.fillStyle = '#2a2a2a'; g.font = '600 44px system-ui, sans-serif'; g.textAlign = 'center';
    for (let i = 0; i <= len; i++) {
      const x = w - i * px - 2 * px, L = i % 10 === 0 ? 70 : i % 5 === 0 ? 48 : 30;
      if (x < 0) continue;
      g.fillRect(x - 2, 0, 4, L);
      if (i % 5 === 0) g.fillText(String(i), x, 118);
    }
  });
  const ruler = new THREE.Mesh(new THREE.BoxGeometry(len, 0.3, 3), [0, 0, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.5 }), 0, 0, 0].map(m => m || new THREE.MeshStandardMaterial({ color: 0xd8c27e, roughness: 0.6 })));
  ruler.position.set(-len / 2 + 2, 0.15, RULER_Z); ruler.receiveShadow = true; scene.add(ruler);
}

/* ---------- beaker, water and pondweed ---------- */
const BEAKER_R = 5, BEAKER_H = 17, WATER_Y = 15, CUT_Y = 7.6;
const beaker = new THREE.Group(); scene.add(beaker);
{
  const wall = new THREE.Mesh(new THREE.CylinderGeometry(BEAKER_R, BEAKER_R, BEAKER_H, 80, 1, true), glassMat());
  wall.position.y = BEAKER_H / 2; wall.renderOrder = 6; beaker.add(wall);
  const base = new THREE.Mesh(new THREE.CircleGeometry(BEAKER_R, 64), glassMat(0xdfeef5, 0.12, 0.2));
  base.rotation.x = -Math.PI / 2; base.position.y = 0.05; beaker.add(base);
  const lip = new THREE.Mesh(new THREE.TorusGeometry(BEAKER_R, 0.13, 10, 80), new THREE.MeshPhysicalMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, roughness: 0.05 }));
  lip.rotation.x = Math.PI / 2; lip.position.y = BEAKER_H; beaker.add(lip);
  // printed scale on the glass
  const marks = canvasTex(256, 512, (g, w, h) => {
    g.strokeStyle = 'rgba(255,255,255,0.85)'; g.fillStyle = 'rgba(255,255,255,0.9)'; g.lineWidth = 3; g.font = '600 26px system-ui, sans-serif';
    for (let i = 1; i <= 5; i++) { const y = h - i * 85; g.beginPath(); g.moveTo(150, y); g.lineTo(i % 2 ? 200 : 220, y); g.stroke(); if (i % 2 === 0) g.fillText(`${i * 50}`, 150, y - 8); }
  });
  const scale = new THREE.Mesh(new THREE.CylinderGeometry(BEAKER_R + 0.02, BEAKER_R + 0.02, 15, 40, 1, true, -0.55, 1.1), new THREE.MeshBasicMaterial({ map: marks, transparent: true, depthWrite: false }));
  scale.position.y = 8; scale.rotation.y = -0.9; beaker.add(scale);
}
const waterMat = new THREE.MeshPhysicalMaterial({ color: 0x7cc3cf, transparent: true, opacity: 0.3, roughness: 0.08, depthWrite: false, emissive: 0xffd27a, emissiveIntensity: 0 });
const water = new THREE.Mesh(new THREE.CylinderGeometry(BEAKER_R - 0.12, BEAKER_R - 0.12, WATER_Y, 64, 1, true), waterMat);
water.position.y = WATER_Y / 2; water.renderOrder = 3; beaker.add(water);
const surfMat = new THREE.MeshPhysicalMaterial({ color: 0xbfe6ec, transparent: true, opacity: 0.42, roughness: 0.04, depthWrite: false, side: THREE.DoubleSide });
const surface = new THREE.Mesh(new THREE.CircleGeometry(BEAKER_R - 0.12, 64), surfMat);
surface.rotation.x = -Math.PI / 2; surface.position.y = WATER_Y; surface.renderOrder = 4; beaker.add(surface);

// Elodea: an upside-down sprig weighted with a paper clip, so bubbles stream from the cut end at the top
const weed = new THREE.Group(); beaker.add(weed);
const stemCurve = new THREE.CatmullRomCurve3([V3(0.3, 1.1, 0.2), V3(-0.4, 3, 0), V3(0.35, 5, -0.2), V3(-0.05, 6.6, 0.1), V3(0, CUT_Y, 0)]);
const stemMat = new THREE.MeshStandardMaterial({ color: 0x5f8f3a, roughness: 0.6 });
weed.add(new THREE.Mesh(new THREE.TubeGeometry(stemCurve, 80, 0.14, 10), stemMat));
const cut = new THREE.Mesh(new THREE.CircleGeometry(0.14, 16), new THREE.MeshStandardMaterial({ color: 0xcfe0a8, roughness: 0.8 }));
cut.position.set(0, CUT_Y + 0.01, 0); cut.rotation.x = -Math.PI / 2; weed.add(cut);
const sideCurve = new THREE.CatmullRomCurve3([V3(-0.2, 3.6, 0), V3(-1.4, 3.0, 0.5), V3(-2.3, 1.8, 0.7)]);
weed.add(new THREE.Mesh(new THREE.TubeGeometry(sideCurve, 30, 0.1, 8), stemMat));
{
  // leaves in whorls of three, pointing down towards the growing tip (the sprig is upside down)
  const leafGeo = new THREE.SphereGeometry(1, 12, 8); leafGeo.scale(0.12, 0.62, 0.045); leafGeo.translate(0, -0.55, 0);
  const leafMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55, side: THREE.DoubleSide });
  const spots = [];
  for (let s = 0.02; s < 0.93; s += 0.045) spots.push([stemCurve, s, 1 - s * 0.35]);
  for (let s = 0.15; s <= 1; s += 0.12) spots.push([sideCurve, s, 0.75]);
  const leaves = new THREE.InstancedMesh(leafGeo, leafMat, spots.length * 3);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), c = new THREE.Color(); let k = 0;
  spots.forEach(([curve, s, size], j) => {
    const p = curve.getPoint(s);
    for (let w = 0; w < 3; w++) {
      e.set(0.75 + Math.random() * 0.25, j * 1.05 + w * TAU / 3, 0, 'YXZ'); q.setFromEuler(e);
      m.compose(p, q, V3(size, size * (0.9 + Math.random() * 0.25), size)); leaves.setMatrixAt(k, m);
      c.setHSL(0.27 + Math.random() * 0.04, 0.55, 0.3 + Math.random() * 0.1); leaves.setColorAt(k++, c);
    }
  });
  leaves.castShadow = true; weed.add(leaves);
  // paper clip
  const clip = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.05, 8, 30), new THREE.MeshStandardMaterial({ color: 0xb8bec6, metalness: 0.9, roughness: 0.3 }));
  clip.scale.set(1, 1.9, 1); clip.position.set(0.3, 0.9, 0.2); clip.rotation.y = 0.5; weed.add(clip);
}

/* ---------- bubbles and ripples ---------- */
const MAXB = 80;
const bubbleMat = new THREE.ShaderMaterial({
  vertexShader: `varying vec3 vN; varying vec3 vV;
    void main() { vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * mat3(instanceMatrix) * normal); vV = -mv.xyz; gl_Position = projectionMatrix * mv; }`,
  fragmentShader: `varying vec3 vN; varying vec3 vV;
    void main() { vec3 n = normalize(vN), v = normalize(vV); float f = 1.0 - abs(dot(n, v));
      float spec = pow(max(dot(reflect(-normalize(vec3(-0.4, 0.8, 0.5)), n), v), 0.0), 40.0);
      // dark, refracting edge with a bright highlight: how a gas bubble looks in water
      vec3 col = mix(vec3(0.97, 0.99, 1.0), vec3(0.32, 0.45, 0.52), smoothstep(0.35, 0.95, f));
      float a = 0.22 + 0.78 * pow(f, 1.4);
      gl_FragColor = vec4(col + spec, clamp(a + spec, 0.0, 1.0));
      #include <colorspace_fragment>
    }`,
  transparent: true, depthWrite: false,
});
const bubbleMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 18, 12), bubbleMat, MAXB);
bubbleMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); bubbleMesh.frustumCulled = false; bubbleMesh.renderOrder = 5; beaker.add(bubbleMesh);
const GROW = 0.35;   // a bubble swells at the cut end before it lets go
function spawnBubble() {
  if (E.bubbles.length >= MAXB) return;
  E.bubbles.push({ age: 0, r: 0.24 + Math.random() * 0.12, ph: Math.random() * TAU, sx: (Math.random() - 0.5) * 0.25, sz: (Math.random() - 0.5) * 0.25, drift: (Math.random() - 0.5) * 0.9 });
}
function bubblePos(b, out) {
  const u = clamp((b.age - GROW) / (BUBBLE_RISE_S - GROW), 0, 1);
  const y = lerp(CUT_Y + 0.12, WATER_Y - b.r * 0.6, u ** 1.25);
  const sway = Math.sin(b.age * 5 + b.ph) * 0.18 * u;
  return out.set(b.sx + b.drift * u + sway, y + (u === 0 ? b.r * (b.age / GROW) : 0), b.sz + Math.cos(b.age * 4 + b.ph) * 0.15 * u);
}
const ripples = Array.from({ length: 14 }, () => {
  const m = new THREE.Mesh(new THREE.RingGeometry(0.85, 1, 40), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
  m.rotation.x = -Math.PI / 2; m.visible = false; m.renderOrder = 7; beaker.add(m); return { m, t: 1 };
});
let rippleI = 0;
function popAt(b) {
  const r = ripples[rippleI++ % ripples.length], p = bubblePos({ ...b, age: BUBBLE_RISE_S }, V3());
  r.t = 0; r.m.position.set(p.x, WATER_Y + 0.02, p.z); r.m.visible = true;
}
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = V3(), _s = V3();
function drawBubbles(dt) {
  E.bubbles.forEach((b, i) => {
    bubblePos(b, _p);
    const g = clamp(b.age / GROW, 0, 1), r = b.r * (0.35 + 0.65 * g);
    _m.compose(_p, _q, _s.set(r, r * (1 + 0.08 * Math.sin(b.age * 9)), r)); bubbleMesh.setMatrixAt(i, _m);
  });
  bubbleMesh.count = E.bubbles.length; bubbleMesh.instanceMatrix.needsUpdate = true;
  for (const r of ripples) {
    if (!r.m.visible) continue;
    if (!(E.running && E.paused)) r.t += dt / 0.9;
    if (r.t >= 1) { r.m.visible = false; continue; }
    const s = 0.25 + r.t * 1.3; r.m.scale.set(s, s, 1); r.m.material.opacity = 0.7 * (1 - r.t);
  }
}

/* ---------- lamp ---------- */
const LAMP_Y = 6.5;
const lamp = new THREE.Group(); scene.add(lamp);
const lampParts = [];
{
  const metal = new THREE.MeshStandardMaterial({ color: 0x2f3a46, roughness: 0.35, metalness: 0.6 });
  const accent = new THREE.MeshStandardMaterial({ color: 0x0e6a70, roughness: 0.4, metalness: 0.3 });
  const base = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.6, 1, 48), metal); base.position.set(-4.5, 0.5, 0); base.castShadow = true;
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 11, 16), metal); pole.position.set(-4.5, 6, 0);
  const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 2.6, 16), metal); arm.rotation.z = Math.PI / 2; arm.position.set(-3.3, 11.2, 0);
  const elbow = new THREE.Mesh(new THREE.SphereGeometry(0.45, 16, 12), metal); elbow.position.set(-4.5, 11.3, 0);
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 4.4, 16), metal); neck.position.set(-2.0, 9.0, 0); neck.rotation.z = 0.15;
  // shade: an open cone pointing at the beaker
  const shade = new THREE.Mesh(new THREE.CylinderGeometry(3.3, 1.3, 4.2, 48, 1, true), accent);
  shade.rotation.z = -Math.PI / 2; shade.position.set(-1.2, LAMP_Y, 0); shade.material.side = THREE.DoubleSide; shade.castShadow = true;
  const cap = new THREE.Mesh(new THREE.CircleGeometry(1.3, 32), accent); cap.rotation.y = -Math.PI / 2; cap.position.set(-3.3, LAMP_Y, 0);
  lamp.add(base, pole, arm, elbow, neck, shade, cap);
  lampParts.push(base, pole, arm, elbow, neck, shade, cap);
}
const bulbMat = new THREE.MeshStandardMaterial({ color: 0xfff4d6, emissive: 0xffe2a0, emissiveIntensity: 2.4 });
const bulb = new THREE.Mesh(new THREE.SphereGeometry(1.05, 24, 16), bulbMat); bulb.position.set(-0.4, LAMP_Y, 0); lamp.add(bulb); lampParts.push(bulb);
const glowTex = canvasTex(128, 128, (g, w) => { const gr = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2); gr.addColorStop(0, 'rgba(255,240,200,1)'); gr.addColorStop(0.35, 'rgba(255,214,120,0.45)'); gr.addColorStop(1, 'rgba(255,200,90,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, w); });
const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
glow.scale.set(9, 9, 1); glow.position.set(0.2, LAMP_Y, 0); lamp.add(glow);
// the beam: a soft cone of light from the bulb to the beaker
const beamGeo = new THREE.CylinderGeometry(1, 0.25, 1, 48, 1, true); beamGeo.rotateZ(Math.PI / 2); beamGeo.translate(0.5, 0, 0);
const beamMat = new THREE.ShaderMaterial({
  uniforms: { uO: { value: 0.3 } },
  vertexShader: `varying float vX; varying vec3 vN; varying vec3 vV; void main() { vX = position.x; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = -mv.xyz; gl_Position = projectionMatrix * mv; }`,
  fragmentShader: `uniform float uO; varying float vX; varying vec3 vN; varying vec3 vV;
    void main() { float f = abs(dot(normalize(vN), normalize(vV))); float a = uO * pow(f, 1.6) * (1.0 - 0.75 * vX);
      gl_FragColor = vec4(1.0, 0.86, 0.55, a); }`,
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
});
const beam = new THREE.Mesh(beamGeo, beamMat); beam.renderOrder = 8; scene.add(beam);
const spot = new THREE.SpotLight(0xffe0a0, 0, 0, 0.42, 0.65, 0);
spot.castShadow = true; spot.shadow.mapSize.set(1024, 1024); spot.shadow.bias = -0.0004;
scene.add(spot, spot.target); spot.target.position.set(0, LAMP_Y, 0);

// distance marker on the ruler
const dimMat = new THREE.LineDashedMaterial({ color: 0x1c2430, dashSize: 0.8, gapSize: 0.5 });
const dimLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints([V3(), V3(1, 0, 0)]), dimMat); scene.add(dimLine);
const dropMat = new THREE.LineBasicMaterial({ color: 0x1c2430, transparent: true, opacity: 0.5 });
const drops = [0, 1].map(() => { const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints([V3(), V3(0, 1, 0)]), dropMat); scene.add(l); return l; });

let shownD = 10;
function updateLamp(dt) {
  shownD += (E.d - shownD) * Math.min(1, dt * 12);
  const d = shownD;
  lamp.position.x = -d;
  const rel = (MIN_DISTANCE_CM / d) ** 2;
  spot.position.set(-d + 0.2, LAMP_Y, 0);
  spot.intensity = 900 * rel / 4 + 40;
  spot.angle = clamp(Math.atan(5.5 / d) + 0.08, 0.14, 0.55);
  beam.position.set(-d + 0.6, LAMP_Y, 0);
  const spread = Math.tan(spot.angle) * (d - 0.6);
  beam.scale.set(Math.max(1, d - 0.6), 1, 1);
  beam.scale.y = beam.scale.z = Math.max(1, spread);
  beamMat.uniforms.uO.value = (isDark() ? 0.16 : 0.1) * (0.25 + rel);
  waterMat.emissiveIntensity = 0.05 + 0.3 * rel;
  glow.material.opacity = 0.65 + 0.35 * rel;
  // dimension line from the bulb to the pondweed, just above the ruler
  const y = 0.45, z = RULER_Z - 1.2;
  dimLine.geometry.setFromPoints([V3(-d, y, z), V3(0, y, z)]); dimLine.computeLineDistances();
  drops[0].geometry.setFromPoints([V3(-d, y, z), V3(-d, LAMP_Y - 1.2, 0)]);
  drops[1].geometry.setFromPoints([V3(0, y, z), V3(0, 1.0, 0)]);
}
const isDark = () => document.documentElement.classList.contains('dark');

/* ---------- drag the lamp along the bench ---------- */
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), benchPlane = new THREE.Plane(V3(0, 1, 0), -LAMP_Y);
let drag = null;
function pointer(e) { const r = canvas.getBoundingClientRect(); ndc.set((e.clientX - r.left) / r.width * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); ray.setFromCamera(ndc, camera); }
const canMove = () => !(E.running && !E.paused);
canvas.addEventListener('pointerdown', e => {
  pointer(e);
  if (!canMove() || !ray.intersectObjects(lampParts)[0]) return;
  const hit = V3(); ray.ray.intersectPlane(benchPlane, hit);
  drag = { off: hit.x - lamp.position.x }; controls.enabled = false;
  canvas.setPointerCapture(e.pointerId); canvas.classList.add('lamp-drag'); el.hint.style.opacity = 0;
});
canvas.addEventListener('pointermove', e => {
  pointer(e);
  if (drag) { const hit = V3(); if (ray.ray.intersectPlane(benchPlane, hit)) setDistance(-(hit.x - drag.off)); return; }
  canvas.classList.toggle('lamp-hover', canMove() && !!ray.intersectObjects(lampParts)[0]);
});
const endDrag = () => { if (!drag) return; drag = null; controls.enabled = true; canvas.classList.remove('lamp-drag'); };
canvas.addEventListener('pointerup', endDrag); canvas.addEventListener('pointercancel', endDrag);

/* ---------- labels ---------- */
const LABELS = [
  { text: 'Lamp', at: () => V3(-shownD - 4.5, 12.5, 0), dx: -30, dy: -36 },
  { text: 'Pondweed (Elodea)', at: () => V3(0.6, 4, 0.4), dx: 120, dy: 50 },
  { text: 'Oxygen bubbles', at: () => V3(0.2, 11, 0), dx: 110, dy: -40, when: () => VIEW.current === 'close' && E.bubbles.length > 0 },
  { text: () => `${E.d} cm`, cls: 'dist', at: () => V3(-shownD / 2, 0.5, RULER_Z - 1.2), dx: 0, dy: -26, line: false },
];
const labelEls = LABELS.map(L => { const d = document.createElement('div'); d.className = 'label ' + (L.cls || ''); labelsEl.appendChild(d); return d; });
const _v = V3();
function drawLabels() {
  const lines = [];
  LABELS.forEach((L, i) => {
    const d = labelEls[i];
    if (L.when && !L.when()) { d.style.display = 'none'; return; }
    _v.copy(L.at()).project(camera);
    if (_v.z > 1) { d.style.display = 'none'; return; }
    const ax = (_v.x + 1) / 2 * W, ay = (1 - _v.y) / 2 * H, k = Math.min(1, W / 800);
    const t = typeof L.text === 'function' ? L.text() : L.text; if (d._t !== t) { d.textContent = t; d._t = t; }
    d.style.display = '';
    const hw = d.offsetWidth / 2 + 6, x = clamp(ax + L.dx * k, hw, W - hw), y = clamp(ay + L.dy * k, 70, H - 20);
    d.style.left = x + 'px'; d.style.top = y + 'px';
    if (L.line !== false) lines.push([ax, ay, x, y]);
  });
  leaders.innerHTML = lines.map(([a, b, c, d]) => `<line x1="${a}" y1="${b}" x2="${c}" y2="${d}" stroke="var(--faint)" stroke-width="1.3"/><circle cx="${a}" cy="${b}" r="3" fill="var(--ink)"/>`).join('');
}

/* ---------- camera views ---------- */
const VIEW = { current: 'bench', from: null, to: null, t: 1 };
const VIEWS = {
  bench: () => ({ target: V3(-20, 5, 1), dist: 72, elev: 11, az: 6 }),
  close: () => ({ target: V3(-3, 7.6, 0), dist: 41, elev: 7, az: -18 }),
};
function viewPose(name) {
  const v = VIEWS[name](), e = v.elev * Math.PI / 180, a = v.az * Math.PI / 180;
  let dist = v.dist; const aspect = W / H; if (aspect < 1.5) dist *= clamp(1.5 / aspect, 1, 2.4);
  return { p: v.target.clone().add(V3(Math.cos(e) * Math.sin(a), Math.sin(e), Math.cos(e) * Math.cos(a)).multiplyScalar(dist)), q: v.target };
}
function setView(name, instant = false) {
  VIEW.current = name; VIEW.from = { p: camera.position.clone(), q: controls.target.clone() }; VIEW.to = viewPose(name); VIEW.t = instant ? 1 : 0;
  if (instant) { camera.position.copy(VIEW.to.p); controls.target.copy(VIEW.to.q); }
  $$('[data-view]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.view === name)));
}
$$('[data-view]').forEach(b => b.addEventListener('click', () => setView(b.dataset.view)));
controls.addEventListener('start', () => { VIEW.t = 1; });

/* ---------- theme ---------- */
function applyTheme() {
  const dark = isDark();
  hemi.intensity = dark ? 0.55 : 0.9; room.intensity = dark ? 0.45 : 0.9;
  dimMat.color.set(dark ? 0xe7e9ed : 0x1c2430); dropMat.color.set(dark ? 0xe7e9ed : 0x1c2430);
  if (E.graph) generateGraph();
}
$('#themeBtn').addEventListener('click', () => {
  const dark = !isDark(); document.documentElement.classList.toggle('dark', dark);
  try { localStorage.setItem('tsf_theme', dark ? 'dark' : 'light'); } catch { }
  applyTheme();
});

/* ---------- main loop ---------- */
function resize() {
  W = stage.clientWidth; H = stage.clientHeight; if (!W || !H) return;
  renderer.setSize(W, H, false); camera.aspect = W / H; camera.updateProjectionMatrix();
  if (VIEW.t >= 1) setView(VIEW.current, true);
}
new ResizeObserver(resize).observe(stage);
let last = performance.now(), clock = 0;
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now; clock += dt;
  stepExperiment(dt);
  updateLamp(dt);
  // the sprig sways very gently in the water
  weed.rotation.z = Math.sin(clock * 0.6) * 0.025; weed.rotation.x = Math.sin(clock * 0.45 + 1) * 0.02;
  drawBubbles(dt);
  if (VIEW.t < 1 && VIEW.to) { VIEW.t = Math.min(1, VIEW.t + dt / 1.2); const k = ease(VIEW.t); camera.position.lerpVectors(VIEW.from.p, VIEW.to.p, k); controls.target.lerpVectors(VIEW.from.q, VIEW.to.q, k); }
  controls.update();
  renderer.render(scene, camera);
  drawLabels();
  requestAnimationFrame(loop);
}

setDistance(10); renderTable(); applyTheme();
resize(); setView('bench', true);
requestAnimationFrame(loop);

// For automated checks only
window.__pw = { E, setDistance, setView, camera, lamp, startExperiment, stopExperiment };
