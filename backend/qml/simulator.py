"""A small, exact statevector quantum simulator written in NumPy.

Why not Qiskit? For 1-10 qubits an exact NumPy simulator is fast, transparent (every gate is
a few lines you can read and explain in a viva) and has no version-compatibility problems.
The unit tests check it against analytic results.

Conventions
* n qubits, basis index k = b_0 b_1 ... b_{n-1} in binary with qubit 0 as the MOST significant bit.
* Batched states have shape (N, 2**n): N independent states, one per data sample.
"""
import math

import numpy as np

SQ2 = 1 / math.sqrt(2)
H = np.array([[SQ2, SQ2], [SQ2, -SQ2]], dtype=complex)
X = np.array([[0, 1], [1, 0]], dtype=complex)
Y = np.array([[0, -1j], [1j, 0]], dtype=complex)
Z = np.array([[1, 0], [0, -1]], dtype=complex)
S = np.diag([1, 1j]).astype(complex)
SDG = np.diag([1, -1j]).astype(complex)
T = np.diag([1, np.exp(1j * math.pi / 4)]).astype(complex)
TDG = np.diag([1, np.exp(-1j * math.pi / 4)]).astype(complex)
I2 = np.eye(2, dtype=complex)


def ry(theta):
    """RY rotation; theta may be a scalar or an array of shape (N,) -> (N, 2, 2)."""
    c, s = np.cos(np.asarray(theta) / 2), np.sin(np.asarray(theta) / 2)
    return np.stack([np.stack([c, -s], -1), np.stack([s, c], -1)], -2).astype(complex)


def rz(theta):
    th = np.asarray(theta)
    e0, e1 = np.exp(-1j * th / 2), np.exp(1j * th / 2)
    zero = np.zeros_like(e0)
    return np.stack([np.stack([e0, zero], -1), np.stack([zero, e1], -1)], -2)


def bit_table(n):
    """B[k, q] = value of qubit q in basis state k (qubit 0 = most significant bit)."""
    k = np.arange(2 ** n)[:, None]
    return ((k >> (n - 1 - np.arange(n))[None, :]) & 1).astype(np.int8)


def zero_state(n, batch=1):
    psi = np.zeros((batch, 2 ** n), dtype=complex)
    psi[:, 0] = 1.0
    return psi


def apply_1q(psi, n, q, U):
    """Apply a 2x2 gate U (shared) or a batch of gates (N, 2, 2) to qubit q."""
    N = psi.shape[0]
    t = psi.reshape(N, 2 ** q, 2, 2 ** (n - q - 1))
    if U.ndim == 2:
        t = np.einsum("ab,ixby->ixay", U, t)
    else:
        t = np.einsum("iab,ixby->ixay", U, t)
    return t.reshape(N, -1)


def apply_cnot(psi, n, control, target):
    N = psi.shape[0]
    arr = psi.reshape((N,) + (2,) * n).copy()
    i0 = [slice(None)] * (n + 1)
    i1 = [slice(None)] * (n + 1)
    i0[control + 1] = i1[control + 1] = 1
    i0[target + 1], i1[target + 1] = 0, 1
    i0, i1 = tuple(i0), tuple(i1)
    tmp = arr[i0].copy()
    arr[i0] = arr[i1]
    arr[i1] = tmp
    return arr.reshape(N, -1)


def apply_gate(psi, n, name, qubits):
    """Apply a named fixed gate (used by circuit search)."""
    if name == "CX":
        return apply_cnot(psi, n, qubits[0], qubits[1])
    return apply_1q(psi, n, qubits[0], FIXED_GATES[name])


FIXED_GATES = {"H": H, "X": X, "Y": Y, "Z": Z, "S": S, "Sdg": SDG, "T": T, "Tdg": TDG}
INVERSE = {"H": "H", "X": "X", "Y": "Y", "Z": "Z", "S": "Sdg", "Sdg": "S", "T": "Tdg", "Tdg": "T", "CX": "CX"}


def probabilities(psi):
    return np.abs(psi) ** 2


def single_qubit_expectations(psi, n):
    """<X_q>, <Y_q>, <Z_q> for every qubit, from reduced density matrices. Shape (N, 3n)."""
    N = psi.shape[0]
    out = np.zeros((N, 3 * n))
    for q in range(n):
        t = psi.reshape(N, 2 ** q, 2, 2 ** (n - q - 1))
        rho = np.einsum("ixay,ixby->iab", t, t.conj())
        out[:, 3 * q] = 2 * rho[:, 0, 1].real
        out[:, 3 * q + 1] = -2 * rho[:, 0, 1].imag
        out[:, 3 * q + 2] = (rho[:, 0, 0] - rho[:, 1, 1]).real
    return out


def zz_expectations(psi, n, pairs):
    """<Z_i Z_j> for the given pairs. Shape (N, len(pairs))."""
    B = bit_table(n)
    p = probabilities(psi)
    sign = 1 - 2 * B.astype(float)          # +1 for |0>, -1 for |1>
    return np.stack([p @ (sign[:, i] * sign[:, j]) for i, j in pairs], axis=1) if pairs else np.zeros((len(p), 0))


def fidelity(a, b):
    """|<a|b>|^2 for single states (1-D arrays)."""
    return float(abs(np.vdot(a, b)) ** 2)


def canonical_key(state, decimals=7):
    """Hashable key for a state up to global phase (used to detect repeated states in search)."""
    idx = int(np.argmax(np.abs(state) > 1e-9))
    phase = state[idx] / abs(state[idx])
    s = state * np.conj(phase)
    r = np.round(np.concatenate([s.real, s.imag]), decimals) + 0.0   # +0.0 removes negative zeros
    return r.tobytes()


def state_to_json(state, n, limit=64):
    """Amplitudes as magnitude/phase for display."""
    out = []
    for k in range(min(len(state), limit)):
        a = state[k]
        out.append({"basis": format(k, f"0{n}b"), "re": float(a.real), "im": float(a.imag),
                    "prob": float(abs(a) ** 2), "phase": float(np.angle(a)) if abs(a) > 1e-9 else 0.0})
    return out
