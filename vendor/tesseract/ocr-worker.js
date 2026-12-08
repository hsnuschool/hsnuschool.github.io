// 本站自寫的 Tesseract 精簡 Worker：所有辨識都在使用者裝置上進行
/* global TesseractCore */
let Mod = null, api = null, curLangs = '';
const loaded = new Set();

function simdSupported() {
  try { return WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11])); } catch { return false; }
}

async function load() {
  if (Mod) return;
  const name = simdSupported() ? 'tesseract-core-simd-lstm' : 'tesseract-core-lstm';
  importScripts(`${name}.js`);
  Mod = await TesseractCore({ locateFile: f => f, print: () => {}, printErr: () => {} });
}

async function init(langs) {
  await load();
  if (curLangs === langs && api) return;
  for (const l of langs.split('+')) {
    if (!loaded.has(l)) {
      const r = await fetch(`tessdata/${l}.traineddata`);
      if (!r.ok) throw new Error('無法載入語言資料：' + l);
      Mod.FS.writeFile(`/${l}.traineddata`, new Uint8Array(await r.arrayBuffer()));
      loaded.add(l);
    }
  }
  if (api) { api.End(); Mod.destroy(api); }
  api = new Mod.TessBaseAPI();
  if (api.Init(null, langs) !== 0) throw new Error('OCR 初始化失敗');
  curLangs = langs;
}

self.onmessage = async e => {
  const { id, type, langs, image, psm } = e.data;
  try {
    if (type === 'init') { await init(langs); self.postMessage({ id, ok: true }); return; }
    if (type === 'recognize') {
      await init(langs);
      Mod.FS.writeFile('/input', new Uint8Array(image));
      api.SetPageSegMode(psm ?? 3);
      api.SetImageFile();
      const text = api.GetUTF8Text();
      const conf = api.MeanTextConf();
      api.Clear();
      self.postMessage({ id, ok: true, text, conf });
    }
  } catch (err) { self.postMessage({ id, ok: false, error: String(err && err.message || err) }); }
};
