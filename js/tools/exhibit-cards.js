// 展覽作品卡批次產生：名單 → 多種國際常見版型 → 拼版列印 PDF、Word、Illustrator（SVG）、PNG
import { h, toolHeader, field, select, segmented, rangeInput, numberInput, checkbox, toast, saveAsFile } from '../core/ui.js';
import { decodeImage, makeCanvas, releaseCanvas, canvasToBlob } from '../core/image.js';
import { getJSZip } from '../core/loader.js';
import { encodeQR } from '../core/qr-encoder.js';
import { createDataTable } from '../core/datatable.js';
import { mm, impose, sheetCropMarks, pagesToPdf, wrap, fitFont, FONTS } from '../core/printsheet.js';
import { createSvgRecorder } from '../core/svg-rec.js';
import { makeCardsDocx } from '../core/docx-cards.js';
import { textToPageUrl, composeArtwork } from './qrcode.js';

const COLUMNS = [
  { key: 'cls', label: '班級', aliases: ['年級', '班別'], placeholder: '115 美術班' },
  { key: 'name', label: '作者', aliases: ['姓名', '學生', '名字', '創作者'], placeholder: '王小明' },
  { key: 'title', label: '作品名稱', aliases: ['題目', '作品題目', '標題', '名稱'], placeholder: '光與影的對話' },
  { key: 'medium', label: '媒材', aliases: ['材質', '媒介', '技法'], placeholder: '壓克力、畫布' },
  { key: 'size', label: '尺寸', aliases: ['大小', '規格'], placeholder: '60.5 × 72.7 cm' },
  { key: 'year', label: '創作年份', aliases: ['年份', '年代', '創作時間', '時間', '日期', '完成年份', '創作日期'], placeholder: '2026' },
  { key: 'statement', label: '創作理念', aliases: ['理念', '作品說明', '說明', '創作說明', '自述'], multiline: true, placeholder: '寫下這件作品想表達的想法…' },
  { key: 'mode', label: '理念顯示', aliases: ['顯示方式', 'qr'], options: ['', '印出文字', '只放 QR Code', '文字＋QR Code', '不顯示'] },
];
const MODE_OF = { '印出文字': 'text', '文字': 'text', '只放 QR Code': 'qr', 'QR': 'qr', 'qr': 'qr', '文字＋QR Code': 'both', '兩者': 'both', '不顯示': 'none' };
const SAMPLE = [
  { cls: '115 美術班', name: '王小明', title: '光與影的對話', medium: '壓克力、畫布', size: '60.5 × 72.7 cm', year: '2026', statement: '以校園清晨走廊的光影為題材，透過厚塗與刮除的技法，表現光線在牆面上移動的節奏，也記錄高中生活中安靜而專注的片刻。' },
  { cls: '115 美術班', name: '林小華', title: '城市的呼吸', medium: '水彩、紙', size: '39 × 54 cm', year: '2026', statement: '從捷運車窗望出去的城市，像一個不停起伏的生命體。作品以濕中濕的水彩技法，讓顏色自然暈染，呈現城市的流動感。', mode: '文字＋QR Code' },
  { cls: '115 美術班', name: '陳怡君', title: '記憶的容器', medium: '陶土、釉藥', size: '25 × 25 × 32 cm', year: '2025', statement: '收集家人用過的舊物紋理壓印在陶土上，讓器物成為保存記憶的容器。每一道刻痕都對應一段家族故事：外婆的縫紉機、父親的工具箱、我小時候的玩具。作品邀請觀者靠近觀看，在細小的紋理中想起自己的記憶。', mode: '只放 QR Code' },
];
const SIZES = {
  a6: [148, 105, 'A6（14.8 × 10.5 cm）'], postcard: [150, 100, '明信片（15 × 10 cm）'], biz: [90, 55, '名片（9 × 5.5 cm）'],
  sq: [100, 100, '方形（10 × 10 cm）'], a5: [210, 148, 'A5（21 × 14.8 cm）'], custom: [120, 80, '自訂尺寸'],
};
const LAYOUTS = [
  ['museum', '美術館標準', '國際美術館常用：靠左、作品名稱粗體，媒材、尺寸、年份逐行排列，下方接創作理念。'],
  ['gallery', '藝廊雙欄', '左欄作品資訊、右欄創作理念，中間細線分隔；適合橫式卡片。'],
  ['minimal', '極簡大字', '當代藝廊風格：作者與資訊在上方小字，作品名稱大字放在左下角（理念用 QR Code）。'],
  ['classic', '經典置中', '置中對稱，作品資訊一行，細線分隔後接創作理念。'],
  ['band', '色塊標題', '上方色塊放作品名稱與作者，活潑醒目。'],
  ['label', '簡潔標籤', '只有作品名稱、作者與資訊（理念用 QR Code），適合小卡或立體作品。'],
];
const QR_DEFAULT = { museum: 'br', gallery: 'br', minimal: 'tr', classic: 'br', band: 'br', label: 'mr' };
const mixHex = (a, b, t) => { const p = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)); const A = p(a), B = p(b); return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, '0')).join(''); };

export function render(root, t) {
  const s = {
    layout: 'museum', size: 'a6', cw: 120, ch: 80, landscape: true, font: 'sans', accent: '#1f5f99', ink: '#1a1d21', scale: 100,
    border: false, quote: true, sep: '，', lineLen: 20, hairline: true,
    show: { cls: true, medium: true, size: true, year: true }, stMode: 'auto',
    qrScale: 70, qrPos: 'auto', qrFx: 0, qrFy: 0,
    bg: null, bgOpacity: 100,
    paper: 'a4', marks: true, gap: 4, perPage: 'sheet', pi: 0,
  };

  root.append(toolHeader(t, { extra: '班展、成果展用的作品說明卡：匯入 Excel 名單（作者、作品名稱、媒材、尺寸、創作年份、創作理念），選版型與尺寸，一次產生可列印的 PDF，也能下載 Word 或給 Illustrator 編修的 SVG。' }));

  let table = null;
  table = createDataTable({ columns: COLUMNS, sample: SAMPLE, templateName: '作品卡名單範本', onChange: rows => { s.pi = Math.min(s.pi, Math.max(0, rows.length - 1)); if (table) schedule(); },
    hint: 'Excel 第一列放標題（班級、作者、作品名稱、媒材、尺寸、創作年份、創作理念、理念顯示），欄位順序不拘。「理念顯示」可填：印出文字、只放 QR Code、文字＋QR Code、不顯示（設定選「每張自己選」時使用）。' });

  function cardSize() { const [a, b] = s.size === 'custom' ? [s.cw, s.ch] : SIZES[s.size]; const L = Math.max(a, b), S = Math.min(a, b); return s.landscape ? [L, S] : [S, L]; }

  // ── 卡片繪製（同一份程式供預覽、PDF、PNG、SVG、Word 使用）──
  function drawCard(g, x, y, W, H, r, opt = {}) {
    const F = FONTS[s.font], k = s.scale / 100, base = Math.min(W, H), pad = base * 0.1;
    const ink = s.ink, sub = mixHex(s.ink, '#ffffff', 0.4), info0 = { W, H, pad, blocks: [] };
    const T = base * 0.085 * k, A = base * 0.052 * k, D = base * 0.04 * k;
    g.save(); g.translate(x, y);
    g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
    if (s.bg && !opt.noBg) { const kk = Math.max(W / s.bg.width, H / s.bg.height); g.globalAlpha = s.bgOpacity / 100; g.drawImage(s.bg.source, (W - s.bg.width * kk) / 2, (H - s.bg.height * kk) / 2, s.bg.width * kk, s.bg.height * kk); g.globalAlpha = 1; }
    if (s.border) { g.strokeStyle = '#c9ced6'; g.lineWidth = Math.max(2, base * 0.003); g.strokeRect(1, 1, W - 2, H - 2); }
    g.beginPath(); g.rect(0, 0, W, H); g.clip();

    const titleTxt = (r.title || '（作品名稱）').trim(), title = s.quote && !/^[《「『〈]/.test(titleTxt) ? `《${titleTxt}》` : titleTxt;
    const name = (r.name || '').trim(), cls = s.show.cls ? (r.cls || '').trim() : '';
    const details = [s.show.medium ? r.medium : '', s.show.size ? r.size : '', s.show.year ? r.year : ''].map(v => (v || '').trim()).filter(Boolean);
    let mode = s.stMode === 'row' ? (MODE_OF[(r.mode || '').trim()] || 'text') : s.stMode;
    if (!(r.statement || '').trim()) mode = 'none';
    const textOk = !['label', 'minimal'].includes(s.layout);
    if (mode === 'auto') mode = !textOk ? 'qr' : opt.probe ? 'text' : (fitsText(W, H, r) ? 'text' : 'qr');
    if (!textOk && mode === 'both') mode = 'qr';
    if (!textOk && mode === 'text') mode = 'qr';
    const statement = (mode === 'text' || mode === 'both') ? r.statement.trim() : '';
    const qrOnly = mode === 'qr';

    // QR Code 位置（預設位置＋拖曳偏移，以卡片比例記錄，所有卡片一致）
    let qr = null;
    if (mode === 'qr' || mode === 'both') {
      const url = textToPageUrl(composeArtwork({ artTitle: r.title, artClass: r.cls, artName: r.name, artMedium: r.medium, artSize: r.size, artYear: r.year, artStatement: r.statement }));
      const q = encodeQR(url, { ecl: 'L' }), size = (qrOnly ? Math.min(base * 0.44, W * 0.36) : Math.min(base * 0.32, W * 0.28)) * s.qrScale / 100, capH = base * 0.05;
      const pos = s.qrPos === 'auto' ? QR_DEFAULT[s.layout] : s.qrPos;
      let qx = pos === 'bl' ? pad : pos === 'bc' ? (W - size) / 2 : W - pad - size;
      let qy = pos === 'tr' ? pad : pos === 'mr' ? (H - size - capH) / 2 : H - pad - size - capH;
      qx = Math.max(0, Math.min(W - size, qx + s.qrFx * W)); qy = Math.max(0, Math.min(H - size - capH, qy + s.qrFy * H));
      qr = { x: qx, y: qy, size, capH, q, url, cap: qrOnly ? '掃描閱讀創作理念' : '掃描看完整說明' };
    }

    g.textBaseline = 'top';
    const block = (text, size, weight, color, x0, y0, maxW, align = 'left', after = 0) => {
      if (!text) return y0;
      const fz = fitFont(g, text, maxW, size, size * 0.6, weight, F);
      g.fillStyle = color; g.textAlign = align; g.fillText(text, align === 'center' ? x0 + maxW / 2 : x0, y0);
      info0.blocks.push({ text, size: fz, weight, color, align, after });
      return y0 + fz;
    };
    const titleLines = (size, maxW, maxLines = 2) => { let ts = size, lines; g.font = `700 ${ts}px ${F}`; const one = g.measureText(title).width; if (one > maxW && one * 0.72 <= maxW) ts = size * maxW / one; for (;;) { g.font = `700 ${ts}px ${F}`; lines = wrap(g, title, maxW); if (lines.length <= maxLines || ts < size * 0.55) break; ts *= 0.93; } return { lines: lines.slice(0, maxLines), ts }; };
    const drawTitle = (x0, y0, maxW, size, color, align = 'left', lh = 1.22) => {
      const { lines, ts } = titleLines(size, maxW);
      g.font = `700 ${ts}px ${F}`; g.fillStyle = color; g.textAlign = align;
      lines.forEach((l, i) => g.fillText(l, align === 'center' ? x0 + maxW / 2 : x0, y0 + i * ts * lh));
      info0.blocks.push({ text: lines.join('\n'), size: ts, weight: 700, color, align, after: ts * 0.3 });
      return y0 + lines.length * ts * lh;
    };
    const avoidQR = (x0, maxW, y0, hgt) => { // 與 QR 重疊時縮短寬度
      if (!qr || y0 + hgt < qr.y - pad * 0.3 || y0 > qr.y + qr.size + qr.capH) return maxW;
      if (qr.x + qr.size / 2 > x0 + maxW / 2) return Math.max(maxW * 0.4, Math.min(maxW, qr.x - pad * 0.5 - x0));
      return maxW;
    };
    let overflow = false;
    // 創作理念：逐行換行、避開 QR Code
    const drawStatement = (x0, x1, y0, yMax) => {
      const gap = pad * 0.5;
      const bounds = (yy, lh) => { let L = x0, R = x1; if (qr && yy + lh > qr.y - gap && yy < qr.y + qr.size + qr.capH + gap && qr.x < x1 && qr.x + qr.size > x0) { if (qr.x + qr.size / 2 > (x0 + x1) / 2) R = Math.min(R, qr.x - gap); else L = Math.max(L, qr.x + qr.size + gap); } return [L, R]; };
      const lay = fs => {
        g.font = `400 ${fs}px ${F}`; const lh = fs * 1.7, out = []; let yy = y0;
        for (const para of statement.replace(/\r/g, '').split('\n')) {
          let line = '', [L, R] = bounds(yy, lh);
          for (const ch of para) {
            if (g.measureText(line + ch).width > R - L && line && !'，。、；：！？）」』》〉,.!?;:)'.includes(ch)) { out.push({ t: line, x: L, y: yy }); yy += lh; [L, R] = bounds(yy, lh); line = ch.trim() ? ch : ''; }
            else line += ch;
          }
          out.push({ t: line, x: L, y: yy }); yy += lh;
        }
        return { out, end: yy };
      };
      let fs = D * 0.98, res;
      for (;;) { res = lay(fs); if (res.end <= yMax + fs * 0.4 || fs <= base * 0.024) break; fs *= 0.94; }
      g.fillStyle = ink; g.textAlign = 'left';
      for (const l of res.out) { if (l.y + fs * 1.3 > yMax + fs * 0.5) { overflow = true; break; } g.fillText(l.t, l.x, l.y); }
      info0.blocks.push({ text: statement, size: fs, weight: 400, color: ink, align: 'left', after: 0, lh: 1.7, statement: true });
    };
    // 分隔線：長度以整張卡片寬度計（0 = 沒有，100% = 左右貼齊卡片邊緣）
    const hairW = () => W * s.lineLen / 100;
    const hair = (x0, y0, w, color = s.accent) => { if (!s.hairline || w <= 0.5) return; x0 = Math.max(0, Math.min(x0, W - w)); g.fillStyle = color; g.fillRect(x0, y0, w, Math.max(2, base * 0.0045)); };

    const innerW = W - pad * 2, L0 = pad, bottom = H - pad;
    let yy = pad;
    switch (s.layout) {
      case 'museum': {
        yy = drawTitle(L0, yy, avoidQR(L0, innerW, yy, T * 2.4), T, ink);
        yy += T * 0.35;
        if (name || cls) {
          const nm = name || cls;
          g.font = `600 ${A}px ${F}`; const nw = g.measureText(nm).width;
          block(nm, A, 600, ink, L0, yy, innerW);
          if (name && cls) { g.font = `400 ${A * 0.78}px ${F}`; g.fillStyle = sub; g.textAlign = 'left'; g.fillText(cls, L0 + nw + A * 0.6, yy + A * 0.18); info0.blocks[info0.blocks.length - 1].text += '　' + cls; }
          yy += A * 1.45;
        }
        for (const d of details) yy = block(d, D, 400, sub, L0, yy, avoidQR(L0, innerW, yy, D)) + D * 0.45;
        if (statement) { yy += D * 0.9; hair(L0, yy, hairW()); yy += s.hairline && s.lineLen ? D * 1.1 : 0; drawStatement(L0, W - pad, yy, bottom); }
        break;
      }
      case 'gallery': {
        const colW = innerW * (statement ? 0.4 : 1), gapC = pad * 0.9;
        yy = drawTitle(L0, yy, colW, T * 0.92, ink);
        yy += T * 0.35;
        if (name) yy = block(name, A, 600, ink, L0, yy, colW) + A * 0.35;
        if (cls) yy = block(cls, D, 400, sub, L0, yy, colW) + D * 0.9;
        for (const d of details) yy = block(d, D, 400, sub, L0, yy, colW) + D * 0.45;
        if (statement) {
          const lx = L0 + colW + gapC / 2;
          if (s.hairline) { g.fillStyle = mixHex(s.ink, '#ffffff', 0.75); g.fillRect(lx, pad, Math.max(2, base * 0.003), H - pad * 2); }
          drawStatement(L0 + colW + gapC, W - pad, pad + T * 0.12, bottom);
        }
        break;
      }
      case 'minimal': {
        const topW = avoidQR(L0, innerW, pad, A * 3);
        if (name) yy = block(name, A, 600, ink, L0, yy, topW) + A * 0.4;
        const line = [cls, ...details].filter(Boolean).join(s.sep);
        if (line) yy = block(line, D, 400, sub, L0, yy, avoidQR(L0, innerW, yy, D));
        const { lines, ts } = titleLines(T * 1.45, innerW);
        let ty = bottom - lines.length * ts * 1.15 + ts * 0.15;
        hair(L0, ty - ts * 0.45, hairW());
        g.font = `700 ${ts}px ${F}`; g.fillStyle = ink; g.textAlign = 'left';
        lines.forEach(l => { g.fillText(l, L0, ty); ty += ts * 1.15; });
        info0.blocks.push({ text: lines.join('\n'), size: ts, weight: 700, color: ink, align: 'left', after: 0 });
        break;
      }
      case 'classic': {
        yy = drawTitle(L0, yy, innerW, T, ink, 'center');
        yy += T * 0.3;
        const who = [cls, name].filter(Boolean).join('　');
        if (who) yy = block(who, A, 500, ink, L0, yy, innerW, 'center') + A * 0.5;
        if (details.length) yy = block(details.join(s.sep), D, 400, sub, L0, yy, innerW, 'center') + D * 0.4;
        if (statement) { yy += D * 0.9; const lw = hairW(); hair(W / 2 - lw / 2, yy, lw); yy += s.hairline && s.lineLen ? D * 1.2 : 0; drawStatement(L0, W - pad, yy, bottom); }
        break;
      }
      case 'band': {
        const { lines, ts } = titleLines(T, innerW);
        const bandH = pad * 0.9 + lines.length * ts * 1.22 + (name || cls ? A * 1.6 : 0) + pad * 0.6;
        g.fillStyle = s.accent; g.fillRect(0, 0, W, bandH); info0.band = { color: s.accent, h: bandH };
        yy = drawTitle(L0, pad * 0.9, innerW, T, '#ffffff');
        const who = [name, cls].filter(Boolean).join('　');
        if (who) { yy += A * 0.3; block(who, A, 500, '#ffffff', L0, yy, innerW); }
        yy = bandH + pad * 0.6;
        if (details.length) yy = block(details.join(s.sep), D, 400, sub, L0, yy, avoidQR(L0, innerW, yy, D)) + D * 0.9;
        if (statement) drawStatement(L0, W - pad, yy, bottom);
        break;
      }
      default: { // label
        const qrW = qr && (s.qrPos === 'auto' || s.qrPos === 'mr') ? qr.size + pad * 0.6 : 0, w = innerW - qrW;
        const { lines, ts } = titleLines(T, w);
        const est = lines.length * ts * 1.22 + T * 0.3 + (name || cls ? A * 1.45 : 0) + (details.length ? D * 1.2 : 0);
        yy = Math.max(pad, (H - est) / 2);
        yy = drawTitle(L0, yy, w, T, ink) + T * 0.3;
        const who = [name, cls].filter(Boolean).join('　');
        if (who) yy = block(who, A, 500, ink, L0, yy, w) + A * 0.45;
        if (details.length) block(details.join(s.sep), D, 400, sub, L0, yy, w);
      }
    }
    if (qr) {
      const { q, size } = qr, cell = size / (q.size + 4);
      g.fillStyle = '#fff'; g.fillRect(qr.x, qr.y, size, size); g.fillStyle = '#111';
      q.modules.forEach((row, yy2) => row.forEach((b, xx) => { if (b) g.fillRect(qr.x + (xx + 2) * cell, qr.y + (yy2 + 2) * cell, cell + 0.6, cell + 0.6); }));
      g.fillStyle = sub; g.font = `400 ${base * 0.03}px ${F}`; g.textAlign = 'center'; g.textBaseline = 'top'; g.fillText(qr.cap, qr.x + size / 2, qr.y + size + base * 0.01);
      info0.qr = qr;
    }
    g.restore();
    return { overflow, mode, info: info0 };
  }
  function fitsText(W, H, r) {
    const c = makeCanvas(Math.max(10, Math.round(W / 3)), Math.max(10, Math.round(H / 3)));
    const res = drawCard(c.getContext('2d'), 0, 0, c.width, c.height, r, { probe: true, noBg: true });
    releaseCanvas(c); return !res.overflow;
  }

  // ── 頁面 ──
  function pages() {
    const rows = table.rows, [cw, ch] = cardSize();
    if (s.perPage === 'single') return rows.map(r => ({ wMm: cw, hMm: ch, draw: (g, W, H) => drawCard(g, 0, 0, W, H, r) }));
    const L = impose(cw, ch, s.paper, { margin: 8, gap: s.gap });
    if (!L.n) return [];
    const out = [];
    for (let i = 0; i < rows.length; i += L.n) {
      const part = rows.slice(i, i + L.n);
      out.push({ wMm: L.pw, hMm: L.ph, draw: g => { part.forEach((r, j) => { const sl = L.slots[j]; drawCard(g, mm(sl.x), mm(sl.y), mm(cw), mm(ch), r); }); if (s.marks) sheetCropMarks(g, L.slots.slice(0, part.length), cw, ch); } });
    }
    return out;
  }

  // ── 預覽（QR Code 可拖曳、滾輪縮放）──
  const cardCv = h('canvas', { class: 'ec-card' }), sheetCv = h('canvas', { class: 'ec-sheet' });
  const pvInfo = h('small', { class: 'muted' }), sheetInfo = h('small', { class: 'muted' });
  const pager = h('div', { class: 'row', style: { gap: '6px' } },
    h('button', { class: 'btn small', onclick: () => { if (s.pi > 0) { s.pi--; schedule(); } } }, '‹'),
    h('span', { class: 'muted pg', style: { fontSize: '.85rem' } }, ''),
    h('button', { class: 'btn small', onclick: () => { if (s.pi < table.rows.length - 1) { s.pi++; schedule(); } } }, '›'));
  let tm, tm2, lastQR = null, pvScale = 1, dragging = null, light = false;
  function schedule(fast = false) { light = fast; clearTimeout(tm); tm = setTimeout(preview, fast ? 0 : 60); }
  function preview() {
    const rows = table.rows, r = rows[s.pi] || SAMPLE[0], [cw, ch] = cardSize();
    const W = Math.round(mm(cw)), H = Math.round(mm(ch));
    const boxW = Math.max(220, cardCv.parentElement?.clientWidth || 420) - 26, sc = Math.min(1, boxW / W, 440 / H), dpr = Math.min(2, devicePixelRatio || 1);
    cardCv.width = Math.round(W * sc * dpr); cardCv.height = Math.round(H * sc * dpr); cardCv.style.width = Math.round(W * sc) + 'px'; cardCv.style.height = Math.round(H * sc) + 'px';
    const g = cardCv.getContext('2d'); g.setTransform(sc * dpr, 0, 0, sc * dpr, 0, 0);
    const res = drawCard(g, 0, 0, W, H, r);
    pvScale = sc; lastQR = res.info.qr || null;
    if (lastQR) { g.save(); g.setLineDash([12, 8]); g.strokeStyle = 'rgba(31,127,209,.8)'; g.lineWidth = 3 / sc; g.strokeRect(lastQR.x - 6, lastQR.y - 6, lastQR.size + 12, lastQR.size + lastQR.capH + 12); g.restore(); }
    cardCv.style.cursor = lastQR ? 'grab' : 'default';
    pager.querySelector('.pg').textContent = rows.length ? `${s.pi + 1} / ${rows.length}` : '範例';
    if (light) return;
    const over = rows.filter(rw => { const cc = makeCanvas(Math.round(W / 3), Math.round(H / 3)); const o = drawCard(cc.getContext('2d'), 0, 0, cc.width, cc.height, rw, { noBg: true }).overflow; releaseCanvas(cc); return o; }).length;
    const modeTxt = { text: '印出文字', qr: '只放 QR Code', both: '文字＋QR Code', none: '不顯示理念' }[res.mode] || '';
    pvInfo.textContent = (rows.length ? '' : '目前顯示範例，匯入名單後會換成你的資料。') + (modeTxt ? `這張：${modeTxt}。` : '') + (lastQR ? '可直接拖曳 QR Code 移動、用滾輪縮放（所有卡片一起套用）；藍色虛線框只在預覽顯示。' : '') + (res.overflow ? '⚠ 這張的創作理念放不下，可改成「自動」或「只放 QR Code」，或調小字級、換大一點的卡片。' : '') + (over && !res.overflow ? `⚠ 有 ${over} 張卡片的創作理念放不下。` : '');
    const L = s.perPage === 'single' ? null : impose(cw, ch, s.paper, { margin: 8, gap: s.gap });
    if (!L) { sheetCv.classList.add('hidden'); sheetInfo.textContent = `每張卡片一頁（${cw} × ${ch} mm），適合送印刷店裁切。`; return; }
    sheetCv.classList.remove('hidden');
    if (!L.n) { sheetInfo.textContent = '卡片比紙張還大，請換大一點的紙或縮小卡片。'; return; }
    const pw = mm(L.pw), ph = mm(L.ph), ss = 220 / ph;
    sheetCv.width = Math.round(pw * ss * 2); sheetCv.height = Math.round(ph * ss * 2); sheetCv.style.width = Math.round(pw * ss) + 'px'; sheetCv.style.height = Math.round(ph * ss) + 'px';
    const gs = sheetCv.getContext('2d'); gs.setTransform(ss * 2, 0, 0, ss * 2, 0, 0); gs.fillStyle = '#fff'; gs.fillRect(0, 0, pw, ph);
    L.slots.forEach((sl, j) => { const rr = (rows.length ? rows : SAMPLE)[j]; if (!rr) { gs.strokeStyle = '#ddd'; gs.lineWidth = 6; gs.strokeRect(mm(sl.x), mm(sl.y), mm(cw), mm(ch)); return; } drawCard(gs, mm(sl.x), mm(sl.y), mm(cw), mm(ch), rr); });
    if (s.marks) sheetCropMarks(gs, L.slots, cw, ch);
    sheetInfo.textContent = `${s.paper.toUpperCase()} ${L.pw > L.ph ? '橫式' : '直式'}，每頁 ${L.n} 張` + (rows.length ? `，共 ${Math.ceil(rows.length / L.n)} 頁` : '');
  }
  const toCard = e => { const b = cardCv.getBoundingClientRect(); return [(e.clientX - b.left) / pvScale, (e.clientY - b.top) / pvScale]; };
  const onQR = (px, py) => lastQR && px >= lastQR.x - 10 && px <= lastQR.x + lastQR.size + 10 && py >= lastQR.y - 10 && py <= lastQR.y + lastQR.size + lastQR.capH + 10;
  cardCv.addEventListener('pointerdown', e => {
    const [px, py] = toCard(e); if (!onQR(px, py)) return;
    e.preventDefault(); cardCv.setPointerCapture(e.pointerId); cardCv.style.cursor = 'grabbing';
    const [cw, ch] = cardSize(); dragging = { px, py, fx: s.qrFx, fy: s.qrFy, W: mm(cw), H: mm(ch) };
  });
  cardCv.addEventListener('pointermove', e => { if (!dragging) return; const [px, py] = toCard(e); s.qrFx = dragging.fx + (px - dragging.px) / dragging.W; s.qrFy = dragging.fy + (py - dragging.py) / dragging.H; schedule(true); });
  const endDrag = () => { if (dragging) { dragging = null; schedule(); } };
  cardCv.addEventListener('pointerup', endDrag); cardCv.addEventListener('pointercancel', endDrag);
  cardCv.addEventListener('wheel', e => {
    const [px, py] = toCard(e); if (!onQR(px, py)) return; e.preventDefault();
    s.qrScale = Math.max(30, Math.min(150, s.qrScale + (e.deltaY < 0 ? 5 : -5))); qrRange.querySelector('input').value = s.qrScale; qrRange.querySelector('span').textContent = s.qrScale + '%';
    schedule(true); clearTimeout(tm2); tm2 = setTimeout(() => schedule(), 300);
  }, { passive: false });

  // ── 設定 ──
  const layoutHelp = h('small', { class: 'muted' }, LAYOUTS[0][2]);
  const customRow = h('div', { class: 'row hidden', style: { gap: '6px' } }, '寬', numberInput(s.cw, { min: 30, max: 400, style: { width: '80px' } }, v => { s.cw = v || 30; schedule(); }), 'mm × 高', numberInput(s.ch, { min: 30, max: 400, style: { width: '80px' } }, v => { s.ch = v || 30; schedule(); }), 'mm');
  const showBox = h('div', { class: 'row', style: { gap: '4px 14px' } },
    ...[['cls', '班級'], ['medium', '媒材'], ['size', '尺寸'], ['year', '創作年份']].map(([k, l]) => checkbox(l, s.show[k], v => { s.show[k] = v; schedule(); })));
  const qrRange = rangeInput(s.qrScale, 30, 150, 5, v => { s.qrScale = v; schedule(); }, v => v + '%');
  const bgInfo = h('small', { class: 'muted' }, '沒有底圖');
  const bgIn = h('input', { type: 'file', accept: 'image/*', class: 'hidden', onchange: async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; try { if (s.bg) s.bg.close?.(); s.bg = await decodeImage(f); bgInfo.textContent = f.name; schedule(); } catch (err) { toast(err.message, 'err'); } } });
  const layoutBtns = h('div', { class: 'ec-layouts' }, LAYOUTS.map(([k, label]) => h('button', { class: 'chip' + (k === s.layout ? ' on' : ''), 'data-k': k, onclick: () => { s.layout = k; s.qrFx = s.qrFy = 0; layoutBtns.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.k === k)); layoutHelp.textContent = LAYOUTS.find(l => l[0] === k)[2]; schedule(); } }, label)));

  const settings = h('div', { class: 'panel' },
    h('h3', { style: { marginTop: 0 } }, '版型'), layoutBtns, layoutHelp,
    h('div', { class: 'fields', style: { marginTop: '12px' } },
      h('div', { class: 'field' }, h('span', {}, '卡片尺寸'), select(Object.entries(SIZES).map(([k, v]) => [k, v[2]]), s.size, v => { s.size = v; customRow.classList.toggle('hidden', v !== 'custom'); schedule(); }), customRow),
      h('div', { class: 'field' }, h('span', {}, '方向'), segmented([['l', '橫式'], ['p', '直式']], 'l', v => { s.landscape = v === 'l'; schedule(); })),
      field('字型', select([['sans', '黑體'], ['serif', '明體'], ['kai', '楷體']], s.font, v => { s.font = v; schedule(); })),
      h('div', { class: 'field' }, h('span', {}, '字級'), rangeInput(s.scale, 70, 140, 5, v => { s.scale = v; schedule(); }, v => v + '%')),
      field('文字顏色', h('input', { type: 'color', value: s.ink, oninput: e => { s.ink = e.target.value; schedule(); } })),
      field('強調色（線條、色塊）', h('input', { type: 'color', value: s.accent, oninput: e => { s.accent = e.target.value; schedule(); } })),
      field('資訊分隔', select([['，', '逗號（，）'], ['　', '空格'], ['｜', '直線（｜）'], ['・', '中點（・）']], s.sep, v => { s.sep = v; schedule(); })),
      h('div', { class: 'field' }, h('span', {}, '分隔線長度'), rangeInput(s.lineLen, 0, 100, 1, v => { s.lineLen = v; schedule(); }, v => (v ? v + '%' : '沒有'))),
      h('div', { class: 'field' }, h('span', {}, ' '), checkbox('分隔細線', s.hairline, v => { s.hairline = v; schedule(); }), checkbox('卡片外框', s.border, v => { s.border = v; schedule(); }), checkbox('作品名稱加《》', s.quote, v => { s.quote = v; schedule(); }))),
    h('div', { class: 'field', style: { marginTop: '6px' } }, h('span', {}, '顯示欄位'), showBox),
    h('h3', { style: { marginTop: '18px' } }, '底圖'),
    h('div', { class: 'row', style: { gap: '6px' } }, h('button', { class: 'btn small', onclick: () => bgIn.click() }, '插入底圖'), h('button', { class: 'btn small', onclick: () => { s.bg = null; bgInfo.textContent = '沒有底圖'; schedule(); } }, '移除'), bgInfo, bgIn),
    h('div', { class: 'field', style: { marginTop: '6px' } }, h('span', {}, '底圖濃淡'), rangeInput(s.bgOpacity, 10, 100, 5, v => { s.bgOpacity = v; schedule(); }, v => v + '%')),
    h('small', { class: 'muted' }, '可放展覽主視覺、紙紋或淡色圖案；底圖較深時，把文字顏色改成白色。'),
    h('h3', { style: { marginTop: '18px' } }, '創作理念與 QR Code'),
    select([['auto', '自動：放得下就印出，太長就改放 QR Code'], ['text', '全部印出文字'], ['qr', '全部只放 QR Code（掃描閱讀）'], ['both', '全部印出文字＋QR Code'], ['row', '每張自己選（名單「理念顯示」欄）'], ['none', '不顯示']], s.stMode, v => { s.stMode = v; schedule(); }),
    h('div', { class: 'fields', style: { marginTop: '8px' } },
      h('div', { class: 'field' }, h('span', {}, 'QR Code 大小'), qrRange),
      h('div', { class: 'field' }, h('span', {}, 'QR Code 位置'), h('div', { class: 'row', style: { gap: '6px' } },
        select([['auto', '依版型'], ['br', '右下'], ['bl', '左下'], ['bc', '下方置中'], ['tr', '右上'], ['mr', '右側置中']], s.qrPos, v => { s.qrPos = v; s.qrFx = s.qrFy = 0; schedule(); }),
        h('button', { class: 'btn small', onclick: () => { s.qrFx = s.qrFy = 0; schedule(); } }, '重設')))),
    h('small', { class: 'muted' }, '在預覽上直接拖曳 QR Code 可移動、滾輪可縮放。掃描後會開啟手機頁面，顯示完整作品資訊與創作理念；QR 調小時請印好先用手機試掃。'),
    h('h3', { style: { marginTop: '18px' } }, '列印與下載'),
    h('div', { class: 'fields' },
      field('排版', select([['sheet', '多張排在一張紙上'], ['single', '一張卡一頁（送印刷店）']], s.perPage, v => { s.perPage = v; schedule(); })),
      field('紙張', select([['a4', 'A4'], ['a3', 'A3']], s.paper, v => { s.paper = v; schedule(); })),
      h('div', { class: 'field' }, h('span', {}, '卡片間距'), rangeInput(s.gap, 0, 10, 1, v => { s.gap = v; schedule(); }, v => v + ' mm')),
      h('div', { class: 'field' }, h('span', {}, ' '), checkbox('裁切線（印在紙張邊緣）', s.marks, v => { s.marks = v; schedule(); }))),
    h('div', { class: 'actions' },
      h('button', { class: 'btn primary', onclick: exportPdf }, '產生 PDF…'),
      h('button', { class: 'btn', onclick: exportWord }, '下載 Word…'),
      h('button', { class: 'btn', onclick: exportSvg }, 'Illustrator 用 SVG（ZIP）…'),
      h('button', { class: 'btn', onclick: exportPng }, '圖片 PNG（ZIP）…')),
    h('p', { class: 'muted', style: { fontSize: '.82rem' } }, '列印請選「實際大小／100%」。Word：一張卡一頁、文字可直接修改排版。Illustrator：每張卡一個 SVG，開啟後文字仍可編輯（字型會換成電腦上有的字型）。'));

  const fileName = (i, r, ext) => `${String(i + 1).padStart(2, '0')}_${(r.name || '作者').replace(/[\\/:*?"<>|]/g, '')}_${(r.title || '作品').replace(/[\\/:*?"<>|]/g, '').slice(0, 20)}.${ext}`;
  const needRows = () => { if (!table.rows.length) { toast('請先匯入或輸入名單'); return false; } return true; };
  async function exportPdf() {
    if (!needRows()) return;
    const ps = pages(); if (!ps.length) { toast('卡片比紙張還大，請調整尺寸', 'err'); return; }
    toast('產生中…'); await saveAsFile(() => pagesToPdf(ps), '展覽作品卡.pdf');
  }
  async function exportPng() {
    if (!needRows()) return;
    const [cw, ch] = cardSize();
    await saveAsFile(async () => {
      const JSZip = await getJSZip(), zip = new JSZip();
      for (const [i, r] of table.rows.entries()) { const W = Math.round(mm(cw)), H = Math.round(mm(ch)), c = makeCanvas(W, H); drawCard(c.getContext('2d'), 0, 0, W, H, r); zip.file(fileName(i, r, 'png'), await canvasToBlob(c, 'image/png')); releaseCanvas(c); }
      return zip.generateAsync({ type: 'blob' });
    }, '展覽作品卡_PNG.zip');
  }
  async function exportSvg() {
    if (!needRows()) return;
    const [cw, ch] = cardSize();
    await saveAsFile(async () => {
      const JSZip = await getJSZip(), zip = new JSZip();
      table.rows.forEach((r, i) => { const W = mm(cw), H = mm(ch), rec = createSvgRecorder(W, H); drawCard(rec, 0, 0, W, H, r); zip.file(fileName(i, r, 'svg'), rec.toSVG(cw, ch)); });
      return zip.generateAsync({ type: 'blob' });
    }, '展覽作品卡_Illustrator.zip');
  }
  async function exportWord() {
    if (!needRows()) return;
    const [cw, ch] = cardSize(), W = mm(cw), H = mm(ch), px2pt = v => v * 72 / 300, px2mm = v => v / mm(1);
    await saveAsFile(async () => {
      const cards = [];
      for (const r of table.rows) {
        const c = makeCanvas(40, 40), res = drawCard(c.getContext('2d'), 0, 0, W, H, r, { noBg: true }); releaseCanvas(c);
        const inf = res.info, qrRightMm = inf.qr ? cw - px2mm(inf.qr.x) - Math.min(cw, ch) * 0.1 + 2 : 0;
        const blocks = inf.blocks.map(b => ({ text: b.text, pt: px2pt(b.size), bold: b.weight >= 600, color: b.color, align: b.align, after: b.statement ? 0 : px2pt(b.size) * 0.5, lh: b.lh || 1.2, shade: inf.band && b.color === '#ffffff' ? inf.band.color : null, indR: b.statement && inf.qr && inf.qr.x > W / 2 ? qrRightMm : 0 }));
        let qr = null;
        if (inf.qr) {
          const q = inf.qr.q, n = q.size + 4, kk = 8, qc = makeCanvas(n * kk, n * kk), qg = qc.getContext('2d');
          qg.fillStyle = '#fff'; qg.fillRect(0, 0, n * kk, n * kk); qg.fillStyle = '#000'; q.modules.forEach((row, yy) => row.forEach((b, xx) => { if (b) qg.fillRect((xx + 2) * kk, (yy + 2) * kk, kk, kk); }));
          qr = { png: new Uint8Array(await (await canvasToBlob(qc, 'image/png')).arrayBuffer()), xMm: px2mm(inf.qr.x), yMm: px2mm(inf.qr.y), sizeMm: px2mm(inf.qr.size) }; releaseCanvas(qc);
        }
        cards.push({ blocks, qr });
      }
      let bgJpg = null;
      if (s.bg) { const bw = Math.round(cw / 25.4 * 200), bh = Math.round(ch / 25.4 * 200), c = makeCanvas(bw, bh), g = c.getContext('2d'), kk = Math.max(bw / s.bg.width, bh / s.bg.height); g.fillStyle = '#fff'; g.fillRect(0, 0, bw, bh); g.globalAlpha = s.bgOpacity / 100; g.drawImage(s.bg.source, (bw - s.bg.width * kk) / 2, (bh - s.bg.height * kk) / 2, s.bg.width * kk, s.bg.height * kk); bgJpg = new Uint8Array(await (await canvasToBlob(c, 'image/jpeg', 0.88)).arrayBuffer()); releaseCanvas(c); }
      return makeCardsDocx(cards, { wMm: cw, hMm: ch, padMm: Math.min(cw, ch) * 0.1, font: s.font, bgJpg });
    }, '展覽作品卡.docx');
  }

  root.append(h('div', { class: 'panel' }, h('h3', { style: { marginTop: 0 } }, '1. 名單與作品資料'), table.el));
  root.append(h('div', { class: 'layout-2' }, settings,
    h('div', { class: 'panel collage-pv' },
      h('div', { class: 'row', style: { justifyContent: 'space-between' } }, h('h3', { style: { margin: 0 } }, '卡片預覽'), pager),
      h('div', { class: 'ec-box' }, cardCv), pvInfo,
      h('div', { class: 'actions ec-dl' }, h('b', {}, '下載：'),
        h('button', { class: 'btn primary small', onclick: exportPdf }, 'PDF（列印）'),
        h('button', { class: 'btn small', onclick: exportWord }, 'Word'),
        h('button', { class: 'btn small', onclick: exportSvg }, 'Illustrator（SVG）'),
        h('button', { class: 'btn small', onclick: exportPng }, '圖片 PNG')),
      h('h3', { style: { marginTop: '16px' } }, '列印版面'), h('div', { class: 'ec-box' }, sheetCv), sheetInfo)));
  window.addEventListener('resize', () => { if (root.isConnected) schedule(); });
  schedule();
}
