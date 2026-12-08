// 影片轉 GIF：選一段、設定寬度與影格率，本機產生 GIF（gifenc，MIT）
import { h, toolHeader, field, select, checkbox, formatBytes } from '../core/ui.js';
import { createBatch } from '../core/batch.js';
import { VIDEO_ACCEPT, webCodecsSupported, UNSUPPORTED_MSG, getMB, createRangePicker } from '../core/media.js';

const GIFENC_URL = new URL('../../vendor/gifenc/index.js', import.meta.url).href;
const MAX_LEN = 20;

export function render(root, t) {
  const s = { width: 480, fps: 10, colors: 256, speed: 1, loop: true };
  root.append(toolHeader(t, { extra: '把影片的一小段做成 GIF 動圖，方便放進簡報、Google 簡報或通訊軟體。全部在你的裝置上處理。' }));
  if (!webCodecsSupported()) root.append(h('div', { class: 'result err', style: { marginBottom: '16px' } }, UNSUPPORTED_MSG));

  const est = h('small', { class: 'muted' });
  const range = createRangePicker({ label: `選擇要做成 GIF 的片段（最長 ${MAX_LEN} 秒；不填就從頭取 ${MAX_LEN} 秒內）`, maxLen: MAX_LEN });
  const settings = h('div', { class: 'panel' },
    h('h3', {}, '設定'),
    h('div', { class: 'fields' },
      field('寬度', select([[320, '320 px（最小）'], [480, '480 px（建議）'], [640, '640 px'], [800, '800 px'], [1080, '1080 px（很大）']], s.width, v => { s.width = +v; })),
      field('流暢度', select([[6, '6 fps（最小）'], [8, '8 fps'], [10, '10 fps（建議）'], [15, '15 fps（流暢）'], [20, '20 fps']], s.fps, v => { s.fps = +v; })),
      field('顏色數', select([[256, '256 色（最好）'], [128, '128 色'], [64, '64 色（較小）'], [32, '32 色（最小）']], s.colors, v => { s.colors = +v; })),
      field('播放速度', select([[0.5, '0.5 倍（慢動作）'], [1, '原速'], [1.5, '1.5 倍'], [2, '2 倍'], [4, '4 倍（縮時）']], s.speed, v => { s.speed = +v; })),
      h('div', { class: 'field' }, h('span', {}, ' '), checkbox('重複播放', s.loop, v => { s.loop = v; }))),
    h('p', { class: 'muted', style: { fontSize: '.82rem', marginTop: '10px' } }, 'GIF 檔案通常比影片大很多：建議 10 秒以內、寬 480 px。只要給人看的話，「影片壓縮與轉檔」做成 MP4 會更清楚也更小。'), est);

  let first = null;
  const batch = createBatch({
    accept: VIDEO_ACCEPT, hint: '一次一個影片（MP4、MOV、WebM…）', multiple: false, folder: false, showThumbs: false, warnBytes: 4 * 1024 * 1024 * 1024,
    filter: f => /^video\//.test(f.type) || /\.(mp4|mov|m4v|webm|mkv)$/i.test(f.name),
    validate: () => (webCodecsSupported() ? '' : UNSUPPORTED_MSG),
    onChange: files => { if (files[0] !== first) { first = files[0] || null; range.setFile(first); } },
    process: async (file, ctx) => {
      const MB = await getMB();
      const { GIFEncoder, quantize, applyPalette } = await import(GIFENC_URL);
      const input = new MB.Input({ formats: MB.ALL_FORMATS, source: new MB.BlobSource(file) });
      try {
        const track = await input.getPrimaryVideoTrack();
        if (!track) throw new Error('這個檔案沒有影像');
        if (!(await track.canDecode())) throw new Error('這個瀏覽器無法解碼此影片格式，請換用最新版 Chrome／Edge');
        const dur = await input.computeDuration();
        const r = range.get() || { start: 0, end: Math.min(dur, MAX_LEN) };
        const start = Math.max(0, r.start), end = Math.min(dur, r.end, start + MAX_LEN);
        const dw = await track.getDisplayWidth(), dh = await track.getDisplayHeight();
        const W = Math.min(s.width, dw), H = Math.round(dh * W / dw);
        const step = 1 / s.fps * s.speed, times = [];
        for (let tt = start; tt < end - 1e-6; tt += step) times.push(tt);
        if (!times.length) times.push(start);
        if (times.length > 600) throw new Error('影格太多，請縮短片段或降低流暢度');
        const sink = new MB.CanvasSink(track, { width: W, height: H, fit: 'fill', poolSize: 1 });
        const frames = [];
        let i = 0;
        for await (const wc of sink.canvasesAtTimestamps(times)) {
          if (ctx.signal.aborted) throw new DOMException('取消', 'AbortError');
          const c = wc ? wc.canvas : null;
          if (c) frames.push(c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data);
          ctx.progress(0.6 * (++i / times.length));
        }
        if (!frames.length) throw new Error('無法讀取影格');
        // 共用調色盤（取樣多張影格），減少閃爍也讓檔案較小
        const sampleN = Math.min(frames.length, 8), per = W * H * 4;
        const sample = new Uint8ClampedArray(per * sampleN);
        for (let k = 0; k < sampleN; k++) sample.set(frames[Math.floor(k * frames.length / sampleN)], k * per);
        const palette = quantize(sample, s.colors, { format: 'rgb565' });
        const gif = GIFEncoder();
        const delay = Math.round(1000 / s.fps);
        for (let k = 0; k < frames.length; k++) {
          if (ctx.signal.aborted) throw new DOMException('取消', 'AbortError');
          const index = applyPalette(frames[k], palette, 'rgb565');
          gif.writeFrame(index, W, H, k === 0 ? { palette, delay, repeat: s.loop ? 0 : -1 } : { delay });
          ctx.progress(0.6 + 0.4 * (k + 1) / frames.length);
          if (k % 10 === 0) await new Promise(res => setTimeout(res, 0));
        }
        gif.finish();
        const blob = new Blob([gif.bytes()], { type: 'image/gif' });
        ctx.note(`${frames.length} 張影格・${W}×${H}・${formatBytes(blob.size)}`);
        return [{ name: ctx.outName('gif'), blob }];
      } finally { input.dispose?.(); }
    },
  });

  root.append(h('div', { class: 'layout-2' }, settings, h('div', { class: 'panel' }, h('h3', { style: { marginTop: 0 } }, '預覽與選段'), range.el,
    h('p', { class: 'muted', style: { fontSize: '.85rem' } }, '加入影片後在這裡播放，拖到想要的位置按「設為目前位置」設定開始與結束。'))));
  root.append(h('div', { class: 'panel' }, batch.el));
}
