// scripts/modules/finance.js
// ระบบการเงินทั้งหมด: บันทึกรายรับ-รายจ่าย, สรุปวันนี้/รายเดือน, ปฏิทินการเงิน, กำไรสะสมต่อปลา
import { supabase } from '../../supabase.js';
import { adminEmpty, escapeHTML, paginate, renderPager, toCSV, downloadTextFile } from '../shared/utils.js';
import { notify, once, baht, fetchAll, isAuthError, dbMessage, shopChanged } from '../shared/adminUtils.js';
import { MONTH_SHORT, MONTH_FULL, todayISO } from '../shared/dates.js';
import { ADJUST_REASONS } from './restock.js';

const $ = (id) => document.getElementById(id);

// ── state ภายในโมดูล ──────────────────────────
let financeData      = [];   // เฉพาะเงินที่รับ/จ่ายจริง ไม่รวมออเดอร์ที่ยังไม่จ่ายหรือยกเลิก
let waitingRows      = [];   // รายการของออเดอร์ที่รอลูกค้าชำระ
let losses           = [];   // ปลาตาย/เสียหาย
let profitMap        = {};   // { fish_id: กำไรสะสม }
let finFilter        = 'all';
let selectedFinMonth = todayISO().slice(0, 7);
let finPage          = 1;
const FIN_PAGE_SIZE  = 20;

export function getFinanceData() { return financeData; }
export function getProfitMap()   { return profitMap; }

const sumOf = (rows, type) => rows.filter(f => f.type === type).reduce((s, f) => s + (Number(f.amount) || 0), 0);

// ════════════════════════════════════════════
//   LOAD + PROFIT CALCULATION
// ════════════════════════════════════════════
/** โหลดข้อมูลการเงินทั้งหมด คืน false ถ้าโหลดไม่สำเร็จ (ของเดิมบนจอไม่ถูกแตะ) */
export async function loadFinanceFromDB() {
  const [fin, unpaid, adjustments] = await Promise.all([
    fetchAll(() => supabase.from('finance').select('*').order('created_at', { ascending: false }).order('id')),
    fetchAll(() => supabase.from('orders').select('id,status').neq('status', 'paid').order('id')),
    fetchAll(() => supabase.from('stock_adjustments').select('*').order('created_at').order('id')),
  ]);

  const error = fin.error || unpaid.error;
  if (error) {
    console.error('โหลดข้อมูลการเงินไม่ได้:', error);
    if (!isAuthError(error)) notify('err', 'โหลดข้อมูลการเงินไม่ได้ ลองรีเฟรชหน้าใหม่');
    return false;
  }

  // บอทสร้างรายรับตั้งแต่ลูกค้ากดสั่ง จึงนับเป็นเงินจริงเมื่อออเดอร์เป็น "ชำระแล้ว" เท่านั้น
  const status = new Map(unpaid.data.map(o => [o.id, o.status]));
  financeData = fin.data.filter(f => !status.has(f.order_id));
  waitingRows = fin.data.filter(f => status.get(f.order_id) === 'pending');
  losses = (adjustments.data || []).filter(a => ADJUST_REASONS[a.reason]?.loss);

  profitMap = {};
  financeData.forEach(r => {
    if (!r.fish_id) return;
    profitMap[r.fish_id] = (profitMap[r.fish_id] || 0) + (r.type === 'income' ? r.amount : -r.amount);
  });
  return true;
}

// ════════════════════════════════════════════
//   เพิ่ม/ลบรายการ
// ════════════════════════════════════════════
async function insertEntry({ type, name, amount, date }) {
  if (!name)         { notify('warn', 'กรอกชื่อรายการ'); return false; }
  if (!(amount > 0)) { notify('warn', 'กรอกจำนวนเงินให้มากกว่า 0'); return false; }
  if (!date)         { notify('warn', 'เลือกวันที่'); return false; }

  const { error } = await supabase.from('finance').insert({ type, name, amount, date });
  if (error) { notify('err', 'บันทึกไม่ได้: ' + error.message); return false; }

  notify('ok', `บันทึก${type === 'income' ? 'รายรับ' : 'รายจ่าย'} ${baht(amount)} แล้ว`);
  shopChanged();
  return true;
}

export const addFinance = (type) => once('finance-quick', async () => {
  const ok = await insertEntry({
    type,
    name:   $('finItemName').value.trim(),
    amount: parseFloat($('finItemAmount').value),
    date:   todayISO(),
  });
  if (ok) { $('finItemName').value = ''; $('finItemAmount').value = ''; }
}, 'btnQuickExpense', 'btnQuickIncome');

export function deleteFinance(id) {
  const row = financeData.find(f => f.id === id);
  if (!row) return;
  if (row.order_id) { notify('warn', 'รายการนี้มาจากออเดอร์ ให้ยกเลิกที่หน้าออเดอร์แทน'); return; }

  const isSale    = row.type === 'income' && row.fish_id && row.name.startsWith('ขายปลา:');
  const isRestock = row.type === 'expense' && row.fish_id;
  if (!confirm(`ลบ "${row.name}" ${baht(row.amount)}?` +
    (isSale    ? '\n\nสต็อกจะถูกคืน และพัสดุที่ยังไม่ส่งของรายการนี้จะถูกลบด้วย' : '') +
    (isRestock ? '\n\nลบแค่รายจ่าย สต็อกจะไม่ลดลง ถ้าต้องการลด ให้ปรับที่ปุ่มสต็อกของปลา' : ''))) return;

  return once(`finance-del-${id}`, async () => {
    const { data: returned, error } = await supabase.rpc('delete_finance_entry', { p_id: id });
    if (error) { notify('err', dbMessage(error)); return; }
    notify('ok', returned ? `ลบแล้ว คืนสต็อก ${returned} ตัว` : 'ลบรายการแล้ว');
    shopChanged();
  });
}

// ════════════════════════════════════════════
//   รายการวันนี้ (dashboard widget)
// ════════════════════════════════════════════
export function renderTodayFinance() {
  const list = financeData.filter(f => f.date === todayISO());
  $('financeTodayList').innerHTML = list.length
    ? list.map(f => financeRow(f, f.type === 'income' ? 'รายรับ' : 'รายจ่าย')).join('')
    : adminEmpty('<i class="ph ph-receipt"></i>', 'ยังไม่มีรายการเคลื่อนไหววันนี้');
}

const financeRow = (f, sub) => `
  <div class="fin-item">
    <div class="fin-item-left">
      <div class="fin-item-name">${escapeHTML(f.name)}</div>
      <div class="fin-item-sub">${sub}</div>
    </div>
    <div class="fin-item-right">
      <div class="fin-item-amt ${f.type === 'income' ? 'inc' : 'exp'}">${f.type === 'income' ? '+' : '-'}${baht(f.amount)}</div>
      <button class="fin-item-del" onclick="deleteFinance('${f.id}')" aria-label="ลบรายการ"><i class="ph ph-trash"></i></button>
    </div>
  </div>`;

// ════════════════════════════════════════════
//   หน้า Finance (รายเดือน + ปฏิทิน)
// ════════════════════════════════════════════
function populateFinMonthSelect() {
  const now = todayISO().slice(0, 7);
  const months = new Set(financeData.map(f => (f.date || '').slice(0, 7)).filter(Boolean));
  months.add(now);
  months.add(selectedFinMonth); // ลบรายการจนเดือนที่ดูอยู่ว่าง เดือนนั้นต้องยังอยู่ในตัวเลือก

  $('fin-month-select').innerHTML = [...months].sort((a, b) => b.localeCompare(a)).map(m => {
    const [y, mo] = m.split('-').map(Number);
    return `<option value="${m}" ${m === selectedFinMonth ? 'selected' : ''}>${MONTH_FULL[mo - 1]} ${y + 543}${m === now ? ' (เดือนนี้)' : ''}</option>`;
  }).join('');
}

function onFinPageChange(page) {
  finPage = page;
  renderFinancePage();
}

// export ทุกรายการในเดือนนั้น (ไม่ผูกกับ filter ที่กำลังดู เพราะแอดมินน่าจะอยากได้ข้อมูลครบเดือนไปทำบัญชี)
function exportFinanceCSV() {
  const rows = financeData
    .filter(f => (f.date || '').startsWith(selectedFinMonth))
    .sort((a, b) => (a.date || '').localeCompare(b.date || ''))
    .map(f => ({ date: f.date, type: f.type === 'income' ? 'รายรับ' : 'รายจ่าย', name: f.name, amount: f.amount }));
  if (!rows.length) { notify('warn', 'เดือนนี้ไม่มีรายการให้ export'); return; }

  downloadTextFile(`awesomeaqua-finance-${selectedFinMonth}.csv`, toCSV(rows, [
    { key: 'date',   label: 'วันที่' },
    { key: 'type',   label: 'ประเภท' },
    { key: 'name',   label: 'รายการ' },
    { key: 'amount', label: 'จำนวนเงิน (บาท)' },
  ]));
  notify('ok', 'ดาวน์โหลดไฟล์ CSV เรียบร้อย');
}

function onFinMonthChange() {
  finPage = 1;
  selectedFinMonth = $('fin-month-select').value;
  renderFinancePage();
}

function setFinFilter(f, el) {
  finFilter = f;
  finPage = 1;
  document.querySelectorAll('.fin-chip').forEach(c => c.classList.remove('active'));
  el.classList.add('active');
  renderFinancePage();
}

export function renderFinancePage() {
  populateFinMonthSelect();

  const inMonth  = (d) => (d || '').startsWith(selectedFinMonth);
  const monthFin = financeData.filter(f => inMonth(f.date));
  const income   = sumOf(monthFin, 'income');
  const expense  = sumOf(monthFin, 'expense');
  const profit   = income - expense;
  const suffix   = selectedFinMonth === todayISO().slice(0, 7) ? 'เดือนนี้' : 'เดือนนั้น';

  $('fin-label-income').textContent  = `รายรับ${suffix}`;
  $('fin-label-expense').textContent = `รายจ่าย${suffix}`;
  $('fin-label-profit').textContent  = `กำไร/ขาดทุน${suffix}`;
  $('fin-month-income').textContent  = baht(income);
  $('fin-month-expense').textContent = baht(expense);
  $('fin-profit').textContent = (profit > 0 ? '+' : '') + baht(profit);
  $('fin-profit').className   = 'fin-profit-val ' + (profit >= 0 ? 'good' : 'bad');

  // ── ตัวเลขที่ไม่อยู่ในยอดด้านบน แต่เจ้าของร้านต้องรู้ ──
  const monthLoss = losses.filter(l => inMonth(new Date(l.created_at).toLocaleDateString('en-CA')));
  const lostQty   = monthLoss.reduce((s, l) => s - l.delta, 0);
  const lostCost  = monthLoss.reduce((s, l) => s - l.delta * l.unit_cost, 0);
  const waiting   = sumOf(waitingRows, 'income');
  $('fin-notes').innerHTML = [
    waiting ? `<button type="button" onclick="switchTab('orders')"><i class="ph ph-clock"></i> รอลูกค้าชำระ ${baht(waiting)} จาก ${new Set(waitingRows.map(r => r.order_id)).size} ออเดอร์ (ยังไม่นับเป็นรายรับ)</button>` : '',
    lostQty ? `<span><i class="ph ph-warning"></i> ปลาตาย/เสียหาย${suffix} ${lostQty} ตัว ต้นทุน ${baht(lostCost)} (รวมอยู่ในค่าซื้อปลาแล้ว)</span>` : '',
  ].join('');

  const elList  = $('finance-list');
  const pagerEl = $('financePager');

  if (finFilter === 'calendar') {
    pagerEl.innerHTML = '';
    renderCalendarView(monthFin, elList);
    return;
  }

  const list = monthFin
    .filter(f => finFilter === 'all' || f.type === finFilter)
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  if (!list.length) {
    elList.innerHTML = adminEmpty('<i class="ph ph-receipt"></i>', 'ไม่มีรายการในเดือนนี้').replace('admin-empty-state', 'admin-empty-state admin-empty-state--card');
    pagerEl.innerHTML = '';
    return;
  }

  const { items, page, totalPages, total } = paginate(list, finPage, FIN_PAGE_SIZE);
  finPage = page; // clamp กลับถ้าหน้าเดิมเกินขอบเขต (เช่น ลบรายการจนหน้าสุดท้ายว่าง)
  renderPager(pagerEl, { page, totalPages, total }, 'onFinPageChange', FIN_PAGE_SIZE);
  elList.innerHTML = items.map(f => {
    const [y, mo, d] = f.date.split('-').map(Number);
    return financeRow(f, `${d} ${MONTH_SHORT[mo - 1]} ${String(y + 543).slice(-2)} · ${f.type === 'income' ? 'รายรับ' : 'รายจ่าย'}`);
  }).join('');
}

function renderCalendarView(monthData, container) {
  const [year, month] = selectedFinMonth.split('-').map(Number);
  const firstDay    = new Date(year, month - 1, 1).getDay();
  const daysInMonth = new Date(year, month, 0).getDate();

  const days = Array.from({ length: daysInMonth }, (_, i) => {
    const iso  = `${selectedFinMonth}-${String(i + 1).padStart(2, '0')}`;
    const rows = monthData.filter(r => r.date === iso);
    const inc  = sumOf(rows, 'income'), exp = sumOf(rows, 'expense'), net = inc - exp;
    return `
      <div class="cal-day" onclick="showDayBreakdown('${iso}')">
        <div class="cal-date-num">${i + 1}</div>
        <div class="cal-dots">${inc ? '<div class="cal-dot inc"></div>' : ''}${exp ? '<div class="cal-dot exp"></div>' : ''}</div>
        ${net ? `<div class="cal-net ${net > 0 ? 'pos' : 'neg'}">${net > 0 ? '+' : '-'}${Math.abs(net).toLocaleString('th-TH')}</div>` : ''}
      </div>`;
  });

  container.innerHTML = `<div class="cal-grid">
    ${['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'].map(d => `<div class="cal-head">${d}</div>`).join('')}
    ${'<div class="cal-day empty"></div>'.repeat(firstDay)}${days.join('')}
  </div><div id="cal-breakdown"></div>`;
}

function showDayBreakdown(dateStr) {
  const records = financeData.filter(f => f.date === dateStr);
  const [y, m, d] = dateStr.split('-').map(Number);

  $('cal-breakdown').innerHTML = `<div class="cal-breakdown-box">
    <div class="cal-breakdown-title">รายการวันที่ ${d}/${m}/${y + 543}</div>
    ${records.map(f => `
      <div class="cal-breakdown-row">
        <span>${escapeHTML(f.name)}</span>
        <span class="fin-item-amt ${f.type === 'income' ? 'inc' : 'exp'}">${f.type === 'income' ? '+' : '-'}${baht(f.amount)}</span>
      </div>`).join('') || 'ไม่มีรายการวันนี้'}
  </div>`;
}

// ════════════════════════════════════════════
//   Modal เพิ่มรายการ (ระบุวันที่เองได้)
// ════════════════════════════════════════════
function openFinanceModal(type = 'income') {
  $('finModalName').value   = '';
  $('finModalAmount').value = '';
  $('finModalDate').value   = todayISO();
  $('finModalType').value   = type;
  $('financeModal').classList.add('open');
}

function closeFinanceModal() { $('financeModal').classList.remove('open'); }

const saveFinanceModal = () => once('finance-modal', async () => {
  const ok = await insertEntry({
    type:   $('finModalType').value,
    name:   $('finModalName').value.trim(),
    amount: parseFloat($('finModalAmount').value),
    date:   $('finModalDate').value,
  });
  if (ok) closeFinanceModal();
}, 'btnSaveFinance');

// ── ฟังก์ชันที่เรียกจาก onclick ใน HTML ──
Object.assign(window, {
  onFinMonthChange, onFinPageChange, exportFinanceCSV, setFinFilter, showDayBreakdown,
  openFinanceModal, closeFinanceModal, saveFinanceModal, addFinance, deleteFinance,
});
