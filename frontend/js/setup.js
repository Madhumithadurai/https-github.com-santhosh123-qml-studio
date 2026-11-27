/* Setup: build the Neo4j knowledge graph step by step, see database contents, run the pre-demo check. */
import { $, esc, get, post, toast, busy, cypherBlock, table, ms } from './util.js';

export class Setup {
  constructor(store, hooks) {
    this.store = store; this.hooks = hooks;
    $('suAll').onclick = () => busy($('suAll'), 'Building…', () => this.runAll());
    $('suCheck').onclick = () => busy($('suCheck'), 'Checking…', () => this.check());
    $('suReset').onclick = () => this.reset();
    this.load();
  }

  async load() {
    try { this.steps = await get('/api/setup/steps'); } catch (e) { return; }
    this.flat = [...this.steps.constraints.map((s) => ({ ...s, script: 'constraints' })), ...this.steps.knowledge.map((s) => ({ ...s, script: 'knowledge' }))];
    $('suSteps').innerHTML = this.flat.map((s, i) => `<div class="step" id="sustep-${i}">
      <div class="step-head"><b><span class="n">${s.script === 'constraints' ? '01' : '02'}·${s.number}</span>${esc(s.title)}</b><button class="btn" data-i="${i}">▶</button></div>
      <details><summary>Cypher · ${s.statements.length} statement${s.statements.length > 1 ? 's' : ''}</summary>${cypherBlock(s.cypher.length > 2500 ? s.cypher.slice(0, 2500) + '\n// … (shortened here, the full text runs)' : s.cypher)}</details>
      <div class="res"></div></div>`).join('');
    $('suSteps').querySelectorAll('button[data-i]').forEach((b) => b.onclick = () => busy(b, '…', () => this.run(+b.dataset.i)));
  }

  enter() { this.counts(); }

  async run(i) {
    const s = this.flat[i], box = $('sustep-' + i);
    box.classList.add('running');
    try {
      const d = await post('/api/setup/run', { script: s.script, step: s.number });
      const tot = {};
      d.report.forEach((r) => Object.entries(r.counters).forEach(([k, v]) => { tot[k] = (tot[k] || 0) + v; }));
      const res = box.querySelector('.res');
      res.className = 'res';
      res.textContent = '✓ ' + (Object.entries(tot).map(([k, v]) => `${v} ${k.replace(/_/g, ' ')}`).join(', ') || 'already present (MERGE)') + ` · ${ms(d.report.reduce((a, r) => a + r.ms, 0))}`;
      const last = d.report[d.report.length - 1];
      if (last && last.rows.length && last.columns.includes('label')) res.innerHTML += table(last.columns, last.rows);
      box.classList.add('done');
    } catch (e) {
      box.querySelector('.res').className = 'res bad'; box.querySelector('.res').textContent = '✗ ' + e.message; throw e;
    } finally { box.classList.remove('running'); }
    await this.counts();
  }

  async runAll() {
    for (let i = 0; i < this.flat.length; i++) { await this.run(i); await new Promise((r) => setTimeout(r, 250)); }
    await this.hooks.refreshHealth();
    toast('Knowledge graph built. Every experiment you run is now saved to Neo4j.');
  }

  async counts() {
    try {
      const d = await get('/api/overview');
      $('suCounts').innerHTML = d.connected ? (d.labels.length ? `<div class="duo">${table(['label', 'nodes'], d.labels.map((l) => [l.label, l.count]))}${table(['relationship', 'count'], d.types.map((t) => [t.type, t.count]))}</div>` : 'The database is empty: press “Build knowledge graph”.') : '<span class="bad-text">Neo4j is not connected.</span>';
    } catch (e) { $('suCounts').textContent = e.message; }
  }

  async check() {
    const d = await post('/api/selfcheck');
    $('suCheckOut').innerHTML = `<div class="card"><div class="card-title">PRE-DEMO CHECK <span class="right ${d.passed === d.total ? 'ok-text' : 'bad-text'}">${d.passed} / ${d.total}</span></div>
      <div class="table-wrap" style="max-height:none"><table class="data"><tbody>${d.checks.map((c) => `<tr class="chk-row ${c.ok ? 'ok' : 'bad'}"><td>${esc(c.name)}</td><td class="${c.ok ? 'muted' : 'bad-text'}">${esc(c.detail)}</td></tr>`).join('')}</tbody></table></div>
      <p class="small muted">The browser simulators (qubits, VQC, Grover, QAOA) need no server. They were checked when the page loaded.</p></div>`;
  }

  async reset() {
    if (!confirm('Delete ALL project data from Neo4j (knowledge graph and experiments)?')) return;
    try {
      await post('/api/setup/run', { script: 'reset', step: 'all' });
      document.querySelectorAll('#suSteps .step').forEach((s) => { s.classList.remove('done'); s.querySelector('.res').textContent = ''; });
      await this.counts(); await this.hooks.refreshHealth();
      toast('All data deleted.');
    } catch (e) { toast(e.message, 'error'); }
  }
}
