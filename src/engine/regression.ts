/** Levenberg–Marquardt least squares with a few starting points. */
export function fit(model: (p: number[]) => number[], ys: number[], n: number): { p: number[]; r2: number } | null {
  const use = ys.map((y, i) => (Number.isFinite(y) ? i : -1)).filter((i) => i >= 0);
  const residual = (p: number[]) => { const m = model(p); return use.map((i) => m[i] - ys[i]); };
  const cost = (r: number[]) => { let s = 0; for (const v of r) s += v * v; return Number.isFinite(s) ? s : Infinity; };

  let best: { p: number[]; c: number } | null = null;
  const starts = [1, 0.1, -1, 10, 0.01].map((v) => new Array<number>(n).fill(v));
  // Deterministic spread of extra starts for periodic or strongly nonlinear models.
  for (let k = 1; k <= 12; k++) starts.push(Array.from({ length: n }, (_, i) => (((k * (i + 1) * 0.6180339887) % 1) * 2 - 0.5) * (k % 3 ? 3 : 0.5)));

  const mean = use.reduce((a, i) => a + ys[i], 0) / use.length;
  const tot = use.reduce((a, i) => a + (ys[i] - mean) ** 2, 0);

  for (const s of starts) {
    let p = s, r = residual(p), c = cost(r), lambda = 1e-3;
    if (c === Infinity) continue;
    for (let it = 0; it < 200; it++) {
      const J = p.map((v, j) => {
        const h = 1e-6 * Math.max(1e-3, Math.abs(v));
        const q = [...p], w = [...p]; q[j] += h; w[j] -= h;
        const a = residual(q), b = residual(w);
        return a.map((x, i) => (x - b[i]) / (2 * h));
      });
      const g = J.map((col) => col.reduce((a, x, i) => a + x * r[i], 0));
      const A = J.map((a) => J.map((b) => a.reduce((t, x, i) => t + x * b[i], 0)));
      let moved = false;
      for (let tries = 0; tries < 12; tries++) {
        const d = solve(A.map((row, i) => row.map((v, j) => (i === j ? v * (1 + lambda) + 1e-15 : v))), g);
        const q = d && p.map((v, i) => v - d[i]);
        const rq = q && residual(q), cq = rq ? cost(rq) : Infinity;
        if (q && rq && cq < c) {
          moved = c - cq > 1e-16 * c;
          p = q; r = rq; c = cq; lambda = Math.max(lambda / 10, 1e-14);
          break;
        }
        lambda *= 10;
      }
      if (!moved) break;
    }
    if (!best || c < best.c * (1 - 1e-9)) best = { p, c };
    if (tot > 0 && best.c / tot < 1e-14) break;
  }
  return best && { p: best.p, r2: tot ? 1 - best.c / tot : 1 };
}

function solve(A: number[][], b: number[]): number[] | null {
  const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let i = 0; i < n; i++) {
    let k = i;
    for (let j = i + 1; j < n; j++) if (Math.abs(M[j][i]) > Math.abs(M[k][i])) k = j;
    if (!(Math.abs(M[k][i]) > 1e-300)) return null;
    [M[i], M[k]] = [M[k], M[i]];
    for (let j = 0; j < n; j++) if (j !== i) {
      const f = M[j][i] / M[i][i];
      for (let c = i; c <= n; c++) M[j][c] -= f * M[i][c];
    }
  }
  return M.map((r, i) => r[n] / r[i]);
}
