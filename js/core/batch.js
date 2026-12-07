// 統一的批次處理元件：多檔、拖曳、資料夾、進度、取消、重試、ZIP、命名規則
import { h, toast, formatBytes, savedPercent, downloadBlob, splitName, sanitizeName, nextFrame, saveAsFile, saveAllToFolder, canPickFile, canPickFolder, canShareFiles, shareFiles } from './ui.js';
import { getJSZip } from './loader.js';

let uid = 0;

export function createBatch(opts) {
  const o = Object.assign({
    accept: '*/*', multiple: true, folder: true, hint: '', startLabel: '開始處理',
    naming: true, defaultPattern: '{name}{n}', zipName: 'hsnu-toolbox.zip', sortable: false,
    filter: null, maxFiles: 500, warnBytes: 300 * 1024 * 1024, showThumbs: true,
  }, opts);
  const items = [];
  let running = false, cancelFlag = false, controller = null, combinedOutputs = [];
  let pattern = o.defaultPattern;

  const fileInput = h('input', { type: 'file', accept: o.accept, multiple: o.multiple, class: 'hidden', onchange: e => { addFiles([...e.target.files]); e.target.value = ''; } });
  const folderInput = h('input', { type: 'file', multiple: true, webkitdirectory: true, class: 'hidden', onchange: e => { addFiles([...e.target.files]); e.target.value = ''; } });
  const drop = h('div', { class: 'drop', tabindex: '0', role: 'button', 'aria-label': '選擇檔案或拖曳到此處' },
    h('b', {}, o.multiple ? '拖曳檔案到這裡，或點選選擇檔案' : '拖曳檔案到這裡，或點選選擇檔案'),
    h('small', {}, o.hint),
    h('div', { class: 'drop-btns' },
      h('button', { type: 'button', class: 'btn primary', onclick: e => { e.stopPropagation(); fileInput.click(); } }, '選擇檔案'),
      o.folder && o.multiple && 'webkitdirectory' in HTMLInputElement.prototype ? h('button', { type: 'button', class: 'btn', onclick: e => { e.stopPropagation(); folderInput.click(); } }, '選擇資料夾') : null,
    ));
  drop.addEventListener('click', () => fileInput.click());
  drop.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); } });
  drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', async e => {
    e.preventDefault(); drop.classList.remove('over');
    const files = await filesFromDrop(e.dataTransfer);
    addFiles(files);
  });

  const list = h('ul', { class: 'filelist' + (o.sortable ? ' sortable' : '') });
  const patternInput = h('input', { type: 'text', value: pattern, oninput: e => { pattern = e.target.value || '{name}'; } });
  const namingBox = o.naming ? h('div', { class: 'fields', style: { marginTop: '12px' } },
    h('label', { class: 'field wide' }, h('span', {}, '輸出檔名規則'), patternInput,
      h('small', { class: 'muted' }, '可用代碼：{name} 原檔名、{n} 流水號、{date} 今天日期。例如「{name}_壓縮」或「作品_{n}」'))) : null;

  const startBtn = h('button', { class: 'btn primary', onclick: () => start(false) }, o.startLabel);
  const cancelBtn = h('button', { class: 'btn danger hidden', onclick: cancel }, '取消處理');
  const retryBtn = h('button', { class: 'btn hidden', onclick: () => start(true) }, '重新處理失敗檔案');
  const ZIP_LABEL = canPickFile ? '儲存全部（ZIP）…' : '下載全部（ZIP）';
  const SAVE_LABEL = canPickFile ? '儲存…' : '下載';
  const zipBtn = h('button', { class: 'btn primary big', onclick: downloadZip }, ZIP_LABEL);
  const clearBtn = h('button', { class: 'btn', onclick: clearAll }, '清除全部');
  const bar = h('i');
  const progressAll = h('div', { class: 'progress-all hidden' }, bar);
  const summary = h('div', { class: 'summary' });
  const combinedBox = h('div', { class: 'actions' });
  const resultBox = h('div', { class: 'result hidden', role: 'region', 'aria-label': '處理結果', tabindex: '-1' });

  const el = h('div', {}, drop, fileInput, folderInput, list, namingBox,
    h('div', { class: 'actions' }, startBtn, cancelBtn, retryBtn, clearBtn), progressAll, summary, combinedBox, resultBox);

  function addFiles(files) {
    if (o.filter) files = files.filter(o.filter);
    if (!files.length) { toast('沒有可處理的檔案格式', 'err'); return; }
    if (!o.multiple) { clearAll(); files = files.slice(0, 1); }
    const room = o.maxFiles - items.length;
    if (files.length > room) toast(`一次最多 ${o.maxFiles} 個檔案，已略過多出的部分`, 'err');
    for (const f of files.slice(0, room)) {
      const it = { id: ++uid, file: f, status: 'wait', outputs: [], error: '', progress: 0 };
      items.push(it);
      it.el = renderItem(it);
      list.append(it.el);
    }
    const total = items.reduce((s, i) => s + i.file.size, 0);
    if (total > o.warnBytes) toast(`檔案總大小 ${formatBytes(total)}，手機或舊電腦處理可能較慢，會逐一處理以免當機`, '');
    updateSummary();
    o.onChange && o.onChange(items.map(i => i.file));
  }

  function renderItem(it) {
    const [, ext] = splitName(it.file.name);
    const thumb = h('div', { class: 'thumb' }, (ext || '?').toUpperCase().slice(0, 4));
    if (o.showThumbs && /^image\/(jpeg|png|webp|gif|bmp|avif)/.test(it.file.type) && it.file.size < 25e6) {
      it.thumbUrl = URL.createObjectURL(it.file);
      thumb.style.backgroundImage = `url("${it.thumbUrl}")`;
      thumb.textContent = '';
    }
    it.subEl = h('div', { class: 'sub' });
    it.barEl = h('i');
    it.outsEl = h('div', { class: 'outs' });
    const ops = h('div', { class: 'ops' });
    if (o.sortable) {
      ops.append(h('button', { class: 'btn small', 'aria-label': '上移', onclick: () => move(it, -1) }, '↑'),
        h('button', { class: 'btn small', 'aria-label': '下移', onclick: () => move(it, 1) }, '↓'));
    }
    ops.append(h('button', { class: 'btn small', 'aria-label': '移除 ' + it.file.name, onclick: () => remove(it) }, '移除'));
    const li = h('li', { class: 'fileitem' }, thumb,
      h('div', { class: 'meta' }, h('div', { class: 'name', title: it.file.name }, it.file.webkitRelativePath || it.file.name), it.subEl, h('div', { class: 'bar' }, it.barEl)),
      ops, it.outsEl);
    updateItem(it);
    return li;
  }

  function updateItem(it) {
    const size = formatBytes(it.file.size);
    const outSize = it.outputs.reduce((s, x) => s + x.blob.size, 0);
    let st = '';
    if (it.status === 'wait') st = '等待處理';
    else if (it.status === 'run') st = `處理中 ${Math.round(it.progress * 100)}%`;
    else if (it.status === 'ok') st = '';
    else if (it.status === 'cancel') st = '已取消';
    it.subEl.innerHTML = '';
    it.subEl.append(size);
    if (it.status === 'ok' && it.outputs.length && !o.combine) {
      it.subEl.append(' → ', h('span', { class: 'ok' }, formatBytes(outSize)), it.outputs.length > 1 ? `（${it.outputs.length} 個檔案）` : o.showSaving !== false ? '（' + savedPercent(it.file.size, outSize) + '）' : '');
    } else if (it.status === 'ok') it.subEl.append(' ・ ', h('span', { class: 'ok' }, '完成'));
    else if (it.status === 'err') it.subEl.append(' ・ ', h('span', { class: 'err' }, '失敗：' + it.error));
    else it.subEl.append(' ・ ' + st);
    if (it.note) it.subEl.append(h('div', {}, it.note));
    it.barEl.style.width = (it.status === 'ok' ? 100 : it.progress * 100) + '%';
    it.outsEl.innerHTML = '';
    if (!o.combine) for (const out of it.outputs) it.outsEl.append(downloadChip(out));
  }

  function downloadChip(out) {
    return h('span', { class: 'outfile' },
      h('span', { class: 'outname', title: out.name }, out.name),
      h('button', { class: 'chip', title: '儲存 ' + out.name, onclick: () => saveAsFile(out.blob, out.name) }, SAVE_LABEL));
  }

  // 完成後的醒目下載區
  function showResult(outs) {
    resultBox.innerHTML = '';
    if (!outs.length) { resultBox.classList.add('hidden'); return; }
    const total = outs.reduce((s, x) => s + x.blob.size, 0);
    const one = outs.length === 1;
    const btns = h('div', { class: 'result-btns' });
    if (one) btns.append(h('button', { class: 'btn primary big', onclick: () => saveAsFile(outs[0].blob, outs[0].name) }, canPickFile ? '儲存檔案…' : '下載檔案'));
    else btns.append(zipBtn);
    if (!one && canPickFolder) btns.append(h('button', { class: 'btn big', onclick: () => saveAllToFolder(outs) }, '全部存到資料夾…'));
    if (canShareFiles(outs)) btns.append(h('button', { class: 'btn big', onclick: () => shareFiles(outs) }, outs.every(o => /\.(jpe?g|png|webp)$/i.test(o.name)) ? '存到相簿／分享' : '分享／存到其他 App'));
    resultBox.append(
      h('div', { class: 'result-head' }, h('b', {}, '處理完成'), h('span', {}, `${outs.length} 個檔案・共 ${formatBytes(total)}`)),
      btns,
      h('p', { class: 'result-tip' }, canPickFile ? '按下後會跳出視窗，可以自己選擇要存在哪個資料夾、取什麼檔名。' + (one ? '' : '多個檔案會打包成一個 ZIP；選「全部存到資料夾」則不用解壓縮。')
        : (one ? '' : '多個檔案會打包成一個 ZIP。') + '這個瀏覽器不支援選擇位置，檔案會存到「下載」資料夾（iPhone：「檔案」App →「下載項目」）。建議電腦使用 Chrome 或 Edge。'));
    resultBox.classList.remove('hidden');
    resultBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function move(it, d) {
    const i = items.indexOf(it), j = i + d;
    if (j < 0 || j >= items.length) return;
    [items[i], items[j]] = [items[j], items[i]];
    list.innerHTML = '';
    items.forEach(x => list.append(x.el));
    o.onChange && o.onChange(items.map(i => i.file));
  }

  function remove(it) {
    if (running) return toast('處理中無法移除檔案', 'err');
    items.splice(items.indexOf(it), 1);
    it.el.remove();
    if (it.thumbUrl) URL.revokeObjectURL(it.thumbUrl);
    it.outputs = [];
    updateSummary();
    o.onChange && o.onChange(items.map(i => i.file));
  }

  function clearAll() {
    if (running) return toast('請先取消處理', 'err');
    for (const it of items) if (it.thumbUrl) URL.revokeObjectURL(it.thumbUrl);
    items.length = 0; combinedOutputs = [];
    list.innerHTML = ''; combinedBox.innerHTML = ''; resultBox.innerHTML = ''; resultBox.classList.add('hidden');
    progressAll.classList.add('hidden');
    updateSummary();
    o.onChange && o.onChange([]);
  }

  function cancel() { cancelFlag = true; controller && controller.abort(); }

  const today = () => { const d = new Date(); return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`; };
  function makeNamer(file, index) {
    const [base] = splitName(file.name);
    const digits = String(items.length).length < 2 ? 2 : String(items.length).length;
    return (ext, suffix = '') => {
      let n = pattern.replaceAll('{name}', base).replaceAll('{n}', String(index + 1).padStart(digits, '0')).replaceAll('{date}', today());
      return sanitizeName(n + suffix) + (ext ? '.' + ext : '');
    };
  }

  async function start(onlyFailed) {
    if (running) return;
    if (!items.length) return toast('請先加入檔案', 'err');
    if (o.validate) { const msg = o.validate(items.map(i => i.file)); if (msg) return toast(msg, 'err'); }
    running = true; cancelFlag = false;
    startBtn.disabled = true; cancelBtn.classList.remove('hidden'); retryBtn.classList.add('hidden'); resultBox.classList.add('hidden');
    progressAll.classList.remove('hidden'); bar.style.width = '0%';
    try {
      if (o.combine) await runCombined();
      else await runEach(onlyFailed);
    } finally {
      running = false; controller = null;
      startBtn.disabled = false; cancelBtn.classList.add('hidden');
      updateSummary();
    }
  }

  async function runEach(onlyFailed) {
    const todo = items.filter(it => onlyFailed ? it.status === 'err' || it.status === 'cancel' : true);
    let done = 0;
    for (const it of todo) {
      if (cancelFlag) { it.status = 'cancel'; updateItem(it); continue; }
      it.status = 'run'; it.progress = 0; it.outputs = []; it.error = ''; it.note = '';
      updateItem(it);
      controller = new AbortController();
      const ctx = {
        signal: controller.signal, index: items.indexOf(it), outName: makeNamer(it.file, items.indexOf(it)),
        progress: p => { it.progress = Math.min(1, p); updateItem(it); bar.style.width = ((done + it.progress) / todo.length * 100) + '%'; },
        note: t => { it.note = t; },
      };
      try {
        await nextFrame();
        const outs = await o.process(it.file, ctx);
        it.outputs = (outs || []).filter(Boolean);
        it.status = cancelFlag ? 'cancel' : 'ok';
      } catch (e) {
        console.error(e);
        if (cancelFlag || e.name === 'AbortError') it.status = 'cancel';
        else { it.status = 'err'; it.error = friendlyError(e); }
      }
      done++;
      updateItem(it);
      bar.style.width = (done / todo.length * 100) + '%';
      await nextFrame();
    }
    const failed = items.filter(i => i.status === 'err' || i.status === 'cancel').length;
    if (failed) retryBtn.classList.remove('hidden');
    const outsCount = items.reduce((s, i) => s + i.outputs.length, 0);
    zipBtn.classList.remove('hidden');
    showResult(items.flatMap(i => i.outputs));
    if (outsCount) toast(failed ? `完成，但有 ${failed} 個檔案未成功` : '全部處理完成');
  }

  async function runCombined() {
    controller = new AbortController();
    combinedBox.innerHTML = '';
    items.forEach(it => { it.status = 'run'; it.progress = 0; updateItem(it); });
    const ctx = {
      signal: controller.signal, outName: makeNamer(items[0].file, 0),
      progress: p => { bar.style.width = Math.min(100, p * 100) + '%'; },
      itemProgress: (i, p) => { const it = items[i]; if (it) { it.progress = p; updateItem(it); } },
      isCancelled: () => cancelFlag,
    };
    try {
      await nextFrame();
      combinedOutputs = (await o.combine(items.map(i => i.file), ctx)) || [];
      items.forEach(it => { it.status = 'ok'; updateItem(it); });
      bar.style.width = '100%';
      const total = combinedOutputs.reduce((s, x) => s + x.blob.size, 0);
      zipBtn.classList.remove('hidden');
      showResult(combinedOutputs);
      toast('處理完成');
    } catch (e) {
      console.error(e);
      const cancelled = cancelFlag || e.name === 'AbortError';
      items.forEach(it => { it.status = cancelled ? 'cancel' : 'err'; it.error = friendlyError(e); updateItem(it); });
      if (!cancelled) combinedBox.append(h('div', { class: 'note danger' }, '處理失敗：' + friendlyError(e)));
      retryBtn.classList.remove('hidden');
    }
  }

  async function downloadZip() {
    const outs = o.combine ? combinedOutputs : items.flatMap(i => i.outputs);
    if (!outs.length) return;
    const build = async () => {
      zipBtn.disabled = true; zipBtn.textContent = '打包中…';
      try {
        const JSZip = await getJSZip();
        const zip = new JSZip();
        const used = new Set();
        for (const out of outs) {
          let name = out.name, k = 1;
          while (used.has(name.toLowerCase())) { const [b, e] = splitName(out.name); name = `${b} (${++k})${e ? '.' + e : ''}`; }
          used.add(name.toLowerCase());
          zip.file(name, out.blob, { compression: /\.(jpe?g|png|webp|gif|pdf|zip|pptx|docx|xlsx|mp4)$/i.test(name) ? 'STORE' : 'DEFLATE' });
        }
        return await zip.generateAsync({ type: 'blob' }, m => { zipBtn.textContent = `打包中 ${Math.round(m.percent)}%`; });
      } finally { zipBtn.disabled = false; zipBtn.textContent = ZIP_LABEL; }
    };
    try { await saveAsFile(build, o.zipName); }
    catch (e) { toast('打包失敗：' + e.message, 'err'); }
  }

  function updateSummary() {
    summary.innerHTML = '';
    if (!items.length) return;
    const before = items.reduce((s, i) => s + i.file.size, 0);
    const okItems = items.filter(i => i.status === 'ok');
    const after = okItems.reduce((s, i) => s + i.outputs.reduce((a, x) => a + x.blob.size, 0), 0);
    const beforeOk = okItems.reduce((s, i) => s + i.file.size, 0);
    summary.append(h('span', {}, '檔案數 ', h('b', {}, items.length)), h('span', {}, '原始大小 ', h('b', {}, formatBytes(before))));
    if (okItems.length && !o.combine) {
      summary.append(h('span', {}, '成功 ', h('b', {}, okItems.length)), h('span', {}, '處理後 ', h('b', {}, formatBytes(after))));
      if (o.showSaving !== false) summary.append(h('span', {}, h('b', {}, savedPercent(beforeOk, after))));
    }
    const failed = items.filter(i => i.status === 'err').length;
    if (failed) summary.append(h('span', { style: { color: 'var(--danger)' } }, '失敗 ', h('b', {}, failed)));
  }

  // 依外部指定的檔案順序重新排列（例如在預覽圖上拖曳換位置）
  function setOrder(files) {
    const next = files.map(f => items.find(it => it.file === f)).filter(Boolean);
    if (next.length !== items.length) return;
    items.splice(0, items.length, ...next);
    list.innerHTML = ''; items.forEach(x => list.append(x.el));
    o.onChange && o.onChange(items.map(i => i.file));
  }
  return { el, getFiles: () => items.map(i => i.file), addFiles, clear: clearAll, setOrder };
}

export function friendlyError(e) {
  const m = (e && e.message) || String(e);
  if (/encrypt/i.test(m)) return '檔案有密碼保護，請先解除密碼';
  if (/memory|allocation|RangeError/i.test(m)) return '記憶體不足，請減少檔案數量或改用電腦處理';
  return m;
}

async function filesFromDrop(dt) {
  const out = [];
  const entries = [...(dt.items || [])].map(i => i.webkitGetAsEntry && i.webkitGetAsEntry()).filter(Boolean);
  if (!entries.length) return [...dt.files];
  async function walk(entry, path) {
    if (entry.isFile) {
      const f = await new Promise((res, rej) => entry.file(res, rej));
      out.push(f);
    } else if (entry.isDirectory) {
      const reader = entry.createReader();
      let batch;
      do {
        batch = await new Promise((res, rej) => reader.readEntries(res, rej));
        for (const e of batch) await walk(e, path + entry.name + '/');
      } while (batch.length);
    }
  }
  for (const e of entries) await walk(e, '');
  return out;
}
