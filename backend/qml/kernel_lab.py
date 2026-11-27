"""Quantum Kernel Lab: train a quantum-kernel SVM and a classical RBF SVM on the same 2-D points
and return everything the browser draws (decision surfaces, support vectors, kernel matrix, circuit).

Pipeline
1. Points are rescaled from the plot window [lo, hi] to rotation angles [0, pi] (or kept as they are for
   the ad hoc dataset, which already lives in [0, 2pi)). Scaling uses the window, not the data, so the
   grid and the points always share one mapping.
2. Quantum model: |phi(x)> = U(x)|00>, kernel k(x, x') = |<phi(x)|phi(x')>|^2 (exact simulation, or
   estimated from a finite number of shots, optionally with depolarising noise), SVM with that kernel.
3. Classical model: SVM with the RBF kernel exp(-gamma |x - x'|^2) on standardised coordinates.
"""
import math
import time

import numpy as np
from sklearn.model_selection import train_test_split
from sklearn.preprocessing import StandardScaler
from sklearn.svm import SVC

from .feature_maps import MAPS, FeatureMap, kernel_alignment, quantum_kernel


def _to_angles(X, lo, hi, scale):
    if scale == "none":
        return np.asarray(X, dtype=float)
    lo, hi = np.asarray(lo, dtype=float), np.asarray(hi, dtype=float)
    return (np.asarray(X, dtype=float) - lo) / np.maximum(hi - lo, 1e-9) * math.pi


def _squash(d):
    return 1 / (1 + np.exp(-2.5 * np.asarray(d)))


def _kernel_view(K, y, limit=48):
    order = np.argsort(y, kind="stable")
    if len(order) > limit:
        idx = np.linspace(0, len(order) - 1, limit).astype(int)
        order = order[idx]
    return {"matrix": np.round(K[np.ix_(order, order)], 3).tolist(), "labels": np.asarray(y)[order].astype(int).tolist()}


def validate(points, labels):
    X = np.asarray(points, dtype=float)
    y = np.asarray(labels, dtype=int)
    if X.ndim != 2 or X.shape[1] != 2 or len(X) != len(y):
        raise ValueError("Send points as [[x, y], ...] with one label (0 or 1) per point.")
    if len(X) > 600:
        raise ValueError("At most 600 points.")
    counts = [int((y == c).sum()) for c in (0, 1)]
    if min(counts) < 3:
        raise ValueError(f"Each class needs at least 3 points (now {counts[0]} and {counts[1]}).")
    if not np.all(np.isfinite(X)):
        raise ValueError("Points must be finite numbers.")
    return X, y


def train(points, labels, *, feature_map="zz", reps=2, alpha=1.0, C=1.0, shots=0, noise=0.0,
          test_fraction=0.3, scale="minmax", bounds=None, grid=44, seed=0):
    X, y = validate(points, labels)
    if feature_map not in MAPS:
        raise ValueError(f"Unknown feature map. Choose one of {', '.join(MAPS)}.")
    reps, grid = int(min(max(reps, 1), 4)), int(min(max(grid, 16), 70))
    alpha, C = float(min(max(alpha, 0.05), 4.0)), float(min(max(C, 0.01), 100.0))
    shots, noise = int(min(max(shots, 0), 20000)), float(min(max(noise, 0.0), 0.2))
    if bounds is None:
        pad = 0.15 * (X.max(0) - X.min(0) + 1e-9)
        bounds = [(X.min(0) - pad).tolist(), (X.max(0) + pad).tolist()]
    lo, hi = np.asarray(bounds[0], dtype=float), np.asarray(bounds[1], dtype=float)

    idx = np.arange(len(y))
    if test_fraction and 0 < test_fraction < 0.9 and len(y) >= 12:
        tr, te = train_test_split(idx, test_size=test_fraction, stratify=y, random_state=seed)
    else:
        tr, te = idx, np.array([], dtype=int)

    gx, gy = np.linspace(lo[0], hi[0], grid), np.linspace(lo[1], hi[1], grid)
    G = np.array([[a, b] for b in gy for a in gx])          # row-major, y outer
    rng = np.random.default_rng(seed)
    out = {"bounds": [lo.tolist(), hi.tolist()], "grid": grid, "train": tr.tolist(), "test": te.tolist()}

    # ---- quantum kernel SVM
    t0 = time.perf_counter()
    fmap = FeatureMap(feature_map, 2, reps, "linear", alpha)
    A = _to_angles(X, lo, hi, scale)
    A_g = _to_angles(G, lo, hi, scale)
    K_tr = quantum_kernel(fmap, A[tr], shots=shots, noise=noise, rng=rng)
    q = SVC(kernel="precomputed", C=C).fit(K_tr, y[tr])
    q_train_acc = float((q.predict(K_tr) == y[tr]).mean())
    q_test_acc = float((q.predict(quantum_kernel(fmap, A[te], A[tr], shots=shots, noise=noise, rng=rng)) == y[te]).mean()) if len(te) else None
    q_grid = q.decision_function(quantum_kernel(fmap, A_g, A[tr], shots=shots, noise=noise, rng=rng))
    q_ms = (time.perf_counter() - t0) * 1000
    states = fmap.states(A[tr])
    out["quantum"] = {
        "trainAccuracy": q_train_acc, "testAccuracy": q_test_acc, "ms": q_ms,
        "surface": np.round(_squash(q_grid), 3).tolist(),
        "supportVectors": tr[q.support_].tolist(),
        "alignment": kernel_alignment(K_tr, y[tr]),
        "kernel": _kernel_view(K_tr, y[tr]),
        "offDiagonalMean": float((K_tr.sum() - np.trace(K_tr)) / max(1, K_tr.size - len(K_tr))),
        "circuit": fmap.describe(),
        "stateDim": int(states.shape[1]),
    }

    # ---- classical RBF SVM
    t0 = time.perf_counter()
    sc = StandardScaler().fit(X[tr])
    c = SVC(kernel="rbf", gamma="scale", C=C).fit(sc.transform(X[tr]), y[tr])
    out["classical"] = {
        "trainAccuracy": float(c.score(sc.transform(X[tr]), y[tr])),
        "testAccuracy": float(c.score(sc.transform(X[te]), y[te])) if len(te) else None,
        "ms": (time.perf_counter() - t0) * 1000,
        "surface": np.round(_squash(c.decision_function(sc.transform(G))), 3).tolist(),
        "supportVectors": tr[c.support_].tolist(),
    }
    out["settings"] = {"featureMap": feature_map, "reps": reps, "alpha": alpha, "C": C, "shots": shots,
                       "noise": noise, "testFraction": test_fraction if len(te) else 0, "points": int(len(y))}
    return out
