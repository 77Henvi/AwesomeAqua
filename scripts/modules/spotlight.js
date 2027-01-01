/**
 * scripts/modules/spotlight.js
 * ตู้โชว์ "Curated Masterpieces": ปลาเด่นประจำสัปดาห์ และปลาตัวอื่นที่มีของให้กดสลับดู
 */
import { fishData } from './fishData.js';
import { buildModel, openFishDetail } from './fishModal.js';
import { escapeHTML as esc, MESSENGER_ICON, openMessenger } from '../shared/utils.js';
import { translations } from '../shared/i18n.js';
import { spotlightOrder } from '../shared/weeklyPick.js';

const SHOWN = 5;                                        // จำนวนปลาในแถวรูปเล็ก

export function initSpotlight() {
  const section = document.getElementById('bentoSpotlight');
  const photo = document.getElementById('spotPhoto');
  const info = document.getElementById('spotInfo');
  const row = document.getElementById('spotThumbs');
  if (!section || !photo || !info || !row) return;

  let list = [], chosen = null;
  const lang = () => (document.documentElement.lang === 'en' ? 'en' : 'th');
  const priceOf = (m) => m.price + (m.priceTo ? `–${m.priceTo.replace('฿', '')}` : '');

  /** โหลดรูปใหม่ให้เสร็จก่อนค่อยเฟดทับรูปเดิม จะได้ไม่เห็นช่องว่าง */
  async function showPhoto(m) {
    photo.setAttribute('aria-label', `${m.t.details}: ${m.name}`);
    if (photo.dataset.src === m.image) return;
    photo.dataset.src = m.image;
    const img = new Image();
    img.alt = '';
    img.src = m.image;
    await img.decode().catch(() => {});
    if (photo.dataset.src !== m.image) return;          // ลูกค้ากดตัวอื่นไปแล้วระหว่างโหลด
    const old = [...photo.querySelectorAll('img')];
    photo.append(img);
    img.getBoundingClientRect();                        // ให้เบราว์เซอร์เห็นสถานะเริ่มต้นก่อนเฟด
    img.classList.add('is-on');
    setTimeout(() => old.forEach(el => el.remove()), 600);
  }

  function show(f) {
    chosen = f.id;
    const m = buildModel(f, lang()), text = translations[lang()];
    const facts = [[m.t.size, m.size], [m.t.origin, m.originDisplay], [m.t.level, m.level], [m.t.stock, m.stockText]].filter(([, v]) => v);
    const second = m.isEn ? m.species : f.name_en;
    info.innerHTML = `
      <p class="spot-label">${esc(f === list[0] ? text.bentoRibbon : text.spotReady)}</p>
      <h3 class="spot-name">${esc(m.name)}</h3>
      ${second ? `<p class="spot-second">${esc(second)}</p>` : ''}
      ${m.desc ? `<p class="spot-desc">${esc(m.desc)}</p>` : ''}
      <dl class="spot-facts">${facts.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
      <div class="spot-buy">
        <span class="spot-price">${esc(priceOf(m))}</span>
        <button type="button" class="btn-messenger bento-btn-order">${MESSENGER_ICON(18)} <span>${esc(text.bentoOrderBtn)}</span></button>
      </div>`;
    info.querySelector('.bento-btn-order').addEventListener('click', () => openMessenger(f.id));
    for (const el of row.children) el.setAttribute('aria-pressed', String(el.dataset.id === String(f.id)));
    showPhoto(m);
  }

  function build() {
    list = spotlightOrder(fishData, Date.now()).slice(0, SHOWN);
    section.hidden = list.length === 0;                 // ไม่มีปลาพร้อมส่งเลย หรือโหลดรายการไม่สำเร็จ
    if (!list.length) return;
    row.hidden = list.length < 2;
    row.replaceChildren(...list.map(f => {
      const m = buildModel(f, lang()), el = document.createElement('button');
      el.type = 'button';
      el.className = 'spot-thumb';
      el.dataset.id = f.id;
      el.innerHTML = `<img src="${esc(m.image)}" alt="" loading="lazy" decoding="async"><span><b>${esc(m.name)}</b>${esc(priceOf(m))}</span>`;
      el.addEventListener('click', () => {
        show(f);
        // มือถือ: ถ้ารูปใหญ่เลยขอบบนไปแล้ว เลื่อนกลับมาให้เห็นตัวที่เลือก
        const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        photo.scrollIntoView({ block: 'nearest', behavior: calm ? 'auto' : 'smooth' });
      });
      return el;
    }));
    show(list.find(f => f.id === chosen) || list[0]);
  }

  photo.addEventListener('click', () => { if (chosen !== null) openFishDetail(chosen); });
  window.addEventListener('fishDataLoaded', build);
  window.addEventListener('languageChanged', () => { if (list.length) build(); });
}
