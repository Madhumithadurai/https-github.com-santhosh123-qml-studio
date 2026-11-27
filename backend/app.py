"""QML Studio Live: an interactive Quantum Machine Learning laboratory.

Run:  python app.py      then open http://127.0.0.1:5000
The browser runs the small simulations (Bloch sphere, circuits, VQC training, Grover, QAOA) itself;
this server runs the quantum-kernel experiments with NumPy + scikit-learn and talks to Neo4j.
"""
import math
import re
import time

from flask import Flask, jsonify, request
from werkzeug.exceptions import HTTPException

import config
from core import catalog, store
from core.neo4j_service import Neo4jService
from core.scripts import parse_steps, script_path
from data import knowledge as K
from qml import kernel_lab
from qml.datasets import make_dataset
from qml.feature_maps import MAPS

app = Flask(__name__, static_folder=config.FRONTEND_DIR, static_url_path="")
app.json.sort_keys = False
neo = Neo4jService(config.NEO4J_URI, config.NEO4J_USER, config.NEO4J_PASSWORD, config.NEO4J_DATABASE)
SCRIPTS = {"constraints": "01_constraints.cypher", "knowledge": "02_knowledge_graph.cypher",
           "clear": "98_clear_experiments.cypher", "reset": "99_reset.cypher"}
LAB_DATASETS = {"moons": "Two moons", "circles": "Circles", "xor": "XOR clusters", "spirals": "Spirals", "adhoc": "Ad hoc (quantum-generated)"}


class ApiError(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


def body():
    data = request.get_json(silent=True)
    if data is None:
        return {}
    if not isinstance(data, dict):
        raise ValueError("The request body must be a JSON object.")
    return data


def need_db():
    if not neo.is_available(force=True):
        raise ApiError("Neo4j is not connected. Start the database and check NEO4J_PASSWORD in backend/.env. "
                       f"Details: {neo.last_error}", 503)


def neo_error(exc):
    msg = getattr(exc, "message", None) or str(exc)
    code = getattr(exc, "code", None)
    return msg + (f"  [{code}]" if code else "")


@app.errorhandler(ValueError)
def on_value_error(err):
    return jsonify({"error": str(err)}), 400


@app.errorhandler(ApiError)
def on_api_error(err):
    return jsonify({"error": str(err)}), err.status


@app.errorhandler(Exception)
def on_error(err):
    if isinstance(err, HTTPException):
        return jsonify({"error": err.description}), err.code
    if err.__class__.__module__.startswith("neo4j"):
        return jsonify({"error": "Neo4j: " + neo_error(err)}), 400
    app.logger.exception("Unhandled error")
    return jsonify({"error": f"Internal error: {err}"}), 500


@app.get("/")
def index():
    return app.send_static_file("index.html")


@app.get("/api/health")
def api_health():
    up = neo.is_available(force=True)
    loaded = False
    if up:
        try:
            loaded = neo.scalar_rows("MATCH (c:Concept) RETURN count(c) AS n")[0]["n"] > 0
        except Exception:  # noqa: BLE001
            loaded = False
    return jsonify({"neo4j": up, "neo4jError": None if up else neo.last_error, "neo4jUri": config.NEO4J_URI,
                    "knowledgeLoaded": loaded, "autoSave": config.AUTO_SAVE_RUNS, "allowReset": config.ALLOW_RESET,
                    "allowWrite": config.ALLOW_WRITE_PLAYGROUND})


@app.get("/api/meta")
def api_meta():
    return jsonify({"featureMaps": MAPS, "datasets": LAB_DATASETS, "queries": catalog.QUERIES,
                    "practicals": [{"name": n, "page": p, "about": a} for n, p, a in K.PRACTICALS]})


# ---- quantum kernel lab -------------------------------------------------------------------------
@app.post("/api/kernel/dataset")
def api_dataset():
    p = body()
    name = p.get("name", "moons")
    if name not in LAB_DATASETS:
        raise ValueError("Unknown dataset.")
    X, y, info = make_dataset(name, int(p.get("samples", 120)), float(p.get("noise", 0.15)), int(p.get("seed", 0)))
    if info["scale"] == "none":
        bounds = [[0.0, 0.0], [2 * math.pi, 2 * math.pi]]
    else:
        pad = 0.18 * (X.max(0) - X.min(0))
        bounds = [(X.min(0) - pad).round(3).tolist(), (X.max(0) + pad).round(3).tolist()]
    return jsonify({"points": X.round(4).tolist(), "labels": y.tolist(), "bounds": bounds, "scale": info["scale"], "name": name})


@app.post("/api/kernel/train")
def api_kernel_train():
    p = body()
    res = kernel_lab.train(
        p.get("points") or [], p.get("labels") or [], feature_map=p.get("featureMap", "zz"), reps=int(p.get("reps", 2)),
        alpha=float(p.get("alpha", 1.0)), C=float(p.get("C", 1.0)), shots=int(p.get("shots", 0)),
        noise=float(p.get("noise", 0.0)), test_fraction=float(p.get("testFraction", 0.3)),
        scale=p.get("scale", "minmax"), bounds=p.get("bounds"), grid=int(p.get("grid", 44)), seed=int(p.get("seed", 0)))
    res["saved"] = None
    if p.get("save", config.AUTO_SAVE_RUNS) and neo.is_available():
        try:
            res["saved"] = store.save(neo, store.kernel_runs(res, p.get("dataset") or "custom"))
        except Exception as exc:  # noqa: BLE001 - training still succeeded
            res["saved"] = {"error": neo_error(exc)}
    return jsonify(res)


# ---- experiments (Neo4j) -------------------------------------------------------------------------
@app.post("/api/runs")
def api_save_runs():
    need_db()
    p = body()
    runs = p.get("runs")
    if not isinstance(runs, list) or not runs or len(runs) > 20:
        raise ValueError("Send 1 to 20 runs.")
    return jsonify(store.save(neo, runs))


@app.get("/api/experiments")
def api_experiments():
    need_db()
    board = neo.run(catalog.QUERY_BY_ID["leaderboard"]["cypher"])
    vs = neo.run(catalog.QUERY_BY_ID["quantum_vs_classical"]["cypher"])
    return jsonify({"recent": store.recent(neo), "leaderboard": {"columns": board["columns"], "rows": board["rows"]},
                    "quantumVsClassical": {"columns": vs["columns"], "rows": vs["rows"]}})


@app.post("/api/experiments/clear")
def api_clear():
    need_db()
    if not config.ALLOW_RESET:
        raise ApiError("Deleting is disabled (ALLOW_RESET=false).", 403)
    rows, _ = neo.write_rows(store.CLEAR)
    return jsonify({"deleted": rows[0]["deleted"] if rows else 0})


@app.get("/api/knowledge")
def api_knowledge():
    need_db()
    r = neo.run(store.KNOWLEDGE, max_rows=2000)
    return jsonify({"graph": r["graph"]})


@app.get("/api/concept/<path:name>")
def api_concept(name):
    need_db()
    rows = neo.scalar_rows(store.CONCEPT, {"name": name})
    if not rows or not rows[0]["name"]:
        raise ApiError(f"Unknown concept '{name}'.", 404)
    c = rows[0]
    c["out"] = [x for x in c["out"] if x.get("name")]
    c["in"] = [x for x in c["in"] if x.get("name")]
    return jsonify(c)


# ---- setup --------------------------------------------------------------------------------------
@app.get("/api/setup/steps")
def api_steps():
    return jsonify({k: parse_steps(script_path(config.NEO4J_SCRIPTS_DIR, f)) for k, f in SCRIPTS.items()})


@app.post("/api/setup/run")
def api_run_step():
    need_db()
    p = body()
    script = p.get("script")
    if script not in SCRIPTS:
        raise ValueError("Unknown script.")
    if script in ("reset", "clear") and not config.ALLOW_RESET:
        raise ApiError("Deleting is disabled (ALLOW_RESET=false in backend/.env).", 403)
    steps = parse_steps(script_path(config.NEO4J_SCRIPTS_DIR, SCRIPTS[script]))
    wanted = steps if p.get("step") in (None, "all") else [s for s in steps if s["number"] == int(p["step"])]
    report = []
    for st in wanted:
        for stmt in st["statements"]:
            try:
                r = neo.run(stmt, write=True, max_rows=50)
            except Exception as exc:  # noqa: BLE001
                return jsonify({"error": f"Step {st['number']} failed: {neo_error(exc)}", "report": report}), 400
            report.append({"step": st["number"], "title": st["title"], "counters": r["counters"],
                           "columns": r["columns"], "rows": r["rows"][:20], "ms": r["timing"]["wallMs"]})
    return jsonify({"report": report})


@app.get("/api/overview")
def api_overview():
    if not neo.is_available():
        return jsonify({"connected": False})
    return jsonify({"connected": True,
                    "labels": neo.scalar_rows("MATCH (n) RETURN labels(n)[0] AS label, count(*) AS count ORDER BY count DESC"),
                    "types": neo.scalar_rows("MATCH ()-[r]->() RETURN type(r) AS type, count(*) AS count ORDER BY count DESC")})


WRITE_RE = re.compile(r"\b(CREATE|MERGE|DELETE|DETACH|SET|REMOVE|DROP|FOREACH|LOAD\s+CSV|ALTER|GRANT|REVOKE|DENY)\b", re.I)


def _strip(text):
    text = re.sub(r"/\*.*?\*/", " ", text, flags=re.S)
    text = re.sub(r"//[^\n]*", " ", text)
    return re.sub(r"'(?:[^'\\]|\\.)*'|\"(?:[^\"\\]|\\.)*\"|`[^`]*`", "''", text)


@app.post("/api/cypher")
def api_cypher():
    need_db()
    p = body()
    cypher = str(p.get("cypher") or "").strip().rstrip(";").strip()
    if not cypher:
        raise ValueError("Type a Cypher query.")
    if ";" in _strip(cypher):
        raise ValueError("Run one statement at a time.")
    write = bool(p.get("write")) and config.ALLOW_WRITE_PLAYGROUND
    if WRITE_RE.search(_strip(cypher)) and not write:
        raise ApiError("The console is read-only (set ALLOW_WRITE_PLAYGROUND=true in backend/.env to allow changes).", 403)
    params = p.get("params") or {}
    if not isinstance(params, dict):
        raise ValueError("Parameters must be a JSON object.")
    r = neo.run(cypher, params, write=write, profile=bool(p.get("profile")), max_rows=500)
    r["cypher"] = cypher
    return jsonify(r)


@app.post("/api/selfcheck")
def api_selfcheck():
    checks = []

    def check(name, fn):
        t0 = time.perf_counter()
        try:
            checks.append({"name": name, "ok": True, "detail": fn(), "ms": (time.perf_counter() - t0) * 1000})
        except Exception as exc:  # noqa: BLE001
            checks.append({"name": name, "ok": False, "detail": neo_error(exc), "ms": (time.perf_counter() - t0) * 1000})

    def kernel():
        X, y, _ = make_dataset("adhoc", 60, 0.1, 0)
        r = kernel_lab.train(X.tolist(), y.tolist(), scale="none", bounds=[[0, 0], [2 * math.pi, 2 * math.pi]], grid=20)
        return f"ad hoc data: quantum {r['quantum']['testAccuracy']:.2f}, classical {r['classical']['testAccuracy']:.2f}"

    check("Quantum kernel experiment (NumPy + scikit-learn)", kernel)
    if not neo.is_available(force=True):
        checks.append({"name": "Neo4j connection", "ok": False, "detail": neo.last_error or "offline", "ms": 0})
    else:
        check("Neo4j connection", lambda: f"Connected to {config.NEO4J_URI}")
        check("Constraints", lambda: f"{len(neo.run('SHOW CONSTRAINTS YIELD name RETURN name')['rows'])} constraints")
        def loaded():
            n = neo.scalar_rows("MATCH (c:Concept) RETURN count(c) AS n")[0]["n"]
            if not n:
                raise ValueError("Run script 02 on the Setup page.")
            return f"{n} concepts"
        check("Knowledge graph loaded", loaded)
        check("Knowledge graph view", lambda: f"{len(neo.run(store.KNOWLEDGE, max_rows=2000)['graph']['nodes'])} nodes")
        check("Concept details", lambda: neo.scalar_rows(store.CONCEPT, {"name": "Quantum kernel"})[0]["practical"] or "no practical")
        check("Experiment list", lambda: f"{len(store.recent(neo))} saved runs")
        for q in catalog.QUERIES:
            check(f"Query: {q['title']}", lambda q=q: f"{neo.run(q['cypher'])['rowCount']} rows")
    return jsonify({"checks": checks, "passed": sum(c["ok"] for c in checks), "total": len(checks)})


if __name__ == "__main__":
    up = neo.is_available(force=True)
    print("=" * 64)
    print(" QML Studio Live - interactive Quantum Machine Learning lab")
    print(f" Open:   http://localhost:{config.FLASK_PORT}")
    print(f" Neo4j:  {'connected' if up else 'NOT connected (the simulators still work)'} ({config.NEO4J_URI})")
    if not up:
        print(f"         {neo.last_error}")
    print("=" * 64)
    app.run(host=config.FLASK_HOST, port=config.FLASK_PORT, debug=config.FLASK_DEBUG, threaded=True)
