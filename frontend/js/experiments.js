/* Experiments: leaderboard and quantum-vs-classical comparison from Neo4j, the concept knowledge graph,
   recent runs and a Cypher console with the project's report queries. */
import { $, esc, get, post, toast, busy, table, ms } from './util.js';
import { Graph2D } from './graph2d.js';

export class Experiments {
  constructor(store, { showPage }) {
    this.store = store; this.showPage = showPage;
    this.kg = new Graph2D($('exGraph'), { empty: 'Build the knowledge graph on the Setup page.' });
    this.con = new Graph2D($('conGraph'), { empty: 'Return nodes, relationships or paths to see a graph.' });
    $('exRefresh').onclick = () => this.load();
    $('exClear').onclick = () => this.clear();
    $('conRun').onclick = () => busy($('conRun'), 'Running…', () => this.run());
    $('conText').addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); $('conRun').click(); } });
    $('exGraph').addEventListener('click', (e) => { const t = e.target.closest('.g2-node'); if (t) this.concept(t.querySelector('title').textContent.split(': ').slice(1).join(': ')); });
    this.library();
  }

  enter() { this.load(); }

  library() {
    let html = '', sec = null;
    this.store.meta.queries.forEach((q) => {
      if (q.section !== sec) { sec = q.section; html += `<h5>${esc(sec.toUpperCase())}</h5>`; }
      html += `<button data-id="${q.id}">${esc(q.title)}</button>`;
    });
    $('conLib').innerHTML = html;
    $('conLib').querySelectorAll('button').forEach((b) => b.onclick = () => {
      $('conLib').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
      $('conText').value = this.store.meta.queries.find((q) => q.id === b.dataset.id).cypher;
      $('conRun').click();
    });
    $('conText').value = this.store.meta.queries[0].cypher;
  }

  async load() {
    if (!this.store.health || !this.store.health.neo4j) {
      $('exBoard').innerHTML = '<p class="muted">Neo4j is offline. Start it to see saved experiments.</p>';
      return;
    }
    try {
      const d = await get('/api/experiments');
      $('exBoard').innerHTML = table(d.leaderboard.columns, d.leaderboard.rows, 'No experiments yet: train a model on the Quantum kernel or Variational classifier page.');
      $('exVs').innerHTML = d.quantumVsClassical.rows.length ? d.quantumVsClassical.rows.map((r) => {
        const diff = r[2];
        const width = Math.min(50, Math.abs(diff) * 100);
        return `<div class="amp" style="grid-template-columns:7rem minmax(0,1fr) 6rem"><span>${esc(r[0])}</span>
          <div class="track" style="position:relative"><div style="position:absolute;left:50%;top:0;bottom:0;width:1px;background:#475a7c"></div>
          <div class="fill" style="position:absolute;top:0;height:100%;${diff >= 0 ? `left:50%;width:${width}%;background:var(--teal)` : `right:50%;width:${width}%;background:var(--c1)`}"></div></div>
          <span>${diff >= 0 ? '+' : ''}${(diff * 100).toFixed(1)} pts</span></div>`;
      }).join('') + '<p class="small muted">Average test-accuracy difference over paired runs (same points, same split). Teal = quantum kernel better, orange = RBF better.</p>'
        : '<p class="muted small">Train both models on the Quantum kernel page to compare them here.</p>';
      $('exRecent').innerHTML = table(['time', 'kind', 'model', 'dataset', 'feature map', 'test accuracy', 'details'],
        d.recent.slice(0, 25).map((r) => [String(r.createdAt || '').slice(0, 19).replace('T', ' '), r.kind, r.model, r.dataset, r.featureMap || '',
          r.testAccuracy ?? r.approximationRatio ?? r.successProbability ?? null,
          r.kind === 'vqc' ? `${r.layers} layers, loss ${(+r.finalLoss).toFixed(3)}` : r.kind === 'qaoa' ? `${r.nodes} nodes, p=${r.depth}, ratio ${(+r.approximationRatio).toFixed(3)}` : r.kind === 'grover' ? `${r.items} items, ${r.iterations} iterations` : r.reps ? `reps ${r.reps}, α ${r.alpha}, shots ${r.shots || 'exact'}` : '']), 'No runs yet.');
      const k = await get('/api/knowledge');
      this.kg.setData(k.graph);
    } catch (e) { toast(e.message, 'error'); }
  }

  async concept(name) {
    if (!name) return;
    try {
      const c = await get('/api/concept/' + encodeURIComponent(name));
      const links = (arr, dir) => arr.map((x) => `<span class="tag">${dir === 'out' ? `${esc(x.rel)} → ${esc(x.name)}` : `${esc(x.name)} → ${esc(x.rel)}`}</span>`).join('');
      $('exConcept').innerHTML = `<div class="concept-area">${esc(c.area)}</div><b style="font-size:1rem">${esc(c.name)}</b><p style="margin:.3rem 0">${esc(c.summary)}</p>
        <div>${links(c.out, 'out')}${links(c.in, 'in')}</div>
        ${c.page ? `<div class="btns"><button class="btn primary" id="exGo">Open practical: ${esc(c.practical)}</button></div>` : ''}`;
      if (c.page) $('exGo').onclick = () => this.showPage(c.page);
    } catch (e) { /* a Practical node was clicked */ }
  }

  async clear() {
    if (!confirm('Delete all saved experiments from Neo4j? The knowledge graph stays.')) return;
    try { const d = await post('/api/experiments/clear'); toast(`Deleted ${d.deleted} experiments.`); this.load(); } catch (e) { toast(e.message, 'error'); }
  }

  async run() {
    const d = await post('/api/cypher', { cypher: $('conText').value, profile: $('conProfile').checked });
    $('conMeta').textContent = `${d.rowCount} row${d.rowCount === 1 ? '' : 's'} · ${ms(d.timing.wallMs)}${d.dbHits != null ? ` · ${d.dbHits} db hits` : ''}`;
    $('conTable').innerHTML = table(d.columns, d.rows);
    this.con.setData(d.graph);
  }
}
