import { h, toolHeader, field, segmented, checkbox, toast, downloadBlob, saveAsFile, splitName, sanitizeName } from '../core/ui.js';
import { parseSubtitle, cleanCues, toSRT, toVTT, toTXT, youtubeId, fmtShort } from '../core/subtitle.js';
import { decodeText } from '../core/table-import.js';
import { makeDocx, printAsPdf } from '../core/docx-lite.js';
import { getOpenCC, getJSZip } from '../core/loader.js';

let converter = null;
async function s2t(text) {
  if (!converter) {
    const OpenCC = await getOpenCC();
    converter = OpenCC.Converter({ from: 'cn', to: 'twp' }); // 簡體 → 台灣正體（含常用詞彙）
  }
  return converter(text);
}

export function render(root, t) {
  const o = { removeTags: true, dedupe: true, mergeSentences: true, oneLine: true, s2t: true, timestamps: false, paragraphs: true, format: 'txt' };
  let sources = []; // { name, text }
  let cues = [];
  let dirty = false;

  root.append(toolHeader(t, { extra: '把 YouTube 上亂糟糟的逐字稿或字幕，整理成好讀的文章或字幕檔。' }));
  const SAMPLE = '0:00\n大家好欢迎来到\n0:02\n大家好欢迎来到\n今天的美术课\n0:04\n今天的美术课\n我们要介绍包豪斯\n0:07\n[音乐]\n0:09\n包豪斯成立于1919年\n0:12\n它改变了现代设计';
  root.append(h('div', { class: 'panel' },
    h('h3', {}, '這個工具可以幫你做什麼？'),
    h('ul', { style: { margin: '0 0 10px', paddingLeft: '1.2em' } },
      h('li', {}, h('b', {}, '做講義或筆記：'), '把影片的逐字稿變成一段一段的文章，存成 Word 再編輯。'),
      h('li', {}, h('b', {}, '整理亂掉的字幕：'), 'YouTube 自動字幕常常每句重複、斷在奇怪的地方、還是簡體字，一鍵整理乾淨。'),
      h('li', {}, h('b', {}, '轉換字幕檔：'), 'SRT、VTT、TXT 互轉，給剪片軟體或上傳影片使用。')),
    h('div', { class: 'row' },
      h('button', { class: 'btn', onclick: () => { paste.value = SAMPLE; sources = []; renderSources(); process(); paste.scrollIntoView({ behavior: 'smooth', block: 'start' }); toast('已載入範例：上方是原始逐字稿，往下看整理後的結果'); } }, '用範例試試看'),
      h('span', { class: 'muted', style: { fontSize: '.85rem' } }, '本工具不會自動下載 YouTube 字幕，需要你從 YouTube 複製後貼上（方法見下方）。'))));

  // ── YouTube 區 ──
  const ytInfo = h('div');
  const ytInput = h('input', { type: 'url', placeholder: '貼上 YouTube 影片網址，例如 https://youtu.be/xxxx', oninput: () => showYT() });
  function showYT() {
    ytInfo.innerHTML = '';
    const v = ytInput.value.trim();
    if (!v) return;
    const id = youtubeId(v);
    if (!id) { ytInfo.append(h('div', { class: 'note warn' }, '看起來不是 YouTube 影片網址。')); return; }
    const url = `https://www.youtube.com/watch?v=${id}`;
    ytInfo.append(
      h('div', { class: 'note ok' }, `已辨識影片代碼：${id}`),
      h('div', { class: 'note' },
        h('b', {}, '為什麼不能自動抓字幕？'), h('br'),
        '本網站是完全免費的靜態網站，沒有自己的伺服器。瀏覽器的安全規則不允許網頁直接讀取 YouTube 的字幕資料，若要自動抓取，就必須透過代理伺服器或繞過 YouTube 的存取限制，這兩件事都違反本站原則，所以請用下列官方方式取得後貼上：'),
      h('ol', { style: { paddingLeft: '1.3em', fontSize: '.92rem' } },
        h('li', {}, h('b', {}, '電腦版：'), '開啟影片 → 展開影片下方說明欄 → 按「顯示轉錄稿」→ 在右側逐字稿面板拖曳選取全部文字並複製 → 貼到下方文字框。'),
        h('li', {}, h('b', {}, '手機 App：'), '開啟影片 → 點說明欄 → 往下找到「轉錄稿」→ 長按選取文字複製（部分版本無法複製，建議用電腦）。'),
        h('li', {}, h('b', {}, '自己上傳的影片：'), '到 YouTube 工作室 →「字幕」→ 選擇語言 →「⋮」→ 下載 .srt 或 .vtt，再用下方「匯入字幕檔」。'),
        h('li', {}, '若影片沒有「顯示轉錄稿」，代表此影片沒有提供字幕，本工具不會產生虛構內容。日後上線的「本機語音轉逐字稿」可處理你有權使用的影片檔。')),
      h('a', { class: 'btn', href: url, target: '_blank', rel: 'noopener noreferrer' }, '在 YouTube 開啟這部影片 ↗'));
  }

  // ── 輸入區 ──
  const paste = h('textarea', { rows: 8, placeholder: '在這裡貼上逐字稿或字幕內容（可含 0:00 時間標記）…' });
  const fileInput = h('input', { type: 'file', class: 'hidden', multiple: true, accept: '.srt,.vtt,.txt,.sbv,text/plain', onchange: async e => {
    const files = [...e.target.files]; e.target.value = '';
    for (const f of files) sources.push({ name: f.name, text: decodeText(await f.arrayBuffer()) });
    renderSources();
    if (sources.length) { paste.value = ''; await process(); }
  } });
  const srcList = h('div', { class: 'row', style: { marginTop: '8px' } });
  function renderSources() {
    srcList.innerHTML = '';
    if (!sources.length) return;
    srcList.append(h('span', { class: 'muted' }, `已匯入 ${sources.length} 個檔案：`));
    sources.forEach((s, i) => srcList.append(h('button', { class: 'chip', title: '移除', onclick: () => { sources.splice(i, 1); renderSources(); process(); } }, s.name + ' ✕')));
    if (sources.length > 1) srcList.append(h('span', { class: 'muted' }, '（編輯區顯示第 1 個，批次匯出會套用到全部）'));
  }

  // ── 設定 ──
  const opt = (label, key) => checkbox(label, o[key], v => { o[key] = v; process(); });
  const settings = h('div', { class: 'panel' }, h('h3', {}, '② 整理選項（已預設好，通常不用改）'),
    h('div', { class: 'fields' },
      h('div', { class: 'field' }, opt('移除重複字幕（含自動字幕滾動重複）', 'dedupe'), opt('合併破碎句子', 'mergeSentences'), opt('每段字幕合成一行', 'oneLine')),
      h('div', { class: 'field' }, opt('移除 [音樂]、[掌聲] 等標記', 'removeTags'), opt('簡體中文轉繁體（台灣用語）', 's2t'), h('small', { class: 'muted' }, '簡轉繁首次使用需下載字典（約 1 MB），文字不會上傳')),
      h('div', { class: 'field' }, h('span', {}, 'TXT 選項'), opt('保留時間戳記', 'timestamps'), opt('自動分段', 'paragraphs'))));

  // ── 編輯與輸出 ──
  const editor = h('textarea', { rows: 16, style: { minHeight: '320px', fontSize: '15px' }, oninput: () => { dirty = true; } });
  const stats = h('div', { class: 'muted', style: { fontSize: '.85rem' } });
  const fmtSeg = segmented([['txt', 'TXT 逐字稿'], ['srt', 'SRT 字幕'], ['vtt', 'VTT 字幕']], o.format, v => {
    if (dirty) toast('已切換格式，編輯區內容已依整理結果重新產生（先前的手動修改未保留）');
    o.format = v; showOutput();
  });
  const searchIn = h('input', { type: 'search', placeholder: '搜尋關鍵字', oninput: () => doSearch() });
  const searchOut = h('div');
  function doSearch() {
    searchOut.innerHTML = '';
    const q = searchIn.value.trim();
    if (!q) return;
    const lines = editor.value.split('\n');
    const hits = lines.map((l, i) => [l, i]).filter(([l]) => l.toLowerCase().includes(q.toLowerCase()));
    const view = h('div', { class: 'transcript-view', style: { maxHeight: '240px' } });
    for (const [l, i] of hits.slice(0, 200)) {
      const row = h('div', { style: { cursor: 'pointer', padding: '2px 0' }, title: '跳到編輯區此行', onclick: () => jumpTo(i) });
      const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
      let last = 0;
      for (const m of l.matchAll(re)) { row.append(l.slice(last, m.index), h('mark', {}, m[0])); last = m.index + m[0].length; }
      row.append(l.slice(last));
      view.append(row);
    }
    searchOut.append(h('p', { class: 'muted', style: { margin: '8px 0 4px' } }, `找到 ${hits.length} 行`), hits.length ? view : '');
  }
  function jumpTo(lineIdx) {
    const lines = editor.value.split('\n');
    const pos = lines.slice(0, lineIdx).reduce((s, l) => s + l.length + 1, 0);
    editor.focus();
    editor.setSelectionRange(pos, pos + lines[lineIdx].length);
    const lh = parseFloat(getComputedStyle(editor).lineHeight) || 24;
    editor.scrollTop = Math.max(0, lineIdx * lh - editor.clientHeight / 3);
  }

  function build(cs, fmt) {
    if (fmt === 'srt') return toSRT(cs);
    if (fmt === 'vtt') return toVTT(cs);
    return toTXT(cs, { timestamps: o.timestamps, paragraphs: o.paragraphs });
  }
  async function cuesFrom(text) {
    let cs = cleanCues(parseSubtitle(text), o);
    if (o.s2t && cs.length) {
      try {
        const joined = cs.map(c => c.text).join('\u0001');
        const conv = (await s2t(joined)).split('\u0001');
        cs = cs.map((c, i) => ({ ...c, text: conv[i] ?? c.text }));
      } catch (e) { toast('無法載入簡轉繁字典，請確認網路連線', 'err'); }
    }
    return cs;
  }
  async function process() {
    const text = sources[0]?.text ?? paste.value;
    if (!text.trim()) { cues = []; editor.value = ''; stats.textContent = ''; return; }
    cues = await cuesFrom(text);
    showOutput();
  }
  function showOutput() {
    dirty = false;
    if (!cues.length) { editor.value = ''; stats.textContent = '沒有可辨識的文字內容。'; return; }
    try { editor.value = build(cues, o.format); }
    catch (e) { editor.value = ''; toast(e.message, 'err'); }
    const chars = cues.reduce((s, c) => s + c.text.replace(/\s/g, '').length, 0);
    const timed = cues.some(c => c.start != null);
    stats.textContent = `${cues.length} 段・約 ${chars} 字` + (timed ? `・總長 ${fmtShort(Math.max(...cues.map(c => c.end || c.start || 0)))}` : '・無時間資訊（只能匯出 TXT／Word／PDF）');
    doSearch();
  }
  let pt; paste.addEventListener('input', () => { sources = []; renderSources(); clearTimeout(pt); pt = setTimeout(process, 300); });

  const baseName = () => sanitizeName(sources[0] ? splitName(sources[0].name)[0] : '逐字稿');
  const txtForDoc = () => (o.format === 'txt' ? editor.value : toTXT(cues, { timestamps: o.timestamps, paragraphs: o.paragraphs }));
  const exportAs = async fmt => {
    if (!editor.value.trim()) return toast('沒有內容可以匯出', 'err');
    try {
      if (fmt === o.format) return saveAsFile(new Blob(['﻿' + editor.value.replace(/\n/g, '\r\n')], { type: 'text/plain;charset=utf-8' }), `${baseName()}.${fmt}`);
      if (fmt === 'docx') return saveAsFile(() => makeDocx(baseName(), txtForDoc()), baseName() + '.docx');
      if (fmt === 'pdf') { try { return printAsPdf(baseName(), txtForDoc()); } catch (e) { return toast(e.message + '。也可以先下載 Word 檔，再用 Word 另存為 PDF。', 'err'); } }
      if (dirty) toast('注意：匯出其他格式時以整理後的原始內容產生，不含你在編輯區的手動修改');
      saveAsFile(new Blob(['﻿' + build(cues, fmt).replace(/\n/g, '\r\n')], { type: 'text/plain;charset=utf-8' }), `${baseName()}.${fmt}`);
    } catch (e) { toast(e.message, 'err'); }
  };
  const batchExport = async () => {
    if (sources.length < 2) return toast('批次匯出需要匯入兩個以上的字幕檔', 'err');
    const JSZip = await getJSZip();
    const zip = new JSZip();
    const errs = [];
    for (const s of sources) {
      try { const cs = await cuesFrom(s.text); zip.file(`${sanitizeName(splitName(s.name)[0])}_整理.${o.format}`, '﻿' + build(cs, o.format).replace(/\n/g, '\r\n')); }
      catch (e) { errs.push(`${s.name}：${e.message}`); }
    }
    if (errs.length) zip.file('_錯誤清單.txt', errs.join('\r\n'));
    await saveAsFile(await zip.generateAsync({ type: 'blob' }), '字幕整理.zip');
  };

  root.append(
    h('details', { class: 'panel' }, h('summary', { style: { cursor: 'pointer', fontWeight: 700 } }, '怎麼從 YouTube 複製逐字稿？（電腦版 3 步驟）'),
      h('ol', { style: { paddingLeft: '1.3em', marginTop: '12px' } },
        h('li', {}, '在電腦打開 YouTube 影片，點影片下方的說明文字展開，往下找到「顯示轉錄稿」按鈕並按下。'),
        h('li', {}, '右側會出現逐字稿，用滑鼠從第一行拖曳到最後一行全部選取，按 Ctrl＋C（Mac 按 Cmd＋C）複製。'),
        h('li', {}, '回到這裡，在下方文字框按 Ctrl＋V 貼上，就會自動整理。')),
      h('p', { class: 'muted', style: { fontSize: '.88rem' } }, '找不到「顯示轉錄稿」代表這部影片沒有字幕，本工具不會自己編造內容。自己上傳的影片，也可以到 YouTube 工作室 →「字幕」下載 SRT 檔再匯入。'),
      field('（選用）貼上影片網址，可產生開啟連結與說明', ytInput, { wide: true }), ytInfo),
    h('div', { class: 'panel' }, h('h3', {}, '① 貼上逐字稿，或匯入字幕檔'),
      paste,
      h('div', { class: 'actions' },
        h('button', { class: 'btn', onclick: () => fileInput.click() }, '匯入字幕檔（SRT／VTT／TXT，可多選）'), fileInput,
        h('button', { class: 'btn', onclick: () => { paste.value = ''; sources = []; renderSources(); process(); } }, '清除')),
      srcList),
    settings,
    h('div', { class: 'panel' }, h('h3', {}, '③ 整理結果：檢視、搜尋、編輯、儲存'),
      h('div', { class: 'row', style: { justifyContent: 'space-between' } }, fmtSeg, stats),
      h('div', { style: { margin: '10px 0' } }, searchIn, searchOut),
      editor,
      h('div', { class: 'actions' },
        h('button', { class: 'btn primary', onclick: async () => { try { await navigator.clipboard.writeText(editor.value); toast('已複製完整內容'); } catch { editor.select(); document.execCommand('copy'); toast('已複製'); } } }, '一鍵複製'),
        h('button', { class: 'btn', onclick: () => exportAs('txt') }, '儲存 TXT…'),
        h('button', { class: 'btn', onclick: () => exportAs('srt') }, '儲存 SRT…'),
        h('button', { class: 'btn', onclick: () => exportAs('vtt') }, '儲存 VTT…'),
        h('button', { class: 'btn', onclick: () => exportAs('docx') }, '儲存 Word…'),
        h('button', { class: 'btn', onclick: () => exportAs('pdf') }, '列印／另存 PDF'),
        h('button', { class: 'btn', onclick: batchExport }, '多檔批次匯出 ZIP…'))));
}
