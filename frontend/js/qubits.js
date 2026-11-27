/* Qubits & circuits: press gates and watch the qubit rotate on the Bloch sphere; measure; build 2-3 qubit
   circuits and watch entanglement shrink the single-qubit arrows. Everything runs in the browser (qsim.js). */
import { $, esc, toast } from './util.js';
import { State, GATES, ROT, GATE_AXIS, axisRotation, sample, fmtC } from './qsim.js';
import { BlochView } from './bloch.js';

const PI = Math.PI;
const ANGLES = [PI / 2, PI, PI / 4, -PI / 2];
const angleTxt = (t) => ({ [PI / 2]: 'π/2', [PI]: 'π', [PI / 4]: 'π/4', [-PI / 2]: '−π/2' }[t] || t.toFixed(2));
const MATRIX = {
  H: '1/√2 [[1, 1], [1, −1]]', X: '[[0, 1], [1, 0]]', Y: '[[0, −i], [i, 0]]', Z: '[[1, 0], [0, −1]]', S: '[[1, 0], [0, i]]', T: '[[1, 0], [0, e^(iπ/4)]]',
  RX: '[[cos θ/2, −i sin θ/2], [−i sin θ/2, cos θ/2]]', RY: '[[cos θ/2, −sin θ/2], [sin θ/2, cos θ/2]]', RZ: '[[e^(−iθ/2), 0], [0, e^(iθ/2)]]',
};

export class Qubits {
  constructor() {
    this.view = new BlochView($('blochHost'));
    this.mode = 'one';
    this.state = new State(1);
    this.history = [];
    this.busy = false;
    this.n = 2; this.cols = 8; this.grid = this.emptyGrid(); this.col = -1; this.pending = null; this.tool = 'H';
    this.bind();
    this.renderOne();
  }

  emptyGrid() { return Array.from({ length: this.n }, () => Array(this.cols).fill(null)); }

  bind() {
    $('qMode').querySelectorAll('button').forEach((b) => b.onclick = () => {
      $('qMode').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
      this.mode = b.dataset.m;
      $('qOnePanel').hidden = this.mode !== 'one'; $('qCircPanel').hidden = this.mode !== 'circuit';
      if (this.mode === 'one') { this.view.setCount(1); this.view.clearTrails(); this.renderOne(); }
      else { this.view.setCount(this.n); this.renderCircuit(); this.showColumn(this.col); }
    });
    $('qGates').querySelectorAll('.gate').forEach((b) => b.onclick = () => this.applyGate(b.dataset.g));
    $('qAngle').oninput = () => { $('qAngleOut').textContent = `${$('qAngle').value}°`; };
    $('qRotate').onclick = () => this.rotate($('qAxis').value, (+$('qAngle').value * PI) / 180);
    $('qReset').onclick = () => { this.state = new State(1); this.history = []; this.view.clearTrails(); this.view.setVector(0, this.state.bloch(0)); this.renderOne(); $('qHist').innerHTML = ''; };
    $('qTrail').onchange = () => { this.view.setTrail(0, $('qTrail').checked); if (!$('qTrail').checked) this.view.clearTrails(); };
    this.view.setTrail(0, true);
    $('qMeasure').onclick = () => this.measure(+$('qShots').value);
    // circuit
    $('qN').querySelectorAll('button').forEach((b) => b.onclick = () => {
      $('qN').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
      this.n = +b.dataset.n; this.grid = this.emptyGrid(); this.col = -1; this.view.setCount(this.n); this.renderCircuit(); this.showColumn(-1);
    });
    $('qPalette').querySelectorAll('.gate').forEach((b) => b.onclick = () => {
      $('qPalette').querySelectorAll('.gate').forEach((x) => x.classList.toggle('on', x === b));
      this.tool = b.dataset.p; this.pending = null; this.renderCircuit();
    });
    $('qPreset').onchange = () => { this.preset($('qPreset').value); $('qPreset').value = ''; };
    $('qPlay').onclick = () => this.play();
    $('qStep').onclick = () => { const last = this.lastCol(); this.showColumn(this.col >= last ? -1 : this.col + 1); };
    $('qClear').onclick = () => { this.grid = this.emptyGrid(); this.col = -1; this.renderCircuit(); this.showColumn(-1); };
    $('qMeasureAll').onclick = () => this.measureAll();
  }

  enter() { this.view.resize(); }

  // ------------------------------------------------------------------ one qubit
  queue(fn) {
    this.q = this.q || [];
    if (this.busy) { this.q.push(fn); return true; }
    return false;
  }

  animate(stepFn, steps, done) {
    this.busy = true;
    let k = 0;
    const tick = () => {
      stepFn(k);
      this.view.setVector(0, this.anim.bloch(0), true);
      if (++k < steps) requestAnimationFrame(tick); else { this.busy = false; done(); const next = this.q && this.q.shift(); if (next) next(); }
    };
    tick();
  }

  applyGate(name) {
    if (this.queue(() => this.applyGate(name))) return;
    const [axis, angle] = GATE_AXIS[name];
    const final = this.state.clone().gate(name, 0);
    this.anim = this.state.clone();
    const steps = Math.max(12, Math.round(Math.abs(angle) / PI * 40));
    const U = axisRotation(axis, angle / steps);
    this.animate(() => this.anim.apply1(0, U), steps, () => { this.state = final; this.history.push(name); this.view.setVector(0, this.state.bloch(0), true); this.renderOne(name); });
  }

  rotate(axis, angle) {
    if (this.queue(() => this.rotate(axis, angle))) return;
    this.anim = this.state.clone();
    const steps = Math.max(10, Math.round(Math.abs(angle) / PI * 40));
    const U = ROT[axis](angle / steps);
    this.animate(() => this.anim.apply1(0, U), steps, () => {
      this.state = this.anim; this.history.push(`${axis}(${Math.round((angle * 180) / PI)}°)`); this.renderOne(axis);
    });
  }

  measure(shots) {
    if (this.queue(() => this.measure(shots))) return;
    const p = this.state.probs();
    const counts = sample(p, shots);
    const max = Math.max(...counts, 1);
    $('qHist').innerHTML = counts.map((c, i) => `<div style="height:${(c / max) * 100}%;background:${i ? 'var(--c1)' : 'var(--c0)'}"><b>${c}</b><span>|${i}⟩</span></div>`).join('');
    if (shots === 1) {
      const out = counts[1] ? 1 : 0;
      this.state = new State(1); if (out) this.state.gate('X', 0);
      this.view.setVector(0, this.state.bloch(0));
      this.history.push(`measure→${out}`);
      $('qMeasureNote').innerHTML = `Result <b>${out}</b>. The superposition collapsed: the qubit is now |${out}⟩ (probability was ${(p[out] * 100).toFixed(1)}%).`;
      this.renderOne();
    } else {
      $('qMeasureNote').innerHTML = `${shots} fresh copies measured: |0⟩ ${counts[0]} times (${((counts[0] / shots) * 100).toFixed(1)}%), theory ${(p[0] * 100).toFixed(1)}%. More shots → closer to the theory.`;
    }
  }

  renderOne(lastGate) {
    const s = this.state, a = [s.re[0], s.im[0]], b = [s.re[1], s.im[1]];
    const p0 = a[0] ** 2 + a[1] ** 2, p1 = 1 - p0;
    const v = s.bloch(0);
    const theta = 2 * Math.acos(Math.min(1, Math.sqrt(p0)));
    const phi = p1 > 1e-9 && p0 > 1e-9 ? Math.atan2(b[1], b[0]) - Math.atan2(a[1], a[0]) : 0;
    const deg = (r) => `${Math.round((((r * 180) / PI) % 360 + 360) % 360)}°`;
    $('qState').innerHTML = `
      <div class="amp"><span>α (|0⟩)</span><div class="track"><div class="fill" style="width:${p0 * 100}%;background:var(--c0)"></div></div><span>${(p0 * 100).toFixed(1)}%</span></div>
      <div class="amp"><span>β (|1⟩)</span><div class="track"><div class="fill" style="width:${p1 * 100}%;background:var(--c1)"></div></div><span>${(p1 * 100).toFixed(1)}%</span></div>
      <div class="formula">|ψ⟩ = (${fmtC(...a)})|0⟩ + (${fmtC(...b)})|1⟩</div>
      <div class="tiles"><div class="tile"><span>θ (POLAR)</span><b>${deg(theta)}</b></div><div class="tile"><span>φ (PHASE)</span><b>${deg(phi)}</b></div>
        <div class="tile wide"><span>BLOCH VECTOR (x, y, z)</span><b style="font-size:.95rem">(${v.x.toFixed(2)}, ${v.y.toFixed(2)}, ${v.z.toFixed(2)})</b></div></div>`;
    const hist = this.history.slice(-14);
    $('qBottom').innerHTML = `<div class="card-title">GATE HISTORY</div>
      <div class="chips">${['|0⟩', ...hist].map((h, i) => `<span class="chip" style="cursor:default${i === hist.length ? ';border-color:var(--teal);color:var(--teal)' : ''}">${esc(h)}</span>`).join('<span class="muted">→</span>')}</div>
      ${lastGate ? `<div class="small muted">Last gate <b style="color:var(--ink)">${lastGate}</b> = ${MATRIX[lastGate]} · ${lastGate === 'H' ? 'creates or removes superposition' : lastGate === 'X' ? 'a bit flip: 180° around x' : lastGate === 'Z' ? 'a phase flip: 180° around z, probabilities unchanged' : ['S', 'T', 'RZ'].includes(lastGate) ? 'changes only the phase: probabilities unchanged' : 'a rotation of the state'}</div>` : '<div class="small muted">Try: H (superposition) → Z (phase flip) → H. The qubit ends in |1⟩: interference.</div>'}`;
  }

  // ------------------------------------------------------------------ circuits
  lastCol() { let last = -1; this.grid.forEach((row) => row.forEach((c, j) => { if (c) last = Math.max(last, j); })); return last; }

  stateAt(col) {
    const s = new State(this.n);
    for (let j = 0; j <= col; j++) {
      for (let q = 0; q < this.n; q++) {
        const c = this.grid[q][j];
        if (!c) continue;
        if (c.g === 'CNOT' && c.role === 'c') s.cnot(q, c.pair);
        else if (c.g === 'CZ' && c.role === 'c') s.cz(q, c.pair);
        else if (GATES[c.g]) s.gate(c.g, q);
        else if (ROT[c.g]) s.gate(c.g, q, c.t);
      }
    }
    return s;
  }

  clickCell(q, j) {
    const g = this.grid;
    const removeAt = (qq, jj) => { const c = g[qq][jj]; if (c && c.pair !== undefined) g[c.pair][jj] = null; g[qq][jj] = null; };
    if (this.tool === 'ERASE') removeAt(q, j);
    else if (this.tool === 'CNOT' || this.tool === 'CZ') {
      if (!this.pending || this.pending.j !== j) { this.pending = { q, j }; this.renderCircuit(); return; }
      if (this.pending.q === q) { this.pending = null; this.renderCircuit(); return; }
      const c = this.pending.q;
      removeAt(c, j); removeAt(q, j);
      g[c][j] = { g: this.tool, role: 'c', pair: q }; g[q][j] = { g: this.tool, role: 't', pair: c };
      this.pending = null;
    } else if (ROT[this.tool]) {
      const cur = g[q][j];
      if (cur && cur.g === this.tool) cur.t = ANGLES[(ANGLES.indexOf(cur.t) + 1) % ANGLES.length];
      else { removeAt(q, j); g[q][j] = { g: this.tool, t: PI / 2 }; }
    } else { removeAt(q, j); g[q][j] = { g: this.tool }; }
    this.renderCircuit();
    this.showColumn(Math.max(this.col, j));
  }

  renderCircuit() {
    if (this.mode !== 'circuit') return;
    let html = '<div class="card-title">CIRCUIT <span class="right muted small">columns run left → right · click a gate cell again to change a rotation angle</span></div><div class="circuit"><table>';
    for (let q = 0; q < this.n; q++) {
      html += `<tr><td class="qlabel">q${q} |0⟩</td>`;
      for (let j = 0; j < this.cols; j++) {
        const c = this.grid[q][j];
        let inner = '';
        if (c) {
          if (c.g === 'CNOT' || c.g === 'CZ') {
            const top = Math.min(q, c.pair), span = Math.abs(q - c.pair);
            if (q === top) inner += `<span class="vline" style="top:50%;height:${span * 40}px"></span>`;
            inner += c.role === 'c' ? '<span class="ctrl"></span>' : c.g === 'CNOT' ? '<span class="targ">+</span>' : '<span class="ctrl"></span>';
          } else if (ROT[c.g]) inner = `<span class="g rot">${c.g}<br>${angleTxt(c.t)}</span>`;
          else inner = `<span class="g">${c.g}</span>`;
        }
        const pend = this.pending && this.pending.q === q && this.pending.j === j ? ' style="outline:2px dashed var(--teal)"' : '';
        html += `<td class="wire cell${j === this.col ? ' col-on' : ''}" data-q="${q}" data-j="${j}"${pend}>${inner}</td>`;
      }
      html += '</tr>';
    }
    html += '</table></div>';
    html += this.pending ? '<p class="small" style="color:var(--teal);margin:.3rem 0 0">Now click the target qubit in the same column.</p>' : '';
    $('qBottom').innerHTML = html;
    $('qBottom').querySelectorAll('td.cell').forEach((td) => td.onclick = () => this.clickCell(+td.dataset.q, +td.dataset.j));
  }

  showColumn(col) {
    this.col = col;
    const s = this.stateAt(col);
    this.cstate = s;
    for (let q = 0; q < this.n; q++) {
      const v = s.bloch(q);
      this.view.setVector(q, v);
      const len = Math.hypot(v.x, v.y, v.z);
      this.view.setTitle(q, `q${q} <span style="color:${len < 0.98 ? '#a78bfa' : '#8396b3'}">|r| = ${len.toFixed(2)}</span>`);
    }
    const p = s.probs();
    $('qAmps').innerHTML = Array.from(p).map((pk, k) => {
      const ph = Math.atan2(s.im[k], s.re[k]);
      const hue = Math.round((((ph * 180) / PI) + 360) % 360);
      return `<div class="amp"><span>|${s.label(k)}⟩</span><div class="track"><div class="fill" style="width:${pk * 100}%;background:hsl(${hue} 80% 60%)"></div></div><span>${fmtC(s.re[k], s.im[k])}</span></div>`;
    }).join('') + '<p class="small muted">Bar = probability · colour = phase of the amplitude</p>';
    let ent, text;
    if (this.n === 2) {
      ent = s.concurrence();
      text = ent > 0.99 ? `Concurrence ${ent.toFixed(2)}: maximally entangled (a Bell state).` : ent > 0.01 ? `Concurrence ${ent.toFixed(2)}: partly entangled.` : 'Concurrence 0: a product state, each qubit has its own pure state.';
    } else {
      const lin = [...Array(this.n).keys()].map((q) => { const v = s.bloch(q); return 1 - (v.x ** 2 + v.y ** 2 + v.z ** 2); });
      ent = lin.reduce((a, b) => a + b, 0) / this.n;
      text = ent > 0.99 ? `Average mixedness ${ent.toFixed(2)}: every qubit is maximally entangled with the rest (GHZ-like).` : ent > 0.01 ? `Average mixedness ${ent.toFixed(2)}: some entanglement.` : 'No entanglement: a product state.';
    }
    $('qEnt').style.width = `${Math.min(1, ent) * 100}%`;
    $('qEntText').textContent = text;
    $('qHistAll').innerHTML = '';
    this.renderCircuit();
    $('qHint').textContent = col < 0 ? 'build a circuit, then press Play' : `after column ${col + 1}`;
  }

  play() {
    const last = this.lastCol();
    if (last < 0) { toast('Add some gates first, or choose a preset.'); return; }
    let j = -1;
    this.showColumn(-1);
    const next = () => { j++; this.showColumn(j); if (j < last) setTimeout(next, 750); };
    setTimeout(next, 400);
  }

  measureAll() {
    const s = this.cstate || this.stateAt(this.col);
    const counts = sample(s.probs(), 1000), max = Math.max(...counts, 1);
    $('qHistAll').innerHTML = counts.map((c, k) => `<div style="height:${(c / max) * 100}%"><b>${c || ''}</b><span>${s.label(k)}</span></div>`).join('');
  }

  preset(name) {
    const P = {
      bell: [[0, 0, 'H'], [0, 1, 'CNOT', 1]], anti: [[0, 0, 'H'], [0, 1, 'CNOT', 1], [1, 2, 'X']],
      ghz: [[0, 0, 'H'], [0, 1, 'CNOT', 1], [1, 2, 'CNOT', 2]], super: [...Array(this.n).keys()].map((q) => [q, 0, 'H']),
      phase: [[1, 0, 'X'], [1, 1, 'H'], [0, 1, 'H'], [0, 2, 'CNOT', 1], [0, 3, 'H']],
    }[name];
    if (!P) return;
    if (name === 'ghz' && this.n !== 3) { $('qN').querySelector('[data-n="3"]').click(); }
    this.grid = this.emptyGrid();
    P.forEach(([q, j, g, t]) => {
      if (g === 'CNOT') { this.grid[q][j] = { g, role: 'c', pair: t }; this.grid[t][j] = { g, role: 't', pair: q }; }
      else this.grid[q][j] = { g };
    });
    this.renderCircuit();
    this.play();
    const msg = { bell: 'Bell state: measure one qubit and you instantly know the other.', ghz: 'GHZ: three qubits that are all 0 or all 1 together.', super: 'Uniform superposition: every basis state equally likely.',
      phase: 'Phase kick-back: the target is in |−⟩, so the CNOT flips the phase of the control. After the final H, q0 reads 1 with certainty.', anti: 'Anti-correlated: the two qubits always disagree.' }[name];
    toast(msg);
  }
}
