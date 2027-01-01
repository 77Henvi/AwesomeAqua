import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createRequire } from 'node:module';
import { Readable } from 'node:stream';

// handler อ่าน env ตอน require จึงต้องตั้งก่อน (ค่าปลอมทั้งหมด ไม่ต่อเน็ตจริง)
process.env.SUPABASE_URL = 'https://db.test';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-key';
process.env.MESSENGER_PAGE_TOKEN = 'test-token';
process.env.MESSENGER_APP_SECRET = 'test-secret';
delete process.env.DISCORD_ERROR_WEBHOOK_URL;
delete process.env.LINE_NOTIFY_TOKEN;

const require = createRequire(import.meta.url);
const webhook = require('../api/messenger-webhook.js');
const dataDeletion = require('../api/data-deletion.js');

const PSID = 'u1';
const sign = (data, encoding) => createHmac('sha256', 'test-secret').update(data).digest(encoding);

// ฐานข้อมูลจำลอง: orders อ้างถึง customers แบบมี foreign key เหมือนของจริง
function fakeDb() {
  return {
    messenger_sessions: [{ user_id: PSID }, { user_id: 'other' }],
    restock_alerts: [{ psid: PSID }, { psid: 'other' }],
    customers: [{ id: 'c1', psid: PSID, name: 'ลูกค้า หนึ่ง' }, { id: 'c2', psid: 'other', name: 'คนอื่น' }],
    orders: [
      { id: 'o1', psid: PSID, customer_id: 'c1', total_amount: 500 },
      { id: 'o2', psid: 'other', customer_id: 'c2', total_amount: 900 },
    ],
    shipments: [
      { id: 's1', order_id: 'o1', customer_name: 'ลูกค้า หนึ่ง', recipient_phone: '081', recipient_address: 'บ้านหนึ่ง', tracking_number: 'T1' },
      { id: 's2', order_id: 'o2', customer_name: 'คนอื่น', recipient_phone: '082', recipient_address: 'บ้านสอง', tracking_number: 'T2' },
    ],
  };
}

function query(db, url, { method = 'GET', body }) {
  const { pathname, searchParams } = new URL(url);
  const table = pathname.split('/').pop();
  const column = { messenger_sessions: 'user_id', shipments: 'order_id' }[table] || 'psid';
  const values = searchParams.get(column)?.replace(/^eq\.|^in\.\(|\)$/g, '').split(',');
  const hit = (row) => values.includes(row[column]);
  if (method === 'GET') return new Response(JSON.stringify(db[table]?.filter(hit) ?? []));
  if (method === 'PATCH') db[table].filter(hit).forEach((row) => Object.assign(row, JSON.parse(body)));
  if (method === 'DELETE') {
    const linked = table === 'customers' &&
      db.customers.filter(hit).some((c) => db.orders.some((o) => o.customer_id === c.id));
    if (linked) return new Response('{}', { status: 409 });
    db[table] = db[table].filter((row) => !hit(row));
  }
  return new Response(null, { status: 204 });
}

async function call(handler, raw, headers, db, brokenTable) {
  const sent = [];
  const errors = [];
  const original = { fetch: globalThis.fetch, error: console.error };
  globalThis.fetch = async (url, opts = {}) => {
    if (String(url).includes('graph.facebook.com')) {
      sent.push(JSON.parse(opts.body).message.text);
      return new Response('{}');
    }
    if (brokenTable && String(url).includes(`/${brokenTable}?`)) return new Response('{}', { status: 500 });
    return query(db, String(url), opts);
  };
  console.error = (...args) => errors.push(args.join(' '));
  try {
    const req = Readable.from([Buffer.from(raw)]);
    req.method = 'POST';
    req.headers = headers;
    const res = {
      status(code) { this.code = code; return this; },
      json(data) { this.data = data; return this; },
      send(data) { this.data = data; return this; },
    };
    await handler(req, res);
    return { res, sent, errors };
  } finally {
    globalThis.fetch = original.fetch;
    console.error = original.error;
  }
}

function chatDelete(db, brokenTable) {
  const raw = JSON.stringify({
    entry: [{ messaging: [{ sender: { id: PSID }, message: { text: 'ลบข้อมูลฉัน' } }] }],
  });
  return call(webhook, raw, { 'x-hub-signature-256': `sha256=${sign(raw, 'hex')}` }, db, brokenTable);
}

function metaCallback(db, brokenTable) {
  const payload = Buffer.from(JSON.stringify({ algorithm: 'HMAC-SHA256', user_id: PSID })).toString('base64url');
  const raw = new URLSearchParams({ signed_request: `${sign(payload, 'base64url')}.${payload}` }).toString();
  return call(dataDeletion, raw, {}, db, brokenTable);
}

function assertErased(db) {
  assert.deepEqual(db.messenger_sessions, [{ user_id: 'other' }]);
  assert.deepEqual(db.restock_alerts, [{ psid: 'other' }]);
  assert.deepEqual(db.customers.map((c) => c.psid), ['other']);
  assert.deepEqual(db.orders[0], { id: 'o1', psid: null, customer_id: null, total_amount: 500 });
  assert.deepEqual(db.orders[1], { id: 'o2', psid: 'other', customer_id: 'c2', total_amount: 900 });
  assert.deepEqual(db.shipments[0], { id: 's1', order_id: 'o1', customer_name: 'ลบข้อมูลแล้ว', recipient_phone: null, recipient_address: null, tracking_number: null });
  assert.equal(db.shipments[1].recipient_phone, '082');
}

test('ลบข้อมูลฉัน: ลบชื่อลูกค้าด้วย เก็บยอดออเดอร์ และไม่แตะข้อมูลคนอื่น', async () => {
  const db = fakeDb();
  const { sent, errors, res } = await chatDelete(db);
  assertErased(db);
  assert.equal(sent.length, 1);
  assert.match(sent[0], /เรียบร้อย/);
  assert.equal(errors.length, 0);
  assert.equal(res.code, 200);
});

for (const table of ['messenger_sessions', 'restock_alerts', 'orders', 'shipments', 'customers']) {
  test(`ลบข้อมูลฉัน: ถ้า ${table} ลบไม่ได้ ต้องไม่บอกว่าเรียบร้อย และแจ้งแอดมิน`, async () => {
    const { sent, errors, res } = await chatDelete(fakeDb(), table);
    assert.equal(sent.length, 1);
    assert.match(sent[0], /ไม่ครบ/);
    assert.doesNotMatch(sent[0], /เรียบร้อย/);
    assert.equal(errors.length, 1);
    assert.ok(errors[0].includes(table));
    assert.ok(!errors[0].includes(PSID)); // ห้ามส่งรหัสลูกค้าเข้า log
    assert.equal(res.code, 200);
  });
}

test('ลบข้อมูลฉัน: ถ้าตัดออเดอร์ไม่ได้ ต้องยังไม่ลบ customers', async () => {
  const db = fakeDb();
  await chatDelete(db, 'orders');
  assert.equal(db.customers.length, 2);
  assert.equal(db.orders.length, 2);
});

test('callback ของ Meta: ลบตารางชุดเดียวกัน และตอบตามฟอร์แมตที่กำหนด', async () => {
  const db = fakeDb();
  const { res, errors } = await metaCallback(db);
  assertErased(db);
  assert.equal(res.code, 200);
  assert.ok(res.data.confirmation_code);
  assert.ok(res.data.url.endsWith(res.data.confirmation_code));
  assert.equal(errors.length, 0);
});

test('callback ของ Meta: ลบไม่ครบก็ยังตอบ Meta แต่ต้องแจ้งแอดมิน', async () => {
  const { res, errors } = await metaCallback(fakeDb(), 'customers');
  assert.equal(res.code, 200);
  assert.equal(errors.length, 1);
});
