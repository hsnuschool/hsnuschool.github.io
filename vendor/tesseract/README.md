# Tesseract OCR（本機）

- 引擎：tesseract.js-core（Apache-2.0）https://github.com/naptha/tesseract.js-core ，使用 LSTM 版（含 SIMD 與一般版）
- 語言資料：tesseract-ocr/tessdata_fast（Apache-2.0）https://github.com/tesseract-ocr/tessdata_fast ：chi_tra、chi_tra_vert、eng、jpn
- `ocr-worker.js` 為本站自寫的精簡 Web Worker 介面
