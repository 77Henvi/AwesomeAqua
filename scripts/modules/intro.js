/**
 * scripts/modules/intro.js
 * หน้าเปิดเว็บ "น้ำเข้าตู้": เล่นเต็มราว 5 วินาทีเมื่อเข้าเว็บหรือรีเฟรช
 * ย้อนกลับ/กดมาจากหน้าอื่นในเว็บเดียวกัน เล่นแบบสั้น (ตู้น้ำเต็มแล้ว รอข้อมูลแล้วเปิดม่านเลย)
 * ภาพทั้งหมดอยู่ใน scripts/shared/tank.js ไฟล์นี้คุมจังหวะกับหน้าเว็บเท่านั้น
 */
const LOAD_WITHIN = 4500;                               // ไฟล์ภาพมาไม่ครบในเวลานี้ (เน็ตช้ามาก) ให้เข้าเว็บเลย
const PREPARE_WITHIN = 4000;                            // ไฟล์ครบแล้ว ให้การ์ดจอเตรียมได้อีกเท่านี้
const LONGEST = { full: 8000, short: 4000 };            // กันค้าง นับจากเริ่มเล่น

const root = document.documentElement;
const loader = document.getElementById('global-loader');
let revealed, done;
/** หน้าเว็บกำลังจะปรากฏ / หน้าเปิดจบแล้ว — โมดูลอื่นใช้รอก่อนเริ่มงานหนัก */
export const introReveal = new Promise(r => { revealed = r; });
export const introDone = new Promise(r => { done = r; });

window.introStarted = true;
window.hideLoader = () => {};
if (loader) run(); else { revealed(); done(); }

async function run() {
  const nav = performance.getEntriesByType('navigation')[0]?.type;
  const inside = document.referrer.startsWith(`${location.origin}/`);
  const short = nav === 'back_forward' || (inside && nav !== 'reload');
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let started = 0, ready = false, over = false, player = null, worker = null, timers = [];

  spellQuote();
  window.addEventListener('languageChanged', spellQuote);          // i18n เพิ่งใส่ข้อความภาษาที่ลูกค้าเลือก
  loader.classList.toggle('is-short', short);
  // เปิดไว้ในแท็บเบื้องหลัง: รอให้ลูกค้าสลับมาดูก่อนค่อยเริ่ม
  if (document.hidden) await new Promise(r => document.addEventListener('visibilitychange', r, { once: true }));

  const later = (fn, ms) => timers.push(setTimeout(fn, ms));
  function reveal() {
    root.classList.remove('intro-on');
    window.dispatchEvent(new Event('introreveal'));
    revealed();
  }
  function finish() {
    if (over) return;
    over = true;
    timers.forEach(clearTimeout);
    clearTimeout(giveUp);
    reveal();
    root.classList.remove('intro-hold');
    loader.classList.add('hidden');
    requestAnimationFrame(() => root.classList.remove('intro-rest'));
    window.removeEventListener('languageChanged', spellQuote);
    window.removeEventListener('resize', onResize);
    window.removeEventListener('keydown', onKey);
    setTimeout(() => {                                  // จางหายหมดแล้ว คืนการ์ดจอให้หน้าเว็บ
      loader.querySelector('canvas')?.remove();
      worker ? worker.terminate() : player?.free?.();
    }, 700);
    done();
  }
  function leave() {
    if (over) return;
    if (!started) return finish();
    reveal();
    later(() => player.leave(), 90);                    // ให้หน้าเว็บวาดเฟรมแรกก่อน
  }
  const leaveWhenReady = () => {
    if (ready && started && (short || still)) later(leave, Math.max(0, started + (still ? 900 : 650) - performance.now()));
  };
  const onTime = (name) => {
    if (over) return;
    if (name === 'loaded') { clearTimeout(giveUp); giveUp = setTimeout(finish, PREPARE_WITHIN); }
    if (name === 'start') {
      clearTimeout(giveUp);
      started = performance.now();
      loader.classList.add('is-playing');
      later(finish, short ? LONGEST.short : LONGEST.full);
      leaveWhenReady();
    }
    if (name === 'title') loader.classList.add('is-titled');
    if (name === 'ready') reveal();                     // ให้หน้าเว็บวาดเสร็จใต้ตู้ก่อนม่านฟองเปิด
    if (name === 'leave') {
      loader.classList.add('is-leaving');
      reveal();
      later(() => root.classList.remove('intro-hold'), 260);
    }
    if (name === 'end') finish();
  };

  const onResize = () => player?.resize(window.innerWidth, window.innerHeight);
  const onKey = (e) => { if (e.key === 'Escape') leave(); };
  window.hideLoader = () => { if (!ready) { ready = true; leaveWhenReady(); } };
  window.addEventListener('resize', onResize);
  window.addEventListener('keydown', onKey);
  loader.addEventListener('click', leave);              // แตะตรงไหนก็ข้ามได้
  let giveUp = setTimeout(finish, LOAD_WITHIN);

  const options = { width: window.innerWidth, height: window.innerHeight, dpr: window.devicePixelRatio || 1, short, still };
  const canvas = () => {
    const c = document.createElement('canvas');
    c.setAttribute('aria-hidden', 'true');
    loader.querySelector('canvas')?.remove();
    loader.prepend(c);
    return c;
  };
  async function onPage() {
    try {
      const { playTank } = await import('../shared/tank.js');
      if (over) return;
      player = await playTank(canvas(), { ...options, onTime });
      if (!player) finish();
    } catch (err) {
      console.warn('หน้าเปิดเว็บเล่นไม่ได้:', err);
      finish();
    }
  }
  if (typeof Worker !== 'function' || !HTMLCanvasElement.prototype.transferControlToOffscreen) return onPage();
  worker = new Worker(new URL('../workers/introWorker.js', import.meta.url), { type: 'module' });
  const fallBack = () => { if (!over && !started && worker) { worker.terminate(); worker = null; onPage(); } };
  worker.onerror = fallBack;
  worker.onmessage = ({ data }) => (data === 'unsupported' ? fallBack() : onTime(data));
  player = {
    leave: () => worker.postMessage({ type: 'leave' }),
    resize: (width, height) => worker.postMessage({ type: 'resize', width, height }),
  };
  const screen = canvas().transferControlToOffscreen();
  worker.postMessage({ type: 'play', canvas: screen, ...options }, [screen]);
}

/** แยก Quote เป็นตัวอักษร ให้ลอยขึ้นทีละตัว (สระ/วรรณยุกต์ไทยต้องติดไปกับพยัญชนะ) บรรทัดละหนึ่งกล่อง ส่วน <small> คือชื่อคนพูด ขึ้นทีเดียวตามหลัง */
function spellQuote() {
  const quote = loader.querySelector('.intro-name');
  const letters = typeof Intl.Segmenter === 'function'
    ? (text) => Array.from(new Intl.Segmenter('th', { granularity: 'grapheme' }).segment(text), part => part.segment)
    : (text) => [text];
  let i = 0;
  const lines = [...quote.childNodes].filter(node => node.textContent.trim()).map(node => {
    if (node.nodeName === 'SMALL') return node;
    const line = document.createElement('span');
    line.append(...letters(node.textContent.trim()).map(letter => {
      const el = document.createElement('i');
      el.textContent = letter;
      el.style.setProperty('--i', i++);
      return el;
    }));
    return line;
  });
  quote.style.setProperty('--count', i);
  quote.replaceChildren(...lines);
}
