// scripts/modules/orders.js
// หน้า "ออเดอร์" — ดูรายการสั่งซื้อที่มาจากตะกร้า Messenger + อัปเดตสถานะ
import { supabase }  from '../../supabase.js';
import { adminEmpty, escapeHTML } from '../shared/utils.js';
import { notify, once, baht, fetchAll, dbMessage, shopChanged } from '../shared/adminUtils.js';
import { STATUS_LABEL, STATUS_COLOR, filterOrdersByStatus, groupItemsByOrder, formatOrderDate, nextActionsForStatus }
  from '../shared/orders.js';
import { openParcelModal, getShipmentGroups } from './shipping.js';

// กล่องข้อความของเพจร้าน (เลขเพจเดียวกับลิงก์ m.me ใน data-deletion-status.html)
const PAGE_ID = '778588831999884';
const chatUrl = (psid) =>
  `https://business.facebook.com/latest/inbox/all?asset_id=${PAGE_ID}&selected_item_id=${encodeURIComponent(psid)}&thread_type=FB_MESSAGE`;

let _orders = [];
let _itemsByOrder = {}; // { order_id: [ {id, name, amount, fish_id}, ... ] }
let _customers = new Map(); // customer_id → { name, contact_note }
let _statusFilter = 'all';
let _cancelTargetId = null; // order id ที่กำลังจะยกเลิก รอเลือกเหตุผลอยู่

// เหตุผลออเดอร์ไม่สำเร็จ (Lost Sale Reason)
export const LOST_REASON_LABEL = {
  price_too_high:     'ราคาสูงเกินไป',
  no_stock:           'สต็อกไม่พอ/หมด',
  fish_not_ready:     'ปลายังไม่พร้อมส่ง',
  changed_mind:       'ลูกค้าเปลี่ยนใจ',
  shipping_cost:      'ค่าส่งแพงเกินไป',
  chose_another_fish: 'เลือกซื้อปลาตัวอื่นแทน',
  budget:             'งบไม่พอ',
  other:              'อื่นๆ',
};

export const getOrders = () => _orders;

/** โหลดออเดอร์ คืน false ถ้าโหลดไม่สำเร็จ (ของเดิมบนจอไม่ถูกแตะ) */
export async function loadOrders() {
  const [orders, items, customers] = await Promise.all([
    fetchAll(() => supabase.from('orders').select('*').order('created_at', { ascending: false }).order('id')),
    fetchAll(() => supabase.from('finance').select('id,name,amount,fish_id,order_id').not('order_id', 'is', null).order('id')),
    fetchAll(() => supabase.from('customers').select('id,name,contact_note').order('id')),
  ]);

  const error = orders.error || items.error || customers.error;
  if (error) {
    console.error('โหลดออเดอร์ไม่สำเร็จ:', error);
    notify('err', 'โหลดออเดอร์ไม่สำเร็จ');
    return false;
  }

  _orders = orders.data;
  _itemsByOrder = groupItemsByOrder(items.data);
  _customers = new Map(customers.data.map(c => [c.id, c]));
  renderOrders();
  return true;
}

export function setOrderStatusFilter(status) {
  _statusFilter = status;
  document.querySelectorAll('.order-filter-chip').forEach(c => c.classList.toggle('active', c.dataset.filter === status));
  renderOrders();
}

const ACTION_BUTTON = {
  paid:      (o) => `<button class="action-btn btn-paid" onclick="updateOrderStatus('${o.id}','paid')"><i class="ph ph-check"></i> ชำระแล้ว</button>`,
  cancelled: (o) => `<button class="action-btn action-delete" onclick="askCancelReason('${o.id}')"><i class="ph ph-x"></i> ยกเลิก</button>`,
  pending:   (o) => `<button class="action-btn" onclick="updateOrderStatus('${o.id}','pending')"><i class="ph ph-arrow-counter-clockwise"></i> กลับเป็นรอชำระ</button>`,
};

function parcelButton(o, shippedOrders) {
  if (o.status === 'cancelled' || !_itemsByOrder[o.id]) return '';
  return shippedOrders.has(o.id)
    ? `<button class="action-btn action-edit" onclick="switchTab('shipping')"><i class="ph ph-truck"></i> ดูพัสดุ</button>`
    : `<button class="action-btn action-edit" onclick="openOrderParcel('${o.id}')"><i class="ph ph-truck"></i> เพิ่มพัสดุ</button>`;
}

export function renderOrders() {
  const el = document.getElementById('orders-list');
  const list = filterOrdersByStatus(_orders, _statusFilter);

  if (!list.length) {
    el.innerHTML = adminEmpty('<i class="ph ph-receipt"></i>', _statusFilter === 'all' ? 'ยังไม่มีออเดอร์เข้ามาเลยครับ' : `ไม่มีออเดอร์สถานะ "${STATUS_LABEL[_statusFilter]}"`);
    return;
  }

  const shippedOrders = new Set(getShipmentGroups().map(g => g.order_id).filter(Boolean));

  el.innerHTML = list.map(o => {
    const items = _itemsByOrder[o.id] || [];
    const itemLines = items.map(i => `<div class="order-item">• ${escapeHTML(i.name)}</div>`).join('');
    const color = STATUS_COLOR[o.status] || '#6b7280';
    const customer = _customers.get(o.customer_id);

    return `
      <div class="order-card">
        <div class="order-head">
          <div>
            <div class="order-customer"><i class="ph ph-user"></i> ${escapeHTML(customer?.name || (o.psid ? 'ไม่ทราบชื่อ' : 'ลูกค้าขอลบข้อมูลแล้ว'))}</div>
            <div class="order-sub">#${o.id.slice(0, 8)} · ${formatOrderDate(o.created_at)}${customer?.contact_note ? ` · ${escapeHTML(customer.contact_note)}` : ''}</div>
          </div>
          <span class="order-status" style="background:${color}22;color:${color};">${STATUS_LABEL[o.status] || escapeHTML(o.status)}</span>
        </div>

        <div class="order-items">${itemLines || '<div class="order-item">ไม่พบรายการสินค้า</div>'}</div>

        ${o.status === 'cancelled' && o.lost_reason ? `
          <div class="order-lost"><i class="ph ph-x-circle"></i> เหตุผล: ${LOST_REASON_LABEL[o.lost_reason] || escapeHTML(o.lost_reason)}</div>` : ''}

        <div class="order-foot">
          <div class="order-total">${baht(o.total_amount)}</div>
          <div class="order-actions">
            ${o.psid ? `<a class="action-btn" href="${chatUrl(o.psid)}" target="_blank" rel="noopener"><i class="ph ph-messenger-logo"></i> เปิดแชท</a>` : ''}
            ${parcelButton(o, shippedOrders)}
            ${nextActionsForStatus(o.status).map(s => ACTION_BUTTON[s](o)).join('')}
          </div>
        </div>
      </div>`;
  }).join('');
}

export function openOrderParcel(orderId) {
  const order = _orders.find(o => o.id === orderId);
  openParcelModal({
    order_id: order.id,
    customer_name: _customers.get(order.customer_id)?.name || '',
    rows: _itemsByOrder[order.id].map(i => ({
      finance_id: i.id,
      fish_id: i.fish_id,
      fish_name: i.name.replace(/^ขายปลา:\s*/, '').replace(/\s*\(ออเดอร์ #.*\)$/, ''),
    })),
  });
}

// ── เปิด modal ให้เลือกเหตุผลก่อนยกเลิกออเดอร์ (Lost Sale Reason) ──
export function askCancelReason(orderId) {
  _cancelTargetId = orderId;
  document.getElementById('lostReasonSelect').value = 'no_stock';
  document.getElementById('lostReasonModal').classList.add('open');
}

export function closeLostReasonModal() {
  _cancelTargetId = null;
  document.getElementById('lostReasonModal').classList.remove('open');
}

export async function confirmCancelWithReason() {
  if (!_cancelTargetId) return;
  const ok = await updateOrderStatus(_cancelTargetId, 'cancelled', document.getElementById('lostReasonSelect').value);
  if (ok) closeLostReasonModal(); // ไม่สำเร็จ = เปิดค้างไว้ให้ลองใหม่
}

// ยกเลิก = คืนสต็อก, เปิดใหม่ = หักสต็อกอีกครั้ง (ทำในฐานข้อมูล: set_order_status ใน docs/ADMIN_UPGRADE.sql)
export const updateOrderStatus = (orderId, newStatus, lostReason = null) => once(`order-${orderId}`, async () => {
  const { error } = await supabase.rpc('set_order_status', {
    p_order_id: orderId, p_status: newStatus, p_reason: lostReason,
  });
  if (error) { notify('err', dbMessage(error)); return false; }

  notify('ok', newStatus === 'cancelled' ? 'ยกเลิกออเดอร์และคืนสต็อกแล้ว' : `อัปเดตเป็น "${STATUS_LABEL[newStatus]}" แล้ว`);
  shopChanged();
  return true;
}, 'btnConfirmCancel');
