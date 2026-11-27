"""Knowledge graph of the project: Quantum Machine Learning concepts, how they relate, and which practical
page demonstrates each one. neo4j/02_knowledge_graph.cypher is generated from this file."""

PRACTICALS = [
    ("Qubits & circuits", "qubits", "Bloch sphere, gates, measurement and entanglement"),
    ("Quantum kernel lab", "kernel", "Quantum-kernel SVM versus classical RBF SVM"),
    ("Variational classifier", "vqc", "Training a parameterised circuit with the parameter-shift rule"),
    ("Grover search", "grover", "Quadratic speed-up for unstructured search"),
    ("QAOA optimiser", "qaoa", "Approximate optimisation of Max-Cut"),
    ("Experiments", "experiments", "Experiment leaderboard and knowledge graph in Neo4j"),
]

# name, area, one-line summary, practical page
CONCEPTS = [
    ("Qubit", "Foundations", "A two-level quantum system: a|0> + b|1> with |a|^2 + |b|^2 = 1.", "Qubits & circuits"),
    ("Superposition", "Foundations", "A qubit can be in a weighted combination of 0 and 1 until it is measured.", "Qubits & circuits"),
    ("Bloch sphere", "Foundations", "Every single-qubit pure state is a point on a unit sphere, and gates are rotations.", "Qubits & circuits"),
    ("Quantum gate", "Foundations", "A unitary operation on qubits, such as H, X, RY(theta) or CNOT.", "Qubits & circuits"),
    ("Measurement", "Foundations", "Reading a qubit gives 0 or 1 with probabilities |a|^2 and |b|^2 and collapses the state.", "Qubits & circuits"),
    ("Entanglement", "Foundations", "Joint states such as (|00> + |11>)/sqrt2 that cannot be described qubit by qubit.", "Qubits & circuits"),
    ("Interference", "Foundations", "Amplitudes add with signs, so wrong answers can cancel and right ones grow.", "Grover search"),
    ("Shot noise", "Hardware", "Probabilities are estimated from a finite number of repeated measurements.", "Quantum kernel lab"),
    ("Decoherence", "Hardware", "Noise from the environment destroys quantum information, modelled here as depolarising noise.", "Quantum kernel lab"),
    ("Feature map", "Quantum ML", "A circuit U(x) that encodes a classical data point x into a quantum state.", "Quantum kernel lab"),
    ("Quantum kernel", "Quantum ML", "Similarity of two data points as the overlap |<phi(x)|phi(x')>|^2 of their encoded states.", "Quantum kernel lab"),
    ("Support vector machine", "Machine learning", "Finds the maximum-margin boundary between two classes using only a kernel.", "Quantum kernel lab"),
    ("Kernel trick", "Machine learning", "Learning in a high-dimensional feature space using only pairwise similarities.", "Quantum kernel lab"),
    ("Variational circuit", "Quantum ML", "A circuit with trainable rotation angles, optimised by a classical computer.", "Variational classifier"),
    ("Parameter-shift rule", "Quantum ML", "Exact gradient of a rotation angle from two circuit runs shifted by +-pi/2.", "Variational classifier"),
    ("Gradient descent", "Machine learning", "Move the parameters against the gradient of the loss, step by step (here Adam).", "Variational classifier"),
    ("Barren plateau", "Quantum ML", "Gradients of random deep circuits vanish exponentially with the number of qubits.", "Variational classifier"),
    ("Hybrid quantum-classical loop", "Quantum ML", "The quantum circuit evaluates, the classical optimiser updates, repeat.", "Variational classifier"),
    ("Grover search", "Quantum algorithms", "Finds a marked item among N in about (pi/4) sqrt(N) oracle calls.", "Grover search"),
    ("Oracle", "Quantum algorithms", "A black-box circuit that flips the sign of the marked items' amplitudes.", "Grover search"),
    ("Amplitude amplification", "Quantum algorithms", "Oracle plus inversion about the mean repeatedly grows the marked amplitudes.", "Grover search"),
    ("Classical search", "Artificial intelligence", "Unstructured search must check items one by one: about N/2 checks on average.", "Grover search"),
    ("QAOA", "Quantum algorithms", "Quantum Approximate Optimisation Algorithm: alternating cost and mixer layers with angles gamma and beta.", "QAOA optimiser"),
    ("Max-Cut", "Artificial intelligence", "Split a graph's nodes into two groups to cut as many edges as possible (NP-hard).", "QAOA optimiser"),
    ("Combinatorial optimisation", "Artificial intelligence", "Choosing the best of exponentially many discrete configurations.", "QAOA optimiser"),
    ("Approximation ratio", "Artificial intelligence", "Expected cut found divided by the best possible cut.", "QAOA optimiser"),
    ("Graph database", "Data", "Neo4j stores experiments, models, datasets and these concepts as connected nodes.", "Experiments"),
]

# (from, relationship, to)
RELATIONS = [
    ("Superposition", "BUILDS_ON", "Qubit"), ("Bloch sphere", "VISUALISES", "Qubit"), ("Quantum gate", "ACTS_ON", "Qubit"),
    ("Measurement", "BUILDS_ON", "Superposition"), ("Entanglement", "BUILDS_ON", "Superposition"),
    ("Entanglement", "CREATED_BY", "Quantum gate"), ("Interference", "BUILDS_ON", "Superposition"),
    ("Shot noise", "COMES_FROM", "Measurement"), ("Decoherence", "LIMITS", "Entanglement"),
    ("Feature map", "BUILT_FROM", "Quantum gate"), ("Feature map", "USES", "Entanglement"),
    ("Quantum kernel", "BUILT_FROM", "Feature map"), ("Quantum kernel", "ESTIMATED_BY", "Measurement"),
    ("Quantum kernel", "LIMITED_BY", "Shot noise"), ("Quantum kernel", "LIMITED_BY", "Decoherence"),
    ("Support vector machine", "USES", "Kernel trick"), ("Quantum kernel", "PLUGS_INTO", "Support vector machine"),
    ("Kernel trick", "GENERALISED_BY", "Quantum kernel"),
    ("Variational circuit", "BUILT_FROM", "Quantum gate"), ("Variational circuit", "STARTS_WITH", "Feature map"),
    ("Parameter-shift rule", "DIFFERENTIATES", "Variational circuit"), ("Gradient descent", "USES", "Parameter-shift rule"),
    ("Hybrid quantum-classical loop", "COMBINES", "Variational circuit"), ("Hybrid quantum-classical loop", "COMBINES", "Gradient descent"),
    ("Variational circuit", "LIMITED_BY", "Barren plateau"), ("Barren plateau", "LIMITS", "Gradient descent"),
    ("Grover search", "USES", "Oracle"), ("Grover search", "USES", "Amplitude amplification"),
    ("Amplitude amplification", "BUILDS_ON", "Interference"), ("Grover search", "SPEEDS_UP", "Classical search"),
    ("QAOA", "IS_A", "Variational circuit"), ("QAOA", "SOLVES", "Max-Cut"), ("Max-Cut", "IS_A", "Combinatorial optimisation"),
    ("QAOA", "MEASURED_BY", "Approximation ratio"), ("QAOA", "USES", "Hybrid quantum-classical loop"),
    ("Graph database", "STORES", "Quantum kernel"),
]

MODELS = [
    ("Quantum kernel SVM", "Quantum kernel methods"), ("RBF SVM", "Classical kernel methods"),
    ("Variational quantum classifier", "Variational quantum algorithms"), ("Grover search", "Quantum search"),
    ("Classical linear search", "Classical search"), ("QAOA", "Variational quantum algorithms"),
    ("Brute-force Max-Cut", "Exact classical optimisation"),
]

FEATURE_MAPS = [
    ("angle", "Angle encoding: RY(x) on each qubit, no entanglement (a classical baseline)"),
    ("zz", "ZZ feature map (Havlicek et al., Nature 2019): Hadamards, phases and ZZ entangling terms"),
    ("iqp", "IQP embedding: like ZZ with x_i x_j products"),
    ("hardware", "Hardware-efficient: RY, RZ layers and a CNOT ladder"),
]

DATASETS = [
    ("moons", "Two interleaving half circles"), ("circles", "A ring around a disc"), ("xor", "Four clusters, opposite corners share a class"),
    ("spirals", "Two interleaved spirals"), ("adhoc", "Labels generated by a quantum circuit (Havlicek et al. 2019)"),
    ("custom", "Points drawn by hand on the canvas"), ("grover", "Grover search problems"), ("maxcut", "Max-Cut graphs"),
]
