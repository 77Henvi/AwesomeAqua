// scripts/modules/fishArchive.js
// จัดการสถานะ "เลิกขาย" ของปลา
import { supabase } from '../../supabase.js';
import { notify, once, shopChanged } from '../shared/adminUtils.js';

const run = (id, query, okText, failText) => once(`archive-${id}`, async () => {
  const { error } = await query();
  if (error) { notify('err', failText); return; }
  notify('ok', okText);
  shopChanged();
});

/** "เลิกขาย" ซ่อนปลาจากหน้าร้าน/ตารางหลัก แต่ไม่ลบข้อมูล กลับมาเปิดขายใหม่ได้ */
export function archiveFish(id, { ask = true } = {}) {
  if (ask && !confirm('เลิกขายปลาตัวนี้เลยไหม?\n\nปลาจะหายจากหน้าร้านและตาราง "ขายอยู่" แต่ประวัติรายรับ/รายจ่ายเดิมจะไม่หายไป และกลับมาเปิดขายใหม่ได้ทีหลังจากแท็บ "เลิกขายแล้ว"')) return;
  return run(id, () => supabase.from('fish').update({ is_archived: true }).eq('id', id), 'เลิกขายเรียบร้อย', 'เลิกขายไม่สำเร็จ');
}

export const restoreFish = (id) =>
  run(id, () => supabase.from('fish').update({ is_archived: false }).eq('id', id), 'เปิดขายอีกครั้งเรียบร้อย', 'เปิดขายไม่สำเร็จ');

/** "ลบถาวร" ใช้เฉพาะกรณีกรอกผิด/ไม่เคยขายจริง กู้คืนไม่ได้ */
export function hardDeleteFish(id) {
  if (!confirm('⚠️ ลบถาวร ไม่สามารถกู้คืนได้!\n\nยืนยันว่าจะลบปลานี้ทิ้งจริงๆ ใช่ไหม? (แนะนำให้ใช้ "เลิกขาย" แทน ถ้าเคยมีการขายปลาตัวนี้ไปแล้ว)')) return;
  return run(id, () => supabase.from('fish').delete().eq('id', id), 'ลบปลาถาวรเรียบร้อย', 'ลบไม่ได้');
}
