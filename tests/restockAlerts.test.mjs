import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { Readable } from 'node:stream';

// handler อ่าน env ตอน require จึงต้องตั้งก่อน (ค่าปลอมทั้งหมด ไม่ต่อเน็ตจริง)
process.env.SUPABASE_URL = 'https://db.test';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-key';
process.env.MESSENGER_PAGE_TOKEN = 'test-token';
delete process.env.MESSENGER_APP_SECRET;
delete process.env.MESSENGER_OWNER_PSID;
delete process.env.DISCORD_ERROR_WEBHOOK_URL;
delete process.env.LINE_NOTIFY_TOKEN;

const require = createRequire(import.meta.url);
const webhook = require('../api/messenger-webhook.js');
const notifyRestock = require('../api/notify-restock.js');

const json = (data, status = 200) => new Response(JSON.stringify(data), { status });
const missingTable = () => json({ code: 'PGRST205', message: 'Could not find the table' }, 404);

// เรียก handler โดยแทน fetch ด้วย route ปลอม แล้วคืนสิ่งที่ถูกเรียก
async function call(handler, body, route, headers = {}) {
  const calls = [];
  const errors = [];
  const original = { fetch: globalThis.fetch, error: console.error };
  globalThis.fetch = async (url, opts = {}) => {
    const c = { url: String(url), method: opts.method || 'GET', body: opts.body ? JSON.parse(opts.body) : null };
    calls.push(c);
    return route(c);
  };
  console.error = (...args) => errors.push(args.join(' '));
  try {
    const req = Readable.from([Buffer.from(JSON.stringify(body))]);
    req.method = 'POST';
    req.headers = headers;
    const res = {
      status(code) { this.code = code; return this; },
      json(data) { this.data = data; return this; },
      send(data) { this.data = data; return this; },
    };
    await handler(req, res);
    const sent = calls.filter((c) => c.url.includes('graph.facebook.com')).map((c) => c.body);
    return { res, calls, errors, sent };
  } finally {
    globalThis.fetch = original.fetch;
    console.error = original.error;
  }
}

const subscribe = (psid, onSave) =>
  call(webhook, { entry: [{ messaging: [{ sender: { id: psid }, message: { text: 'แจ้งเตือน' } }] }] }, (c) => {
    if (c.url.includes('/messenger_sessions')) return json([{ user_id: psid, fish_id: 'f1' }]);
    if (c.url.includes('/restock_alerts')) return onSave(c);
    if (c.url.includes('/fish?')) return json([{ id: 'f1', name_th: 'ฟาฮาก้า', stock: 0 }]);
    return json({});
  });

test('สมัครแจ้งเตือน: บันทึกสำเร็จ จึงยืนยันกับลูกค้า', async () => {
  const { sent, calls, errors } = await subscribe('ok', () => new Response(null, { status: 201 }));
  const save = calls.find((c) => c.url.includes('/restock_alerts'));
  assert.deepEqual(save.body, { fish_id: 'f1', psid: 'ok' });
  assert.match(save.url, /on_conflict=fish_id,psid/);
  assert.equal(sent.length, 1);
  assert.match(sent[0].message.text, /บันทึกแล้ว/);
  assert.match(sent[0].message.text, /24 ชั่วโมง/);
  assert.equal(errors.length, 0);
});

for (const [name, onSave] of [
  ['ไม่มีตาราง', missingTable],
  ['ต่อฐานข้อมูลไม่ได้', () => { throw new Error('network down'); }],
]) {
  test(`สมัครแจ้งเตือน: ${name} ต้องไม่รับปาก และแจ้งแอดมิน`, async () => {
    const { sent, errors, res } = await subscribe(`fail-${name}`, onSave);
    assert.equal(sent.length, 1);
    assert.match(sent[0].message.text, /ขออภัย/);
    assert.doesNotMatch(sent[0].message.text, /บันทึกแล้ว|รับทราบ/);
    assert.equal(errors.length, 1);
    assert.equal(res.code, 200); // ตอบ Meta 200 เสมอ
  });
}

const restock = (alerts, onSend, { headers = { authorization: 'Bearer t' }, admins = [{ user_id: 'u1' }] } = {}) =>
  call(notifyRestock, { fish_id: 'f1' }, (c) => {
    if (c.url.includes('/auth/v1/user')) return json({ id: 'u1' });
    if (c.url.includes('/admins?')) return json(admins);
    if (c.url.includes('graph.facebook.com')) return onSend(c);
    if (c.url.includes('/restock_alerts')) {
      if (c.method === 'DELETE') return new Response(null, { status: 204 });
      return alerts ? json(alerts) : missingTable();
    }
    return json([{ id: 'f1', name_th: 'ฟาฮาก้า', stock: 5 }]);
  }, headers);

for (const [name, as] of [['ไม่ได้ล็อกอิน', { headers: {} }], ['ล็อกอินแต่ไม่ใช่แอดมิน', { admins: [] }]]) {
  test(`เติมสต็อก: ${name} สั่งส่งข้อความหาลูกค้าไม่ได้`, async () => {
    const { res, sent } = await restock([{ id: 'a1', psid: 'p1' }], () => json({}), as);
    assert.equal(res.code, 401);
    assert.equal(sent.length, 0);
  });
}

test('เติมสต็อก: ลบเฉพาะรายชื่อที่ส่งถึง และแจ้งแอดมินเรื่องที่ส่งไม่ถึง', async () => {
  const alerts = [{ id: 'a1', psid: 'p1' }, { id: 'a2', psid: 'late' }, { id: 'a3', psid: 'down' }];
  const { res, calls, errors } = await restock(alerts, (c) => {
    if (c.body.recipient.id === 'late') return json({ error: { code: 10 } }, 400);
    if (c.body.recipient.id === 'down') throw new Error('network down');
    return json({});
  });
  assert.deepEqual(res.data, { notified: 1, failed: 2 });
  const deletes = calls.filter((c) => c.method === 'DELETE');
  assert.equal(deletes.length, 1);
  assert.match(deletes[0].url, /id=in\.\(a1\)$/);
  assert.match(errors.join('\n'), /ไม่ถึงลูกค้า 2 คน/);
});

test('เติมสต็อก: ส่งไม่ถึงเลย ต้องไม่ลบรายชื่อ', async () => {
  const { res, calls } = await restock([{ id: 'a1', psid: 'p1' }], () => json({}, 400));
  assert.deepEqual(res.data, { notified: 0, failed: 1 });
  assert.equal(calls.filter((c) => c.method === 'DELETE').length, 0);
});

test('เติมสต็อก: ไม่มีตาราง ต้องแจ้งแอดมิน ไม่เงียบ', async () => {
  const { res, errors } = await restock(null, () => json({}));
  assert.equal(res.code, 500);
  assert.match(errors.join('\n'), /restock_alerts/);
});
