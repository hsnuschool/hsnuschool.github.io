// 字幕／逐字稿解析、清理與輸出（純文字處理，不連網）
const T = '(?:(\\d{1,2}):)?(\\d{1,2}):(\\d{2})(?:[.,](\\d{1,3}))?';
const ARROW = new RegExp(`^\\s*${T}\\s*-->\\s*${T}`);
const toMs = (h, m, s, ms) => ((+h || 0) * 3600 + (+m) * 60 + (+s)) * 1000 + (ms ? +ms.padEnd(3, '0') : 0);

export function parseSubtitle(text, filename = '') {
  text = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  if (/^WEBVTT/.test(text) || text.split('\n').some(l => ARROW.test(l))) return parseTimed(text);
  return parsePlain(text);
}

function cleanTags(s) {
  return s.replace(/<\d{1,2}:\d{2}[:.\d]*>/g, '').replace(/<\/?[a-z][^>]*>/gi, '').replace(/\{\\[^}]*\}/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
}

function parseTimed(text) {
  const cues = [];
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(ARROW);
    if (!m) continue;
    const start = toMs(m[1], m[2], m[3], m[4]), end = toMs(m[5], m[6], m[7], m[8]);
    const body = [];
    for (i++; i < lines.length && lines[i].trim() !== ''; i++) {
      if (ARROW.test(lines[i])) { i--; break; }
      body.push(cleanTags(lines[i]).trim());
    }
    // SRT 的下一個序號可能緊接在文字後：移除結尾純數字行
    while (body.length > 1 && /^\d+$/.test(body[body.length - 1]) && lines[i + 1] && ARROW.test(lines[i + 1])) body.pop();
    cues.push({ start, end, text: body.filter(Boolean).join('\n') });
  }
  return cues;
}

// YouTube 逐字稿複製貼上格式：「0:00」獨立一行或接在行首，還可能夾雜「2 秒鐘」「1 minute, 3 seconds」等朗讀文字
const STAMP = /^\s*((?:\d{1,2}:)?\d{1,2}:\d{2})\s*(.*)$/;
const SPOKEN = /^\s*(\d+\s*(小時|分鐘|秒鐘|秒|hours?|minutes?|seconds?)[,，\s]*)+$/i;
function parsePlain(text) {
  const lines = text.split('\n');
  const cues = [];
  let cur = null, sawStamp = false;
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || SPOKEN.test(line)) continue;
    const m = line.match(STAMP);
    if (m) {
      sawStamp = true;
      const p = m[1].split(':').map(Number);
      const ms = (p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p[0] * 60 + p[1]) * 1000;
      cur = { start: ms, end: null, text: m[2] || '' };
      cues.push(cur);
    } else if (cur && sawStamp) cur.text += (cur.text ? '\n' : '') + line;
    else cues.push(cur = { start: null, end: null, text: line });
  }
  for (let i = 0; i < cues.length; i++) {
    const c = cues[i];
    if (c.start != null && c.end == null) {
      const nx = cues.slice(i + 1).find(x => x.start != null);
      c.end = nx ? Math.min(nx.start, c.start + 7000) : c.start + 4000;
    }
    c.text = cleanTags(c.text).trim();
  }
  return cues.filter(c => c.text);
}

const isCJK = s => /[぀-ヿ㐀-鿿豈-﫿]/.test(s);
const joinText = (a, b) => {
  if (!a) return b; if (!b) return a;
  const tail = a.slice(-1), head = b[0];
  return (isCJK(tail) || isCJK(head) || /[，。！？、」』）]/.test(tail)) ? a + b : a + ' ' + b;
};
const SENT_END = /[。！？!?….」』]$|[.?!]["')\]]?$/;

export function cleanCues(cues, o) {
  let out = cues.map(c => ({ ...c, text: c.text }));
  if (o.removeTags) out.forEach(c => { c.text = c.text.replace(/[\[［(（]\s*(音樂|音乐|掌聲|掌声|笑聲|笑声|music|applause|laughter|laughs|鼓掌|背景音樂)\s*[\]］)）]/gi, '').replace(/♪+/g, '').replace(/[ \t]+/g, ' ').trim(); });
  if (o.dedupe) {
    // 移除與上一句重複的整行（YouTube 自動字幕的滾動重複）以及完全重複的連續字幕
    const res = [];
    let prevLines = [];
    for (const c of out) {
      const lines = c.text.split('\n').map(s => s.trim()).filter(Boolean);
      const fresh = lines.filter(l => !prevLines.includes(l));
      if (lines.length) prevLines = lines;
      if (!fresh.length) { if (res.length && c.end != null) res[res.length - 1].end = Math.max(res[res.length - 1].end || 0, c.end); continue; }
      let text = fresh.join('\n');
      const last = res[res.length - 1];
      if (last && text.startsWith(last.text) && last.text.length > 3) { last.text = text; last.end = c.end; continue; }
      if (last && last.text.endsWith(text)) { last.end = c.end ?? last.end; continue; }
      res.push({ ...c, text });
    }
    out = res;
  }
  out = out.filter(c => c.text.trim());
  if (o.oneLine) out.forEach(c => { c.text = c.text.split('\n').reduce(joinText, ''); });
  if (o.mergeSentences) {
    const res = [];
    let cur = null;
    for (const c of out) {
      const t = c.text.split('\n').reduce(joinText, '');
      if (!cur) { cur = { ...c, text: t }; continue; }
      const gap = c.start != null && cur.end != null ? c.start - cur.end : 0;
      const tooLong = cur.text.length + t.length > (isCJK(cur.text) ? 42 : 110) || (c.end != null && cur.start != null && c.end - cur.start > 8000);
      if (!SENT_END.test(cur.text) && gap < 1500 && !tooLong) { cur.text = joinText(cur.text, t); cur.end = c.end ?? cur.end; }
      else { res.push(cur); cur = { ...c, text: t }; }
    }
    if (cur) res.push(cur);
    out = res;
  }
  return out;
}

const pad = (n, l = 2) => String(n).padStart(l, '0');
export function fmtTime(ms, sep = ',') {
  ms = Math.max(0, Math.round(ms || 0));
  return `${pad(Math.floor(ms / 3600000))}:${pad(Math.floor(ms / 60000) % 60)}:${pad(Math.floor(ms / 1000) % 60)}${sep}${pad(ms % 1000, 3)}`;
}
export function fmtShort(ms) {
  const s = Math.floor((ms || 0) / 1000);
  return s >= 3600 ? `${Math.floor(s / 3600)}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}` : `${pad(Math.floor(s / 60))}:${pad(s % 60)}`;
}
const hasTime = cues => cues.some(c => c.start != null);

export function toSRT(cues) {
  if (!hasTime(cues)) throw new Error('沒有時間資訊，無法輸出 SRT，請改用 TXT');
  return cues.map((c, i) => `${i + 1}\n${fmtTime(c.start)} --> ${fmtTime(c.end ?? c.start + 3000)}\n${c.text}`).join('\n\n') + '\n';
}
export function toVTT(cues) {
  if (!hasTime(cues)) throw new Error('沒有時間資訊，無法輸出 VTT，請改用 TXT');
  return 'WEBVTT\n\n' + cues.map(c => `${fmtTime(c.start, '.')} --> ${fmtTime(c.end ?? c.start + 3000, '.')}\n${c.text}`).join('\n\n') + '\n';
}
// TXT：可保留時間戳記，並依停頓或長度自動分段
export function toTXT(cues, { timestamps = false, paragraphs = true } = {}) {
  if (!paragraphs) return cues.map(c => (timestamps && c.start != null ? `[${fmtShort(c.start)}] ` : '') + c.text.split('\n').reduce(joinText, '')).join('\n') + '\n';
  const paras = [];
  let cur = null;
  for (const c of cues) {
    const t = c.text.split('\n').reduce(joinText, '');
    const gap = cur && c.start != null && cur.end != null ? c.start - cur.end : 0;
    const limit = isCJK(t) ? 160 : 450;
    if (!cur || gap > 2500 || (cur.text.length > limit && SENT_END.test(cur.text))) {
      if (cur) paras.push(cur);
      cur = { start: c.start, end: c.end, text: t };
    } else { cur.text = joinText(cur.text, t); cur.end = c.end ?? cur.end; }
  }
  if (cur) paras.push(cur);
  return paras.map(p => (timestamps && p.start != null ? `[${fmtShort(p.start)}] ` : '') + p.text).join('\n\n') + '\n';
}

export function youtubeId(url) {
  const m = String(url).trim().match(/(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/|v\/))([\w-]{11})/);
  return m ? m[1] : null;
}
