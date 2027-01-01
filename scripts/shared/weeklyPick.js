// scripts/shared/weeklyPick.js
// เลือก "ปลาเด่นประจำสัปดาห์" แบบคำนวณล้วน ไม่แตะ DOM/network — ดู tests/weeklyPick.test.mjs

const DAY = 86400000;
const BANGKOK = 7 * 3600000;

/** ลำดับสัปดาห์ เปลี่ยนทุกวันจันทร์ 00:00 เวลาไทย ไม่ขึ้นกับเขตเวลาของเครื่องลูกค้า */
export function weekNumber(now) {
  // 1 ม.ค. 1970 เป็นวันพฤหัส บวก 3 วันให้สัปดาห์เริ่มวันจันทร์
  return Math.floor((Math.floor((now + BANGKOK) / DAY) + 3) / 7);
}

/**
 * ปลาที่มีของและมีรูป เรียงโดยเริ่มจากตัวเด่นของสัปดาห์นี้ สัปดาห์หน้าเลื่อนไปตัวถัดไป
 * ทุกเครื่องเห็นตัวเดียวกัน เพราะเรียงตาม id ไม่ใช่ลำดับที่โหลดมา
 */
export function spotlightOrder(fishList, now) {
  const ready = fishList
    .filter(f => f.stock > 0 && typeof f.image === 'string' && f.image.trim())
    .sort((a, b) => (String(a.id) < String(b.id) ? -1 : 1));
  if (!ready.length) return [];
  const start = weekNumber(now) % ready.length;
  return [...ready.slice(start), ...ready.slice(0, start)];
}
