// scripts/shared/orders.js
// ฟังก์ชัน "ล้วน" (pure) ที่ใช้ในแท็บ Orders ฝั่ง admin (browser, ESM)
//
// ⚠️ ไฟล์นี้กับ api/_shared/orderHelpers.js มีเนื้อหาเหมือนกันโดยตั้งใจ (ไม่ใช่ import ต่อกัน)
// เหตุผล: api/ บน Vercel เป็นพื้นที่ของ serverless functions เท่านั้น เบราว์เซอร์ดึงไฟล์จาก
// /api/*.js ผ่าน GET ไม่ได้เลย (จะเจอ 404 ทันที) ส่วน scripts/ ถูกเสิร์ฟเป็น static file ได้ปกติ
// แต่ api/messenger-webhook.js (CJS, server-side) ก็ require() ไฟล์ที่อยู่ใน scripts/ (ESM
// scope จาก package.json "type":"module") ไม่ได้เหมือนกัน (ได้ exports ว่างเปล่าแบบเงียบๆ)
//
// สรุป: ฝั่ง browser กับฝั่ง server เข้าถึงกันไม่ได้ทั้งสองทาง เลยต้องมี 2 ชุดไฟล์แยกกัน
// ถ้าจะแก้ logic การจัดการออเดอร์ ต้องแก้ทั้ง 2 ไฟล์นี้ให้ตรงกัน:
//   - scripts/shared/orders.js        (ไฟล์นี้ — ฝั่ง admin browser)
//   - api/_shared/orderHelpers.js     (ฝั่ง webhook/notify-restock, server)

export const STATUS_LABEL = { pending: 'รอชำระ', paid: 'ชำระแล้ว', cancelled: 'ยกเลิก' };
export const STATUS_COLOR = { pending: '#d97706', paid: '#059669', cancelled: '#dc2626' };
export const STATUS_EMOJI = { pending: '⏳', paid: '✅', cancelled: '❌' };

const MONTH_SHORT = ['ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.'];

// ── กรองออเดอร์ตามสถานะที่เลือกในแท็บ ('all' = ไม่กรอง) ──
export function filterOrdersByStatus(orders, status) {
  if (!Array.isArray(orders)) return [];
  return status === 'all' ? orders : orders.filter(o => o.status === status);
}

// ── จัดกลุ่มรายการสินค้า (จาก finance ที่มี order_id) ตามออเดอร์ ──
export function groupItemsByOrder(financeRows) {
  const byOrder = {};
  (financeRows || []).forEach(row => {
    if (!row.order_id) return;
    if (!byOrder[row.order_id]) byOrder[row.order_id] = [];
    byOrder[row.order_id].push(row);
  });
  return byOrder;
}

// ── แปลง ISO date เป็นรูปแบบไทยสั้นๆ ที่ใช้แสดงในการ์ดออเดอร์ ──
export function formatOrderDate(iso) {
  const d = new Date(iso);
  const y = d.getFullYear() + 543;
  return `${d.getDate()} ${MONTH_SHORT[d.getMonth()]} ${String(y).slice(-2)} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

// ── สถานะถัดไปที่แอดมินกดได้จากสถานะปัจจุบัน (ใช้ตัดสินใจว่าจะโชว์ปุ่มไหน) ──
export function nextActionsForStatus(status) {
  if (status === 'pending')   return ['paid', 'cancelled'];
  if (status === 'paid')      return ['pending', 'cancelled']; // กดผิด หรือลูกค้าขอคืนเงิน
  if (status === 'cancelled') return ['pending'];
  return [];
}

// ── สรุปยอดรวมของออเดอร์ทั้งหมดที่กรองแล้ว (ใช้เช็คความถูกต้องของหน้า/เทส) ──
export function sumOrderTotals(orders) {
  return (orders || []).reduce((sum, o) => sum + (o.total_amount || 0), 0);
}
