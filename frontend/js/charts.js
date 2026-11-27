/* Small canvas drawing helpers (no libraries): crisp on high-DPI screens. */
export const C0 = [34, 211, 238];    // class 0: cyan
export const C1 = [251, 146, 60];    // class 1: orange
export const INK = '#dce6f4', MUTED = '#8396b3', GRID = '#1f2e48';

export function setup(canvas, height) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = canvas.clientWidth || canvas.parentElement.clientWidth || 300;
  const h = height || canvas.clientHeight || 200;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  return { ctx, w, h };
}

/* score in [0,1] -> colour between class 0 and class 1, dark in the uncertain middle */
export function surfaceColor(s, alpha = 1) {
  const t = Math.max(0, Math.min(1, s));
  const a = Math.abs(t - 0.5) * 2;                   // confidence
  const base = t < 0.5 ? C0 : C1;
  const dark = [12, 20, 36];
  const m = 0.18 + 0.55 * a;
  return `rgba(${Math.round(dark[0] + (base[0] - dark[0]) * m)},${Math.round(dark[1] + (base[1] - dark[1]) * m)},${Math.round(dark[2] + (base[2] - dark[2]) * m)},${alpha})`;
}

export function viridis(t) {
  const stops = [[68, 1, 84], [59, 82, 139], [33, 145, 140], [94, 201, 98], [253, 231, 37]];
  t = Math.max(0, Math.min(1, t)) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(t)), f = t - i;
  const c = stops[i].map((v, k) => Math.round(v + (stops[i + 1][k] - v) * f));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}

/* draw a square grid of values (row-major, row 0 = bottom) into a rectangle */
export function heat(ctx, values, n, x, y, w, h, color, rows) {
  const R = rows || n;
  const cw = w / n, ch = h / R;
  for (let r = 0; r < R; r++) for (let c = 0; c < n; c++) {
    ctx.fillStyle = color(values[r * n + c]);
    ctx.fillRect(x + c * cw, y + h - (r + 1) * ch, cw + 0.6, ch + 0.6);
  }
}

export function lineChart(canvas, { series, yMin, yMax, xLabel = '', yLabel = '', height = 180, log = false, marker, xTicks }) {
  const { ctx, w, h } = setup(canvas, height);
  const L = 40, R = 10, T = 12, B = 26;
  const all = series.flatMap((s) => s.values.filter((v) => v !== null && Number.isFinite(v)));
  const n = Math.max(2, ...series.map((s) => s.values.length));
  const tf = (v) => (log ? Math.log10(Math.max(v, 1e-12)) : v);
  let lo = yMin !== undefined ? tf(yMin) : Math.min(...all.map(tf)), hi = yMax !== undefined ? tf(yMax) : Math.max(...all.map(tf));
  if (!Number.isFinite(lo)) { lo = 0; hi = 1; }
  if (hi - lo < 1e-9) hi = lo + 1;
  const X = (i) => L + (i / (n - 1)) * (w - L - R), Y = (v) => T + (1 - (tf(v) - lo) / (hi - lo)) * (h - T - B);
  ctx.strokeStyle = GRID; ctx.fillStyle = MUTED; ctx.font = '10px system-ui'; ctx.lineWidth = 1;
  for (let k = 0; k <= 4; k++) {
    const v = lo + ((hi - lo) * k) / 4, y = T + (1 - k / 4) * (h - T - B);
    ctx.beginPath(); ctx.moveTo(L, y); ctx.lineTo(w - R, y); ctx.stroke();
    ctx.fillText(log ? `1e${v.toFixed(1)}` : Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(2), 2, y + 3);
  }
  if (xTicks) xTicks.forEach(([i, t]) => ctx.fillText(t, X(i) - 6, h - 8));
  ctx.fillText(xLabel, w - R - ctx.measureText(xLabel).width, h - 8);
  if (yLabel) ctx.fillText(yLabel, L + 4, T + 10);
  series.forEach((s) => {
    ctx.strokeStyle = s.color; ctx.lineWidth = s.width || 2; ctx.setLineDash(s.dash || []);
    ctx.beginPath();
    let started = false;
    s.values.forEach((v, i) => { if (v === null || !Number.isFinite(v)) return; if (!started) { ctx.moveTo(X(i), Y(v)); started = true; } else ctx.lineTo(X(i), Y(v)); });
    ctx.stroke(); ctx.setLineDash([]);
    if (s.dots) s.values.forEach((v, i) => { if (v === null) return; ctx.fillStyle = s.color; ctx.beginPath(); ctx.arc(X(i), Y(v), 2.5, 0, 7); ctx.fill(); });
  });
  if (marker !== undefined) { ctx.strokeStyle = '#ffffff88'; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(X(marker), T); ctx.lineTo(X(marker), h - B); ctx.stroke(); ctx.setLineDash([]); }
  let lx = L + 6;
  series.filter((s) => s.name).forEach((s) => { ctx.fillStyle = s.color; ctx.fillRect(lx, h - 12, 10, 3); ctx.fillStyle = INK; ctx.fillText(s.name, lx + 13, h - 8); lx += ctx.measureText(s.name).width + 30; });
  return { X, Y };
}

export function bars(canvas, { values, labels, colors, height = 180, signed = false, mean, yMax, highlight }) {
  const { ctx, w, h } = setup(canvas, height);
  const L = 8, R = 8, T = 10, B = labels && labels.length <= 32 ? 30 : 10;
  const n = values.length;
  const top = yMax || Math.max(1e-9, ...values.map(Math.abs));
  const zero = signed ? T + (h - T - B) / 2 : h - B;
  const scale = signed ? (h - T - B) / 2 / top : (h - T - B) / top;
  const bw = (w - L - R) / n;
  ctx.strokeStyle = GRID; ctx.beginPath(); ctx.moveTo(L, zero); ctx.lineTo(w - R, zero); ctx.stroke();
  values.forEach((v, i) => {
    ctx.fillStyle = (colors && colors[i]) || '#2dd4bf';
    const x = L + i * bw + bw * 0.12, bh = v * scale;
    ctx.fillRect(x, bh >= 0 ? zero - bh : zero, bw * 0.76, Math.abs(bh));
    if (highlight && highlight[i]) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.strokeRect(x, bh >= 0 ? zero - bh : zero, bw * 0.76, Math.abs(bh)); }
  });
  if (mean !== undefined) {
    ctx.strokeStyle = '#facc15'; ctx.setLineDash([5, 4]); ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(L, zero - mean * scale); ctx.lineTo(w - R, zero - mean * scale); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = '#facc15'; ctx.font = '10px system-ui'; ctx.fillText('mean', w - R - 28, zero - mean * scale - 4);
  }
  if (labels && labels.length <= 32) {
    ctx.fillStyle = MUTED; ctx.font = `${n > 16 ? 8 : 10}px ui-monospace, monospace`;
    labels.forEach((t, i) => { const x = L + i * bw + bw / 2; ctx.save(); ctx.translate(x, h - B + 6); if (n > 8) ctx.rotate(Math.PI / 4); ctx.fillText(t, n > 8 ? 0 : -ctx.measureText(t).width / 2, 6); ctx.restore(); });
  }
}
