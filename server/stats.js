// 챗봇용 순수 함수: 지출 입력/질문 구분, 통계 계산.
// 합계는 AI가 셈하지 않고 여기서 정확히 계산해 Gemini에게 넘깁니다. (DB·네트워크 없음 → 테스트 쉬움)

// ── 입력과 질문 구분 ─────────────────────────────────

// 금액 표현: "15000원", "2만 원", "1만2천원", "3.5만", "만원", "삼천원", 단독 숫자 "15000"
const AMOUNT_RE = new RegExp([
  String.raw`\d[\d,.]*\s*(원|만|천|k\b)`,
  String.raw`[일이삼사오육칠팔구십백천만]+\s*원`,
  String.raw`(^|\s)\d{3,}(?![\d,.]*\s*(년|월|일|시|분|초|번|개|명|건|등|위|층|호|%))`,
].join('|'), 'i');

// 의문사·질문 표현: "얼마", "뭐", "어떻게" 등과 물음표
const QUESTION_RE = /얼마|뭐|뭘|무엇|무슨|어떻게|어떤|어디|언제|몇|어느|어때|왜|알려|보여|정리|분석|비교|요약|통계|평균|합계|더라|\?|？/;

// 'expense' | 'question' | 'unknown'(둘 다 있거나 둘 다 없으면 Gemini가 판단)
export function classifyIntent(message) {
  const text = String(message ?? '');
  const hasAmount = AMOUNT_RE.test(text);
  const isQuestion = QUESTION_RE.test(text);
  if (hasAmount && !isQuestion) return 'expense';
  if (isQuestion && !hasAmount) return 'question';
  return 'unknown';
}

// ── 날짜 도우미 (YYYY-MM-DD 문자열, 시간대 영향 없게 UTC로 계산) ──

const toDate = s => new Date(s + 'T00:00:00Z');
const fmt = d => d.toISOString().slice(0, 10);
const addDays = (s, n) => { const d = toDate(s); d.setUTCDate(d.getUTCDate() + n); return fmt(d); };

export function periods(today) {
  const dow = (toDate(today).getUTCDay() + 6) % 7;          // 월=0 … 일=6
  const weekStart = addDays(today, -dow);
  const [y, m] = today.split('-').map(Number);
  const monthStart = `${today.slice(0, 7)}-01`;
  const prevMonth = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
  return [
    { key: 'today', label: '오늘', from: today, to: today },
    { key: 'yesterday', label: '어제', from: addDays(today, -1), to: addDays(today, -1) },
    { key: 'thisWeek', label: '이번 주(월~오늘)', from: weekStart, to: today },
    { key: 'lastWeek', label: '지난주(월~일)', from: addDays(weekStart, -7), to: addDays(weekStart, -1) },
    { key: 'last7', label: '최근 7일', from: addDays(today, -6), to: today },
    { key: 'thisMonth', label: '이번 달', from: monthStart, to: today },
    { key: 'lastMonth', label: '지난달', from: `${prevMonth}-01`, to: addDays(monthStart, -1) },
    { key: 'all', label: '전체', from: '0000-01-01', to: '9999-12-31' },
  ];
}

// ── 통계 계산 ─────────────────────────────────────

function summarize(rows) {
  const total = rows.reduce((s, r) => s + Number(r.amount), 0);
  const byCat = new Map();
  for (const r of rows) {
    const c = byCat.get(r.category) ?? { category: r.category, total: 0, count: 0 };
    c.total += Number(r.amount);
    c.count += 1;
    byCat.set(r.category, c);
  }
  const categories = [...byCat.values()].sort((a, b) => b.total - a.total);
  return { total, count: rows.length, categories };
}

export function computeStats(rows, today) {
  const result = {};
  for (const p of periods(today)) {
    const inRange = rows.filter(r => r.date >= p.from && r.date <= p.to);
    result[p.key] = { ...p, ...summarize(inRange) };
  }
  const days = new Set(rows.filter(r => r.date.startsWith(today.slice(0, 7))).map(r => r.date)).size;
  result.thisMonth.dailyAverage = Math.round(result.thisMonth.total / Number(today.slice(8, 10)));
  result.thisMonth.spendingDays = days;
  // 큰 지출 순위 (이번 달, 전체)
  const top = list => [...list].sort((a, b) => b.amount - a.amount).slice(0, 5);
  result.topThisMonth = top(rows.filter(r => r.date >= result.thisMonth.from && r.date <= today));
  result.topAll = top(rows);
  // 같은 내용끼리 묶은 합계 (예: "커피"를 여러 번) — 이번 달
  const byDesc = new Map();
  for (const r of rows.filter(r => r.date >= result.thisMonth.from && r.date <= today)) {
    const d = byDesc.get(r.description) ?? { description: r.description, total: 0, count: 0 };
    d.total += Number(r.amount);
    d.count += 1;
    byDesc.set(r.description, d);
  }
  result.frequentThisMonth = [...byDesc.values()].filter(d => d.count > 1).sort((a, b) => b.total - a.total).slice(0, 5);
  return result;
}

const won = n => Number(n).toLocaleString('ko-KR') + '원';

// Gemini에게 넘길 읽기 쉬운 통계 문장
export function formatStats(s) {
  const lines = [];
  for (const key of ['today', 'yesterday', 'thisWeek', 'lastWeek', 'last7', 'thisMonth', 'lastMonth', 'all']) {
    const p = s[key];
    const range = key === 'all' ? '' : p.from === p.to ? ` (${p.from})` : ` (${p.from} ~ ${p.to})`;
    const cats = p.categories.map(c => `${c.category} ${won(c.total)}/${c.count}건`).join(', ');
    lines.push(`- ${p.label}${range}: 합계 ${won(p.total)}, ${p.count}건${cats ? ` | 카테고리별: ${cats}` : ''}`);
  }
  lines.push(`- 이번 달 하루 평균(1일~오늘): ${won(s.thisMonth.dailyAverage)}, 지출한 날 ${s.thisMonth.spendingDays}일`);
  const item = r => `${r.date} ${r.description}(${r.category}) ${won(r.amount)}`;
  if (s.topThisMonth.length) lines.push(`- 이번 달 큰 지출 순위: ${s.topThisMonth.map(item).join(' / ')}`);
  if (s.topAll.length) lines.push(`- 전체 큰 지출 순위: ${s.topAll.map(item).join(' / ')}`);
  if (s.frequentThisMonth.length) {
    lines.push(`- 이번 달 여러 번 쓴 항목: ${s.frequentThisMonth.map(d => `${d.description} ${won(d.total)}/${d.count}회`).join(', ')}`);
  }
  return lines.join('\n');
}
