import { supabase }  from '../../supabase.js';
import { escapeHTML } from '../shared/utils.js';
import { notify, once } from '../shared/adminUtils.js';

let _ads = [];

export function initAds() {
  loadAdsAdmin();
}

// ── โหลดรายการ ads ทั้งหมด ──
async function loadAdsAdmin() {
  const { data, error } = await supabase
    .from('ads')
    .select('*')
    .order('created_at', { ascending: false });

  const el = document.getElementById('ads-list');
  if (!el) return;

  if (error) { el.innerHTML = '<p style="color:red">โหลดไม่ได้: ' + escapeHTML(error.message) + '</p>'; return; }
  _ads = data;
  if (!data.length) {
    el.innerHTML = '<div class="admin-empty-state"><div class="admin-empty-icon">📢</div><div class="admin-empty-text">ยังไม่มีโฆษณา</div></div>';
    return;
  }

  el.innerHTML = data.map(ad => `
    <div class="ads-item" id="ad-${ad.id}">
      <div class="ads-item-img">
        ${ad.image_url
          ? `<img src="${escapeHTML(ad.image_url)}" alt="${escapeHTML(ad.title)}">`
          : `<div class="ads-no-img">📢</div>`}
      </div>
      <div class="ads-item-info">
        <div class="ads-item-title">${escapeHTML(ad.title || '(ไม่มีชื่อ)')}</div>
        <div class="ads-item-sub">${ad.link_url ? '🔗 ' + escapeHTML(ad.link_url) : 'ไม่มีลิงก์'}</div>
      </div>
      <div class="ads-item-actions">
        <label class="ads-toggle" title="${ad.active ? 'เปิดอยู่' : 'ปิดอยู่'}">
          <input type="checkbox" ${ad.active ? 'checked' : ''}
            onchange="toggleAd('${ad.id}', this.checked)">
          <span class="ads-toggle-slider"></span>
        </label>
        <button class="action-btn action-delete" onclick="deleteAd('${ad.id}')">
          <i class="ph ph-trash"></i>
        </button>
      </div>
    </div>`).join('');
}

// ── บันทึก ad ใหม่ ──
const saveAd = () => once('ad', async () => {
  const title    = document.getElementById('adTitle').value.trim();
  const linkUrl  = document.getElementById('adLink').value.trim();
  const file     = document.getElementById('adImageFile').files[0];

  if (!file && !title) { notify('warn', 'กรุณาใส่ชื่อหรือรูปภาพ'); return; }
  if (linkUrl && !/^https?:\/\//i.test(linkUrl)) { notify('warn', 'ลิงก์ต้องขึ้นต้นด้วย https://'); return; }

  let imageUrl  = null;
  let imagePath = null;

  if (file) {
    const ext      = file.name.split('.').pop();
    imagePath      = `ad_${Date.now()}.${ext}`;
    const { error: upErr } = await supabase.storage
      .from('ads')
      .upload(imagePath, file, { contentType: file.type, upsert: false });

    if (upErr) { notify('err', 'อัปโหลดรูปไม่ได้: ' + upErr.message); return; }

    const { data: urlData } = supabase.storage.from('ads').getPublicUrl(imagePath);
    imageUrl = urlData.publicUrl;
  }

  const { error } = await supabase.from('ads').insert({
    title, link_url: linkUrl || null,
    image_url: imageUrl, image_path: imagePath,
    active: true
  });

  if (error) { notify('err', 'บันทึกไม่ได้: ' + error.message); return; }

  notify('ok', 'เพิ่มโฆษณาเรียบร้อย');
  document.getElementById('adTitle').value    = '';
  document.getElementById('adLink').value     = '';
  document.getElementById('adImageFile').value = '';
  document.getElementById('adImgPreview').style.display = 'none';
  loadAdsAdmin();
}, 'adSaveBtn');

// ── toggle เปิด/ปิด ──
async function toggleAd(id, active) {
  const { error } = await supabase.from('ads').update({ active }).eq('id', id);
  if (error) {
    notify('err', 'อัปเดตไม่ได้');
    loadAdsAdmin(); // ให้สวิตช์กลับไปตรงกับข้อมูลจริง
    return;
  }
  notify('ok', active ? 'เปิดโฆษณาแล้ว' : 'ปิดโฆษณาแล้ว');
}

// ── ลบ ──
async function deleteAd(id) {
  if (!confirm('ลบโฆษณานี้?')) return;

  const { error } = await supabase.from('ads').delete().eq('id', id);
  if (error) { notify('err', 'ลบไม่ได้'); return; }

  // ลบรูปหลังลบแถวสำเร็จ ไม่งั้นลบแถวพลาดแล้วโฆษณาจะเหลือแต่รูปเสีย
  const imagePath = _ads.find(ad => String(ad.id) === id)?.image_path;
  if (imagePath) await supabase.storage.from('ads').remove([imagePath]);

  notify('ok', 'ลบโฆษณาแล้ว');
  loadAdsAdmin();
}

// ── preview รูป ──
function previewAdImg(input) {
  const prev = document.getElementById('adImgPreview');
  if (!input.files[0]) { prev.style.display = 'none'; return; }
  prev.src = URL.createObjectURL(input.files[0]);
  prev.style.display = 'block';
}

window.saveAd       = saveAd;
window.deleteAd     = deleteAd;
window.toggleAd     = toggleAd;
window.previewAdImg = previewAdImg;
