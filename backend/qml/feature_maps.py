"""Quantum feature maps, the quantum (fidelity) kernel and quantum features.

A feature map U(x) encodes a data point x (one feature per qubit) into a quantum state
|phi(x)> = U(x)|0...0>. The quantum kernel is the state overlap
    k(x, x') = |<phi(x)|phi(x')>|^2,
which a quantum computer estimates by running U(x')^dagger U(x) and counting how often
all qubits read 0. Here the states are simulated exactly.

Maps
* angle    : RY(x_q) on every qubit. A product state, so the kernel is a product of
             cos^2((x_q - x'_q)/2) terms: easy to compute classically (baseline).
* zz       : Havlicek et al. (Nature 2019) ZZ feature map. Each repetition is a Hadamard
             layer followed by phases exp(i 2 phi_S(x) Z_S) with phi_i = x_i and
             phi_ij = (pi - x_i)(pi - x_j) on entangled pairs.
* iqp      : Same structure with phi_ij = x_i x_j (IQP-style embedding).
* hardware : "hardware-efficient" layers of RY(x) RZ(x) followed by a CNOT ladder.

alpha is a bandwidth (scale) factor applied to x. Tuning it avoids exponential
concentration of kernel values (Shaydulin & Wild, 2022).
"""
import math

import numpy as np

from . import simulator as sim

MAPS = {
    "angle": "Angle encoding (product state)",
    "zz": "ZZ feature map (Havlicek et al.)",
    "iqp": "IQP embedding",
    "hardware": "Hardware-efficient (RY-RZ + CNOT)",
}
ENTANGLEMENT = ("linear", "circular", "full")


def pairs_for(n, entanglement):
    if n < 2:
        return []
    if entanglement == "full":
        return [(i, j) for i in range(n) for j in range(i + 1, n)]
    pairs = [(i, i + 1) for i in range(n - 1)]
    if entanglement == "circular" and n > 2:
        pairs.append((n - 1, 0))
    return pairs


class FeatureMap:
    def __init__(self, name="zz", n_qubits=2, reps=2, entanglement="linear", alpha=1.0):
        if name not in MAPS:
            raise ValueError(f"Unknown feature map '{name}'. Choose one of: {', '.join(MAPS)}.")
        if entanglement not in ENTANGLEMENT:
            raise ValueError(f"entanglement must be one of {ENTANGLEMENT}.")
        if not 1 <= n_qubits <= 10:
            raise ValueError("The simulator supports 1 to 10 qubits (one per feature).")
        self.name, self.n, self.reps = name, int(n_qubits), max(1, int(reps))
        self.entanglement, self.alpha = entanglement, float(alpha)
        self.pairs = pairs_for(self.n, entanglement)
        self._B = sim.bit_table(self.n)

    # ---- states -----------------------------------------------------------------
    def states(self, X):
        X = np.asarray(X, dtype=float) * self.alpha
        if X.shape[1] != self.n:
            raise ValueError(f"Data has {X.shape[1]} features but the map has {self.n} qubits.")
        N, n = X.shape[0], self.n
        psi = sim.zero_state(n, N)
        if self.name == "angle":
            for q in range(n):
                psi = sim.apply_1q(psi, n, q, sim.ry(X[:, q]))
            return psi
        if self.name in ("zz", "iqp"):
            B = self._B.astype(float)
            phase = 2 * X @ B.T                                   # sum_i 2 x_i b_i
            for i, j in self.pairs:
                xor = (self._B[:, i] ^ self._B[:, j]).astype(float)
                if self.name == "zz":
                    phi = (math.pi - X[:, i]) * (math.pi - X[:, j])
                else:
                    phi = X[:, i] * X[:, j]
                phase = phase + 2 * phi[:, None] * xor[None, :]
            diag = np.exp(1j * phase)
            for _ in range(self.reps):
                for q in range(n):
                    psi = sim.apply_1q(psi, n, q, sim.H)
                psi = psi * diag
            return psi
        # hardware-efficient
        for _ in range(self.reps):
            for q in range(n):
                psi = sim.apply_1q(psi, n, q, sim.ry(X[:, q]))
                psi = sim.apply_1q(psi, n, q, sim.rz(X[:, q]))
            for i, j in self.pairs:
                psi = sim.apply_cnot(psi, n, i, j)
        return psi

    # ---- circuit description (for drawing and gate counts) ---------------------------
    def circuit(self):
        g = []
        n = self.n
        a = "" if self.alpha == 1 else f"{self.alpha:g}·"
        if self.name == "angle":
            return [{"gate": "RY", "qubits": [q], "param": f"{a}x{q}"} for q in range(n)]
        for _ in range(self.reps):
            if self.name in ("zz", "iqp"):
                g += [{"gate": "H", "qubits": [q]} for q in range(n)]
                g += [{"gate": "P", "qubits": [q], "param": f"2{a}x{q}"} for q in range(n)]
                for i, j in self.pairs:
                    p = f"2(π−x{i})(π−x{j})" if self.name == "zz" else f"2·x{i}x{j}"
                    g += [{"gate": "CX", "qubits": [i, j]}, {"gate": "P", "qubits": [j], "param": p},
                          {"gate": "CX", "qubits": [i, j]}]
            else:
                for q in range(n):
                    g += [{"gate": "RY", "qubits": [q], "param": f"{a}x{q}"},
                          {"gate": "RZ", "qubits": [q], "param": f"{a}x{q}"}]
                g += [{"gate": "CX", "qubits": [i, j]} for i, j in self.pairs]
        return g

    def gate_counts(self):
        c = self.circuit()
        two = sum(1 for x in c if len(x["qubits"]) == 2)
        return {"total": len(c), "twoQubit": two, "singleQubit": len(c) - two, "depthEstimate": self._depth(c)}

    def _depth(self, circuit):
        layer = [0] * self.n
        for gate in circuit:
            d = max(layer[q] for q in gate["qubits"]) + 1
            for q in gate["qubits"]:
                layer[q] = d
        return max(layer) if layer else 0

    def describe(self):
        return {"name": self.name, "label": MAPS[self.name], "qubits": self.n, "reps": self.reps,
                "entanglement": self.entanglement, "alpha": self.alpha, "pairs": self.pairs,
                "gates": self.gate_counts(), "circuit": self.circuit()}


def quantum_kernel(fmap, XA, XB=None, shots=0, noise=0.0, rng=None):
    """Fidelity kernel matrix. shots > 0 adds sampling noise, noise > 0 adds depolarizing noise.

    Depolarizing model (simplified, global): every gate of U(x')^dagger U(x) succeeds with
    probability (1 - noise); a fully depolarized state gives overlap 1/2^n.
    """
    A = fmap.states(XA)
    Bs = A if XB is None else fmap.states(XB)
    K = np.abs(A.conj() @ Bs.T) ** 2
    if noise > 0:
        lam = (1 - noise) ** (2 * fmap.gate_counts()["total"])
        K = lam * K + (1 - lam) / 2 ** fmap.n
    if shots and shots > 0:
        rng = rng or np.random.default_rng(0)
        K = rng.binomial(int(shots), np.clip(K, 0, 1)) / float(shots)
        if XB is None:
            np.fill_diagonal(K, 1.0)                              # k(x, x) = 1 exactly
    return K


def quantum_features(fmap, X):
    """Measured quantities usable by classical models: <X>, <Y>, <Z> per qubit, <ZZ> per pair."""
    psi = fmap.states(X)
    single = sim.single_qubit_expectations(psi, fmap.n)
    pairs = fmap.pairs or ([(0, 1)] if fmap.n > 1 else [])
    return np.hstack([single, sim.zz_expectations(psi, fmap.n, pairs)])


def kernel_alignment(K, y):
    """Centered kernel-target alignment (Cortes et al. 2012), in [-1, 1]. Higher is better."""
    y = np.where(np.asarray(y) > 0, 1.0, -1.0)
    n = len(y)
    Hc = np.eye(n) - np.ones((n, n)) / n
    Kc = Hc @ K @ Hc
    Y = np.outer(y, y)
    Yc = Hc @ Y @ Hc
    denom = np.linalg.norm(Kc) * np.linalg.norm(Yc)
    return float((Kc * Yc).sum() / denom) if denom > 1e-12 else 0.0
