"""Tests that run without Neo4j. From the backend folder:

    python -m unittest discover -s tests -v

The Cypher runs against your database in the app's "Pre-demo check" (Setup page).
"""
import math
import os
import subprocess
import sys
import unittest

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import config  # noqa: E402
from core import catalog, store  # noqa: E402
from core.scripts import parse_steps  # noqa: E402
from data import knowledge as K  # noqa: E402
from qml import kernel_lab, simulator as sim  # noqa: E402
from qml.datasets import make_dataset  # noqa: E402
from qml.feature_maps import FeatureMap, quantum_kernel  # noqa: E402


class SimulatorTests(unittest.TestCase):
    def test_bell_state(self):
        psi = sim.zero_state(2)
        psi = sim.apply_1q(psi, 2, 0, sim.H)
        psi = sim.apply_cnot(psi, 2, 0, 1)
        np.testing.assert_allclose(sim.probabilities(psi)[0], [0.5, 0, 0, 0.5], atol=1e-12)

    def test_kernel_is_valid(self):
        X = np.random.default_rng(0).uniform(0, math.pi, (12, 2))
        for name in ("angle", "zz", "iqp", "hardware"):
            K_ = quantum_kernel(FeatureMap(name, 2, 2), X)
            np.testing.assert_allclose(np.diag(K_), 1, atol=1e-9)          # k(x, x) = 1
            np.testing.assert_allclose(K_, K_.T, atol=1e-12)              # symmetric
            self.assertGreater(np.linalg.eigvalsh(K_).min(), -1e-9)       # positive semi-definite

    def test_angle_kernel_closed_form(self):
        X = np.array([[0.3, 1.1], [2.0, 0.4]])
        K_ = quantum_kernel(FeatureMap("angle", 2, 1), X)
        expect = np.cos((0.3 - 2.0) / 2) ** 2 * np.cos((1.1 - 0.4) / 2) ** 2
        self.assertAlmostEqual(K_[0, 1], expect, places=10)


class KernelLabTests(unittest.TestCase):
    def test_quantum_beats_classical_on_adhoc(self):
        X, y, _ = make_dataset("adhoc", 120, 0.1, 0)
        r = kernel_lab.train(X.tolist(), y.tolist(), feature_map="zz", scale="none",
                             bounds=[[0, 0], [2 * math.pi, 2 * math.pi]], grid=20)
        self.assertGreaterEqual(r["quantum"]["testAccuracy"], 0.9)
        self.assertLess(r["classical"]["testAccuracy"], 0.75)

    def test_output_shapes(self):
        X, y, _ = make_dataset("moons", 80, 0.1, 0)
        r = kernel_lab.train(X.tolist(), y.tolist(), grid=24)
        for model in ("quantum", "classical"):
            self.assertEqual(len(r[model]["surface"]), 24 * 24)
            self.assertTrue(all(0 <= v <= 1 for v in r[model]["surface"]))
            self.assertTrue(set(r[model]["supportVectors"]) <= set(r["train"]))
        self.assertEqual(len(r["train"]) + len(r["test"]), 80)
        self.assertLessEqual(len(r["quantum"]["kernel"]["matrix"]), 48)

    def test_validation(self):
        for pts, labs in (([[0, 0]] * 4, [0, 0, 0, 1]), ([[0, 0, 0]] * 6, [0, 0, 0, 1, 1, 1]), ([[0, 0]] * 6, [0] * 5)):
            with self.assertRaises(ValueError):
                kernel_lab.train(pts, labs)
        with self.assertRaises(ValueError):
            kernel_lab.train([[i, i] for i in range(6)], [0, 0, 0, 1, 1, 1], feature_map="nope")

    def test_shots_and_noise_change_results(self):
        X, y, _ = make_dataset("circles", 60, 0.1, 0)
        exact = kernel_lab.train(X.tolist(), y.tolist(), grid=16, test_fraction=0)
        noisy = kernel_lab.train(X.tolist(), y.tolist(), grid=16, test_fraction=0, shots=50, noise=0.05)
        self.assertNotEqual(exact["quantum"]["surface"], noisy["quantum"]["surface"])


class KnowledgeTests(unittest.TestCase):
    def test_references(self):
        names = {c[0] for c in K.CONCEPTS}
        practicals = {p[0] for p in K.PRACTICALS}
        self.assertEqual(len(names), len(K.CONCEPTS))
        self.assertTrue(all(c[3] in practicals for c in K.CONCEPTS))
        for a, rel, b in K.RELATIONS:
            self.assertIn(a, names, a)
            self.assertIn(b, names, b)
            self.assertRegex(rel, r"^[A-Z_]+$")
        pages = {p[1] for p in K.PRACTICALS}
        self.assertEqual(pages, {"qubits", "kernel", "vqc", "grover", "qaoa", "experiments"})


class ScriptTests(unittest.TestCase):
    def read(self, name):
        with open(os.path.join(config.NEO4J_SCRIPTS_DIR, name), encoding="utf-8") as fh:
            return fh.read()

    def test_steps_and_comments(self):
        for name in os.listdir(config.NEO4J_SCRIPTS_DIR):
            self.assertTrue(parse_steps(os.path.join(config.NEO4J_SCRIPTS_DIR, name)), name)
            for ln in self.read(name).splitlines():
                if ln.strip().startswith("//"):
                    self.assertNotIn(";", ln, f"{name}: {ln}")

    def test_no_python_values_in_scripts(self):
        text = self.read("02_knowledge_graph.cypher")
        for bad in ("'{", "'[", "None", "True", "False"):
            self.assertNotIn(bad, text)

    def test_queries_file_needs_no_parameters(self):
        code = [ln for ln in self.read("03_queries.cypher").splitlines() if not ln.strip().startswith("//")]
        self.assertFalse([ln for ln in code if "$" in ln])
        self.assertEqual(len(parse_steps(os.path.join(config.NEO4J_SCRIPTS_DIR, "03_queries.cypher"))), len(catalog.QUERIES))

    def test_scripts_up_to_date(self):
        before = {n: self.read(n) for n in os.listdir(config.NEO4J_SCRIPTS_DIR)}
        subprocess.run([sys.executable, os.path.join(config.BASE_DIR, "tools", "generate_cypher.py")], check=True, capture_output=True)
        for n, t in before.items():
            self.assertEqual(t, self.read(n), n)


class StoreTests(unittest.TestCase):
    def test_make_runs(self):
        rows = store.make_runs([{"kind": "vqc", "model": "Variational quantum classifier", "dataset": "xor",
                                 "props": {"layers": 3, "gamma": [0.1, 0.2], "nested": {"a": 1}, "skip": None}}])
        self.assertEqual(rows[0]["props"]["layers"], 3)
        self.assertEqual(rows[0]["props"]["gamma"], [0.1, 0.2])
        self.assertIsInstance(rows[0]["props"]["nested"], str)      # maps are stored as JSON text
        self.assertNotIn("skip", rows[0]["props"])
        with self.assertRaises(ValueError):
            store.make_runs([{"kind": "vqc", "dataset": "xor"}])

    def test_kernel_runs_pair(self):
        X, y, _ = make_dataset("xor", 60, 0.1, 0)
        r = kernel_lab.train(X.tolist(), y.tolist(), grid=16)
        runs = store.kernel_runs(r, "xor")
        self.assertEqual([x["model"] for x in runs], ["Quantum kernel SVM", "RBF SVM"])
        self.assertEqual(runs[0]["featureMap"], "zz")
        model_names = {m[0] for m in K.MODELS}
        self.assertTrue(all(x["model"] in model_names for x in runs))


class AppTests(unittest.TestCase):
    def test_offline_endpoints(self):
        from app import app
        c = app.test_client()
        self.assertEqual(c.get("/api/meta").status_code, 200)
        d = c.post("/api/kernel/dataset", json={"name": "circles", "samples": 60}).get_json()
        self.assertEqual(len(d["points"]), 60)
        r = c.post("/api/kernel/train", json={**{k: d[k] for k in ("bounds", "scale")}, "points": d["points"], "labels": d["labels"],
                                              "save": False, "grid": 16})
        self.assertEqual(r.status_code, 200)
        self.assertEqual(c.post("/api/kernel/train", json={"points": [[0, 0]], "labels": [0]}).status_code, 400)
        self.assertIn("knowledge", c.get("/api/setup/steps").get_json())

    def test_frontend_files(self):
        for f in ("index.html", "vendor/three.module.min.js", "vendor/OrbitControls.js", "js/app.js", "js/qsim.js", "js/bloch.js",
                  "js/qubits.js", "js/kernel.js", "js/vqc.js", "js/grover.js", "js/qaoa.js", "js/experiments.js", "js/setup.js"):
            self.assertTrue(os.path.exists(os.path.join(config.FRONTEND_DIR, f)), f)


if __name__ == "__main__":
    unittest.main()
