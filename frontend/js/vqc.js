/* Variational Quantum Classifier, trained live in the browser.
   Circuit per layer: RY(x1) RY(x2) [data] -> RY(θ) RZ(θ) on each qubit [trainable] -> CNOT(0,1).
   Prediction p = P(qubit 0 = 1) = (1 - <Z0>)/2. Loss = binary cross-entropy. Gradients: parameter-shift rule. Optimiser: Adam. */
import { $, post, toast } from './util.js';
import { State, shotEstimate } from './qsim.js';
import { setup, heat, surfaceColor, lineChart, C0, C1 } from './charts.js';
import { circuitSVG } from './circuitsvg.js';

const PI = Math.PI;
const rgb = (c) => `rgb(${c[0]},${c[1]},${c[2]})`;

export class VQC {
  constructor(store) {
    this.store = store;
    this.data = null; this.theta = []; this.history = { loss: [], acc: [] }; this.epoch = 0; this.runs = 0; this.running = false; this.shiftK = 0;
    const out = (id, f) => { const el = $(id), o = $(id + 'Out'); const u = () => { o.textContent = f(el.value); }; el.addEventListener('input', u); u(); };
    out('vLayers', (v) => v); out('vLr', (v) => (+v).toFixed(2)); out('vSpeed', (v) => ['slow', 'medium', 'fast', 'turbo'][v - 1]);
    $('vLayers').addEventListener('change', () => this.reset());
    $('vReup').addEventListener('change', () => this.reset());
    $('vData').onchange = () => this.load(); $('vN').onchange = () => this.load();
    $('vRegen').onclick = () => this.load(Math.floor(Math.random() * 1000));
    $('vTrain').onclick = () => (this.running ? this.pause() : this.train());
    $('vStepB').onclick = () => { if (!this.running) { this.step(); this.render(); } };
    $('vReset').onclick = () => this.reset();
    $('vShiftNext').onclick = () => { this.shiftK = (this.shiftK + 1) % this.theta.length; this.renderShift(); };
    $('vBarren').onclick = () => this.barren();
    new ResizeObserver(() => this.render()).observe($('vPlot'));
    this.loaded = false;
  }

  enter() { if (!this.loaded) { this.loaded = true; this.load(); } else this.render(); }

  async load(seed = 0) {
    this.pause();
    try {
      const d = await post('/api/kernel/dataset', { name: $('vData').value, samples: +$('vN').value, noise: 0.12, seed });
      const [lo, hi] = d.bounds;
      this.bounds = d.bounds;
      this.data = d.points.map((p, i) => ({ raw: p, a: [((p[0] - lo[0]) / (hi[0] - lo[0])) * PI, ((p[1] - lo[1]) / (hi[1] - lo[1])) * PI], y: d.labels[i] }));
      this.dataset = d.name;
      this.reset();
    } catch (e) { toast(e.message, 'error'); }
  }

  get layers() { return +$('vLayers').value; }

  reset() {
    this.pause();
    let s = 7;
    const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    this.theta = Array.from({ length: this.layers * 4 }, () => (rnd() - 0.5) * 0.6);
    this.m = this.theta.map(() => 0); this.v = this.theta.map(() => 0); this.t = 0;
    this.history = { loss: [], acc: [] }; this.epoch = 0; this.runs = 0; this.shiftK = 0; this.lastGrad = null;
    $('vSaved').textContent = '';
    this.badge('READY');
    this.render();
  }

  badge(t, cls = '') { $('vBadge').textContent = t; $('vBadge').className = 'badge ' + cls; }

  /* <Z0> of the circuit for angles a and parameters th */
  z(a, th) {
    const s = new State(2), reup = $('vReup').checked;
    for (let l = 0; l < th.length / 4; l++) {
      if (l === 0 || reup) { s.gate('RY', 0, a[0]); s.gate('RY', 1, a[1]); }
      s.gate('RY', 0, th[4 * l]); s.gate('RZ', 0, th[4 * l + 1]); s.gate('RY', 1, th[4 * l + 2]); s.gate('RZ', 1, th[4 * l + 3]);
      s.cnot(0, 1);
    }
    return s.expZ(0);
  }

  zMeasured(a, th) {
    const shots = +$('vShots').value;
    const z = this.z(a, th);
    if (!shots) return z;
    return 1 - 2 * shotEstimate((1 - z) / 2, shots);
  }

  evaluate() {
    let loss = 0, correct = 0;
    for (const d of this.data) {
      const p = Math.min(1 - 1e-6, Math.max(1e-6, (1 - this.z(d.a, this.theta)) / 2));
      loss += -(d.y * Math.log(p) + (1 - d.y) * Math.log(1 - p));
      correct += (p > 0.5 ? 1 : 0) === d.y ? 1 : 0;
    }
    return { loss: loss / this.data.length, acc: correct / this.data.length };
  }

  step() {
    if (!this.data) return;
    const P = this.theta.length, g = new Array(P).fill(0);
    for (const d of this.data) {
      const z = this.zMeasured(d.a, this.theta);
      const p = Math.min(1 - 1e-6, Math.max(1e-6, (1 - z) / 2));
      const dLdz = ((p - d.y) / (p * (1 - p))) * -0.5;
      for (let k = 0; k < P; k++) {
        const th = this.theta.slice();
        th[k] += PI / 2; const zp = this.zMeasured(d.a, th);
        th[k] -= PI; const zm = this.zMeasured(d.a, th);
        g[k] += dLdz * (zp - zm) / 2;
      }
    }
    this.runs += this.data.length * (2 * P + 1);
    for (let k = 0; k < P; k++) g[k] /= this.data.length;
    const lr = +$('vLr').value, b1 = 0.9, b2 = 0.999;
    this.t++;
    for (let k = 0; k < P; k++) {
      this.m[k] = b1 * this.m[k] + (1 - b1) * g[k];
      this.v[k] = b2 * this.v[k] + (1 - b2) * g[k] * g[k];
      const mh = this.m[k] / (1 - b1 ** this.t), vh = this.v[k] / (1 - b2 ** this.t);
      this.theta[k] -= lr * mh / (Math.sqrt(vh) + 1e-8);
    }
    this.lastGrad = Math.sqrt(g.reduce((a, b) => a + b * b, 0));
    this.epoch++;
    const ev = this.evaluate();
    this.history.loss.push(ev.loss); this.history.acc.push(ev.acc);
  }

  train() {
    if (!this.data) return;
    const total = +$('vEpochs').value;
    if (this.epoch >= total) this.reset();
    this.running = true; this.badge('TRAINING', 'searching');
    $('vTrain').textContent = '⏸ Pause';
    const tick = () => {
      if (!this.running) return;
      const sp = +$('vSpeed').value, per = sp === 4 ? 3 : 1;
      for (let i = 0; i < per && this.epoch < total; i++) this.step();
      this.render();
      if (this.epoch >= total) { this.finish(); return; }
      if (sp === 1) setTimeout(() => requestAnimationFrame(tick), 380); else if (sp === 2) setTimeout(() => requestAnimationFrame(tick), 120); else requestAnimationFrame(tick);
    };
    tick();
  }

  pause() { this.running = false; $('vTrain').textContent = '▶ Train'; if (this.epoch) this.badge('PAUSED'); }

  async finish() {
    this.running = false; $('vTrain').textContent = '▶ Train';
    const ev = this.evaluate();
    this.badge('TRAINED', 'found');
    const h = this.store.health;
    if (h && h.neo4j && h.autoSave) {
      try {
        await post('/api/runs', { runs: [{ kind: 'vqc', model: 'Variational quantum classifier', dataset: this.dataset,
          props: { layers: this.layers, reupload: $('vReup').checked, learningRate: +$('vLr').value, epochs: this.epoch, shots: +$('vShots').value,
            trainAccuracy: ev.acc, testAccuracy: ev.acc, finalLoss: ev.loss, parameters: this.theta.length, circuitRuns: this.runs } }] });
        $('vSaved').textContent = '✓ Run saved to Neo4j.';
      } catch (e) { $('vSaved').textContent = 'Not saved: ' + e.message; }
    }
    toast(`Training finished: accuracy ${Math.round(ev.acc * 100)}% after ${this.epoch} epochs (${this.runs.toLocaleString()} circuit runs).`);
  }

  render() {
    if (!this.data) return;
    const cv = $('vPlot');
    const { ctx, w, h } = setup(cv, cv.clientWidth);
    const n = 34, vals = new Array(n * n);
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) vals[r * n + c] = (1 - this.z([(c + 0.5) / n * PI, (r + 0.5) / n * PI], this.theta)) / 2;
    heat(ctx, vals, n, 0, 0, w, h, (v) => surfaceColor(v));
    this.data.forEach((d) => {
      const x = (d.a[0] / PI) * w, y = h - (d.a[1] / PI) * h;
      ctx.fillStyle = rgb(d.y ? C1 : C0); ctx.strokeStyle = '#0b1424';
      ctx.beginPath(); ctx.arc(x, y, 4, 0, 7); ctx.fill(); ctx.stroke();
    });
    const last = this.history.acc.length ? this.history.acc[this.history.acc.length - 1] : this.evaluate().acc;
    const lossNow = this.history.loss.length ? this.history.loss[this.history.loss.length - 1] : this.evaluate().loss;
    $('vAcc').textContent = `accuracy ${Math.round(last * 100)}%`;
    $('vEpochTxt').textContent = `epoch ${this.epoch} / ${$('vEpochs').value}`;
    const total = +$('vEpochs').value;
    const pad = (arr) => [...arr, ...Array(Math.max(0, total - arr.length)).fill(null)];
    lineChart($('vLoss'), { series: [{ name: 'loss (cross-entropy)', color: '#f472b6', values: pad(this.history.loss) }], height: 150, yMin: 0 });
    lineChart($('vAccC'), { series: [{ name: 'accuracy', color: '#4ade80', values: pad(this.history.acc) }], height: 130, yMin: 0, yMax: 1 });
    $('vEp').textContent = this.epoch; $('vL').textContent = lossNow.toFixed(3); $('vA').textContent = `${Math.round(last * 100)}%`;
    $('vG').textContent = this.lastGrad === null ? '—' : this.lastGrad.toFixed(3); $('vP').textContent = this.theta.length; $('vRuns').textContent = this.runs.toLocaleString();
    this.renderCircuit();
    this.renderShift();
  }

  renderCircuit() {
    const gates = [], reup = $('vReup').checked;
    for (let l = 0; l < this.layers; l++) {
      if (l === 0 || reup) gates.push({ gate: 'RY', qubits: [0], param: 'x₁', data: true }, { gate: 'RY', qubits: [1], param: 'x₂', data: true });
      gates.push({ gate: 'RY', qubits: [0], param: this.theta[4 * l].toFixed(2), train: true }, { gate: 'RZ', qubits: [0], param: this.theta[4 * l + 1].toFixed(2), train: true },
        { gate: 'RY', qubits: [1], param: this.theta[4 * l + 2].toFixed(2), train: true }, { gate: 'RZ', qubits: [1], param: this.theta[4 * l + 3].toFixed(2), train: true },
        { gate: 'CX', qubits: [0, 1] });
    }
    gates.push({ gate: 'Z', qubits: [0], param: 'measure' });
    $('vCircuit').innerHTML = circuitSVG(gates, 2);
    $('vParams').innerHTML = this.theta.map((t) => { const v = ((t % (2 * PI)) + 2 * PI) % (2 * PI); return `<div title="${t.toFixed(3)}" style="height:${(v / (2 * PI)) * 100}%"></div>`; }).join('');
  }

  renderShift() {
    if (!this.data || !this.theta.length) return;
    const k = this.shiftK % this.theta.length, d = this.data[0];
    const th = this.theta.slice();
    th[k] += PI / 2; const zp = this.z(d.a, th);
    th[k] -= PI; const zm = this.z(d.a, th);
    const eps = 1e-4; th[k] = this.theta[k] + eps; const ze1 = this.z(d.a, th); th[k] = this.theta[k] - eps; const ze2 = this.z(d.a, th);
    const shift = (zp - zm) / 2, fd = (ze1 - ze2) / (2 * eps);
    $('vShift').innerHTML = `<p class="small" style="margin-top:0">Parameter <b>θ${k + 1}</b> = ${this.theta[k].toFixed(3)} (layer ${Math.floor(k / 4) + 1}), first data point:</p>
      <div class="formula">∂⟨Z⟩/∂θ = [ f(θ + π/2) − f(θ − π/2) ] / 2</div>
      <div class="tiles"><div class="tile"><span>f(θ + π/2)</span><b>${zp.toFixed(4)}</b></div><div class="tile"><span>f(θ − π/2)</span><b>${zm.toFixed(4)}</b></div>
        <div class="tile"><span>SHIFT-RULE GRADIENT</span><b>${shift.toFixed(5)}</b></div><div class="tile"><span>FINITE DIFFERENCE</span><b>${fd.toFixed(5)}</b></div></div>
      <p class="small muted">Two runs of the same circuit give the exact derivative, so a real quantum computer can compute its own gradients. The finite difference only approximates it.</p>`;
  }

  barren() {
    const ns = [2, 3, 4, 5, 6, 7, 8], samples = 60, vars = [], ref = [];
    $('vBarrenNote').textContent = 'Running…';
    let i = 0;
    const one = () => {
      const n = ns[i], L = 2 * n, grads = [];
      for (let s = 0; s < samples; s++) {
        const th = Array.from({ length: L * n * 2 }, () => Math.random() * 2 * PI);
        const cost = (t) => {
          const st = new State(n);
          let k = 0;
          for (let l = 0; l < L; l++) { for (let q = 0; q < n; q++) { st.gate('RY', q, t[k++]); st.gate('RZ', q, t[k++]); } for (let q = 0; q < n - 1; q++) st.cz(q, q + 1); }
          const p = st.probs();
          let c = 0; for (let b = 0; b < p.length; b++) { let x = b, par = 0; while (x) { par ^= x & 1; x >>= 1; } c += par ? -p[b] : p[b]; }
          return c;
        };
        const tp = th.slice(); tp[0] += PI / 2; const tm = th.slice(); tm[0] -= PI / 2;
        grads.push((cost(tp) - cost(tm)) / 2);
      }
      const mean = grads.reduce((a, b) => a + b, 0) / samples;
      vars.push(grads.reduce((a, b) => a + (b - mean) ** 2, 0) / samples);
      ref.push(vars[0] * 2 ** -(n - ns[0]));
      lineChart($('vBarrenC'), { series: [{ name: 'Var[∂C/∂θ] measured', color: '#f472b6', values: [...vars, ...Array(ns.length - vars.length).fill(null)], dots: true },
        { name: '∝ 2^−n', color: '#8396b3', values: ref.concat(Array(ns.length - ref.length).fill(null)), dash: [5, 4] }],
      height: 170, log: true, xLabel: 'qubits', xTicks: ns.map((q, j) => [j, String(q)]) });
      i++;
      if (i < ns.length) setTimeout(one, 30);
      else $('vBarrenNote').innerHTML = `Variance fell from ${vars[0].toExponential(1)} (2 qubits) to ${vars[vars.length - 1].toExponential(1)} (8 qubits): about ×${(vars[0] / vars[vars.length - 1]).toFixed(0)} smaller. With hundreds of qubits gradients become too small to estimate from shots: a <b>barren plateau</b>. Remedies: shallow or problem-inspired circuits, local cost functions, smart initialisation.`;
    };
    setTimeout(one, 30);
  }
}
