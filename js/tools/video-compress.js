// 影片壓縮與轉檔：本機 WebCodecs，支援解析度、畫質、格式、剪一段、旋轉、去除聲音、批次
import { h, toolHeader, field, select, checkbox, formatBytes } from '../core/ui.js';
import { createBatch } from '../core/batch.js';
import { VIDEO_ACCEPT, webCodecsSupported, UNSUPPORTED_MSG, probe, convert, createRangePicker } from '../core/media.js';

const PRESETS = {
  line: { res: 720, q: 'medium', label: '傳 LINE／Email（720p、中畫質）' },
  classroom: { res: 1080, q: 'medium', label: '上課播放（1080p、中畫質）' },
  small: { res: 480, q: 'low', label: '盡量小（480p、低畫質）' },
  keep: { res: 0, q: 'high', label: '保留原尺寸、高畫質' },
};

export function render(root, t) {
  const s = { preset: 'line', res: 720, q: 'medium', format: 'mp4', mute: false, rotate: 0, fps: 0 };
  root.append(toolHeader(t, { extra: '把手機拍的大影片變小、轉成 MP4，或只剪出其中一段。全部在你的裝置上處理，影片不會上傳。' }));
  if (!webCodecsSupported()) root.append(h('div', { class: 'result err', style: { marginBottom: '16px' } }, UNSUPPORTED_MSG));

  const resSel = select([[0, '原始尺寸'], [2160, '4K（2160p）'], [1080, '1080p'], [720, '720p'], [480, '480p'], [360, '360p']], s.res, v => { s.res = +v; custom(); });
  const qSel = select([['very-high', '很高'], ['high', '高'], ['medium', '中（建議）'], ['low', '低'], ['very-low', '很低']], s.q, v => { s.q = v; custom(); });
  const presetSel = select([...Object.entries(PRESETS).map(([k, v]) => [k, v.label]), ['custom', '自訂']], s.preset, v => {
    s.preset = v; if (PRESETS[v]) { s.res = PRESETS[v].res; s.q = PRESETS[v].q; resSel.value = s.res; qSel.value = s.q; }
  });
  function custom() { s.preset = 'custom'; presetSel.value = 'custom'; }

  const range = createRangePicker({ label: '只轉換其中一段（選填，只套用到第一個影片；不填就是整段）' });
  const settings = h('div', { class: 'panel' },
    h('h3', {}, '設定'),
    h('div', { class: 'fields' },
      field('用途', presetSel, { wide: true }),
      field('解析度（短邊）', resSel),
      field('畫質', qSel),
      field('輸出格式', select([['mp4', 'MP4（最通用）'], ['webm', 'WebM']], s.format, v => { s.format = v; })),
      field('旋轉', select([[0, '不旋轉'], [90, '順時針 90°'], [180, '180°'], [270, '逆時針 90°']], s.rotate, v => { s.rotate = +v; })),
      field('影格率', select([[0, '維持原本'], [30, '30 fps'], [24, '24 fps'], [15, '15 fps（更小）']], s.fps, v => { s.fps = +v; })),
      h('div', { class: 'field' }, h('span', {}, ' '), checkbox('去除聲音', s.mute, v => { s.mute = v; }))),
    h('p', { class: 'muted', style: { fontSize: '.82rem', marginTop: '10px' } }, '小提醒：處理速度取決於裝置效能，10 分鐘的 1080p 影片在一般筆電約需數分鐘；處理時請不要關閉分頁。'));

  let first = null;
  const batch = createBatch({
    accept: VIDEO_ACCEPT, hint: '支援 MP4、MOV（iPhone）、WebM、MKV 等，可一次多個', warnBytes: 4 * 1024 * 1024 * 1024, showThumbs: false,
    filter: f => /^video\//.test(f.type) || /\.(mp4|mov|m4v|webm|mkv|ts|mts|avi)$/i.test(f.name),
    validate: () => (webCodecsSupported() ? '' : UNSUPPORTED_MSG),
    onChange: files => { if (files[0] !== first) { first = files[0] || null; range.setFile(first); } },
    process: async (file, ctx) => {
      const info = await probe(file);
      if (!info.hasVideo) throw new Error('這個檔案沒有影像，若只要聲音請用「擷取音訊／音訊轉檔」');
      const short = Math.min(info.width, info.height);
      const video = MB => {
        const v = { quality: new MB.Quality(s.q), forceTranscode: true };
        if (s.res && short > s.res) { const k = s.res / short; v.width = Math.round(info.width * k / 2) * 2; v.height = Math.round(info.height * k / 2) * 2; v.fit = 'fill'; }
        if (s.rotate) v.rotate = s.rotate;
        if (s.fps) v.frameRate = s.fps;
        if (s.format === 'mp4') v.codec = 'avc';
        return v;
      };
      const audio = s.mute ? { discard: true } : (s.format === 'webm' ? { codec: 'opus' } : {});
      const trim = file === first ? range.get() : null;
      const blob = await convert(file, {
        format: MB => (s.format === 'mp4' ? new MB.Mp4OutputFormat({ fastStart: 'in-memory' }) : new MB.WebMOutputFormat()),
        mime: s.format === 'mp4' ? 'video/mp4' : 'video/webm',
        video, audio, trim, signal: ctx.signal, onProgress: p => ctx.progress(p),
      });
      if (blob.droppedTracks) ctx.note('部分音軌無法轉換已略過');
      if (blob.size >= file.size && !trim && s.format === 'mp4' && /mp4$/i.test(file.name)) ctx.note('原檔已經很精簡，壓縮後沒有變小，可改選較低畫質或解析度');
      return [{ name: ctx.outName(s.format), blob }];
    },
  });

  root.append(h('div', { class: 'layout-2' }, settings, h('div', { class: 'panel' }, h('h3', { style: { marginTop: 0 } }, '預覽與剪輯'), range.el,
    h('p', { class: 'muted', style: { fontSize: '.85rem' } }, '加入影片後可在這裡預覽，拖到想要的位置按「設為目前位置」就能只輸出那一段。'))));
  root.append(h('div', { class: 'panel' }, batch.el));
}
