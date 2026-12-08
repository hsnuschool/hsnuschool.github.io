// 語音轉文字 Worker：Transformers.js（Apache-2.0）＋ Whisper 模型，在使用者裝置上執行
// 程式庫與模型第一次使用時從公開網站下載（jsDelivr、Hugging Face），之後由瀏覽器快取；錄音本身不會上傳。
const TF_URL = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1';
let TF = null, pipe = null, pipeKey = '', cancel = false;

const MODELS = {
  base: 'onnx-community/whisper-base',
  small: 'onnx-community/whisper-small',
  turbo: 'onnx-community/whisper-large-v3-turbo',
};

async function load(model, device) {
  const key = model + '|' + device;
  if (pipe && pipeKey === key) return;
  if (!TF) { TF = await import(TF_URL); TF.env.allowLocalModels = false; }
  if (pipe) { try { await pipe.dispose(); } catch {} pipe = null; }
  const files = new Map();
  const dtype = device === 'webgpu' ? { encoder_model: model === 'base' ? 'fp32' : 'fp16', decoder_model_merged: 'q4' } : { encoder_model: 'q8', decoder_model_merged: 'q8' };
  pipe = await TF.pipeline('automatic-speech-recognition', MODELS[model], {
    device, dtype,
    progress_callback: p => {
      if (p.status === 'progress' && p.total) {
        files.set(p.file, [p.loaded, p.total]);
        let l = 0, t = 0; for (const [a, b] of files.values()) { l += a; t += b; }
        self.postMessage({ type: 'download', loaded: l, total: t });
      }
    },
  });
  pipeKey = key;
}

self.onmessage = async e => {
  const m = e.data;
  if (m.type === 'cancel') { cancel = true; return; }
  if (m.type !== 'run') return;
  cancel = false;
  try {
    self.postMessage({ type: 'status', text: '載入模型中…' });
    try { await load(m.model, m.device); }
    catch (err) {
      if (m.device === 'webgpu') { self.postMessage({ type: 'status', text: 'WebGPU 無法使用，改用一般模式…' }); await load(m.model, 'wasm'); }
      else throw err;
    }
    const audio = m.audio, SR = 16000, SEG = 30 * SR, total = audio.length;
    const segs = [];
    for (let start = 0; start < total; start += SEG) {
      if (cancel) throw new Error('已取消');
      const part = audio.subarray(start, Math.min(total, start + SEG));
      if (part.length < SR * 0.3) break;
      // 幾乎無聲的片段直接略過，避免模型亂生字
      let energy = 0; for (let i = 0; i < part.length; i += 16) energy += part[i] * part[i];
      if (energy / (part.length / 16) < 1e-6) { self.postMessage({ type: 'progress', done: Math.min(total, start + SEG) / total }); continue; }
      const opts = { task: 'transcribe', return_timestamps: true, chunk_length_s: 30 };
      if (m.language) opts.language = m.language;
      const out = await pipe(part, opts);
      const off = start / SR;
      const chunks = (out.chunks && out.chunks.length ? out.chunks : [{ text: out.text, timestamp: [0, part.length / SR] }])
        .map(c => ({ text: (c.text || '').trim(), start: off + (c.timestamp?.[0] ?? 0), end: off + (c.timestamp?.[1] ?? part.length / SR) }))
        .filter(c => c.text);
      segs.push(...chunks);
      self.postMessage({ type: 'progress', done: Math.min(total, start + SEG) / total, segs: chunks });
    }
    self.postMessage({ type: 'done', segs });
  } catch (err) {
    self.postMessage({ type: 'error', message: String(err && err.message || err) });
  }
};
