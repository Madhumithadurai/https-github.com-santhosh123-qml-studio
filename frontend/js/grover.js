/* Grover search: mark items, apply the oracle and the diffusion step by step, and watch amplitude amplification.
   Amplitudes stay real in Grover's algorithm, so a plain array is the exact quantum state. */
import { $, post, toast } from './util.js';
import { bars, lineChart } from './charts.js';
import { sample } from './qsim.js';

export class Grover {
  constructor(store) {
    this.store = store;
    $('gN').oninput = () => this.setN(+$('gN').value);
    $('gOracle').onclick = () => this.oracle();
    $('gDiff').onclick = () => this.diffusion();
    $('gIter').onclick = () => this.iterate();
    $('gAuto').onclick = () => this.auto();
    $('gReset').onclick = () => this.reset();
    $('gMeasure').onclick = () => this.measure();
    $('gSave').onclick = () => this.save();
    new ResizeObserver(() => this.draw()).observe($('gAmp'));
    this.marked = new Set([5]);
    this.setN(4);
  }

  enter() { this.draw(); }

  setN(n) {
    this.n = n; this.N = 1 << n;
    this.marked = new Set([...this.marked].filter((i) => i < this.N));
    if (!this.marked.size) this.marked.add(this.N - 3);
    $('gNOut').textContent = `${n} → ${this.N} items`;
    const cols = this.N <= 16 ? 4 : 8;
    $('gItems').style.gridTemplateColumns = `repeat(${cols}, 1fr)`;
    this.reset();
  }

  renderItems(found = new Set()) {
    $('gItems').innerHTML = Array.from({ length: this.N }, (_, i) => `<div class="item${this.marked.has(i) ? ' marked' : ''}${found.has(i) ? ' found' : ''}" data-i="${i}" title="item ${i} = |${i.toString(2).padStart(this.n, '0')}⟩">${this.N <= 16 ? i.toString(2).padStart(this.n, '0') : i}</div>`).join('');
    $('gItems').querySelectorAll('.item').forEach((el) => el.onclick = () => {
      const i = +el.dataset.i;
      if (this.marked.has(i)) { if (this.marked.size > 1) this.marked.delete(i); } else if (this.marked.size < this.N / 2) this.marked.add(i);
      this.reset();
    });
  }

  get theta() { return Math.asin(Math.sqrt(this.marked.size / this.N)); }
  optimal() { const x = Math.PI / (4 * this.theta) - 0.5; return Math.max(0, Math.round(x)); }

  reset() {
    this.amps = new Array(this.N).fill(1 / Math.sqrt(this.N));
    this.k = 0; this.oracleDone = false; this.trace = [this.success()];
    $('gStage').textContent = 'start: equal superposition (every item has amplitude 1/√N)';
    $('gHist').innerHTML = '';
    this.renderItems();
    this.badge('READY');
    this.draw();
  }

  badge(t, cls = '') { $('gBadge').textContent = t; $('gBadge').className = 'badge ' + cls; }
  success() { let p = 0; this.marked.forEach((i) => { p += this.amps[i] ** 2; }); return p; }
  mean() { return this.amps.reduce((a, b) => a + b, 0) / this.N; }

  tween(target, label, done) {
    const from = this.amps.slice(), t0 = performance.now(), dur = 450;
    const step = (now) => {
      const f = Math.min(1, (now - t0) / dur), e = f < 0.5 ? 2 * f * f : 1 - (-2 * f + 2) ** 2 / 2;
      this.amps = from.map((a, i) => a + (target[i] - a) * e);
      this.draw();
      if (f < 1) requestAnimationFrame(step); else { this.amps = target; this.draw(); if (done) done(); }
    };
    $('gStage').textContent = label;
    requestAnimationFrame(step);
  }

  oracle(done) {
    if (this.oracleDone) { toast('The oracle was just applied: now apply the diffusion.'); return; }
    this.oracleDone = true;
    this.tween(this.amps.map((a, i) => (this.marked.has(i) ? -a : a)), '① oracle: marked amplitudes flipped sign (probabilities unchanged)', done);
  }

  diffusion(done) {
    const m = this.mean();
    const wasOracle = this.oracleDone;
    this.tween(this.amps.map((a) => 2 * m - a), `② diffusion: every amplitude reflected about the mean (${m.toFixed(3)})`, () => {
      if (wasOracle) { this.k++; this.oracleDone = false; this.trace.push(this.success()); }
      this.draw();
      if (done) done();
    });
  }

  iterate(done) { if (this.oracleDone) this.diffusion(done); else this.oracle(() => setTimeout(() => this.diffusion(done), 150)); }

  auto() {
    const target = this.optimal();
    if (this.k >= target) this.reset();
    this.badge('RUNNING', 'searching');
    const go = () => { if (this.k < target) this.iterate(() => setTimeout(go, 200)); else this.badge('OPTIMAL', 'found'); };
    setTimeout(go, 100);
  }

  measure() {
    const probs = this.amps.map((a) => a * a);
    const counts = sample(probs, 100);
    const top = counts.map((c, i) => [i, c]).filter(([, c]) => c).sort((a, b) => b[1] - a[1]).slice(0, 6);
    const hits = top.filter(([i]) => this.marked.has(i)).reduce((a, [, c]) => a + c, 0);
    const foundAll = counts.reduce((a, c, i) => a + (this.marked.has(i) ? c : 0), 0);
    this.renderItems(new Set(top.slice(0, this.marked.size).map(([i]) => i).filter((i) => this.marked.has(i))));
    $('gHist').innerHTML = `<p style="margin:.5rem 0 .2rem"><b>${foundAll}</b> of 100 shots found a marked item (theory ${(this.success() * 100).toFixed(1)}%).</p>` +
      top.map(([i, c]) => `<div class="visit"><span>|${i.toString(2).padStart(this.n, '0')}⟩ = item ${i} ${this.marked.has(i) ? '<span class="tag good">marked</span>' : ''}</span><span>${c}</span></div>`).join('');
    void hits;
  }

  draw() {
    const marked = this.marked;
    bars($('gAmp'), { values: this.amps, signed: true, mean: this.mean(), height: 230,
      colors: this.amps.map((_, i) => (marked.has(i) ? '#facc15' : '#2dd4bf')), labels: this.N <= 32 ? this.amps.map((_, i) => i.toString(2).padStart(this.n, '0')) : null });
    const opt = this.optimal(), K = Math.max(opt * 2 + 2, this.k + 1, 4), th = this.theta;
    const theory = Array.from({ length: K + 1 }, (_, k) => Math.sin((2 * k + 1) * th) ** 2);
    const done = theory.map((_, k) => (k < this.trace.length ? this.trace[k] : null));
    lineChart($('gCurve'), { series: [{ name: 'theory sin²((2k+1)θ)', color: '#8396b3', values: theory, dash: [4, 4] }, { name: 'this run', color: '#facc15', values: done, dots: true }],
      yMin: 0, yMax: 1, height: 200, marker: this.k, xLabel: 'iterations k', xTicks: theory.map((_, k) => [k, String(k)]).filter(([k]) => K <= 12 || k % 2 === 0) });
    const p = this.success();
    $('gP').textContent = `P(marked) = ${(p * 100).toFixed(1)}%`;
    $('gNt').textContent = this.N; $('gMt').textContent = marked.size; $('gK').textContent = this.k; $('gKopt').textContent = opt;
    $('gCalls').textContent = `${opt} oracle calls`;
    $('gClass').textContent = `${((this.N + 1) / (marked.size + 1)).toFixed(1)} checks`;
    if (this.k > opt && p < this.trace[opt]) this.badge('OVER-ROTATED', 'reroute');
    this.drawRotation();
  }

  drawRotation() {
    const th = this.theta, R = 90, cx = 110, cy = 115;
    const P = (a, r = R) => [cx + r * Math.cos(a), cy - r * Math.sin(a)];
    let s = `<svg class="rot-svg" viewBox="0 0 440 230"><line x1="${cx - 10}" y1="${cy}" x2="${cx + R + 20}" y2="${cy}" stroke="#475a7c"/><line x1="${cx}" y1="${cy + 10}" x2="${cx}" y2="${cy - R - 20}" stroke="#475a7c"/>
      <text x="${cx + R + 4}" y="${cy + 16}" fill="#8396b3" font-size="11">|unmarked⟩</text><text x="${cx + 6}" y="${cy - R - 8}" fill="#facc15" font-size="11">|marked⟩</text>
      <path d="M ${cx + R} ${cy} A ${R} ${R} 0 0 0 ${cx} ${cy - R}" fill="none" stroke="#22324d"/>`;
    for (let k = 0; k <= this.k; k++) {
      const a = (2 * k + 1) * th, [x, y] = P(a);
      const cur = k === this.k;
      s += `<line x1="${cx}" y1="${cy}" x2="${x}" y2="${y}" stroke="${cur ? '#2dd4bf' : '#2dd4bf55'}" stroke-width="${cur ? 3 : 1.5}"/>${cur ? `<circle cx="${x}" cy="${y}" r="4" fill="#2dd4bf"/>` : ''}`;
      if (k <= 6) s += `<text x="${x + 5}" y="${y - 3}" fill="${cur ? '#dce6f4' : '#8396b3'}" font-size="10">k=${k}</text>`;
    }
    const [ox, oy] = P(Math.PI / 2, R + 6);
    s += `<text x="232" y="44" fill="#dce6f4" font-size="12">θ = asin(√(M/N)) = ${((th * 180) / Math.PI).toFixed(1)}°</text>
      <text x="232" y="66" fill="#8396b3" font-size="11">start angle θ, +2θ per iteration</text>
      <text x="232" y="86" fill="#8396b3" font-size="11">best when the angle ≈ 90°</text>
      <text x="232" y="110" fill="#facc15" font-size="12">now ${(((2 * this.k + 1) * th * 180) / Math.PI).toFixed(1)}°</text><circle cx="${ox}" cy="${oy}" r="0"/></svg>`;
    $('gRot').innerHTML = s;
  }

  async save() {
    const h = this.store.health;
    if (!h || !h.neo4j) { toast('Neo4j is not connected.', 'error'); return; }
    try {
      await post('/api/runs', { runs: [{ kind: 'grover', model: 'Grover search', dataset: 'grover', props: {
        qubits: this.n, items: this.N, marked: this.marked.size, iterations: this.k, optimalIterations: this.optimal(),
        successProbability: this.success(), classicalExpected: (this.N + 1) / (this.marked.size + 1) } }] });
      toast('Grover run saved to Neo4j.');
    } catch (e) { toast(e.message, 'error'); }
  }
}
