import test from 'node:test';
import assert from 'node:assert/strict';
import { todayTasks } from '../scripts/modules/today.js';

const TODAY = '2027-01-10';
const NOW = new Date('2027-01-10T12:00:00+07:00').getTime();
const tasks = (data) => Object.fromEntries(todayTasks(data, TODAY, NOW).map(t => [t.key, t]));

test('งานวันนี้: นับเฉพาะออเดอร์รอชำระ และบอกว่ารอนานสุดกี่วัน', () => {
  const { orders } = tasks({ orders: [
    { status: 'pending', created_at: '2027-01-07T10:00:00+07:00' },
    { status: 'pending', created_at: '2027-01-10T09:00:00+07:00' },
    { status: 'paid',    created_at: '2026-12-01T09:00:00+07:00' },
  ] });
  assert.equal(orders.count, 2);
  assert.equal(orders.note, 'นานสุด 3 วัน');
  assert.equal(orders.urgent, true);
});

test('งานวันนี้: พัสดุนับที่ถึงกำหนดและเลยกำหนด ไม่นับที่ส่งแล้วหรือนัดวันอื่น', () => {
  const { parcels } = tasks({ parcels: [
    { status: 'pending', shipping_date: '2027-01-09' },
    { status: 'pending', shipping_date: '2027-01-10' },
    { status: 'pending', shipping_date: '2027-01-12' },
    { status: 'shipped', shipping_date: '2027-01-10' },
  ] });
  assert.equal(parcels.count, 2);
  assert.equal(parcels.note, 'เลยกำหนด 1');
});

test('งานวันนี้: สต็อกไม่นับปลาเลิกขายและ Coming Soon', () => {
  const { stock } = tasks({ fish: [
    { stock: 3, priceMin: 100 }, { stock: 4, priceMin: 100 }, { stock: 0, priceMin: 100 },
    { stock: 1, priceMin: 100, is_archived: true }, { stock: 0, priceMin: 0 },
  ] });
  assert.equal(stock.count, 1);
  assert.equal(stock.note, 'หมดแล้ว 1 ชนิด');
});

test('งานวันนี้: โหลดไม่สำเร็จต้องไม่บอกว่าไม่มีงาน', () => {
  for (const t of todayTasks({ orders: null, parcels: null, fish: null }, TODAY, NOW)) assert.equal(t.count, null);
});
