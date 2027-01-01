import { niceMax as _niceMax, smoothPath as _smoothPath, isLowStock, extractSaleQty } from '../shared/calc.js';
import { MONTH_SHORT, MONTH_FULL } from '../shared/dates.js';
import { escapeHTML } from '../shared/utils.js';
import { baht } from '../shared/adminUtils.js';

const yearBE = (year) => year + 543; // ข้อมูลเก็บเป็น ค.ศ. แต่ทุกหน้าแสดงเป็น พ.ศ.

// ── module state ──────────────────────────────
let _fishData    = [];
let _financeData = [];
let _selectedYear = null;
let _currentPieMode = 'finance';

// ── entry point ──────────────────────────────
export function renderStats(fishData, financeData) {
  _fishData    = fishData.filter(f => !f.is_archived); // ไม่นับปลาที่เลิกขายแล้วในสถิติสต็อก/ราคา
  _financeData = financeData;

  _injectStatsStyle();

  if (_selectedYear === null) {
    _selectedYear = _defaultYear(financeData);
  }

  renderYearSelect(financeData);
  renderFinanceKPI(financeData, _selectedYear);
  renderFinanceChart(financeData, _selectedYear);
  renderStatsPieChart(_fishData, financeData, _selectedYear, _currentPieMode);
  renderMonthlyList(financeData, _selectedYear);
  renderBestSellers(_fishData, financeData, _selectedYear);
  renderRestockSuggest(_fishData, financeData, _selectedYear);

  renderStatsStockChart(_fishData);
  renderStatsPriceDist(_fishData);
  renderStatsTopFish(_fishData);
  renderStatsLevelDist(_fishData);
  renderDeadStock(_fishData, financeData); // ไม่อิงปีที่เลือก ดูภาพรวม ณ ปัจจุบันเสมอ
}

// ── ปีที่มีข้อมูล + ปีปัจจุบัน ─────────────────
function _availableYears(financeData) {
  const nowYear = new Date().getFullYear();
  const years = new Set([nowYear]);
  financeData.forEach(f => {
    const y = parseInt((f.date || '').slice(0, 4), 10);
    if (y) years.add(y);
  });
  return [...years].sort((a, b) => b - a);
}

function _defaultYear(financeData) {
  const years = _availableYears(financeData);
  const nowYear = new Date().getFullYear();
  // ถ้าปีปัจจุบันมีข้อมูล ใช้ปีปัจจุบัน ไม่งั้นใช้ปีล่าสุดที่มีข้อมูล
  const hasCurrent = financeData.some(f => (f.date || '').startsWith(String(nowYear)));
  if (hasCurrent || !years.length) return nowYear;
  return years[0];
}

// ── ตัวเลือกปี ─────────────────────────────────
function renderYearSelect(financeData) {
  const sel = document.getElementById('statsYearSelect');
  if (!sel) return;

  const years = _availableYears(financeData);
  sel.innerHTML = years.map(y => `<option value="${y}">${yearBE(y)}</option>`).join('');
  sel.value = String(_selectedYear);

  sel.onchange = () => {
    _selectedYear = parseInt(sel.value, 10);
    renderFinanceKPI(_financeData, _selectedYear);
    renderFinanceChart(_financeData, _selectedYear);
    renderStatsPieChart(_fishData, _financeData, _selectedYear, _currentPieMode);
    renderMonthlyList(_financeData, _selectedYear);
    renderBestSellers(_fishData, _financeData, _selectedYear);
    renderRestockSuggest(_fishData, _financeData, _selectedYear);
  };
}

// ── สรุปข้อมูลการเงินรายปี ต่อเดือน ──────────────
function _monthlyBreakdown(financeData, year) {
  const months = Array.from({ length: 12 }, () => ({ income: 0, expense: 0, sold: 0 }));
  financeData.forEach(f => {
    const d = f.date || '';
    if (!d.startsWith(String(year))) return;
    const mo = parseInt(d.slice(5, 7), 10) - 1;
    if (mo < 0 || mo > 11) return;
    if (f.type === 'income') {
      months[mo].income += f.amount;
      if (f.fish_id) months[mo].sold += extractSaleQty(f.name);
    } else {
      months[mo].expense += f.amount;
    }
  });
  return months;
}

// ── Finance KPI cards ──────────────────────────
function renderFinanceKPI(financeData, year) {
  const el = document.getElementById('stats-fin-kpi');
  if (!el) return;

  const months = _monthlyBreakdown(financeData, year);
  const totalIncome  = months.reduce((s, m) => s + m.income, 0);
  const totalExpense = months.reduce((s, m) => s + m.expense, 0);
  const totalSold    = months.reduce((s, m) => s + m.sold, 0);
  const profit       = totalIncome - totalExpense;

  const activeMonths = months.filter(m => m.income > 0).length || 1;
  const avgPerMonth  = totalIncome / activeMonths;

  let bestIdx = 0;
  months.forEach((m, i) => { if (m.income > months[bestIdx].income) bestIdx = i; });
  const bestMonthLabel = months[bestIdx].income > 0 ? MONTH_FULL[bestIdx] : '—';

  const fmt = n => baht(Math.round(n));

  const cards = [
    { label: 'ขายปลาได้ (ตัว)',     val: totalSold.toLocaleString('th-TH'), accent: true },
    { label: 'รายรับรวม',          val: fmt(totalIncome) },
    { label: 'รายจ่ายรวม',         val: fmt(totalExpense) },
    { label: 'กำไรสุทธิ',          val: (profit >= 0 ? '+' : '') + fmt(profit), color: profit >= 0 ? '#059669' : '#dc2626' },
    { label: 'เฉลี่ย/เดือน',        val: fmt(avgPerMonth) },
    { label: 'เดือนทำได้สูงสุด',    val: bestMonthLabel,            small: true },
  ];

  el.innerHTML = cards.map(k => `
    <div class="stats-kpi-card ${k.accent ? 'stats-kpi-card--accent' : ''}">
      <div class="stats-kpi-label">${k.label}</div>
      <div class="stats-kpi-val ${k.small ? 'stats-kpi-val-small' : ''}" ${k.color ? `style="color:${k.color}"` : ''}>${k.val}</div>
    </div>`).join('');
}

// ── กราฟรายรับ vs รายจ่าย (area + line)
//    รับ id ของ container ได้ (ค่าเริ่มต้น = หน้าสถิติเดิม) เพื่อให้เรียกใช้ซ้ำได้จากหน้า Dashboard
//    โดยไม่ชนกับ id เดิมของหน้าสถิติ (DOM ทั้งสองหน้าอยู่พร้อมกันเสมอ ต่างกันแค่ display) ─────
export function renderFinanceChart(financeData, year, chartElId = 'stats-fin-chart', legendElId = 'stats-fin-legend') {
  const el     = document.getElementById(chartElId);
  const legEl  = document.getElementById(legendElId);
  if (!el) return;

  const months = _monthlyBreakdown(financeData, year);
  const hasAny = months.some(m => m.income > 0 || m.expense > 0);
  if (!hasAny) {
    el.innerHTML = statsEmpty(`ยังไม่มีข้อมูลการเงินในปี ${yearBE(year)}`);
    if (legEl) legEl.innerHTML = '';
    return;
  }

  if (legEl) {
    legEl.innerHTML = `
      <span class="stats-legend-item"><span class="stats-legend-swatch solid"></span> รายรับ</span>
      <span class="stats-legend-item"><span class="stats-legend-swatch dash"></span> รายจ่าย</span>`;
  }

  const W = 760, H = 260;
  const padL = 40, padR = 8, padT = 14, padB = 26;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const maxRaw = Math.max(...months.map(m => Math.max(m.income, m.expense)), 1);
  const maxVal = _niceMax(maxRaw);
  const steps  = 3;

  const xFor = i => padL + (plotW / 11) * i;
  const yFor = v => padT + plotH - (v / maxVal) * plotH;

  // ── grid lines + y labels (เส้นบางๆ เฉพาะแนวนอน ไม่มีเส้นขอบกรอบ ให้ดูโปร่งสบายตา) ──
  let gridSvg = '';
  for (let s = 0; s <= steps; s++) {
    const val = (maxVal / steps) * s;
    const y   = yFor(val);
    gridSvg += `
      <line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="#eef1f8" stroke-width="1"/>
      <text x="${padL - 8}" y="${y + 4}" font-size="11" fill="#94a3b8" text-anchor="end">${val === 0 ? '0' : (val >= 1000 ? '฿' + Math.round(val / 1000) + 'k' : '฿' + Math.round(val))}</text>`;
  }

  // ── x labels ──
  let xLabelsSvg = '';
  MONTH_SHORT.forEach((m, i) => {
    xLabelsSvg += `<text x="${xFor(i)}" y="${H - 6}" font-size="11" fill="#94a3b8" text-anchor="middle">${m}</text>`;
  });

  const incomePts  = months.map((m, i) => ({ x: xFor(i), y: yFor(m.income) }));
  const expensePts = months.map((m, i) => ({ x: xFor(i), y: yFor(m.expense) }));

  const incomeLine  = _smoothPath(incomePts);
  const incomeArea  = `${incomeLine} L${incomePts[incomePts.length - 1].x},${padT + plotH} L${incomePts[0].x},${padT + plotH} Z`;
  const expenseLine = _smoothPath(expensePts);

  // ── clickable points (เฉพาะเดือนที่มีข้อมูล) ──
  let pointsSvg = '';
  months.forEach((m, i) => {
    if (m.income === 0 && m.expense === 0) return;
    const monthKey = `${year}-${String(i + 1).padStart(2, '0')}`;
    if (m.income > 0) {
      pointsSvg += `<circle cx="${incomePts[i].x}" cy="${incomePts[i].y}" r="5" fill="var(--royal-blue,#1a3a8f)" stroke="#fff" stroke-width="2" class="stats-chart-dot" onclick="window.__statsOpenMonth('${monthKey}')"></circle>`;
    }
    if (m.expense > 0) {
      pointsSvg += `<circle cx="${expensePts[i].x}" cy="${expensePts[i].y}" r="4" fill="#94a3b8" stroke="#fff" stroke-width="2" class="stats-chart-dot" onclick="window.__statsOpenMonth('${monthKey}')"></circle>`;
    }
  });

  el.innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" class="stats-fin-svg" preserveAspectRatio="none">
      ${gridSvg}
      <path d="${incomeArea}" fill="var(--royal-blue,#1a3a8f)" fill-opacity="0.08" stroke="none"></path>
      <path d="${incomeLine}" fill="none" stroke="var(--royal-blue,#1a3a8f)" stroke-width="2.5" stroke-linecap="round"></path>
      <path d="${expenseLine}" fill="none" stroke="#94a3b8" stroke-width="1.75" stroke-dasharray="5,4" stroke-linecap="round"></path>
      ${pointsSvg}
      ${xLabelsSvg}
    </svg>`;

  window.__statsOpenMonth = openMonthModal;
}

// ── กราฟพาย/โดนัทวิเคราะห์สัดส่วน (Pie/Donut Chart) ──────────────────
export function renderStatsPieChart(fishData, financeData, year, mode = 'finance') {
  const el = document.getElementById('stats-pie-chart');
  const yearLabel = document.getElementById('statsPieYearLabel');
  if (yearLabel) yearLabel.textContent = `· ปี ${yearBE(year)}`;
  if (!el) return;

  // Toggle active button states
  const btnFin = document.getElementById('btnPieFinance');
  const btnLvl = document.getElementById('btnPieLevel');
  if (btnFin) btnFin.classList.toggle('active', mode === 'finance');
  if (btnLvl) btnLvl.classList.toggle('active', mode === 'level');

  let slices = [];
  let centerTitle = '';
  let centerVal = '';

  if (mode === 'finance') {
    const months = _monthlyBreakdown(financeData, year);
    const totalIncome = months.reduce((s, m) => s + m.income, 0);
    const totalExpense = months.reduce((s, m) => s + m.expense, 0);
    const netProfit = Math.max(0, totalIncome - totalExpense);

    if (totalIncome === 0 && totalExpense === 0) {
      el.innerHTML = statsEmpty(`ไม่มีข้อมูลการเงินในปี ${yearBE(year)}`);
      return;
    }

    const marginPct = totalIncome > 0 ? Math.round(((totalIncome - totalExpense) / totalIncome) * 100) : 0;
    centerTitle = 'กำไรสุทธิ';
    centerVal = `${marginPct >= 0 ? '+' : ''}${marginPct}%`;

    const totalBase = totalExpense + netProfit || 1;
    slices = [
      { label: 'กำไรสุทธิ (Profit)', val: netProfit, color: '#10b981', displayVal: `฿${netProfit.toLocaleString('th-TH')}`, pct: Math.round((netProfit / totalBase) * 100) },
      { label: 'รายจ่าย (Expenses)', val: totalExpense, color: '#f59e0b', displayVal: `฿${totalExpense.toLocaleString('th-TH')}`, pct: Math.round((totalExpense / totalBase) * 100) },
    ];
  } else {
    // Mode: Fish Level Distribution
    const activeFish = fishData.filter(f => !f.is_archived);
    const totalFish = activeFish.length || 1;
    const easyCount = activeFish.filter(f => f.level === 'มือใหม่').length;
    const medCount = activeFish.filter(f => f.level === 'ปานกลาง').length;
    const hardCount = activeFish.filter(f => f.level === 'ผู้เชี่ยวชาญ').length;

    centerTitle = 'ปลาทั้งหมด';
    centerVal = `${activeFish.length} ชนิด`;

    slices = [
      { label: 'มือใหม่ (Easy)', val: easyCount, color: '#10b981', displayVal: `${easyCount} ชนิด`, pct: Math.round((easyCount / totalFish) * 100) },
      { label: 'ปานกลาง (Medium)', val: medCount, color: '#3b82f6', displayVal: `${medCount} ชนิด`, pct: Math.round((medCount / totalFish) * 100) },
      { label: 'ผู้เชี่ยวชาญ (Hard)', val: hardCount, color: '#8b5cf6', displayVal: `${hardCount} ชนิด`, pct: Math.round((hardCount / totalFish) * 100) },
    ];
  }

  // Draw SVG Donut
  const R = 64;
  const C = 2 * Math.PI * R; // ~402.12
  let accumulatedRatio = 0;
  const totalVal = slices.reduce((s, x) => s + x.val, 0) || 1;

  const circlesSvg = slices.map(s => {
    const ratio = s.val / totalVal;
    const dash = ratio * C;
    const gap = C - dash;
    const offset = -(accumulatedRatio * C) + (C * 0.25); // start from top
    accumulatedRatio += ratio;
    if (dash <= 0) return '';
    return `
      <circle cx="100" cy="100" r="${R}" fill="none" stroke="${s.color}" stroke-width="24"
        stroke-dasharray="${dash.toFixed(2)} ${gap.toFixed(2)}"
        stroke-dashoffset="${offset.toFixed(2)}"
        class="pie-slice"></circle>
    `;
  }).join('');

  const legendHtml = slices.map(s => `
    <div class="pie-legend-item">
      <div class="pie-legend-head">
        <span class="pie-legend-dot" style="background:${s.color};"></span>
        <span class="pie-legend-label">${s.label}</span>
      </div>
      <div class="pie-legend-meta">
        <span class="pie-legend-val">${s.displayVal}</span>
        <span class="pie-legend-pct" style="color:${s.color};">${s.pct}%</span>
      </div>
    </div>
  `).join('');

  el.innerHTML = `
    <div class="pie-layout-wrap">
      <div class="pie-svg-wrap">
        <svg viewBox="0 0 200 200" class="pie-donut-svg">
          <g transform="rotate(-90 100 100)">
            <circle cx="100" cy="100" r="${R}" fill="none" stroke="#f1f5f9" stroke-width="24"></circle>
            ${circlesSvg}
          </g>
          <text x="100" y="96" text-anchor="middle" dominant-baseline="middle" class="pie-center-title">${centerTitle}</text>
          <text x="100" y="118" text-anchor="middle" dominant-baseline="middle" class="pie-center-val">${centerVal}</text>
        </svg>
      </div>
      <div class="pie-legend-wrap">
        ${legendHtml}
      </div>
    </div>
  `;
}

window.__statsSwitchPie = (mode) => {
  _currentPieMode = mode;
  renderStatsPieChart(_fishData, _financeData, _selectedYear, _currentPieMode);
};

// ── รายละเอียดรายเดือน (list) ────────────────────
function renderMonthlyList(financeData, year) {
  const el = document.getElementById('stats-fin-monthly-list');
  if (!el) return;

  const months = _monthlyBreakdown(financeData, year);
  const rows = months
    .map((m, i) => ({ ...m, idx: i }))
    .filter(m => m.income > 0 || m.expense > 0)
    .sort((a, b) => b.idx - a.idx);

  if (!rows.length) { el.innerHTML = statsEmpty(`ยังไม่มีข้อมูลการเงินในปี ${yearBE(year)}`); return; }

  el.innerHTML = rows.map(m => {
    const profit = m.income - m.expense;
    const monthKey = `${year}-${String(m.idx + 1).padStart(2, '0')}`;
    return `
      <div class="stats-month-row" onclick="window.__statsOpenMonth('${monthKey}')">
        <div class="stats-month-info">
          <div class="stats-month-name">${MONTH_FULL[m.idx]}</div>
          <div class="stats-month-sub">รับ ฿${m.income.toLocaleString('th-TH')} · จ่าย ฿${m.expense.toLocaleString('th-TH')}</div>
        </div>
        <div class="stats-month-nums">
          <div class="stats-month-income">${baht(m.income)}</div>
          <div class="stats-month-profit ${profit >= 0 ? 'pos' : 'neg'}">${profit >= 0 ? '+' : ''}${baht(profit)}</div>
        </div>
      </div>`;
  }).join('');
}

// ── Modal รายการธุรกรรมรายเดือน ───────────────────
function _initMonthModal() {
  if (document.getElementById('statsMonthModal')) return;

  const wrap = document.createElement('div');
  wrap.id = 'statsMonthModal';
  wrap.className = 'stats-modal-overlay';
  wrap.innerHTML = `
    <div class="stats-modal-box">
      <div class="stats-modal-head">
        <div id="statsModalTitle" class="stats-modal-title"></div>
        <button type="button" class="stats-modal-close" onclick="window.__statsCloseMonth()"><i class="ph ph-x"></i></button>
      </div>
      <div id="statsModalSummary" class="stats-modal-summary"></div>
      <div id="statsModalList" class="stats-modal-list"></div>
    </div>`;
  document.body.appendChild(wrap);
  wrap.addEventListener('click', e => { if (e.target === wrap) closeMonthModal(); });

  window.__statsCloseMonth = closeMonthModal;
}

function _fmtTxDate(dateStr) {
  const [y, m, d] = (dateStr || '').split('-').map(Number);
  if (!y || !m || !d) return dateStr || '';
  return `${d} ${MONTH_SHORT[m - 1]} ${String(yearBE(y)).slice(-2)}`;
}

function openMonthModal(monthKey) {
  _initMonthModal();
  const [year, mo] = monthKey.split('-').map(Number);

  const records = _financeData
    .filter(f => (f.date || '').startsWith(monthKey))
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''));

  const income  = records.filter(r => r.type === 'income').reduce((s, r) => s + r.amount, 0);
  const expense = records.filter(r => r.type === 'expense').reduce((s, r) => s + r.amount, 0);
  const profit  = income - expense;

  document.getElementById('statsModalTitle').textContent = `${MONTH_FULL[mo - 1]} ${yearBE(year)}`;
  document.getElementById('statsModalSummary').innerHTML = `
    <div class="stats-modal-summary-item">
      <div class="stats-modal-summary-label">รายรับ</div>
      <div class="stats-modal-summary-val inc">฿${income.toLocaleString('th-TH')}</div>
    </div>
    <div class="stats-modal-summary-item">
      <div class="stats-modal-summary-label">รายจ่าย</div>
      <div class="stats-modal-summary-val exp">฿${expense.toLocaleString('th-TH')}</div>
    </div>
    <div class="stats-modal-summary-item">
      <div class="stats-modal-summary-label">กำไร</div>
      <div class="stats-modal-summary-val ${profit >= 0 ? 'inc' : 'exp'}">${profit >= 0 ? '+' : ''}${baht(profit)}</div>
    </div>`;

  if (!records.length) {
    document.getElementById('statsModalList').innerHTML = statsEmpty('ไม่มีรายการในเดือนนี้');
  } else {
    document.getElementById('statsModalList').innerHTML = records.map(r => {
      const isIncome = r.type === 'income';
      const tag = r.fish_id ? (isIncome ? 'ขายปลา' : 'ซื้อปลา') : (isIncome ? 'รายรับอื่นๆ' : 'รายจ่าย');
      return `
        <div class="stats-modal-tx-row">
          <div class="stats-modal-tx-info">
            <div class="stats-modal-tx-name">${escapeHTML(r.name || '—')}</div>
            <div class="stats-modal-tx-sub">${tag} · ${_fmtTxDate(r.date)}</div>
          </div>
          <div class="stats-modal-tx-amt ${isIncome ? 'inc' : 'exp'}">${isIncome ? '+' : '-'}฿${(r.amount || 0).toLocaleString('th-TH')}</div>
        </div>`;
    }).join('');
  }

  document.getElementById('statsMonthModal').classList.add('open');
}

function closeMonthModal() {
  document.getElementById('statsMonthModal')?.classList.remove('open');
}

// ── สต็อก bar chart (ย่อ Top 5) ───────────────────
function renderStatsStockChart(fishData) {
  const el = document.getElementById('stats-stock-chart');
  if (!el) return;

  const items = [...fishData]
    .filter(f => !isCS(f))
    .sort((a, b) => (b.stock || 0) - (a.stock || 0))
    .slice(0, 5);

  if (!items.length) { el.innerHTML = statsEmpty('ไม่มีข้อมูลปลา'); return; }

  const max = Math.max(...items.map(f => f.stock || 0), 1);
  const COLOR = { ok: '#059669', low: '#d97706', out: '#dc2626' };

  el.innerHTML = items.map(f => {
    const pct   = Math.round(((f.stock || 0) / max) * 100);
    const cls   = f.stock === 0 ? 'out' : isLowStock(f.stock) ? 'low' : 'ok';
    const color = COLOR[cls];
    return `
      <div class="stats-bar-row">
        <div class="stats-bar-name" title="${escapeHTML(f.name)}">🐟 ${escapeHTML(f.name)}</div>
        <div class="stats-bar-track">
          <div class="stats-bar-fill" style="width:${Math.max(pct, 2)}%;background:${color};"></div>
        </div>
        <div class="stats-bar-num" style="color:${color}">${f.stock}</div>
      </div>`;
  }).join('');
}

// ── กระจายราคา ───────────────────────────────
function renderStatsPriceDist(fishData) {
  const el = document.getElementById('stats-price-dist');
  if (!el) return;

  const buckets = [
    { label: '< ฿100',        min: 0,    max: 100      },
    { label: '฿100–300',       min: 100,  max: 300      },
    { label: '฿300–500',       min: 300,  max: 500      },
    { label: '฿500–1,000',     min: 500,  max: 1000     },
    { label: '฿1,000–3,000',   min: 1000, max: 3000     },
    { label: '> ฿3,000',       min: 3000, max: Infinity },
  ];

  const counts = buckets.map(b => ({
    ...b,
    count: fishData.filter(f => f.priceMin >= b.min && f.priceMin < b.max).length
  }));

  const max = Math.max(...counts.map(b => b.count), 1);

  el.innerHTML = counts.map(b => `
    <div class="stats-bar-row">
      <div class="stats-bar-name">${b.label}</div>
      <div class="stats-bar-track">
        <div class="stats-bar-fill" style="width:${Math.round((b.count / max) * 100)}%;background:var(--royal-blue);opacity:${(0.4 + (b.count / max) * 0.6).toFixed(2)};"></div>
      </div>
      <div class="stats-bar-num">${b.count} ชนิด</div>
    </div>`).join('');
}

// ── Top ราคาแพง / ถูก (ย่อ Top 3) ─────────────────
function renderStatsTopFish(fishData) {
  const el = document.getElementById('stats-top-fish');
  if (!el) return;

  const saleable = fishData.filter(f => f.priceMin > 0);
  if (!saleable.length) { el.innerHTML = statsEmpty('ไม่มีข้อมูลราคา'); return; }

  const topExpensive = [...saleable].sort((a, b) => (b.priceMax || b.priceMin) - (a.priceMax || a.priceMin)).slice(0, 3);
  const topCheap     = [...saleable].sort((a, b) => a.priceMin - b.priceMin).slice(0, 3);

  const row = (f, rank) => `
    <div class="stats-top-row">
      <div class="stats-top-rank">${rank}</div>
      <div class="stats-top-info">
        <div class="stats-top-name">🐟 ${escapeHTML(f.name)}</div>
        <div class="stats-top-species">${escapeHTML(f.species || '—')}</div>
      </div>
      <div class="stats-top-price">฿${(f.priceMin || 0).toLocaleString('th-TH')}${f.priceMax ? '–฿' + f.priceMax.toLocaleString('th-TH') : ''}</div>
    </div>`;

  el.innerHTML = `
    <div class="stats-top-col">
      <div class="stats-top-title">💎 ราคาสูงสุด</div>
      ${topExpensive.map((f, i) => row(f, i + 1)).join('')}
    </div>
    <div class="stats-top-col">
      <div class="stats-top-title">🌱 ราคาเริ่มต้น</div>
      ${topCheap.map((f, i) => row(f, i + 1)).join('')}
    </div>`;
}

// ── สรุปยอดขาย (รายรับ) ต่อปลา 1 ตัว ในปีที่เลือก ────
function _revenueByFish(financeData, year) {
  const map = {}; // { fish_id: revenue }
  financeData.forEach(f => {
    if (f.type !== 'income' || !f.fish_id) return;
    if (!(f.date || '').startsWith(String(year))) return;
    map[f.fish_id] = (map[f.fish_id] || 0) + f.amount;
  });
  return map;
}

// ── วันที่ขายล่าสุดของปลาแต่ละตัว (ทุกปีรวมกัน ใช้เช็คของค้าง ไม่อิงปีที่เลือกบนกราฟ) ──
function _lastSaleDateByFish(financeData) {
  const map = {}; // { fish_id: 'YYYY-MM-DD' ล่าสุด }
  financeData.forEach(f => {
    if (f.type !== 'income' || !f.fish_id || !f.date) return;
    if (!map[f.fish_id] || f.date > map[f.fish_id]) map[f.fish_id] = f.date;
  });
  return map;
}

// ── ปลาขายดี (เรียงตามรายรับสะสมในปีที่เลือก) ────
function renderBestSellers(fishData, financeData, year) {
  const el = document.getElementById('stats-best-sellers');
  if (!el) return;

  const revenue = _revenueByFish(financeData, year);
  const ranked = fishData
    .map(f => ({ f, revenue: revenue[f.id] || 0 }))
    .filter(x => x.revenue > 0)
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 5);

  if (!ranked.length) { el.innerHTML = statsEmpty(`ยังไม่มีข้อมูลการขายในปี ${yearBE(year)}`); return; }

  el.innerHTML = ranked.map((x, i) => `
    <div class="stats-top-row">
      <div class="stats-top-rank">${i + 1}</div>
      <div class="stats-top-info">
        <div class="stats-top-name">🐟 ${escapeHTML(x.f.name)}</div>
        <div class="stats-top-species">${escapeHTML(x.f.species || '—')}</div>
      </div>
      <div class="stats-top-price">฿${x.revenue.toLocaleString('th-TH')}</div>
    </div>`).join('');
}

// ── แนะนำรีสต็อคก่อน: สต็อกน้อย + เคยขายดี = ควรรีบเติม ────
// คะแนนความสำคัญ = รายรับปีนี้ / (สต็อกที่เหลือ + 1) ยิ่งขายดีและสต็อกน้อย ยิ่งคะแนนสูง
function renderRestockSuggest(fishData, financeData, year) {
  const el = document.getElementById('stats-restock-suggest');
  if (!el) return;

  const revenue = _revenueByFish(financeData, year);
  const candidates = fishData
    .filter(f => isLowStock(f.stock) && (revenue[f.id] || 0) > 0)
    .map(f => ({ f, revenue: revenue[f.id] || 0, score: (revenue[f.id] || 0) / (f.stock + 1) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);

  if (!candidates.length) {
    el.innerHTML = statsEmpty('ยังไม่มีปลาที่ต้องรีบรีสต็อค 🎉');
    return;
  }

  el.innerHTML = candidates.map((x, i) => `
    <div class="stats-top-row">
      <div class="stats-top-rank">${i + 1}</div>
      <div class="stats-top-info">
        <div class="stats-top-name">🐟 ${escapeHTML(x.f.name)}</div>
        <div class="stats-top-species">เหลือ ${x.f.stock} ตัว · ขายได้ ฿${x.revenue.toLocaleString('th-TH')}</div>
      </div>
      <div class="stats-top-price" style="color:${x.f.stock === 0 ? '#dc2626' : '#d97706'}">${x.f.stock === 0 ? 'หมดแล้ว' : `เหลือ ${x.f.stock}`}</div>
    </div>`).join('');
}

// ── สต็อกค้าง (Dead Stock): มีสต็อกอยู่แต่ไม่ขยับมานาน = เงินทุนจมอยู่เฉยๆ ────
// ไม่อิงปีที่เลือกบนกราฟด้านบน เพราะเป็นภาพ ณ วันนี้เสมอ ไม่ใช่สรุปรายปี
const DEAD_STOCK_DAYS = 45; // ไม่ขยับเกินกี่วันถึงนับว่า "ค้าง" — ปรับได้ตามจริงของร้าน
function renderDeadStock(fishData, financeData) {
  const el = document.getElementById('stats-dead-stock');
  if (!el) return;

  const lastSale = _lastSaleDateByFish(financeData);
  const todayMs  = Date.now();
  const msPerDay = 86400000;

  const rows = fishData
    .filter(f => f.stock > 0)
    .map(f => {
      // อ้างอิงวันที่ขายล่าสุด ถ้าไม่เคยขายเลยใช้วันที่เพิ่มปลาเข้าระบบแทน
      const refDate = lastSale[f.id] || (f.createdAt ? f.createdAt.slice(0, 10) : null);
      const days = refDate ? Math.floor((todayMs - new Date(refDate + 'T00:00:00').getTime()) / msPerDay) : null;
      return { f, days, tiedUpValue: f.stock * (f.cost || 0) };
    })
    .filter(x => x.days === null || x.days >= DEAD_STOCK_DAYS)
    .sort((a, b) => (b.days ?? 9999) - (a.days ?? 9999))
    .slice(0, 8);

  if (!rows.length) {
    el.innerHTML = statsEmpty(`ไม่มีปลาที่ค้างสต็อกเกิน ${DEAD_STOCK_DAYS} วัน 🎉`);
    return;
  }

  el.innerHTML = rows.map(x => `
    <div class="stats-top-row">
      <div class="stats-top-info">
        <div class="stats-top-name">🐟 ${escapeHTML(x.f.name)}</div>
        <div class="stats-top-species">
          เหลือ ${x.f.stock} ตัว
          ${x.tiedUpValue > 0 ? ` · เงินจม ฿${x.tiedUpValue.toLocaleString('th-TH')}` : ''}
        </div>
      </div>
      <div class="stats-top-price" style="color:#dc2626;">${x.days === null ? 'ไม่ทราบวันที่' : `ค้าง ${x.days} วัน`}</div>
    </div>`).join('');
}

// ── ระดับความยาก ──────────────────────────────
function renderStatsLevelDist(fishData) {
  const el = document.getElementById('stats-level-dist');
  if (!el) return;

  const levels = [
    { key: 'มือใหม่',      color: '#059669', cls: 'easy'   },
    { key: 'ปานกลาง',      color: '#d97706', cls: 'medium' },
    { key: 'ผู้เชี่ยวชาญ', color: '#dc2626', cls: 'hard'   },
  ];

  const total = fishData.length || 1;

  el.innerHTML = levels.map(l => {
    const count = fishData.filter(f => f.level === l.key).length;
    const pct   = Math.round((count / total) * 100);
    return `
      <div class="stats-level-row">
        <span class="admin-level-badge ${l.cls}">${l.key}</span>
        <div class="stats-bar-track" style="flex:1">
          <div class="stats-bar-fill" style="width:${pct}%;background:${l.color};"></div>
        </div>
        <div class="stats-bar-num">${count} <span style="opacity:0.5;font-size:0.72rem;">(${pct}%)</span></div>
      </div>`;
  }).join('');
}

// ── private helpers ───────────────────────────
function isCS(f)         { return f.priceMin === 0 && f.stock === 0; }
function statsEmpty(msg) { return `<div class="admin-empty-state"><div class="admin-empty-icon">📊</div><div class="admin-empty-text">${msg}</div></div>`; }

// ── style ที่เพิ่มใหม่สำหรับ finance overview / mini grid / modal ──
function _injectStatsStyle() {
  if (document.getElementById('statsExtraStyle')) return;
  const style = document.createElement('style');
  style.id = 'statsExtraStyle';
  style.textContent = `
    .stats-chart-legend { display: flex; gap: 0.9rem; font-size: 0.75rem; color: var(--gray, #64748b); flex-shrink: 0; }
    .stats-legend-item { display: flex; align-items: center; gap: 5px; }
    .stats-legend-swatch { width: 14px; height: 0; border-top: 2.5px solid var(--royal-blue); display: inline-block; }
    .stats-legend-swatch.dash { border-top: 1.75px dashed #94a3b8; }
    .stats-fin-svg { width: 100%; height: auto; display: block; }
    .stats-chart-dot { cursor: pointer; }
    .stats-chart-dot:hover { r: 7; }

    .stats-month-list { display: flex; flex-direction: column; gap: 0.6rem; }
    .stats-month-row {
      display: flex; align-items: center; justify-content: space-between;
      padding: 0.75rem 0.9rem; border: 1px solid var(--border); border-radius: 12px;
      cursor: pointer; transition: 0.15s;
    }
    .stats-month-row:hover { border-color: var(--royal-blue); background: #f8faff; }
    .stats-month-name { font-size: 0.9rem; font-weight: 700; color: var(--black); }
    .stats-month-sub { font-size: 0.75rem; color: var(--gray); margin-top: 2px; }
    .stats-month-nums { text-align: right; }
    .stats-month-income {
      font-family: var(--font-number, 'Jost', sans-serif); font-weight: 700; font-size: 0.95rem; color: var(--black);
    }
    .stats-month-profit { font-size: 0.72rem; font-weight: 600; margin-top: 2px; }
    .stats-month-profit.pos { color: #059669; }
    .stats-month-profit.neg { color: #dc2626; }

    .stats-mini-title-row {
      font-family: var(--font-display); font-size: 0.95rem; font-weight: 700;
      color: var(--black); margin: 1.75rem 0 0.75rem; display: flex; align-items: center; gap: 0.4rem;
    }
    .stats-mini-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 1rem; }
    .stats-mini-grid-3 { grid-template-columns: repeat(2, 1fr); } /* มือถือ/แท็บเล็ต 2 คอลัมน์ก่อน */
    @media (min-width: 900px) {
      .stats-mini-grid-3 { grid-template-columns: repeat(3, 1fr); }
    }
    .stats-mini-card {
      background: white; border: 1px solid var(--border);
      border-radius: 14px; padding: 1.1rem;
    }
    .stats-section-title.small { font-size: 0.85rem; margin-bottom: 0.9rem; }

    .stats-modal-overlay {
      position: fixed; inset: 0; background: rgba(0,0,0,0.45);
      display: none; align-items: center; justify-content: center; z-index: 9999; padding: 1rem;
    }
    .stats-modal-overlay.open { display: flex; }
    .stats-modal-box {
      background: #fff; border-radius: 16px; padding: 1.5rem;
      width: 100%; max-width: 420px; max-height: 85vh; overflow-y: auto;
      box-shadow: 0 10px 30px rgba(0,0,0,0.2);
    }
    .stats-modal-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 1rem; }
    .stats-modal-title { font-family: var(--font-display); font-size: 1.15rem; font-weight: 700; color: var(--black); }
    .stats-modal-close {
      width: 32px; height: 32px; border-radius: 50%; border: 1px solid var(--border);
      background: #fff; cursor: pointer; display: flex; align-items: center; justify-content: center;
    }
    .stats-modal-close:hover { background: #f1f5f9; }
    .stats-modal-summary {
      display: grid; grid-template-columns: repeat(3, 1fr); gap: 0.5rem;
      background: #f8faff; border-radius: 12px; padding: 0.9rem; margin-bottom: 1rem;
    }
    .stats-modal-summary-item { text-align: center; }
    .stats-modal-summary-label { font-size: 0.7rem; color: var(--gray); margin-bottom: 2px; }
    .stats-modal-summary-val { font-family: var(--font-number, 'Jost', sans-serif); font-weight: 700; font-size: 0.95rem; }
    .stats-modal-summary-val.inc { color: #059669; }
    .stats-modal-summary-val.exp { color: #dc2626; }
    .stats-modal-list { display: flex; flex-direction: column; }
    .stats-modal-tx-row {
      display: flex; align-items: center; justify-content: space-between;
      padding: 0.7rem 0; border-bottom: 1px solid #f0f4ff;
    }
    .stats-modal-tx-row:last-child { border-bottom: none; }
    .stats-modal-tx-name { font-size: 0.85rem; font-weight: 600; color: var(--black); }
    .stats-modal-tx-sub { font-size: 0.7rem; color: var(--gray); margin-top: 2px; }
    .stats-modal-tx-amt { font-family: var(--font-number, 'Jost', sans-serif); font-weight: 700; font-size: 0.85rem; flex-shrink: 0; }
    .stats-modal-tx-amt.inc { color: #059669; }
    .stats-modal-tx-amt.exp { color: #dc2626; }

    /* ── Analytics Row (Spline Chart + Donut Pie Chart) ── */
    .stats-analytics-row {
      display: grid;
      grid-template-columns: 1.55fr 1fr;
      gap: 16px;
      margin-bottom: 1.25rem;
      align-items: stretch;
    }
    .stats-chart-card {
      background: white;
      border: 1px solid var(--border);
      border-radius: 16px;
      padding: 16px 18px;
      box-shadow: 0 1px 3px rgba(15,23,42,0.04);
      display: flex;
      flex-direction: column;
    }
    .stats-spline-card {
      min-height: 310px;
    }
    .stats-pie-card {
      min-height: 310px;
    }
    .stats-pie-toggle-wrap {
      display: flex;
      background: #f1f5f9;
      padding: 2px;
      border-radius: 20px;
      gap: 2px;
    }
    .stats-pie-toggle-btn {
      padding: 4px 12px;
      border-radius: 16px;
      border: none;
      background: transparent;
      font-size: 0.74rem;
      font-weight: 600;
      color: #64748b;
      cursor: pointer;
      font-family: var(--font-body);
      transition: all 0.15s ease;
    }
    .stats-pie-toggle-btn.active {
      background: var(--royal-blue, #1a3a8f);
      color: #ffffff;
      box-shadow: 0 2px 6px rgba(26,58,143,0.2);
    }
    .stats-pie-chart-inner {
      flex: 1;
      display: flex;
      align-items: center;
      justify-content: center;
      margin-top: 6px;
    }
    .pie-layout-wrap {
      display: flex;
      align-items: center;
      gap: 18px;
      width: 100%;
      justify-content: space-between;
    }
    .pie-svg-wrap {
      width: 155px;
      height: 155px;
      flex-shrink: 0;
      position: relative;
    }
    .pie-donut-svg {
      width: 100%;
      height: 100%;
    }
    .pie-center-title {
      font-size: 11px;
      fill: #64748b;
      font-weight: 600;
      letter-spacing: 0.01em;
    }
    .pie-center-val {
      font-size: 19px;
      fill: #0f172a;
      font-weight: 800;
      font-family: var(--font-display, sans-serif);
    }
    .pie-legend-wrap {
      flex: 1;
      display: flex;
      flex-direction: column;
      gap: 10px;
      min-width: 0;
    }
    .pie-legend-item {
      display: flex;
      flex-direction: column;
      gap: 2px;
      padding: 6px 10px;
      background: #f8fafc;
      border: 1px solid #f1f5f9;
      border-radius: 10px;
    }
    .pie-legend-head {
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .pie-legend-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      flex-shrink: 0;
    }
    .pie-legend-label {
      font-size: 0.76rem;
      font-weight: 600;
      color: #334155;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .pie-legend-meta {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      padding-left: 14px;
    }
    .pie-legend-val {
      font-size: 0.85rem;
      font-weight: 700;
      color: #0f172a;
      font-family: var(--font-number, 'Jost', sans-serif);
    }
    .pie-legend-pct {
      font-size: 0.72rem;
      font-weight: 700;
    }

    @media (max-width: 1080px) {
      .stats-analytics-row {
        grid-template-columns: 1fr;
      }
      .pie-layout-wrap {
        justify-content: center;
        gap: 24px;
      }
    }
    @media (max-width: 640px) {
      .stats-mini-grid { grid-template-columns: 1fr; }
      .stats-chart-card-head { gap: 6px; }
      .pie-layout-wrap {
        flex-direction: column;
        align-items: center;
        gap: 14px;
      }
      .pie-legend-wrap {
        width: 100%;
      }
    }
  `;
  document.head.appendChild(style);
}