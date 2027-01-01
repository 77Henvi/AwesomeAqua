// scripts/modules/sale.js
// หน้าต่าง "บันทึกการขาย": 1 บิลขายได้หลายตัว แก้ราคาขายจริงและวันที่ได้
// หักสต็อก + รายรับ + พัสดุ เกิดพร้อมกันในฐานข้อมูล (record_fish_bill ใน docs/ADMIN_UPGRADE.sql)
import { supabase }   from '../../supabase.js';
import { escapeHTML } from '../shared/utils.js';
import { notify, once, baht, dbMessage, shopChanged } from '../shared/adminUtils.js';
import { todayISO }   from '../shared/dates.js';
import { hasSizeOptions, priceForSize, shouldPromptArchive, isLowStock, LOW_STOCK_THRESHOLD } from '../shared/calc.js';
import { EMS_COST_OPTIONS, resolveShippingCost, searchPendingShipmentGroups, SHIPPING_METHOD_LABEL } from '../shared/shipments.js';
import { archiveFish } from './fishArchive.js';
import { getShipmentGroups } from './shipping.js';

const $ = (id) => document.getElementById(id);

let _fish  = [];    // ปลาที่ขายได้ตอนเปิดหน้าต่าง
let _lines = [];    // [{ fishId, size: 'min'|'max', qty, price }] price เป็น null = ใช้ราคาตั้ง
let _attached = null; // พัสดุเดิมที่เลือกแนบ (null = สร้างพัสดุใหม่)

const fishOf    = (line) => _fish.find(f => f.id === line.fishId);
const listPrice = (line) => priceForSize(fishOf(line), line.size);
const unitPrice = (line) => line.price ?? listPrice(line);
const newLine   = (fishId) => ({ fishId, size: 'min', qty: 1, price: null });

function buildModal() {
  if ($('saleModal')) return;
  const wrap = document.createElement('div');
  wrap.id = 'saleModal';
  wrap.className = 'sale-modal-overlay';
  wrap.innerHTML = `
    <div class="sale-modal-box" role="dialog" aria-modal="true" aria-labelledby="saleTitle">
      <h3 id="saleTitle"><i class="ph ph-shopping-cart"></i> บันทึกการขาย</h3>
      <div id="saleLines"></div>
      <button type="button" id="saleAddLine" class="sale-add-line"><i class="ph ph-plus"></i> เพิ่มปลาอีกชนิด</button>

      <label class="sale-label" for="saleDate">วันที่ขาย</label>
      <input type="date" id="saleDate" class="sale-input">
      <div id="saleSummary" class="sale-summary"></div>

      <label class="sale-ship-toggle">
        <input type="checkbox" id="saleShipToggle"> <i class="ph ph-truck"></i> มีการจัดส่ง
      </label>
      <div id="saleShipFields" hidden>
        <label class="sale-label" for="saleCustomerName">ชื่อลูกค้า</label>
        <div style="position:relative;">
          <input type="text" id="saleCustomerName" class="sale-input" placeholder="พิมพ์ชื่อลูกค้า..." autocomplete="off">
          <div id="saleCustomerSuggest" class="sale-suggest"></div>
        </div>
        <div id="saleAttachedNote" class="sale-attached" hidden>
          <i class="ph ph-link"></i> <span id="saleAttachedText"></span>
          <button type="button" id="saleDetach">แยกเป็นพัสดุใหม่</button>
        </div>
        <div id="saleShipDetails">
          <label class="sale-label" for="saleShipMethod">วิธีจัดส่ง</label>
          <select id="saleShipMethod" class="sale-input">
            ${Object.entries(SHIPPING_METHOD_LABEL).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}
          </select>
          <div id="saleEmsCostGroup">
            <label class="sale-label" for="saleEmsCost">ค่าส่ง EMS</label>
            <select id="saleEmsCost" class="sale-input">${EMS_COST_OPTIONS.map(c => `<option value="${c}">฿${c}</option>`).join('')}</select>
          </div>
          <div id="saleLalaCostGroup" hidden>
            <label class="sale-label" for="saleLalaCost">ค่าส่ง Lalamove (ถ้ามี)</label>
            <input type="number" id="saleLalaCost" class="sale-input" placeholder="เช่น 120" min="0" inputmode="numeric">
          </div>
          <label class="sale-label" for="saleShipDate">วันที่จัดส่ง</label>
          <input type="date" id="saleShipDate" class="sale-input">
          <label class="sale-label" for="saleShipPhone">เบอร์ผู้รับ (ถ้ามี)</label>
          <input type="tel" id="saleShipPhone" class="sale-input" autocomplete="off">
          <label class="sale-label" for="saleShipAddress">ที่อยู่ (ถ้ามี)</label>
          <textarea id="saleShipAddress" class="sale-input" rows="2"></textarea>
        </div>
      </div>

      <div class="sale-actions">
        <button type="button" id="saleCancelBtn" class="sale-btn sale-btn-ghost">ยกเลิก</button>
        <button type="button" id="confirmSaleBtn" class="sale-btn sale-btn-primary"><i class="ph ph-check-circle"></i> บันทึกการขาย</button>
      </div>
    </div>`;
  document.body.appendChild(wrap);

  $('saleLines').addEventListener('input',  onLineInput);
  $('saleLines').addEventListener('change', onLineChange);
  $('saleLines').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-remove]');
    if (btn) { _lines.splice(Number(btn.dataset.remove), 1); renderLines(); }
  });
  $('saleAddLine').addEventListener('click', () => {
    const used = new Set(_lines.map(l => l.fishId));
    const next = _fish.find(f => !used.has(f.id)) || _fish[0];
    _lines.push(newLine(next.id));
    renderLines();
  });

  $('saleShipToggle').addEventListener('change', (e) => { $('saleShipFields').hidden = !e.target.checked; });
  $('saleShipMethod').addEventListener('change', showCostField);
  // แก้ชื่อ = ไม่แนบเข้าพัสดุเดิมแล้ว
  $('saleCustomerName').addEventListener('input', (e) => { detach(); renderSuggestions(e.target.value); });
  $('saleCustomerSuggest').addEventListener('click', (e) => {
    const item = e.target.closest('[data-group]');
    if (item) attach(getShipmentGroups().find(g => g.group_id === item.dataset.group));
  });
  $('saleDetach').addEventListener('click', detach);
  wrap.addEventListener('click', (e) => {
    if (!e.target.closest('#saleCustomerSuggest, #saleCustomerName')) $('saleCustomerSuggest').classList.remove('open');
  });
  $('saleCancelBtn').addEventListener('click', closeSaleModal);
  $('confirmSaleBtn').addEventListener('click', confirmSale);
}

// ════════ รายการปลาในบิล ════════
function renderLines() {
  $('saleLines').innerHTML = _lines.map((l, i) => {
    const f = fishOf(l);
    return `
    <div class="sale-line" data-i="${i}">
      <div class="sale-line-top">
        <select class="sale-input" data-field="fishId" aria-label="ปลา">
          ${_fish.map(x => `<option value="${x.id}" ${x.id === l.fishId ? 'selected' : ''}>${escapeHTML(x.name)} (เหลือ ${x.stock})</option>`).join('')}
        </select>
        ${_lines.length > 1 ? `<button type="button" class="sale-line-remove" data-remove="${i}" aria-label="เอาออก"><i class="ph ph-trash"></i></button>` : ''}
      </div>
      ${hasSizeOptions(f) ? `
        <label class="sale-label">ไซส์</label>
        <select class="sale-input" data-field="size">
          <option value="min" ${l.size === 'min' ? 'selected' : ''}>${f.sizeMin} นิ้ว (${baht(priceForSize(f, 'min'))})</option>
          <option value="max" ${l.size === 'max' ? 'selected' : ''}>${f.sizeMax} นิ้ว (${baht(priceForSize(f, 'max'))})</option>
        </select>` : ''}
      <div class="sale-line-nums">
        <label>จำนวน (ตัว)<input type="number" class="sale-input" data-field="qty" value="${l.qty || ''}" min="1" max="${f.stock}" inputmode="numeric"></label>
        <label>ราคาขายจริง/ตัว<input type="number" class="sale-input" data-field="price" value="${unitPrice(l)}" min="0" inputmode="decimal"></label>
      </div>
      <div class="sale-line-note" data-note></div>
    </div>`;
  }).join('');
  renderTotals();
}

const lineOf = (e) => _lines[Number(e.target.closest('.sale-line').dataset.i)];

function onLineInput(e) {
  const line = lineOf(e), { field } = e.target.dataset;
  if (field === 'qty')   line.qty   = parseInt(e.target.value, 10) || 0;
  if (field === 'price') line.price = e.target.value === '' ? NaN : parseFloat(e.target.value);
  if (field === 'qty' || field === 'price') renderTotals();
}

function onLineChange(e) {
  const line = lineOf(e), { field } = e.target.dataset;
  if (field === 'fishId') { line.fishId = e.target.value; line.size = 'min'; line.price = null; renderLines(); }
  if (field === 'size')   { line.size = e.target.value; line.price = null; renderLines(); }
}

function renderTotals() {
  let total = 0, full = 0;
  _lines.forEach((l, i) => {
    const sum = l.qty * (unitPrice(l) || 0), normal = l.qty * listPrice(l);
    total += sum; full += normal;
    const note = $('saleLines').querySelector(`[data-i="${i}"] [data-note]`);
    note.textContent = sum === normal ? '' : `ราคาตั้ง ${baht(listPrice(l))} ${sum < normal ? 'ลด' : 'เพิ่ม'} ${baht(Math.abs(normal - sum))}`;
  });
  $('saleSummary').textContent = `รวมรับเงินค่าปลา ${baht(total)}${total < full ? ` (ลด ${baht(full - total)})` : ''}`;
}

// ════════ พัสดุ ════════
function showCostField() {
  const ems = $('saleShipMethod').value === 'ems';
  $('saleEmsCostGroup').hidden  = !ems;
  $('saleLalaCostGroup').hidden = ems;
}

function renderSuggestions(query) {
  const box = $('saleCustomerSuggest');
  const matches = searchPendingShipmentGroups(getShipmentGroups(), query);
  box.innerHTML = matches.map(g => `
    <button type="button" class="sale-suggest-item" data-group="${g.group_id}">
      ${escapeHTML(g.customer_name)}
      <small>แนบเข้าพัสดุเดิม · ${SHIPPING_METHOD_LABEL[g.shipping_method] || ''} · จัดส่ง ${escapeHTML(g.shipping_date)}</small>
    </button>`).join('');
  box.classList.toggle('open', matches.length > 0);
}

function attach(group) {
  if (!group) return;
  _attached = group;
  $('saleCustomerName').value = group.customer_name;
  $('saleCustomerSuggest').classList.remove('open');
  $('saleAttachedText').textContent = `แนบเข้าพัสดุของ "${group.customer_name}" (${group.items.length} รายการ)`;
  $('saleAttachedNote').hidden = false;
  $('saleShipDetails').hidden  = true; // ใช้วิธีส่ง/วันที่/ที่อยู่ของพัสดุเดิม
}

function detach() {
  _attached = null;
  $('saleAttachedNote').hidden = true;
  $('saleShipDetails').hidden  = false;
}

function readShipping() {
  if (!$('saleShipToggle').checked) return null;
  const customer_name = $('saleCustomerName').value.trim();
  if (_attached) {
    const { group_id, shipping_method, shipping_cost, shipping_date, recipient_phone, recipient_address } = _attached;
    return { customer_name, shipment_group_id: group_id, shipping_method, shipping_cost, shipping_date, recipient_phone, recipient_address };
  }
  const shipping_method = $('saleShipMethod').value;
  return {
    customer_name,
    shipping_method,
    shipping_cost: resolveShippingCost(shipping_method, $(shipping_method === 'ems' ? 'saleEmsCost' : 'saleLalaCost').value),
    shipping_date: $('saleShipDate').value,
    recipient_phone:   $('saleShipPhone').value.trim() || null,
    recipient_address: $('saleShipAddress').value.trim() || null,
  };
}

// ════════ เปิด/ปิด/บันทึก ════════
/** @param {Array} fishData ปลาทั้งหมด  @param {string} [fishId] ปลาที่กดขายมาจากตาราง */
export function openSaleModal(fishData, fishId) {
  _fish = fishData.filter(f => !f.is_archived && f.stock > 0);
  if (!_fish.length) { notify('warn', 'ยังไม่มีปลาที่มีสต็อกให้ขาย'); return; }
  if (fishId && !_fish.some(f => f.id === fishId)) { notify('warn', 'ปลาตัวนี้หมดสต็อก เติมก่อนขาย'); return; }

  buildModal();
  _lines = [newLine(fishId || _fish[0].id)];
  renderLines();
  $('saleDate').value = todayISO();

  detach();
  $('saleShipToggle').checked = false;
  $('saleShipFields').hidden  = true;
  ['saleCustomerName', 'saleLalaCost', 'saleShipPhone', 'saleShipAddress'].forEach(id => { $(id).value = ''; });
  $('saleCustomerSuggest').classList.remove('open');
  $('saleShipMethod').value = 'ems';
  $('saleEmsCost').value    = EMS_COST_OPTIONS[0];
  $('saleShipDate').value   = todayISO();
  showCostField();

  $('saleModal').classList.add('open');
}

export function closeSaleModal() { $('saleModal')?.classList.remove('open'); }

function saleProblem(shipping) {
  const wanted = {};
  for (const l of _lines) {
    const f = fishOf(l);
    if (!(l.qty > 0)) return `กรอกจำนวนของ ${f.name}`;
    if (!(unitPrice(l) >= 0)) return `กรอกราคาขายของ ${f.name}`;
    wanted[f.id] = (wanted[f.id] || 0) + l.qty;
    if (wanted[f.id] > f.stock) return `${f.name} มีแค่ ${f.stock} ตัว`;
  }
  if (!$('saleDate').value) return 'เลือกวันที่ขาย';
  if (shipping && !shipping.customer_name) return 'กรอกชื่อลูกค้า';
  if (shipping && !shipping.shipping_date) return 'เลือกวันที่จัดส่ง';
  return null;
}

const confirmSale = () => once('sale', async () => {
  const shipping = readShipping();
  const problem  = saleProblem(shipping);
  if (problem) { notify('warn', problem); return; }

  // รูปแบบชื่อ "ขายปลา: ชื่อ (ไซส์ N นิ้ว) xQ ตัว" ถูกอ่านกลับเป็นจำนวน/ไซส์ใน shared/calc.js และใน SQL
  const items = _lines.map(l => {
    const f = fishOf(l);
    const size = hasSizeOptions(f) ? ` (ไซส์ ${l.size === 'max' ? f.sizeMax : f.sizeMin} นิ้ว)` : '';
    return { fish_id: f.id, qty: l.qty, amount: l.qty * unitPrice(l), name: `ขายปลา: ${f.name}${size} x${l.qty} ตัว` };
  });

  const { data: left, error } = await supabase.rpc('record_fish_bill', {
    p_items: items, p_date: $('saleDate').value, p_shipping: shipping,
  });
  if (error) { notify('err', dbMessage(error)); return; }

  notify('ok', `บันทึกการขายแล้ว รับเงิน ${baht(items.reduce((s, i) => s + i.amount, 0))}`);
  closeSaleModal();
  shopChanged();

  // ปลาชนิดเดียวกันอาจอยู่หลายบรรทัด ใช้ยอดคงเหลือต่ำสุด (บรรทัดสุดท้าย)
  const stockLeft = new Map();
  left.forEach(r => stockLeft.set(r.fish_id, Math.min(r.stock, stockLeft.get(r.fish_id) ?? Infinity)));
  const sold = [...stockLeft].map(([id, stock]) => ({ fish: _fish.find(f => f.id === id), stock }));
  sold.filter(s => isLowStock(s.stock)).forEach(s => notifyLowStock(s.fish.name, s.stock));

  const gone = sold.filter(s => shouldPromptArchive(s.stock));
  if (gone.length) setTimeout(() => gone.forEach(({ fish }) => {
    if (confirm(`"${fish.name}" หมดสต็อกแล้ว ไม่เอามาขายอีกแล้วใช่ไหม?\n\nกด "ตกลง" = เลิกขาย (ซ่อนจากหน้าร้าน ประวัติยังอยู่)\nกด "ยกเลิก" = เก็บไว้ รอเติมของ`)) {
      archiveFish(fish.id, { ask: false });
    }
  }), 300);
}, 'confirmSaleBtn');

// แจ้งแอดมินผ่าน Messenger ไม่ขัดการขายถ้าส่งไม่สำเร็จ
async function notifyLowStock(fishName, stock) {
  try {
    const { data: { session } } = await supabase.auth.getSession();
    const res = await fetch('/api/notify-low-stock', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token}` },
      body: JSON.stringify({ fishName, stock, threshold: LOW_STOCK_THRESHOLD }),
    });
    if (!res.ok) console.warn('แจ้งเตือนสต็อกใกล้หมดไม่สำเร็จ:', await res.text());
  } catch (err) {
    console.warn('แจ้งเตือนสต็อกใกล้หมด: เกิดข้อผิดพลาด', err);
  }
}
