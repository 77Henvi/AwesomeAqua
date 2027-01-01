// scripts/shared/adminUtils.js
// ของใช้ร่วมกันเฉพาะหน้า admin
import { showToast, escapeHTML } from './utils.js';

const ICONS = {
  ok:   '<i class="ph-fill ph-check-circle" style="color:#10b981;"></i>',
  warn: '<i class="ph-fill ph-warning-circle" style="color:#f59e0b;"></i>',
  err:  '<i class="ph-fill ph-x-circle" style="color:#ef4444;"></i>',
};
/** แจ้งเตือนมุมจอ ข้อความถูก escape เสมอ */
export const notify = (kind, text) => showToast(`${ICONS[kind]} ${escapeHTML(text)}`);

/** ฿1,234 / -฿500 (เครื่องหมายลบอยู่หน้า ฿ เสมอ) */
export const baht = (n) => `${n < 0 ? '-' : ''}฿${Math.abs(Number(n) || 0).toLocaleString('th-TH')}`;

/** ข้อมูลเปลี่ยนแล้ว ให้ admin.js โหลดทุกอย่างใหม่พร้อมกัน ตัวเลขทุกหน้าจะได้ตรงกัน */
export const shopChanged = () => document.dispatchEvent(new Event('shop:changed'));

const running = new Set();
/** กันกดซ้ำ: งาน key เดียวกันจะไม่เริ่มใหม่จนกว่ารอบก่อนจะจบ และปุ่มกดไม่ได้ระหว่างนั้น */
export async function once(key, fn, ...buttonIds) {
  if (running.has(key)) return;
  running.add(key);
  const buttons = buttonIds.map(id => document.getElementById(id)).filter(Boolean);
  buttons.forEach(b => { b.disabled = true; });
  try {
    return await fn();
  } catch (err) {
    console.error(err);
    notify('err', 'ทำรายการไม่สำเร็จ เช็คอินเทอร์เน็ตแล้วลองใหม่');
  } finally {
    running.delete(key);
    buttons.forEach(b => { b.disabled = false; });
  }
}

/**
 * ดึงทุกแถว (Supabase ส่งให้ครั้งละไม่เกิน 1,000 แถว เกินจากนั้นหายเงียบๆ)
 * @param {Function} query ฟังก์ชันที่สร้าง query ใหม่ทุกครั้ง ต้องมี order ที่ลำดับไม่ซ้ำ เช่นปิดท้ายด้วย id
 */
export async function fetchAll(query, pageSize = 1000) {
  const rows = [];
  while (true) {
    const { data, error } = await query().range(rows.length, rows.length + pageSize - 1);
    if (error) return { data: null, error };
    rows.push(...data);
    if (data.length < pageSize) return { data: rows, error: null };
  }
}

/** ล็อกอินหมดอายุหรือใช้ไม่ได้แล้ว */
export const isAuthError = (error) =>
  error?.code === 'PGRST301' || error?.status === 401 || /jwt/i.test(error?.message || '');

/** แปลง error จากฟังก์ชันในฐานข้อมูล (docs/ADMIN_UPGRADE.sql) เป็นข้อความที่แอดมินทำต่อได้ */
export function dbMessage(error) {
  const msg = error?.message || '';
  if (error?.code === 'PGRST202') return 'ฐานข้อมูลยังไม่ได้อัปเกรด ต้องรัน docs/ADMIN_UPGRADE.sql ใน Supabase ก่อน';
  if (msg.includes('INSUFFICIENT_STOCK')) {
    const name = msg.split('INSUFFICIENT_STOCK:')[1]?.replace(/^\s*ขายปลา:\s*/, '').trim();
    return `สต็อกไม่พอแล้ว${name ? ` (${name})` : ''} เช็คจำนวนที่เหลืออีกครั้ง`;
  }
  if (msg.includes('FISH_NOT_FOUND'))  return 'ไม่พบปลาตัวนี้แล้ว อาจถูกลบไป';
  if (msg.includes('ORDER_NOT_FOUND')) return 'ไม่พบออเดอร์นี้แล้ว';
  if (msg.includes('LINKED_TO_ORDER')) return 'รายการนี้มาจากออเดอร์ ให้ยกเลิกที่หน้าออเดอร์แทน';
  return `ไม่สำเร็จ: ${msg || 'ไม่ทราบสาเหตุ'}`;
}
