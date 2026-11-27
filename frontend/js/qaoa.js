/* QAOA for Max-Cut: draw a graph, explore the (γ, β) energy landscape, optimise the angles and sample cuts.
   State: |+>^n, then per layer e^(-iγC) (a phase per cut) and e^(-iβΣX) (RX(2β) on every qubit). Exact simulation. */
import { $, post, toast } from './util.js';
import { setup, viridis, bars } from './charts.js';
import { sample } from './qsim.js';

const PI = Math.PI;
const G_MAX = PI, B_MAX = PI / 2, RES = 30;

export class QAOA {
  constructor(store) {
    this.store = store;
    this.nodes = []; this.edges = []; this.gamma = [0.6]; this.beta = [0.4]; this.path = []; this.dragFrom = null; this.counts = null;
    $('qaPreset').onchange = () => this.preset($('qaPreset').value);
    $('qaRandom').onclick = () => this.preset('random7', true);
    $('qaClear').onclick = () => { this.nodes = []; this.edges = []; this.changed(); };
    $('qaP').onchange = () => { const p = +$('qaP').value; this.gamma = Array.from({ length: p }, (_, i) => this.gamma[i] ?? this.gamma[0]); this.beta = Array.from({ length: p }, (_, i) => this.beta[i] ?? this.beta[0]); this.update(); };
    $('qaOpt').onclick = () => this.optimise();
    $('qaSample').onclick = () => this.sampleShots();
    const g = $('qaGraph');
    g.addEventListener('mousedown', (e) => this.down(e));
    g.addEventListener('mouseup', (e) => this.up(e));
    g.addEventListener('contextmenu', (e) => { e.preventDefault(); const i = this.nodeAt(e); if (i >= 0) this.removeNode(i); });
    $('qaLand').addEventListener('click', (e) => this.pickAngles(e));
    new ResizeObserver(() => this.draw()).observe(g);
    this.preset('random7');
  }

  enter() { this.draw(); }

  // ------------------------------------------------------------ graph editing
  preset(name, fresh) {
    const ring = (n, r = 0.36) => Array.from({ length: n }, (_, i) => ({ x: 0.5 + r * Math.cos((2 * PI * i) / n - PI / 2), y: 0.5 + r * Math.sin((2 * PI * i) / n - PI / 2) }));
    if (name === 'ring6') { this.nodes = ring(6); this.edges = [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 0]]; }
    else if (name === 'bowtie') { this.nodes = [{ x: 0.2, y: 0.25 }, { x: 0.2, y: 0.75 }, { x: 0.5, y: 0.5 }, { x: 0.8, y: 0.25 }, { x: 0.8, y: 0.75 }]; this.edges = [[0, 1], [0, 2], [1, 2], [2, 3], [2, 4], [3, 4]]; }
    else if (name === 'k5') { this.nodes = ring(5); this.edges = []; for (let i = 0; i < 5; i++) for (let j = i + 1; j < 5; j++) this.edges.push([i, j]); }
    else if (name === 'petersonish') { const a = ring(4, 0.38), b = ring(4, 0.17); this.nodes = [...a, ...b]; this.edges = [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]]; }
    else {
      let s = fresh ? Math.floor(Math.random() * 1e6) + 1 : 11;
      const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
      this.nodes = ring(7, 0.36).map((p) => ({ x: p.x + (rnd() - 0.5) * 0.08, y: p.y + (rnd() - 0.5) * 0.08 }));
      this.edges = [];
      for (let i = 0; i < 7; i++) this.edges.push([i, (i + 1) % 7]);
      for (let i = 0; i < 7; i++) for (let j = i + 2; j < 7; j++) if (!(i === 0 && j === 6) && rnd() < 0.3) this.edges.push([i, j]);
    }
    this.changed();
  }

  pos(e) { const r = $('qaGraph').getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }; }
  nodeAt(e) { const p = this.pos(e); return this.nodes.findIndex((n) => Math.hypot(n.x - p.x, n.y - p.y) < 0.045); }

  down(e) { if (e.button !== 0) return; const i = this.nodeAt(e); this.dragFrom = i >= 0 ? i : null; this.downPos = this.pos(e); }

  up(e) {
    if (e.button !== 0) return;
    const p = this.pos(e), i = this.nodeAt(e);
    if (this.dragFrom !== null && i >= 0 && i !== this.dragFrom) {
      const a = Math.min(i, this.dragFrom), b = Math.max(i, this.dragFrom);
      const k = this.edges.findIndex(([x, y]) => x === a && y === b);
      if (k >= 0) this.edges.splice(k, 1); else this.edges.push([a, b]);
      this.dragFrom = null; this.changed(); return;
    }
    this.dragFrom = null;
    if (i >= 0) return;
    // click on an edge removes it
    const k = this.edges.findIndex(([a, b]) => { const A = this.nodes[a], B = this.nodes[b]; const t = Math.max(0, Math.min(1, ((p.x - A.x) * (B.x - A.x) + (p.y - A.y) * (B.y - A.y)) / ((B.x - A.x) ** 2 + (B.y - A.y) ** 2))); return Math.hypot(A.x + t * (B.x - A.x) - p.x, A.y + t * (B.y - A.y) - p.y) < 0.02; });
    if (k >= 0) { this.edges.splice(k, 1); this.changed(); return; }
    if (this.nodes.length >= 10) { toast('At most 10 nodes (2¹⁰ = 1024 basis states).'); return; }
    this.nodes.push(p); this.changed();
  }

  removeNode(i) {
    this.nodes.splice(i, 1);
    this.edges = this.edges.filter(([a, b]) => a !== i && b !== i).map(([a, b]) => [a > i ? a - 1 : a, b > i ? b - 1 : b]);
    this.changed();
  }

  changed() {
    const n = this.nodes.length;
    this.cuts = new Float64Array(1 << n);
    for (let z = 0; z < 1 << n; z++) { let c = 0; for (const [a, b] of this.edges) if (((z >> (n - 1 - a)) & 1) !== ((z >> (n - 1 - b)) & 1)) c++; this.cuts[z] = c; }
    this.maxCut = n ? Math.max(...this.cuts) : 0;
    this.path = []; this.counts = null; this.land = null;
    $('qaSaved').textContent = '';
    this.computeLandscape();
    this.update();
  }

  // ------------------------------------------------------------ simulation
  simulate(gamma, beta) {
    const n = this.nodes.length, dim = 1 << n, re = new Float64Array(dim).fill(1 / Math.sqrt(dim)), im = new Float64Array(dim);
    for (let l = 0; l < gamma.length; l++) {
      for (let z = 0; z < dim; z++) { const a = -gamma[l] * this.cuts[z], c = Math.cos(a), s = Math.sin(a), r = re[z], i = im[z]; re[z] = r * c - i * s; im[z] = r * s + i * c; }
      const c = Math.cos(beta[l]), s = Math.sin(beta[l]);
      for (let q = 0; q < n; q++) {
        const m = 1 << (n - 1 - q);
        for (let z = 0; z < dim; z++) {
          if (z & m) continue;
          const w = z | m, ar = re[z], ai = im[z], br = re[w], bi = im[w];
          re[z] = c * ar + s * bi; im[z] = c * ai - s * br;     // cos·a − i sin·b
          re[w] = c * br + s * ai; im[w] = c * bi - s * ar;     // −i sin·a + cos·b
        }
      }
    }
    const p = new Float64Array(dim);
    let e = 0;
    for (let z = 0; z < dim; z++) { p[z] = re[z] ** 2 + im[z] ** 2; e += p[z] * this.cuts[z]; }
    return { probs: p, expected: e };
  }

  computeLandscape() {
    const token = (this.landToken = (this.landToken || 0) + 1);
    if (!this.edges.length) { this.land = null; this.draw(); return; }
    const vals = new Float64Array(RES * RES);
    let r = 0;
    const row = () => {
      if (token !== this.landToken) return;
      for (let c = 0; c < RES; c++) vals[r * RES + c] = this.simulate([((c + 0.5) / RES) * G_MAX], [((r + 0.5) / RES) * B_MAX]).expected;
      r++;
      this.land = { vals, rows: r };
      if (r % 6 === 0 || r === RES) this.drawLandscape();
      if (r < RES) setTimeout(row, 0);
      else { $('qaLandNote').textContent = 'click to choose (γ, β)'; }
    };
    $('qaLandNote').textContent = 'computing…';
    setTimeout(row, 0);
  }

  update() {
    if (!this.nodes.length) { this.draw(); return; }
    this.result = this.simulate(this.gamma, this.beta);
    const r = this.result;
    let pOpt = 0, best = 0;
    r.probs.forEach((p, z) => { if (this.cuts[z] === this.maxCut) pOpt += p; if (p > r.probs[best]) best = z; });
    this.best = best;
    $('qaExp').textContent = r.expected.toFixed(2);
    $('qaMax').textContent = this.maxCut;
    $('qaRatio').textContent = this.maxCut ? (r.expected / this.maxCut).toFixed(3) : '—';
    $('qaPopt').textContent = `${(pOpt * 100).toFixed(1)}%`;
    $('qaAngles').textContent = this.gamma.map((g, i) => `γ${i + 1}=${g.toFixed(2)} β${i + 1}=${this.beta[i].toFixed(2)}`).join('  ');
    $('qaCut').textContent = `${this.edges.length} edges · best cut ${this.maxCut}`;
    this.pOpt = pOpt;
    this.draw();
  }

  pickAngles(e) {
    const r = $('qaLand').getBoundingClientRect();
    this.gamma[0] = ((e.clientX - r.left) / r.width) * G_MAX;
    this.beta[0] = (1 - (e.clientY - r.top) / r.height) * B_MAX;
    this.path = []; this.counts = null;
    this.update();
  }

  optimise() {
    if (!this.edges.length) { toast('Add some edges first.'); return; }
    const p = +$('qaP').value;
    // start p=1 from the best landscape cell, deeper layers from a linear ramp
    if (this.land && this.land.rows === RES) {
      let bi = 0; this.land.vals.forEach((v, i) => { if (v > this.land.vals[bi]) bi = i; });
      const g0 = ((bi % RES) + 0.5) / RES * G_MAX, b0 = (Math.floor(bi / RES) + 0.5) / RES * B_MAX;
      this.gamma = Array.from({ length: p }, (_, i) => (p === 1 ? g0 : g0 * (0.5 + i / (p - 1) * 0.6)));
      this.beta = Array.from({ length: p }, (_, i) => (p === 1 ? b0 : b0 * (1.2 - i / (p - 1) * 0.6)));
    }
    const th = [...this.gamma, ...this.beta], m = th.map(() => 0), v = th.map(() => 0);
    const f = (t) => this.simulate(t.slice(0, p), t.slice(p)).expected;
    this.path = [[this.gamma[0], this.beta[0]]];
    this.counts = null;
    let step = 0;
    $('qaBadge').textContent = 'OPTIMISING'; $('qaBadge').className = 'badge searching';
    const tick = () => {
      for (let rep = 0; rep < 3; rep++) {
        step++;
        const g = th.map((_, k) => { const a = th.slice(), b = th.slice(); a[k] += 1e-3; b[k] -= 1e-3; return (f(a) - f(b)) / 2e-3; });
        th.forEach((_, k) => { m[k] = 0.9 * m[k] + 0.1 * g[k]; v[k] = 0.999 * v[k] + 0.001 * g[k] ** 2; th[k] += 0.05 * (m[k] / (1 - 0.9 ** step)) / (Math.sqrt(v[k] / (1 - 0.999 ** step)) + 1e-8); });
      }
      this.gamma = th.slice(0, p); this.beta = th.slice(p);
      this.path.push([this.gamma[0], this.beta[0]]);
      this.update();
      if (step < 120) requestAnimationFrame(tick);
      else { $('qaBadge').textContent = 'OPTIMISED'; $('qaBadge').className = 'badge found'; this.save(); }
    };
    requestAnimationFrame(tick);
  }

  sampleShots() {
    if (!this.result) return;
    this.counts = sample(this.result.probs, 200);
    let bi = 0; this.counts.forEach((c, i) => { if (c > this.counts[bi]) bi = i; });
    this.best = bi;
    const hit = this.counts.reduce((a, c, z) => a + (this.cuts[z] === this.maxCut ? c : 0), 0);
    toast(`200 shots: ${hit} found an optimal cut of ${this.maxCut}. Most frequent cut has value ${this.cuts[bi]}.`);
    this.draw();
  }

  async save() {
    const h = this.store.health;
    if (!h || !h.neo4j || !h.autoSave) return;
    try {
      await post('/api/runs', { runs: [{ kind: 'qaoa', model: 'QAOA', dataset: 'maxcut', props: {
        nodes: this.nodes.length, edges: this.edges.length, depth: this.gamma.length, expectedCut: this.result.expected, maxCut: this.maxCut,
        approximationRatio: this.result.expected / this.maxCut, pOptimal: this.pOpt, gamma: this.gamma, beta: this.beta } }] });
      $('qaSaved').textContent = '✓ Run saved to Neo4j.';
    } catch (e) { $('qaSaved').textContent = 'Not saved: ' + e.message; }
  }

  // ------------------------------------------------------------ drawing
  draw() { this.drawGraph(); this.drawLandscape(); this.drawDist(); }

  drawGraph() {
    const cv = $('qaGraph');
    const { ctx, w, h } = setup(cv, cv.clientWidth);
    ctx.fillStyle = '#0b1424'; ctx.fillRect(0, 0, w, h);
    const n = this.nodes.length, z = this.best ?? 0;
    const side = (i) => (z >> (n - 1 - i)) & 1;
    this.edges.forEach(([a, b]) => {
      const A = this.nodes[a], B = this.nodes[b], cut = n && side(a) !== side(b);
      ctx.strokeStyle = cut ? '#facc15' : '#334155'; ctx.lineWidth = cut ? 3 : 2; ctx.setLineDash(cut ? [] : [5, 4]);
      ctx.beginPath(); ctx.moveTo(A.x * w, A.y * h); ctx.lineTo(B.x * w, B.y * h); ctx.stroke(); ctx.setLineDash([]);
    });
    this.nodes.forEach((p, i) => {
      ctx.fillStyle = side(i) ? '#fb923c' : '#22d3ee'; ctx.strokeStyle = '#0b1424'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(p.x * w, p.y * h, 15, 0, 7); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#07101d'; ctx.font = 'bold 12px system-ui'; ctx.textAlign = 'center'; ctx.fillText(String(i), p.x * w, p.y * h + 4); ctx.textAlign = 'left';
    });
    if (n) {
      ctx.fillStyle = '#dce6f4'; ctx.font = '12px ui-monospace, monospace';
      ctx.fillText(`showing |${z.toString(2).padStart(n, '0')}⟩: cuts ${this.cuts[z]} of ${this.edges.length} edges (yellow)`, 10, h - 10);
    } else { ctx.fillStyle = '#8396b3'; ctx.font = '13px system-ui'; ctx.fillText('Click to add nodes', w / 2 - 55, h / 2); }
  }

  drawLandscape() {
    const cv = $('qaLand');
    const { ctx, w, h } = setup(cv, cv.clientWidth);
    ctx.fillStyle = '#0b1424'; ctx.fillRect(0, 0, w, h);
    if (!this.land) return;
    const { vals, rows } = this.land;
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < rows * RES; i++) { lo = Math.min(lo, vals[i]); hi = Math.max(hi, vals[i]); }
    const cw = w / RES, ch = h / RES;
    for (let r = 0; r < rows; r++) for (let c = 0; c < RES; c++) { ctx.fillStyle = viridis((vals[r * RES + c] - lo) / (hi - lo || 1)); ctx.fillRect(c * cw, h - (r + 1) * ch, cw + 0.6, ch + 0.6); }
    const X = (g) => (g / G_MAX) * w, Y = (b) => h - (b / B_MAX) * h;
    if (this.path.length > 1) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.beginPath(); this.path.forEach(([g, b], i) => (i ? ctx.lineTo(X(g), Y(b)) : ctx.moveTo(X(g), Y(b)))); ctx.stroke(); }
    ctx.fillStyle = '#f472b6'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(X(((this.gamma[0] % G_MAX) + G_MAX) % G_MAX), Y(((this.beta[0] % B_MAX) + B_MAX) % B_MAX), 6, 0, 7); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#ffffffcc'; ctx.font = '11px ui-monospace, monospace';
    ctx.fillText('γ →  (0 … π)', w - 92, h - 8); ctx.save(); ctx.translate(12, 70); ctx.rotate(-PI / 2); ctx.fillText('β → (0 … π/2)', -40, 0); ctx.restore();
    ctx.fillText(`⟨C⟩ from ${lo.toFixed(2)} (dark) to ${hi.toFixed(2)} (yellow)`, 10, 16);
  }

  drawDist() {
    const cv = $('qaDist');
    if (!this.result) { setup(cv, 170); return; }
    const n = this.nodes.length;
    const src = this.counts ? this.counts.map((c) => c / 200) : Array.from(this.result.probs);
    const top = src.map((p, z) => [z, p]).sort((a, b) => b[1] - a[1]).slice(0, Math.min(16, src.length));
    bars(cv, { values: top.map(([, p]) => p), labels: top.map(([z]) => `${z.toString(2).padStart(n, '0')}:${this.cuts[z]}`), height: 170,
      colors: top.map(([z]) => (this.cuts[z] === this.maxCut ? '#4ade80' : '#a78bfa')) });
    $('qaDistNote').textContent = `${this.counts ? '200 sampled shots' : 'exact probabilities'} · label = bitstring:cut value · green = optimal cut · uniform guessing would give ${(100 / src.length).toFixed(1)}% each`;
  }
}
