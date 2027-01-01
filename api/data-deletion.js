// api/data-deletion.js
// Meta "Data Deletion Request Callback URL" — เอาไปกรอกในหน้า
// Meta App Dashboard → การตั้งค่าแอพ → ขั้นสูง → "อนุญาต URL การเรียกกลับ" (Data Deletion Callback URL)
//
// ⚠️ user_id ที่ Meta ส่งมาเป็น app-scoped ID คนละแบบกับ PSID ที่เราเก็บ จึงมักหาข้อมูลไม่เจอ
// ช่องทางลบที่ได้ผลจริงคือคำสั่ง "ลบข้อมูลฉัน" ในแชท — ใน Meta ให้ใช้ "URL คำแนะนำการลบข้อมูล"
// ชี้ไปที่ privacy.html แทน callback นี้ (หน้า data-deletion-status.html บอกลูกค้าตามนี้ด้วย)
//
// เวลาลูกค้ากด "ลบข้อมูล/แอปนี้" จากฝั่ง Facebook Settings ของเขาเอง Meta จะ POST มาที่ URL นี้
// พร้อมฟิลด์ signed_request (base64url(signature).base64url(payload) เซ็นด้วย App Secret)
//
// เอกสารทางการของ Meta: ต้องตอบกลับเป็น JSON แบบนี้เสมอ (แม้ user_id จะไม่ตรงกับระบบเราก็ตาม)
//   { "url": "<ลิงก์เช็คสถานะการลบ>", "confirmation_code": "<รหัสอ้างอิง>" }

const { parseSignedRequest } = require('./_shared/signedRequest.js');
const { notifyError } = require('./_shared/errorNotify.js');
const { deleteCustomerData } = require('./_shared/customerData.js');

const {
  MESSENGER_APP_SECRET: APP_SECRET, // ตัวเดียวกับที่ใช้ verify webhook ปกติ
} = process.env;

const SITE = 'https://awesome-aqua.vercel.app';

// ── อ่าน raw body (Meta ส่งมาแบบ application/x-www-form-urlencoded: signed_request=xxx) ──
function getRawBody(req) {
  return new Promise((resolve, reject) => {
    let chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

module.exports.config = { api: { bodyParser: false } };

module.exports = async (req, res) => {
  if (req.method !== 'POST') {
    res.status(405).send('Method Not Allowed');
    return;
  }

  const rawBody = await getRawBody(req);
  const params  = new URLSearchParams(rawBody);
  const signedRequest = params.get('signed_request');

  const payload = parseSignedRequest(signedRequest, APP_SECRET);
  if (!payload || !payload.user_id) {
    res.status(400).json({ error: 'Invalid signed_request' });
    return;
  }

  const userId = payload.user_id;
  const confirmationCode = `del_${userId.slice(0, 8)}_${Date.now()}`;

  // ยังต้องตอบ Meta ตามฟอร์แมตที่กำหนดเสมอ แม้การลบข้อมูลจะพังบางส่วน — แค่แจ้งแอดมินให้ไปเช็คมือ
  const failed = await deleteCustomerData(userId);
  if (failed.length) await notifyError('data-deletion', `ลบข้อมูลลูกค้าไม่ครบ: ${failed.join(', ')}`);

  // Meta ต้องการ JSON รูปแบบนี้เป๊ะๆ — url ให้ลูกค้าเช็คสถานะได้เอง
  res.status(200).json({
    url: `${SITE}/data-deletion-status.html?code=${confirmationCode}`,
    confirmation_code: confirmationCode,
  });
};
