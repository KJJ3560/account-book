// 실행: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateExpense, filterItems, monthlyTotals, toCSV } from './lib.js';

const items = [
  { id: 5, date: '2026-12-03', amount: 12000, description: '점심', category: '식비', created_at: 't5' },
  { id: 4, date: '2026-12-01', amount: 1500, description: '버스', category: '교통', created_at: 't4' },
  { id: 3, date: '2026-11-30', amount: 8000, description: '저녁', category: '식비', created_at: 't3' },
  { id: 2, date: '2026-11-02', amount: 30000, description: '옷', category: '쇼핑', created_at: 't2' },
  { id: 1, date: '2025-12-24', amount: 5000, description: '케이크', created_at: 't1' }, // 카테고리 없는 옛 데이터
];

test('validateExpense: 정상 값 통과, 카테고리 없으면 기타', () => {
  assert.deepEqual(validateExpense({ date: '2026-12-03', amount: '1500', description: ' 버스 ' }).value,
    { date: '2026-12-03', amount: 1500, description: '버스', category: '기타' });
});

test('validateExpense: 잘못된 값 거절', () => {
  assert.ok(validateExpense({ date: '2026/12/03', amount: 1, description: 'a' }).error);
  assert.ok(validateExpense({ date: '2026-12-03', amount: 0, description: 'a' }).error);
  assert.ok(validateExpense({ date: '2026-12-03', amount: 1.5, description: 'a' }).error);
  assert.ok(validateExpense({ date: '2026-12-03', amount: 2 ** 31, description: 'a' }).error);
  assert.ok(validateExpense({ date: '2026-12-03', amount: 1, description: '   ' }).error);
  assert.ok(validateExpense({ date: '2026-12-03', amount: 1, description: 'x'.repeat(201) }).error);
  assert.ok(validateExpense({ date: '2026-12-03', amount: 1, description: 'a', category: '해킹' }).error);
  assert.ok(validateExpense(undefined).error);
});

test('validateExpense: user_id·id 등 다른 필드는 버림 (남의 이름으로 저장/주인 바꾸기 방지)', () => {
  const { value } = validateExpense({
    date: '2026-12-03', amount: 1000, description: '커피', category: '카페·간식',
    user_id: '00000000-0000-4000-8000-000000000001', id: 6, created_at: '2000-01-01',
  });
  assert.deepEqual(Object.keys(value).sort(), ['amount', 'category', 'date', 'description']);
});

test('filterItems: 조건 없으면 전체', () => {
  assert.equal(filterItems(items, {}).length, 5);
});

test('filterItems: 날짜 범위는 양 끝 포함', () => {
  assert.deepEqual(filterItems(items, { from: '2026-11-30', to: '2026-12-01' }).map(i => i.id), [4, 3]);
  assert.deepEqual(filterItems(items, { from: '2026-12-01' }).map(i => i.id), [5, 4]);
  assert.deepEqual(filterItems(items, { to: '2025-12-31' }).map(i => i.id), [1]);
});

test('filterItems: 카테고리, 카테고리 없는 데이터는 기타로', () => {
  assert.deepEqual(filterItems(items, { category: '식비' }).map(i => i.id), [5, 3]);
  assert.deepEqual(filterItems(items, { category: '기타' }).map(i => i.id), [1]);
});

test('filterItems: 날짜 + 카테고리 함께', () => {
  assert.deepEqual(filterItems(items, { from: '2026-12-01', to: '2026-12-31', category: '식비' }).map(i => i.id), [5]);
  assert.deepEqual(filterItems(items, { from: '2026-12-05', to: '2026-12-01' }), []); // 시작 > 종료
});

test('monthlyTotals: 월별 합계·건수, 최신 월 먼저 (연도 구분)', () => {
  assert.deepEqual(monthlyTotals(items), [
    { month: '2026-12', total: 13500, count: 2 },
    { month: '2026-11', total: 38000, count: 2 },
    { month: '2025-12', total: 5000, count: 1 },
  ]);
  assert.deepEqual(monthlyTotals([]), []);
});

test('toCSV: 헤더, 줄 수, 특수문자 처리', () => {
  const csv = toCSV([
    ...items.slice(0, 1),
    { id: 9, date: '2026-12-03', amount: 1000, description: '커피, "아아"\n두 잔', category: '카페·간식', created_at: 't9' },
    { id: 10, date: '2026-12-03', amount: 1, description: '=HYPERLINK("x")', category: '기타', created_at: 't10' },
  ]);
  const lines = csv.split('\r\n');
  assert.equal(lines[0], 'id,날짜,카테고리,내용,금액,생성시각');
  assert.equal(lines[1], '5,2026-12-03,식비,점심,12000,t5');
  assert.ok(csv.includes('"커피, ""아아""\n두 잔"'), '쉼표·따옴표·줄바꿈은 따옴표로 감싸기');
  assert.ok(csv.includes(`"'=HYPERLINK(""x"")"`), '수식으로 시작하면 앞에 작은따옴표');
  assert.ok(csv.endsWith('\r\n'));
});

test('toCSV: 카테고리 없는 옛 데이터는 기타', () => {
  assert.equal(toCSV([items[4]]).split('\r\n')[1], '1,2025-12-24,기타,케이크,5000,t1');
});
