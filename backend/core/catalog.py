"""Report and exploration queries (shown in the Cypher console and written to neo4j/03_queries.cypher).
They take no parameters, so every one runs as it is in Neo4j Browser."""

QUERIES = [
    {"id": "concept_map", "section": "Knowledge graph", "title": "The whole concept map",
     "cypher": "MATCH p = (:Concept)-[]->(:Concept)\nRETURN p"},
    {"id": "kernel_prereqs", "section": "Knowledge graph", "title": "What the quantum kernel builds on (up to 3 steps)",
     "cypher": "MATCH p = (:Concept {name: 'Quantum kernel'})-[*1..3]->(:Concept)\nRETURN p"},
    {"id": "learning_path", "section": "Knowledge graph", "title": "Shortest learning path from Qubit to QAOA",
     "cypher": "MATCH (a:Concept {name: 'Qubit'}), (b:Concept {name: 'QAOA'})\nMATCH p = shortestPath((a)-[*..8]-(b))\nRETURN [n IN nodes(p) | n.name] AS path, length(p) AS steps"},
    {"id": "per_practical", "section": "Knowledge graph", "title": "Concepts demonstrated by each practical",
     "cypher": "MATCH (c:Concept)-[:DEMONSTRATED_IN]->(p:Practical)\nRETURN p.name AS practical, count(c) AS concepts, collect(c.name) AS names\nORDER BY concepts DESC"},
    {"id": "limitations", "section": "Knowledge graph", "title": "What limits what",
     "cypher": "MATCH (a:Concept)-[r:LIMITED_BY|LIMITS]->(b:Concept)\nRETURN a.name AS concept, type(r) AS relation, b.name AS other\nORDER BY concept"},
    {"id": "hubs", "section": "Knowledge graph", "title": "Most connected concepts",
     "cypher": "MATCH (c:Concept)\nOPTIONAL MATCH (c)-[r]-(:Concept)\nRETURN c.name AS concept, c.area AS area, count(r) AS links\nORDER BY links DESC, concept\nLIMIT 10"},
    {"id": "leaderboard", "section": "Experiments", "title": "Leaderboard: best test accuracy per dataset and model",
     "cypher": "MATCH (e:Experiment)-[:USED_MODEL]->(m:Model), (e)-[:ON_DATASET]->(d:Dataset)\nWHERE e.testAccuracy IS NOT NULL\nRETURN d.name AS dataset, m.name AS model, count(e) AS runs,\n       round(max(e.testAccuracy), 3) AS best, round(avg(e.testAccuracy), 3) AS average\nORDER BY dataset, best DESC"},
    {"id": "quantum_vs_classical", "section": "Experiments", "title": "Quantum kernel minus classical RBF, same split",
     "cypher": "MATCH (q:Experiment)-[:USED_MODEL]->(:Model {name: 'Quantum kernel SVM'})\nMATCH (c:Experiment {batchId: q.batchId})-[:USED_MODEL]->(:Model {name: 'RBF SVM'})\nMATCH (q)-[:ON_DATASET]->(d:Dataset)\nWHERE q.testAccuracy IS NOT NULL\nRETURN d.name AS dataset, count(q) AS pairs,\n       round(avg(q.testAccuracy - c.testAccuracy), 3) AS averageDifference,\n       sum(CASE WHEN q.testAccuracy > c.testAccuracy THEN 1 ELSE 0 END) AS quantumWins\nORDER BY averageDifference DESC"},
    {"id": "feature_maps", "section": "Experiments", "title": "Best feature map per dataset",
     "cypher": "MATCH (e:Experiment)-[:WITH_FEATURE_MAP]->(f:FeatureMap), (e)-[:ON_DATASET]->(d:Dataset)\nWHERE e.testAccuracy IS NOT NULL\nRETURN d.name AS dataset, f.name AS featureMap, count(e) AS runs, round(max(e.testAccuracy), 3) AS best\nORDER BY dataset, best DESC"},
    {"id": "vqc_depth", "section": "Experiments", "title": "Variational classifier: accuracy by number of layers",
     "cypher": "MATCH (e:Experiment {kind: 'vqc'})\nRETURN e.layers AS layers, count(e) AS runs, round(avg(e.trainAccuracy), 3) AS averageAccuracy,\n       round(avg(e.finalLoss), 4) AS averageLoss\nORDER BY layers"},
    {"id": "qaoa_ratio", "section": "Experiments", "title": "QAOA approximation ratio by graph size",
     "cypher": "MATCH (e:Experiment {kind: 'qaoa'})\nRETURN e.nodes AS nodes, count(e) AS runs, round(avg(e.approximationRatio), 3) AS averageRatio,\n       round(max(e.approximationRatio), 3) AS best\nORDER BY nodes"},
    {"id": "grover_queries", "section": "Experiments", "title": "Grover: oracle calls versus classical checks",
     "cypher": "MATCH (e:Experiment {kind: 'grover'})\nRETURN e.qubits AS qubits, e.items AS items, e.marked AS marked, e.iterations AS groverCalls,\n       e.classicalExpected AS classicalChecks, round(e.successProbability, 3) AS success\nORDER BY qubits"},
    {"id": "recent", "section": "Experiments", "title": "The 15 most recent runs",
     "cypher": "MATCH (e:Experiment)-[:USED_MODEL]->(m:Model)\nOPTIONAL MATCH (e)-[:ON_DATASET]->(d:Dataset)\nRETURN toString(e.createdAt) AS time, e.kind AS kind, m.name AS model, d.name AS dataset,\n       e.testAccuracy AS testAccuracy\nORDER BY e.createdAt DESC\nLIMIT 15"},
    {"id": "run_graph", "section": "Experiments", "title": "Experiments as a graph (latest 25)",
     "cypher": "MATCH (e:Experiment)\nWITH e ORDER BY e.createdAt DESC LIMIT 25\nMATCH p = (e)-[]->()\nRETURN p"},
]
QUERY_BY_ID = {q["id"]: q for q in QUERIES}
