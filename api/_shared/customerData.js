// api/_shared/customerData.js
// ลบข้อมูลส่วนตัวของลูกค้า 1 คน ใช้ร่วมกันโดยคำสั่ง "ลบข้อมูลฉัน" ในแชท (messenger-webhook.js)
// และ callback ของ Meta (data-deletion.js) เพื่อให้ทั้งสองทางลบตารางชุดเดียวกันเสมอ
//
// ถ้าเพิ่มตารางใหม่ที่ผูกกับ PSID ต้องเพิ่มที่นี่ และอัปเดต privacy.html ด้วย

const { SUPABASE_URL: DB_URL, SUPABASE_SERVICE_ROLE_KEY: DB_KEY } = process.env;
const DB_HEADS = { apikey: DB_KEY, Authorization: `Bearer ${DB_KEY}` };

// คืนข้อความ error ถ้าไม่สำเร็จ หรือ null ถ้าสำเร็จ (ไม่ throw เพื่อให้ตารางอื่นลบต่อได้)
async function run(table, query, options) {
  try {
    const res = await fetch(`${DB_URL}/rest/v1/${table}?${query}`, {
      ...options,
      headers: { ...DB_HEADS, 'Content-Type': 'application/json' },
    });
    return res.ok ? null : `${table}: HTTP ${res.status}`;
  } catch (err) {
    return `${table}: ${err?.message || err}`;
  }
}

async function eraseShipments(id) {
  try {
    const res = await fetch(`${DB_URL}/rest/v1/orders?psid=eq.${id}&select=id`, { headers: DB_HEADS });
    if (!res.ok) return `orders: HTTP ${res.status}`;
    const orderIds = (await res.json()).map((o) => o.id);
    if (!orderIds.length) return null;
    return run('shipments', `order_id=in.(${orderIds.join(',')})`, {
      method: 'PATCH',
      body: JSON.stringify({ customer_name: 'ลบข้อมูลแล้ว', recipient_phone: null, recipient_address: null, tracking_number: null }),
    });
  } catch (err) {
    return `orders: ${err?.message || err}`;
  }
}

// ออเดอร์เก็บยอดไว้ทำบัญชี แต่ตัดทั้ง psid และ customer_id ออก
// ต้องตัดก่อนลบ customers เพราะ orders.customer_id อ้างถึงแถวนั้นอยู่ ถ้าตัดไม่สำเร็จจะไม่ลบ customers ต่อ
async function deleteProfile(id) {
  // พัสดุผูกกับลูกค้าผ่านออเดอร์ ต้องลบชื่อ เบอร์ ที่อยู่ก่อนตัด psid ไม่งั้นจะหาไม่เจออีก
  const shipmentError = await eraseShipments(id);
  if (shipmentError) return shipmentError;

  const unlinkError = await run('orders', `psid=eq.${id}`, {
    method: 'PATCH',
    body: JSON.stringify({ psid: null, customer_id: null }),
  });
  if (unlinkError) return unlinkError;
  return run('customers', `psid=eq.${id}`, { method: 'DELETE' });
}

// คืนรายการที่ลบไม่สำเร็จ (array ว่าง = ลบครบทุกตาราง)
async function deleteCustomerData(psid) {
  if (!DB_URL || !DB_KEY) return ['ไม่ได้ตั้งค่า SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY'];
  if (!psid) return ['ไม่มีรหัสผู้ใช้'];

  const id = encodeURIComponent(psid);
  const results = await Promise.all([
    run('messenger_sessions', `user_id=eq.${id}`, { method: 'DELETE' }),
    run('restock_alerts', `psid=eq.${id}`, { method: 'DELETE' }),
    deleteProfile(id),
  ]);
  return results.filter(Boolean);
}

module.exports = { deleteCustomerData };
