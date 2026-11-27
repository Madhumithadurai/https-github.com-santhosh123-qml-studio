/* Bootstrap: tabs, Neo4j status and the pages. */
import { $, get, toast } from './util.js';
import { Qubits } from './qubits.js';
import { KernelLab } from './kernel.js';
import { VQC } from './vqc.js';
import { Grover } from './grover.js';
import { QAOA } from './qaoa.js';
import { Experiments } from './experiments.js';
import { Setup } from './setup.js';

const store = { meta: null, health: null };
const pages = {};
let current = null;

function show(name) {
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('active', b.dataset.page === name));
  document.querySelectorAll('.page').forEach((p) => { p.hidden = p.id !== 'page-' + name; });
  current = name;
  if (pages[name] && pages[name].enter) pages[name].enter();
  history.replaceState(null, '', '#' + name);
}

async function refreshHealth() {
  const pill = $('dbPill');
  try {
    const h = await get('/api/health');
    store.health = h;
    pill.className = 'pill ' + (h.neo4j ? 'up' : 'down');
    pill.textContent = h.neo4j ? (h.knowledgeLoaded ? 'Neo4j connected' : 'Neo4j: graph not built') : 'Neo4j offline';
    pill.title = h.neo4j ? h.neo4jUri : h.neo4jError || '';
  } catch (e) {
    pill.className = 'pill down'; pill.textContent = 'Backend offline'; store.health = null;
  }
}

document.addEventListener('DOMContentLoaded', async () => {
  if (location.protocol === 'file:') $('fileBanner').hidden = false;
  try { store.meta = await get('/api/meta'); } catch (e) { toast(e.message, 'error'); return; }
  await refreshHealth();
  pages.qubits = new Qubits(store);
  pages.kernel = new KernelLab(store);
  pages.vqc = new VQC(store);
  pages.grover = new Grover(store);
  pages.qaoa = new QAOA(store);
  pages.experiments = new Experiments(store, { showPage: show });
  pages.setup = new Setup(store, { refreshHealth });
  window.qml = { pages, store };            // handy in the browser console
  document.querySelectorAll('#tabs button').forEach((b) => b.addEventListener('click', () => show(b.dataset.page)));
  window.addEventListener('hashchange', () => { const h = location.hash.slice(1); if (pages[h]) show(h); });
  setInterval(refreshHealth, 15000);
  const wanted = location.hash.slice(1);
  show(pages[wanted] ? wanted : 'qubits');
  if (store.health && store.health.neo4j && !store.health.knowledgeLoaded) toast('Tip: open Setup and press “Build knowledge graph” so experiments are saved to Neo4j.');
});
