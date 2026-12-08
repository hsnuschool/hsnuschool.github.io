// 影音共用：Mediabunny（本機 WebCodecs 轉檔，不上傳）
import { h } from './ui.js';
const MB_URL = new URL('../../vendor/mediabunny/src/index.js', import.meta.url).href;
const MP3_URL = new URL('../../vendor/mediabunny/mp3/index.js', import.meta.url).href;
let mbP = null, mp3P = null;

export const VIDEO_ACCEPT = 'video/*,.mp4,.mov,.m4v,.webm,.mkv,.avi,.ts,.mts';
export const MEDIA_ACCEPT = 'video/*,audio/*,.mp4,.mov,.m4v,.webm,.mkv,.mp3,.m4a,.aac,.wav,.ogg,.opus,.flac';
export const isMedia = f => /^(video|audio)\//.test(f.type) || /\.(mp4|mov|m4v|webm|mkv|ts|mts|mp3|m4a|aac|wav|ogg|opus|flac)$/i.test(f.name);

export function webCodecsSupported() { return typeof window.VideoDecoder === 'function' && typeof window.VideoEncoder === 'function'; }
export function audioCodecsSupported() { return typeof window.AudioDecoder === 'function'; }
export const UNSUPPORTED_MSG = '這個瀏覽器不支援本機影音轉檔（WebCodecs）。請改用最新版 Chrome、Edge，或 iPhone／Mac 的 Safari 17 以上。';

export function getMB() { return (mbP ||= import(MB_URL)); }
export async function getMBWithMp3() {
  const MB = await getMB();
  if (!mp3P) mp3P = import(MP3_URL).then(m => { m.registerMp3Encoder(); return true; });
  await mp3P;
  return MB;
}

// 讀取影音基本資訊
export async function probe(file) {
  const MB = await getMB();
  const input = new MB.Input({ formats: MB.ALL_FORMATS, source: new MB.BlobSource(file) });
  try {
    const duration = await input.computeDuration();
    const v = await input.getPrimaryVideoTrack();
    const a = await input.getPrimaryAudioTrack();
    const info = { duration, hasVideo: !!v, hasAudio: !!a };
    if (v) { info.width = await v.getDisplayWidth(); info.height = await v.getDisplayHeight(); }
    return info;
  } finally { input.dispose?.(); }
}

// 執行轉檔；回傳 Blob
export async function convert(file, { format, mime, video, audio, trim, onProgress, signal, mp3 = false }) {
  const MB = mp3 ? await getMBWithMp3() : await getMB();
  const input = new MB.Input({ formats: MB.ALL_FORMATS, source: new MB.BlobSource(file) });
  const fmt = typeof format === 'function' ? format(MB) : format;
  const output = new MB.Output({ format: fmt, target: new MB.BufferTarget() });
  const opts = { input, output };
  if (video) opts.video = typeof video === 'function' ? video(MB) : video;
  if (audio) opts.audio = typeof audio === 'function' ? audio(MB) : audio;
  if (trim) opts.trim = trim;
  const conv = await MB.Conversion.init(opts);
  if (!conv.isValid) {
    const why = conv.discardedTracks.map(d => d.reason).join(', ');
    throw new Error(/no_encodable_target_codec|undecodable_source_codec/.test(why)
      ? '這個瀏覽器無法處理此檔案的影音格式，請換用最新版 Chrome／Edge 再試' : '無法轉換這個檔案（' + why + '）');
  }
  const dropped = conv.discardedTracks.filter(d => d.reason !== 'discarded_by_user');
  if (onProgress) conv.onProgress = onProgress;
  const onAbort = () => conv.cancel();
  signal?.addEventListener('abort', onAbort);
  try { await conv.execute(); }
  catch (e) { if (signal?.aborted || e.name === 'ConversionCanceledError') throw new DOMException('取消', 'AbortError'); throw e; }
  finally { signal?.removeEventListener('abort', onAbort); input.dispose?.(); }
  const blob = new Blob([output.target.buffer], { type: mime || fmt.mimeType || 'application/octet-stream' });
  blob.droppedTracks = dropped.length;
  return blob;
}

export function fmtTime(s) {
  if (!isFinite(s)) return '--:--';
  const m = Math.floor(s / 60), sec = s - m * 60;
  return `${m}:${sec.toFixed(1).padStart(4, '0')}`;
}
export function parseTime(t) {
  t = String(t || '').trim(); if (!t) return null;
  const parts = t.split(':').map(Number);
  if (parts.some(isNaN)) return null;
  return parts.reduce((acc, v) => acc * 60 + v, 0);
}

// 時間區段選擇器：預覽影片＋開始／結束（可「設為目前位置」）
export function createRangePicker({ label = '只轉換其中一段（選填）', maxLen = null } = {}) {
  const video = h('video', { controls: true, playsinline: true, preload: 'metadata', class: 'media-preview' });
  const startIn = h('input', { type: 'text', inputmode: 'decimal', placeholder: '0:00', style: { width: '110px' } });
  const endIn = h('input', { type: 'text', inputmode: 'decimal', placeholder: '結尾', style: { width: '110px' } });
  const info = h('small', { class: 'muted' });
  let url = null, dur = 0;
  const setNow = inp => { inp.value = fmtTime(video.currentTime); update(); };
  function update() {
    const r = get();
    info.textContent = dur ? `影片長度 ${fmtTime(dur)}` + (r ? `・選取 ${fmtTime(r.start)} – ${fmtTime(r.end)}（${(r.end - r.start).toFixed(1)} 秒）` : '・目前為整段') : '';
  }
  function get() {
    const s = parseTime(startIn.value), e = parseTime(endIn.value);
    if (s == null && e == null && !maxLen) return null;
    let start = Math.max(0, s ?? 0), end = Math.min(dur || Infinity, e ?? (maxLen ? start + maxLen : dur || Infinity));
    if (maxLen && end - start > maxLen) end = start + maxLen;
    if (!(end > start)) return null;
    return { start, end };
  }
  startIn.addEventListener('input', update); endIn.addEventListener('input', update);
  video.addEventListener('loadedmetadata', () => { dur = video.duration; update(); });
  const el = h('div', { class: 'range-picker hidden' },
    video,
    h('div', { class: 'muted', style: { fontSize: '.85rem', margin: '10px 0 6px', fontWeight: 700 } }, label),
    h('div', { class: 'row' },
      h('label', { class: 'row', style: { gap: '6px' } }, '開始', startIn), h('button', { class: 'btn small', type: 'button', onclick: () => setNow(startIn) }, '設為目前位置'),
      h('label', { class: 'row', style: { gap: '6px' } }, '結束', endIn), h('button', { class: 'btn small', type: 'button', onclick: () => setNow(endIn) }, '設為目前位置')),
    info);
  return {
    el, video, get, get duration() { return dur; },
    setFile(f) {
      if (url) URL.revokeObjectURL(url);
      startIn.value = endIn.value = ''; dur = 0; info.textContent = '';
      if (!f) { el.classList.add('hidden'); video.removeAttribute('src'); url = null; return; }
      url = URL.createObjectURL(f); video.src = url; el.classList.remove('hidden');
    },
  };
}
