// 擷取音訊／音訊轉檔：影片取出聲音、音檔互轉（MP3、WAV、M4A），可剪一段、轉單聲道
import { h, toolHeader, field, select, checkbox } from '../core/ui.js';
import { createBatch } from '../core/batch.js';
import { MEDIA_ACCEPT, isMedia, audioCodecsSupported, probe, convert, createRangePicker } from '../core/media.js';

export function render(root, t) {
  const s = { format: 'mp3', kbps: 192, mono: false };
  root.append(toolHeader(t, { extra: '從影片取出聲音，或把音檔轉成 MP3、WAV、M4A。適合把上課錄影變成錄音檔、把配樂剪成需要的長度。全部在你的裝置上處理，不會上傳。' }));
  if (!audioCodecsSupported()) root.append(h('div', { class: 'result err', style: { marginBottom: '16px' } }, '這個瀏覽器不支援本機音訊轉檔。請改用最新版 Chrome、Edge 或 Safari。'));

  const kbpsSel = select([[96, '96 kbps（語音、最小）'], [128, '128 kbps'], [192, '192 kbps（建議）'], [256, '256 kbps'], [320, '320 kbps（最高）']], s.kbps, v => { s.kbps = +v; });
  const kbpsRow = field('音質', kbpsSel);
  const range = createRangePicker({ label: '只擷取其中一段（選填，只套用到第一個檔案）' });

  const settings = h('div', { class: 'panel' },
    h('h3', {}, '設定'),
    h('div', { class: 'fields' },
      field('輸出格式', select([['mp3', 'MP3（最通用）'], ['m4a', 'M4A（AAC，手機友善）'], ['wav', 'WAV（無損、檔案大）']], s.format, v => { s.format = v; kbpsRow.classList.toggle('hidden', v === 'wav'); })),
      kbpsRow,
      h('div', { class: 'field' }, h('span', {}, ' '), checkbox('轉成單聲道（語音錄音可再小一半）', s.mono, v => { s.mono = v; }))),
    h('p', { class: 'muted', style: { fontSize: '.82rem', marginTop: '10px' } }, '本工具只處理你自己的檔案，不提供從網址下載音樂；使用他人音樂請留意著作權。'));

  let first = null;
  const batch = createBatch({
    accept: MEDIA_ACCEPT, hint: '影片（MP4、MOV…）或音檔（MP3、M4A、WAV…），可一次多個', warnBytes: 4 * 1024 * 1024 * 1024, showThumbs: false,
    filter: isMedia,
    validate: () => (audioCodecsSupported() ? '' : '這個瀏覽器不支援本機音訊轉檔'),
    onChange: files => { if (files[0] !== first) { first = files[0] || null; range.setFile(first); } },
    process: async (file, ctx) => {
      const info = await probe(file);
      if (!info.hasAudio) throw new Error('這個檔案沒有聲音');
      const trim = file === first ? range.get() : null;
      const ext = s.format;
      const audio = MB => {
        const a = {};
        if (s.mono) a.numberOfChannels = 1;
        if (ext === 'mp3') { a.codec = 'mp3'; a.quality = new MB.Quality({ bitrate: s.kbps * 1000 }); }
        if (ext === 'm4a') { a.codec = 'aac'; a.quality = new MB.Quality({ bitrate: s.kbps * 1000 }); }
        if (ext === 'wav') a.codec = 'pcm-s16';
        return a;
      };
      let blob;
      try {
        blob = await convert(file, {
          format: MB => (ext === 'mp3' ? new MB.Mp3OutputFormat() : ext === 'wav' ? new MB.WavOutputFormat() : new MB.Mp4OutputFormat({ fastStart: 'in-memory' })),
          mime: { mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4' }[ext],
          video: { discard: true }, audio, trim, mp3: ext === 'mp3',
          signal: ctx.signal, onProgress: p => ctx.progress(p),
        });
      } catch (e) {
        if (ext === 'm4a' && /無法處理|encodable/.test(e.message)) throw new Error('這個瀏覽器不能產生 AAC（M4A），請改選 MP3');
        throw e;
      }
      return [{ name: ctx.outName(ext), blob }];
    },
  });

  root.append(h('div', { class: 'layout-2' }, settings, h('div', { class: 'panel' }, h('h3', { style: { marginTop: 0 } }, '預覽與剪輯'), range.el,
    h('p', { class: 'muted', style: { fontSize: '.85rem' } }, '加入檔案後可在這裡試聽，拖到想要的位置按「設為目前位置」就能只擷取那一段。'))));
  root.append(h('div', { class: 'panel' }, batch.el));
}
