// 本機語音轉逐字稿（試驗版）：Whisper 在瀏覽器執行；適合上課、會議等短時間錄音
import { h, toolHeader, field, select, checkbox, toast, saveAsFile, splitName, formatBytes } from '../core/ui.js';
import { MEDIA_ACCEPT, isMedia, convert, createRangePicker, fmtTime } from '../core/media.js';
import { getOpenCC } from '../core/loader.js';
import { makeDocx } from '../core/docx-lite.js';

const WORKER_URL = new URL('../workers/whisper-worker.js' + new URL(import.meta.url).search, import.meta.url);
const MODEL_INFO = {
  base: '快速（約 80 MB）：中文錯字較多，適合抓大意、手機短錄音',
  small: '建議（約 250 MB）：中文堪用，上課、會議錄音',
  turbo: '最準（約 600 MB 以上）：需要支援 WebGPU 的電腦（Chrome／Edge）',
};

async function hasWebGPU() {
  try { return !!(navigator.gpu && await navigator.gpu.requestAdapter()); } catch { return false; }
}

// 解碼成 16kHz 單聲道
async function decodeTo16k(file) {
  const AC = window.AudioContext || window.webkitAudioContext;
  const read = async blob => {
    const ctx = new AC({ sampleRate: 16000 });
    try {
      const buf = await ctx.decodeAudioData(await blob.arrayBuffer());
      const n = buf.length, out = new Float32Array(n);
      for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < n; i++) out[i] += d[i] / buf.numberOfChannels; }
      return out;
    } finally { ctx.close?.(); }
  };
  try { return await read(file); }
  catch {
    // 瀏覽器無法直接解碼時，先在本機轉成 WAV 再讀
    const wav = await convert(file, { format: MB => new MB.WavOutputFormat(), mime: 'audio/wav', video: { discard: true }, audio: { codec: 'pcm-s16', numberOfChannels: 1, sampleRate: 16000 } });
    return read(wav);
  }
}

const srtTime = s => { const ms = Math.round(s * 1000), hh = Math.floor(ms / 3600000), mm = Math.floor(ms / 60000) % 60, ss = Math.floor(ms / 1000) % 60; return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')},${String(ms % 1000).padStart(3, '0')}`; };

export function render(root, t) {
  const s = { model: 'small', lang: 'zh', trad: true, stamps: false };
  let file = null, segs = [], worker = null, running = false, gpu = false, abortRun = null;

  root.append(toolHeader(t, { net: true, badgeText: '錄音不上傳・首次需下載模型', extra: '把上課、會議等錄音或影片轉成逐字稿。辨識在你的裝置上進行，錄音不會上傳；第一次使用需要下載語音辨識模型（建議用 Wi-Fi），之後會留在瀏覽器裡。' }));

  root.append(h('div', { class: 'result warn-box', style: { marginBottom: '16px' } },
    h('b', {}, '試驗功能・請務必再確認內容'),
    h('ul', {},
      h('li', {}, '適合 60 分鐘以內的上課、會議、訪談錄音；更長的錄音建議先剪成幾段。'),
      h('li', {}, 'AI 辨識結果是「草稿」：人名、專有名詞、數字、中英夾雜的地方常會錯，正式使用（會議紀錄、公告、成績相關）前請一定要對照錄音校對。'),
      h('li', {}, '速度取決於裝置：新的電腦（支援 WebGPU）較快；一般電腦可能和錄音一樣長甚至更久；手機只建議幾分鐘的短錄音。'),
      h('li', {}, '處理期間請不要關閉或切換掉這個分頁。'))));

  const modelHint = h('small', { class: 'muted' }, MODEL_INFO[s.model]);
  const modelSel = select([['base', '快速'], ['small', '建議'], ['turbo', '最準（需 WebGPU）']], s.model, v => { s.model = v; modelHint.textContent = MODEL_INFO[v]; });
  const gpuInfo = h('small', { class: 'muted' }, '偵測裝置中…');
  hasWebGPU().then(ok => { gpu = ok; gpuInfo.textContent = ok ? '✓ 這台裝置支援 WebGPU，速度較快' : '這台裝置不支援 WebGPU，會用一般模式（較慢），建議選「快速」或「建議」'; if (!ok) modelSel.querySelector('option[value="turbo"]').disabled = true; });

  const range = createRangePicker({ label: '只轉其中一段（選填，可先試 1–2 分鐘看效果）' });
  const pick = h('input', { type: 'file', accept: MEDIA_ACCEPT, class: 'hidden', onchange: e => { setFile(e.target.files[0]); e.target.value = ''; } });
  const fileInfo = h('div', { class: 'muted', style: { fontSize: '.88rem', marginTop: '8px' } });
  const drop = h('div', { class: 'drop', role: 'button', tabindex: '0', onclick: () => pick.click() }, h('b', {}, '選擇或拖曳錄音／影片'), h('small', {}, 'MP3、M4A（iPhone 錄音）、WAV、MP4、MOV…'), pick);
  drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('over'); setFile(e.dataTransfer.files[0]); });
  function setFile(f) {
    if (!f) return;
    if (!isMedia(f)) { toast('請選擇錄音或影片檔', 'err'); return; }
    file = f; range.setFile(f); fileInfo.textContent = `${f.name}（${formatBytes(f.size)}）`;
  }

  const bar = h('div', { class: 'progress-all' }, h('i', {}));
  const status = h('div', { class: 'muted', style: { fontSize: '.88rem', marginTop: '6px' } });
  const startBtn = h('button', { class: 'btn primary', onclick: start }, '開始轉逐字稿');
  const cancelBtn = h('button', { class: 'btn hidden', onclick: stop }, '取消');

  const settings = h('div', { class: 'panel' }, drop, fileInfo,
    h('div', { class: 'fields', style: { marginTop: '14px' } },
      h('div', { class: 'field' }, h('span', {}, '模型'), modelSel, modelHint),
      field('語言', select([['zh', '中文'], ['en', '英文'], ['ja', '日文'], ['', '自動判斷']], s.lang, v => { s.lang = v; })),
      h('div', { class: 'field' }, h('span', {}, ' '), checkbox('轉成繁體中文', s.trad, v => { s.trad = v; refresh(); }), checkbox('文字稿加上時間', s.stamps, v => { s.stamps = v; refresh(); }))),
    gpuInfo,
    h('div', { class: 'actions' }, startBtn, cancelBtn), bar, status);

  // 結果
  const area = h('textarea', { class: 'text-out', rows: 16, placeholder: '逐字稿會一段一段出現在這裡，可以直接修改' });
  let cc = null;
  const conv = txt => (s.trad && cc ? cc(txt) : txt);
  const lineOf = sg => (s.stamps ? `[${fmtTime(sg.start)}] ` : '') + conv(sg.text);
  function refresh() { area.value = segs.map(lineOf).join(s.stamps ? '\n' : (s.lang === 'en' ? ' ' : '\n')); }
  const name = () => (file ? splitName(file.name)[0] : '逐字稿') + '_逐字稿';
  const outPanel = h('div', { class: 'panel hidden' },
    h('div', { class: 'row', style: { justifyContent: 'space-between' } }, h('h3', { style: { margin: 0 } }, '逐字稿（請對照錄音校對）'),
      h('button', { class: 'btn small', onclick: async () => { try { await navigator.clipboard.writeText(area.value); toast('已複製'); } catch { area.select(); } } }, '複製全部')),
    area,
    h('div', { class: 'actions' },
      h('button', { class: 'btn', onclick: () => saveAsFile(new Blob(['﻿' + area.value.replace(/\n/g, '\r\n')], { type: 'text/plain;charset=utf-8' }), name() + '.txt') }, '存成 TXT…'),
      h('button', { class: 'btn', onclick: () => saveAsFile(() => makeDocx(name(), area.value), name() + '.docx') }, '存成 Word…'),
      h('button', { class: 'btn', title: '可上傳 YouTube 當字幕', onclick: () => saveAsFile(new Blob([segs.map((sg, i) => `${i + 1}\n${srtTime(sg.start)} --> ${srtTime(Math.max(sg.end, sg.start + 0.5))}\n${conv(sg.text)}\n`).join('\n')], { type: 'text/plain;charset=utf-8' }), name() + '.srt') }, '存成字幕 SRT…')),
    h('p', { class: 'muted', style: { fontSize: '.82rem' } }, '注意：在上方文字框修改的內容只會存進 TXT 與 Word；SRT 字幕使用原始辨識結果。'));

  async function start() {
    if (!file) { toast('請先選擇錄音或影片'); return; }
    if (running) return;
    running = true; startBtn.disabled = true; cancelBtn.classList.remove('hidden'); segs = []; area.value = ''; outPanel.classList.remove('hidden');
    bar.firstChild.style.width = '0%';
    try {
      if (s.trad && s.lang !== 'en' && !cc) { try { const O = await getOpenCC(); cc = O.Converter({ from: 'cn', to: 'tw' }); } catch { cc = null; } }
      status.textContent = '讀取音訊中…';
      let audio = await decodeTo16k(file);
      const r = range.get();
      if (r) audio = audio.slice(Math.floor(r.start * 16000), Math.floor(r.end * 16000));
      const mins = audio.length / 16000 / 60;
      if (mins > 60) toast(`這段錄音約 ${Math.round(mins)} 分鐘，處理可能需要很久；建議先剪成幾段`, 'err');
      worker = new Worker(WORKER_URL, { type: 'module' });
      const t0 = performance.now();
      await new Promise((resolve, reject) => {
        abortRun = () => reject(new Error('已取消'));
        worker.onmessage = e => {
          const m = e.data;
          if (m.type === 'status') status.textContent = m.text;
          else if (m.type === 'download') { status.textContent = `下載模型 ${formatBytes(m.loaded)} / ${formatBytes(m.total)}（只有第一次需要）`; bar.firstChild.style.width = Math.round(m.loaded / m.total * 100) + '%'; }
          else if (m.type === 'progress') {
            if (m.segs) { segs.push(...m.segs); refresh(); area.scrollTop = area.scrollHeight; }
            bar.firstChild.style.width = Math.round(m.done * 100) + '%';
            const el = (performance.now() - t0) / 1000;
            status.textContent = `辨識中 ${Math.round(m.done * 100)}%（已處理 ${fmtTime(m.done * audio.length / 16000)} / ${fmtTime(audio.length / 16000)}，經過 ${fmtTime(el)}）`;
          } else if (m.type === 'done') resolve();
          else if (m.type === 'error') reject(new Error(m.message));
        };
        worker.onerror = e => reject(new Error('語音辨識程式載入失敗，請確認網路連線後再試（第一次使用需要下載）' + (e.message ? '：' + e.message : '')));
        worker.postMessage({ type: 'run', audio, model: s.model, device: gpu ? 'webgpu' : 'wasm', language: s.lang || null }, [audio.buffer]);
      });
      bar.firstChild.style.width = '100%';
      status.textContent = segs.length ? `完成，共 ${segs.length} 段。請對照錄音校對後再使用。` : '沒有辨識到語音內容。';
      if (segs.length) toast('逐字稿完成，請記得校對');
    } catch (e) {
      if (/Failed to fetch|NetworkError|Load failed|importing a module/i.test(e.message)) e = new Error('無法下載語音辨識程式或模型，請確認網路連線（第一次使用需要連網）後再試');
      status.textContent = /取消/.test(e.message) ? '已取消。已辨識的部分仍保留在下方。' : '發生錯誤：' + e.message;
      if (!/取消/.test(e.message)) toast(e.message, 'err');
    } finally {
      worker?.terminate(); worker = null; running = false; startBtn.disabled = false; cancelBtn.classList.add('hidden');
    }
  }
  function stop() { abortRun?.(); abortRun = null; }

  root.append(h('div', { class: 'layout-2' }, settings, h('div', { class: 'panel' }, h('h3', { style: { marginTop: 0 } }, '試聽與選段'), range.el,
    h('p', { class: 'muted', style: { fontSize: '.85rem' } }, '建議第一次先選 1–2 分鐘試試看準確度與速度，再轉整段。'))));
  root.append(outPanel);
}
