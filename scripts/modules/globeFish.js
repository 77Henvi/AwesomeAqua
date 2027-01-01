/**
 * scripts/modules/globeFish.js
 * ปลา 3D ว่ายรอบลูกโลกในการ์ด Aqua World: เทวดาอัลตั้มกับหมออัลติฟรอน (อเมริกาใต้) และปักเป้าเอมบู (แอฟริกา)
 * เครื่องที่ไม่รองรับ WebGL2 จะเห็นลูกโลกอย่างเดียว
 */
import { ALTUM, ALTIFRONS, MBU, FOV, createFishRenderer, runFishLoop, mul, place, rotX, rotY, rotZ } from '../shared/fish3d.js';

const R = 4;                                            // รัศมีลูกโลกในหน่วยฉากปลา
const SUN = [0.50, 0.62, 0.60];                         // แสงมาจากขวาบนด้านหน้า ทางเดียวกับที่ส่องลูกโลก
const PACE = 0.17;                                      // ว่ายรอบโลก เรเดียนต่อวินาที (รอบละประมาณ 37 วินาที)
const LINGER = 0.50;                                    // ช้าลงตอนผ่านหน้า เร็วขึ้นตอนอยู่หลังโลก

// way: 1 ว่ายไปขวา -1 ว่ายไปซ้าย, out: ห่างจากแกนโลกกี่เท่าของรัศมี, up: สูงต่ำ, at: ตำแหน่งเริ่ม (0 = กลางส่วนที่มองเห็น), long/tall: ขนาดในไฟล์โมเดล
const FISH = [
  { kind: 0, home: 'South America', size: 0.60, way: -1, out: 1.14, up: 0.45, at: -0.10, long: 3.2, tall: 4.6, beat: 2.3 },
  { kind: 1, home: 'South America', size: 0.95, way: 1, out: 1.05, up: 1.15, at: 0.35, long: 2.46, tall: 1.1, beat: 3.0 },
  { kind: 1, home: 'South America', size: 0.62, way: 1, out: 1.05, up: 2.15, at: -2.00, long: 2.46, tall: 1.1, beat: 3.9 },
  { kind: 2, home: 'Africa', size: 1.25, way: -1, out: 1.09, up: -0.50, at: 0.60, long: 2.27, tall: 0.8, beat: 3.2 },
];

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * @param {HTMLElement} card การ์ดทั้งใบ
 * @param {HTMLElement} host กล่องวงกลมของลูกโลก
 * @returns ตัวสั่งปลา { call(ทวีป), poke(x, y) } หรือ null ถ้าเครื่องไม่รองรับ
 */
export async function initGlobeFish(card, host) {
  const canvas = document.createElement('canvas');
  canvas.className = 'globe-fish';
  canvas.setAttribute('aria-hidden', 'true');
  const sun = { sun: SUN, sunColor: [1, 1, 1], haze: [0.03, 0.08, 0.16] };
  const renderer = await createFishRenderer(canvas, [ALTUM, ALTIFRONS, MBU].map(s => ({ ...s, ...sun })));
  if (!renderer) return null;
  card.appendChild(canvas);
  const shadows = FISH.map(() => {
    const el = document.createElement('div');
    el.className = 'globe-fish-shadow';
    host.appendChild(el);
    return el;
  });

  let t = 0, front = 0, px = 1, eye = 1, ball = R, mid = { x: 0, y: 0 }, half = 0;   // px ต่อหน่วย, ระยะกล้อง, ลูกโลกบน canvas
  const sunLen = Math.hypot(...SUN), L = SUN.map(v => v / sunLen);
  const fish = FISH.map((f, i) => ({ ...f, i, round: unwarp(f.at), rush: 0, dash: 0, enter: 0, phase: i * 1.7, yaw: null, yawV: 0, power: 1, spot: null }));

  // round เดินสม่ำเสมอ ส่วน angle คือตำแหน่งจริงที่ช้าตอนอยู่หน้าโลก ทั้งคู่วัดจาก front
  function angle(round) { return round - LINGER * Math.sin(round); }
  function unwarp(a) { let r = a; for (let n = 0; n < 12; n++) r -= (angle(r) - a) / (1 - LINGER * Math.cos(r)); return r; }

  function swim(f, dt) {
    f.enter = Math.min(f.enter + dt / 1.4, 1);
    f.dash *= Math.exp(-dt * 1.3);
    const extra = Math.min(f.rush * (1 - Math.exp(-dt * 1.3)), dt * 1.9);
    f.rush -= extra;
    f.round += f.way * (dt * PACE * (1 + f.dash * 5) + extra);

    const a = front + angle(f.round), far = f.out * R, lean = 0.10;  // วงโคจรเอียง ด้านหน้าต่ำกว่าด้านหลัง
    const x = far * Math.sin(a), z = far * Math.cos(a);
    const y = f.up - lean * z + Math.sin(t * 0.55 + f.i * 2.1) * 0.10;
    const climb = lean * Math.sin(a) * f.way;

    let yaw = Math.atan2(-f.way * Math.sin(a), -f.way * Math.cos(a));
    yaw += Math.cos(yaw) * 0.20;                        // หันหน้าเข้าหาคนดูเล็กน้อย
    if (f.yaw !== null) yaw = f.yaw + wrap(yaw - f.yaw);
    const turn = dt > 0 && f.yaw !== null ? (yaw - f.yaw) / dt : 0;
    f.yaw = yaw;
    f.yawV += (clamp(turn, -2, 2) - f.yawV) * Math.min(dt * 3, 1);
    const effort = 1 + f.dash * 1.3 + Math.min(f.rush, 1) * 0.9;
    f.power += (effort - f.power) * Math.min(dt * 4, 1);
    f.phase += dt * f.beat * f.power;

    const pitch = Math.sin(t * 0.5 + f.i * 1.7) * 0.03 - Math.atan(climb);
    const model = mul(mul(mul(place(x, y, z), rotY(yaw)), rotZ(pitch)), rotX(f.yawV * 0.15));
    for (let n = 0; n < 12; n++) if (n % 4 < 3) model[n] *= f.size;

    const near = eye / (eye - z);
    f.spot = z > 0 ? { x: mid.x + x * px * near, y: mid.y - y * px * near, w: f.long * f.size * px * near * 0.5 * Math.max(Math.abs(Math.cos(yaw)), 0.25), h: f.tall * f.size * px * near * 0.5 } : null;
    shade(f, x, y, z, yaw);
    return { z, kind: f.kind, model, yaw, time: t + f.i * 7, phase: f.phase, power: Math.min(f.power, 2), bend: f.yawV * 0.5,
      fade: f.enter, water: clamp(0.20 - z * 0.05, 0, 0.5) };
  }

  /** เงาปลาบนผิวโลก: ลากเส้นจากปลาสวนทิศแสงไปชนทรงกลม */
  function shade(f, x, y, z, yaw) {
    const el = shadows[f.i];
    const b = x * L[0] + y * L[1] + z * L[2], q = b * b - (x * x + y * y + z * z - ball * ball);
    const s = q > 0 ? b - Math.sqrt(q) : -1;
    const hz = z - s * L[2];
    if (s < 0 || hz <= 0) { el.style.opacity = 0; return; }
    const near = eye / (eye - hz), hx = (x - s * L[0]) * px * near, hy = -(y - s * L[1]) * px * near;
    const wide = f.long * f.size * px * near * Math.max(Math.abs(Math.cos(yaw)), 0.3), tall = f.tall * f.size * px * near * 0.75;
    el.style.transform = `translate3d(${(half + hx - 50).toFixed(1)}px,${(half + hy - 50).toFixed(1)}px,0) scale(${(wide / 100).toFixed(3)},${(tall / 100).toFixed(3)})`;
    el.style.opacity = (clamp(0.62 - s * 0.10, 0, 0.55) * clamp(hz / 1.2, 0, 1) * f.enter).toFixed(3);
  }

  const offFront = (f) => Math.abs(wrap(angle(f.round)));
  /** ระยะที่ต้องว่ายไปข้างหน้าจนถึงตำแหน่ง a */
  function ahead(f, a) {
    const gap = (unwarp(a) - f.round) * f.way % (Math.PI * 2);
    return gap < 0 ? gap + Math.PI * 2 : gap;
  }

  function draw(dt) {
    t += dt;
    // ไม่ปล่อยให้หน้าโลกว่าง: ถ้าปลาไปอยู่ข้างหลังหมด ตัวที่ใกล้โผล่ที่สุดรีบมา
    if (fish.every(f => offFront(f) > 1.15 && f.rush < 0.05)) {
      const next = fish.map(f => ({ f, gap: ahead(f, -f.way * 0.7) })).sort((a, b) => a.gap - b.gap)[0];
      next.f.rush = next.gap;
    }
    renderer.begin();
    fish.map(f => swim(f, dt)).sort((a, b) => a.z - b.z).forEach(renderer.fish);
  }

  runFishLoop({
    el: card, sizeOf: canvas, canvas, renderer, maxDpr: 1.5, draw,
    measure: (dpr) => {
      const w = Math.max(canvas.clientWidth, 1), h = Math.max(canvas.clientHeight, 1);
      const c = canvas.getBoundingClientRect(), g = host.getBoundingClientRect();
      half = g.width / 2;
      mid = { x: g.left - c.left + half, y: g.top - c.top + half };
      px = half * 0.978 / R;                            // 0.978 = ขอบโลกจริงในกล่องของ miniGlobe
      eye = h / px / 2 / Math.tan(FOV / 2);
      ball = R / Math.hypot(1, R / eye);                // ทรงกลมที่มองผ่านกล้องนี้แล้วขอบตรงกับลูกโลก
      const seen = (Math.max(mid.x - half, 0) + Math.min(mid.x + half, w)) / 2;   // การ์ดตัดขอบลูกโลก กลางส่วนที่เห็นจึงเยื้อง
      front = Math.asin(clamp((seen - mid.x) / half * 1.3, -0.8, 0.8));
      renderer.resize(w, h, dpr, h / px, [mid.x / w * 2 - 1, 1 - mid.y / h * 2], [0, 0, 0, ball]);
    },
    settle: () => fish.forEach(f => { f.round = unwarp(f.at); f.rush = f.dash = 0; f.enter = 1; f.yaw = null; }),
    onLive: (live) => {
      canvas.classList.toggle('is-live', live);
      shadows.forEach(el => { el.hidden = !live; });
    },
  });

  return {
    /** เลือกทวีป: ปลาของทวีปนั้นที่อยู่หลังโลกรีบว่ายมาข้างหน้า */
    call(continent) {
      for (const f of fish) {
        // ยังอยู่ข้างหน้าและยังไม่เลยกลาง ไม่ต้องรีบ
        const a = wrap(angle(f.round)) * f.way;
        if (f.home === continent && !(a > -1 && a < 0.35)) f.rush = ahead(f, -f.way * (0.3 + f.i * 0.12));
      }
    },
    /** แตะโดนปลาไหม ถ้าโดนให้พุ่ง */
    poke(clientX, clientY) {
      const c = canvas.getBoundingClientRect(), x = clientX - c.left, y = clientY - c.top;
      const hit = fish.find(({ spot }) => spot && Math.hypot((x - spot.x) / spot.w, (y - spot.y) / spot.h) < 1);
      if (hit) hit.dash = 1;
      return !!hit;
    },
  };
}
