// api/_shared/adminAuth.js
// ตรวจว่าใครเรียก endpoint นี้: ต้องล็อกอินจริง และมีชื่ออยู่ในตาราง admins
// (ล็อกอินได้อย่างเดียวไม่พอ เพราะคนนอกอาจสมัครบัญชีเองได้)

const {
  SUPABASE_URL: DB_URL,
  SUPABASE_ANON_KEY: DB_ANON_KEY,
  SUPABASE_SERVICE_ROLE_KEY: DB_KEY,
} = process.env;

// คืนแถวจากตาราง admins หรือ null ถ้าไม่ใช่แอดมิน
async function getCallerAdmin(req) {
  const auth  = req.headers.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : null;
  if (!token) return null;

  const userRes = await fetch(`${DB_URL}/auth/v1/user`, {
    headers: { apikey: DB_ANON_KEY || DB_KEY, Authorization: `Bearer ${token}` },
  });
  if (!userRes.ok) return null;
  const user = await userRes.json();

  const adminRes = await fetch(`${DB_URL}/rest/v1/admins?user_id=eq.${user.id}&select=*`, {
    headers: { apikey: DB_KEY, Authorization: `Bearer ${DB_KEY}` },
  });
  if (!adminRes.ok) return null;
  const rows = await adminRes.json();
  return rows[0] || null;
}

module.exports = { getCallerAdmin };
