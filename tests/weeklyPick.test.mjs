// tests/weeklyPick.test.mjs
// รันด้วย: node --test tests/

import test from 'node:test';
import assert from 'node:assert/strict';
import { weekNumber, spotlightOrder } from '../scripts/shared/weeklyPick.js';

const fish = (id, stock = 1, image = 'a.jpg') => ({ id, stock, image });
const at = (iso) => Date.parse(iso);

test('weekNumber: เปลี่ยนตอนเที่ยงคืนวันจันทร์เวลาไทย', () => {
  const before = weekNumber(at('2027-01-03T23:59:59+07:00')); // อาทิตย์
  const after = weekNumber(at('2027-01-04T00:00:00+07:00'));  // จันทร์
  assert.equal(after, before + 1);
  assert.equal(weekNumber(at('2027-01-10T23:59:59+07:00')), after);
});

test('spotlightOrder: สัปดาห์ถัดไปเป็นปลาคนละตัว และวนครบทุกตัว', () => {
  const list = [fish('c'), fish('a'), fish('b')];
  const seen = [0, 7, 14].map(d => spotlightOrder(list, at('2027-01-04T12:00:00+07:00') + d * 86400000)[0].id);
  assert.equal(new Set(seen).size, 3);
});

test('spotlightOrder: ตัดปลาที่หมดหรือไม่มีรูปออก', () => {
  const list = [fish('a', 0), fish('b', 2, ''), fish('c', 2, null), fish('d', 3)];
  assert.deepEqual(spotlightOrder(list, 0).map(f => f.id), ['d']);
  assert.deepEqual(spotlightOrder([fish('a', 0)], 0), []);
});

test('spotlightOrder: ลำดับที่โหลดมาไม่มีผล และไม่แก้รายการเดิม', () => {
  const a = [fish('x'), fish('y'), fish('z')], b = [a[2], a[0], a[1]];
  const now = at('2027-02-01T12:00:00+07:00');
  assert.deepEqual(spotlightOrder(a, now), spotlightOrder(b, now));
  assert.deepEqual(b.map(f => f.id), ['z', 'x', 'y']);
});
