// 工具清單：新增工具時，在這裡加一筆，並在 js/tools/ 建立同名模組（匯出 render 函式）
export const CATEGORIES = [
  { id: 'img', title: '圖片處理', desc: '轉檔、壓縮、尺寸、HEIC' },
  { id: 'wm', title: '浮水印', desc: '文字、Logo、滿版、批次' },
  { id: 'pdf', title: 'PDF 文件', desc: '合併、分割、壓縮、轉圖' },
  { id: 'office', title: 'Office 文件', desc: '簡報壓縮、表格轉檔' },
  { id: 'net', title: '網路工具', desc: 'QR Code、短網址' },
  { id: 'text', title: '字幕與文字', desc: '逐字稿整理、OCR' },
  { id: 'teach', title: '教學與升學', desc: '抽籤、計時、證件照' },
  { id: 'media', title: '影音工具', desc: '影片、音訊、GIF' },
  { id: 'privacy', title: '隱私保護', desc: '清除定位、馬賽克' },
];

const R = 'ready', P = 'planned';
export const TOOLS = [
  // 圖片
  { id: 'heic', cat: 'img', icon: 'phone', title: 'HEIC 轉 JPG／PNG', desc: 'iPhone 照片批次轉成一般格式', keywords: 'heif iphone 蘋果 照片', status: R, module: 'image-convert', preset: { format: 'jpg', heicOnly: true }, net: false },
  { id: 'img-convert', cat: 'img', icon: 'swap', title: '圖片格式轉換', desc: 'JPG、PNG、WebP 互轉，支援批次', keywords: 'jpg png webp 轉檔', status: R, module: 'image-convert' },
  { id: 'img-compress', cat: 'img', icon: 'compress', title: '圖片壓縮', desc: '調整品質，或壓縮到指定 KB', keywords: '縮小 檔案大小 100kb 500kb 1mb', status: R, module: 'image-compress' },
  { id: 'img-resize', cat: 'img', icon: 'resize', title: '圖片尺寸調整', desc: '等比例縮放或固定尺寸', keywords: '解析度 寬 高 像素 縮放', status: R, module: 'image-resize' },
  { id: 'rename', cat: 'img', icon: 'tag', title: '批次重新命名', desc: '依規則一次改好多個檔名', keywords: '檔名 命名 流水號', status: R, module: 'rename' },
  { id: 'exif', cat: 'privacy', icon: 'pin', title: '移除照片 GPS／EXIF', desc: '清除定位、拍攝裝置等附加資訊', keywords: '定位 隱私 metadata', status: R, module: 'exif-strip' },
  { id: 'img-crop', cat: 'img', icon: 'crop', title: '圖片裁切／旋轉', desc: '自由裁切、比例裁切、旋轉翻轉，可批次', keywords: '剪裁 轉向 鏡像', status: R, module: 'image-crop' },
  { id: 'collage', cat: 'img', icon: 'grid', title: '圖片拼貼與作品排版', desc: '網格拼貼、作品縮圖總覽 PDF、長圖拼接', keywords: '拼貼 拼圖 長圖 截圖 作品集 縮圖 排版', status: R, module: 'collage' },
  { id: 'palette', cat: 'img', icon: 'drop', title: '色票擷取與配色', desc: '從圖片取主色、點選取色、配色建議', keywords: '顏色 配色 取色 色碼 色票', status: R, module: 'palette' },
  { id: 'bg-remove', cat: 'img', icon: 'magic', title: 'AI 圖片去背', desc: '本機開源模型去背', status: P, phase: 3 },
  // 浮水印
  { id: 'watermark', cat: 'wm', icon: 'stamp', title: '圖片浮水印', desc: '文字或 Logo、拖曳定位、滿版、批次', keywords: 'logo 版權 透明 浮水印', status: R, module: 'watermark' },
  // PDF
  { id: 'pdf-merge', cat: 'pdf', icon: 'merge', title: 'PDF 合併', desc: '多份 PDF 依順序合併成一份', keywords: '合併 結合', status: R, module: 'pdf-merge' },
  { id: 'pdf-split', cat: 'pdf', icon: 'split', title: 'PDF 分割／擷取／刪頁', desc: '每頁拆開、依範圍擷取或刪除頁面', keywords: '拆分 頁面 擷取 刪除', status: R, module: 'pdf-split' },
  { id: 'pdf-compress', cat: 'pdf', icon: 'compress', title: 'PDF 壓縮', desc: '保留文字的智慧壓縮，可指定大小', keywords: '縮小 學習歷程 上傳', status: R, module: 'pdf-compress' },
  { id: 'pdf-to-img', cat: 'pdf', icon: 'image', title: 'PDF 轉 JPG／PNG', desc: '每頁轉成圖片，可選解析度', keywords: '轉圖片', status: R, module: 'pdf-to-image' },
  { id: 'img-to-pdf', cat: 'pdf', icon: 'pdf', title: '圖片合併為 PDF', desc: '多張照片或作品合成一份 PDF', keywords: '照片 作品集 掃描', status: R, module: 'image-to-pdf' },
  { id: 'pdf-pages', cat: 'pdf', icon: 'rotate', title: 'PDF 頁面整理', desc: '看縮圖拖曳排序、旋轉、刪除頁面', keywords: '排序 旋轉 刪頁 順序', status: R, module: 'pdf-pages' },
  { id: 'pdf-number', cat: 'pdf', icon: 'hash', title: 'PDF 加頁碼／浮水印', desc: '頁碼、中文文字或 Logo 浮水印，可批次', keywords: '頁碼 浮水印 logo', status: R, module: 'pdf-number' },
  { id: 'pdf-text', cat: 'pdf', icon: 'text', title: 'PDF 文字擷取與 OCR', desc: '文字型與掃描型 PDF', status: P, phase: 3 },
  // Office
  { id: 'pptx-compress', cat: 'office', icon: 'slides', title: 'PowerPoint 簡報壓縮', desc: '壓縮內嵌圖片，壓縮後仍可編輯', keywords: 'pptx ppt 簡報 投影片 縮小', status: R, module: 'pptx-compress' },
  { id: 'excel-csv', cat: 'office', icon: 'table', title: 'Excel／CSV 轉檔', desc: '互轉、修正中文亂碼、貼上文字轉表格', keywords: 'excel csv xlsx 亂碼 big5 表格', status: R, module: 'excel-csv' },
  { id: 'wordcount', cat: 'text', icon: 'text', title: '中英文字數統計', desc: '中文字、英文單字、段落，可設字數上限', keywords: '字數 自述 學習歷程 作文', status: R, module: 'wordcount' },
  // 網路
  { id: 'qrcode', cat: 'net', icon: 'qr', title: 'QR Code 製作與批次生成', desc: '網址、Wi-Fi、名片、Logo、CSV／Excel 批次', keywords: 'qr 條碼 wifi 網址 批次', status: R, module: 'qrcode' },
  { id: 'qr-scan', cat: 'net', icon: 'scan', title: 'QR Code 辨識／掃描', desc: '上傳圖片或用相機掃描', status: P, phase: 2 },
  { id: 'shorturl', cat: 'net', icon: 'link', title: '短網址', desc: '長網址變成 hsnuschool.github.io/代碼，附 QR Code', keywords: '縮網址 短連結 url 表單 附中', status: R, module: 'shorturl', tag: '附中師生專用' },
  // 字幕
  { id: 'subtitle', cat: 'text', icon: 'cc', title: 'YouTube 逐字稿與字幕整理', desc: '匯入 SRT／VTT／TXT 或貼上逐字稿，清理、簡轉繁、匯出', keywords: 'youtube 字幕 逐字稿 srt vtt 簡繁', status: R, module: 'subtitle' },
  { id: 'ocr', cat: 'text', icon: 'scan', title: 'OCR 文字辨識', desc: '繁中、英文、日文圖片轉文字', status: P, phase: 3 },
  { id: 'whisper', cat: 'text', icon: 'mic', title: '本機語音轉逐字稿', desc: '本機 Whisper 模型辨識影片／音訊', status: P, phase: 3 },
  // 教學與升學
  { id: 'picker', cat: 'teach', icon: 'dice', title: '隨機抽籤／點名／分組', desc: '匯入名單、不重複抽籤、自訂每組人數', keywords: '抽籤 點名 分組 隨機 座號', status: R, module: 'picker' },
  { id: 'timer', cat: 'teach', icon: 'clock', title: '課堂計時器', desc: '倒數、碼表、全螢幕、日期天數計算', keywords: '計時 倒數 碼表 天數 日期', status: R, module: 'timer' },
  { id: 'idphoto', cat: 'teach', icon: 'user', title: '證件照工具', desc: '一吋、兩吋裁切，指定 KB，4×6 排版列印', keywords: '大頭照 證件照 一吋 兩吋 備審', status: R, module: 'idphoto' },
  { id: 'print-size', cat: 'teach', icon: 'ruler', title: '印刷尺寸與色彩換算', desc: 'A0–A6、公分英吋像素、DPI、色碼互轉', keywords: 'A4 A3 dpi 解析度 cmyk rgb hex 尺寸', status: R, module: 'print-size' },
  // 影音
  { id: 'video-compress', cat: 'media', icon: 'video', title: '影片壓縮與轉檔', desc: 'MP4 壓縮、格式轉換、裁切', status: P, phase: 3 },
  { id: 'gif', cat: 'media', icon: 'film', title: '影片轉 GIF', desc: 'GIF 製作與壓縮', status: P, phase: 3 },
  { id: 'audio', cat: 'media', icon: 'music', title: '擷取音訊／音訊轉檔', desc: 'MP3、WAV 等', status: P, phase: 3 },
  // 隱私
  { id: 'mosaic', cat: 'privacy', icon: 'blur', title: '馬賽克與個資遮蔽', desc: '框選後馬賽克、模糊或色塊遮蔽', keywords: '馬賽克 模糊 遮蔽 個資 打碼', status: R, module: 'mosaic' },
];

export const ICONS = {
  box: '<rect x="4" y="4" width="16" height="16" rx="3"/>',
  phone: '<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/>',
  swap: '<path d="M7 7h11l-3-3M17 17H6l3 3"/>',
  compress: '<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>',
  resize: '<rect x="3" y="9" width="12" height="12" rx="2"/><path d="M13 3h8v8M21 3l-8 8"/>',
  tag: '<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1.5"/>',
  pin: '<path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z"/><path d="M4 4l16 16"/>',
  crop: '<path d="M6 2v16h16M2 6h16v16"/>',
  grid: '<rect x="3" y="3" width="8" height="8" rx="1.5"/><rect x="13" y="3" width="8" height="8" rx="1.5"/><rect x="3" y="13" width="8" height="8" rx="1.5"/><rect x="13" y="13" width="8" height="8" rx="1.5"/>',
  drop: '<path d="M12 3s6 6.4 6 11a6 6 0 0 1-12 0c0-4.6 6-11 6-11z"/>',
  magic: '<path d="M4 20L16 8M14 4v3M19 9h-3M18 5l-2 2M8 4l1 2M3 9l2 1"/>',
  stamp: '<path d="M9 3h6l-1 7h4a2 2 0 0 1 2 2v3H4v-3a2 2 0 0 1 2-2h4z"/><path d="M5 19h14"/>',
  merge: '<path d="M6 3v6a6 6 0 0 0 6 6h0a6 6 0 0 1 6 6M18 3v6a6 6 0 0 1-3 5.2"/>',
  split: '<path d="M12 21v-8M12 13L6 4M12 13l6-9M3 7l3-3 3 3M15 7l3-3 3 3"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="M21 16l-5-5-9 9"/>',
  pdf: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/>',
  rotate: '<path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/>',
  hash: '<path d="M5 9h14M4 15h14M10 3L8 21M16 3l-2 18"/>',
  text: '<path d="M4 6h16M4 12h16M4 18h10"/>',
  slides: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M12 16v4M8 20h8M8 9h5"/>',
  table: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M9 4v16"/>',
  qr: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM20 14v.01M17 20h4M20 17v3"/>',
  scan: '<path d="M3 8V5a2 2 0 0 1 2-2h3M16 3h3a2 2 0 0 1 2 2v3M21 16v3a2 2 0 0 1-2 2h-3M8 21H5a2 2 0 0 1-2-2v-3M7 12h10"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  cc: '<rect x="2" y="5" width="20" height="14" rx="3"/><path d="M10 10.5a2.5 2.5 0 1 0 0 3M17 10.5a2.5 2.5 0 1 0 0 3"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
  dice: '<rect x="4" y="4" width="16" height="16" rx="3"/><circle cx="9" cy="9" r="1"/><circle cx="15" cy="15" r="1"/><circle cx="15" cy="9" r="1"/><circle cx="9" cy="15" r="1"/>',
  clock: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l3 2M9 2h6"/>',
  user: '<rect x="4" y="3" width="16" height="18" rx="2"/><circle cx="12" cy="10" r="3"/><path d="M7 18a5 5 0 0 1 10 0"/>',
  ruler: '<path d="M3 17L17 3l4 4L7 21z"/><path d="M7 13l2 2M10 10l2 2M13 7l2 2"/>',
  video: '<rect x="3" y="6" width="13" height="12" rx="2"/><path d="M16 10l5-3v10l-5-3"/>',
  film: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M7 3v18M17 3v18M3 8h4M3 16h4M17 8h4M17 16h4"/>',
  music: '<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>',
  blur: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18M15 3v18"/>',
};
