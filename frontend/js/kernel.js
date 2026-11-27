/* Quantum Kernel Lab: edit 2-D data by clicking, train a quantum-kernel SVM and a classical RBF SVM on the server,
   and compare their decision boundaries, kernel matrix and accuracy live. */
import { $, esc, post, toast, debounce } from './util.js';
import { setup, heat, surfaceColor, viridis, C0, C1 } from './charts.js';
import { circuitSVG } from './circuitsvg.js';

const rgb = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

export class KernelLab {
  constructor(store) {
    this.store = store;
    this.X = []; this.y = []; this.bounds = [[-1, -1], [1, 1]]; this.scale = 'minmax'; this.dataset = 'moons'; this.res = null; this.tool = 0;
    this.soon = debounce(() => this.train(), 350);
    const m = store.meta;
    $('kData').innerHTML = Object.entries(m.datasets).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('');
    $('kMap').innerHTML = Object.entries(m.featureMaps).map(([k, v]) => `<option value="${k}"${k === 'zz' ? ' selected' : ''}>${esc(v)}</option>`).join('');
    const out = (id, f) => { const el = $(id); const o = $(id + 'Out'); const upd = () => { o.textContent = f(el.value); }; el.addEventListener('input', upd); upd(); };
    out('kReps', (v) => v); out('kAlpha', (v) => (+v).toFixed(2)); out('kNoise', (v) => (+v).toFixed(3)); out('kNoiseData', (v) => (+v).toFixed(2));
    out('kTest', (v) => `${Math.round(v * 100)}%`);
    const cOut = () => { $('kCOut').textContent = (10 ** +$('kC_').value).toFixed(2); }; $('kC_').addEventListener('input', cOut); cOut();
    ['kMap', 'kReps', 'kAlpha', 'kShots', 'kNoise', 'kC_', 'kTest'].forEach((id) => $(id).addEventListener('change', () => this.live()));
    ['kReps', 'kAlpha', 'kNoise', 'kC_'].forEach((id) => $(id).addEventListener('input', () => this.live()));
    $('kData').onchange = () => this.load();
    $('kN').onchange = () => this.load();
    $('kNoiseData').onchange = () => this.load();
    $('kRegen').onclick = () => this.load(Math.floor(Math.random() * 1000));
    $('kClear').onclick = () => { this.X = []; this.y = []; this.dataset = 'custom'; this.res = null; this.draw(); };
    $('kTrain').onclick = () => this.train(true);
    $('kTool').querySelectorAll('button').forEach((b) => b.onclick = () => { $('kTool').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); this.tool = +b.dataset.t; });
    ['kQ', 'kC'].forEach((id) => $(id).addEventListener('click', (e) => this.click(e, $(id))));
    new ResizeObserver(() => this.draw()).observe($('kQ'));
    this.loaded = false;
  }

  enter() { if (!this.loaded) { this.loaded = true; this.load(); } else this.draw(); }
  live() { if ($('kLive').checked && this.X.length) this.soon(); }

  async load(seed = 0) {
    try {
      const d = await post('/api/kernel/dataset', { name: $('kData').value, samples: +$('kN').value, noise: +$('kNoiseData').value, seed });
      this.X = d.points; this.y = d.labels; this.bounds = d.bounds; this.scale = d.scale; this.dataset = d.name; this.res = null;
      this.draw();
      this.train();
    } catch (e) { toast(e.message, 'error'); }
  }

  toData(canvas, e) {
    const r = canvas.getBoundingClientRect();
    const fx = (e.clientX - r.left) / r.width, fy = 1 - (e.clientY - r.top) / r.height;
    const [lo, hi] = this.bounds;
    return [lo[0] + fx * (hi[0] - lo[0]), lo[1] + fy * (hi[1] - lo[1])];
  }

  click(e, canvas) {
    const p = this.toData(canvas, e);
    if (this.tool < 0) {
      const [lo, hi] = this.bounds, sx = hi[0] - lo[0], sy = hi[1] - lo[1];
      let best = -1, bd = 0.03;
      this.X.forEach((q, i) => { const d = Math.hypot((q[0] - p[0]) / sx, (q[1] - p[1]) / sy); if (d < bd) { bd = d; best = i; } });
      if (best < 0) return;
      this.X.splice(best, 1); this.y.splice(best, 1);
    } else { this.X.push(p); this.y.push(this.tool); }
    this.dataset = 'custom';
    this.res = null;
    this.draw();
    this.live();
  }

  async train(force) {
    if (this.busy) { this.again = true; return; }
    const counts = [0, 1].map((c) => this.y.filter((v) => v === c).length);
    if (Math.min(...counts) < 3) { if (force) toast('Each class needs at least 3 points.', 'error'); return; }
    this.busy = true;
    try {
      const res = await post('/api/kernel/train', {
        points: this.X, labels: this.y, bounds: this.bounds, scale: this.scale, dataset: this.dataset,
        featureMap: $('kMap').value, reps: +$('kReps').value, alpha: +$('kAlpha').value, C: 10 ** +$('kC_').value,
        shots: +$('kShots').value, noise: +$('kNoise').value, testFraction: +$('kTest').value, grid: 44,
        save: !!(force && this.store.health && this.store.health.autoSave && this.store.health.neo4j),
      });
      this.res = res;
      this.forced = !!force;
      this.draw();
      this.tiles();
    } catch (e) { toast(e.message, 'error'); } finally {
      this.busy = false;
      if (this.again) { this.again = false; this.train(); }
    }
  }

  plot(canvas, model) {
    const { ctx, w, h } = setup(canvas, canvas.clientWidth);
    ctx.fillStyle = '#0b1424'; ctx.fillRect(0, 0, w, h);
    const r = this.res;
    if (r && r[model]) heat(ctx, r[model].surface, r.grid, 0, 0, w, h, (v) => surfaceColor(v));
    const [lo, hi] = this.bounds;
    const P = (q) => [((q[0] - lo[0]) / (hi[0] - lo[0])) * w, h - ((q[1] - lo[1]) / (hi[1] - lo[1])) * h];
    const sv = new Set(r && r[model] ? r[model].supportVectors : []), test = new Set(r ? r.test : []);
    this.X.forEach((q, i) => {
      const [x, y] = P(q);
      ctx.fillStyle = rgb(this.y[i] ? C1 : C0); ctx.strokeStyle = '#0b1424'; ctx.lineWidth = 1.2;
      if (test.has(i)) { ctx.fillRect(x - 4, y - 4, 8, 8); ctx.strokeRect(x - 4, y - 4, 8, 8); }
      else { ctx.beginPath(); ctx.arc(x, y, 4, 0, 7); ctx.fill(); ctx.stroke(); }
      if (sv.has(i)) { ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.arc(x, y, 7.5, 0, 7); ctx.stroke(); }
    });
    if (!this.X.length) { ctx.fillStyle = '#8396b3'; ctx.font = '13px system-ui'; ctx.fillText('Click to add points', w / 2 - 55, h / 2); }
  }

  draw() {
    this.plot($('kQ'), 'quantum');
    this.plot($('kC'), 'classical');
    const r = this.res;
    const pct = (v) => (v === null || v === undefined ? '—' : `${Math.round(v * 100)}%`);
    $('kQacc').textContent = r ? `train ${pct(r.quantum.trainAccuracy)} · test ${pct(r.quantum.testAccuracy)}` : '…';
    $('kCacc').textContent = r ? `train ${pct(r.classical.trainAccuracy)} · test ${pct(r.classical.testAccuracy)}` : '…';
    const kc = $('kK');
    if (r) {
      const K = r.quantum.kernel.matrix, n = K.length;
      const { ctx, w } = setup(kc, kc.clientWidth);
      const cell = w / n;
      K.forEach((row, i) => row.forEach((v, j) => { ctx.fillStyle = viridis(v); ctx.fillRect(j * cell, i * cell, cell + 0.5, cell + 0.5); }));
      const split = r.quantum.kernel.labels.indexOf(1);
      if (split > 0) { ctx.strokeStyle = '#ffffffaa'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(split * cell, 0); ctx.lineTo(split * cell, w); ctx.moveTo(0, split * cell); ctx.lineTo(w, split * cell); ctx.stroke(); }
      const off = r.quantum.offDiagonalMean;
      $('kKnote').innerHTML = `Rows and columns sorted by class (A then B). Bright blocks on the diagonal = points of the same class look similar. Average off-diagonal similarity ${off.toFixed(2)}${off < 0.06 ? ' — <b class="warn">almost diagonal: every point looks unique, expect overfitting (lower α or repetitions)</b>' : ''}.`;
      const c = r.quantum.circuit;
      $('kCircuit').innerHTML = circuitSVG(c.circuit, c.qubits);
      $('kGates').textContent = `${c.gates.total} gates · ${c.gates.twoQubit} two-qubit · depth ${c.gates.depthEstimate}`;
    }
  }

  tiles() {
    const r = this.res, pct = (v) => (v === null || v === undefined ? '—' : `${Math.round(v * 100)}%`);
    $('kQt').textContent = pct(r.quantum.testAccuracy ?? r.quantum.trainAccuracy);
    $('kCt').textContent = pct(r.classical.testAccuracy ?? r.classical.trainAccuracy);
    const d = (r.quantum.testAccuracy ?? 0) - (r.classical.testAccuracy ?? 0);
    $('kQt').className = d > 0.02 ? 'good' : d < -0.02 ? 'warn' : '';
    $('kAl').textContent = r.quantum.alignment.toFixed(2);
    $('kQsv').textContent = r.quantum.supportVectors.length; $('kCsv').textContent = r.classical.supportVectors.length;
    $('kMs').textContent = `${Math.round(r.quantum.ms + r.classical.ms)} ms`;
    const s = r.saved;
    $('kSaved').innerHTML = s && s.saved ? `✓ Saved to Neo4j as ${s.saved} experiments (dataset “${esc(this.dataset)}”).` : s && s.error ? `<span class="bad-text">Not saved: ${esc(s.error)}</span>` : this.forced ? 'Not saved (Neo4j offline or auto-save off).' : 'Live preview. Press “Train both” to save this run to Neo4j.';
  }
}
