/* QR Code 編碼器（與網站相同） */
// QR Code 編碼器（位元組模式，UTF-8，版本 1–40，四種容錯等級）
// 依 ISO/IEC 18004 規格實作，不依賴外部套件。
const ECC = { L: 0, M: 1, Q: 2, H: 3 };
const ECC_FORMAT_BITS = { L: 1, M: 0, Q: 3, H: 2 };
// 每個區塊的錯誤更正碼字數 [L, M, Q, H][version]
const ECC_CODEWORDS_PER_BLOCK = [
  [-1, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28],
  [-1, 13, 22, 18, 26, 18, 24, 18, 22, 20, 24, 28, 26, 24, 20, 30, 24, 28, 28, 26, 30, 28, 30, 30, 30, 30, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  [-1, 17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24, 30, 28, 28, 26, 28, 30, 24, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
];
const NUM_ERROR_CORRECTION_BLOCKS = [
  [-1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25],
  [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49],
  [-1, 1, 1, 2, 2, 4, 4, 6, 6, 8, 8, 8, 10, 12, 16, 12, 17, 16, 18, 21, 20, 23, 23, 25, 27, 29, 34, 34, 35, 38, 40, 43, 45, 48, 51, 53, 56, 59, 62, 65, 68],
  [-1, 1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25, 25, 34, 30, 32, 35, 37, 40, 42, 45, 48, 51, 54, 57, 60, 63, 66, 70, 74, 77, 81],
];

function numRawDataModules(ver) {
  let result = (16 * ver + 128) * ver + 64;
  if (ver >= 2) {
    const numAlign = Math.floor(ver / 7) + 2;
    result -= (25 * numAlign - 10) * numAlign - 55;
    if (ver >= 7) result -= 36;
  }
  return result;
}
function numDataCodewords(ver, ecl) {
  const e = ECC[ecl];
  return Math.floor(numRawDataModules(ver) / 8) - ECC_CODEWORDS_PER_BLOCK[e][ver] * NUM_ERROR_CORRECTION_BLOCKS[e][ver];
}

// GF(256) Reed–Solomon
function rsMultiply(x, y) {
  let z = 0;
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11D);
    z ^= ((y >>> i) & 1) * x;
  }
  return z & 0xFF;
}
function rsDivisor(degree) {
  const result = new Array(degree).fill(0);
  result[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < result.length; j++) {
      result[j] = rsMultiply(result[j], root);
      if (j + 1 < result.length) result[j] ^= result[j + 1];
    }
    root = rsMultiply(root, 0x02);
  }
  return result;
}
function rsRemainder(data, divisor) {
  const result = divisor.map(() => 0);
  for (const b of data) {
    const factor = b ^ result.shift();
    result.push(0);
    divisor.forEach((coef, i) => { result[i] ^= rsMultiply(coef, factor); });
  }
  return result;
}

function alignmentPositions(ver) {
  if (ver === 1) return [];
  const numAlign = Math.floor(ver / 7) + 2;
  const step = ver === 32 ? 26 : Math.ceil((ver * 4 + 4) / (numAlign * 2 - 2)) * 2;
  const result = [6];
  for (let pos = ver * 4 + 10; result.length < numAlign; pos -= step) result.splice(1, 0, pos);
  return result;
}

function encodeQR(text, { ecl = 'M', minVersion = 1, mask = -1 } = {}) {
  const data = new TextEncoder().encode(text);
  let ver, capacityBits;
  for (ver = minVersion; ; ver++) {
    if (ver > 40) throw new Error('內容太長，超過 QR Code 可容納的上限，請縮短文字或改用短網址');
    capacityBits = numDataCodewords(ver, ecl) * 8;
    const ccBits = ver <= 9 ? 8 : 16;
    if (4 + ccBits + data.length * 8 <= capacityBits) break;
  }
  // 若空間允許，自動提高容錯等級
  for (const e of ['M', 'Q', 'H']) {
    if (ECC[e] > ECC[ecl] && 4 + (ver <= 9 ? 8 : 16) + data.length * 8 <= numDataCodewords(ver, e) * 8) ecl = e;
  }
  capacityBits = numDataCodewords(ver, ecl) * 8;
  const bits = [];
  const push = (val, len) => { for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
  push(0b0100, 4);
  push(data.length, ver <= 9 ? 8 : 16);
  for (const b of data) push(b, 8);
  push(0, Math.min(4, capacityBits - bits.length));
  push(0, (8 - bits.length % 8) % 8);
  for (let pad = 0xEC; bits.length < capacityBits; pad ^= 0xEC ^ 0x11) push(pad, 8);
  const dataCodewords = [];
  for (let i = 0; i < bits.length; i += 8) { let b = 0; for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j]; dataCodewords.push(b); }

  // 分區塊並加入錯誤更正碼
  const e = ECC[ecl];
  const numBlocks = NUM_ERROR_CORRECTION_BLOCKS[e][ver];
  const blockEccLen = ECC_CODEWORDS_PER_BLOCK[e][ver];
  const rawCodewords = Math.floor(numRawDataModules(ver) / 8);
  const numShort = numBlocks - rawCodewords % numBlocks;
  const shortLen = Math.floor(rawCodewords / numBlocks);
  const blocks = [];
  const divisor = rsDivisor(blockEccLen);
  for (let i = 0, k = 0; i < numBlocks; i++) {
    const dat = dataCodewords.slice(k, k + shortLen - blockEccLen + (i < numShort ? 0 : 1));
    k += dat.length;
    const ecc = rsRemainder(dat, divisor);
    if (i < numShort) dat.push(0);
    blocks.push(dat.concat(ecc));
  }
  const allCodewords = [];
  for (let i = 0; i < blocks[0].length; i++) {
    blocks.forEach((blk, j) => { if (i !== shortLen - blockEccLen || j >= numShort) allCodewords.push(blk[i]); });
  }

  // 建立矩陣
  const size = ver * 4 + 17;
  const modules = Array.from({ length: size }, () => new Array(size).fill(false));
  const isFn = Array.from({ length: size }, () => new Array(size).fill(false));
  const setFn = (x, y, dark) => { modules[y][x] = dark; isFn[y][x] = true; };
  for (let i = 0; i < size; i++) { setFn(6, i, i % 2 === 0); setFn(i, 6, i % 2 === 0); }
  const finder = (x, y) => {
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const dist = Math.max(Math.abs(dx), Math.abs(dy)); const xx = x + dx, yy = y + dy;
      if (xx >= 0 && xx < size && yy >= 0 && yy < size) setFn(xx, yy, dist !== 2 && dist !== 4);
    }
  };
  finder(3, 3); finder(size - 4, 3); finder(3, size - 4);
  const align = alignmentPositions(ver);
  const na = align.length;
  for (let i = 0; i < na; i++) for (let j = 0; j < na; j++) {
    if ((i === 0 && j === 0) || (i === 0 && j === na - 1) || (i === na - 1 && j === 0)) continue;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) setFn(align[i] + dx, align[j] + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  }
  const drawFormat = m => {
    const d = (ECC_FORMAT_BITS[ecl] << 3) | m;
    let rem = d;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    const bitsF = ((d << 10) | rem) ^ 0x5412;
    const g = i => ((bitsF >>> i) & 1) !== 0;
    for (let i = 0; i <= 5; i++) setFn(8, i, g(i));
    setFn(8, 7, g(6)); setFn(8, 8, g(7)); setFn(7, 8, g(8));
    for (let i = 9; i < 15; i++) setFn(14 - i, 8, g(i));
    for (let i = 0; i < 8; i++) setFn(size - 1 - i, 8, g(i));
    for (let i = 8; i < 15; i++) setFn(8, size - 15 + i, g(i));
    setFn(8, size - 8, true);
  };
  drawFormat(0);
  if (ver >= 7) {
    let rem = ver;
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1F25);
    const vb = (ver << 12) | rem;
    for (let i = 0; i < 18; i++) {
      const bit = ((vb >>> i) & 1) !== 0, a = size - 11 + i % 3, b = Math.floor(i / 3);
      setFn(a, b, bit); setFn(b, a, bit);
    }
  }
  // 放置資料
  let idx = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const upward = ((right + 1) & 2) === 0;
        const y = upward ? size - 1 - vert : vert;
        if (!isFn[y][x] && idx < allCodewords.length * 8) {
          modules[y][x] = ((allCodewords[idx >>> 3] >>> (7 - (idx & 7))) & 1) !== 0;
          idx++;
        }
      }
    }
  }
  const applyMask = m => {
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      if (isFn[y][x]) continue;
      let inv;
      switch (m) {
        case 0: inv = (x + y) % 2 === 0; break;
        case 1: inv = y % 2 === 0; break;
        case 2: inv = x % 3 === 0; break;
        case 3: inv = (x + y) % 3 === 0; break;
        case 4: inv = (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0; break;
        case 5: inv = (x * y) % 2 + (x * y) % 3 === 0; break;
        case 6: inv = ((x * y) % 2 + (x * y) % 3) % 2 === 0; break;
        default: inv = ((x + y) % 2 + (x * y) % 3) % 2 === 0;
      }
      if (inv) modules[y][x] = !modules[y][x];
    }
  };
  const penalty = () => {
    let result = 0;
    const runPenalty = line => {
      let s = 0, runColor = null, run = 0;
      const hist = [];
      for (let i = 0; i < line.length; i++) {
        if (line[i] === runColor) { run++; if (run === 5) s += 3; else if (run > 5) s++; }
        else { hist.push(run); runColor = line[i]; run = 1; }
      }
      hist.push(run);
      return s;
    };
    for (let y = 0; y < size; y++) result += runPenalty(modules[y]);
    for (let x = 0; x < size; x++) result += runPenalty(modules.map(r => r[x]));
    for (let y = 0; y < size - 1; y++) for (let x = 0; x < size - 1; x++) {
      const c = modules[y][x];
      if (c === modules[y][x + 1] && c === modules[y + 1][x] && c === modules[y + 1][x + 1]) result += 3;
    }
    const pat = [true, false, true, true, true, false, true];
    const finderLike = line => {
      let s = 0;
      for (let i = 0; i + 7 <= line.length; i++) {
        if (pat.every((p, k) => line[i + k] === p)) {
          const before = i >= 4 && [1, 2, 3, 4].every(k => !line[i - k]);
          const after = i + 11 <= line.length && [7, 8, 9, 10].every(k => !line[i + k]);
          if (before || after) s += 40;
        }
      }
      return s;
    };
    for (let y = 0; y < size; y++) result += finderLike(modules[y]);
    for (let x = 0; x < size; x++) result += finderLike(modules.map(r => r[x]));
    let dark = 0;
    for (const row of modules) for (const c of row) if (c) dark++;
    const total = size * size;
    const k = Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1;
    result += k * 10;
    return result;
  };
  let chosen = mask;
  if (chosen < 0) {
    let min = Infinity;
    for (let m = 0; m < 8; m++) {
      applyMask(m); drawFormat(m);
      const p = penalty();
      if (p < min) { min = p; chosen = m; }
      applyMask(m);
    }
  }
  applyMask(chosen); drawFormat(chosen);
  return { size, modules, version: ver, ecl, mask: chosen };
}


/* 附中短網址｜建立頁介面（由 Apps Script 的 Index.html 載入；更新此檔即可，不必重新部署） */
(function () {
  var css = `
  :root{--bg:#f6f8fa;--card:#fff;--ink:#0f2236;--muted:#5a6b7d;--line:#e1e7ee;--accent:#1f7fd1;--soft:#e9f3fc;--danger:#b4232a}
  *{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.6 -apple-system,BlinkMacSystemFont,"PingFang TC","Noto Sans TC","Microsoft JhengHei",sans-serif}
  header{background:var(--card);border-bottom:1px solid var(--line);padding:12px 20px;display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap}
  header b{font-size:1rem}header small{color:var(--muted)}
  main{max-width:820px;margin:0 auto;padding:24px 16px 48px}
  h1{font-size:1.6rem;margin:0 0 4px}h2{font-size:1.05rem;margin:0 0 12px}.lead{color:var(--muted);margin:0 0 20px}
  .card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:20px;margin-bottom:16px}
  label{display:block;font-size:.85rem;color:var(--muted);font-weight:600;margin:12px 0 6px}
  input{width:100%;font:inherit;font-size:16px;padding:10px 12px;border:1px solid #cfd9e3;border-radius:8px;min-height:44px}
  input:focus{outline:3px solid var(--soft);border-color:var(--accent)}
  .codebox{display:flex;align-items:center;gap:6px}.codebox span{color:var(--muted);white-space:nowrap;font-size:.9rem}
  button,.btn{font:inherit;font-weight:600;padding:10px 16px;min-height:44px;border-radius:8px;border:1px solid #cfd9e3;background:var(--card);color:var(--ink);cursor:pointer;text-decoration:none;display:inline-flex;align-items:center;justify-content:center}
  button:hover,.btn:hover{border-color:var(--ink)}
  .primary{background:var(--ink);border-color:var(--ink);color:#fff}
  .row{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px;align-items:center}
  .msg{margin-top:12px;padding:10px 12px;border-radius:8px;font-size:.92rem;display:none}.msg.err{display:block;background:#fdeceb;color:var(--danger)}
  .done{display:none;margin-top:18px;border:1px solid #b9d9f5;background:var(--soft);border-radius:12px;padding:16px}
  .done-grid{display:grid;grid-template-columns:200px minmax(0,1fr);gap:18px;align-items:center}
  .qrimg{width:200px;height:auto;background:#fff;border-radius:8px;border:1px solid var(--line);display:block}
  .short{font-size:1.25rem;font-weight:700;word-break:break-all;margin:2px 0 6px}
  .tip{font-size:.82rem;color:var(--muted)}
  table{width:100%;border-collapse:collapse;font-size:.88rem}th,td{text-align:left;padding:8px 6px;border-bottom:1px solid var(--line);vertical-align:top}
  th{color:var(--muted);font-size:.8rem}td.url{word-break:break-all;color:var(--muted);font-size:.8rem}
  .small{padding:4px 10px;min-height:32px;font-size:.82rem}.danger{color:var(--danger)}
  .empty{color:var(--muted);text-align:center;padding:20px}
  .toast{position:fixed;left:50%;bottom:20px;transform:translateX(-50%);background:var(--ink);color:#fff;padding:10px 16px;border-radius:10px;font-size:.9rem;z-index:9}
  .modal{position:fixed;inset:0;background:rgba(15,34,54,.5);display:grid;place-items:center;padding:16px;z-index:8}
  .modal .card{max-width:420px;width:100%;text-align:center}
  @media(max-width:560px){.done-grid{grid-template-columns:1fr;justify-items:center;text-align:center}.done-grid .row{justify-content:center}}`;
  var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
  document.getElementById('app').innerHTML = `
  <header><b>附中數位百寶箱・短網址</b><small id="who">正在確認學校帳號…</small></header>
  <main>
    <h1>建立短網址</h1>
    <p class="lead">把長網址變成 <b id="hostEx">hsnuschool.github.io/代碼</b>，同時產生 QR Code，可直接複製或下載。</p>
    <div class="card">
      <label for="url">原始網址（長網址）</label><input id="url" type="url" placeholder="https://docs.google.com/forms/…">
      <label for="code">想要的短代碼（小寫英文、數字、-）</label>
      <div class="codebox"><span id="host">hsnuschool.github.io/</span><input id="code" placeholder="例如 art2027" autocapitalize="off" spellcheck="false"></div>
      <label for="note">說明（選填，只有你和管理老師看得到）</label><input id="note" placeholder="例如 美術班招生說明會報名表">
      <div class="row"><button class="primary" id="go">建立短網址</button><span class="tip">建立後約 5 分鐘生效</span></div>
      <div class="msg" id="msg"></div>
      <div class="done" id="done"></div>
    </div>
    <div class="card"><h2 id="listTitle">我建立的短網址</h2><div id="list"><p class="empty">載入中…</p></div></div>
    <p class="tip">安全規則：限學校帳號使用、每人每天上限 <span id="lim">20</span> 個；不接受 IP 位址、其他短網址服務與含帳密的網址。所有建立紀錄會保存，供管理老師查核。</p>
  </main>`;

  var BASE = 'https://hsnuschool.github.io';
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s).replace(/[&<>"']/g, function (m) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]; }); };
  function toast(t) { var d = document.createElement('div'); d.className = 'toast'; d.textContent = t; document.body.appendChild(d); setTimeout(function () { d.remove(); }, 2800); }
  function showErr(e) { var m = $('msg'); m.className = 'msg err'; m.textContent = (e && e.message) || String(e); }
  function clearErr() { $('msg').className = 'msg'; }

  // 產生 QR Code 圖（下方印短網址）
  function qrCanvas(text) {
    var q = encodeQR(text, { ecl: 'M' }), margin = 4, n = q.size + margin * 2, cell = Math.max(4, Math.floor(1000 / n)), px = cell * n, cap = Math.round(px * 0.11);
    var c = document.createElement('canvas'); c.width = px; c.height = px + cap;
    var g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#0f2236';
    for (var y = 0; y < q.size; y++) for (var x = 0; x < q.size; x++) if (q.modules[y][x]) g.fillRect((x + margin) * cell, (y + margin) * cell, cell, cell);
    var label = text.replace(/^https?:\/\//, ''), fs = Math.round(cap * 0.5);
    g.font = '600 ' + fs + 'px -apple-system,"PingFang TC","Noto Sans TC","Microsoft JhengHei",sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    while (g.measureText(label).width > px * 0.92 && fs > 10) { fs -= 2; g.font = '600 ' + fs + 'px sans-serif'; }
    g.fillText(label, px / 2, px + cap * 0.35);
    return c;
  }
  function copyText(t, btn) {
    var ok = function () { if (btn) { var o = btn.textContent; btn.textContent = '已複製 ✓'; setTimeout(function () { btn.textContent = o; }, 1800); } else toast('已複製'); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(ok, function () { fallbackCopy(t) ? ok() : toast('請手動選取網址複製'); });
    else fallbackCopy(t) ? ok() : toast('請手動選取網址複製');
  }
  function fallbackCopy(t) { var a = document.createElement('textarea'); a.value = t; document.body.appendChild(a); a.select(); var r = false; try { r = document.execCommand('copy'); } catch (e) {} a.remove(); return r; }
  function copyImage(canvas, btn) {
    canvas.toBlob(function (blob) {
      if (window.ClipboardItem && navigator.clipboard && navigator.clipboard.write) {
        navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]).then(function () { btn.textContent = '已複製 ✓'; setTimeout(function () { btn.textContent = '複製 QR Code'; }, 1800); },
          function () { toast('此瀏覽器不允許直接複製圖片：請在 QR Code 圖片上按右鍵（手機長按）→「複製圖片」'); });
      } else toast('請在 QR Code 圖片上按右鍵（手機長按）→「複製圖片」');
    }, 'image/png');
  }
  function downloadImage(canvas, name) {
    var url = canvas.toDataURL('image/png'), a = document.createElement('a');
    a.href = url; a.download = name; document.body.appendChild(a);
    try { a.click(); } catch (e) {}
    a.remove();
  }
  // 結果區：左 QR、右網址與按鈕
  function renderResult(box, short, code) {
    var c = qrCanvas(short), img = new Image(); img.src = c.toDataURL('image/png'); img.className = 'qrimg'; img.alt = 'QR Code：' + short;
    box.innerHTML = '<div class="done-grid"><div class="qrbox"></div><div><div class="tip">短網址已建立（約 5 分鐘後生效）</div><div class="short"></div>' +
      '<div class="row" style="margin-top:6px"><button class="primary b-url">複製網址</button><button class="b-img">複製 QR Code</button><button class="b-dl">下載 QR Code</button></div>' +
      '<div class="tip" style="margin-top:8px">也可以在 QR Code 圖片上按右鍵（手機長按）複製或儲存。</div></div></div>';
    box.querySelector('.qrbox').appendChild(img); box.querySelector('.short').textContent = short;
    box.querySelector('.b-url').onclick = function () { copyText(short, this); };
    box.querySelector('.b-img').onclick = function () { copyImage(c, this); };
    box.querySelector('.b-dl').onclick = function () { downloadImage(c, 'QR_' + code + '.png'); };
    box.style.display = 'block';
  }
  function showQrModal(code) {
    var m = document.createElement('div'); m.className = 'modal';
    m.innerHTML = '<div class="card"><div class="res"></div><div class="row" style="justify-content:center"><button class="close">關閉</button></div></div>';
    var box = m.querySelector('.res'); renderResult(box, BASE + '/' + code, code); box.style.display = 'block'; box.style.border = '0'; box.style.background = 'none'; box.style.padding = '0';
    box.querySelector('.tip').textContent = '短網址';
    m.querySelector('.close').onclick = function () { m.remove(); };
    m.onclick = function (e) { if (e.target === m) m.remove(); };
    document.body.appendChild(m);
  }
  function render(d) {
    BASE = d.base; var host = BASE.replace(/^https?:\/\//, '');
    $('host').textContent = host + '/'; $('hostEx').textContent = host + '/代碼';
    $('who').textContent = d.email + (d.admin ? '（管理老師）' : ''); $('lim').textContent = d.limit;
    $('listTitle').textContent = (d.admin ? '全部短網址（' : '我建立的短網址（') + d.links.length + '）';
    if (!d.links.length) { $('list').innerHTML = '<p class="empty">還沒有建立任何短網址</p>'; return; }
    var h = '<table><tr><th>短網址</th><th>原始網址</th><th>日期</th><th></th></tr>';
    d.links.forEach(function (l) {
      h += '<tr><td><b>/' + esc(l.code) + '</b>' + (l.note ? '<div class="tip">' + esc(l.note) + '</div>' : '') + (d.admin ? '<div class="tip">' + esc(l.owner) + '</div>' : '') + '</td>' +
        '<td class="url">' + esc(l.url) + '</td><td>' + esc(l.created) + '</td>' +
        '<td style="white-space:nowrap"><button class="small" data-qr="' + esc(l.code) + '">QR</button> <button class="small" data-copy="' + esc(l.code) + '">複製</button> <button class="small danger" data-del="' + esc(l.code) + '">刪除</button></td></tr>';
    });
    $('list').innerHTML = h + '</table>';
  }
  function load() { google.script.run.withSuccessHandler(render).withFailureHandler(function (e) { $('who').textContent = '未登入'; showErr(e); $('list').innerHTML = ''; }).init(); }
  $('go').onclick = function () {
    clearErr(); $('done').style.display = 'none';
    var btn = $('go'); btn.disabled = true; btn.textContent = '建立中…';
    var code = $('code').value.trim().toLowerCase();
    google.script.run.withSuccessHandler(function (r) {
      btn.disabled = false; btn.textContent = '建立短網址';
      renderResult($('done'), r.short, code);
      $('url').value = ''; $('code').value = ''; $('note').value = ''; load();
    }).withFailureHandler(function (e) { btn.disabled = false; btn.textContent = '建立短網址'; showErr(e); })
      .createLink($('code').value, $('url').value, $('note').value);
  };
  $('list').onclick = function (e) {
    var t = e.target, q = t.getAttribute('data-qr'), c = t.getAttribute('data-copy'), d = t.getAttribute('data-del');
    if (q) showQrModal(q);
    if (c) copyText(BASE + '/' + c, t);
    if (d) {
      if (t.textContent !== '確定？') { t.textContent = '確定？'; setTimeout(function () { t.textContent = '刪除'; }, 4000); return; }
      t.disabled = true;
      google.script.run.withSuccessHandler(load).withFailureHandler(function (er) { t.disabled = false; showErr(er); }).deleteLink(d);
    }
  };
  load();
})();
