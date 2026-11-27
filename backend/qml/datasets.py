"""Datasets for the classifier experiments.

Labels are 0/1. Each feature becomes one qubit, so datasets have 2 to 8 features.

* moons, circles, xor, spirals : classic 2-D benchmarks (non-linear boundaries)
* iris                         : Iris versicolor vs virginica, PCA to 2 components
* breast_cancer                : Wisconsin breast cancer, PCA to 2-8 components
* adhoc                        : the "ad hoc" dataset of Havlicek et al. (2019). Labels come
                                 from a quantum circuit, so a quantum kernel built from the same
                                 feature map should separate it while classical kernels struggle.
"""
import math

import numpy as np
from sklearn import datasets as skd
from sklearn.decomposition import PCA
from sklearn.preprocessing import StandardScaler

from .feature_maps import FeatureMap

DATASETS = {
    "moons": {"label": "Two moons", "features": [2]},
    "circles": {"label": "Concentric circles", "features": [2]},
    "xor": {"label": "XOR (four clusters)", "features": [2]},
    "spirals": {"label": "Two spirals", "features": [2]},
    "iris": {"label": "Iris (versicolor vs virginica)", "features": [2]},
    "breast_cancer": {"label": "Breast cancer (PCA)", "features": [2, 3, 4, 5, 6, 7, 8]},
    "adhoc": {"label": "Ad hoc quantum dataset (Havlicek 2019)", "features": [2]},
}


def _haar_unitary(dim, rng):
    z = (rng.normal(size=(dim, dim)) + 1j * rng.normal(size=(dim, dim))) / math.sqrt(2)
    q, r = np.linalg.qr(z)
    d = np.diag(r)
    return q * (d / np.abs(d))


def adhoc(n_samples, gap=0.3, seed=0):
    """Points x in [0, 2pi)^2 labelled by the sign of <phi(x)| V^dag (Z x Z) V |phi(x)>.

    phi is the 2-repetition ZZ feature map; V is a fixed random unitary. Points with
    |value| < gap are discarded, which leaves a margin between the classes.
    """
    rng = np.random.default_rng(seed)
    fmap = FeatureMap("zz", 2, reps=2, entanglement="linear", alpha=1.0)
    V = _haar_unitary(4, rng)
    ZZ = np.diag([1.0, -1.0, -1.0, 1.0])
    O = V.conj().T @ ZZ @ V
    want = n_samples // 2
    xs, ys = {0: [], 1: []}, None
    while min(len(xs[0]), len(xs[1])) < want:
        cand = rng.uniform(0, 2 * math.pi, size=(2000, 2))
        psi = fmap.states(cand)
        val = np.einsum("ij,jk,ik->i", psi.conj(), O, psi).real
        for x, v in zip(cand, val):
            if v > gap and len(xs[1]) < want:
                xs[1].append(x)
            elif v < -gap and len(xs[0]) < want:
                xs[0].append(x)
    X = np.vstack([xs[0], xs[1]])
    ys = np.array([0] * want + [1] * want)
    perm = rng.permutation(len(ys))
    return X[perm], ys[perm]


def spirals(n, noise, rng):
    m = n // 2
    t = np.sqrt(rng.uniform(0, 1, m)) * 3 * math.pi
    a = np.c_[t * np.cos(t), t * np.sin(t)] / (3 * math.pi)
    b = -a
    X = np.vstack([a, b]) + rng.normal(0, noise * 0.5 + 0.02, (2 * m, 2))
    return X, np.array([0] * m + [1] * m)


def make_dataset(name, n_samples=200, noise=0.15, seed=0, n_features=2):
    """Return (X, y, info). info['scale'] tells the pipeline how to map X into rotation angles."""
    if name not in DATASETS:
        raise ValueError(f"Unknown dataset '{name}'. Choose one of: {', '.join(DATASETS)}.")
    n_samples = int(min(max(n_samples, 40), 600))
    rng = np.random.default_rng(seed)
    scale = "minmax"
    if name == "moons":
        X, y = skd.make_moons(n_samples, noise=noise, random_state=seed)
    elif name == "circles":
        X, y = skd.make_circles(n_samples, noise=noise * 0.5, factor=0.5, random_state=seed)
    elif name == "xor":
        centers = np.array([[-1, -1], [1, 1], [-1, 1], [1, -1]])
        lab = np.array([0, 0, 1, 1])
        idx = rng.integers(0, 4, n_samples)
        X = centers[idx] + rng.normal(0, 0.25 + noise, (n_samples, 2))
        y = lab[idx]
    elif name == "spirals":
        X, y = spirals(n_samples, noise, rng)
    elif name == "iris":
        d = skd.load_iris()
        mask = d.target > 0
        X = PCA(2, random_state=seed).fit_transform(StandardScaler().fit_transform(d.data[mask]))
        y = (d.target[mask] == 2).astype(int)
    elif name == "breast_cancer":
        d = skd.load_breast_cancer()
        k = int(min(max(n_features, 2), 8))
        X = PCA(k, random_state=seed).fit_transform(StandardScaler().fit_transform(d.data))
        y = d.target.astype(int)
    else:
        X, y = adhoc(n_samples, gap=0.3, seed=seed)
        scale = "none"          # already in [0, 2pi); rescaling would change the labels
    info = {"name": name, "label": DATASETS[name]["label"], "samples": int(len(y)), "features": int(X.shape[1]),
            "positiveRate": float(np.mean(y)), "scale": scale}
    return np.asarray(X, dtype=float), np.asarray(y, dtype=int), info

