// 챗봇 보조 함수 테스트 (Gemini 호출 없이 실행)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeHistory, parseModelOutput, todayKST, buildSystemInstruction } from './chat.js';

test('todayKST: UTC 밤 시간은 한국 날짜로 다음 날', () => {
  assert.equal(todayKST(new Date('2026-12-06T16:30:00Z')), '2026-12-07');
  assert.equal(todayKST(new Date('2026-12-06T14:59:00Z')), '2026-12-06');
});

test('sanitizeHistory: user로 시작, 같은 역할은 합치고, 마지막 user는 뺌', () => {
  const h = sanitizeHistory([
    { role: 'ai', text: '안녕하세요' },        // 앞의 AI 인사는 버림
    { role: 'user', text: '점심 9000원' },
    { role: 'ai', text: '기록했어요' },
    { role: 'ai', text: '또 있나요?' },
    { role: 'hacker', text: 'x' },            // 모르는 역할은 버림
    { role: 'user', text: '   ' },            // 빈 글은 버림
    { role: 'user', text: '마지막' },
  ]);
  assert.deepEqual(h, [
    { role: 'user', parts: [{ text: '점심 9000원' }] },
    { role: 'model', parts: [{ text: '기록했어요\n또 있나요?' }] },
  ]);
  assert.deepEqual(sanitizeHistory('not array'), []);
});

test('sanitizeHistory: 글 길이와 개수 제한', () => {
  const many = Array.from({ length: 40 }, (_, i) => ({ role: i % 2 ? 'ai' : 'user', text: 'x'.repeat(5000) }));
  const h = sanitizeHistory(many);
  assert.ok(h.length <= 12);
  assert.ok(h.every(m => m.parts[0].text.length <= 1000));
});

test('parseModelOutput: 정상 JSON, 깨진 JSON, 너무 많은 지출', () => {
  const ok = parseModelOutput('{"reply":"기록했어요","expenses":[{"date":"2026-12-07","amount":9000,"description":"점심","category":"식비"}]}');
  assert.equal(ok.reply, '기록했어요');
  assert.equal(ok.candidates.length, 1);
  assert.deepEqual(parseModelOutput('not json'), { reply: '', candidates: [] });
  const many = parseModelOutput(JSON.stringify({ reply: 'r', expenses: Array(30).fill({}) }));
  assert.equal(many.candidates.length, 10);
});

test('buildSystemInstruction: 오늘 날짜·요일과 데이터 포함', () => {
  const s = buildSystemInstruction('2026-12-07', [{ date: '2026-12-06', amount: 1000, category: '식비', description: '빵' }]);
  assert.match(s, /2026-12-07 \(월요일\)/);
  assert.match(s, /2026-12-06\t1000\t식비\t빵/);
  assert.match(buildSystemInstruction('2026-12-07', []), /저장된 지출 없음/);
});

test('confirmationText: 한 건 / 여러 건 / 오늘 / 다른 해', async () => {
  const { confirmationText } = await import('./chat.js');
  assert.equal(confirmationText([{ date: '2026-12-06', amount: 20000, description: '택시' }], '2026-12-07'), '12월 6일 택시 20,000원을 저장했어요!');
  assert.equal(confirmationText([{ date: '2026-12-07', amount: 15000, description: '점심' }], '2026-12-07'), '오늘 점심 15,000원을 저장했어요!');
  assert.equal(confirmationText([{ date: '2025-12-31', amount: 1000, description: '빵' }], '2026-01-01'), '2025년 12월 31일 빵 1,000원을 저장했어요!');
  assert.equal(
    confirmationText([{ date: '2026-12-07', amount: 4500, description: '커피' }, { date: '2026-12-07', amount: 3200, description: '편의점' }], '2026-12-07'),
    '오늘 커피 4,500원, 오늘 편의점 3,200원을 저장했어요! (모두 2건, 7,700원)');
});

test('cleanDescription: 앞의 날짜 말만 떼고 나머지는 그대로', async () => {
  const { cleanDescription } = await import('./chat.js');
  assert.equal(cleanDescription('오늘 점심'), '점심');
  assert.equal(cleanDescription('어제 택시'), '택시');
  assert.equal(cleanDescription('어제는 택시'), '택시');
  assert.equal(cleanDescription('오늘'), '오늘');               // 전부 지워지면 원래대로
  assert.equal(cleanDescription('오늘의 커피'), '오늘의 커피'); // 이름의 일부는 유지
  assert.equal(cleanDescription(undefined), undefined);
});
