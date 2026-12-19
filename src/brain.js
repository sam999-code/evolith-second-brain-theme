/* Neural Brain Graph — your vault as a living 3D brain. */
const obsidian = require('obsidian');
const VIEW_TYPE = 'evolith-second-brain';

const PALETTE = [0x38e8ff, 0xb46bff, 0xff6ad5, 0x5b8cff, 0x7dffcf, 0xffb35c, 0x9fe8ff, 0xff8fa3];

/* ---------------- brain geometry (real human cortex: fsaverage5 pial surface) ---------------- */
function b64f(str, T) { const bin = atob(str), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return new T(u.buffer); }

function cortexGeometry(THREE, h) {
  const m = BRAIN_MESH[h];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(b64f(m.v, Float32Array), 3));
  g.setAttribute('sulc', new THREE.BufferAttribute(b64f(m.s, Float32Array), 1));
  g.setIndex(new THREE.BufferAttribute(b64f(m.f, Uint16Array), 1));
  g.computeVertexNormals();
  return g;
}
// cerebellum with folia, and brainstem, in the same space as the cortex
function cerebellumGeometry(THREE) {
  const g = new THREE.IcosahedronGeometry(1, 40), p = g.attributes.position, s = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const fol = Math.sin(38 * y + 3.5 * Math.sin(5 * x + 2 * z) + 1.5 * Math.sin(9 * z)) * (0.7 + 0.3 * Math.sin(17 * x));
    const notch = 1 - 0.25 * Math.exp(-(x * x) / 0.02) * Math.max(0, -z);      // vermis notch at the back
    const f = (1 + 0.025 * fol) * notch;
    p.setXYZ(i, x * 0.6 * f, y * 0.26 * f - 0.7, z * 0.36 * f - 0.6);
    s[i] = fol;
  }
  g.setAttribute('sulc', new THREE.BufferAttribute(s, 1));
  g.computeVertexNormals(); return g;
}
function stemGeometry(THREE) {
  const g = new THREE.CylinderGeometry(0.11, 0.15, 0.75, 40, 12, false), p = g.attributes.position, s = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i), k = 1 + 0.25 * Math.exp(-((y - 0.05) ** 2) / 0.01);     // pons bulge
    p.setXYZ(i, p.getX(i) * k, y, p.getZ(i) * k + 0.04 * Math.exp(-((y - 0.05) ** 2) / 0.01));
    s[i] = 0.2 * Math.sin(y * 30);
  }
  g.rotateX(-0.25); g.translate(0, -0.72, -0.2);
  g.setAttribute('sulc', new THREE.BufferAttribute(s, 1));
  g.computeVertexNormals(); return g;
}

function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

// greedy nearest-neighbour chain so consecutive samples are spatial neighbours
function chainOrder(pts) {
  const n = pts.length, used = new Uint8Array(n), out = [];
  let cur = 0; let best = -1;
  for (let i = 0; i < n; i++) if (best < 0 || pts[i][1] > pts[best][1]) best = i;
  cur = best;
  for (let k = 0; k < n; k++) {
    used[cur] = 1; out.push(pts[cur]);
    let bi = -1, bd = Infinity; const c = pts[cur];
    for (let j = 0; j < n; j++) if (!used[j]) {
      const dx = pts[j][0] - c[0], dy = pts[j][1] - c[1], dz = pts[j][2] - c[2], d = dx * dx + dy * dy + dz * dz;
      if (d < bd) { bd = d; bi = j; }
    }
    if (bi < 0) break; cur = bi;
  }
  return out;
}

/* ---------------- vault -> graph ---------------- */
const CORE = 'Core hub';
function buildGraph(app) {
  const files = app.vault.getMarkdownFiles(), n = files.length;
  const idx = new Map(); files.forEach((f, i) => idx.set(f.path, i));
  const adj = files.map(() => new Set());
  const edges = [];
  const rl = app.metadataCache.resolvedLinks || {};
  for (const src in rl) {
    const a = idx.get(src); if (a === undefined) continue;
    for (const dst in rl[src]) {
      const b = idx.get(dst); if (b === undefined || a === b || adj[a].has(b)) continue;
      adj[a].add(b); adj[b].add(a); edges.push([a, b]);
    }
  }
  // main structure: top folders, or one level deeper when one folder holds most of the vault
  const topCount = new Map();
  files.forEach(f => { const p = f.path.split('/'); if (p.length > 1) topCount.set(p[0], (topCount.get(p[0]) || 0) + 1); });
  const raw = files.map(f => {
    const p = f.path.split('/');
    if (p.length === 1) return CORE;
    if (topCount.get(p[0]) > 0.6 * n && p.length > 2) return p[1];
    return p[0];
  });
  const cnt = new Map(); raw.forEach(r => cnt.set(r, (cnt.get(r) || 0) + 1));
  const minSize = Math.max(10, n * 0.004);
  const names = raw.map(r => (cnt.get(r) < minSize ? CORE : r));
  const gc = new Map(); names.forEach(r => gc.set(r, (gc.get(r) || 0) + 1));
  const groups = [...gc.entries()].sort((x, y) => (x[0] === CORE ? -1 : y[0] === CORE ? 1 : y[1] - x[1])).map(([name, count]) => ({ name, count }));
  const gi = new Map(groups.map((g, i) => [g.name, i]));
  return { files, adj: adj.map(s => [...s]), edges, group: names.map(r => gi.get(r)), groups };
}

function bfsOrder(g, members) {
  const inSet = new Set(members), seen = new Set(), order = [];
  const byDeg = [...members].sort((a, b) => g.adj[b].length - g.adj[a].length);
  for (const s of byDeg) {
    if (seen.has(s)) continue;
    const q = [s]; seen.add(s);
    while (q.length) {
      const u = q.shift(); order.push(u);
      for (const v of g.adj[u]) if (inSet.has(v) && !seen.has(v)) { seen.add(v); q.push(v); }
    }
  }
  return order;
}

/* ---------------- brain regions (anatomical atlas, MNI-based) ---------------- */
const REGIONS = [
  { id: 'prefrontal', name: 'Prefrontal cortex', role: 'command & planning' },
  { id: 'motor', name: 'Frontal / motor cortex', role: 'action' },
  { id: 'somato', name: 'Somatosensory cortex', role: 'sensing' },
  { id: 'parietal', name: 'Parietal lobe', role: 'reasoning & integration' },
  { id: 'occipital', name: 'Occipital lobe', role: 'vision & records' },
  { id: 'temporal', name: 'Temporal lobe', role: 'memory, taste & smell' },
  { id: 'cerebellum', name: 'Cerebellum', role: 'fine tuning' },
  { id: 'stem', name: 'Brainstem', role: 'foundations' },
];
const AREA_ORDER = ['parietal', 'temporal', 'motor', 'occipital', 'somato', 'cerebellum', 'stem'];
const RID = Object.fromEntries(REGIONS.map((r, i) => [r.id, i]));
const GROUP_COLORS = [0xffd36e, 0x38e8ff, 0xff6ad5, 0xb46bff, 0x5b8cff, 0x7dffcf, 0xffa45c, 0xff7a7a, 0x9fe8ff, 0xc6ff6a];

function cortexRegion(X, Y, Z) {
  const x = X * 75 + 0.53, y = Z * 75 - 17.77, z = Y * 75 + 15.41;   // back to MNI millimetres
  if (y > 28) return RID.prefrontal;
  if (y < -68) return RID.occipital;
  if (z < -6 && y < 12) return RID.temporal;
  if (y > -10) return RID.motor;
  if (y > -36) return RID.somato;
  return RID.parietal;
}

/* ---------------- shaders ---------------- */
const pointVS = `
attribute float size; attribute float phase; attribute vec3 color;
uniform float uTime; uniform float uPix; uniform float uBeat; varying vec3 vColor; varying float vTw;
void main(){
  vColor = color;
  vTw = (0.65 + 0.35 * sin(uTime * 2.2 + phase)) * (1.0 + 0.45 * uBeat);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = size * uPix * (0.85 + 0.3 * vTw) / -mv.z;
  gl_Position = projectionMatrix * mv;
}`;
const pointFS = `
varying vec3 vColor; varying float vTw;
void main(){
  float d = length(gl_PointCoord - 0.5);
  if (d > 0.5) discard;
  float core = smoothstep(0.18, 0.0, d);
  float glow = smoothstep(0.5, 0.0, d);
  vec3 c = vColor * glow * glow * 0.9 + vec3(1.0) * core * 0.8;
  gl_FragColor = vec4(c * vTw, glow);
}`;
const shellVS = `
attribute float sulc; attribute float rid; attribute vec3 rcol;
uniform float uPulse[8];
varying vec3 vN; varying vec3 vV; varying vec3 vP; varying float vS; varying vec3 vR; varying float vF;
void main(){
  vS = sulc; vR = rcol;
  int k = int(rid + 0.5);
  float f = 0.0;
  for (int i = 0; i < 8; i++) { if (i == k) f = uPulse[i]; }
  vF = f;
  vec4 mv = modelViewMatrix * vec4(position,1.0);
  vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); vP = position;
  gl_Position = projectionMatrix * mv;
}`;
const shellFS = `
uniform float uTime; uniform vec3 uA; uniform vec3 uB; uniform vec3 uC; uniform float uBeat; uniform float uBack;
varying vec3 vN; varying vec3 vV; varying vec3 vP; varying float vS; varying vec3 vR; varying float vF;
void main(){
  vec3 nn = normalize(vN) * (uBack > 0.5 ? -1.0 : 1.0);
  float ndv = abs(dot(nn, normalize(vV)));
  float rim = pow(1.0 - ndv, 2.4);
  float gyr = smoothstep(0.45, -0.6, vS);
  vec3 L = normalize(vec3(0.4, 0.8, 0.6));
  float dif = 0.35 + 0.65 * max(dot(nn, L), 0.0);
  vec3 base = mix(uA, vR / max(0.6, dot(vR, vec3(0.3, 0.55, 0.15)) * 1.4), 0.42);
  vec3 tissue = mix(base * 0.08, base * 0.34, gyr) * dif;
  float wave = smoothstep(0.93, 1.0, sin(vP.z * 6.0 - uTime * 0.9 + vP.y * 3.0));
  vec3 c = tissue + uB * rim * 0.38 + vR * wave * gyr * 0.18 + vR * vF * (0.2 + 0.8 * gyr) * 0.2;
  c += uB * rim * uBeat * 0.3 + base * gyr * uBeat * 0.12;
  float a = uBack > 0.5 ? (0.30 + 0.30 * rim) : (0.10 + 0.40 * rim + 0.10 * gyr);
  if (uBack > 0.5) c *= 0.6;
  gl_FragColor = vec4(c, a);
}`;
const tractVS = `
varying vec2 vUv; varying vec3 vN; varying vec3 vV;
void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position,1.0);
  vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`;
const tractFS = `
uniform float uTime; uniform vec3 uFrom; uniform vec3 uTo; uniform float uW; uniform float uSpeed;
varying vec2 vUv; varying vec3 vN; varying vec3 vV;
void main(){
  float edge = pow(abs(dot(vN, vV)), 1.5);
  float flow = smoothstep(0.75, 1.0, sin(vUv.x * 26.0 - uTime * uSpeed));
  float ends = smoothstep(0.0, 0.08, vUv.x) * smoothstep(1.0, 0.92, vUv.x);
  vec3 c = mix(uFrom, uTo, vUv.x);
  float a = (0.18 + 0.55 * flow) * edge * ends * uW;
  gl_FragColor = vec4(c * a, a);
}`;
/* ---------------- the view ---------------- */
const hex = c => '#' + c.toString(16).padStart(6, '0');
class BrainView extends obsidian.ItemView {
  constructor(leaf, plugin) { super(leaf); this.plugin = plugin; this.timeScale = 1; }
  getViewType() { return VIEW_TYPE; }
  getDisplayText() { return 'Evolith Second Brain'; }
  getIcon() { return 'brain'; }

  async onOpen() {
    const root = this.contentEl; root.empty(); root.addClass('nbg-root');
    this.bg = document.createElement('canvas'); this.bgx = this.bg.getContext('2d'); this.bpm = 40; this.beatT = 0; this.trace = null;
    this.canvasWrap = root.createDiv({ cls: 'nbg-canvas' });
    this.bpmEl = root.createDiv({ cls: 'nbg-bpm' });
    this.labelLayer = root.createDiv({ cls: 'nbg-labels' });
    this.hud = root.createDiv({ cls: 'nbg-hud' });
    this.label = root.createDiv({ cls: 'nbg-label' });
    this.legend = root.createDiv({ cls: 'nbg-legend' });
    const bar = root.createDiv({ cls: 'nbg-bar' });
    const mk = (t, fn) => { const b = bar.createEl('button', { text: t }); b.onclick = fn; return b; };
    this.rotBtn = mk('Auto-rotate', () => { this.controls.autoRotate = !this.controls.autoRotate; this.rotBtn.toggleClass('on', this.controls.autoRotate); });
    this.rotBtn.addClass('on');
    this.slowBtn = mk('Slow motion', () => { this.timeScale = this.timeScale < 1 ? 1 : 0.3; this.slowBtn.toggleClass('on', this.timeScale < 1); });
    this.lblBtn = mk('Region labels', () => { this.labelLayer.toggleClass('hide', !this.labelLayer.classList.contains('hide')); this.lblBtn.toggleClass('on', !this.labelLayer.classList.contains('hide')); });
    this.lblBtn.addClass('on');
    this.liteBtn = mk('Lite mode', () => this.setLite(!this.lite));
    mk('Reset view', () => { this.camera.position.set(2.6, 1.1, 3.2); this.controls.target.set(0, -0.05, 0); });
    mk('Rebuild', () => this.build());
    const sw = root.createDiv({ cls: 'nbg-search' });
    this.searchIn = sw.createEl('input'); this.searchIn.type = 'text'; this.searchIn.placeholder = 'Search a note…';
    this.sugg = sw.createDiv({ cls: 'nbg-sugg' });
    this.searchIn.addEventListener('input', () => this.suggest());
    this.searchIn.addEventListener('keydown', e => {
      if (e.key === 'Enter' && this._matches && this._matches.length) { this.focusNote(this._matches[0]); }
      if (e.key === 'Escape') { this.searchIn.value = ''; this.suggest(); this.clearFocus(); }
    });
    this.init();
    this.build();
    this.registerEvent(this.app.metadataCache.on('resolved', () => {
      clearTimeout(this._rb); this._rb = setTimeout(() => this.build(), 4000);
    }));
  }

  init() {
    const THREE = this.plugin.THREE;
    const w = this.canvasWrap.clientWidth || 800, h = this.canvasWrap.clientHeight || 600;
    const r = this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    r.setPixelRatio(Math.min(window.devicePixelRatio, 2)); r.setSize(w, h);
    r.setClearColor(0x000000, 0);
    this.canvasWrap.appendChild(r.domElement);
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x000000, 0.06);
    this.bgTex = new THREE.CanvasTexture(this.bg); this.bgTex.minFilter = THREE.LinearFilter; this.bgTex.generateMipmaps = false;
    this.scene.background = this.bgTex;
    this.camera = new THREE.PerspectiveCamera(42, w / h, 0.01, 100);
    this.camera.position.set(2.6, 1.1, 3.2);
    const c = this.controls = new THREE.OrbitControls(this.camera, r.domElement);
    c.enableDamping = true; c.dampingFactor = 0.07; c.autoRotate = true; c.autoRotateSpeed = 0.45;
    c.minDistance = 0.6; c.maxDistance = 9; c.target.set(0, -0.05, 0);
    this.composer = new THREE.EffectComposer(r);
    this.composer.addPass(new THREE.RenderPass(this.scene, this.camera));
    this.bloom = new THREE.UnrealBloomPass(new THREE.Vector2(w, h), 0.85, 0.45, 0.3);
    this.composer.addPass(this.bloom);
    this.clock = new THREE.Clock();
    this.ray = new THREE.Raycaster(); this.ray.params.Points.threshold = 0.022;
    this.mouse = new THREE.Vector2(9, 9);
    r.domElement.addEventListener('pointermove', e => {
      const b = r.domElement.getBoundingClientRect();
      this.mouse.set(((e.clientX - b.left) / b.width) * 2 - 1, -((e.clientY - b.top) / b.height) * 2 + 1);
      this.mx = e.clientX - b.left; this.my = e.clientY - b.top;
    });
    r.domElement.addEventListener('pointerleave', () => this.mouse.set(9, 9));
    let down = null;
    r.domElement.addEventListener('pointerdown', e => down = [e.clientX, e.clientY]);
    r.domElement.addEventListener('pointerup', e => {
      if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4) return;
      if (this.hover != null) this.app.workspace.getLeaf(true).openFile(this.graph.files[this.hover]);
    });
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(this.canvasWrap);
    const loop = () => { this.raf = requestAnimationFrame(loop); this.frame(); };
    loop();
  }

  resize() {
    const w = this.canvasWrap.clientWidth, h = this.canvasWrap.clientHeight; if (!w || !h) return;
    this.renderer.setSize(w, h); this.composer.setSize(w, h);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    if (this.uniforms) this.uniforms.uPix.value = h * 0.5 / Math.tan(this.camera.fov * Math.PI / 360) * 0.01;
  }

  clear() {
    if (!this.group) return;
    this.scene.remove(this.group);
    this.group.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
    this.group = null;
  }

  build() {
    const THREE = this.plugin.THREE;
    this.clear();
    const g = this.graph = buildGraph(this.app);
    const n = g.files.length;
    const G = this.group = new THREE.Group(); this.scene.add(G);
    const h = this.canvasWrap.clientHeight || 600;
    const U = this.uniforms = {
      uTime: { value: 0 },
      uPix: { value: h * 0.5 / Math.tan(this.camera.fov * Math.PI / 360) * 0.01 },
      uA: { value: new THREE.Color(0x4a2aa0) }, uB: { value: new THREE.Color(0x38e8ff) }, uC: { value: new THREE.Color(0xff6ad5) },
      uPulse: { value: new Array(8).fill(0) }, uBeat: { value: 0 },
    };

    // ---- assign each main part of the vault to a brain region
    const regionGroups = REGIONS.map(() => []);
    const groupRegion = g.groups.map(() => 0);
    let k = 0;
    g.groups.forEach((gr, i) => {
      const rid = gr.name === CORE ? RID.prefrontal : RID[AREA_ORDER[(k++) % AREA_ORDER.length]];
      groupRegion[i] = rid; regionGroups[rid].push(i);
    });
    const groupColor = g.groups.map((gr, i) => GROUP_COLORS[i % GROUP_COLORS.length]);
    const regionColor = REGIONS.map((r, i) => regionGroups[i].length ? new THREE.Color(groupColor[regionGroups[i][0]]) : new THREE.Color(0x4a2aa0));
    this.groupRegion = groupRegion;

    // ---- tissue: real anatomy, tinted per region
    const geoms = [cortexGeometry(THREE, 'left'), cortexGeometry(THREE, 'right'), cerebellumGeometry(THREE), stemGeometry(THREE)];
    geoms.forEach((gm, gi) => {
      const P = gm.attributes.position, cnt = P.count, rid = new Float32Array(cnt), rc = new Float32Array(cnt * 3);
      for (let i = 0; i < cnt; i++) {
        const r = gi < 2 ? cortexRegion(P.getX(i), P.getY(i), P.getZ(i)) : gi === 2 ? RID.cerebellum : RID.stem;
        rid[i] = r; const c = regionColor[r]; rc[i * 3] = c.r; rc[i * 3 + 1] = c.g; rc[i * 3 + 2] = c.b;
      }
      gm.setAttribute('rid', new THREE.BufferAttribute(rid, 1));
      gm.setAttribute('rcol', new THREE.BufferAttribute(rc, 3));
    });
    // see-through tissue: far side first, then the notes and links, then a thin front veil
    const mkShell = (back) => new THREE.ShaderMaterial({ uniforms: Object.assign({}, U, { uBack: { value: back ? 1 : 0 } }), vertexShader: shellVS, fragmentShader: shellFS,
      transparent: true, depthWrite: false, side: back ? THREE.BackSide : THREE.FrontSide });
    const backMat = mkShell(true), frontMat = mkShell(false);
    this.shells = [];
    geoms.forEach(gm => { const b = new THREE.Mesh(gm, backMat), f = new THREE.Mesh(gm, frontMat); b.renderOrder = 0; f.renderOrder = 3; G.add(b); G.add(f); this.shells.push(b, f); });
    const occMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.BackSide });
    geoms.forEach(gm => { const o = new THREE.Mesh(gm, occMat); o.renderOrder = -1; G.add(o); this.shells.push(o); });

    // ---- candidate surface spots per region
    const rand = rng(42);
    const cand = REGIONS.map(() => []);
    geoms.forEach((gm, gi) => {
      const P = gm.attributes.position, N = gm.attributes.normal, S = gm.attributes.sulc, R = gm.attributes.rid;
      for (let i = 0; i < P.count; i++) {
        if (gi < 2 && S.getX(i) > 0.35 && rand() < 0.7) continue;
        if (gi < 2 && Math.abs(P.getX(i)) < 0.06 && rand() < 0.85) continue;
        cand[R.getX(i)].push([P.getX(i), P.getY(i), P.getZ(i), N.getX(i), N.getY(i), N.getZ(i)]);
      }
    });

    // ---- place notes: each part lives in its own region, linked notes side by side
    const pos = this.pos = new Float32Array(n * 3);
    const anchors = REGIONS.map(() => null);
    REGIONS.forEach((reg, ri) => {
      const members = [];
      regionGroups[ri].forEach(gidx => { for (let i = 0; i < n; i++) if (g.group[i] === gidx) members.push(i); });
      const C = cand[ri]; if (!C.length) return;
      // centroid anchor for labels / tracts
      let cx = 0, cy = 0, cz = 0; C.forEach(p => { cx += p[0]; cy += p[1]; cz += p[2]; });
      cx /= C.length; cy /= C.length; cz /= C.length;
      let best = C[0], bd = -Infinity; const L = Math.hypot(cx, cy, cz) || 1;
      C.forEach(p => { const d = (p[0] * cx + p[1] * cy + p[2] * cz) / L; if (d > bd) { bd = d; best = p; } });
      anchors[ri] = { surf: [best[0], best[1], best[2]], dir: [cx / L, cy / L, cz / L] };
      if (!members.length) return;
      for (let i = C.length - 1; i > 0; i--) { const j = (rand() * (i + 1)) | 0; [C[i], C[j]] = [C[j], C[i]]; }
      const take = [];
      for (let q = 0; q < members.length; q++) {
        const p = C[q % C.length], o = 0.012 + Math.floor(q / C.length) * 0.018;
        take.push([p[0] + p[3] * o, p[1] + p[4] * o, p[2] + p[5] * o]);
      }
      const spots = chainOrder(take);
      const order = [];
      regionGroups[ri].forEach(gidx => order.push(...bfsOrder(g, members.filter(i => g.group[i] === gidx))));
      order.forEach((node, q) => pos.set(spots[q], node * 3));
    });
    this.anchors = anchors;

    // ---- notes
    const col = new Float32Array(n * 3), size = new Float32Array(n), phase = new Float32Array(n);
    const tmp = new THREE.Color();
    for (let i = 0; i < n; i++) {
      tmp.setHex(groupColor[g.group[i]]);
      col.set([tmp.r, tmp.g, tmp.b], i * 3);
      size[i] = 1.1 + 0.9 * Math.log2(1 + g.adj[i].length) + (g.groups[g.group[i]].name === CORE ? 2.2 : 0);
      phase[i] = Math.random() * 6.28;
    }
    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    pg.setAttribute('color', new THREE.BufferAttribute(col, 3));
    pg.setAttribute('size', new THREE.BufferAttribute(size, 1));
    pg.setAttribute('phase', new THREE.BufferAttribute(phase, 1));
    const pointMat = new THREE.ShaderMaterial({ uniforms: U, vertexShader: pointVS, fragmentShader: pointFS,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    this.nodes = new THREE.Points(pg, pointMat); G.add(this.nodes);

    // ---- local synapses (links inside a region), arched just above the cortex
    const E = g.edges, seg = 4;
    const arc = (a, b, t) => {
      const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
      const d = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      const kk = 1 + Math.min(0.45, 0.06 + d * 0.22);
      const ctl = [m[0] * kk, m[1] * kk, m[2] * kk];
      const u = 1 - t;
      return [u * u * a[0] + 2 * u * t * ctl[0] + t * t * b[0], u * u * a[1] + 2 * u * t * ctl[1] + t * t * b[1], u * u * a[2] + 2 * u * t * ctl[2] + t * t * b[2]];
    };
    this.arc = arc;
    const pt = (i) => [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]];
    const local = [], cross = new Map();
    for (const e of E) {
      const ra = groupRegion[g.group[e[0]]], rb = groupRegion[g.group[e[1]]];
      if (ra === rb) local.push(e);
      else { const key = Math.min(ra, rb) * 16 + Math.max(ra, rb); cross.set(key, (cross.get(key) || 0) + 1); }
    }
    const lp = new Float32Array(local.length * seg * 6), lc = new Float32Array(local.length * seg * 6);
    let o = 0;
    for (const [a, b] of local) {
      const A = pt(a), B = pt(b);
      const Ld = Math.hypot(B[0] - A[0], B[1] - A[1], B[2] - A[2]), dim = Math.exp(-Ld * 2.2);
      const ca = [...col.subarray(a * 3, a * 3 + 3)].map(x => x * dim), cb = [...col.subarray(b * 3, b * 3 + 3)].map(x => x * dim);
      for (let s = 0; s < seg; s++) {
        lp.set(arc(A, B, s / seg), o); lp.set(arc(A, B, (s + 1) / seg), o + 3);
        lc.set(s / seg < 0.5 ? ca : cb, o); lc.set((s + 1) / seg < 0.5 ? ca : cb, o + 3);
        o += 6;
      }
    }
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.BufferAttribute(lp, 3));
    lg.setAttribute('color', new THREE.BufferAttribute(lc, 3));
    const op = Math.max(0.10, Math.min(0.5, 2500 / (local.length + 1)));
    G.add(new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: op,
      blending: THREE.AdditiveBlending, depthWrite: false })));
    this.local = local;

    // ---- nerve tracts between regions, carrying slow-motion electricity
    this.tracts = [];
    const maxC = Math.max(1, ...cross.values());
    for (const [key, c] of cross) {
      const ra = Math.floor(key / 16), rb = key % 16;
      if (!anchors[ra] || !anchors[rb]) continue;
      const w = 0.35 + 0.65 * Math.log(1 + c) / Math.log(1 + maxC);
      const A = new THREE.Vector3(...anchors[ra].surf), B = new THREE.Vector3(...anchors[rb].surf);
      const mid = A.clone().add(B).multiplyScalar(0.5);
      const lift = Math.max(A.length(), B.length()) + 0.28 + A.distanceTo(B) * 0.22;
      const ctl = (mid.lengthSq() < 1e-4 ? new THREE.Vector3(0, 1, 0) : mid.clone().normalize()).multiplyScalar(lift);
      const curve = new THREE.QuadraticBezierCurve3(A, ctl, B);
      const mat = new THREE.ShaderMaterial({
        uniforms: { uTime: U.uTime, uFrom: { value: regionColor[ra] }, uTo: { value: regionColor[rb] }, uW: { value: w }, uSpeed: { value: 0.8 + Math.random() * 0.6 } },
        vertexShader: tractVS, fragmentShader: tractFS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
      G.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 90, 0.006 + 0.014 * w, 10, false), mat));
      const comets = 1 + Math.round(1.5 * w);
      for (let q = 0; q < comets; q++) this.tracts.push({ curve, ra, rb, w, t: q / comets + Math.random() * 0.2, v: 0.06 + Math.random() * 0.05, dir: Math.random() < 0.5 ? 1 : -1 });
    }
    const TRAIL = this.TRAIL = 34;
    const cn = this.tracts.length * TRAIL;
    const cp = new Float32Array(cn * 3), cc = new Float32Array(cn * 3), cs = new Float32Array(cn), cph = new Float32Array(cn);
    this.tracts.forEach((tr, q) => {
      for (let j = 0; j < TRAIL; j++) {
        const fade = 1 - j / TRAIL, c = regionColor[tr.dir > 0 ? tr.rb : tr.ra];
        const mixw = j === 0 ? 1 : 0.35;
        cc.set([c.r * (1 - mixw) + mixw, c.g * (1 - mixw) + mixw, c.b * (1 - mixw) + mixw].map(x => x * fade * fade * (j === 0 ? 1 : 0.7)), (q * TRAIL + j) * 3);
        cs[q * TRAIL + j] = (j === 0 ? 5.2 : 2.6 * fade * fade + 0.4) * (0.7 + 0.4 * tr.w);
      }
    });
    const cg = this.cometGeo = new THREE.BufferGeometry();
    cg.setAttribute('position', new THREE.BufferAttribute(cp, 3));
    cg.setAttribute('color', new THREE.BufferAttribute(cc, 3));
    cg.setAttribute('size', new THREE.BufferAttribute(cs, 1));
    cg.setAttribute('phase', new THREE.BufferAttribute(cph, 1));
    const cm = pointMat.clone(); cm.uniforms = U;
    G.add(new THREE.Points(cg, cm));

    // ---- focus marker for search
    const fg = new THREE.BufferGeometry();
    fg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3), 3));
    fg.setAttribute('color', new THREE.BufferAttribute(new Float32Array([1, 1, 1]), 3));
    fg.setAttribute('size', new THREE.BufferAttribute(new Float32Array([16]), 1));
    fg.setAttribute('phase', new THREE.BufferAttribute(new Float32Array([0]), 1));
    const fm = pointMat.clone(); fm.uniforms = U;
    this.focusPt = new THREE.Points(fg, fm); this.focusPt.visible = false; G.add(this.focusPt);
    if (this.focus != null && this.focus < n) { this.focusPt.position.set(pos[this.focus * 3], pos[this.focus * 3 + 1], pos[this.focus * 3 + 2]); this.focusPt.visible = true; } else this.focus = null;

    // ---- hover highlight
    this.hl = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true,
      opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
    G.add(this.hl);

    // ---- quick sparks along local synapses
    const P = this.pulseCount = local.length ? Math.min(600, Math.max(60, local.length >> 2)) : 0;
    this.pulses = [];
    for (let i = 0; i < P; i++) this.pulses.push(this.newPulse());
    const pp = new Float32Array(P * 3), pc = new Float32Array(P * 3), ps = new Float32Array(P), pph = new Float32Array(P);
    for (let i = 0; i < P; i++) { pc.set([0.85, 0.97, 1], i * 3); ps[i] = 2.4; pph[i] = Math.random() * 6.28; }
    const pgeo = this.pulseGeo = new THREE.BufferGeometry();
    pgeo.setAttribute('position', new THREE.BufferAttribute(pp, 3));
    pgeo.setAttribute('color', new THREE.BufferAttribute(pc, 3));
    pgeo.setAttribute('size', new THREE.BufferAttribute(ps, 1));
    pgeo.setAttribute('phase', new THREE.BufferAttribute(pph, 1));
    const sm = pointMat.clone(); sm.uniforms = U;
    G.add(new THREE.Points(pgeo, sm));

    G.traverse(o => { if (o !== G && !this.shells.includes(o)) o.renderOrder = 1; });

    // ---- labels, HUD, legend
    this.labelLayer.empty();
    this.regionLabels = [];
    REGIONS.forEach((reg, ri) => {
      if (!regionGroups[ri].length || !anchors[ri]) return;
      const el = this.labelLayer.createDiv({ cls: 'nbg-region' });
      const c = hex(regionColor[ri].getHex());
      el.style.setProperty('--rc', c);
      const names = regionGroups[ri].map(i => g.groups[i].name).join(' + ');
      const count = regionGroups[ri].reduce((s, i) => s + g.groups[i].count, 0);
      el.createDiv({ cls: 'nbg-region-name', text: names });
      el.createDiv({ cls: 'nbg-region-sub', text: `${reg.name} · ${count.toLocaleString()} notes` });
      const a = anchors[ri];
      this.regionLabels.push({ el, p: new THREE.Vector3(a.surf[0] + a.dir[0] * 0.2, a.surf[1] + a.dir[1] * 0.2, a.surf[2] + a.dir[2] * 0.2), d: new THREE.Vector3(...a.dir) });
    });
    this.hud.setText(`NEURAL BRAIN  |  ${n.toLocaleString()} notes  |  ${E.length.toLocaleString()} synapses  |  ${cross.size} nerve pathways`);
    this.legend.empty();
    this.legend.createDiv({ cls: 'nbg-leg-title', text: 'MAIN STRUCTURE' });
    g.groups.forEach((gr, i) => {
      const row = this.legend.createDiv({ cls: 'nbg-leg' });
      row.createSpan({ cls: 'nbg-dot' }).style.background = hex(groupColor[i]);
      row.createSpan({ text: `${gr.name} (${gr.count.toLocaleString()})` });
      row.createSpan({ cls: 'nbg-leg-reg', text: REGIONS[groupRegion[i]].name });
    });
    this.hover = null;
  }

  newPulse(from) {
    const g = this.graph, L = this.local;
    const v = () => 0.35 + Math.random() * 0.6;
    if (from != null && g.adj[from].length && Math.random() < 0.8) {
      const same = g.adj[from].filter(x => this.groupRegion[g.group[x]] === this.groupRegion[g.group[from]]);
      if (same.length) return { a: from, b: same[(Math.random() * same.length) | 0], t: 0, v: v() };
    }
    const e = L[(Math.random() * L.length) | 0];
    return Math.random() < 0.5 ? { a: e[0], b: e[1], t: Math.random(), v: v() } : { a: e[1], b: e[0], t: Math.random(), v: v() };
  }

  frame() {
    if (!this.renderer) return;
    const dt = Math.min(0.05, this.clock.getDelta()) * this.timeScale;
    const U = this.uniforms;
    if (U) {
      U.uTime.value += dt;
      for (let i = 0; i < 8; i++) U.uPulse.value[i] *= Math.exp(-dt * 1.4);
    }
    this.beatT += dt;
    const beat = this.heartbeat(this.beatT);
    if (U) U.uBeat.value = beat;
    if (this.group) { const k = 1 + 0.014 * beat; this.group.scale.set(k, k, k); }
    this.drawHeart(beat);
    this.controls.update();
    if (this.pulseGeo && this.pulseCount) {
      const arr = this.pulseGeo.attributes.position.array, pos = this.pos;
      for (let i = 0; i < this.pulseCount; i++) {
        const p = this.pulses[i];
        p.t += dt * p.v;
        if (p.t >= 1) { this.pulses[i] = this.newPulse(p.b); continue; }
        arr.set(this.arc([pos[p.a * 3], pos[p.a * 3 + 1], pos[p.a * 3 + 2]], [pos[p.b * 3], pos[p.b * 3 + 1], pos[p.b * 3 + 2]], p.t), i * 3);
      }
      this.pulseGeo.attributes.position.needsUpdate = true;
    }
    if (this.cometGeo && this.tracts.length) {
      const arr = this.cometGeo.attributes.position.array, T = this.TRAIL, tmp = this._v || (this._v = new this.plugin.THREE.Vector3());
      this.tracts.forEach((tr, q) => {
        tr.t += dt * tr.v;
        if (tr.t >= 1) { tr.t -= 1; U.uPulse.value[tr.dir > 0 ? tr.rb : tr.ra] = Math.min(0.8, U.uPulse.value[tr.dir > 0 ? tr.rb : tr.ra] + 0.45); }
        for (let j = 0; j < T; j++) {
          let t = tr.t - j * 0.0045; if (t < 0) t = 0;
          tr.curve.getPoint(tr.dir > 0 ? t : 1 - t, tmp);
          arr[(q * T + j) * 3] = tmp.x; arr[(q * T + j) * 3 + 1] = tmp.y; arr[(q * T + j) * 3 + 2] = tmp.z;
        }
      });
      this.cometGeo.attributes.position.needsUpdate = true;
    }
    this.trackFps();
    if (this.fly) {
      const k = Math.min(1, (performance.now() - this.fly.t0) / 1700), e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
      this.camera.position.lerpVectors(this.fly.p0, this.fly.p1, e);
      this.controls.target.lerpVectors(this.fly.t0v, this.fly.t1, e);
      if (k >= 1) this.fly = null;
    }
    this.placeRegionLabels();
    this.pick();
    this.composer.render();
  }

  /* ---------- heartbeat: ECG monitor behind the brain ---------- */
  ecg(p) { // one heartbeat, p in [0,1)
    const G = (c, w, a) => a * Math.exp(-((p - c) ** 2) / (2 * w * w));
    return G(0.10, 0.022, 0.12) + G(0.200, 0.007, -0.14) + G(0.222, 0.008, 1.0) + G(0.246, 0.009, -0.28) + G(0.42, 0.04, 0.3);
  }
  heartbeat(t) { // brain/background swell in sync: lub at R wave, softer dub at T wave
    const p = (t * this.bpm / 60) % 1;
    const E = (c, w) => { let d = Math.abs(p - c); d = Math.min(d, 1 - d); return Math.exp(-(d * d) / (2 * w * w)); };
    return E(0.235, 0.06) + 0.55 * E(0.44, 0.075);
  }
  drawHeart(beat) {
    const cv = this.bg, x = this.bgx; if (!cv || !x) return;
    const dpr = 1;
    const W = this.contentEl.clientWidth, H = this.contentEl.clientHeight; if (!W || !H) return;
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) {
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); this.trace = null; this._grid = null; if (this.bgTex) this.bgTex.dispose();
    }
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    // black base + beating red glow
    x.fillStyle = '#000'; x.fillRect(0, 0, W, H);
    const g = x.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, Math.max(W, H) * 0.65);
    g.addColorStop(0, `rgba(255,20,50,${0.04 + 0.24 * beat})`);
    g.addColorStop(0.45, `rgba(140,0,25,${0.03 + 0.14 * beat})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = g; x.fillRect(0, 0, W, H);
    // (monitor grid and ECG lines removed: the whole screen beats instead)
    if (false) {
      const gc = document.createElement('canvas'); gc.width = cv.width; gc.height = cv.height;
      const gx = gc.getContext('2d'); gx.setTransform(dpr, 0, 0, dpr, 0, 0);
      for (let i = 0; i < W; i += 24) { gx.fillStyle = i % 120 === 0 ? 'rgba(255,30,60,0.07)' : 'rgba(255,30,60,0.03)'; gx.fillRect(i, 0, 1, H); }
      for (let j = 0; j < H; j += 24) { gx.fillStyle = j % 120 === 0 ? 'rgba(255,30,60,0.07)' : 'rgba(255,30,60,0.03)'; gx.fillRect(0, j, W, 1); }
      this._grid = gc;
    }
    // expanding beat rings
    const p = (this.beatT * this.bpm / 60) % 1;
    for (const [c, a] of [[0.235, 1], [0.44, 0.5]]) {
      let d = p - c; if (d < 0) d += 1; if (d > 0.6) continue;
      const r = Math.min(W, H) * (0.3 + d * 0.7);
      x.strokeStyle = `rgba(255,40,70,${(0.3 * a * (1 - d / 0.6)).toFixed(3)})`;
      x.lineWidth = 3; x.shadowColor = '#ff1f3d'; x.shadowBlur = 18;
      x.beginPath(); x.arc(W / 2, H / 2, r, 0, 6.2832); x.stroke();
    }
    // sweeping ECG traces (monitor style: write head + erase gap)
    const lanes = [{ y: 0.5, amp: 0.16, a: 1, lw: 2.2 }, { y: 0.2, amp: 0.06, a: 0.28, lw: 1.2, off: 0.37 }, { y: 0.82, amp: 0.07, a: 0.32, lw: 1.2, off: 0.61 }];
    const sweep = W / ((60 / this.bpm) * 3.2);          // ~3 beats across the screen
    if (!this.trace) this.trace = { t: new Float32Array(Math.ceil(W) + 2).fill(-1), last: 0 };
    const T = this.trace, head = (this.beatT * sweep) % W;
    let from = T.last, to = head; if (to < from) to += W;
    for (let c = Math.floor(from); c <= to; c++) T.t[c % Math.ceil(W)] = this.beatT - (to - c) / sweep;
    T.last = head;
    x.shadowColor = '#ff1f3d';
    x.shadowBlur = 0; this.drawWarp(x, W, H, beat);
    for (const L of []) {
      x.lineWidth = L.lw; x.shadowBlur = 14 * L.a;
      const chunk = 6;
      for (let c0 = 0; c0 < W; c0 += chunk) {
        let age = head - c0; if (age < 0) age += W;
        if (age < 18 || T.t[c0] < 0) continue;             // erase gap ahead of the head
        const fade = Math.pow(1 - age / W, 1.6);
        x.strokeStyle = `rgba(255,${40 + 80 * fade | 0},${70 + 40 * fade | 0},${(L.a * fade).toFixed(3)})`;
        x.beginPath();
        for (let c = c0; c <= Math.min(W - 1, c0 + chunk); c++) {
          const tt = T.t[c]; if (tt < 0) continue;
          const y = H * L.y - this.ecg(((tt * this.bpm / 60) + (L.off || 0)) % 1) * H * L.amp;
          c === c0 ? x.moveTo(c, y) : x.lineTo(c, y);
        }
        x.stroke();
      }
      // glowing write head
      const yh = H * L.y - this.ecg(((this.beatT * this.bpm / 60) + (L.off || 0)) % 1) * H * L.amp;
      x.fillStyle = `rgba(255,220,225,${L.a})`; x.shadowBlur = 22;
      x.beginPath(); x.arc(head, yh, 2.6 * L.lw, 0, 6.2832); x.fill();
    }
    x.shadowBlur = 0;
    if (this.bgTex) { if (this.bgTex.image !== cv) this.bgTex.image = cv; this.bgTex.needsUpdate = true; }
    if (this.bpmEl) {
      this.bpmEl.setText(`♥ ${this.bpm} BPM`);
      this.bpmEl.style.transform = `scale(${(1 + 0.18 * Math.min(1, beat)).toFixed(3)})`;
      this.bpmEl.style.textShadow = `0 0 ${(6 + 18 * beat).toFixed(1)}px #ff1f3d`;
    }
  }

  /* ---------- 1,000 heartbeat lines streaming in from the sides and bursting behind the brain ---------- */
  drawStreaks(x, W, H, beat) {
    const t = this.beatT, R = Math.random;
    if (!this.streaks) { this.streaks = Array.from({ length: 1000 }, () => ({ dead: true })); this.bursts = []; this._bi = -1; }
    // brain centre on screen
    const v = this._sc || (this._sc = new this.plugin.THREE.Vector3());
    v.set(0, -0.05, 0).project(this.camera);
    const cx = (v.x * 0.5 + 0.5) * W, cy = (-v.y * 0.5 + 0.5) * H;
    // a new wave on every heartbeat (R wave)
    const bi = Math.floor(t * this.bpm / 60 - 0.22);
    if (bi !== this._bi) {
      this._bi = bi;
      let need = 330;
      for (const sk of this.streaks) {
        if (!sk.dead) continue; if (need-- <= 0) break;
        sk.dead = false; sk.side = R() < 0.5 ? -1 : 1; sk.born = t - R() * 0.4;
        sk.speed = W * (0.15 + R() * 0.17); sk.L = W * (0.05 + R() * 0.13);
        sk.o0 = (R() * 2 - 1) * H * 0.5; sk.o1 = sk.o0 * (0.9 + R() * 1.1) * (R() < 0.5 ? -1 : 1);
        sk.amp = H * (0.008 + R() * R() * 0.07); sk.freq = 1 / (W * (0.05 + R() * 0.09)); sk.ph = R();
        sk.a = 0.12 + R() * 0.38; sk.w = R() < 0.15 ? 1.8 : 1;
        sk.g = 20 + (R() * 70) | 0;
      }
      for (let i = 0; i < 90; i++) this.bursts.push({ born: t, ang: R() * 6.2832, sp: Math.max(W, H) * (0.25 + R() * 0.45), len: 30 + R() * 110, life: 1.2 + R() * 1.4, a: 0.25 + R() * 0.5, j: R() * 100 });
    }
    x.globalCompositeOperation = 'lighter';
    x.lineCap = 'round'; x.lineJoin = 'round';
    const seg = 16;
    for (const sk of this.streaks) {
      if (sk.dead) continue;
      const s = sk.speed * (t - sk.born); if (s < 0) continue;
      if (s - sk.L > W) { sk.dead = true; continue; }
      const dir = sk.side < 0 ? 1 : -1, head = sk.side < 0 ? s : W - s;
      const enter = Math.min(1, s / (W * 0.07));
      const pts = [];
      for (let k = 0; k <= seg; k++) {
        const xs = head - dir * k * sk.L / seg;
        const before = dir * (xs - cx) < 0;
        const u = Math.min(1, Math.abs(xs - cx) / Math.max(cx, W - cx));
        const off = (before ? sk.o0 : sk.o1) * Math.pow(u, 0.85);
        let p = (xs * sk.freq + sk.ph) % 1; if (p < 0) p += 1;
        pts.push([xs, cy + off - this.ecg(p) * sk.amp * (0.55 + 1.1 * beat)]);
      }
      const col = `${255},${sk.g},${sk.g + 25}`;
      // faint full trace
      x.strokeStyle = `rgba(${col},${(sk.a * 0.35 * enter).toFixed(3)})`; x.lineWidth = sk.w;
      x.beginPath(); pts.forEach((q, i) => i ? x.lineTo(q[0], q[1]) : x.moveTo(q[0], q[1])); x.stroke();
      // bright leading third
      x.strokeStyle = `rgba(255,${120 + sk.g},${140 + sk.g},${(sk.a * enter).toFixed(3)})`; x.lineWidth = sk.w * 1.3;
      x.beginPath(); for (let i = 0; i <= seg / 3; i++) i ? x.lineTo(pts[i][0], pts[i][1]) : x.moveTo(pts[i][0], pts[i][1]); x.stroke();
    }
    // explosion sparks from behind the brain
    this.bursts = this.bursts.filter(b => t - b.born < b.life);
    for (const b of this.bursts) {
      const age = t - b.born, r1 = b.sp * age, r0 = Math.max(0, r1 - b.len), fade = 1 - age / b.life;
      const ca = Math.cos(b.ang), sa = Math.sin(b.ang);
      x.strokeStyle = `rgba(255,${60 + 120 * fade | 0},90,${(b.a * fade).toFixed(3)})`; x.lineWidth = 1.2;
      x.beginPath();
      for (let k = 0; k <= 5; k++) {
        const r = r0 + (r1 - r0) * k / 5, jit = (k % 2 ? 1 : -1) * 6 * Math.sin(b.j + k);
        const px = cx + ca * r - sa * jit, py = cy + sa * r + ca * jit;
        k ? x.lineTo(px, py) : x.moveTo(px, py);
      }
      x.stroke();
    }
    x.globalCompositeOperation = 'source-over';
  }

  /* ---------- time travel: slow-motion meteors flying out of the brain toward you ---------- */
  drawWarp(x, W, H, beat) {
    const R = Math.random, dt = Math.max(0, this.beatT - (this._wt || this.beatT)); this._wt = this.beatT;
    const v = this._sc || (this._sc = new this.plugin.THREE.Vector3());
    v.set(0, -0.05, 0).project(this.camera);
    const cx = (v.x * 0.5 + 0.5) * W, cy = (-v.y * 0.5 + 0.5) * H, F = Math.max(W, H) * 0.55;
    const spawn = (st, far) => {
      const ang = R() * 6.2832, rad = 0.15 + Math.pow(R(), 0.7) * 1.6;
      st.x = Math.cos(ang) * rad; st.y = Math.sin(ang) * rad; st.z = far ? 0.3 + R() * 2.7 : 3;
      st.meteor = R() < 0.06; st.s = st.meteor ? 1.6 + R() : 0.7 + R() * 0.6;
      const k = R(); st.c = k < 0.55 ? [255, 60, 90] : k < 0.85 ? [255, 150, 170] : [255, 235, 240];
      return st;
    };
    if (!this.stars) this.stars = Array.from({ length: this.starCount || 750 }, () => spawn({}, true));
    const speed = 0.16 * (1 + 0.7 * beat);                // slow, eases forward on each heartbeat
    const tw = this.beatT * 0.02;                           // very slow tunnel twist
    const cs = Math.cos(tw), sn = Math.sin(tw);
    x.globalCompositeOperation = 'lighter'; x.lineCap = 'round';
    for (const st of this.stars) {
      const z0 = st.z; st.z -= dt * speed * st.s;
      if (st.z < 0.06) { spawn(st, false); continue; }
      const trail = st.meteor ? 0.35 : 0.12;
      const zt = Math.min(3, st.z + trail * st.s);
      const rx = st.x * cs - st.y * sn, ry = st.x * sn + st.y * cs;
      const hx = cx + rx / st.z * F * 0.35, hy = cy + ry / st.z * F * 0.35;
      const tx = cx + rx / zt * F * 0.35, ty = cy + ry / zt * F * 0.35;
      if (hx < -50 || hx > W + 50 || hy < -50 || hy > H + 50) { spawn(st, false); continue; }
      const near = 1 - Math.min(1, st.z / 3);
      const a = Math.min(1, 0.12 + near * 1.05) * (st.meteor ? 0.95 : 0.55) * Math.min(1, (3 - z0) * 2);
      const g = x.createLinearGradient(tx, ty, hx, hy);
      g.addColorStop(0, `rgba(${st.c[0]},${st.c[1]},${st.c[2]},0)`);
      g.addColorStop(1, `rgba(${st.c[0]},${st.c[1]},${st.c[2]},${a.toFixed(3)})`);
      x.strokeStyle = g; x.lineWidth = (st.meteor ? 2.4 : 1.2) * (0.4 + near * 1.6);
      x.beginPath(); x.moveTo(tx, ty); x.lineTo(hx, hy); x.stroke();
      if (st.meteor && near > 0.4) {                         // glowing meteor head
        x.fillStyle = `rgba(255,235,240,${(a * 0.9).toFixed(3)})`;
        x.beginPath(); x.arc(hx, hy, 1.2 + near * 2.4, 0, 6.2832); x.fill();
      }
    }
    x.globalCompositeOperation = 'source-over';
  }

  placeRegionLabels() {
    if (!this.regionLabels || this.labelLayer.classList.contains('hide')) return;
    const w = this.canvasWrap.clientWidth, h = this.canvasWrap.clientHeight, cam = this.camera.position;
    const v = this._lv || (this._lv = new this.plugin.THREE.Vector3());
    for (const L of this.regionLabels) {
      v.copy(L.p).project(this.camera);
      const facing = L.d.dot(this._cd || (this._cd = new this.plugin.THREE.Vector3()).copy(cam).sub(L.p).normalize());
      L.el.style.transform = `translate(${(v.x * 0.5 + 0.5) * w}px, ${(-v.y * 0.5 + 0.5) * h}px)`;
      L.el.style.opacity = Math.max(0.12, Math.min(1, 0.35 + facing * 1.3)).toFixed(2);
    }
  }

  pick() {
    if (!this.nodes) return;
    this.ray.setFromCamera(this.mouse, this.camera);
    const hit = this.mouse.x > 2 ? [] : this.ray.intersectObject(this.nodes);
    let idx = hit.length ? hit[0].index : null;
    this._fromMouse = idx != null;
    if (idx == null && this.focus != null) idx = this.focus;
    if (idx === this.hover) { if (idx != null) this.placeLabel(); return; }
    this.hover = idx;
    this.renderer.domElement.style.cursor = idx == null ? 'grab' : 'pointer';
    if (idx == null) { this.label.removeClass('show'); this.hl.geometry.setAttribute('position', new this.plugin.THREE.BufferAttribute(new Float32Array(0), 3)); return; }
    const f = this.graph.files[idx], gr = this.graph.groups[this.graph.group[idx]];
    this.label.setText(`${f.basename}  |  ${gr.name} · ${REGIONS[this.groupRegion[this.graph.group[idx]]].name}  |  ${this.graph.adj[idx].length} links`);
    this.label.addClass('show'); this.placeLabel();
    const nb = this.graph.adj[idx], pos = this.pos, seg = 6, arr = new Float32Array(nb.length * seg * 6);
    const A = [pos[idx * 3], pos[idx * 3 + 1], pos[idx * 3 + 2]]; let o = 0;
    for (const j of nb) {
      const B = [pos[j * 3], pos[j * 3 + 1], pos[j * 3 + 2]];
      for (let s = 0; s < seg; s++) { arr.set(this.arc(A, B, s / seg), o); arr.set(this.arc(A, B, (s + 1) / seg), o + 3); o += 6; }
    }
    this.hl.geometry.setAttribute('position', new this.plugin.THREE.BufferAttribute(arr, 3));
  }
  placeLabel() {
    let X = this.mx, Y = this.my;
    if (!this._fromMouse && this.hover != null) {
      const v = (this._fv || (this._fv = new this.plugin.THREE.Vector3())).set(this.pos[this.hover * 3], this.pos[this.hover * 3 + 1], this.pos[this.hover * 3 + 2]);
      this.group.localToWorld(v); v.project(this.camera);
      X = (v.x * 0.5 + 0.5) * this.canvasWrap.clientWidth; Y = (-v.y * 0.5 + 0.5) * this.canvasWrap.clientHeight;
    }
    this.label.style.left = (X + 14) + 'px'; this.label.style.top = (Y + 10) + 'px';
  }

  /* ---------- search & fly-to ---------- */
  suggest() {
    const q = this.searchIn.value.trim().toLowerCase(); this.sugg.empty(); this._matches = [];
    if (!q || !this.graph) return;
    const g = this.graph, res = [];
    for (let i = 0; i < g.files.length; i++) { const b = g.files[i].basename.toLowerCase(); const at = b.indexOf(q); if (at >= 0) res.push([at === 0 ? 0 : 1, -g.adj[i].length, i]); }
    res.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    this._matches = res.slice(0, 8).map(r => r[2]);
    for (const i of this._matches) {
      const row = this.sugg.createDiv({ cls: 'nbg-sugg-row' });
      const gr = g.groups[g.group[i]];
      row.createSpan({ text: g.files[i].basename });
      row.createSpan({ cls: 'nbg-sugg-meta', text: `${gr.name} · ${g.adj[i].length} links` });
      row.onclick = () => this.focusNote(i);
    }
  }
  focusNote(i) {
    const THREE = this.plugin.THREE;
    this.sugg.empty(); this.searchIn.value = this.graph.files[i].basename;
    this.focus = i; this.hover = undefined;
    this.controls.autoRotate = false; this.rotBtn.toggleClass('on', false);
    const p = new THREE.Vector3(this.pos[i * 3], this.pos[i * 3 + 1], this.pos[i * 3 + 2]);
    this.group.localToWorld(p);
    const dir = p.clone().sub(new THREE.Vector3(0, -0.05, 0)).normalize();
    this.fly = { t0: performance.now(), p0: this.camera.position.clone(), p1: p.clone().add(dir.multiplyScalar(1.35)).add(new THREE.Vector3(0, 0.15, 0)), t0v: this.controls.target.clone(), t1: p.clone() };
    if (this.focusPt) { this.focusPt.position.set(this.pos[i * 3], this.pos[i * 3 + 1], this.pos[i * 3 + 2]); this.focusPt.visible = true; }
  }
  clearFocus() {
    this.focus = null; this.hover = undefined; if (this.focusPt) this.focusPt.visible = false;
  }

  /* ---------- keep it smooth ---------- */
  setLite(on, auto) {
    this.lite = on; this.liteBtn.toggleClass('on', on);
    this.renderer.setPixelRatio(on ? 1 : Math.min(window.devicePixelRatio, 2)); this.resize();
    this.starCount = on ? 280 : 750;
    if (this.stars) this.stars = this.stars.length > this.starCount ? this.stars.slice(0, this.starCount) : null;
    if (this.pulses) this.pulseCount = Math.min(this.pulses.length, on ? 180 : this.pulses.length);
    if (auto) new obsidian.Notice('Evolith Second Brain: switched to Lite mode so it runs smoothly on this computer.');
  }
  trackFps() {
    const now = performance.now();
    if (!this._fpsT) { this._fpsT = now + 8000; this._fpsN = 0; this._slow = 0; return; }   // ignore the loading moment
    if (now < this._fpsT) return;
    this._fpsN++;
    if (now - this._fpsT >= 2000) {
      const fps = this._fpsN * 1000 / (now - this._fpsT); this._fpsT = now; this._fpsN = 0;
      if (document.hidden) return;
      this._slow = fps < 32 ? this._slow + 1 : 0;
      if (this._slow >= 2 && !this.lite && !this._autoLite) { this._autoLite = true; this.setLite(true, true); }
    }
  }

  async onClose() {
    cancelAnimationFrame(this.raf);
    if (this.ro) this.ro.disconnect();
    this.clear();
    if (this.renderer) { this.renderer.dispose(); this.renderer = null; }
  }
}

class NeuralBrainPlugin extends obsidian.Plugin {
  async onload() {
    this.THREE = loadThree();
    this.registerView(VIEW_TYPE, leaf => new BrainView(leaf, this));
    this.addRibbonIcon('brain', 'Open Evolith Second Brain', () => this.open());
    this.addCommand({ id: 'open-neural-brain', name: 'Open Evolith Second Brain', callback: () => this.open() });
  }
  async open() {
    const ex = this.app.workspace.getLeavesOfType(VIEW_TYPE);
    if (ex.length) { this.app.workspace.revealLeaf(ex[0]); return; }
    const leaf = this.app.workspace.getLeaf(true);
    await leaf.setViewState({ type: VIEW_TYPE, active: true });
    this.app.workspace.revealLeaf(leaf);
  }
  onunload() { this.app.workspace.detachLeavesOfType(VIEW_TYPE); }
}

module.exports = NeuralBrainPlugin;
