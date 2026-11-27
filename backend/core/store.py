"""Experiments in Neo4j: save runs, read the leaderboard and the knowledge graph."""
import json
import uuid

SAVE = """UNWIND $runs AS run
MERGE (d:Dataset {name: run.dataset})
MERGE (m:Model {name: run.model})
CREATE (e:Experiment {runId: run.runId, batchId: run.batchId, kind: run.kind, createdAt: datetime()})
SET e += run.props
CREATE (e)-[:ON_DATASET]->(d)
CREATE (e)-[:USED_MODEL]->(m)
WITH e, run
OPTIONAL MATCH (f:FeatureMap {name: run.featureMap})
FOREACH (_ IN CASE WHEN f IS NULL THEN [] ELSE [1] END | CREATE (e)-[:WITH_FEATURE_MAP]->(f))
RETURN count(e) AS saved"""

LIST = """MATCH (e:Experiment)-[:USED_MODEL]->(m:Model)
OPTIONAL MATCH (e)-[:ON_DATASET]->(d:Dataset)
OPTIONAL MATCH (e)-[:WITH_FEATURE_MAP]->(f:FeatureMap)
RETURN e.runId AS runId, e.batchId AS batchId, e.kind AS kind, toString(e.createdAt) AS createdAt,
       m.name AS model, d.name AS dataset, f.name AS featureMap, properties(e) AS props
ORDER BY e.createdAt DESC
LIMIT $limit"""

KNOWLEDGE = """MATCH (c:Concept)
OPTIONAL MATCH (c)-[r]->(x)
WHERE x:Concept OR x:Practical
RETURN c, r, x"""

CONCEPT = """MATCH (c:Concept {name: $name})
OPTIONAL MATCH (c)-[:DEMONSTRATED_IN]->(p:Practical)
OPTIONAL MATCH (c)-[r]->(o:Concept)
OPTIONAL MATCH (i:Concept)-[r2]->(c)
RETURN c.name AS name, c.area AS area, c.summary AS summary, p.name AS practical, p.page AS page,
       collect(DISTINCT {rel: type(r), name: o.name}) AS out, collect(DISTINCT {rel: type(r2), name: i.name}) AS in"""

CLEAR = "MATCH (e:Experiment) DETACH DELETE e RETURN count(*) AS deleted"


def _primitive(props):
    out = {}
    for k, v in (props or {}).items():
        if v is None:
            continue
        if isinstance(v, bool) or isinstance(v, (int, float, str)):
            out[k] = v
        elif isinstance(v, (list, tuple)) and all(isinstance(x, (int, float, str, bool)) for x in v):
            out[k] = list(v)
        else:
            out[k] = json.dumps(v)
    return out


def make_runs(items):
    """items: [{kind, model, dataset, featureMap?, props}] -> rows for SAVE, one batchId for the call."""
    batch = uuid.uuid4().hex[:12]
    rows = []
    for it in items:
        for key in ("kind", "model", "dataset"):
            if not it.get(key) or not isinstance(it[key], str):
                raise ValueError(f"Each run needs a '{key}'.")
        rows.append({"runId": uuid.uuid4().hex[:12], "batchId": batch, "kind": it["kind"], "model": it["model"],
                     "dataset": it["dataset"], "featureMap": it.get("featureMap") or "", "props": _primitive(it.get("props"))})
    return rows


def save(neo, items):
    rows = make_runs(items)
    out, _ = neo.write_rows(SAVE, {"runs": rows})
    return {"saved": out[0]["saved"] if out else 0, "batchId": rows[0]["batchId"] if rows else None}


def recent(neo, limit=60):
    rows = neo.scalar_rows(LIST, {"limit": int(limit)})
    for r in rows:
        p = r.pop("props") or {}
        r.update({k: v for k, v in p.items() if k not in ("runId", "batchId", "kind", "createdAt")})
    return rows


def kernel_runs(result, dataset, batch_props=None):
    """Two runs (quantum + classical) from one kernel-lab result."""
    s = result["settings"]
    common = {"points": s["points"], "testFraction": s["testFraction"], "C": s["C"], **(batch_props or {})}
    q, c = result["quantum"], result["classical"]
    return [
        {"kind": "kernel", "model": "Quantum kernel SVM", "dataset": dataset, "featureMap": s["featureMap"],
         "props": {**common, "trainAccuracy": q["trainAccuracy"], "testAccuracy": q["testAccuracy"], "reps": s["reps"],
                   "alpha": s["alpha"], "shots": s["shots"], "noise": s["noise"], "alignment": q["alignment"],
                   "supportVectors": len(q["supportVectors"]), "ms": q["ms"]}},
        {"kind": "kernel", "model": "RBF SVM", "dataset": dataset,
         "props": {**common, "trainAccuracy": c["trainAccuracy"], "testAccuracy": c["testAccuracy"],
                   "supportVectors": len(c["supportVectors"]), "ms": c["ms"]}},
    ]
