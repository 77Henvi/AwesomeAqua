// api/notify-restock.js
// เรียกจากฝั่ง admin (scripts/modules/restock.js, scripts/modules/fishForm.js) หลังอัปเดตสต็อกปลา
// จาก 0 -> มากกว่า 0 สำเร็จ — ดึงรายชื่อลูกค้าที่กด "แจ้งเตือน" ไว้ ส่งข้อความแจ้งทุกคน แล้วลบ
// เฉพาะรายการที่ Facebook รับข้อความแล้ว (กันส่งซ้ำ) ส่วนที่ส่งไม่ถึงเก็บไว้และแจ้งแอดมิน
//
// Body: { fish_id: string }
// Header: Authorization: Bearer <token ของแอดมินที่ล็อกอินอยู่>

const { notifyError } = require('./_shared/errorNotify.js');
const { getCallerAdmin } = require('./_shared/adminAuth.js');

const {
  MESSENGER_PAGE_TOKEN: TOKEN,
  SUPABASE_URL:              DB_URL,
  SUPABASE_SERVICE_ROLE_KEY: DB_KEY,
} = process.env;

const GRAPH_API = 'https://graph.facebook.com/v21.0/me/messages';
const DB_HEADS  = { apikey: DB_KEY, Authorization: `Bearer ${DB_KEY}` };

async function getJson(req) {
  return new Promise((resolve, reject) => {
    let chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); }
      catch (e) { reject(e); }
    });
    req.on('error', reject);
  });
}

const sendText = (psid, text) =>
  fetch(`${GRAPH_API}?access_token=${TOKEN}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ recipient: { id: psid }, message: { text } }),
  });

module.exports.config = { api: { bodyParser: false } };

module.exports = async (req, res) => {
  if (req.method !== 'POST') { res.status(405).json({ error: 'Method Not Allowed' }); return; }
  if (!DB_URL || !DB_KEY) { res.status(500).json({ error: 'Missing Supabase config' }); return; }

  if (!(await getCallerAdmin(req).catch(() => null))) {
    res.status(401).json({ error: 'Unauthorized — ต้อง login แอดมินก่อน' });
    return;
  }

  let body;
  try {
    body = await getJson(req);
  } catch {
    res.status(400).json({ error: 'Bad Request' });
    return;
  }

  if (!body?.fish_id) { res.status(400).json({ error: 'fish_id is required' }); return; }
  const fishId = encodeURIComponent(body.fish_id);

  try {
    const fishRes = await fetch(`${DB_URL}/rest/v1/fish?id=eq.${fishId}&limit=1`, { headers: DB_HEADS });
    const fishArr = await fishRes.json();
    const fish = fishArr[0];

    if (!fish || fish.stock <= 0) {
      res.status(200).json({ notified: 0, reason: 'fish not found or still out of stock' });
      return;
    }

    const alertsRes = await fetch(`${DB_URL}/rest/v1/restock_alerts?fish_id=eq.${fishId}`, { headers: DB_HEADS });
    if (!alertsRes.ok) {
      throw new Error(`อ่านตาราง restock_alerts ไม่สำเร็จ: HTTP ${alertsRes.status} ${await alertsRes.text().catch(() => '')}`);
    }
    const alerts = await alertsRes.json();

    if (!alerts.length) {
      res.status(200).json({ notified: 0 });
      return;
    }

    // psid บางคนอาจ block บอท หรือเลย 24 ชม. หลังทักล่าสุดไปแล้ว (Facebook จะปฏิเสธ) — ไม่ให้กระทบคนอื่น
    const results = await Promise.all(
      alerts.map((a) =>
        sendText(a.psid, `🎉 ข่าวดี! "${fish.name_th}" กลับมามีสต็อกแล้วครับ (${fish.stock} ตัว)\n\nพิมพ์คุยกับบอทเพื่อสั่งซื้อได้เลยครับ 🐟`)
          .then((r) => r.ok, () => false)
      )
    );
    const sent   = alerts.filter((_, i) => results[i]);
    const failed = alerts.length - sent.length;

    // ลบเฉพาะรายการที่ส่งถึงแล้ว กันแจ้งซ้ำรอบหน้า
    if (sent.length) {
      const ids = sent.map((a) => a.id).join(',');
      const delRes = await fetch(`${DB_URL}/rest/v1/restock_alerts?id=in.(${ids})`, {
        method: 'DELETE',
        headers: DB_HEADS,
      }).catch(() => null);
      if (!delRes?.ok) {
        await notifyError('notify-restock', `ส่งแจ้งเตือน "${fish.name_th}" แล้ว ${sent.length} คน แต่ลบรายการออกจาก restock_alerts ไม่ได้ รอบหน้าอาจแจ้งซ้ำ`);
      }
    }

    if (failed) {
      await notifyError('notify-restock', `"${fish.name_th}" มีของแล้ว แต่ส่งแจ้งเตือนไม่ถึงลูกค้า ${failed} คน (อาจเกิน 24 ชม. หรือ block บอท) รายชื่อยังอยู่ในตาราง restock_alerts`);
    }

    res.status(200).json({ notified: sent.length, failed });
  } catch (err) {
    await notifyError('notify-restock', err);
    res.status(500).json({ error: 'Internal error, admin has been notified' });
  }
};
