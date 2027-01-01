/**
 * scripts/modules/aboutSchool.js
 * ส่วน "เกี่ยวกับเรา": ฝูงหมออัลติฟรอนคละขนาดว่ายออกจากจอวิดีโอ แล้วว่ายข้ามจอไปกลับเป็นขบวน และแสงรอบจอที่เปลี่ยนสีตามวิดีโอ
 * เครื่องที่ไม่รองรับ WebGL2 จะเห็นวิดีโอกับแสงตามปกติ ไม่มีฝูงปลา
 */
import { ALTIFRONS, createFishRenderer, runFishLoop, mul, place, rotX, rotY, rotZ } from '../shared/fish3d.js';

const PX = 100;                                         // 1 หน่วยในฉาก = 100px บนจอ
const BODY = 2.46;                                      // ความยาวปลาในไฟล์โมเดล
const SPEED = 0.36;                                     // ความเร็วว่าย เป็นเท่าของความยาวตัวใหญ่สุดต่อวินาที

// ขบวนฝูง ทุกระยะเป็นเท่าของความยาวตัวใหญ่สุด: back ตามหลังหัวฝูง, up สูงกว่าหัวฝูง, side เยื้องเข้า-ออกจากจอ
const SCHOOL = [
  { size: 1.00, back: 0.00, up: 0.00, side: 0.00 },
  { size: 0.76, back: 0.82, up: 0.36, side: -0.12 },
  { size: 0.60, back: 0.74, up: -0.34, side: 0.12 },
  { size: 0.47, back: 1.36, up: 0.02, side: 0.05 },
  { size: 0.36, back: 1.58, up: 0.38, side: -0.06 },
];

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** แสงรอบจอ: ย่อภาพวิดีโอลงเหลือไม่กี่พิกเซลแล้วขยาย ได้แสงฟุ้งโดยไม่ต้องใช้ blur ซึ่งหนักบนมือถือ */
function initTankLight(box, video) {
  const light = document.createElement('canvas');
  light.className = 'about-tank-light';
  light.setAttribute('aria-hidden', 'true');
  light.width = light.height = 48;
  const out = light.getContext('2d');
  const tiny = document.createElement('canvas');
  tiny.width = tiny.height = 5;
  const dot = tiny.getContext('2d');
  const still = window.matchMedia('(prefers-reduced-motion: reduce)');
  let timer = 0, first = true;

  function paint() {
    if (video.readyState < 2) return;
    const w = video.videoWidth, h = video.videoHeight;
    dot.drawImage(video, 0, h * 0.3, w, h * 0.4, 0, 0, 5, 5);   // ช่วงกลางภาพคือตู้ปลา
    // ย้อมไปทางเขียวน้ำของแบรนด์ แสงจะไม่ขุ่นเวลาคนเดินผ่านหน้ากล้อง แต่ยังสว่าง-มืดตามวิดีโอ
    dot.globalCompositeOperation = 'color';
    dot.fillStyle = 'rgba(44, 172, 173, 0.62)';
    dot.fillRect(0, 0, 5, 5);
    dot.globalCompositeOperation = 'lighter';
    dot.fillStyle = 'rgba(14, 92, 96, 0.75)';
    dot.fillRect(0, 0, 5, 5);
    dot.globalCompositeOperation = 'source-over';
    out.globalAlpha = first ? 1 : 0.14;                 // ผสมกับเฟรมก่อน แสงจึงค่อยๆ เปลี่ยน ไม่กระพริบ
    out.drawImage(tiny, 0, 0, 48, 48);
    first = false;
    light.classList.add('is-lit');
  }
  new IntersectionObserver(([e]) => {
    clearInterval(timer);
    if (e.isIntersecting) { paint(); if (!still.matches) timer = setInterval(paint, 120); }
  }).observe(box);
  video.addEventListener('loadeddata', paint, { once: true });
  box.prepend(light);
}

async function initSchool(box) {
  const section = box.closest('.about-hero');
  const text = section.querySelector('.about-hero-content');
  const canvas = document.createElement('canvas');
  canvas.className = 'about-school';
  canvas.setAttribute('aria-hidden', 'true');
  const renderer = await createFishRenderer(canvas, ALTIFRONS);
  if (!renderer) return;
  section.appendChild(canvas);
  // เงาบนทราย: อยู่ใต้วิดีโอ จึงเป็น div แยกจาก canvas ที่อยู่เหนือวิดีโอ
  const shadows = SCHOOL.map(() => {
    const el = document.createElement('div');
    el.className = 'about-fish-shadow';
    el.setAttribute('aria-hidden', 'true');
    section.insertBefore(el, text);
    return el;
  });

  let w = 1, h = 1, top = 0, t = 0, gone = 0, burst = 0, out = false;
  let lane, tank;                                       // เส้นทางว่าย และจุดที่ปลาโผล่ออกมา (หน่วย px บน canvas)
  const pointer = { x: 0, y: 0, on: false };
  const school = SCHOOL.map((f, i) => ({ ...f, i, enter: 0, phase: i * 1.9, yaw: null, yawV: 0, power: 1, dx: 0, dy: 0 }));

  /** วางเส้นทางไปกลับ: ขาไปอยู่ใกล้คนดู กลับตัวที่ขอบ ขากลับอยู่ไกลกว่า และลอดใต้ข้อความเสมอ */
  function plan() {
    const c = canvas.getBoundingClientRect(), v = box.querySelector('.fish-video-wrap').getBoundingClientRect();
    tank = { x: v.left - c.left + v.width / 2, y: v.top - c.top + v.height * 0.46 };
    let right = 0, bottom = 0;
    for (const el of text.querySelectorAll('h2, p')) {
      const range = document.createRange();
      range.selectNodeContents(el);
      const r = range.getBoundingClientRect();
      right = Math.max(right, r.right - c.left);
      bottom = Math.max(bottom, r.bottom - c.top);
    }
    const beside = bottom > 40;                         // จอกว้าง: ข้อความอยู่ข้างวิดีโอ ต้องลอดใต้
    const room = h - bottom;
    top = canvas.offsetTop;
    let size = clamp(w * 0.18, 125, 225);
    if (beside) size = Math.min(size, room / 0.7);
    const turn = size * 0.4;
    const edge = beside ? size * 0.5 + turn : -size * 0.3;   // มือถือจอแคบ ให้กลับตัวนอกขอบจอ ขบวนจะได้เหยียด
    const x0 = edge, x1 = w - edge;
    lane = { size, turn, sand: section.clientHeight * (beside ? 0.27 : 0.14), x0, x1, length: 2 * (x1 - x0) + 2 * Math.PI * turn,
      low: beside ? (bottom + h) / 2 : h * 0.60, high: beside ? h * 0.58 : h * 0.42,
      from: beside ? right + size * 0.6 : x0, to: x1,
      squeeze: beside ? clamp((room / size - 0.42) / 0.7, 0, 1) : 1 };
  }
  const rise = (x) => { const k = clamp((x - lane.from) / (lane.to - lane.from), 0, 1); return k * k * (3 - 2 * k); };

  /** ตำแหน่งบนเส้นทางที่ระยะ d: วิ่งซ้าย กลับตัว วิ่งขวา กลับตัว */
  function along(d) {
    const { x0, x1, turn, length } = lane, run = x1 - x0, arc = Math.PI * turn;
    d = ((d % length) + length) % length;
    if (d < run) return { x: x1 - d, z: turn, vx: -1, vz: 0 };
    d -= run;
    if (d < arc) { const a = d / turn; return { x: x0 - Math.sin(a) * turn, z: Math.cos(a) * turn, vx: -Math.cos(a), vz: -Math.sin(a) }; }
    d -= arc;
    if (d < run) return { x: x0 + d, z: -turn, vx: 1, vz: 0 };
    const a = (d - run) / turn;
    return { x: x1 + Math.sin(a) * turn, z: -Math.cos(a) * turn, vx: Math.cos(a), vz: Math.sin(a) };
  }

  function swim(f, dt) {
    if (out) f.enter = Math.min(f.enter + dt / 3.4, 1);
    const L = lane.size, scale = L * f.size / PX / BODY;
    const at = along(gone - (f.back + Math.sin(t * 0.37 + f.i * 2.3) * 0.05) * L);
    const px = at.x - at.vz * f.side * L, k0 = rise(px);
    const spread = lane.squeeze + (1 - lane.squeeze) * k0;
    const py = lane.low + (lane.high - lane.low) * k0 - f.up * spread * L + Math.sin(t * 0.6 + f.i * 2.1) * L * 0.025;
    let x = (px - w / 2) / PX, y = (h / 2 - py) / PX, z = (at.z + at.vx * f.side * L) / PX;
    const climb = (rise(px - 2) - rise(px + 2)) / 4 * (lane.high - lane.low) * at.vx;  // หัวเชิดหรือกดตามทาง

    // หลบเมาส์หรือนิ้ว
    let pushX = 0, pushY = 0;
    if (pointer.on) {
      const ax = x + f.dx - pointer.x, ay = y + f.dy - pointer.y, d = Math.hypot(ax, ay) || 1;
      const near = clamp(1 - d / 1.7, 0, 1);
      pushX = ax / d * near * 0.75;
      pushY = ay / d * near * 0.75;
    }
    const ease = 1 - Math.exp(-dt * 2.4);
    f.dx += (pushX - f.dx) * ease;
    f.dy += (pushY - f.dy) * ease;
    x += f.dx;
    y += f.dy;

    // ตอนโผล่: เริ่มตัวเล็กๆ อยู่ในตู้ในวิดีโอ แล้วว่ายออกมาเข้าที่
    const e = clamp(f.enter * 1.5 - f.i * 0.125, 0, 1);
    const k = e * e * (3 - 2 * e);
    x += ((tank.x - w / 2) / PX - x) * (1 - k);
    y += ((h / 2 - tank.y) / PX - y) * (1 - k);
    z -= (1 - k) * 2;

    let yaw = Math.atan2(at.vz, -at.vx);
    yaw += Math.cos(yaw) * 0.16;                        // หันหน้าเข้าหาคนดูเล็กน้อยทั้งขาไปและขากลับ
    if (f.yaw !== null) yaw = f.yaw + Math.atan2(Math.sin(yaw - f.yaw), Math.cos(yaw - f.yaw));
    const turn = dt > 0 && f.yaw !== null ? (yaw - f.yaw) / dt : 0;
    f.yaw = yaw;
    f.yawV += (clamp(turn, -2, 2) - f.yawV) * Math.min(dt * 3, 1);
    const effort = 1 + burst * 1.4 + (e > 0 && e < 1 ? 0.7 : 0);
    f.power += (effort - f.power) * Math.min(dt * 3, 1);
    f.phase += dt * (2.1 + (1 - f.size) * 1.9) * f.power; // ตัวเล็กตีหางถี่กว่า
    const pitch = Math.sin(t * 0.5 + f.i * 1.7) * 0.035 - Math.atan(climb) * 0.8;
    const size = scale * (0.3 + 0.7 * k);
    const model = mul(mul(mul(place(x, y, z), rotY(yaw)), rotZ(pitch)), rotX(f.yawV * 0.12));
    for (let n = 0; n < 12; n++) if (n % 4 < 3) model[n] *= size;
    // เงาทอดไปทางซ้ายตามทิศแสง ยิ่งลอยสูงยิ่งจางและกว้าง
    const sx = x * PX + w / 2, sy = h / 2 - y * PX;
    const ground = Math.max(h - lane.sand * (0.42 - z * 0.16), sy + L * f.size * 0.30);
    const lift = Math.max(ground - sy, 0), shown = clamp(1 - lift / (h * 0.55), 0, 1) * k;
    const wide = L * f.size * (0.35 + 0.65 * Math.abs(Math.cos(yaw))) * (1 + lift / h * 0.5);
    shadows[f.i].style.transform = `translate3d(${(sx - lift * 0.15 - 50).toFixed(1)}px,${(ground + top - 50).toFixed(1)}px,0) scale(${(wide / 100).toFixed(3)},${(wide * 0.15 / 100).toFixed(3)})`;
    shadows[f.i].style.opacity = Math.min(shown * 1.15, 1).toFixed(3);

    return { z, model, yaw, time: t + f.i * 7, phase: f.phase, power: Math.min(f.power, 2), bend: f.yawV * 0.55,
      fade: clamp(e * 2.5, 0, 1), water: clamp(0.10 - z * 0.20, 0, 0.40) };
  }

  function draw(dt) {
    t += dt;
    burst *= Math.exp(-dt * 1.1);
    if (out) gone += dt * lane.size * SPEED * (1 + burst * 2.2);
    renderer.begin();
    school.map(f => swim(f, dt)).filter(f => f.fade > 0).sort((a, b) => a.z - b.z).forEach(renderer.fish);
  }

  const toScene = (e) => {
    const r = canvas.getBoundingClientRect();
    pointer.x = (e.clientX - r.left - r.width / 2) / PX;
    pointer.y = (r.height / 2 - (e.clientY - r.top)) / PX;
    return Math.abs(pointer.x) < r.width / 2 / PX && Math.abs(pointer.y) < r.height / 2 / PX;
  };
  section.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') pointer.on = toScene(e); }, { passive: true });
  section.addEventListener('pointerleave', () => { pointer.on = false; });
  // แตะใกล้ฝูง: ทั้งฝูงพุ่งไปข้างหน้า
  section.addEventListener('click', (e) => { if (toScene(e)) burst = 1; });

  // เริ่มว่ายออกมาเมื่อเห็นวิดีโอแล้วจริงๆ ไม่ใช่ตอนขอบส่วนเพิ่งโผล่
  const seen = new IntersectionObserver(([e]) => { if (e.isIntersecting) { out = true; seen.disconnect(); } }, { threshold: 0.3 });
  seen.observe(box);

  new ResizeObserver(plan).observe(text);               // สลับภาษาแล้วข้อความสูงไม่เท่าเดิม
  runFishLoop({
    el: section, sizeOf: canvas, canvas, renderer, maxDpr: 1.5, draw,
    measure: (dpr) => {
      w = Math.max(canvas.clientWidth, 1);
      h = Math.max(canvas.clientHeight, 1);
      renderer.resize(w, h, dpr, h / PX);
      const before = lane;
      plan();
      // เริ่มจากหน้าตู้ในวิดีโอ ถ้าแค่ย่อขยายจอ ให้ฝูงอยู่ช่วงเดิมของเส้นทาง
      gone = before ? gone / before.length * lane.length : lane.x1 - tank.x;
    },
    settle: () => { out = true; gone = lane.x1 - w * 0.5; school.forEach(f => { f.enter = 1; f.yaw = null; }); },
    onLive: (live) => {
      canvas.classList.toggle('is-live', live);
      shadows.forEach(el => { el.hidden = !live; });
    },
  });
}

/** @param {HTMLElement} box กล่อง .video-showcase */
export function initAboutSchool(box) {
  const video = box.querySelector('video');
  if (video) initTankLight(box, video);
  return initSchool(box);
}
