// scripts/modules/today.js
// แถบ "งานวันนี้" บนหน้าแรก: งานที่แอดมินต้องทำต่อ กดแล้วพาไปหน้านั้นพร้อมกรองให้เลย
import { isLowStock } from '../shared/calc.js';
import { isOverdue }  from '../shared/shipments.js';
import { todayISO }   from '../shared/dates.js';

const DAY_MS = 86400000;

/**
 * สรุปงานค้าง ข้อมูลส่วนไหนเป็น null แปลว่ายังโหลดไม่สำเร็จ (ห้ามบอกว่า "ไม่มีงาน")
 * @returns {Array<{key, icon, label, count: number|null, note, urgent: boolean, go: string}>}
 */
export function todayTasks({ orders, parcels, fish }, today = todayISO(), now = Date.now()) {
  const pending = orders?.filter(o => o.status === 'pending');
  const oldest  = pending?.length ? Math.floor((now - Math.min(...pending.map(o => new Date(o.created_at)))) / DAY_MS) : 0;

  const waiting = parcels?.filter(p => p.status === 'pending');
  const due     = waiting?.filter(p => p.shipping_date <= today);
  const overdue = waiting?.filter(p => isOverdue(p, today)).length;

  const onSale = fish?.filter(f => !f.is_archived && f.priceMin > 0); // ราคา 0 = Coming Soon ยังไม่ต้องเติม
  const low    = onSale?.filter(f => f.stock > 0 && isLowStock(f.stock)).length;
  const out    = onSale?.filter(f => f.stock === 0).length;

  return [
    {
      key: 'orders', icon: 'ph-receipt', label: 'ออเดอร์รอชำระ', count: pending?.length ?? null,
      note: !pending?.length ? 'ไม่มีค้าง' : oldest ? `นานสุด ${oldest} วัน` : 'เข้ามาวันนี้',
      urgent: oldest >= 2, go: "switchTab('orders');setOrderStatusFilter('pending')",
    },
    {
      key: 'parcels', icon: 'ph-truck', label: 'ต้องส่งวันนี้', count: due?.length ?? null,
      note: overdue ? `เลยกำหนด ${overdue}` : waiting?.length > due?.length ? `รอส่งวันอื่น ${waiting.length - due.length}` : 'ไม่มีเลยกำหนด',
      urgent: overdue > 0, go: "switchTab('shipping');setShipmentStatusFilter('pending')",
    },
    {
      key: 'stock', icon: 'ph-fish-simple', label: 'ปลาใกล้หมด', count: low ?? null,
      note: out ? `หมดแล้ว ${out} ชนิด` : 'ไม่มีตัวที่หมด',
      urgent: out > 0, go: `switchTab('fish');setStockFilter('${low || !out ? 'low' : 'out'}')`,
    },
  ];
}

export function renderToday(data) {
  document.getElementById('todayStrip').innerHTML = todayTasks(data).map(t => `
    <button type="button" class="today-tile${t.urgent ? ' urgent' : ''}" onclick="${t.go}">
      <i class="ph ${t.icon}"></i>
      <span class="today-count">${t.count ?? '—'}</span>
      <span class="today-text"><b>${t.label}</b><small>${t.count === null ? 'โหลดไม่สำเร็จ' : t.note}</small></span>
    </button>`).join('');
}
