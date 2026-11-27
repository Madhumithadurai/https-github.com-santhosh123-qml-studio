/* A small exact statevector simulator for the browser (up to ~12 qubits).
   Convention (same as the Python backend): qubit 0 is the LEFT-most (most significant) bit of |q0 q1 ... q(n-1)>. */

export class State {
  constructor(n) { this.n = n; this.dim = 1 << n; this.re = new Float64Array(this.dim); this.im = new Float64Array(this.dim); this.re[0] = 1; }
  clone() { const s = new State(this.n); s.re.set(this.re); s.im.set(this.im); return s; }
  reset() { this.re.fill(0); this.im.fill(0); this.re[0] = 1; return this; }
  bit(q) { return 1 << (this.n - 1 - q); }

  /* U = [[a, b], [c, d]], each entry [re, im] */
  apply1(q, U) {
    const m = this.bit(q), re = this.re, im = this.im;
    const [[ar, ai], [br, bi]] = [U[0][0], U[0][1]], [[cr, ci], [dr, di]] = [U[1][0], U[1][1]];
    for (let k = 0; k < this.dim; k++) {
      if (k & m) continue;
      const j = k | m;
      const xr = re[k], xi = im[k], yr = re[j], yi = im[j];
      re[k] = ar * xr - ai * xi + br * yr - bi * yi; im[k] = ar * xi + ai * xr + br * yi + bi * yr;
      re[j] = cr * xr - ci * xi + dr * yr - di * yi; im[j] = cr * xi + ci * xr + dr * yi + di * yr;
    }
    return this;
  }
  cnot(c, t) {
    const mc = this.bit(c), mt = this.bit(t);
    for (let k = 0; k < this.dim; k++) if ((k & mc) && !(k & mt)) { const j = k | mt; [this.re[k], this.re[j]] = [this.re[j], this.re[k]]; [this.im[k], this.im[j]] = [this.im[j], this.im[k]]; }
    return this;
  }
  cz(c, t) {
    const m = this.bit(c) | this.bit(t);
    for (let k = 0; k < this.dim; k++) if ((k & m) === m) { this.re[k] = -this.re[k]; this.im[k] = -this.im[k]; }
    return this;
  }
  gate(name, q, theta) { return this.apply1(q, GATES[name] ? GATES[name] : ROT[name](theta)); }

  probs() { const p = new Float64Array(this.dim); for (let k = 0; k < this.dim; k++) p[k] = this.re[k] ** 2 + this.im[k] ** 2; return p; }
  expZ(q) { const m = this.bit(q); let z = 0; for (let k = 0; k < this.dim; k++) z += (k & m ? -1 : 1) * (this.re[k] ** 2 + this.im[k] ** 2); return z; }

  /* Bloch vector of qubit q (from its reduced density matrix). Length < 1 means entangled with others. */
  bloch(q) {
    const m = this.bit(q);
    let r01 = 0, i01 = 0, p0 = 0, p1 = 0;
    for (let k = 0; k < this.dim; k++) {
      if (k & m) { p1 += this.re[k] ** 2 + this.im[k] ** 2; continue; }
      const j = k | m;
      p0 += this.re[k] ** 2 + this.im[k] ** 2;
      // rho01 += a_k * conj(a_j)
      r01 += this.re[k] * this.re[j] + this.im[k] * this.im[j];
      i01 += this.im[k] * this.re[j] - this.re[k] * this.im[j];
    }
    return { x: 2 * r01, y: -2 * i01, z: p0 - p1 };
  }

  /* concurrence of a 2-qubit pure state: 0 = product, 1 = maximally entangled */
  concurrence() {
    if (this.n !== 2) return null;
    const mr = (a, b) => [this.re[a] * this.re[b] - this.im[a] * this.im[b], this.re[a] * this.im[b] + this.im[a] * this.re[b]];
    const [x1, y1] = mr(0, 3), [x2, y2] = mr(1, 2);
    return 2 * Math.hypot(x1 - x2, y1 - y2);
  }

  label(k) { return k.toString(2).padStart(this.n, '0'); }
}

const S2 = Math.SQRT1_2;
export const GATES = {
  I: [[[1, 0], [0, 0]], [[0, 0], [1, 0]]],
  H: [[[S2, 0], [S2, 0]], [[S2, 0], [-S2, 0]]],
  X: [[[0, 0], [1, 0]], [[1, 0], [0, 0]]],
  Y: [[[0, 0], [0, -1]], [[0, 1], [0, 0]]],
  Z: [[[1, 0], [0, 0]], [[0, 0], [-1, 0]]],
  S: [[[1, 0], [0, 0]], [[0, 0], [0, 1]]],
  T: [[[1, 0], [0, 0]], [[0, 0], [S2, S2]]],
};
export const ROT = {
  RX: (t) => { const c = Math.cos(t / 2), s = Math.sin(t / 2); return [[[c, 0], [0, -s]], [[0, -s], [c, 0]]]; },
  RY: (t) => { const c = Math.cos(t / 2), s = Math.sin(t / 2); return [[[c, 0], [-s, 0]], [[s, 0], [c, 0]]]; },
  RZ: (t) => { const c = Math.cos(t / 2), s = Math.sin(t / 2); return [[[c, -s], [0, 0]], [[0, 0], [c, s]]]; },
};
/* rotation about an arbitrary unit axis (nx, ny, nz) by angle t: exp(-i t/2 n.sigma) */
export function axisRotation(n, t) {
  const c = Math.cos(t / 2), s = Math.sin(t / 2);
  return [[[c, -s * n[2]], [-s * n[1], -s * n[0]]], [[s * n[1], -s * n[0]], [c, s * n[2]]]];
}
/* each named gate as a Bloch-sphere rotation (equal up to a global phase), used to animate it */
export const GATE_AXIS = {
  X: [[1, 0, 0], Math.PI], Y: [[0, 1, 0], Math.PI], Z: [[0, 0, 1], Math.PI],
  H: [[S2, 0, S2], Math.PI], S: [[0, 0, 1], Math.PI / 2], T: [[0, 0, 1], Math.PI / 4],
};

export function sample(probs, shots, rng = Math.random) {
  const cum = new Float64Array(probs.length);
  let acc = 0;
  probs.forEach((p, i) => { acc += p; cum[i] = acc; });
  const counts = new Array(probs.length).fill(0);
  for (let s = 0; s < shots; s++) {
    const r = rng() * acc;
    let lo = 0, hi = cum.length - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (cum[mid] < r) lo = mid + 1; else hi = mid; }
    counts[lo]++;
  }
  return counts;
}

/* approximate Binomial(n, p) / n (normal approximation, clamped) for shot noise */
export function shotEstimate(p, shots) {
  if (!shots) return p;
  const sd = Math.sqrt(Math.max(p * (1 - p), 1e-9) / shots);
  const u = 1 - Math.random(), v = Math.random();
  return Math.min(1, Math.max(0, p + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)));
}

export const fmtC = (re, im) => {
  const r = Math.abs(re) < 5e-4 ? 0 : re, i = Math.abs(im) < 5e-4 ? 0 : im;
  if (!i) return r.toFixed(3);
  if (!r) return `${i.toFixed(3)}i`;
  return `${r.toFixed(3)} ${i < 0 ? '−' : '+'} ${Math.abs(i).toFixed(3)}i`;
};
