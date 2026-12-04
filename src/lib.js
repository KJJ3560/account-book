// 화면(src/expenses.js)과 서버(server/index.js)가 함께 쓰는 순수 함수 모음.
// DOM이나 네트워크를 쓰지 않으므로 Node 테스트(src/lib.test.js)로 바로 검증할 수 있습니다.

// 카테고리 [이름, 색] — 이름 목록은 DB의 check 제약과 같아야 합니다.
export const CATEGORIES = [
  ['식비', '#f97316'], ['카페·간식', '#eab308'], ['교통', '#3b82f6'], ['쇼핑', '#ec4899'],
  ['생활', '#10b981'], ['의료·건강', '#ef4444'], ['문화·여가', '#8b5cf6'], ['기타', '#94a3b8'],
];
export const CATEGORY_NAMES = CATEGORIES.map(([name]) => name);

const MAX_INT = 2147483647; // PostgreSQL integer 최대값

const isValidDate = s =>
  typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));

// 저장·수정 입력값 검사. 성공하면 { value }, 실패하면 { error } 를 돌려줍니다.
export function validateExpense(body) {
  const { date, amount, description, category = '기타' } = body ?? {};
  const amt = Number(amount);
  const desc = typeof description === 'string' ? description.trim() : '';
  if (!isValidDate(date)) return { error: '날짜 형식이 올바르지 않습니다. (YYYY-MM-DD)' };
  if (!Number.isInteger(amt) || amt <= 0 || amt > MAX_INT) return { error: '금액은 1 이상의 정수여야 합니다.' };
  if (!desc || desc.length > 200) return { error: '내용은 1~200자로 입력해 주세요.' };
  if (!CATEGORY_NAMES.includes(category)) return { error: '카테고리가 올바르지 않습니다.' };
  return { value: { date, amount: amt, description: desc, category } };
}

// 날짜 범위(from~to, 양 끝 포함)와 카테고리로 걸러내기. 빈 조건은 무시합니다.
export function filterItems(items, { from = '', to = '', category = '' } = {}) {
  return items.filter(i =>
    (!from || i.date >= from) &&
    (!to || i.date <= to) &&
    (!category || (i.category || '기타') === category));
}

// 월별 합계: [{ month: '2026-12', total, count }] 최신 월이 먼저
export function monthlyTotals(items) {
  const map = new Map();
  for (const i of items) {
    const month = i.date.slice(0, 7);
    const m = map.get(month) ?? { month, total: 0, count: 0 };
    m.total += Number(i.amount);
    m.count += 1;
    map.set(month, m);
  }
  return [...map.values()].sort((a, b) => b.month.localeCompare(a.month));
}

// CSV 한 칸: 따옴표·쉼표·줄바꿈 처리 + 엑셀 수식 실행 방지(=, +, -, @ 로 시작하면 ' 붙임)
function csvCell(v) {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export const CSV_HEADER = ['id', '날짜', '카테고리', '내용', '금액', '생성시각'];

export function toCSV(items) {
  const rows = items.map(i => [i.id, i.date, i.category || '기타', i.description, i.amount, i.created_at]);
  return [CSV_HEADER, ...rows].map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
