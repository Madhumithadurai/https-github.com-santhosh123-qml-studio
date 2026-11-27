# QML Studio Live: Interactive Quantum Machine Learning Laboratory

**Topic:** Quantum Machine Learning (artificial intelligence and machine learning algorithms).

QML Studio Live is a browser laboratory with an exact quantum simulator. You rotate qubits, entangle
them, train quantum classifiers, run Grover's search and QAOA optimisation, and watch every result
change live. Neo4j stores a knowledge graph of the concepts and every experiment you run.

| Layer | Technology |
|---|---|
| Frontend | HTML, CSS, JavaScript (ES modules), **Three.js 0.160** for the 3D Bloch spheres (bundled, works offline), canvas charts |
| Backend | Python 3, Flask, NumPy (exact statevector simulator), scikit-learn (SVM) |
| Database | Neo4j 5.x, plain Cypher (no plugins) |

Neo4j is optional for the simulators. Without it, every practical still works, but runs are not saved.

---

## 1. The practicals

| Page | What you do | What it shows |
|---|---|---|
| ⚛️ **Qubits & circuits** | Press H, X, Y, Z, S, T or a rotation; measure 1–1000 shots; build 2–3 qubit circuits (presets: Bell, GHZ, phase kick-back) | Superposition, phase, measurement and collapse, interference, entanglement (arrows shrink inside the spheres, concurrence meter) |
| 🎯 **Quantum kernel** | Click to add points, pick a feature map (angle, ZZ, IQP, hardware-efficient), slide repetitions, bandwidth, shots, noise | Quantum-kernel SVM vs classical RBF SVM side by side: decision boundaries, support vectors, kernel matrix, circuit. On the *ad hoc* dataset the quantum kernel scores about 100% while RBF stays near 50% |
| 🧠 **Variational classifier** | Choose layers, data re-uploading, learning rate, shot noise; press Train | Live decision boundary and loss curves, parameter-shift gradients (checked against finite differences), the barren-plateau experiment |
| 🔍 **Grover search** | Mark items, apply oracle and diffusion step by step | Amplitude amplification, the success curve sin²((2k+1)θ), over-rotation, √N vs N/2 checks |
| 🕸️ **QAOA optimiser** | Draw a graph, click the energy landscape, optimise (p = 1–3), sample | Max-Cut, the (γ, β) landscape, the optimiser's path, approximation ratio, probability of the best cut |
| 📚 **Experiments** | Read the leaderboard, click concepts, run Cypher | Saved runs per model and dataset, quantum-vs-classical difference, the concept knowledge graph |
| 🧱 **Setup** | Build the knowledge graph, run the pre-demo check | Neo4j scripts step by step |

---

## 2. Install
1. **Python 3.10–3.12**: https://www.python.org/downloads/ (Windows: tick **Add python.exe to PATH**).
2. **Neo4j 5.x**: Neo4j Desktop is easiest (https://neo4j.com/download/). Create a local instance with a
   password (for example `qml12345`) and press **Start**.
3. **Browser:** Chrome or Edge (WebGL enabled).

## 3. Run
**Easiest (Windows):** double-click `start_windows.bat`. It creates a virtual environment, installs the
packages and opens `.env` in Notepad. Set `NEO4J_PASSWORD`, save, then run it again.

**By hand (Command Prompt):**
```
cd /d <folder>\qml-studio\backend
python -m venv .venv
.venv\Scripts\activate
python -m pip install -r requirements.txt
copy .env.example .env
notepad .env                 (set NEO4J_PASSWORD, save)
python app.py
```
Linux/macOS: `source .venv/bin/activate` and `cp .env.example .env`.

Open **http://127.0.0.1:5000**. Then:
1. Go to **🧱 Setup** and press **▶ Build knowledge graph**. Alternatively, run
   `neo4j/01_constraints.cypher` and `neo4j/02_knowledge_graph.cypher` in Neo4j Browser.
2. Press **🩺 Pre-demo check**. Every line should be green.

`neo4j/03_queries.cypher` contains all the report queries with no parameters, ready for Neo4j Browser.

If you see `No module named 'flask'`, the packages are not installed in the Python you are running.
Activate `.venv` (the prompt shows `(.venv)`) and run the `pip install` line again.

---

## 4. Ten-minute demonstration
1. **Qubits:** press H (the arrow swings to the equator), then Z, then H again (the arrow ends at |1⟩:
   interference). Measure 100 shots. In circuit mode choose **Bell state**: both arrows shrink to dots
   and the concurrence reads 1.00.
2. **Quantum kernel:** choose **Ad hoc**, press **Train both**. Quantum is about 100%, classical about 50%.
   Switch the map to **Angle** (no entanglement) and the advantage disappears. Raise α to 2 and the
   kernel matrix turns diagonal, which leads to overfitting.
3. **Variational classifier:** train on **XOR** with 3 layers (about 90%). Then try 1 layer (about 50%):
   depth matters. Open the parameter-shift panel. Run the barren-plateau experiment.
4. **Grover:** with 4 qubits, step through oracle and diffusion and watch the marked bar grow. *Run
   optimal* gives 3 iterations and 96%. One more iteration over-rotates and the probability drops.
5. **QAOA:** optimise a random graph. The white path climbs the landscape. Sample 200 shots; green bars
   are optimal cuts. Try p = 2.
6. **Experiments:** the leaderboard and the quantum-vs-classical bars come from Neo4j. Click
   *Quantum kernel* in the graph and open its practical.

---

## 5. How it is built
* `backend/qml/simulator.py`: exact NumPy statevector simulator (batched).
* `backend/qml/feature_maps.py`: angle, ZZ (Havlicek et al. 2019), IQP and hardware-efficient maps; the
  fidelity kernel |⟨φ(x)|φ(x′)⟩|² with optional shot noise and depolarising noise; kernel-target alignment.
* `backend/qml/kernel_lab.py`: trains the quantum-kernel SVM and the RBF SVM and returns the decision grids.
* `backend/core/store.py`: saves runs as `(:Experiment)-[:USED_MODEL]->(:Model)`, `-[:ON_DATASET]->`,
  `-[:WITH_FEATURE_MAP]->`.
* `backend/data/knowledge.py`: 27 concepts, 36 relationships and 6 practicals, written to
  `neo4j/02_knowledge_graph.cypher` by `tools/generate_cypher.py`.
* `frontend/js/qsim.js`: the same simulator in JavaScript, used for qubits, the VQC, Grover and QAOA so
  they animate instantly.
* `frontend/js/bloch.js` (Three.js spheres), `qubits.js`, `kernel.js`, `vqc.js`, `grover.js`, `qaoa.js`,
  `experiments.js` and `setup.js`.

**Verified behaviour:**
* Grover with 16 items reaches 96.1% after 3 iterations (theory 96.1%).
* QAOA p = 1 on a 6-ring gives an approximation ratio of exactly 0.75 (Farhi et al.).
* The parameter-shift gradient equals the finite-difference gradient.
* 16 automated tests: `python -m unittest discover -s tests -v` (from `backend`).

## 6. Neo4j model
```
(:Concept {name, area, summary})-[:BUILDS_ON|USES|LIMITED_BY|...]->(:Concept)
(:Concept)-[:DEMONSTRATED_IN]->(:Practical {name, page})
(:Experiment {runId, batchId, kind, createdAt, trainAccuracy, testAccuracy, ...})
   -[:USED_MODEL]->(:Model) -[:ON_DATASET]->(:Dataset) -[:WITH_FEATURE_MAP]->(:FeatureMap)
(:FeatureMap)-[:INSTANCE_OF]->(:Concept {name: 'Feature map'})
```
The quantum and classical runs from one training share a `batchId`, so Cypher can compare them on the
same split.

## 7. Settings (`backend/.env`)
| Setting | Meaning |
|---|---|
| `NEO4J_URI`, `NEO4J_USER`, `NEO4J_PASSWORD`, `NEO4J_DATABASE` | Database connection |
| `AUTO_SAVE_RUNS=true` | Save runs when you press Train, after VQC training and after QAOA optimisation |
| `FLASK_HOST=0.0.0.0` | Let others on the network open `http://<your-IP>:5000` |
| `ALLOW_WRITE_PLAYGROUND=false` | Read-only Cypher console |
| `ALLOW_RESET=true` | Allow the delete buttons |

## 8. Troubleshooting
| Problem | Fix |
|---|---|
| `No module named 'flask'` | Activate `.venv` and run `python -m pip install -r requirements.txt` |
| Badge says *Neo4j offline* | Start the database and check the password in `.env`. The simulators still work. |
| Badge says *graph not built* | Setup → Build knowledge graph |
| Black 3D area | Enable hardware acceleration / WebGL in the browser |
| Nothing loads when opening `index.html` directly | Open http://127.0.0.1:5000 instead (ES modules need the server) |
| A red line in the pre-demo check | Send the exact message shown |

## 9. Limitations
* Simulated, not real, quantum hardware: exact up to about 12 qubits in the browser and 10 on the server.
* The noise model is a simple global depolarising channel; real devices have richer noise.
* Small 2-feature datasets, chosen so boundaries can be drawn. A quantum advantage is shown only on the
  *ad hoc* dataset, which was built for it; on ordinary data, classical kernels are as good or better.
  That is an honest finding to report.
