// scripts/modules/adminUsers.js
// หน้า "จัดการแอดมิน" — เรียก api/manage-admins.js (ต้อง login แอดมินอยู่แล้วเสมอ)
import { supabase }  from '../../supabase.js';
import { escapeHTML } from '../shared/utils.js';
import { notify, once } from '../shared/adminUtils.js';

let _admins = [];

async function _authHeader() {
  const { data: { session } } = await supabase.auth.getSession();
  return session ? { Authorization: `Bearer ${session.access_token}` } : {};
}

export async function renderAdminUsers() {
  const el = document.getElementById('admin-users-list');
  if (!el) return;

  el.innerHTML = `<div class="admin-empty-state"><div class="admin-empty-icon">⏳</div><div class="admin-empty-text">กำลังโหลด...</div></div>`;

  const { data: { session } } = await supabase.auth.getSession();
  const myId = session?.user?.id;

  let res, body;
  try {
    res  = await fetch('/api/manage-admins', { headers: await _authHeader() });
    body = await res.json();
  } catch (err) {
    console.error(err);
  }

  if (!res?.ok || !body) {
    el.innerHTML = `<div class="admin-empty-state"><div class="admin-empty-icon">⚠️</div><div class="admin-empty-text">${escapeHTML(body?.error || 'โหลดรายชื่อแอดมินไม่สำเร็จ เช็คอินเทอร์เน็ตแล้วเปิดหน้านี้ใหม่')}</div></div>`;
    return;
  }
  _admins = body.admins;

  const isOwner = body.admins.find(a => a.user_id === myId)?.role === 'owner';
  const addForm = document.getElementById('admin-users-add-form');
  if (addForm) addForm.style.display = isOwner ? 'block' : 'none';

  el.innerHTML = body.admins.map(a => `
    <div style="display:flex;align-items:center;justify-content:space-between;padding:12px;background:white;border:1px solid var(--border);border-radius:10px;margin-bottom:8px;">
      <div>
        <div style="font-weight:600;">${escapeHTML(a.email)}</div>
        <div style="font-size:0.78rem;color:var(--gray);">${a.role === 'owner' ? '👑 เจ้าของร้าน' : '👤 พนักงาน'}${a.user_id === myId ? ' (คุณ)' : ''}</div>
      </div>
      ${isOwner && a.user_id !== myId
        ? `<button onclick="removeAdminUser('${a.user_id}')" style="background:none;border:none;color:#dc2626;cursor:pointer;font-size:1.2rem;"><i class="ph ph-trash"></i></button>`
        : ''
      }
    </div>
  `).join('');
}

export const addAdminUser = () => once('admin-add', async () => {
  const email    = document.getElementById('newAdminEmail').value.trim();
  const password = document.getElementById('newAdminPassword').value;
  const role     = document.getElementById('newAdminRole').value;

  if (!email || !password) {
    notify('warn', 'กรุณากรอกอีเมลและรหัสผ่าน');
    return;
  }

  const res = await fetch('/api/manage-admins', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(await _authHeader()) },
    body: JSON.stringify({ email, password, role }),
  });
  const body = await res.json();

  if (!res.ok) {
    notify('err', body.error || 'เพิ่มแอดมินไม่สำเร็จ');
    return;
  }

  notify('ok', `เพิ่ม ${email} เป็นแอดมินแล้ว`);
  document.getElementById('newAdminEmail').value = '';
  document.getElementById('newAdminPassword').value = '';
  renderAdminUsers();
}, 'btnAddAdmin');

export const removeAdminUser = (userId) => once(`admin-del-${userId}`, async () => {
  const email = _admins.find(a => a.user_id === userId)?.email;
  if (!confirm(`ต้องการเอา "${email}" ออกจากระบบแอดมินไหม? (บัญชี login เดิมจะเข้าหลังบ้านไม่ได้อีก)`)) return;

  const res = await fetch('/api/manage-admins', {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json', ...(await _authHeader()) },
    body: JSON.stringify({ user_id: userId }),
  });
  const body = await res.json();

  if (!res.ok) {
    notify('err', body.error || 'ลบไม่สำเร็จ');
    return;
  }

  notify('ok', 'เอาออกจากระบบแอดมินแล้ว');
  renderAdminUsers();
});