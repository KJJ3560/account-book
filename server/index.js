// 지출 API 서버 (Express + Supabase)
// Supabase 접속 정보는 이 서버 프로세스의 환경변수로만 읽고, 브라우저 코드에는 넣지 않습니다.
import express from 'express';
import { createClient } from '@supabase/supabase-js';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { validateExpense } from '../src/lib.js'; // 화면과 같은 검사 규칙·카테고리 목록 사용

const SUPABASE_URL = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const PORT = process.env.PORT || 3001;
// 기본은 이 컴퓨터에서만 접속 가능 (같은 와이파이의 다른 기기에서 접근 불가)
const HOST = process.env.HOST || '127.0.0.1';

if (!SUPABASE_URL || !SUPABASE_KEY) {
  console.error('[server] Supabase 환경변수가 없습니다. .env.local 에 NEXT_PUBLIC_SUPABASE_URL 과 NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY 를 넣어 주세요.');
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: false },
});
const app = express();
app.use(express.json({ limit: '10kb' }));

const COLUMNS = 'id, created_at, date, amount, description, category';
const isValidId = id => /^\d+$/.test(id);

// ── 로그인 확인 ──
// 브라우저가 보낸 로그인 토큰을 Supabase Auth로 검증하고, 그 토큰을 그대로 실어 DB를 호출합니다.
// 그래서 DB 쪽 RLS가 auth.uid()로 "누가 요청했는지" 알 수 있습니다. (관리자 키는 쓰지 않음)
async function requireUser(req, res, next) {
  try {
    const token = /^Bearer (\S+)$/.exec(req.get('authorization') ?? '')?.[1];
    if (!token) return res.status(401).json({ error: '로그인이 필요합니다.' });

    const { data, error } = await supabase.auth.getUser(token);
    if (error && error.status && error.status < 500) {
      return res.status(401).json({ error: '로그인이 만료되었거나 올바르지 않습니다. 다시 로그인해 주세요.' });
    }
    if (error) throw error; // Supabase 연결 문제 등
    if (!data.user) return res.status(401).json({ error: '로그인이 필요합니다.' });

    req.user = data.user;
    req.db = createClient(SUPABASE_URL, SUPABASE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { headers: { Authorization: `Bearer ${token}` } },
    });
    next();
  } catch (err) { next(err); }
}
app.use('/api/expenses', requireUser);

// 목록 조회 (최신 날짜 → 같은 날은 나중에 입력한 것 먼저)
app.get('/api/expenses', async (req, res, next) => {
  try {
    const { data, error } = await req.db
      .from('expenses')
      .select(COLUMNS)
      .order('date', { ascending: false })
      .order('id', { ascending: false });
    if (error) throw error;
    res.json(data);
  } catch (err) { next(err); }
});

// 지출 저장
app.post('/api/expenses', async (req, res, next) => {
  try {
    const { value, error: invalid } = validateExpense(req.body);
    if (invalid) return res.status(400).json({ error: invalid });

    const { data, error } = await req.db
      .from('expenses')
      .insert(value)
      .select(COLUMNS)
      .single();
    if (error) throw error;
    res.status(201).json(data);
  } catch (err) { next(err); }
});

// 지출 수정
app.patch('/api/expenses/:id', async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!isValidId(id)) return res.status(400).json({ error: '잘못된 id 입니다.' });
    const { value, error: invalid } = validateExpense(req.body);
    if (invalid) return res.status(400).json({ error: invalid });

    const { data, error } = await req.db
      .from('expenses')
      .update(value)
      .eq('id', id)
      .select(COLUMNS);
    if (error) throw error;
    // RLS 정책이 수정을 막아도 에러 없이 0건이 돌아오므로 함께 안내
    if (data.length === 0) return res.status(404).json({ error: '수정할 항목이 없거나 수정 권한(RLS 정책)이 없습니다.' });
    res.json(data[0]);
  } catch (err) { next(err); }
});

// 지출 삭제
app.delete('/api/expenses/:id', async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!isValidId(id)) return res.status(400).json({ error: '잘못된 id 입니다.' });

    const { data, error } = await req.db
      .from('expenses')
      .delete()
      .eq('id', id)
      .select('id');
    if (error) throw error;
    if (data.length === 0) return res.status(404).json({ error: '삭제할 항목이 없거나 삭제 권한(RLS 정책)이 없습니다.' });
    res.status(204).end();
  } catch (err) { next(err); }
});

// 빌드된 화면(dist)이 있으면 함께 제공 (npm start 용)
const distDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
if (existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('/', (req, res) => res.redirect('/expenses.html'));
}

// 에러 처리: 상세 내용은 서버 콘솔에만 남기고, 브라우저에는 일반 메시지만 보냄
app.use((err, req, res, next) => {
  console.error('[server]', err.code ?? '', err.message);
  res.status(500).json({ error: '서버 오류가 발생했습니다. 서버 콘솔을 확인해 주세요.' });
});

app.listen(PORT, HOST, () => {
  console.log(`[server] API 서버 실행 중: http://${HOST}:${PORT}`);
});
