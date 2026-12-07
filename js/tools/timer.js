// 課堂計時器：倒數、碼表（含分段）、日期與天數計算
import { h, toolHeader, field, segmented, checkbox, toast } from '../core/ui.js';

const pad = n => String(n).padStart(2, '0');
export function fmt(ms, showTenths = false) {
  ms = Math.max(0, ms);
  const t = Math.floor(ms / 1000), hh = Math.floor(t / 3600), mm = Math.floor(t / 60) % 60, ss = t % 60;
  const base = (hh ? hh + ':' + pad(mm) : pad(mm)) + ':' + pad(ss);
  return showTenths ? base + '.' + Math.floor(ms % 1000 / 100) : base;
}
export function daysBetween(a, b) { // 'YYYY-MM-DD'，以當地日期計算，不受時區影響
  const [y1, m1, d1] = a.split('-').map(Number), [y2, m2, d2] = b.split('-').map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
}
const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const WEEK = '日一二三四五六';

let audioCtx;
function beep(times = 3) {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    for (let i = 0; i < times; i++) {
      const o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.frequency.value = 880; o.connect(g); g.connect(audioCtx.destination);
      const t0 = audioCtx.currentTime + i * 0.45;
      g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.4, t0 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.35);
      o.start(t0); o.stop(t0 + 0.4);
    }
  } catch { }
}

export function render(root, t) {
  const s = { mode: 'down', total: 5 * 60000, remain: 5 * 60000, running: false, endAt: 0, sound: true, warnSec: 60, swStart: 0, swAcc: 0, laps: [] };
  let raf = 0, wakeLock = null, endTimer = 0;
  root.append(toolHeader(t, { extra: '上課用的倒數計時器與碼表，可全螢幕投影，時間到會響鈴並閃爍。也能計算日期相差天數。' }));

  const digits = h('div', { class: 'clock-digits', 'aria-live': 'off' }, '05:00');
  const label = h('div', { class: 'clock-label' }, '');
  const bar = h('div', { class: 'bar', style: { width: '100%' } });
  const clock = h('div', { class: 'clock' }, digits, label, bar,
    h('button', { class: 'btn small stage-fs', onclick: toggleFs }, '全螢幕'));
  function toggleFs() { if (document.fullscreenElement) document.exitFullscreen(); else (clock.requestFullscreen || clock.webkitRequestFullscreen || (() => toast('此瀏覽器不支援全螢幕', 'err'))).call(clock); }

  async function keepAwake(on) {
    try {
      if (on && 'wakeLock' in navigator && !wakeLock) wakeLock = await navigator.wakeLock.request('screen');
      if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
    } catch { }
  }

  function tick() {
    const now = performance.now();
    if (s.mode === 'down') {
      if (s.running) s.remain = s.endAt - now;
      digits.textContent = fmt(Math.ceil(s.remain / 1000) * 1000);
      bar.style.width = (s.total ? Math.max(0, s.remain) / s.total * 100 : 0) + '%';
      clock.classList.toggle('warn', s.running && s.remain > 0 && s.remain <= s.warnSec * 1000);
      if (s.running && s.remain <= 0) {
        s.running = false; s.remain = 0; clock.classList.remove('warn'); clock.classList.add('done');
        label.textContent = '時間到！'; digits.textContent = '00:00'; if (s.sound) beep(4); syncBtns(); keepAwake(false); return;
      }
    } else {
      const el = s.swAcc + (s.running ? now - s.swStart : 0);
      digits.textContent = fmt(el, true);
      bar.style.width = '0%';
    }
    if (s.running) raf = requestAnimationFrame(tick);
  }
  function start() {
    if (s.running) return;
    audioCtx = audioCtx || (window.AudioContext ? new AudioContext() : null); // 使用者點擊時先啟用音效
    clock.classList.remove('done'); label.textContent = '';
    if (s.mode === 'down') { if (s.remain <= 0) s.remain = s.total; s.endAt = performance.now() + s.remain; }
    else s.swStart = performance.now();
    s.running = true; keepAwake(true); syncBtns(); tick();
    clearTimeout(endTimer); if (s.mode === 'down') endTimer = setTimeout(tick, s.remain + 30); // 分頁在背景時也能準時響鈴
  }
  function pause() {
    if (!s.running) return;
    if (s.mode === 'down') s.remain = s.endAt - performance.now(); else s.swAcc += performance.now() - s.swStart;
    s.running = false; cancelAnimationFrame(raf); clearTimeout(endTimer); keepAwake(false); syncBtns(); tick();
  }
  function reset() {
    s.running = false; cancelAnimationFrame(raf); clearTimeout(endTimer); keepAwake(false);
    s.remain = s.total; s.swAcc = 0; s.laps = []; lapsBox.innerHTML = '';
    clock.classList.remove('done', 'warn'); label.textContent = ''; syncBtns(); tick();
  }
  function setTotal(ms) { s.total = Math.max(1000, Math.min(ms, 24 * 3600000)); reset(); }
  const startBtn = h('button', { class: 'btn primary big', onclick: () => (s.running ? pause() : start()) }, '開始');
  const lapBtn = h('button', { class: 'btn big hidden', onclick: () => {
    if (!s.running) return;
    const el = s.swAcc + performance.now() - s.swStart;
    s.laps.push(el);
    lapsBox.prepend(h('div', { class: 'row', style: { justifyContent: 'space-between', borderBottom: '1px solid var(--line)', padding: '6px 0' } }, h('span', {}, `第 ${s.laps.length} 段`), h('b', { style: { fontVariantNumeric: 'tabular-nums' } }, fmt(el - (s.laps[s.laps.length - 2] || 0), true)), h('span', { class: 'muted' }, '累計 ' + fmt(el, true))));
  } }, '分段');
  function syncBtns() { startBtn.textContent = s.running ? '暫停' : (s.mode === 'down' && s.remain < s.total && s.remain > 0) || (s.mode === 'up' && s.swAcc) ? '繼續' : '開始'; lapBtn.classList.toggle('hidden', s.mode !== 'up'); }
  const lapsBox = h('div', { style: { marginTop: '10px', maxHeight: '220px', overflow: 'auto' } });

  // 倒數設定
  const minIn = h('input', { type: 'number', min: 0, max: 600, value: 5, inputmode: 'numeric', style: { width: '90px' } });
  const secIn = h('input', { type: 'number', min: 0, max: 59, value: 0, inputmode: 'numeric', style: { width: '90px' } });
  const applyCustom = () => setTotal(((parseInt(minIn.value) || 0) * 60 + (parseInt(secIn.value) || 0)) * 1000);
  minIn.addEventListener('change', applyCustom); secIn.addEventListener('change', applyCustom);
  const downSet = h('div', {},
    h('div', { class: 'preset-row' }, [1, 3, 5, 10, 15, 20, 30, 45, 50].map(m => h('button', { class: 'btn small', onclick: () => { minIn.value = m; secIn.value = 0; setTotal(m * 60000); } }, m + ' 分'))),
    h('div', { class: 'row', style: { marginTop: '10px' } }, minIn, h('span', {}, '分'), secIn, h('span', {}, '秒'), h('button', { class: 'btn small', onclick: applyCustom }, '設定')),
    h('div', { class: 'row', style: { marginTop: '6px' } },
      checkbox('時間到響鈴', s.sound, v => { s.sound = v; }),
      h('label', { class: 'check' }, '剩', h('input', { type: 'number', value: s.warnSec, min: 0, style: { width: '70px', minHeight: '36px' }, oninput: e => { s.warnSec = parseInt(e.target.value) || 0; } }), '秒時變色提醒')));

  const modeSeg = segmented([['down', '倒數計時'], ['up', '碼表／正計時']], s.mode, v => { s.mode = v; downSet.classList.toggle('hidden', v !== 'down'); reset(); });

  // 日期計算
  const d1 = h('input', { type: 'date', value: today() }), d2 = h('input', { type: 'date' }), addIn = h('input', { type: 'number', value: 30, inputmode: 'numeric' });
  const r1 = h('div', { class: 'note' }, '選擇兩個日期，計算相差天數'), r2 = h('div', { class: 'note' });
  const calc = () => {
    if (d1.value && d2.value) {
      const n = daysBetween(d1.value, d2.value);
      r1.innerHTML = '';
      r1.append(h('b', { style: { fontSize: '1.2rem', color: 'var(--text)' } }, `${Math.abs(n)} 天`), `　${n >= 0 ? '之後' : '之前'}（含首尾共 ${Math.abs(n) + 1} 天，約 ${(Math.abs(n) / 7).toFixed(1)} 週）`);
    }
    if (d1.value && addIn.value !== '') {
      const [y, m, d] = d1.value.split('-').map(Number);
      const dt = new Date(y, m - 1, d + (parseInt(addIn.value) || 0));
      r2.textContent = `起始日加 ${addIn.value} 天 → ${dt.getFullYear()} 年 ${dt.getMonth() + 1} 月 ${dt.getDate()} 日（星期${WEEK[dt.getDay()]}），民國 ${dt.getFullYear() - 1911} 年`;
    }
  };
  [d1, d2, addIn].forEach(x => x.addEventListener('input', calc));

  root.append(
    h('div', { class: 'panel' }, modeSeg, h('div', { style: { margin: '14px 0' } }, clock),
      h('div', { class: 'actions', style: { marginTop: 0 } }, startBtn, lapBtn, h('button', { class: 'btn big', onclick: reset }, '重設')),
      h('p', { class: 'muted', style: { fontSize: '.82rem' } }, '鍵盤：空白鍵開始／暫停，R 重設，F 全螢幕。計時中會盡量讓螢幕保持不關閉。'),
      h('div', { style: { marginTop: '8px' } }, downSet, lapsBox)),
    h('div', { class: 'panel' }, h('h3', {}, '日期與天數計算'),
      h('div', { class: 'fields' }, field('起始日', d1), field('結束日', d2), field('起始日加幾天（可輸入負數）', addIn)), r1, r2));
  calc();

  const onKey = e => {
    if (!root.isConnected) return document.removeEventListener('keydown', onKey);
    if (/input|textarea|select/i.test(document.activeElement.tagName)) return;
    if (e.code === 'Space') { e.preventDefault(); s.running ? pause() : start(); }
    else if (e.key === 'r' || e.key === 'R') reset();
    else if (e.key === 'f' || e.key === 'F') toggleFs();
  };
  document.addEventListener('keydown', onKey);
  // 切換分頁回來時更新畫面
  document.addEventListener('visibilitychange', () => { if (root.isConnected && s.running) tick(); });
  tick();
}
