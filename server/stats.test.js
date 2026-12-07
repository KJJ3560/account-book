// 입력/질문 구분과 통계 계산 테스트
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyIntent, periods, computeStats, formatStats } from './stats.js';

test('classifyIntent: 금액이 있으면 지출 입력', () => {
  for (const m of ['오늘 점심 15000원', '어제 택시 탔는데 2만 원 나왔어.', '커피 4,500원', '1만2천원 마트', '만원 썼어', '삼천원 붕어빵', '점심 15000', '편의점 3.5천원'])
    assert.equal(classifyIntent(m), 'expense', m);
});

test('classifyIntent: 의문사가 있으면 질문', () => {
  for (const m of ['이번 달 총 지출이 얼마야?', '가장 많이 쓴 항목이 뭐야?', '어제 뭐 샀더라?', '지난주에 얼마 썼어?', '식비로 얼마나 쓰고 있어?', '카테고리별로 정리해 줘', '12월 3일에 뭐 했지'])
    assert.equal(classifyIntent(m), 'question', m);
});

test('classifyIntent: 둘 다 있거나 둘 다 없으면 AI 판단', () => {
  assert.equal(classifyIntent('이번 달 10만원 넘게 썼어?'), 'unknown');
  assert.equal(classifyIntent('편의점에서 과자 샀어'), 'unknown');
  assert.equal(classifyIntent('안녕'), 'unknown');
  assert.equal(classifyIntent('2026년 12월 3일'), 'unknown'); // 날짜 숫자는 금액이 아님
});

test('periods: 주는 월요일 시작, 지난주는 지난 월~일, 지난달 말일', () => {
  const p = Object.fromEntries(periods('2026-12-07').map(x => [x.key, x])); // 2026-12-07은 월요일
  assert.deepEqual([p.thisWeek.from, p.thisWeek.to], ['2026-12-07', '2026-12-07']);
  assert.deepEqual([p.lastWeek.from, p.lastWeek.to], ['2026-11-30', '2026-12-06']);
  assert.deepEqual([p.lastMonth.from, p.lastMonth.to], ['2026-11-01', '2026-11-30']);
  const s = Object.fromEntries(periods('2026-01-04').map(x => [x.key, x])); // 일요일, 연초
  assert.deepEqual([s.thisWeek.from, s.lastMonth.from, s.lastMonth.to], ['2025-12-29', '2025-12-01', '2025-12-31']);
});

const rows = [
  { date: '2026-12-07', amount: 9000, category: '식비', description: '점심' },
  { date: '2026-12-06', amount: 20000, category: '교통', description: '택시' },
  { date: '2026-12-06', amount: 4500, category: '카페·간식', description: '커피' },
  { date: '2026-12-02', amount: 4500, category: '카페·간식', description: '커피' },
  { date: '2026-12-01', amount: 52000, category: '쇼핑', description: '장갑' },
  { date: '2026-11-30', amount: 15000, category: '식비', description: '치킨' },
  { date: '2026-11-03', amount: 1000, category: '기타', description: '복사' },
];

test('computeStats: 기간별 합계와 카테고리 순위', () => {
  const s = computeStats(rows, '2026-12-07');
  assert.equal(s.today.total, 9000);
  assert.equal(s.yesterday.total, 24500);
  assert.equal(s.lastWeek.total, 20000 + 4500 + 4500 + 52000 + 15000); // 11/30~12/6
  assert.equal(s.thisMonth.total, 90000);
  assert.equal(s.thisMonth.count, 5);
  assert.equal(s.lastMonth.total, 16000);
  assert.equal(s.all.total, 106000);
  assert.equal(s.thisMonth.categories[0].category, '쇼핑');
  assert.equal(s.thisMonth.dailyAverage, Math.round(90000 / 7));
  assert.equal(s.topThisMonth[0].description, '장갑');
  assert.deepEqual(s.frequentThisMonth, [{ description: '커피', total: 9000, count: 2 }]);
});

test('formatStats: 빈 데이터도 깨지지 않음', () => {
  const text = formatStats(computeStats([], '2026-12-07'));
  assert.match(text, /이번 달 \(2026-12-01 ~ 2026-12-07\): 합계 0원, 0건/);
  assert.match(formatStats(computeStats(rows, '2026-12-07')), /이번 달 여러 번 쓴 항목: 커피 9,000원\/2회/);
});
