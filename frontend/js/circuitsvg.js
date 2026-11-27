/* Draw a gate list as a compact circuit diagram (SVG). gates: [{gate, qubits:[q] | [c, t], param?}] */
import { esc } from './util.js';

export function circuitSVG(gates, n, { maxCols = 40 } = {}) {
  const layer = Array(n).fill(0), placed = [];
  gates.forEach((g) => {
    const qs = g.qubits.length === 2 ? [Math.min(...g.qubits), Math.max(...g.qubits)] : g.qubits;
    const span = g.qubits.length === 2 ? Array.from({ length: qs[1] - qs[0] + 1 }, (_, i) => qs[0] + i) : qs;
    const col = Math.max(...span.map((q) => layer[q]));
    span.forEach((q) => { layer[q] = col + 1; });
    placed.push({ ...g, col });
  });
  const cols = Math.min(maxCols, Math.max(1, ...layer));
  const W = 46, H = 40, X0 = 38, Y0 = 22;
  const width = X0 + cols * W + 16, height = Y0 + (n - 1) * H + 26;
  let s = `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="ui-monospace, monospace">`;
  for (let q = 0; q < n; q++) {
    s += `<text x="4" y="${Y0 + q * H + 4}" fill="#8396b3" font-size="11">q${q}</text><line x1="${X0 - 8}" x2="${width - 8}" y1="${Y0 + q * H}" y2="${Y0 + q * H}" stroke="#475a7c" stroke-width="1.4"/>`;
  }
  placed.filter((g) => g.col < cols).forEach((g) => {
    const x = X0 + g.col * W + W / 2;
    if (g.qubits.length === 2) {
      const [c, t] = g.qubits, yc = Y0 + c * H, yt = Y0 + t * H;
      s += `<line x1="${x}" x2="${x}" y1="${yc}" y2="${yt}" stroke="#60a5fa" stroke-width="2"/><circle cx="${x}" cy="${yc}" r="4.5" fill="#60a5fa"/>`;
      s += g.gate === 'CZ' ? `<circle cx="${x}" cy="${yt}" r="4.5" fill="#60a5fa"/>` : `<circle cx="${x}" cy="${yt}" r="9" fill="#070d18" stroke="#60a5fa" stroke-width="2"/><line x1="${x - 9}" x2="${x + 9}" y1="${yt}" y2="${yt}" stroke="#60a5fa" stroke-width="2"/><line x1="${x}" x2="${x}" y1="${yt - 9}" y2="${yt + 9}" stroke="#60a5fa" stroke-width="2"/>`;
    } else {
      const y = Y0 + g.qubits[0] * H, data = g.data, train = g.train;
      const fill = train ? '#3b2a5f' : data ? '#123a46' : '#1e3a5f', stroke = train ? '#a78bfa' : data ? '#22d3ee' : '#60a5fa';
      s += `<rect x="${x - 19}" y="${y - 13}" width="38" height="26" rx="5" fill="${fill}" stroke="${stroke}"/>`;
      s += `<text x="${x}" y="${g.param ? y - 1 : y + 4}" fill="#dce6f4" font-size="10" font-weight="700" text-anchor="middle">${esc(g.gate)}</text>`;
      if (g.param) s += `<text x="${x}" y="${y + 9}" fill="#c7d2fe" font-size="7.5" text-anchor="middle">${esc(String(g.param).slice(0, 9))}</text>`;
    }
  });
  if (Math.max(...layer) > cols) s += `<text x="${width - 60}" y="${height - 4}" fill="#8396b3" font-size="10">… +${Math.max(...layer) - cols} columns</text>`;
  return s + '</svg>';
}
