/**
 * 附中數位百寶箱｜短網址後台（Google Apps Script，不需要 GitHub 金鑰）
 * - 用學校 Google 帳號登入即可建立短網址
 * - 完整紀錄存在「短網址清單」分頁（含建立者，只有你看得到）
 * - 「公開清單」分頁只有「代碼、網址」兩欄，發布到網路後，網站依此清單轉址
 * 免費、不需信用卡。
 */
const CONFIG = {
  BASE: 'https://hsnuschool.github.io',
  DOMAIN: 'gs.hs.ntnu.edu.tw',   // 只允許這個網域的帳號
  DAILY_LIMIT: 20,               // 每人每天最多建立幾個（防濫用）
};
const RESERVED = ['css', 'js', 'vendor', 'tests', 't', 'index', 'index.html', 'readme', 'readme.md', '404', '404.html', 'links', 'links.json', 'admin', 'api', 'assets', 'about', 'apps-script', 'config', 'config.js', 'forms', 'map', 'favicon.ico', 'robots.txt', 'license'];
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

// ── 公開清單（只有代碼與網址，供網站轉址；請「發布到網路」為 CSV） ──
function rebuildPublic_() {
  const sh = sheet_('公開清單', ['code', 'url']);
  const active = rows_().filter(function (r) { return r.status !== '已刪除'; });
  const data = [['code', 'url']].concat(active.map(function (r) { return [r.code, r.url]; }));
  sh.clearContents();
  sh.getRange(1, 1, data.length, 2).setValues(data);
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
    if (existing) listSheet_().getRange(existing.row, 2, 1, 5).setValues([[url, note, existing.owner, new Date(), '更新']]);
    else listSheet_().appendRow([code, url, note, email, new Date(), '啟用']);
    rebuildPublic_();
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
    listSheet_().getRange(r.row, 6).setValue('已刪除');
    rebuildPublic_();
    return true;
  } finally { lock.releaseLock(); }
}

/** 第一次設定：在編輯器上方選這個函式按「執行」，會建立需要的分頁並完成授權 */
function setup() {
  listSheet_(); sheet_('管理者', ['管理者 Email（可刪除任何人的短網址）']); rebuildPublic_();
  Logger.log('✅ 設定完成。下一步：檔案 → 共用 → 發布到網路 → 選「公開清單」、格式選 CSV → 發布。');
}
