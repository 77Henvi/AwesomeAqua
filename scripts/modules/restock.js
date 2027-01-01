// scripts/modules/restock.js
// หน้าต่าง "สต็อก" ของปลา 1 ตัว: รับปลาเข้า (เพิ่มสต็อก + รายจ่าย) หรือปรับสต็อก (ปลาตาย นับผิด ฯลฯ)
// เป็นทางเดียวที่แก้จำนวนสต็อกได้ เพื่อให้ทุกครั้งมีที่มา และไม่ทับยอดที่บอทเพิ่งขายไป
import { supabase }  from '../../supabase.js';
import { escapeHTML } from '../shared/utils.js';
import { notify, once, baht, dbMessage, shopChanged } from '../shared/adminUtils.js';
import { MONTH_SHORT, todayISO } from '../shared/dates.js';
import { notifyRestock } from '../shared/restockAlert.js';

// sign: ทิศทางที่สต็อกเปลี่ยน, loss: นับเป็นปลาเสียหายในหน้าการเงิน
export const ADJUST_REASONS = {
  dead:       { label: 'ปลาตาย',               sign: -1, loss: true },
  sick:       { label: 'ป่วย / เสียหาย ขายไม่ได้', sign: -1, loss: true },
  gift:       { label: 'แถมลูกค้า',             sign: -1 },
  count_less: { label: 'นับใหม่แล้วขาด',        sign: -1 },
  count_more: { label: 'นับใหม่แล้วเกิน',       sign: +1 },
};

const $ = (id) => document.getElementById(id);
let _fish = null;
let _mode = 'restock';

export function openStockModal(fish, mode = 'restock') {
  if (!fish) return;
  _fish = fish;
  $('stockFishName').textContent = fish.name;
  $('rsQty').value  = '';
  $('rsCost').value = fish.cost || '';
  $('rsDate').value = todayISO();
  $('rsKeepCost').checked = true;
  $('adjReason').value = 'dead';
  $('adjQty').value  = '';
  $('adjNote').value = '';
  $('adjHistory').innerHTML = '';
  setStockMode(mode);
  $('restockModal').classList.add('open');
}

export function closeStockModal() { $('restockModal').classList.remove('open'); }

export function setStockMode(mode) {
  _mode = mode;
  $('stockRestockFields').hidden = mode !== 'restock';
  $('stockAdjustFields').hidden  = mode !== 'adjust';
  document.querySelectorAll('#stockModeTabs button').forEach(b => b.classList.toggle('active', b.dataset.mode === mode));
  updateStockPreview();
  if (mode === 'adjust') loadHistory(_fish.id);
}

const readDelta = () => _mode === 'restock'
  ? parseInt($('rsQty').value, 10) || 0
  : (parseInt($('adjQty').value, 10) || 0) * ADJUST_REASONS[$('adjReason').value].sign;

export function updateStockPreview() {
  const delta = readDelta();
  $('stockPreview').textContent = delta
    ? `ตอนนี้ ${_fish.stock} ตัว หลังบันทึกเป็น ${_fish.stock + delta} ตัว`
    : `ตอนนี้ ${_fish.stock} ตัว`;
  $('rsTotal').textContent = baht((parseInt($('rsQty').value, 10) || 0) * (parseFloat($('rsCost').value) || 0));
}

export const saveStock = () => once('stock', _mode === 'restock' ? restock : adjust, 'btnSaveStock');

async function restock() {
  const qty  = parseInt($('rsQty').value, 10) || 0;
  const cost = parseFloat($('rsCost').value);
  if (qty <= 0)     { notify('warn', 'กรอกจำนวนที่รับเข้า'); return; }
  if (!(cost >= 0)) { notify('warn', 'กรอกต้นทุนต่อตัว (ถ้าไม่มีต้นทุนใส่ 0)'); return; }

  const { error } = await supabase.rpc('record_fish_restock', {
    p_fish_id: _fish.id,
    p_qty:     qty,
    p_amount:  qty * cost,
    p_name:    `เติมสต็อก: ${_fish.name} x${qty} ตัว`,
    p_date:    $('rsDate').value || todayISO(),
  });
  if (error) { notify('err', dbMessage(error)); return; }

  let costFailed = false;
  if ($('rsKeepCost').checked && cost !== Number(_fish.cost)) {
    const { error: costErr } = await supabase.from('fish').update({ cost }).eq('id', _fish.id);
    costFailed = !!costErr;
  }
  if (_fish.stock === 0) notifyRestock(_fish.id);

  if (costFailed) notify('warn', 'เติมสต็อกแล้ว แต่อัปเดตต้นทุนของปลาไม่สำเร็จ แก้ได้ที่ปุ่มแก้ไข');
  else notify('ok', `เติมสต็อก ${qty} ตัวเรียบร้อย`);
  closeStockModal();
  shopChanged();
}

async function adjust() {
  const reason = $('adjReason').value;
  const delta  = readDelta();
  if (!delta) { notify('warn', 'กรอกจำนวนตัว'); return; }
  if (_fish.stock + delta < 0) { notify('warn', `มีอยู่ ${_fish.stock} ตัว ลดเกินจำนวนนี้ไม่ได้`); return; }

  const { data: newStock, error } = await supabase.rpc('adjust_fish_stock', {
    p_fish_id: _fish.id, p_delta: delta, p_reason: reason, p_note: $('adjNote').value,
  });
  if (error) { notify('err', dbMessage(error)); return; }

  if (_fish.stock === 0 && newStock > 0) notifyRestock(_fish.id);
  notify('ok', `บันทึกแล้ว เหลือ ${newStock} ตัว`);
  closeStockModal();
  shopChanged();
}

async function loadHistory(fishId) {
  const { data } = await supabase.from('stock_adjustments').select('*')
    .eq('fish_id', fishId).order('created_at', { ascending: false }).limit(5);
  if (!data?.length || _fish?.id !== fishId) return;
  $('adjHistory').innerHTML = `<div class="stock-history-title">ปรับล่าสุด</div>` + data.map(h => {
    const d = new Date(h.created_at);
    return `<div class="stock-history-row">
      <span>${d.getDate()} ${MONTH_SHORT[d.getMonth()]} · ${escapeHTML(ADJUST_REASONS[h.reason]?.label || h.reason)}${h.note ? ` · ${escapeHTML(h.note)}` : ''}</span>
      <b>${h.delta > 0 ? '+' : ''}${h.delta}</b>
    </div>`;
  }).join('');
}
