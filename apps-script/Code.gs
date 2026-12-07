/**
 * 附中數位百寶箱｜短網址後台（Google Apps Script）
 * 用學校 Google 帳號登入即可建立短網址；GitHub 金鑰只存在「指令碼屬性」，使用者看不到。
 * 免費、不需信用卡。資料紀錄在這份試算表（短網址清單、管理者）。
 */
const CONFIG = {
  OWNER: 'hsnuschool',
  REPO: 'hsnuschool.github.io',
  BASE: 'https://hsnuschool.github.io',
  DOMAIN: 'gs.hs.ntnu.edu.tw',   // 只允許這個網域的帳號
  DAILY_LIMIT: 20,               // 每人每天最多建立幾個（防濫用）
};
const RESERVED = ['css', 'js', 'vendor', 'tests', 't', 'index', 'index.html', 'readme', 'readme.md', '404', '404.html', 'links', 'links.json', 'admin', 'api', 'assets', 'about', 'apps-script', 'favicon.ico', 'robots.txt', 'license'];
const SHORTENERS = /(^|\.)(bit\.ly|tinyurl\.com|reurl\.cc|ppt\.cc|goo\.gl|t\.co|is\.gd|cutt\.ly|lihi\d?\.(cc|com)|rebrand\.ly|ow\.ly|shorturl\.at|s\.id)$/i;

function doGet() {
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('附中短網址')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT);
}

// ── 身分 ──
function currentUser_() {
  const email = (Session.getActiveUser().getEmail() || '').toLowerCase();
  if (!email) throw new Error('無法取得登入帳號，請用學校帳號（@' + CONFIG.DOMAIN + '）登入 Google 後再開啟本頁。');
  if (!email.endsWith('@' + CONFIG.DOMAIN)) throw new Error('只限學校帳號（@' + CONFIG.DOMAIN + '）使用，你目前登入的是 ' + email);
  return email;
}
function isAdmin_(email) {
  const owner = (Session.getEffectiveUser().getEmail() || '').toLowerCase();
  if (email === owner) return true;
  const sh = sheet_('管理者', ['管理者 Email（可刪除任何人的短網址）']);
  return sh.getDataRange().getValues().slice(1).some(r => String(r[0]).trim().toLowerCase() === email);
}

// ── 試算表 ──
function sheet_(name, headers) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(name);
  if (!sh) { sh = ss.insertSheet(name); sh.appendRow(headers); sh.setFrozenRows(1); sh.getRange(1, 1, 1, headers.length).setFontWeight('bold'); }
  return sh;
}
const LIST_HEADERS = ['代碼', '原始網址', '說明', '建立者', '建立時間', '狀態'];
function listSheet_() { return sheet_('短網址清單', LIST_HEADERS); }
function rows_() {
  const v = listSheet_().getDataRange().getValues();
  return v.slice(1).map((r, i) => ({ row: i + 2, code: String(r[0]), url: String(r[1]), note: String(r[2]), owner: String(r[3]), created: r[4] ? Utilities.formatDate(new Date(r[4]), 'Asia/Taipei', 'yyyy-MM-dd') : '', status: String(r[5]) }));
}

// ── 驗證 ──
function checkUrl_(u) {
  if (!/^https?:\/\/[^\s\/?#]+/i.test(u)) throw new Error('只接受 http:// 或 https:// 開頭的完整網址');
  const host = u.replace(/^https?:\/\//i, '').split(/[\/?#]/)[0];
  if (host.indexOf('@') >= 0) throw new Error('網址不可包含帳號密碼');
  const hostname = host.replace(/:\d+$/, '');
  if (/^\d+\.\d+\.\d+\.\d+$/.test(hostname) || hostname.indexOf('[') >= 0) throw new Error('不接受以 IP 位址表示的網址（常見於惡意連結）');
  if (SHORTENERS.test(hostname)) throw new Error('請貼上原始網址，不要再轉址其他短網址服務');
}
function checkCode_(c) {
  if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(c)) throw new Error('代碼只能用小寫英文、數字與 -，最長 40 字，不可用 - 開頭');
  if (RESERVED.indexOf(c) >= 0) throw new Error('「' + c + '」是網站保留字，請換一個');
}

// ── GitHub ──
function gh_(method, path, body) {
  const token = PropertiesService.getScriptProperties().getProperty('GITHUB_TOKEN');
  if (!token) throw new Error('管理老師尚未設定 GITHUB_TOKEN（專案設定 → 指令碼屬性）');
  const res = UrlFetchApp.fetch('https://api.github.com/repos/' + CONFIG.OWNER + '/' + CONFIG.REPO + '/contents/' + path, {
    method: method, muteHttpExceptions: true, contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
    payload: body ? JSON.stringify(body) : undefined,
  });
  const code = res.getResponseCode();
  if (code === 401) throw new Error('GitHub 金鑰無效或過期，請管理老師更新 GITHUB_TOKEN');
  if (code === 403) throw new Error('GitHub 金鑰權限不足（Contents 需為 Read and write）');
  return { code: code, json: code < 300 && res.getContentText() ? JSON.parse(res.getContentText()) : null };
}
function sha_(path) { const r = gh_('get', path); return r.code === 200 ? r.json.sha : null; }
function b64_(s) { return Utilities.base64Encode(s, Utilities.Charset.UTF_8); }
function esc_(s) { return String(s).replace(/[&<>"']/g, function (m) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]; }); }
function redirectPage_(code, url) {
  const u = esc_(url);
  return '<!DOCTYPE html>\n<html lang="zh-Hant-TW"><head><meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<meta name="robots" content="noindex">\n' +
    '<meta http-equiv="refresh" content="0; url=' + u + '">\n<link rel="canonical" href="' + u + '">\n<title>' + u + '</title>\n' +
    '<style>body{font:16px/1.6 -apple-system,"PingFang TC","Noto Sans TC","Microsoft JhengHei",sans-serif;color:#0f2236;max-width:560px;margin:18vh auto;padding:0 20px}a{color:#1f7fd1;word-break:break-all}small{color:#5a6b7d}</style>\n' +
    '<script>location.replace(' + JSON.stringify(url).replace(/</g, '\\u003c') + ');</script>\n</head><body>\n<p>正在前往：<br><a href="' + u + '">' + u + '</a></p>\n' +
    '<p><small>附中數位百寶箱短網址・代碼 ' + esc_(code) + '・若沒有自動跳轉，請點上方連結。</small></p>\n</body></html>\n';
}
function syncLinksJson_(mutate) {
  const r = gh_('get', 'links.json');
  let links = {}, sha = null;
  if (r.code === 200) { sha = r.json.sha; links = JSON.parse(Utilities.newBlob(Utilities.base64Decode(r.json.content)).getDataAsString('UTF-8') || '{}'); }
  mutate(links);
  const body = { message: '更新短網址清單', content: b64_(JSON.stringify(links, null, 2) + '\n') };
  if (sha) body.sha = sha;
  gh_('put', 'links.json', body);
}

// ── 給網頁呼叫的函式 ──
function init() {
  const email = currentUser_();
  const admin = isAdmin_(email);
  const all = rows_().filter(function (r) { return r.status !== '已刪除'; });
  const mine = admin ? all : all.filter(function (r) { return r.owner === email; });
  return { email: email, admin: admin, base: CONFIG.BASE, limit: CONFIG.DAILY_LIMIT, links: mine.reverse().map(function (r) { return { code: r.code, url: r.url, note: r.note, owner: r.owner, created: r.created }; }) };
}

function createLink(code, url, note) {
  const email = currentUser_();
  code = String(code || '').trim().toLowerCase(); url = String(url || '').trim(); note = String(note || '').trim().slice(0, 100);
  checkCode_(code); checkUrl_(url);
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const rows = rows_();
    const existing = rows.filter(function (r) { return r.code === code && r.status !== '已刪除'; })[0];
    if (existing && existing.owner !== email && !isAdmin_(email)) throw new Error('代碼「' + code + '」已被其他人使用，請換一個');
    const today = Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy-MM-dd');
    const count = rows.filter(function (r) { return r.owner === email && r.created === today; }).length;
    if (!isAdmin_(email) && count >= CONFIG.DAILY_LIMIT) throw new Error('今天已建立 ' + count + ' 個短網址，達到每日上限，請明天再試');
    const path = code + '/index.html';
    const sha = sha_(path);
    if (sha && !existing) throw new Error('代碼「' + code + '」已存在，請換一個');
    const body = { message: '短網址 ' + code + '（' + email + '）', content: b64_(redirectPage_(code, url)) };
    if (sha) body.sha = sha;
    const r = gh_('put', path, body);
    if (r.code >= 300) throw new Error('GitHub 建立失敗（' + r.code + '）');
    if (existing) { listSheet_().getRange(existing.row, 2, 1, 5).setValues([[url, note, existing.owner, new Date(), '更新']]); }
    else listSheet_().appendRow([code, url, note, email, new Date(), '啟用']);
    syncLinksJson_(function (l) { l[code] = { url: url, title: note, created: today }; });
    return { short: CONFIG.BASE + '/' + code };
  } finally { lock.releaseLock(); }
}

function deleteLink(code) {
  const email = currentUser_();
  code = String(code || '').trim().toLowerCase();
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const r = rows_().filter(function (x) { return x.code === code && x.status !== '已刪除'; })[0];
    if (!r) throw new Error('找不到這個短網址');
    if (r.owner !== email && !isAdmin_(email)) throw new Error('只能刪除自己建立的短網址');
    const path = code + '/index.html';
    const sha = sha_(path);
    if (sha) { const d = gh_('delete', path, { message: '刪除短網址 ' + code + '（' + email + '）', sha: sha }); if (d.code >= 300) throw new Error('GitHub 刪除失敗（' + d.code + '）'); }
    listSheet_().getRange(r.row, 6).setValue('已刪除');
    syncLinksJson_(function (l) { delete l[code]; });
    return true;
  } finally { lock.releaseLock(); }
}

/** 設定完成後，在編輯器上方選這個函式按「執行」，可測試 GitHub 金鑰是否正確 */
function testSetup() {
  const r = gh_('get', 'index.html');
  Logger.log(r.code === 200 ? '✅ GitHub 連線成功，可以部署了' : '❌ 連線失敗，代碼 ' + r.code);
}
