import { supabase }                       from '../supabase.js';
import { paginate, renderPager, escapeHTML, adminEmpty } from './shared/utils.js';
import { notify, baht, fetchAll, isAuthError } from './shared/adminUtils.js';
import { isLowStock, smoothPath }         from './shared/calc.js';
import { previewNewImage, previewEditImage } from './shared/image.js';
import { toggleTag }                      from './shared/tags.js';
import { renderStats, renderFinanceChart } from './modules/stats.js';
import { initAds }                       from './modules/ads.js';
import { renderAdminUsers, addAdminUser, removeAdminUser } from './modules/adminUsers.js';
import { loadOrders, renderOrders, getOrders, setOrderStatusFilter, updateOrderStatus, openOrderParcel,
         askCancelReason, closeLostReasonModal, confirmCancelWithReason } from './modules/orders.js';
import { loadShipments, getShipmentGroups, setShipmentStatusFilter, toggleShipmentGroup, setShipmentView, clearShipmentDateFilter,
         openParcelModal, editParcel, closeParcelModal, saveParcel, deleteParcel } from './modules/shipping.js';
import { loadCustomers, setCustomerSegmentFilter, openCustomerModal, closeCustomerModal, saveCustomer } from './modules/customers.js';
import { calcPricePreview, profitCell }  from './modules/profit.js';
import { openSaleModal }                 from './modules/sale.js';
import { loadFinanceFromDB, getFinanceData, getProfitMap,
         renderTodayFinance, renderFinancePage } from './modules/finance.js';
import { archiveFish, restoreFish, hardDeleteFish } from './modules/fishArchive.js';
import { openStockModal, closeStockModal, setStockMode, updateStockPreview, saveStock } from './modules/restock.js';
import { addFish as _addFish, updateAddFishTotal, clearForm, handleComingSoon,
         openEditModal as _openEditModal, closeEditModal,
         saveEdit as _saveEdit, toggleSyncTag,
         viewPriceHistory, closePriceHistoryModal } from './modules/fishForm.js';
import { openFishStatsModal as _openFishStatsModal, closeFishStatsModal } from './modules/fishStats.js';
import { renderToday }                   from './modules/today.js';

const fishById = (id) => fishData.find(f => f.id === id);
const addFish  = () => _addFish(() => toggleAddPanel(false));

// ── ฟังก์ชันที่ admin.html และ HTML ที่สร้างจากแต่ละโมดูลเรียกผ่าน onclick ──
Object.assign(window, {
  adminLogin, adminLogout, switchTab,
  // ปลา
  addFish, archiveFish, restoreFish, hardDeleteFish,
  openEditModal: (id) => _openEditModal(id, fishData),
  saveEdit: () => _saveEdit(fishData),
  closeEditModal, viewPriceHistory, closePriceHistoryModal, clearForm, toggleTag, toggleSyncTag,
  previewNewImage, previewEditImage, handleComingSoon, calcPricePreview, toggleAddPanel,
  setStockFilter, onFishPageChange, onFishSearchInput,
  openFishStatsModal: (id) => _openFishStatsModal(id, fishData, getFinanceData()),
  closeFishStatsModal,
  // ขาย / สต็อก
  openSale: (id) => openSaleModal(fishData, id),
  openStock: (id, mode) => openStockModal(fishById(id), mode),
  adjustFromEdit,
  closeStockModal, setStockMode, updateStockPreview, saveStock,
  // ออเดอร์ / จัดส่ง / ลูกค้า / แอดมิน
  setOrderStatusFilter, updateOrderStatus, openOrderParcel, askCancelReason, closeLostReasonModal, confirmCancelWithReason,
  setShipmentStatusFilter, toggleShipmentGroup, setShipmentView, clearShipmentDateFilter,
  openParcelModal, editParcel, closeParcelModal, saveParcel, deleteParcel,
  setCustomerSegmentFilter, openCustomerModal, closeCustomerModal, saveCustomer,
  addAdminUser, removeAdminUser,
});

// ทุกหน้าใช้ข้อมูลชุดเดียวกัน บันทึกอะไรก็ตามแล้วโหลดใหม่พร้อมกัน ตัวเลขจึงไม่ค้างของเก่า
document.addEventListener('shop:changed', reloadAll);

// ── State ──
let fishData     = [];
const loaded     = { fish: false, finance: false, orders: false, parcels: false }; // ส่วนที่โหลดสำเร็จแล้ว
let loadedAt     = 0;
let _tab         = 'home';
let _stockFilter = 'all';
let _fishPage     = 1;
const FISH_PAGE_SIZE = 15;

// ════════════════════════════════════════════
//   AUTH
// ════════════════════════════════════════════
async function adminLogin() {
  const email    = document.getElementById('adminEmailInput').value;
  const password = document.getElementById('adminPassInput').value;
  const err      = document.getElementById('adminError');

  const { error } = await supabase.auth.signInWithPassword({ email, password });

  if (error) {
    console.warn('เข้าสู่ระบบไม่สำเร็จ:', error);
    err.textContent = error.code === 'invalid_credentials' ? 'อีเมลหรือรหัสผ่านไม่ถูกต้อง'
      : error.status === 429 ? 'ลองหลายครั้งเกินไป รอสักครู่แล้วลองใหม่'
      : error.name === 'AuthRetryableFetchError' ? 'ต่ออินเทอร์เน็ตไม่ได้ ลองใหม่อีกครั้ง'
      : 'เข้าสู่ระบบไม่สำเร็จ: ' + error.message;
    err.style.display = 'block';
    return;
  }

  err.style.display = 'none';
  showDashboard();
}

async function adminLogout(skipConfirm = false) {
  if (!skipConfirm && !confirm('ต้องการออกจากระบบ?')) return;

  // ไม่ใช้ try/catch เฉยๆ เพราะถ้า session เสีย/หมดอายุอยู่แล้ว signOut() อาจ throw
  // ตอนพยายามคุยกับ server เพื่อ revoke token — ต้องสลับกลับหน้า login เสมอไม่ว่าจะสำเร็จหรือไม่
  try {
    // scope 'local' = ออกเฉพาะเครื่องนี้ (ค่าเริ่มต้นของ Supabase คือ 'global' ซึ่งทำให้ทุกเครื่องหลุดพร้อมกัน)
    await supabase.auth.signOut({ scope: 'local' });
  } catch (e) {
    console.warn('signOut ล้มเหลว (session อาจเสีย/หมดอายุอยู่แล้ว) — เคลียร์ต่อฝั่ง client แทน', e);
  } finally {
    // กันไว้อีกชั้น เผื่อ signOut() ไม่ throw แต่ก็ไม่เคลียร์ token ออกจาก localStorage จริงๆ
    // (เช่น เน็ตหลุดระหว่าง revoke) — ลบ key ของ supabase auth ทิ้งเองด้วยเลย
    try {
      Object.keys(localStorage)
        .filter(k => k.startsWith('sb-') && k.endsWith('-auth-token'))
        .forEach(k => localStorage.removeItem(k));
    } catch (e) { /* localStorage เข้าไม่ได้ก็ไม่เป็นไร ข้ามไป */ }

    document.body.classList.remove('logged-in');
  }
}

function showDashboard() {
  document.body.classList.add('logged-in');
  _setDateHeaders();
  const saved = location.hash.slice(1); // รีเฟรชแล้วอยู่หน้าเดิม
  switchTab(document.getElementById('page-' + saved) ? saved : 'home');
}

// ════════════════════════════════════════════
//   LOAD DATA
// ════════════════════════════════════════════
async function reloadAll() {
  loadedAt = Date.now();
  const [fish, finance, orders, parcels] = await Promise.all([
    loadFishFromDB(), loadFinanceFromDB(), loadOrders(), loadShipments(),
  ]);
  loaded.fish    ||= fish;
  loaded.finance ||= finance;
  loaded.orders  ||= orders;
  loaded.parcels ||= parcels;
  renderAll();
  if (_tab === 'customers') loadCustomers();
}

/** โหลดปลา คืน false ถ้าโหลดไม่สำเร็จ (ของเดิมบนจอไม่ถูกแตะ) */
async function loadFishFromDB() {
  const { data, error } = await fetchAll(() => supabase
    .from('fish')
    .select('*')
    .order('created_at', { ascending: false })
    .order('id'));

  if (error) {
    // token หมดอายุ/ใช้ไม่ได้แล้ว (เจอบ่อยตอนเปิดค้างไว้นาน) — เด้งกลับไปหน้า login
    // ให้เอง แทนที่จะปล่อยให้ค้างอยู่ที่หน้า dashboard ที่โหลดข้อมูลไม่ได้ตลอดไป
    if (isAuthError(error)) {
      notify('warn', 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่');
      await adminLogout(true); // true = ข้าม confirm() เพราะไม่ใช่การกดออกเองของผู้ใช้
      return false;
    }
    notify('err', 'โหลดข้อมูลปลาไม่ได้');
    return false;
  }

  fishData = data.map(f => ({
    id:       f.id,
    name:     f.name_th,    
    name_th:  f.name_th,
    name_en:  f.name_en,
    species:  f.species,
    image:    f.image,
    priceMin: f.price_min,
    priceMax: f.price_max,
    cost:     f.cost || 0,
    sale_price: f.sale_price || 0,
    stock:    f.stock,
    level:    f.level,
    desc_th:  f.desc_th,
    desc_en:  f.desc_en,
    tags_th:  f.tags_th || [],
    tags_en:  f.tags_en || [],
    sizeMin:  f.size_min || null,
    sizeMax:  f.size_max || null,
    is_archived: f.is_archived || false,
    createdAt: f.created_at || null,
    color:            f.color || null,
    body_shape:       f.body_shape || null,
    feeding_behavior: f.feeding_behavior || null,
    is_premium:       f.is_premium || false,
    premium_factors:  f.premium_factors || null,
    continent:        f.continent || null,
    country:          f.country || null,
    origin_region:    f.origin_region || null,
  }));
  return true;
}

function renderAll() {
  renderToday({
    orders:  loaded.orders  ? getOrders()         : null,
    parcels: loaded.parcels ? getShipmentGroups() : null,
    fish:    loaded.fish    ? fishData            : null,
  });
  renderAdminStats();
  renderDashboardCards();
  if (loaded.finance) renderTodayFinance();
  if (loaded.fish) renderFishTable();
  renderFinancePage();
  renderOrders(); // ปุ่มพัสดุบนการ์ดออเดอร์ขึ้นกับรายการจัดส่ง
  if (_tab === 'stats') renderStats(fishData, getFinanceData());
}

document.addEventListener('DOMContentLoaded', () => {
  const newCostInput = document.getElementById('newCost');
  const newStockInput = document.getElementById('newStock');
  const submitBtn = document.getElementById('submitAddFishBtn');

  // คำนวณยอดเงินอัตโนมัติเวลาพิมพ์
  if (newCostInput) newCostInput.addEventListener('input', updateAddFishTotal);
  if (newStockInput) newStockInput.addEventListener('input', updateAddFishTotal);
  
  // ผูกปุ่มเพิ่มปลา
  if (submitBtn) submitBtn.addEventListener('click', addFish);
});

// จากหน้าต่างแก้ไขปลา ไปปรับสต็อก (สต็อกแก้ในฟอร์มแก้ไขไม่ได้ กันทับยอดที่บอทเพิ่งขาย)
function adjustFromEdit() {
  const fish = fishById(document.getElementById('editFishId').value);
  closeEditModal();
  openStockModal(fish, 'adjust');
}

// ════════════════════════════════════════════
//   STATS
// ════════════════════════════════════════════
function renderAdminStats() {
  const active   = fishData.filter(f => !f.is_archived);
  const total    = active.length;
  const inStock  = active.filter(f => f.stock > 0).length;
  const totalQty = active.reduce((sum, f) => sum + (f.stock || 0), 0);

  document.getElementById('dashTotalSpecies').textContent = `${total} ชนิด`;
  document.getElementById('dashInStockVal').textContent = `${inStock} ชนิด`;
  document.getElementById('dashTotalQty').textContent = `${totalQty.toLocaleString('th-TH')} ตัวในตู้`;
  document.getElementById('dashOutStock').textContent = `หมด ${total - inStock} ชนิด`;
  document.getElementById('dashInStockPercent').textContent = `${total ? Math.round((inStock / total) * 100) : 0}% Active`;

  if (!loaded.finance) return;
  const netEl = document.getElementById('dashNetProfitDisplay');
  const net = getFinanceData().reduce((sum, r) => sum + (r.type === 'income' ? r.amount : -r.amount), 0);
  netEl.textContent = baht(net);
  netEl.style.color = net >= 0 ? '#0f172a' : '#ef4444';
  renderNetSpark();
}

// เส้นกำไรสะสม ณ สิ้นเดือน ย้อนหลัง 12 เดือน
function renderNetSpark() {
  const now = new Date();
  const points = Array.from({ length: 12 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - 11 + i, 1);
    const month = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    return getFinanceData().reduce((s, r) =>
      (r.date || '').slice(0, 7) <= month ? s + (r.type === 'income' ? r.amount : -r.amount) : s, 0);
  });
  const min = Math.min(...points), range = Math.max(...points) - min || 1;
  const line = smoothPath(points.map((v, i) => ({ x: (200 / 11) * i, y: 41 - ((v - min) / range) * 37 })));
  document.getElementById('dashSparkLine').setAttribute('d', line);
  document.getElementById('dashSparkArea').setAttribute('d', `${line} L200,45 L0,45 Z`);
}

// ════════════════════════════════════════════
//   DASHBOARD CARDS (low stock + recent - Spec 1)
// ════════════════════════════════════════════
function renderDashboardCards() {
  const lowEl    = document.getElementById('dash-lowstock');
  const lowItems = fishData.filter(f => !f.is_archived && isLowStock(f.stock) && f.priceMin > 0);

  if (!lowItems.length) {
    lowEl.innerHTML = adminEmpty('<i class="ph ph-confetti"></i>', 'สต็อกครบทุกรายการ');
  } else {
    lowEl.innerHTML = lowItems.slice(0, 5).map(f => {
      const cls  = f.stock === 0 ? 'out' : 'low';
      const text = f.stock === 0 ? 'หมด' : `${f.stock} ตัว`;
      return `
        <div class="dash-mini-row" style="align-items:center;">
          <div style="flex:1;">
            <div class="dash-mini-name"><i class="ph ph-fish-simple" style="color:var(--royal-blue);margin-right:4px;"></i>${escapeHTML(f.name)}</div>
            <div class="dash-mini-sub">${escapeHTML(f.species || '—')}</div>
          </div>
          <div style="display:flex; align-items:center; gap:8px;">
            <span class="admin-stock-badge ${cls}">${text}</span>
            <button class="btn-restock-tiny" onclick="openStock('${f.id}')">+ เติม</button>
          </div>
        </div>`;
    }).join('');
  }

  const recEl = document.getElementById('dash-recent');
  const recentActive = fishData.filter(f => !f.is_archived);
  if (!recentActive.length) {
    recEl.innerHTML = adminEmpty('<i class="ph ph-fish-simple"></i>', 'ยังไม่มีปลา');
  } else {
    recEl.innerHTML = recentActive.slice(0, 5).map(f => `
      <div class="dash-mini-row">
        <div>
          <div class="dash-mini-name"><i class="ph ph-fish-simple" style="color:var(--royal-blue);margin-right:4px;"></i>${escapeHTML(f.name)}</div>
          <div class="dash-mini-sub">${escapeHTML(f.species || '—')}</div>
        </div>
        <span style="font-size:0.82rem;font-weight:600;color:var(--royal-blue);font-family:var(--font-number);">
          ${baht(f.priceMin)}
        </span>
      </div>`).join('');
  }

  // ── Shortcut: กราฟรายรับ-รายจ่ายของปีปัจจุบัน (ใช้ฟังก์ชันเดียวกับหน้าสถิติ ต่างแค่ id container) ──
  renderFinanceChart(getFinanceData(), new Date().getFullYear(), 'dash-fin-chart', 'dash-fin-legend');
}

// ════════════════════════════════════════════
//   FISH TABLE (คอลัมน์กำไรสะสม - Spec 2)
// ════════════════════════════════════════════
function renderFishTable() {
  const profitMap = getProfitMap();
  const q    = document.getElementById('fishSearch').value.trim().toLowerCase();
  const list = fishData.filter(f => {
    const match = [f.name, f.name_en, f.species].filter(Boolean).join(' ').toLowerCase().includes(q);
    if (_stockFilter === 'archived') return match && f.is_archived;
    if (f.is_archived) return false; // ปลาที่เลิกขายแล้วไม่ต้องแสดงในแท็บอื่น
    if (_stockFilter === 'ok')  return match && !isLowStock(f.stock);
    if (_stockFilter === 'low') return match && f.stock > 0 && isLowStock(f.stock);
    if (_stockFilter === 'out') return match && f.stock === 0;
    return match;
  });

  const countEl = document.getElementById('fishCount');
  if (countEl) countEl.textContent = list.length + ' รายการ';

  const tbody = document.getElementById('fishTableBody');
  const pagerEl = document.getElementById('fishTablePager');
  if (!list.length) {
    const icon = q ? 'ph-magnifying-glass-minus' : _stockFilter === 'archived' ? 'ph-archive' : 'ph-fish-simple';
    const msg  = q ? 'ไม่พบปลาที่ค้นหา' : _stockFilter === 'archived' ? 'ยังไม่มีปลาที่เลิกขาย' : 'ยังไม่มีปลาครับ';
    tbody.innerHTML = `<tr><td colspan="8">${adminEmpty(`<i class="ph ${icon}"></i>`, msg)}</td></tr>`;
    if (pagerEl) pagerEl.innerHTML = '';
    return;
  }

  const { items: pageList, page, totalPages, total } = paginate(list, _fishPage, FISH_PAGE_SIZE);
  _fishPage = page; // clamp กลับถ้าหน้าเดิมเกินขอบเขต (เช่น ลบปลาจนหน้าสุดท้ายว่าง)
  renderPager(pagerEl, { page, totalPages, total }, 'onFishPageChange', FISH_PAGE_SIZE);

  tbody.innerHTML = pageList.map(f => {
    const sc   = f.stock === 0 ? 'out' : isLowStock(f.stock) ? 'low' : 'ok';
    const st = f.stock === 0 ? '<i class="ph ph-x-circle"></i> หมด' : isLowStock(f.stock) ? `<i class="ph ph-warning-circle"></i> ${f.stock} ตัว` : `<i class="ph ph-check-circle"></i> ${f.stock} ตัว`;
    const lvMap = { 'มือใหม่': 'easy', 'ปานกลาง': 'medium', 'ผู้เชี่ยวชาญ': 'hard' };
    const lvCls = lvMap[f.level] || '';
    
    const imgCell = f.image
      ? `<img src="${escapeHTML(f.image)}" alt="" loading="lazy" style="width:44px;height:44px;object-fit:cover;border-radius:8px;">`
      : `<div style="width:44px;height:44px;background:#f1f5f9;border-radius:8px;display:flex;align-items:center;justify-content:center;color:#94a3b8;font-size:1.5rem;"><i class="ph ph-image"></i></div>`;

    // คำนวณการแสดงผลกำไรสะสม
    let accProfHTML = '—';
    if (profitMap[f.id] !== undefined) {
      const p = profitMap[f.id];
      const cls = p > 0 ? 'color:#10b981' : p < 0 ? 'color:#ef4444' : 'color:#64748b';
      accProfHTML = `<span style="font-family:var(--font-number);font-weight:700;${cls}">${p > 0 ? '+' : ''}${baht(p)}</span>`;
    }

    return `
      <tr>
        <td class="cell-img">${imgCell}</td>
        <td class="cell-name">
        <strong>${escapeHTML(f.name)}</strong>
        <br><small style="color:var(--gray)">${escapeHTML(f.species || '—')}</small>
        ${f.sizeMin || f.sizeMax ? `<br><small style="color:var(--bright-blue)">📏 ${f.sizeMin || '?'}${f.sizeMax && f.sizeMax !== f.sizeMin ? '–' + f.sizeMax : ''} นิ้ว</small>` : ''}
      </td>
        <td data-label="ราคา" style="font-family:var(--font-number);font-weight:600;color:var(--royal-blue);">
          ${baht(f.priceMin)}${f.priceMax ? ' – ' + baht(f.priceMax) : ''}
        </td>
        <td data-label="กำไร/ตัว" style="font-family:var(--font-number);font-weight:600;"><div>${profitCell(f)}</div></td>
        <td data-label="กำไรสะสม">${accProfHTML}</td>
        <td data-label="สต็อก"><span class="admin-stock-badge ${sc}">${st}</span></td>
        <td data-label="ระดับ"><span class="admin-level-badge ${lvCls}">${escapeHTML(f.level)}</span></td>
        <td class="cell-actions">
          <div class="row-actions">
            <button class="action-btn" style="background:#7c3aed;color:#fff;border:none;" onclick="openFishStatsModal('${f.id}')" title="ดูสถิติกำไร/ต้นทุนรายเดือน"><i class="ph ph-chart-line-up"></i> <span class="action-btn-label">สถิติ</span></button>
            ${f.is_archived ? `
              <button class="action-btn" style="background:#2563eb;color:#fff;border:none;" onclick="restoreFish('${f.id}')"><i class="ph ph-arrow-counter-clockwise"></i> <span class="action-btn-label">เปิดขายอีกครั้ง</span></button>
              <button class="action-btn action-delete" onclick="hardDeleteFish('${f.id}')" title="ลบถาวร"><i class="ph ph-trash"></i></button>
            ` : `
              <button class="action-btn" style="background:#059669;color:#fff;border:none;" onclick="openSale('${f.id}')"><i class="ph ph-shopping-cart-simple"></i> <span class="action-btn-label">ขาย</span></button>
              <button class="action-btn action-edit"   onclick="openStock('${f.id}')" title="รับปลาเข้า / ปลาตาย / ปรับจำนวน"><i class="ph ph-package"></i> <span class="action-btn-label">สต็อก</span></button>
              <button class="action-btn action-edit"   onclick="openEditModal('${f.id}')"><i class="ph ph-pencil-simple"></i> <span class="action-btn-label">แก้ไข</span></button>
              <button class="action-btn action-delete" onclick="archiveFish('${f.id}')"><i class="ph ph-archive"></i> <span class="action-btn-label">เลิกขาย</span></button>
            `}
          </div>
        </td>
      </tr>`;
  }).join('');
}

// ════════════════════════════════════════════
//   UI HELPERS
// ════════════════════════════════════════════
function switchTab(tab) {
  _tab = tab;
  document.querySelectorAll('.admin-page').forEach(p => p.classList.toggle('active', p.id === 'page-' + tab));
  document.querySelectorAll('.dock-btn').forEach(b => b.classList.toggle('active', b.id === 'dock-' + tab));
  document.getElementById('dock-' + tab).scrollIntoView({ block: 'nearest', inline: 'center' });
  history.replaceState(null, '', '#' + tab);

  if (tab === 'stats')     renderStats(fishData, getFinanceData());
  if (tab === 'ads')       initAds();
  if (tab === 'admins')    renderAdminUsers();
  if (Date.now() - loadedAt > 15000) reloadAll(); // ออเดอร์จากบอทเข้ามาเรื่อยๆ เปลี่ยนหน้าแล้วต้องเห็นของใหม่
  else if (tab === 'customers') loadCustomers();
}

function toggleAddPanel(forceOpen) {
  const body   = document.getElementById('addPanelBody');
  const toggle = document.getElementById('addPanelToggle');
  const open   = forceOpen !== undefined ? forceOpen : !body.classList.contains('open');
  body.classList.toggle('open', open);
  toggle.classList.toggle('open', open);
}

function setStockFilter(f) {
  _stockFilter = f;
  _fishPage = 1;
  document.querySelectorAll('.stock-filter-chip').forEach(c => c.classList.toggle('active', c.dataset.filter === f));
  renderFishTable();
}

// ── เปลี่ยนหน้าตารางปลา (เรียกจากปุ่มใน table-pager) ──
function onFishPageChange(page) {
  _fishPage = page;
  renderFishTable();
}

// ── ค้นหาปลา: reset กลับหน้า 1 ทุกครั้งที่พิมพ์ค้นหาใหม่ ──
function onFishSearchInput() {
  _fishPage = 1;
  renderFishTable();
}

function _setDateHeaders() {
  const str = new Date().toLocaleDateString('th-TH', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'
  });
  const hd = document.getElementById('headerDate');
  const tl = document.getElementById('todayLabel');
  const yl = document.getElementById('dashFinYearLabel');
  if (hd) hd.textContent = str;
  if (tl) tl.textContent = str;
  if (yl) yl.textContent = new Date().getFullYear() + 543; // แสดง พ.ศ. ให้ตรงกับที่อื่นในหน้านี้
}

// ════════════════════════════════════════════
//   INIT
// ════════════════════════════════════════════
(async () => {
  // สำคัญ: ต้องเริ่มจาก "ไม่ login" เสมอก่อนเช็ค session จริง — กันเคส CSS/media query
  // ไปบังคับโชว์ .admin-dashboard ทับหน้า login ไว้ (ดู body.logged-in ใน admin.css)
  document.body.classList.remove('logged-in');

  await restoreSession();
})();

// ── กลับเข้าระบบจากล็อกอินที่เครื่องนี้จำไว้ ──
// ถ้าต่อเน็ตไม่ได้ (เช่น laptop เพิ่งตื่น) Supabase คืน session ว่างมาทั้งที่ล็อกอินเดิมยังอยู่
// จึงลองใหม่ไปเรื่อยๆ แทนที่จะปล่อยให้เข้าใจว่าต้องใส่รหัสใหม่
async function restoreSession() {
  const note = document.getElementById('adminRestoring');
  const hasSavedLogin = Object.keys(localStorage)
    .some(k => k.startsWith('sb-') && k.endsWith('-auth-token'));
  if (note) note.hidden = !hasSavedLogin;

  while (true) {
    const { data, error } = await supabase.auth.getSession()
      .catch(err => ({ data: { session: null }, error: err }));

    // ระหว่างรอ ผู้ใช้อาจกรอกรหัสเข้าเองไปแล้ว
    if (document.body.classList.contains('logged-in')) break;
    if (data.session) { showDashboard(); break; }

    if (error?.name !== 'AuthRetryableFetchError') break;
    await new Promise(resolve => setTimeout(resolve, 2000));
  }

  if (note) note.hidden = true;
}