# Mediabunny（瀏覽器 ESM 版）

- 來源：https://github.com/Vanilagy/mediabunny 版本 1.66.5（MPL-2.0），未修改程式邏輯
- 以 TypeScript 編譯為 ES2021 模組，並將相對匯入補上 `.js` 副檔名；`src/node.js` 換成空殼（瀏覽器不使用）
- `mp3/`：@mediabunny/mp3-encoder 1.66.5（MPL-2.0），內含 LAME MP3 編碼器 WASM（LGPL，授權見 `mp3/licenses/`）；worker 改為直接載入 `encode.worker.js`
