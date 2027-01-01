// scripts/modules/shipping.js
// หน้า "จัดส่ง" — เช็คลิสต์ออเดอร์ที่ต้องแพ็ค/ส่ง มาจากการกรอกข้อมูลจัดส่งตอนบันทึกการขาย
// แถวที่ shipment_group_id ตรงกัน (ลูกค้าคนเดิม นัดส่งพัสดุเดียวกัน) จะถูกรวมแสดงเป็นแถวเดียว
import { supabase }  from '../../supabase.js';
import { adminEmpty, escapeHTML } from '../shared/utils.js';
import { notify, once, baht, fetchAll, shopChanged } from '../shared/adminUtils.js';
import { MONTH_FULL, todayISO } from '../shared/dates.js';
import {
  SHIPPING_METHOD_LABEL, SHIPPING_STATUS_LABEL,
  filterShipmentsByStatus, sortShipmentsByDate, isOverdue, formatShipDate,
  groupShipments, countShipmentsByDate, buildCalendarMonth,
} from '../shared/shipments.js';

let _shipments    = [];   // แถวดิบจาก DB (ยังไม่รวมกลุ่ม)
let _statusFilter = 'pending'; // เปิดมาให้เห็น "รอจัดส่ง" ก่อนเป็นค่าเริ่มต้น เพราะเป็นสิ่งที่ต้องรีบทำ
let _view         = 'list';    // 'list' | 'calendar'
let _selectedDate = null;      // ISO date ที่กดเลือกจากปฏิทิน (null = ไม่ได้กรองตามวัน)
let _calMonth     = new Date(); // เดือนที่กำลังโชว์ในปฏิทิน (ใช้แค่ getFullYear()/getMonth())

const WEEKDAY_TH  = ['อา','จ','อ','พ','พฤ','ศ','ส'];

export const getShipmentGroups = () => groupShipments(_shipments);

/** โหลดรายการจัดส่ง คืน false ถ้าโหลดไม่สำเร็จ (ของเดิมบนจอไม่ถูกแตะ) */
export async function loadShipments() {
  const { data, error } = await fetchAll(() => supabase
    .from('shipments')
    .select('*')
    .order('shipping_date', { ascending: true })
    .order('created_at', { ascending: true }) // เรียงลำดับรองด้วย created_at กันแถววันเดียวกันสลับที่ไปมาไม่คงที่ทุกครั้งที่โหลด (Postgres ไม่การันตีลำดับถ้ามีแค่ key เดียวที่ค่าเท่ากันหลายแถว)
    .order('id'));

  if (error) {
    console.error('โหลดรายการจัดส่งไม่สำเร็จ:', error);
    notify('err', 'โหลดรายการจัดส่งไม่สำเร็จ');
    return false;
  }

  _shipments = data;
  renderShipments();
  return true;
}

function _markStatusChip(status) {
  _statusFilter = status;
  document.querySelectorAll('.shipment-filter-chip').forEach(c => c.classList.toggle('active', c.dataset.filter === status));
}

export function setShipmentStatusFilter(status) {
  _selectedDate = null; // เลือกสถานะ = เลิกดูเฉพาะวัน ไม่งั้นปุ่มสถานะจะเหมือนกดไม่ติด
  _view = 'list';
  _markStatusChip(status);
  renderShipments();
}

export function setShipmentView(view) {
  _view = view;
  renderShipments();
}

export function clearShipmentDateFilter() {
  _selectedDate = null;
  renderShipments();
}

function _pickDate(iso) {
  _selectedDate = iso;
  _view = 'list';
  _markStatusChip('all'); // ปฏิทินนับทุกสถานะ รายการของวันนั้นจึงต้องโชว์ทุกสถานะด้วย
  renderShipments();
}

function _changeCalMonth(delta) {
  _calMonth = new Date(_calMonth.getFullYear(), _calMonth.getMonth() + delta, 1);
  renderShipments();
}

export function renderShipments() {
  const el = document.getElementById('shipments-list');
  const groups = getShipmentGroups();

  el.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:1rem;">
      <div style="display:flex;gap:6px;flex-wrap:wrap;">
        <button class="action-btn btn-paid" onclick="openParcelModal()"><i class="ph ph-plus"></i> เพิ่มพัสดุ</button>
        <button class="action-btn" onclick="window.setShipmentView('list')" style="${_view === 'list' ? 'background:#2563eb;color:#fff;border-color:#2563eb;' : ''}"><i class="ph ph-list-bullets"></i> รายการ</button>
        <button class="action-btn" onclick="window.setShipmentView('calendar')" style="${_view === 'calendar' ? 'background:#2563eb;color:#fff;border-color:#2563eb;' : ''}"><i class="ph ph-calendar"></i> ปฏิทิน</button>
      </div>
      ${_selectedDate ? `
        <span style="font-size:0.82rem;background:#eff6ff;color:#2563eb;padding:4px 10px;border-radius:999px;">
          เฉพาะวันที่ ${formatShipDate(_selectedDate)}
          <i class="ph ph-x" style="cursor:pointer;margin-left:4px;" onclick="window.clearShipmentDateFilter()"></i>
        </span>` : ''}
    </div>
    <div id="shipments-body"></div>
  `;

  if (_view === 'calendar') {
    _renderCalendar(groups);
  } else {
    _renderList(groups);
  }
}

function _renderList(groups) {
  const body = document.getElementById('shipments-body');
  if (!body) return;

  let list = _selectedDate
    ? groups.filter(g => g.shipping_date === _selectedDate)
    : filterShipmentsByStatus(groups, _statusFilter);
  list = sortShipmentsByDate(list);

  if (!list.length) {
    body.innerHTML = adminEmpty('<i class="ph ph-truck"></i>', _selectedDate
      ? `ไม่มีพัสดุที่จัดส่งวันที่ ${formatShipDate(_selectedDate)}`
      : (_statusFilter === 'all' ? 'ยังไม่มีรายการจัดส่งเลยครับ' : `ไม่มีรายการสถานะ "${SHIPPING_STATUS_LABEL[_statusFilter] || _statusFilter}"`));
    return;
  }

  body.innerHTML = `
    <div class="fish-table-wrap">
      <table class="card-table">
        <thead>
          <tr><th>วันที่จัดส่ง</th><th>ลูกค้า</th><th>ปลา</th><th>วิธีจัดส่ง</th><th>สถานะ</th><th></th></tr>
        </thead>
        <tbody>
          ${list.map(g => _row(g)).join('')}
        </tbody>
      </table>
    </div>`;
}

function _row(g) {
  const overdue    = isOverdue(g);
  const methodIcon = g.shipping_method === 'ems' ? 'ph-truck' : 'ph-moped';
  const contact    = [g.recipient_phone, g.recipient_address].filter(Boolean).join(' · ');

  return `
    <tr class="${g.status === 'shipped' ? 'row-muted' : ''}">
      <td data-label="วันที่จัดส่ง" style="font-weight:600;${overdue ? 'color:#dc2626;' : ''}">
        ${formatShipDate(g.shipping_date)}${overdue ? ' <i class="ph-fill ph-warning-circle" title="เลยกำหนดจัดส่งแล้ว"></i>' : ''}
      </td>
      <td data-label="ลูกค้า"><div>${escapeHTML(g.customer_name || '—')}${contact ? `<div class="cell-sub">${escapeHTML(contact)}</div>` : ''}</div></td>
      <td data-label="ปลา">${escapeHTML(g.items.join(', '))}</td>
      <td data-label="วิธีจัดส่ง"><div><i class="ph ${methodIcon}"></i> ${SHIPPING_METHOD_LABEL[g.shipping_method] || escapeHTML(g.shipping_method)} · ${baht(g.shipping_cost)}
        ${g.tracking_number ? `<div class="cell-sub">เลขพัสดุ ${escapeHTML(g.tracking_number)}</div>` : ''}</div></td>
      <td data-label="สถานะ">
        <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
          <input type="checkbox" ${g.status === 'shipped' ? 'checked' : ''} onchange="toggleShipmentGroup('${g.group_id}', this.checked)">
          ${SHIPPING_STATUS_LABEL[g.status] || escapeHTML(g.status)}
        </label>
      </td>
      <td class="cell-actions"><button class="action-btn action-edit" onclick="editParcel('${g.group_id}')"><i class="ph ph-pencil-simple"></i> แก้ไข</button></td>
    </tr>`;
}

function _renderCalendar(groups) {
  const body = document.getElementById('shipments-body');
  if (!body) return;

  const year  = _calMonth.getFullYear();
  const month = _calMonth.getMonth();
  const cells = buildCalendarMonth(year, month);
  const counts = countShipmentsByDate(groups);
  const today  = todayISO();

  body.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
      <button class="action-btn" onclick="window.__shipCalMonth(-1)"><i class="ph ph-caret-left"></i></button>
      <div style="font-weight:700;">${MONTH_FULL[month]} ${year + 543}</div>
      <button class="action-btn" onclick="window.__shipCalMonth(1)"><i class="ph ph-caret-right"></i></button>
    </div>
    <div style="display:grid;grid-template-columns:repeat(7,1fr);gap:4px;font-size:0.78rem;text-align:center;color:var(--gray);margin-bottom:4px;">
      ${WEEKDAY_TH.map(w => `<div>${w}</div>`).join('')}
    </div>
    <div style="display:grid;grid-template-columns:repeat(7,1fr);gap:4px;">
      ${cells.map(iso => {
        if (!iso) return '<div></div>';
        const count   = counts[iso] || 0;
        const isToday = iso === today;
        const day     = parseInt(iso.slice(-2), 10);
        return `
          <div onclick="${count ? `window.__shipCalPick('${iso}')` : ''}" style="
            aspect-ratio:1; border-radius:8px; padding:4px; font-size:0.8rem;
            border:1px solid ${isToday ? '#2563eb' : 'var(--border)'};
            cursor:${count ? 'pointer' : 'default'};
            background:${count ? '#eff6ff' : 'transparent'};
          ">
            <div style="font-weight:${isToday ? 700 : 400};">${day}</div>
            ${count ? `<div style="font-size:0.72rem;color:#2563eb;font-weight:700;">${count} พัสดุ</div>` : ''}
          </div>`;
      }).join('')}
    </div>`;
}

export const toggleShipmentGroup = (groupId, shipped) => once(`ship-${groupId}`, async () => {
  const group = getShipmentGroups().find(g => g.group_id === groupId);
  const { error } = await supabase.from('shipments').update({ status: shipped ? 'shipped' : 'pending' }).in('id', group.ids);
  if (error) {
    notify('err', 'อัปเดตสถานะไม่สำเร็จ');
    renderShipments(); // ให้ช่องติ๊กกลับไปตรงกับข้อมูลจริง
    return;
  }
  notify('ok', shipped ? 'จัดส่งแล้ว' : 'ย้ายกลับเป็นรอจัดส่ง');
  shopChanged();
});

// ════════════════════════════════════════════
//   หน้าต่างพัสดุ: เพิ่มเอง / สร้างจากออเดอร์ / แก้ไข
// ════════════════════════════════════════════
const $ = (id) => document.getElementById(id);
let _parcel = {};

/**
 * @param {object} [parcel] ว่าง = พัสดุใหม่ที่พิมพ์เอง, มี rows = สร้างจากออเดอร์, มี ids = แก้ไขพัสดุเดิม
 */
export function openParcelModal(parcel = {}) {
  _parcel = parcel;
  const fixedItems = parcel.items || parcel.rows?.map(r => r.fish_name);
  $('parcelTitle').textContent   = parcel.ids ? 'แก้ไขพัสดุ' : 'เพิ่มพัสดุ';
  $('parcelItems').value         = fixedItems?.join(', ') || '';
  $('parcelItems').readOnly      = !!fixedItems; // รายการปลาผูกกับการขาย แก้ที่นี่ไม่ได้
  $('parcelCustomer').value      = parcel.customer_name || '';
  $('parcelPhone').value         = parcel.recipient_phone || '';
  $('parcelAddress').value       = parcel.recipient_address || '';
  $('parcelMethod').value        = parcel.shipping_method || 'ems';
  $('parcelCost').value          = parcel.shipping_cost ?? 250;
  $('parcelDate').value          = parcel.shipping_date || todayISO();
  $('parcelTracking').value      = parcel.tracking_number || '';
  $('btnDeleteParcel').hidden    = !parcel.ids;
  $('parcelModal').classList.add('open');
}

export const editParcel = (groupId) => openParcelModal(getShipmentGroups().find(g => g.group_id === groupId));

export function closeParcelModal() { $('parcelModal').classList.remove('open'); }

export const saveParcel = () => once('parcel', async () => {
  const shared = {
    customer_name:     $('parcelCustomer').value.trim(),
    recipient_phone:   $('parcelPhone').value.trim() || null,
    recipient_address: $('parcelAddress').value.trim() || null,
    shipping_method:   $('parcelMethod').value,
    shipping_cost:     Math.max(0, Number($('parcelCost').value) || 0),
    shipping_date:     $('parcelDate').value,
    tracking_number:   $('parcelTracking').value.trim() || null,
  };
  const fishName = $('parcelItems').value.trim();
  if (!fishName)             { notify('warn', 'กรอกรายการปลาในพัสดุ'); return; }
  if (!shared.customer_name) { notify('warn', 'กรอกชื่อลูกค้า'); return; }
  if (!shared.shipping_date) { notify('warn', 'เลือกวันที่จัดส่ง'); return; }

  const shipment_group_id = crypto.randomUUID();
  const { error } = _parcel.ids
    ? await supabase.from('shipments').update(shared).in('id', _parcel.ids)
    : await supabase.from('shipments').insert((_parcel.rows || [{ fish_name: fishName }])
        .map(row => ({ ...row, ...shared, order_id: _parcel.order_id || null, shipment_group_id })));
  if (error) {
    notify('err', error.code === 'PGRST204'
      ? 'ฐานข้อมูลยังไม่ได้อัปเกรด ต้องรัน docs/ADMIN_UPGRADE.sql ใน Supabase ก่อน'
      : 'บันทึกพัสดุไม่สำเร็จ: ' + error.message);
    return;
  }

  notify('ok', 'บันทึกพัสดุแล้ว');
  closeParcelModal();
  shopChanged();
}, 'btnSaveParcel');

export const deleteParcel = () => once('parcel', async () => {
  if (!confirm(`ลบพัสดุของ "${_parcel.customer_name}"?\n\nลบแค่รายการจัดส่ง ยอดขายและสต็อกไม่เปลี่ยน`)) return;
  const { error } = await supabase.from('shipments').delete().in('id', _parcel.ids);
  if (error) { notify('err', 'ลบพัสดุไม่สำเร็จ: ' + error.message); return; }
  notify('ok', 'ลบพัสดุแล้ว');
  closeParcelModal();
  shopChanged();
}, 'btnDeleteParcel');

// expose ให้ inline onclick ในตัวปฏิทิน/ปุ่มเปลี่ยนเดือนเรียกได้ (ผูกครั้งเดียวพอ ไม่ต้องมี init แยก)
window.__shipCalMonth = _changeCalMonth;
window.__shipCalPick  = _pickDate;
