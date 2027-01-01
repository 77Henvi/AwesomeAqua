import test from 'node:test';
import assert from 'node:assert/strict';
import { baht, dbMessage, fetchAll, isAuthError, once } from '../scripts/shared/adminUtils.js';

globalThis.document ??= { getElementById: () => null };

test('baht: เครื่องหมายลบอยู่หน้า ฿ และไม่พังเมื่อไม่มีค่า', () => {
  assert.equal(baht(1234), '฿1,234');
  assert.equal(baht(-500), '-฿500');
  assert.equal(baht(null), '฿0');
});

test('fetchAll: ดึงครบเมื่อเกิน 1 หน้า และหยุดเมื่อหมด', async () => {
  const all = Array.from({ length: 25 }, (_, i) => i);
  const rows = await fetchAll(() => ({ range: async (a, b) => ({ data: all.slice(a, b + 1), error: null }) }), 10);
  assert.deepEqual(rows.data, all);
});

test('fetchAll: พังกลางทางต้องคืน error ไม่ใช่ข้อมูลครึ่งเดียว', async () => {
  const res = await fetchAll(() => ({
    range: async (a) => a ? { data: null, error: { message: 'x' } } : { data: Array(10).fill(1), error: null },
  }), 10);
  assert.equal(res.data, null);
  assert.equal(res.error.message, 'x');
});

test('dbMessage: บอกชื่อปลาที่สต็อกไม่พอ และบอกให้รัน SQL เมื่อฐานข้อมูลยังเก่า', () => {
  assert.match(dbMessage({ message: 'INSUFFICIENT_STOCK: ขายปลา: อัลตั้ม x2 ตัว' }), /สต็อกไม่พอแล้ว \(อัลตั้ม x2 ตัว\)/);
  assert.match(dbMessage({ code: 'PGRST202' }), /ADMIN_UPGRADE\.sql/);
});

test('isAuthError: จับ token หมดอายุ แต่ไม่จับ error ทั่วไป', () => {
  assert.equal(isAuthError({ message: 'JWT expired' }), true);
  assert.equal(isAuthError({ message: 'Failed to fetch' }), false);
});

test('once: กดซ้ำระหว่างทำงานไม่เกิดรายการซ้ำ จบแล้วกดใหม่ได้', async () => {
  let runs = 0;
  const job = () => once('t', async () => { runs++; await new Promise(r => setTimeout(r, 5)); });
  await Promise.all([job(), job()]);
  assert.equal(runs, 1);
  await job();
  assert.equal(runs, 2);
});
