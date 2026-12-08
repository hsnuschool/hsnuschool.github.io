// 按需載入重型套件（首頁不會下載）
const cache = new Map();
const base = new URL('../../', import.meta.url);

export function loadScript(src, globalName) {
  if (globalName && window[globalName]) return Promise.resolve(window[globalName]);
  const url = /^https?:/.test(src) ? src : new URL(src, base).href;
  if (!cache.has(url)) {
    cache.set(url, new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = url;
      s.async = true;
      if (/^https?:/.test(src)) s.crossOrigin = 'anonymous';
      s.onload = () => resolve(globalName ? window[globalName] : true);
      s.onerror = () => { cache.delete(url); reject(new Error('無法載入程式庫：' + src)); };
      document.head.append(s);
    }));
  }
  return cache.get(url);
}

export const getJSZip = () => loadScript('vendor/jszip.min.js', 'JSZip');
export const getPDFLib = () => loadScript('vendor/pdf-lib.min.js', 'PDFLib');

let pdfjsP;
// 中文等 CID 字型需要 cMap，沒有內嵌的標準字型需要 standard_fonts
export const PDF_DOC_OPTS = { cMapUrl: new URL('vendor/pdfjs/cmaps/', base).href, cMapPacked: true, standardFontDataUrl: new URL('vendor/pdfjs/standard_fonts/', base).href, isEvalSupported: false };

export function getPdfjs() {
  if (!pdfjsP) {
    pdfjsP = import(new URL('vendor/pdfjs/pdf.min.mjs', base).href).then(m => {
      m.GlobalWorkerOptions.workerSrc = new URL('vendor/pdfjs/pdf.worker.min.mjs', base).href;
      return m;
    });
  }
  return pdfjsP;
}

// 以下兩項需要從公開 CDN 下載「程式」，使用者的檔案與文字仍只在本機處理。
// 若 vendor/ 內已放入檔案，會優先使用自己網站上的副本。
const localThenCdn = (local, cdn, g) => () => loadScript(local, g).catch(() => loadScript(cdn, g));
export const getHeic2any = localThenCdn('vendor/heic2any.min.js', 'https://cdn.jsdelivr.net/npm/heic2any@0.0.4/dist/heic2any.min.js', 'heic2any');
export const getOpenCC = localThenCdn('vendor/opencc-full.js', 'https://cdn.jsdelivr.net/npm/opencc-js@1.0.5/dist/umd/full.js', 'OpenCC');
