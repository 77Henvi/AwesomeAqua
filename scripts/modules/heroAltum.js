/**
 * scripts/modules/heroAltum.js
 * ปลาเทวดาอัลตั้ม 3D ในฮีโร่ — ระหว่างโหลด (หรือเครื่องไม่รองรับ) จะเห็นภาพนิ่งใน <img> แทน
 */
import { ALTUM, createFishRenderer, runFishLoop, mul, place, rotX, rotY, rotZ } from '../shared/fish3d.js';

const VIEW_H = 5.15, VIEW_W = 3.7;                      // พื้นที่ที่ต้องเห็นครบ (ปลารวมครีบ + เผื่อแกว่ง)
const REST_YAW = 0.34;                                  // หัวหันซ้ายเข้าหาชื่อร้าน เอียงเข้าหาคนดู

/**
 * @param {HTMLElement} wrap กล่องเดิมของโลโก้ในฮีโร่ (มี <img> ภาพนิ่งอยู่ข้างใน)
 * @param {HTMLElement} hero ส่วนฮีโร่ทั้งส่วน ใช้รับเมาส์และเช็คว่าอยู่ในจอ
 */
export async function initHeroAltum(wrap, hero) {
  const canvas = document.createElement('canvas');
  canvas.className = 'hero-altum-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  const renderer = await createFishRenderer(canvas, ALTUM);
  if (!renderer) return false;                          // ภาพนิ่งยังอยู่ ไม่ต้องทำอะไร

  // เริ่มที่ท่าเดียวกับภาพนิ่งพอดี ตอนสลับจะได้ไม่เห็นปลาซ้อนสองตัว
  const s = { t: 0, phase: 0, power: 1, yaw: REST_YAW, yawV: 0, lookX: 0, lookY: 0, toX: 0, toY: 0, spin: 0, spinTo: 0, dart: 0 };

  function draw(dt) {
    s.t += dt;
    s.dart *= Math.exp(-dt * 1.4);
    const ease = 1 - Math.exp(-dt * 2.8);
    s.lookX += (s.toX - s.lookX) * ease;
    s.lookY += (s.toY - s.lookY) * ease;
    s.spin += (s.spinTo - s.spin) * (1 - Math.exp(-dt * 2.2));
    const effort = 1 + s.dart * 1.8;
    s.phase += dt * 2.1 * effort;
    s.power += (Math.min(effort, 2) - s.power) * Math.min(dt * 4, 1);

    const t = s.t;
    const yaw = REST_YAW + Math.sin(t * 0.33) * 0.34 + Math.sin(t * 0.13) * 0.16 + s.lookX * 0.45 + s.spin;
    const turn = dt > 0 ? (yaw - s.yaw) / dt : 0;
    s.yaw = yaw;
    s.yawV += (Math.max(-3, Math.min(3, turn)) - s.yawV) * Math.min(dt * 4, 1);
    const pitch = Math.sin(t * 0.47) * 0.04 - s.lookY * 0.10;

    // หมุนรอบลำตัว แล้วเลื่อนให้ทั้งตัวรวมหางอยู่กลางกรอบ
    const cy = Math.cos(yaw);
    const x = -0.52 * cy + Math.sin(t * 0.29) * 0.08 - s.dart * 0.22;
    const y = 0.14 + Math.sin(t * 0.71) * 0.06 + s.lookY * 0.06;
    const model = mul(mul(mul(place(x, y, 0), rotY(yaw)), rotZ(pitch)), rotX(s.yawV * 0.05));
    renderer.begin();
    renderer.fish({ model, yaw, time: t, phase: s.phase, power: s.power, bend: s.yawV * 0.5 });
  }

  if (window.matchMedia('(pointer: fine)').matches) {
    hero.addEventListener('pointermove', (e) => {
      s.toX = (e.clientX / window.innerWidth) * 2 - 1;
      s.toY = 1 - (e.clientY / window.innerHeight) * 2;
    }, { passive: true });
    hero.addEventListener('pointerleave', () => { s.toX = s.toY = 0; });
  }
  // แตะตัวปลา: พุ่งแล้วหมุนโชว์รอบตัว
  hero.addEventListener('click', (e) => {
    if (e.target.closest('button, a, [role="button"]')) return;
    const r = wrap.getBoundingClientRect();
    const nx = (e.clientX - r.left) / r.width - 0.5, ny = (e.clientY - r.top) / r.height - 0.5;
    if (nx * nx + ny * ny > 0.14 || s.spinTo - s.spin > 1) return;
    s.dart = 1;
    s.spinTo += Math.PI * 2;
  });

  wrap.appendChild(canvas);
  runFishLoop({
    el: hero, sizeOf: wrap, canvas, renderer, maxDpr: 2, draw,
    measure: (dpr) => {
      const w = Math.max(wrap.clientWidth, 1), h = Math.max(wrap.clientHeight, 1);
      renderer.resize(w, h, dpr, Math.max(VIEW_H, VIEW_W * h / w));   // ย่อให้ครบทั้งตัวไม่ว่ากรอบจะกว้างหรือสูง
    },
    settle: () => {},
    onLive: (live) => wrap.classList.toggle('is-live', live),
  });
  return true;
}
