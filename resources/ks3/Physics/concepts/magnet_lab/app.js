// Magnet Lab (KS3) — bar magnets, iron filings, plotting compass and Earth's field.
// Plain three.js, loaded from ./vendor so nothing is fetched from other sites.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import LAND from './land.js';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const TAU = Math.PI * 2;
const wrapPi = a => Math.atan2(Math.sin(a), Math.cos(a));

/* ------------------------------------------------------------------ */
/* State                                                                */
/* ------------------------------------------------------------------ */
const MAG = { L: 2.4, W: 0.6, H: 0.36, pole: 0.2 };       // magnet size; poles sit 0.2 inside each end
const TABLE_Y = -MAG.H / 2;                               // table top, magnets rest on it
const BOUNDS = { x: 9.2, z: 5.8 };                        // where magnets may go

const S = {
  tab: 'bar', setup: 1, view: 'top',
  opt: {
    lines: true, flow: true, compasses: false, shade: false, physics: false, predict: false,
    filingLines: false, joinDots: true, realLine: false,
    xray: false, earthLines: true, earthCompasses: false, spin: false,
  },
  revealed: true,
  magnets: [],
  selected: 0,
  dirty: true,
  time: 0,
};

function makeMagnet(id, x, z, angle) {
  return { id, x, z, angle, strength: 50, vx: 0, vz: 0, w: 0, dragging: false };
}
function setSetup(n, preset = 'attract') {
  S.setup = n;
  if (n === 1) S.magnets = [makeMagnet(1, 0, 0, 0)];
  else applyPreset(preset, true);
  S.selected = 0;
  markChanged();
  buildMagnetMeshes();
  renderMagnetCards();
  syncUI();
}
function applyPreset(name, fresh = false) {
  const keep = S.magnets.map(m => m.strength);
  const P = {
    attract: [[-2.3, 0, 0], [2.3, 0, 0]],
    repel: [[-2.3, 0, 0], [2.3, 0, Math.PI]],
    side: [[0, -0.85, 0], [0, 0.85, Math.PI]],
  }[name];
  S.magnets = P.map(([x, z, a], i) => {
    const m = makeMagnet(i + 1, x, z, a);
    if (!fresh && keep[i]) m.strength = keep[i];
    return m;
  });
  S.setup = 2;
}
function markChanged() {
  S.dirty = true;
  if (S.opt.predict) S.revealed = false;
}

/* ------------------------------------------------------------------ */
/* Physics model                                                        */
/* Each magnet is modelled as two point poles (N +q, S -q) near its      */
/* ends. Good enough for KS3 field shapes, attraction and repulsion.     */
/* ------------------------------------------------------------------ */
function poles(m) {
  const h = MAG.L / 2 - MAG.pole, c = Math.cos(m.angle), s = Math.sin(m.angle), q = m.strength / 50;
  return [
    { x: m.x + c * h, z: m.z + s * h, q },   // N
    { x: m.x - c * h, z: m.z - s * h, q: -q } // S
  ];
}
let POLES = [];
function refreshPoles() { POLES = S.magnets.flatMap(poles); }

function fieldAt(x, y, z, out) {
  let bx = 0, by = 0, bz = 0;
  for (const p of POLES) {
    const dx = x - p.x, dy = y, dz = z - p.z;
    const r2 = dx * dx + dy * dy + dz * dz + 0.004;
    const k = p.q / (r2 * Math.sqrt(r2));
    bx += dx * k; by += dy * k; bz += dz * k;
  }
  out.x = bx; out.y = by; out.z = bz;
  return out;
}
// Which magnet (if any) contains the point; returns {i, a} where a = position along the axis.
function insideMagnet(x, y, z, pad = 0) {
  for (let i = 0; i < S.magnets.length; i++) {
    const m = S.magnets[i], c = Math.cos(m.angle), s = Math.sin(m.angle);
    const dx = x - m.x, dz = z - m.z;
    const a = dx * c + dz * s, b = -dx * s + dz * c;
    if (Math.abs(a) < MAG.L / 2 + pad && Math.abs(b) < MAG.W / 2 + pad && Math.abs(y) < MAG.H / 2 + pad) return { i, a };
  }
  return null;
}

const _b = new THREE.Vector3(), _b2 = new THREE.Vector3();
// Follow the field from a starting point. sign +1 goes with the field (N→S), -1 against it.
function trace(x, y, z, sign, flat, maxSteps = 700) {
  const pts = [new THREE.Vector3(x, y, z)];
  const h = 0.07;
  let end = 'out', left = !insideMagnet(x, y, z);
  for (let i = 0; i < maxSteps; i++) {
    fieldAt(x, y, z, _b);
    let len = _b.length(); if (len < 1e-7) { end = 'null'; break; }
    // midpoint (RK2) step
    const mx = x + sign * _b.x / len * h * 0.5, my = flat ? 0 : y + sign * _b.y / len * h * 0.5, mz = z + sign * _b.z / len * h * 0.5;
    fieldAt(mx, my, mz, _b2);
    len = _b2.length(); if (len < 1e-7) { end = 'null'; break; }
    x += sign * _b2.x / len * h; z += sign * _b2.z / len * h; y = flat ? 0 : y + sign * _b2.y / len * h;
    const inside = insideMagnet(x, y, z);
    if (inside && left) {
      pts.push(new THREE.Vector3(x, y, z));
      end = inside.a < 0 ? 'S' : 'N';
      break;
    }
    if (!inside) left = true;
    if (Math.abs(x) > 15 || Math.abs(z) > 10 || Math.abs(y) > 9) break;
    pts.push(new THREE.Vector3(x, y, z));
  }
  return { pts, end };
}

function seedsAround(p, count, flat) {
  const out = [];
  const r = 0.42;
  if (flat) {
    for (let k = 0; k < count; k++) {
      const a = (k + 0.5) / count * TAU;
      out.push([p.x + Math.cos(a) * r, 0, p.z + Math.sin(a) * r]);
    }
  } else {
    const n = count * 2;
    for (let k = 0; k < n; k++) {           // Fibonacci sphere
      const yy = 1 - (k + 0.5) / n * 2, rr = Math.sqrt(1 - yy * yy), th = k * 2.399963;
      out.push([p.x + Math.cos(th) * rr * r, yy * r, p.z + Math.sin(th) * rr * r]);
    }
  }
  return out.filter(([x, y, z]) => !insideMagnet(x, y, z));
}

function computeFieldLines(flat) {
  refreshPoles();
  const lines = [];
  for (const p of POLES) {
    const count = Math.round(clamp(22 * Math.sqrt(Math.abs(p.q)), 10, 40));
    for (const [x, y, z] of seedsAround(p, count, flat)) {
      if (p.q > 0) {
        const t = trace(x, y, z, +1, flat);
        if (t.pts.length > 3) lines.push(t.pts);
      } else {
        // lines arriving at S that did not start at an N pole (e.g. from far away)
        const t = trace(x, y, z, -1, flat);
        if (t.end !== 'N' && t.pts.length > 3) lines.push(t.pts.reverse());
      }
    }
  }
  return lines;
}

/* ------------------------------------------------------------------ */
/* Renderer, scene, camera                                              */
/* ------------------------------------------------------------------ */
const stage = $('#stage'), canvas = $('#cv'), labelLayer = $('#labels');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 200);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.12;

scene.add(new THREE.AmbientLight(0xffffff, 1.4));
const sun = new THREE.DirectionalLight(0xffffff, 2.2);
sun.position.set(6, 12, 8);
scene.add(sun);

const tableRoot = new THREE.Group(); scene.add(tableRoot);
const earthWorld = new THREE.Group(); scene.add(earthWorld);

const CSS = {};
function readTheme() {
  const cs = getComputedStyle(document.documentElement);
  for (const k of ['page', 'surface', 'ink', 'muted', 'faint', 'line', 'line-strong', 'accent', 'north', 'south', 'table', 'table-grid', 'field', 'filing', 'ocean', 'land', 'land-edge'])
    CSS[k] = cs.getPropertyValue('--' + k).trim();
}
readTheme();
const col = k => new THREE.Color(CSS[k]);

const lineMaterials = new Set();
function lineMat(opts) {
  const m = new LineMaterial({ linewidth: 2.5, worldUnits: false, ...opts });
  lineMaterials.add(m);
  return m;
}

/* ------------------------------------------------------------------ */
/* Field-line sets with moving arrows                                   */
/* ------------------------------------------------------------------ */
class FieldLineSet {
  constructor(parent, { colorKey = 'field', width = 2.5, arrowSize = 1, spacing = 1.5, maxArrows = 900, dashed = false } = {}) {
    this.group = new THREE.Group(); parent.add(this.group);
    this.colorKey = colorKey; this.spacing = spacing; this.lines = [];
    this.mat = lineMat({ color: col(colorKey), linewidth: width, dashed, dashSize: 0.18, gapSize: 0.14 });
    const cone = new THREE.ConeGeometry(0.085 * arrowSize, 0.26 * arrowSize, 12); cone.rotateZ(-Math.PI / 2);
    this.arrowMat = new THREE.MeshBasicMaterial({ color: col(colorKey) });
    this.arrows = new THREE.InstancedMesh(cone, this.arrowMat, maxArrows);
    this.arrows.count = 0; this.arrows.frustumCulled = false;
    this.group.add(this.arrows);
    this.max = maxArrows;
  }
  set(polys) {
    for (const l of this.lines) { this.group.remove(l.obj); l.obj.geometry.dispose(); }
    this.lines = polys.filter(p => p.length > 1).map(pts => {
      const g = new LineGeometry();
      g.setPositions(pts.flatMap(p => [p.x, p.y, p.z]));
      const obj = new Line2(g, this.mat);
      obj.computeLineDistances();
      this.group.add(obj);
      const cum = [0];
      for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + pts[i].distanceTo(pts[i - 1]));
      return { obj, pts, cum, len: cum[cum.length - 1] };
    });
  }
  recolor() { this.mat.color.set(CSS[this.colorKey]); this.arrowMat.color.set(CSS[this.colorKey]); }
  update(t, showArrows, speed = 0.9) {
    if (!showArrows) { this.arrows.count = 0; return; }
    let n = 0;
    const sp = this.spacing, phase = (t * speed) % sp;
    for (const L of this.lines) {
      if (L.len < sp * 0.6) continue;
      for (let s = phase + sp * 0.5; s < L.len - 0.15 && n < this.max; s += sp) {
        let lo = 0, hi = L.cum.length - 1;
        while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (L.cum[mid] < s) lo = mid; else hi = mid; }
        const a = L.pts[lo], b = L.pts[hi], f = (s - L.cum[lo]) / Math.max(1e-6, L.cum[hi] - L.cum[lo]);
        _v.copy(a).lerp(b, f);
        _dir.subVectors(b, a).normalize();
        _q.setFromUnitVectors(X_AXIS, _dir);
        _m4.compose(_v, _q, ONE);
        this.arrows.setMatrixAt(n++, _m4);
      }
    }
    this.arrows.count = n;
    this.arrows.instanceMatrix.needsUpdate = true;
  }
  set visible(v) { this.group.visible = v; }
  get visible() { return this.group.visible; }
}
const _v = new THREE.Vector3(), _dir = new THREE.Vector3(), _q = new THREE.Quaternion(), _m4 = new THREE.Matrix4();
const X_AXIS = new THREE.Vector3(1, 0, 0), Y_AXIS = new THREE.Vector3(0, 1, 0), ONE = new THREE.Vector3(1, 1, 1);

/* ------------------------------------------------------------------ */
/* The table (shared by bar magnets, filings and plotting compass)       */
/* ------------------------------------------------------------------ */
const tableMat = new THREE.MeshStandardMaterial({ color: col('table'), roughness: 1, transparent: true });
const table = new THREE.Mesh(new THREE.PlaneGeometry(40, 26), tableMat);
table.rotation.x = -Math.PI / 2; table.position.y = TABLE_Y - 0.002;
tableRoot.add(table);
const grid = new THREE.GridHelper(40, 40, col('table-grid'), col('table-grid'));
grid.position.y = TABLE_Y - 0.001;
tableRoot.add(grid);

// Field strength shading
const SHADE = { w: 192, h: 120, sx: 32, sz: 20 };
const shadeData = new Uint8Array(SHADE.w * SHADE.h * 4);
const shadeTex = new THREE.DataTexture(shadeData, SHADE.w, SHADE.h);
shadeTex.magFilter = THREE.LinearFilter; shadeTex.minFilter = THREE.LinearFilter;
const shadeMesh = new THREE.Mesh(new THREE.PlaneGeometry(SHADE.sx, SHADE.sz), new THREE.MeshBasicMaterial({ map: shadeTex, transparent: true, depthWrite: false }));
shadeMesh.rotation.x = -Math.PI / 2; shadeMesh.position.y = TABLE_Y + 0.002;
tableRoot.add(shadeMesh);
function updateShade() {
  const c = col('field'); const r = c.r * 255, g = c.g * 255, b = c.b * 255;
  for (let j = 0; j < SHADE.h; j++) {
    const z = -((j + 0.5) / SHADE.h - 0.5) * SHADE.sz;  // texture row 0 is the far (−z) edge after rotation
    for (let i = 0; i < SHADE.w; i++) {
      const x = ((i + 0.5) / SHADE.w - 0.5) * SHADE.sx;
      fieldAt(x, 0, z, _b);
      const a = clamp(Math.log10(_b.length() * 40 + 1) / 2.2, 0, 1);
      const k = (j * SHADE.w + i) * 4;
      shadeData[k] = r; shadeData[k + 1] = g; shadeData[k + 2] = b; shadeData[k + 3] = a * a * 200;
    }
  }
  shadeTex.needsUpdate = true;
}

// Magnet meshes
function letterTexture(letter, bg) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, 256, 128);
  g.fillStyle = '#ffffff'; g.font = '700 92px system-ui, -apple-system, "Segoe UI", sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(letter, 128, 70);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
let magnetMeshes = [];
const magnetGroup = new THREE.Group(); tableRoot.add(magnetGroup);
function buildMagnetMeshes() {
  for (const g of magnetMeshes) { magnetGroup.remove(g); g.traverse(o => { o.geometry?.dispose(); [].concat(o.material || []).forEach(m => { m.map?.dispose(); m.dispose(); }); }); }
  magnetMeshes = S.magnets.map((m, i) => {
    const g = new THREE.Group(); g.userData.index = i;
    for (const [letter, key, sx] of [['N', 'north', 1], ['S', 'south', -1]]) {
      const side = new THREE.MeshStandardMaterial({ color: col(key), roughness: 0.45, metalness: 0.1 });
      const top = new THREE.MeshStandardMaterial({ map: letterTexture(letter, CSS[key]), roughness: 0.45 });
      const box = new THREE.Mesh(new THREE.BoxGeometry(MAG.L / 2, MAG.H, MAG.W), [side, side, top, side, side, side]);
      box.position.x = sx * MAG.L / 4; box.userData.index = i; box.userData.pole = letter;
      g.add(box);
    }
    magnetGroup.add(g);
    return g;
  });
  placeMagnets();
}
function placeMagnets() {
  S.magnets.forEach((m, i) => { const g = magnetMeshes[i]; if (!g) return; g.position.set(m.x, 0, m.z); g.rotation.y = -m.angle; });
  const sel = S.magnets[S.selected];
  ring.visible = !!sel && S.tab !== 'earth';
  if (sel) { ring.position.set(sel.x, TABLE_Y + 0.01, sel.z); ringHit.position.copy(ring.position); }
}
// Rotation ring for the selected magnet
const ringMat = new THREE.MeshBasicMaterial({ color: col('accent'), transparent: true, opacity: 0.55 });
const ring = new THREE.Mesh(new THREE.TorusGeometry(1.6, 0.025, 8, 96), ringMat);
ring.rotation.x = -Math.PI / 2; tableRoot.add(ring);
const ringHit = new THREE.Mesh(new THREE.TorusGeometry(1.6, 0.22, 6, 48), new THREE.MeshBasicMaterial({ visible: false }));
ringHit.rotation.x = -Math.PI / 2; tableRoot.add(ringHit);

// Field lines on the table
const barLines = new FieldLineSet(tableRoot, { spacing: 1.35 });

// Neutral points
const neutralGroup = new THREE.Group(); tableRoot.add(neutralGroup);
const crossMat = new THREE.MeshBasicMaterial({ color: col('ink') });
function makeCross() {
  const g = new THREE.Group();
  for (const a of [Math.PI / 4, -Math.PI / 4]) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.02, 0.07), crossMat);
    bar.rotation.y = a; g.add(bar);
  }
  return g;
}
const crosses = [makeCross(), makeCross()];
crosses.forEach(c => { c.visible = false; neutralGroup.add(c); });
let neutralPts = [];
function findNeutralPoints() {
  neutralPts = [];
  if (S.magnets.length < 2) return;
  const st = 0.15, nx = Math.round(18 / st), nz = Math.round(12 / st), B = new Float32Array((nx + 1) * (nz + 1));
  const X = i => -9 + i * st, Z = j => -6 + j * st;
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
    const x = X(i), z = Z(j);
    B[j * (nx + 1) + i] = insideMagnet(x, 0, z, 0.15) ? 1e9 : fieldAt(x, 0, z, _b).length();
  }
  const cands = [];
  for (let j = 1; j < nz; j++) for (let i = 1; i < nx; i++) {
    const v = B[j * (nx + 1) + i]; let isMin = true;
    for (let dj = -1; dj <= 1 && isMin; dj++) for (let di = -1; di <= 1; di++) if ((di || dj) && B[(j + dj) * (nx + 1) + i + di] <= v) { isMin = false; break; }
    if (!isMin) continue;
    let ring = 0; for (let k = 0; k < 12; k++) { const a = k / 12 * TAU; ring += fieldAt(X(i) + Math.cos(a), 0, Z(j) + Math.sin(a), _b).length(); }
    ring /= 12;
    if (v < 0.12 * ring) cands.push({ x: X(i), z: Z(j), v });
  }
  cands.sort((a, b) => a.v - b.v);
  neutralPts = cands.slice(0, 2).map(c => {   // refine
    let best = c;
    for (let dz = -0.15; dz <= 0.15; dz += 0.015) for (let dx = -0.15; dx <= 0.15; dx += 0.015) {
      const v = fieldAt(c.x + dx, 0, c.z + dz, _b).length(); if (v < best.v) best = { x: c.x + dx, z: c.z + dz, v };
    }
    return best;
  });
}

/* ------------------------------------------------------------------ */
/* Compasses                                                            */
/* ------------------------------------------------------------------ */
function needleGeometry(len, half) {
  const sh = new THREE.Shape();
  if (half === 'N') { sh.moveTo(0, -len * 0.2); sh.lineTo(len, 0); sh.lineTo(0, len * 0.2); }
  else { sh.moveTo(0, -len * 0.2); sh.lineTo(-len, 0); sh.lineTo(0, len * 0.2); }
  const g = new THREE.ShapeGeometry(sh); g.rotateX(-Math.PI / 2);
  return g;
}
const needleNMat = new THREE.MeshStandardMaterial({ color: col('north'), roughness: 0.5, side: THREE.DoubleSide });
const needleSMat = new THREE.MeshStandardMaterial({ color: col('line-strong'), roughness: 0.5, side: THREE.DoubleSide });
const dialMat = new THREE.MeshStandardMaterial({ color: col('surface'), roughness: 0.9, transparent: true, opacity: 0.92 });
const rimMat = new THREE.MeshStandardMaterial({ color: col('faint'), roughness: 0.6 });

// Spring model for a needle so it swings and settles like a real one.
function spinNeedle(st, target, dt) {
  const err = wrapPi(target - st.a);
  st.w += (err * 60 - st.w * 7) * dt;
  st.a += st.w * dt;
}

// Grid of small compasses (bar magnet tab)
const compassGrid = { group: new THREE.Group(), items: [] };
tableRoot.add(compassGrid.group);
(function buildCompassGrid() {
  const pts = [];
  for (let x = -8.25; x <= 8.26; x += 1.1) for (let z = -5.5; z <= 5.51; z += 1.1) pts.push([x, z]);
  const n = pts.length;
  const dial = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.36, 0.36, 0.03, 28), dialMat, n);
  const nN = new THREE.InstancedMesh(needleGeometry(0.3, 'N'), needleNMat, n);
  const nS = new THREE.InstancedMesh(needleGeometry(0.3, 'S'), needleSMat, n);
  [dial, nN, nS].forEach(m => { m.frustumCulled = false; compassGrid.group.add(m); });
  compassGrid.dial = dial; compassGrid.nN = nN; compassGrid.nS = nS;
  compassGrid.items = pts.map(([x, z]) => ({ x, z, a: Math.random() * TAU, w: 0 }));
})();
function updateCompassGrid(dt) {
  const { dial, nN, nS, items } = compassGrid;
  items.forEach((c, i) => {
    const hide = insideMagnet(c.x, 0, c.z, 0.38);
    if (hide) { _m4.makeScale(0, 0, 0); dial.setMatrixAt(i, _m4); nN.setMatrixAt(i, _m4); nS.setMatrixAt(i, _m4); return; }
    fieldAt(c.x, 0, c.z, _b);
    spinNeedle(c, Math.atan2(_b.z, _b.x), dt);
    _m4.makeTranslation(c.x, TABLE_Y + 0.015, c.z); dial.setMatrixAt(i, _m4);
    _q.setFromAxisAngle(Y_AXIS, -c.a); _v.set(c.x, TABLE_Y + 0.04, c.z); _m4.compose(_v, _q, ONE);
    nN.setMatrixAt(i, _m4); nS.setMatrixAt(i, _m4);
  });
  dial.instanceMatrix.needsUpdate = nN.instanceMatrix.needsUpdate = nS.instanceMatrix.needsUpdate = true;
}

// One big compass object (plotting tab and on the globe)
function makeCompass(radius) {
  const g = new THREE.Group();
  const dial = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, 0.04, 48), dialMat);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(radius, radius * 0.06, 10, 64), rimMat); rim.rotation.x = Math.PI / 2;
  const needle = new THREE.Group();
  needle.add(new THREE.Mesh(needleGeometry(radius * 0.85, 'N'), needleNMat), new THREE.Mesh(needleGeometry(radius * 0.85, 'S'), needleSMat));
  needle.position.y = 0.04;
  const pin = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.08, radius * 0.08, 0.06, 16), rimMat); pin.position.y = 0.05;
  g.add(dial, rim, needle, pin);
  g.userData = { needle, st: { a: 0, w: 0 }, radius };
  return g;
}

/* ------------------------------------------------------------------ */
/* Iron filings                                                         */
/* ------------------------------------------------------------------ */
const FIL = { n: 3800 };
const filingMat = new THREE.MeshStandardMaterial({ color: col('filing'), roughness: 0.55, metalness: 0.35 });
const filingMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.17, 0.012, 0.028), filingMat, FIL.n);
filingMesh.frustumCulled = false;
tableRoot.add(filingMesh);
const filings = Array.from({ length: FIL.n }, () => ({ x: 0, z: 0, a: 0, y: 0, vy: 0, ta: 0, delay: 0 }));
let filingsActive = false, filingsSprinkled = false;
function sprinkleFilings() {
  for (const f of filings) {
    do { f.x = (Math.random() - 0.5) * 18.4; f.z = (Math.random() - 0.5) * 11.6; } while (insideMagnet(f.x, 0, f.z, 0.06));
    f.a = Math.random() * Math.PI; f.ta = f.a;
    f.y = 2.5 + Math.random() * 2.5; f.vy = 0; f.delay = Math.random() * 0.5;
  }
  filingsActive = true; filingsSprinkled = true;
  setHint('Tap the paper to help the filings line up with the field.');
}
const _g = new THREE.Vector3();
function tapFilings() {
  if (!filingsSprinkled) sprinkleFilings();
  refreshPoles();
  const Bref = 0.05;
  for (const f of filings) {
    fieldAt(f.x, 0, f.z, _b);
    const B = _b.length(), strength = clamp(B / Bref, 0, 1);
    // filings have no N or S end, so they line up with the field either way round
    let target = Math.atan2(_b.z, _b.x);
    if (Math.abs(wrapPi(target - f.a)) > Math.PI / 2) target = wrapPi(target + Math.PI);
    f.ta = f.a + wrapPi(target - f.a) * (0.35 + 0.6 * strength) + (Math.random() - 0.5) * 0.5 * (1 - strength);
    // drift a little towards stronger field, so filings gather near the poles
    const e = 0.05;
    const gx = fieldAt(f.x + e, 0, f.z, _g).length() - fieldAt(f.x - e, 0, f.z, _g).length();
    const gz = fieldAt(f.x, 0, f.z + e, _g).length() - fieldAt(f.x, 0, f.z - e, _g).length();
    const gl = Math.hypot(gx, gz) || 1, step = 0.05 * strength;
    const nx = f.x + gx / gl * step, nz = f.z + gz / gl * step;
    if (!insideMagnet(nx, 0, nz, 0.05)) { f.x = nx; f.z = nz; }
    f.vy = 1.4 + Math.random() * 0.8; f.delay = Math.random() * 0.06;
  }
  filingsActive = true;
}
function updateFilings(dt) {
  if (!filingsActive) return;
  let moving = false;
  filings.forEach((f, i) => {
    if (f.delay > 0) { f.delay -= dt; moving = true; }
    else {
      if (f.y > 0 || f.vy > 0) { f.vy -= 14 * dt; f.y = Math.max(0, f.y + f.vy * dt); if (f.y === 0) f.vy = 0; moving = true; }
      const d = f.ta - f.a; if (Math.abs(d) > 0.002) { f.a += d * Math.min(1, dt * 10); moving = true; }
    }
    _q.setFromAxisAngle(Y_AXIS, -f.a); _v.set(f.x, TABLE_Y + 0.008 + f.y, f.z); _m4.compose(_v, _q, ONE);
    filingMesh.setMatrixAt(i, _m4);
  });
  filingMesh.instanceMatrix.needsUpdate = true;
  filingsActive = moving;
}

/* ------------------------------------------------------------------ */
/* Plotting compass practical                                           */
/* ------------------------------------------------------------------ */
const plot = { compass: makeCompass(0.5), x: 0, z: 0, lines: [[]], group: new THREE.Group() };
tableRoot.add(plot.group); plot.group.add(plot.compass);
const dotGeo = new THREE.CylinderGeometry(0.06, 0.06, 0.02, 14);
const dotMat = new THREE.MeshBasicMaterial({ color: col('ink') });
const plotDots = new THREE.Group(); plot.group.add(plotDots);
const plotLines = new FieldLineSet(plot.group, { colorKey: 'ink', width: 2.5 });
const realLine = new FieldLineSet(plot.group, { colorKey: 'field', width: 2, dashed: true });
function plotDir(x, z) { fieldAt(x, 0, z, _b); return Math.atan2(_b.z, _b.x); }
function resetPlotCompass() {
  refreshPoles();
  const m = S.magnets[0], c = Math.cos(m.angle), s = Math.sin(m.angle);
  plot.x = m.x + c * (MAG.L / 2 + 0.6) - s * 0.55; plot.z = m.z + s * (MAG.L / 2 + 0.6) + c * 0.55;
  plot.compass.userData.st.a = plotDir(plot.x, plot.z);
}
function markDot() {
  const a = plotDir(plot.x, plot.z), r = plot.compass.userData.radius * 0.85;
  const p = new THREE.Vector3(plot.x + Math.cos(a) * r, TABLE_Y + 0.02, plot.z + Math.sin(a) * r);
  plot.lines[plot.lines.length - 1].push(p);
  const d = new THREE.Mesh(dotGeo, dotMat); d.position.copy(p); plotDots.add(d);
  refreshPlot();
}
function stepCompassToDot() {
  const line = plot.lines[plot.lines.length - 1]; const dot = line[line.length - 1];
  if (!dot) return;
  const r = plot.compass.userData.radius * 0.85;
  let x = dot.x, z = dot.z;
  for (let k = 0; k < 4; k++) { const a = plotDir(x, z); x = dot.x + Math.cos(a) * r; z = dot.z + Math.sin(a) * r; }
  if (insideMagnet(x, 0, z, 0.3)) { setHint('You have reached the magnet. Start a new line from a different place near the N pole.'); return; }
  plot.x = clamp(x, -BOUNDS.x, BOUNDS.x); plot.z = clamp(z, -BOUNDS.z, BOUNDS.z);
}
function refreshPlot() {
  plotLines.set(S.opt.joinDots ? plot.lines.filter(l => l.length > 1).map(l => smoothThrough(l)) : []);
  const first = plot.lines.flat()[0];
  if (S.opt.realLine && plot.lines.some(l => l.length)) {
    refreshPoles();
    const polys = plot.lines.filter(l => l.length).map(l => {
      const p = l[0];
      const back = trace(p.x, 0, p.z, -1, true).pts.reverse(), fwd = trace(p.x, 0, p.z, +1, true).pts;
      return back.concat(fwd.slice(1)).map(q => new THREE.Vector3(q.x, TABLE_Y + 0.015, q.z));
    });
    realLine.set(polys);
  } else realLine.set([]);
  const n = plot.lines.flat().length;
  $('#dotCount').textContent = n ? `${n} dot${n === 1 ? '' : 's'} marked${first ? '' : ''}.` : 'No dots yet. Tip: tap the compass or press Space to mark a dot.';
  $('#stepBtn').disabled = !plot.lines[plot.lines.length - 1].length;
}
function smoothThrough(pts) {
  if (pts.length < 3) return pts.map(p => p.clone());
  return new THREE.CatmullRomCurve3(pts, false, 'centripetal').getPoints(pts.length * 8);
}
function clearPlot() { plotDots.clear(); plot.lines = [[]]; refreshPlot(); resetPlotCompass(); }

/* ------------------------------------------------------------------ */
/* Earth                                                                */
/* ------------------------------------------------------------------ */
const R = 2.6;
const earthRoot = new THREE.Group(); earthWorld.add(earthRoot);  // spins
function latLon(lat, lon, r = 1) {
  const th = (90 - lat) * Math.PI / 180, ph = (lon + 180) * Math.PI / 180;
  return new THREE.Vector3(-Math.cos(ph) * Math.sin(th) * r, Math.cos(th) * r, Math.sin(ph) * Math.sin(th) * r);
}
function toLatLon(v) {
  const n = v.clone().normalize();
  const lat = 90 - Math.acos(clamp(n.y, -1, 1)) * 180 / Math.PI;
  let lon = Math.atan2(n.z, -n.x) * 180 / Math.PI - 180; if (lon < -180) lon += 360;
  return { lat, lon };
}
const earthCanvas = document.createElement('canvas'); earthCanvas.width = 2048; earthCanvas.height = 1024;
const earthTex = new THREE.CanvasTexture(earthCanvas); earthTex.colorSpace = THREE.SRGBColorSpace; earthTex.anisotropy = 8;
function drawEarth() {
  const g = earthCanvas.getContext('2d'), W = earthCanvas.width, H = earthCanvas.height;
  g.fillStyle = CSS.ocean; g.fillRect(0, 0, W, H);
  const X = lon => (lon + 180) / 360 * W, Y = lat => (90 - lat) / 180 * H;
  g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 1.5;
  for (let lon = -180; lon <= 180; lon += 30) { g.beginPath(); g.moveTo(X(lon), 0); g.lineTo(X(lon), H); g.stroke(); }
  for (let lat = -60; lat <= 60; lat += 30) { g.beginPath(); g.moveTo(0, Y(lat)); g.lineTo(W, Y(lat)); g.stroke(); }
  g.strokeStyle = 'rgba(255,255,255,0.7)'; g.lineWidth = 2.5; g.beginPath(); g.moveTo(0, Y(0)); g.lineTo(W, Y(0)); g.stroke();
  g.fillStyle = CSS.land; g.strokeStyle = CSS['land-edge']; g.lineWidth = 2; g.lineJoin = 'round';
  for (const ring of LAND) {
    // unwrap longitudes so rings that cross the date line stay in one piece
    const pts = []; let prev = null, off = 0;
    for (const [lon, lat] of ring) { if (prev !== null && Math.abs(lon - prev) > 180) off += lon < prev ? 360 : -360; pts.push([lon + off, lat]); prev = lon; }
    for (const shift of [-360, 0, 360]) {
      g.beginPath();
      pts.forEach(([lon, lat], i) => (i ? g.lineTo : g.moveTo).call(g, X(lon + shift), Y(lat)));
      g.closePath(); g.fill(); g.stroke();
    }
  }
  earthTex.needsUpdate = true;
}
const earthMat = new THREE.MeshStandardMaterial({ map: earthTex, roughness: 0.9, transparent: true });
const earth = new THREE.Mesh(new THREE.SphereGeometry(R, 96, 64), earthMat);
earthRoot.add(earth);

// Rotation axis (geographic poles)
const axisMat = new THREE.MeshBasicMaterial({ color: col('faint') });
const axis = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 2 * R + 1.6, 12), axisMat);
earthWorld.add(axis);

// Magnetic axis: geomagnetic north pole is at about 80.7°N, 72.7°W (about 10° from the rotation axis)
const MAGLAT = 80.7, MAGLON = -72.7;
const CAM0 = latLon(22, -20, 11.5);   // starting view of the Earth
const magAxis = latLon(MAGLAT, MAGLON).normalize();      // in earthRoot coordinates
const dipoleM = magAxis.clone().negate();                 // Earth's "magnet" has its N end in the south
function earthField(p, out) {
  const r = p.length(), rh = _v.copy(p).divideScalar(r);
  const md = dipoleM.dot(rh);
  return out.copy(rh).multiplyScalar(3 * md).sub(dipoleM).divideScalar(r * r * r);
}
// Bar magnet inside the Earth
const innerMagnet = new THREE.Group();
for (const [key, letter, sx] of [['south', 'S', 1], ['north', 'N', -1]]) {
  const side = new THREE.MeshStandardMaterial({ color: col(key), roughness: 0.45 });
  const cap = new THREE.MeshStandardMaterial({ map: letterTexture(letter, CSS[key]), roughness: 0.45 });
  const b = new THREE.Mesh(new THREE.BoxGeometry(0.62, 1.7, 0.62), [side, side, cap, cap, side, side]);
  b.position.y = sx * 0.85; innerMagnet.add(b);
  b.geometry.groups.forEach(gr => { if (gr.materialIndex === 2 && sx < 0) gr.materialIndex = 0; if (gr.materialIndex === 3 && sx > 0) gr.materialIndex = 0; });
}
innerMagnet.quaternion.setFromUnitVectors(Y_AXIS, magAxis);
earthRoot.add(innerMagnet);

// Field lines: dipole lines r = L·R·sin²θ in planes around the magnetic axis
const earthLines = new FieldLineSet(earthRoot, { spacing: 2.1, arrowSize: 0.9, width: 2 });
(function buildEarthLines() {
  const e2 = CAM0.clone().addScaledVector(magAxis, -CAM0.dot(magAxis)).normalize();   // towards the viewer
  const e1 = new THREE.Vector3().crossVectors(e2, magAxis).normalize();                  // across the screen
  const polys = [];
  for (const L of [1.45, 2.0, 2.9]) {
    const th0 = Math.asin(Math.sqrt(1 / L));
    for (let k = 0; k < 8; k++) {
      const ph = k / 8 * TAU, dirP = e1.clone().multiplyScalar(Math.cos(ph)).addScaledVector(e2, Math.sin(ph));
      const pts = [];
      for (let i = 0; i <= 90; i++) {
        const th = (Math.PI - th0) - (Math.PI - 2 * th0) * i / 90;   // from the south up to the north
        const r = L * R * Math.sin(th) ** 2;
        pts.push(magAxis.clone().multiplyScalar(r * Math.cos(th)).addScaledVector(dirP, r * Math.sin(th)));
      }
      polys.push(pts);
    }
  }
  earthLines.set(polys);
})();

// Ring of compasses in space around the Earth
const earthRing = { group: new THREE.Group(), items: [] };
earthRoot.add(earthRing.group);
(function buildEarthRing() {
  const toView = CAM0.clone().addScaledVector(magAxis, -CAM0.dot(magAxis)).normalize();
  const e1 = new THREE.Vector3().crossVectors(toView, magAxis).normalize();
  const n = 22;
  for (let k = 0; k < n; k++) {
    const a = k / n * TAU;
    const p = magAxis.clone().multiplyScalar(Math.cos(a) * R * 1.8).addScaledVector(e1, Math.sin(a) * R * 1.8);
    const c = makeCompass(0.32);
    // lay the compass flat in the plane of the ring, facing outwards from it
    const normal = new THREE.Vector3().crossVectors(magAxis, e1).normalize();
    c.quaternion.setFromUnitVectors(Y_AXIS, normal);
    c.position.copy(p);
    earthRing.group.add(c);
    earthRing.items.push({ c, p, normal });
  }
})();

// Compass on the surface
const globeCompass = makeCompass(0.36);
earthRoot.add(globeCompass);
let compassLL = { lat: 51.5, lon: -0.13 };
const _n = new THREE.Vector3(), _tN = new THREE.Vector3(), _east = new THREE.Vector3(), _mb = new THREE.Matrix4();
function placeGlobeCompass(dt) {
  const n = latLon(compassLL.lat, compassLL.lon).normalize();
  _tN.copy(Y_AXIS).addScaledVector(n, -n.y);
  if (_tN.lengthSq() < 1e-6) _tN.set(1, 0, 0);
  _tN.normalize();
  _east.crossVectors(_tN, n).normalize();
  _mb.makeBasis(_tN, n, _east);
  globeCompass.quaternion.setFromRotationMatrix(_mb);
  globeCompass.position.copy(n).multiplyScalar(R + 0.02);
  const B = earthField(n.clone().multiplyScalar(R), new THREE.Vector3());
  const Bh = B.clone().addScaledVector(n, -B.dot(n));
  const st = globeCompass.userData.st;
  const weak = Bh.length() / B.length();
  const target = Math.atan2(Bh.dot(_east), Bh.dot(_tN));
  spinNeedle(st, target + (weak < 0.12 ? Math.sin(S.time * 1.7) * 1.2 : 0), dt);
  globeCompass.userData.needle.rotation.y = -st.a;
  return { heading: target * 180 / Math.PI, weak };
}

/* ------------------------------------------------------------------ */
/* HTML labels                                                          */
/* ------------------------------------------------------------------ */
const labels = [];
function addLabel(text, cls = '') {
  const el = document.createElement('div'); el.className = 'label ' + cls; el.textContent = text;
  labelLayer.appendChild(el);
  const L = { el, pos: new THREE.Vector3(), show: false, facing: null };
  labels.push(L); return L;
}
const LB = {
  neutral: [addLabel('Neutral point', 'x'), addLabel('Neutral point', 'x')],
  geoN: addLabel('Geographic North Pole', 'plain'),
  geoS: addLabel('Geographic South Pole', 'plain'),
  magN: addLabel('Magnetic north'),
  magS: addLabel('Magnetic south'),
  inS: addLabel('S pole of Earth’s magnet', 's'),
  inN: addLabel('N pole of Earth’s magnet', 'n'),
};
const _p = new THREE.Vector3();
function updateLabels() {
  const w = stage.clientWidth, h = stage.clientHeight;
  for (const L of labels) {
    let vis = L.show;
    if (vis && L.facing) { // hide labels on the far side of the globe
      _p.subVectors(camera.position, L.pos);
      if (_p.dot(L.facing) < 0) vis = false;
    }
    if (vis) {
      _p.copy(L.pos).project(camera);
      if (_p.z > 1) vis = false;
      else { L.el.style.left = ((_p.x + 1) / 2 * w) + 'px'; L.el.style.top = ((1 - _p.y) / 2 * h) + 'px'; }
    }
    L.el.style.display = vis ? '' : 'none';
  }
}

/* ------------------------------------------------------------------ */
/* Magnets that can move (two magnets, "Magnets can move" on)            */
/* ------------------------------------------------------------------ */
function corners(m, pad = 0) {
  const c = Math.cos(m.angle), s = Math.sin(m.angle), a = MAG.L / 2 + pad, b = MAG.W / 2 + pad;
  return [[a, b], [a, -b], [-a, -b], [-a, b]].map(([u, v]) => [m.x + u * c - v * s, m.z + u * s + v * c]);
}
// Separating-axis test for two rectangles; returns the push needed to separate them.
function overlap(m1, m2) {
  const A = corners(m1), B = corners(m2);
  let best = null;
  for (const m of [m1, m2]) for (const ax of [[Math.cos(m.angle), Math.sin(m.angle)], [-Math.sin(m.angle), Math.cos(m.angle)]]) {
    const pa = A.map(([x, z]) => x * ax[0] + z * ax[1]), pb = B.map(([x, z]) => x * ax[0] + z * ax[1]);
    const o = Math.min(Math.max(...pa), Math.max(...pb)) - Math.max(Math.min(...pa), Math.min(...pb));
    if (o <= 0) return null;
    if (!best || o < best.o) best = { o, ax };
  }
  const d = [m2.x - m1.x, m2.z - m1.z];
  if (d[0] * best.ax[0] + d[1] * best.ax[1] < 0) best.ax = [-best.ax[0], -best.ax[1]];
  return best; // push m2 along ax by o (or split)
}
function resolveOverlaps(moveBoth) {
  if (S.magnets.length < 2) return false;
  const [a, b] = S.magnets; const o = overlap(a, b);
  if (!o) return false;
  const fa = a.dragging ? 0 : b.dragging ? 1 : moveBoth ? 0.5 : 0, fb = 1 - fa;
  a.x -= o.ax[0] * o.o * fa; a.z -= o.ax[1] * o.o * fa;
  b.x += o.ax[0] * o.o * fb; b.z += o.ax[1] * o.o * fb;
  // stop them moving into each other
  for (const [m, sgn] of [[a, -1], [b, 1]]) {
    const vn = (m.vx * o.ax[0] + m.vz * o.ax[1]) * sgn;
    if (vn < 0) { m.vx -= o.ax[0] * vn * sgn; m.vz -= o.ax[1] * vn * sgn; }
    m.vx *= 0.6; m.vz *= 0.6; m.w *= 0.6;
  }
  return true;
}
function stepPhysics(dt) {
  if (S.magnets.length < 2) return;
  const [A, B] = S.magnets;
  const pa = poles(A), pb = poles(B);
  const F = [[0, 0, 0], [0, 0, 0]]; // fx, fz, torque
  for (const p of pa) for (const q of pb) {
    const dx = p.x - q.x, dz = p.z - q.z, r2 = dx * dx + dz * dz + 0.02, r = Math.sqrt(r2);
    const k = 14 * p.q * q.q / (r2 * r);       // like poles push apart, opposite poles pull together
    const fx = dx * k, fz = dz * k;
    F[0][0] += fx; F[0][1] += fz; F[0][2] += (p.x - A.x) * fz - (p.z - A.z) * fx;
    F[1][0] -= fx; F[1][1] -= fz; F[1][2] += -((q.x - B.x) * fz - (q.z - B.z) * fx);
  }
  [A, B].forEach((m, i) => {
    if (m.dragging) { m.vx = m.vz = m.w = 0; return; }
    m.vx += F[i][0] * dt; m.vz += F[i][1] * dt; m.w -= F[i][2] * dt / 0.7;
    const sp = Math.hypot(m.vx, m.vz); if (sp > 7) { m.vx *= 7 / sp; m.vz *= 7 / sp; }
    m.w = clamp(m.w, -6, 6);
    m.vx *= Math.exp(-1.4 * dt); m.vz *= Math.exp(-1.4 * dt); m.w *= Math.exp(-3.5 * dt);
    m.x += m.vx * dt; m.z += m.vz * dt; m.angle -= m.w * dt;
    if (Math.abs(m.x) > BOUNDS.x) { m.x = Math.sign(m.x) * BOUNDS.x; m.vx *= -0.3; }
    if (Math.abs(m.z) > BOUNDS.z) { m.z = Math.sign(m.z) * BOUNDS.z; m.vz *= -0.3; }
  });
  resolveOverlaps(true);
  const moving = [A, B].some(m => Math.hypot(m.vx, m.vz) > 0.01 || Math.abs(m.w) > 0.01);
  if (moving) { S.dirty = true; placeMagnets(); }
}

/* ------------------------------------------------------------------ */
/* Pointer interaction                                                  */
/* ------------------------------------------------------------------ */
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
const dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
let drag = null;
function setNdc(e) { const r = canvas.getBoundingClientRect(); ndc.set((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1); ray.setFromCamera(ndc, camera); }
function planePoint() { const p = new THREE.Vector3(); return ray.ray.intersectPlane(dragPlane, p) ? p : null; }

canvas.addEventListener('pointerdown', e => {
  setNdc(e);
  if (S.tab === 'earth') {
    const hit = ray.intersectObject(globeCompass, true)[0];
    if (hit) { drag = { kind: 'globe' }; controls.enabled = false; canvas.setPointerCapture(e.pointerId); }
    return;
  }
  if (S.tab === 'plot') {
    const hit = ray.intersectObject(plot.compass, true)[0];
    if (hit) {
      const p = planePoint();
      drag = { kind: 'plot', ox: plot.x - p.x, oz: plot.z - p.z, sx: e.clientX, sy: e.clientY, moved: false };
      controls.enabled = false; canvas.setPointerCapture(e.pointerId); return;
    }
  }
  if (ring.visible && ray.intersectObject(ringHit)[0] && !ray.intersectObjects(magnetMeshes, true)[0]) {
    const m = S.magnets[S.selected], p = planePoint();
    drag = { kind: 'rotate', m, start: Math.atan2(p.z - m.z, p.x - m.x), a0: m.angle };
    m.dragging = true; controls.enabled = false; canvas.setPointerCapture(e.pointerId); markChanged(); return;
  }
  const hit = ray.intersectObjects(magnetMeshes, true)[0];
  if (hit) {
    const i = hit.object.userData.index, m = S.magnets[i], p = planePoint();
    S.selected = i; placeMagnets();
    drag = { kind: 'move', m, ox: m.x - p.x, oz: m.z - p.z };
    m.dragging = true; controls.enabled = false; canvas.setPointerCapture(e.pointerId); markChanged();
    canvas.style.cursor = 'grabbing';
  }
});
canvas.addEventListener('pointermove', e => {
  setNdc(e);
  if (!drag) {
    if (S.tab === 'earth') canvas.style.cursor = ray.intersectObject(globeCompass, true)[0] ? 'grab' : 'default';
    else if (S.tab === 'plot' && ray.intersectObject(plot.compass, true)[0]) canvas.style.cursor = 'pointer';
    else canvas.style.cursor = ray.intersectObjects(magnetMeshes, true)[0] ? 'grab' : (ring.visible && ray.intersectObject(ringHit)[0]) ? 'ew-resize' : 'default';
    return;
  }
  if (drag.kind === 'globe') {
    const hit = ray.intersectObject(earth)[0];
    if (hit) { compassLL = toLatLon(earthRoot.worldToLocal(hit.point.clone())); updateNotice(); }
    return;
  }
  const p = planePoint(); if (!p) return;
  if (drag.kind === 'plot') {
    if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 6) drag.moved = true;
    const x = clamp(p.x + drag.ox, -BOUNDS.x, BOUNDS.x), z = clamp(p.z + drag.oz, -BOUNDS.z, BOUNDS.z);
    if (!insideMagnet(x, 0, z, 0.35)) { plot.x = x; plot.z = z; }
    return;
  }
  if (drag.kind === 'rotate') {
    const m = drag.m; m.angle = drag.a0 + wrapPi(Math.atan2(p.z - m.z, p.x - m.x) - drag.start);
  } else {
    const m = drag.m; m.x = clamp(p.x + drag.ox, -BOUNDS.x, BOUNDS.x); m.z = clamp(p.z + drag.oz, -BOUNDS.z, BOUNDS.z);
  }
  resolveOverlaps(false);
  S.dirty = true; placeMagnets();
});
function endDrag(e) {
  if (!drag) return;
  if (drag.kind === 'plot' && !drag.moved) markDot();
  if (drag.m) { drag.m.dragging = false; drag.m.vx = drag.m.vz = drag.m.w = 0; }
  drag = null; controls.enabled = true; canvas.style.cursor = '';
  try { canvas.releasePointerCapture(e.pointerId); } catch { }
  S.dirty = true; renderMagnetCards(); updateNotice();
  if (S.tab === 'plot') refreshPlot();
}
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);
window.addEventListener('keydown', e => {
  if (S.tab === 'plot' && e.code === 'Space' && !/INPUT|BUTTON|SELECT/.test(document.activeElement?.tagName || '')) { e.preventDefault(); markDot(); }
});

/* ------------------------------------------------------------------ */
/* Camera per tab                                                       */
/* ------------------------------------------------------------------ */
let camAnim = null;
function frameTop() {
  const w = stage.clientWidth || 1, h = stage.clientHeight || 1, aspect = w / h;
  const t = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const d = Math.max(6.4 / t, 9.8 / (t * aspect));
  return d;
}
function setCamera(instant = false) {
  let pos, target = new THREE.Vector3(0, 0, 0);
  controls.enablePan = false;
  if (S.tab === 'earth') {
    pos = CAM0.clone();
    controls.enableRotate = true; controls.minDistance = 5.5; controls.maxDistance = 24;
    controls.minPolarAngle = 0.25; controls.maxPolarAngle = Math.PI - 0.25;
  } else if (S.tab === 'bar' && S.view === '3d') {
    pos = new THREE.Vector3(0, 8.5, 12.5);
    controls.enableRotate = true; controls.minDistance = 6; controls.maxDistance = 30;
    controls.minPolarAngle = 0.15; controls.maxPolarAngle = Math.PI * 0.62;
  } else {
    pos = new THREE.Vector3(0, frameTop(), 0.001);
    controls.enableRotate = false; controls.minDistance = 4; controls.maxDistance = frameTop() * 1.4;
  }
  if (instant) { camera.position.copy(pos); controls.target.copy(target); controls.update(); }
  else camAnim = { from: camera.position.clone(), to: pos, t: 0, target };
}
function flyTo(lat, lon) {
  // turn the view so the place faces the camera (accounting for Earth's spin)
  const local = latLon(lat, lon, 10.5);
  const world = earthRoot.localToWorld(local.clone());
  world.normalize();
  const y = clamp(world.y + 0.12, -0.7, 0.7), hz = Math.hypot(world.x, world.z) || 1, k = Math.sqrt(1 - y * y) / hz;
  world.set(world.x * k, y, world.z * k);
  camAnim = { from: camera.position.clone(), to: world.setLength(10.5), t: 0, target: new THREE.Vector3(), arc: true };
}
function updateCamAnim(dt) {
  if (!camAnim) return;
  camAnim.t = Math.min(1, camAnim.t + dt / 0.9);
  const e = camAnim.t < 0.5 ? 4 * camAnim.t ** 3 : 1 - (-2 * camAnim.t + 2) ** 3 / 2;
  if (camAnim.arc) {
    const r = THREE.MathUtils.lerp(camAnim.from.length(), camAnim.to.length(), e);
    camera.position.copy(camAnim.from).normalize().lerp(camAnim.to.clone().normalize(), e).setLength(r);
  } else camera.position.lerpVectors(camAnim.from, camAnim.to, e);
  controls.target.lerp(camAnim.target, e);
  if (camAnim.t >= 1) camAnim = null;
}

/* ------------------------------------------------------------------ */
/* Visibility per tab and options                                       */
/* ------------------------------------------------------------------ */
function applyVisibility() {
  const t = S.tab, table3d = t === 'bar' && S.view === '3d';
  tableRoot.visible = t !== 'earth';
  earthWorld.visible = t === 'earth';
  const hideField = t === 'bar' && S.opt.predict && !S.revealed;
  barLines.visible = (t === 'bar' && S.opt.lines && !hideField) || (t === 'filings' && S.opt.filingLines);
  compassGrid.group.visible = t === 'bar' && S.opt.compasses && !hideField;
  shadeMesh.visible = t === 'bar' && S.opt.shade && !hideField;
  filingMesh.visible = t === 'filings';
  plot.group.visible = t === 'plot';
  realLine.visible = S.opt.realLine;
  tableMat.opacity = table3d ? 0.55 : 1; tableMat.depthWrite = !table3d; grid.visible = !table3d;
  earthLines.visible = S.opt.earthLines;
  earthRing.group.visible = S.opt.earthCompasses;
  innerMagnet.visible = S.opt.xray;
  earthMat.opacity = S.opt.xray ? 0.28 : 1; earthMat.depthWrite = !S.opt.xray;
  $('#predict').hidden = !hideField;
  renderer.setClearColor(t === 'earth' ? CSS.page : CSS.table);
  placeMagnets();
}

/* ------------------------------------------------------------------ */
/* Side panel                                                           */
/* ------------------------------------------------------------------ */
function syncUI() {
  $$('.tab').forEach(b => b.setAttribute('aria-selected', b.dataset.tab === S.tab));
  $$('.panel').forEach(p => p.classList.toggle('on', p.dataset.panel === S.tab));
  $$('[data-setup]').forEach(b => b.setAttribute('aria-pressed', +b.dataset.setup === S.setup));
  $$('[data-view]').forEach(b => b.setAttribute('aria-pressed', b.dataset.view === S.view));
  $$('[data-opt]').forEach(b => b.setAttribute('aria-checked', !!S.opt[b.dataset.opt]));
  $$('.preset2').forEach(el => el.hidden = S.setup !== 2);
  $$('.move-row').forEach(el => el.style.display = S.setup === 2 ? '' : 'none');
  applyVisibility();
  updateNotice();
}
function renderMagnetCards() {
  const box = $('.magnets'); if (!box) return;
  if (box.dataset.n == S.magnets.length && box.contains(document.activeElement)) {
    S.magnets.forEach((m, i) => { const r = box.querySelector(`[data-strength="${i}"]`); if (r) { r.value = m.strength; r.nextElementSibling.textContent = m.strength; } });
    return;
  }
  box.dataset.n = S.magnets.length;
  box.innerHTML = S.magnets.map((m, i) => `
    <div class="magnet-card">
      <div class="magnet-head"><span class="swatch"></span>Magnet ${i + 1}
        <span class="btns"><button class="btn" data-flip="${i}">Flip</button><button class="btn" data-turn="${i}">Turn 45°</button></span>
      </div>
      <label class="slider" for="str${i}">Strength<input id="str${i}" type="range" min="10" max="150" step="10" value="${m.strength}" data-strength="${i}"><span>${m.strength}</span></label>
    </div>`).join('');
}
$('.magnets').addEventListener('click', e => {
  const f = e.target.closest('[data-flip]'), t = e.target.closest('[data-turn]');
  if (f) { const m = S.magnets[+f.dataset.flip]; m.angle += Math.PI; S.selected = +f.dataset.flip; }
  else if (t) { const m = S.magnets[+t.dataset.turn]; m.angle += Math.PI / 4; S.selected = +t.dataset.turn; }
  else return;
  resolveOverlaps(true); markChanged(); placeMagnets(); applyVisibility(); updateNotice();
});
$('.magnets').addEventListener('input', e => {
  const r = e.target.closest('[data-strength]'); if (!r) return;
  S.magnets[+r.dataset.strength].strength = +r.value; r.nextElementSibling.textContent = r.value;
  markChanged(); applyVisibility();
});

document.addEventListener('click', e => {
  const tab = e.target.closest('.tab');
  if (tab) { switchTab(tab.dataset.tab); return; }
  const setup = e.target.closest('[data-setup]');
  if (setup) { setSetup(+setup.dataset.setup); afterTableChange(); return; }
  const preset = e.target.closest('[data-preset]');
  if (preset) { applyPreset(preset.dataset.preset); markChanged(); buildMagnetMeshes(); renderMagnetCards(); syncUI(); afterTableChange(); return; }
  const view = e.target.closest('[data-view]');
  if (view) { S.view = view.dataset.view; syncUI(); setCamera(); S.dirty = true; return; }
  const opt = e.target.closest('[data-opt]');
  if (opt) {
    const k = opt.dataset.opt; S.opt[k] = !S.opt[k];
    if (k === 'predict') S.revealed = !S.opt.predict;
    if (k === 'joinDots' || k === 'realLine') refreshPlot();
    if (k === 'physics') S.magnets.forEach(m => { m.vx = m.vz = m.w = 0; });
    S.dirty = true; syncUI(); return;
  }
  const place = e.target.closest('[data-place]');
  if (place) {
    const P = { london: [51.5, -0.13], equator: [0.3, 37.5], arctic: [77.5, -69], antarctica: [-76, 10] }[place.dataset.place];
    compassLL = { lat: P[0], lon: P[1] }; S.opt.spin = false; syncUI(); flyTo(P[0], P[1]); updateNotice(); return;
  }
});
function afterTableChange() {
  if (S.tab === 'filings') sprinkleFilings();
  if (S.tab === 'plot') clearPlot();
}
$('#revealBtn').addEventListener('click', () => { S.revealed = true; applyVisibility(); });
$('#sprinkleBtn').addEventListener('click', sprinkleFilings);
$('#tapBtn').addEventListener('click', () => { tapFilings(); setHint('Tap again to make the pattern clearer.'); });
$('#dotBtn').addEventListener('click', markDot);
$('#stepBtn').addEventListener('click', stepCompassToDot);
$('#newLineBtn').addEventListener('click', () => { if (plot.lines[plot.lines.length - 1].length) plot.lines.push([]); resetPlotCompass(); refreshPlot(); });
$('#clearDotsBtn').addEventListener('click', clearPlot);

const HINTS = {
  bar: 'Drag a magnet to move it. Drag the ring around it to turn it.',
  filings: 'Tap the paper to help the filings line up with the field.',
  plot: 'Tap the compass, or press Space, to mark a dot at the red tip.',
  earth: 'Drag to turn the globe. Drag the compass to move it around the world.',
};
function setHint(t) { $('#hint').textContent = t; }

function switchTab(t) {
  const was = S.tab; S.tab = t;
  if (t === 'filings' && !filingsSprinkled) sprinkleFilings();
  if (t === 'plot' && was !== 'plot' && !plot.lines.flat().length) resetPlotCompass();
  if (t === 'plot') refreshPlot();
  setHint(HINTS[t]);
  if (t === 'filings' && filingsSprinkled) setHint(HINTS.filings);
  syncUI(); setCamera(); S.dirty = true;
}

/* ------------------------------------------------------------------ */
/* What to notice                                                        */
/* ------------------------------------------------------------------ */
function pairState() {
  if (S.magnets.length < 2) return 'single';
  const [a, b] = S.magnets.map(poles);
  let best = null;
  for (const p of a) for (const q of b) { const d = Math.hypot(p.x - q.x, p.z - q.z); if (!best || d < best.d) best = { d, like: Math.sign(p.q) === Math.sign(q.q) }; }
  if (best.d > 4.2) return 'far';
  return best.like ? 'repel' : 'attract';
}
function updateNotice() {
  const el = $(`[data-panel="${S.tab}"] [data-notice]`); if (!el) return;
  let html = '';
  if (S.tab === 'bar') {
    const st = pairState();
    html = {
      single: 'Field lines come out of the <b>N pole</b> and go into the <b>S pole</b>. They never cross.<ul><li>Lines are <b>closest together at the poles</b>, where the field is strongest.</li><li>Turn on <b>Compasses</b>: every needle lines up with the field.</li></ul>',
      attract: '<b>Opposite poles</b> face each other, so the magnets <b>attract</b>.<ul><li>Field lines run straight across the gap from N to S.</li><li>Turn on <b>Magnets can move</b> and watch them pull together.</li></ul>',
      repel: '<b>Like poles</b> face each other, so the magnets <b>repel</b>.<ul><li>The field lines are pushed apart and bend away from each other.</li><li>At the <b>neutral point</b> the two fields cancel out, so there is no field there.</li></ul>',
      far: 'The magnets are far apart, so each one has its own field.<ul><li>Move them closer and watch the lines join up or push apart.</li></ul>',
    }[st];
  } else if (S.tab === 'filings') {
    html = 'Each iron filing becomes a <b>tiny magnet</b> and lines up with the field.<ul><li>Filings crowd together near the <b>poles</b>, where the field is strongest.</li><li>Filings show the <b>shape</b> of the field but not its <b>direction</b>. For that you need a compass.</li></ul>';
  } else if (S.tab === 'plot') {
    html = 'A compass needle always lines up with the field.<ul><li>Its <b>N (red) end</b> points along the field line, away from the N pole and towards the S pole.</li><li>Joining the dots gives one field line. Start near a different part of the N pole to plot another.</li></ul>';
  } else {
    const d = placeInfo;
    let where = '';
    if (d) {
      const dev = Math.abs(d.heading);
      if (d.weak < 0.12) where = 'Here, very close to the <b>magnetic pole</b>, the field points almost straight down into the ground, so the needle can’t settle.';
      else if (dev < 12) where = `Here the needle points <b>almost due north</b>${compassLL.lat < -30 ? ', even though we are far south of the Equator' : ''}.`;
      else where = `Here the needle points about <b>${Math.round(dev)}° ${d.heading < 0 ? 'west' : 'east'} of true north</b>, towards the magnetic pole. The magnetic pole is not in the same place as the geographic North Pole.`;
    }
    html = `Earth behaves as if a giant <b>bar magnet</b> were inside it.<ul><li>A compass’s <b>N end</b> points towards the Arctic.</li><li>Opposite poles attract, so the magnetic pole in the Arctic is really a <b>S pole</b>. We call it “magnetic north” because compasses point to it.</li>${where ? `<li>${where}</li>` : ''}</ul>`;
  }
  if (el.innerHTML !== html) el.innerHTML = html;
}
let placeInfo = null;

/* ------------------------------------------------------------------ */
/* Quick questions                                                       */
/* ------------------------------------------------------------------ */
const QUIZ = {
  bar: [
    ['Which way do field lines point?', ['From N to S', 'From S to N', 'They have no direction'], 0, 'Field lines always point from the N pole to the S pole, the way a compass’s N end points.'],
    ['Where is a bar magnet’s field strongest?', ['In the middle of its side', 'At the poles', 'Far away from it'], 1, 'The lines are closest together at the poles, so the field is strongest there.'],
    ['Two N poles are pushed close together. What happens?', ['They attract', 'They repel', 'Nothing happens'], 1, 'Like poles repel. Opposite poles attract.'],
  ],
  filings: [
    ['Why do iron filings line up around a magnet?', ['They are electrically charged', 'Each filing becomes a tiny magnet', 'They are attracted to the light'], 1, 'Iron is a magnetic material. Each filing is magnetised by the field and turns to line up with it.'],
    ['What can a compass show that iron filings cannot?', ['The shape of the field', 'The direction of the field', 'Where the field is strong'], 1, 'Filings have no N or S end, so they can’t show which way the field points.'],
    ['Where do the filings crowd together most?', ['Near the poles', 'Halfway along the magnet', 'At the edge of the paper'], 0, 'The field is strongest near the poles, so more filings gather there.'],
  ],
  plot: [
    ['The N end of the compass needle points…', ['towards the magnet’s N pole', 'along the field, towards the S pole', 'always to the top of the page'], 1, 'The needle’s N end points the same way as the field line: away from N, towards S.'],
    ['Why do you move the compass so its tail sits on the last dot?', ['So each step follows the field line', 'To stop the needle spinning', 'To make the dots neater'], 0, 'Each new position continues the same field line from where the last step ended.'],
    ['How could you make your plotted line more accurate?', ['Use a bigger compass', 'Use a smaller compass and more dots', 'Use fewer dots'], 1, 'A smaller compass means shorter steps, so the line follows the curve more closely.'],
  ],
  earth: [
    ['A compass’s N end points towards…', ['the Equator', 'the Arctic (magnetic north)', 'the Sun'], 1, 'Wherever you are, the N end points roughly north, towards the magnetic pole in the Arctic.'],
    ['So the magnetic pole in the Arctic must be…', ['a N pole', 'a S pole', 'not a pole at all'], 1, 'Opposite poles attract. The compass’s N end is attracted to it, so it behaves as a S pole.'],
    ['Earth’s magnetic field is shaped like the field of…', ['a bar magnet', 'two N poles', 'a single compass'], 0, 'The field lines around Earth look just like those around a bar magnet.'],
  ],
};
function renderQuiz(key) {
  const box = $(`[data-quiz="${key}"]`);
  box.innerHTML = QUIZ[key].map(([q, opts], qi) => `<div class="q" data-q="${qi}"><p>${q}</p><div class="opts">${opts.map((o, oi) => `<button data-a="${oi}">${o}</button>`).join('')}</div><div class="fb" aria-live="polite"></div></div>`).join('');
  box.addEventListener('click', e => {
    const b = e.target.closest('[data-a]'); if (!b) return;
    const qEl = b.closest('.q'), [, , right, why] = QUIZ[key][+qEl.dataset.q], a = +b.dataset.a;
    $$('button', qEl).forEach(x => x.classList.remove('right', 'wrong'));
    b.classList.add(a === right ? 'right' : 'wrong');
    qEl.querySelector('.fb').textContent = (a === right ? 'Yes. ' : 'Not quite. ') + why;
  });
}
Object.keys(QUIZ).forEach(renderQuiz);

/* ------------------------------------------------------------------ */
/* Theme and full screen                                                 */
/* ------------------------------------------------------------------ */
function applyTheme() {
  readTheme();
  tableMat.color.set(CSS.table);
  grid.material.color.set(CSS['table-grid']);
  [barLines, plotLines, realLine, earthLines].forEach(s => s.recolor());
  ringMat.color.set(CSS.accent); crossMat.color.set(CSS.ink); dotMat.color.set(CSS.ink);
  needleNMat.color.set(CSS.north); needleSMat.color.set(CSS['line-strong']);
  dialMat.color.set(CSS.surface); rimMat.color.set(CSS.faint); filingMat.color.set(CSS.filing); axisMat.color.set(CSS.faint);
  buildMagnetMeshes();
  drawEarth();
  S.dirty = true; applyVisibility();
}
$('#themeBtn').addEventListener('click', () => {
  const dark = !document.documentElement.classList.contains('dark');
  document.documentElement.classList.toggle('dark', dark);
  try { localStorage.setItem('tsf_theme', dark ? 'dark' : 'light'); } catch { }
  applyTheme();
});
$('#fullBtn').addEventListener('click', () => {
  if (document.fullscreenElement) document.exitFullscreen?.();
  else document.documentElement.requestFullscreen?.().catch(() => { });
});

/* ------------------------------------------------------------------ */
/* Resize and main loop                                                 */
/* ------------------------------------------------------------------ */
function resize() {
  const w = stage.clientWidth, h = stage.clientHeight;
  if (!w || !h) return;
  renderer.setSize(w, h, false);
  camera.aspect = w / h; camera.updateProjectionMatrix();
  for (const m of lineMaterials) m.resolution.set(w, h);
  if (S.tab !== 'earth' && !(S.tab === 'bar' && S.view === '3d') && !camAnim) setCamera(true);
}
new ResizeObserver(resize).observe(stage);

let last = performance.now(), lastLinesFlat = null;
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now; S.time += dt;
  if (S.tab === 'bar' && S.opt.physics) stepPhysics(dt);
  refreshPoles();

  if (S.dirty && S.tab !== 'earth') {
    const flat = !(S.tab === 'bar' && S.view === '3d');
    if (barLines.visible || S.tab === 'bar') barLines.set(computeFieldLines(flat).map(l => l.map(p => new THREE.Vector3(p.x, flat ? TABLE_Y + 0.012 : p.y, p.z))));
    lastLinesFlat = flat;
    if (S.opt.shade) updateShade();
    findNeutralPoints();
    S.dirty = false;
    updateNotice();
    applyVisibility();
  }
  const showNeutral = S.tab === 'bar' && pairState() === 'repel' && (S.opt.lines || S.opt.shade) && !(S.opt.predict && !S.revealed);
  crosses.forEach((c, i) => {
    const p = neutralPts[i]; c.visible = showNeutral && !!p;
    LB.neutral[i].show = c.visible;
    if (p) { c.position.set(p.x, TABLE_Y + 0.03, p.z); LB.neutral[i].pos.set(p.x, TABLE_Y, p.z - 0.55); }
  });

  barLines.update(S.time, S.opt.flow);
  if (compassGrid.group.visible) updateCompassGrid(dt);
  updateFilings(dt);

  if (S.tab === 'plot') {
    plot.compass.position.set(plot.x, TABLE_Y + 0.02, plot.z);
    spinNeedle(plot.compass.userData.st, plotDir(plot.x, plot.z), dt);
    plot.compass.userData.needle.rotation.y = -plot.compass.userData.st.a;
  }

  // Earth
  for (const k of ['geoN', 'geoS', 'magN', 'magS', 'inS', 'inN']) LB[k].show = false;
  if (S.tab === 'earth') {
    if (S.opt.spin) earthRoot.rotation.y += dt * 0.25;
    earthLines.update(S.time, true, 1.1);
    placeInfo = placeGlobeCompass(dt);
    if (Math.floor(S.time * 4) !== Math.floor((S.time - dt) * 4)) updateNotice();
    if (earthRing.group.visible) for (const it of earthRing.items) {
      const B = earthField(it.p, new THREE.Vector3());
      // express the field in the compass's own frame to get the needle angle
      const inv = it.c.quaternion.clone().invert(); const bl = B.applyQuaternion(inv);
      const st = it.c.userData.st; spinNeedle(st, Math.atan2(bl.z, bl.x), dt);
      it.c.userData.needle.rotation.y = -st.a;
    }
    LB.geoN.show = LB.geoS.show = true;
    LB.geoN.pos.set(0, R + 1.1, 0); LB.geoS.pos.set(0, -R - 1.1, 0);
    const mN = earthRoot.localToWorld(magAxis.clone().multiplyScalar(R * 1.02)), mS = earthRoot.localToWorld(magAxis.clone().multiplyScalar(-R * 1.02));
    LB.magN.show = !S.opt.xray; LB.magN.pos.copy(mN).add(new THREE.Vector3(0, 0.35, 0)); LB.magN.facing = mN.clone().normalize();
    LB.magS.show = !S.opt.xray; LB.magS.pos.copy(mS).add(new THREE.Vector3(0, -0.35, 0)); LB.magS.facing = mS.clone().normalize();
    if (S.opt.xray) {
      LB.inS.show = LB.inN.show = true; LB.inS.facing = LB.inN.facing = null;
      LB.inS.pos.copy(earthRoot.localToWorld(magAxis.clone().multiplyScalar(1.95)));
      LB.inN.pos.copy(earthRoot.localToWorld(magAxis.clone().multiplyScalar(-1.95)));
    }
  }

  updateCamAnim(dt);
  controls.update();
  renderer.render(scene, camera);
  updateLabels();
  requestAnimationFrame(frame);
}

/* ------------------------------------------------------------------ */
/* Start                                                                */
/* ------------------------------------------------------------------ */
drawEarth();
setSetup(1);
renderMagnetCards();
setHint(HINTS.bar);
resize();
setCamera(true);
syncUI();
requestAnimationFrame(frame);

// For automated checks only
window.__magnetLab = { S, switchTab, tapFilings, markDot, stepCompassToDot, setSetup, applyPreset, fieldAt, neutral: () => neutralPts };
