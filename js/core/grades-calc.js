// 成績計算（純函式，方便測試）：加權平均、群組平均（可扣最低分）、四捨五入、排名、等第

// 解析分數：接受半形／全形數字、前後空白；其他文字（缺、請假、空白）視為沒有成績
export function num(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  let t = String(v ?? '').trim().replace(/[０-９．－]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0));
  if (t === '' || !/^-?\d+(\.\d+)?$/.test(t)) return null;
  return parseFloat(t);
}

// 四捨五入到 dec 位（先去除浮點誤差，例如 82.45 不會變成 82.4）
export function round(x, dec) {
  if (x == null || !Number.isFinite(x)) return null;
  const f = 10 ** dec, y = Number((Math.abs(x) * f).toPrecision(12));
  return Math.sign(x) * Math.round(y) / f;
}

// cols: [{ i, use, w, group: '' | 'A' | 'B' }]；groups: { A: { w, drop }, B: {...} }
// opts: { blank: 'zero' | 'skip', dec, cuts: [[門檻, 等第], ...] 由高到低 }
export function calcGrades(rows, cols, groups, opts) {
  const parts = [];
  for (const c of cols) if (c.use && !c.group && c.w > 0) parts.push({ kind: 'col', c, w: c.w });
  for (const k of Object.keys(groups)) {
    const mem = cols.filter(c => c.use && c.group === k);
    if (mem.length && groups[k].w > 0) parts.push({ kind: 'group', k, mem, w: groups[k].w, drop: groups[k].drop || 0 });
  }
  const result = rows.map((r, idx) => {
    let sum = 0, wsum = 0;
    const dropped = new Set(), gavg = {};
    for (const p of parts) {
      let v;
      if (p.kind === 'col') { v = num(r[p.c.i]); if (v == null && opts.blank === 'zero') v = 0; }
      else {
        // 空白（請假）排最前面先被扣，其次是分數最低的；原本順序作為同分時的依據
        const mem = p.mem.map((c, o) => ({ c, v: num(r[c.i]), o }));
        mem.sort((a, b) => (a.v == null ? -Infinity : a.v) - (b.v == null ? -Infinity : b.v) || a.o - b.o);
        const n = Math.min(p.drop, Math.max(0, mem.length - 1));
        mem.slice(0, n).forEach(m => dropped.add(m.c.i));
        const keep = mem.slice(n).map(m => (m.v == null ? (opts.blank === 'zero' ? 0 : null) : m.v)).filter(x => x != null);
        v = keep.length ? keep.reduce((a, b) => a + b, 0) / keep.length : null;
        gavg[p.k] = round(v, opts.dec);
      }
      if (v == null) continue;
      sum += v * p.w; wsum += p.w;
    }
    const raw = wsum ? sum / wsum : null, avg = round(raw, opts.dec);
    const grade = avg == null ? '' : (opts.cuts.find(([th]) => avg >= th) || opts.cuts[opts.cuts.length - 1])[1];
    return { idx, r, raw, avg, dropped, gavg, grade, rank: null };
  });
  // 排名：依顯示的（四捨五入後）分數，同分同名次
  const ordered = result.filter(x => x.avg != null).sort((a, b) => b.avg - a.avg);
  ordered.forEach((x, k) => { x.rank = k > 0 && x.avg === ordered[k - 1].avg ? ordered[k - 1].rank : k + 1; });
  return result;
}
