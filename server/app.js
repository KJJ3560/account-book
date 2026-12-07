// 지출 API 앱 (Express + Supabase)
// 로컬에서는 server/index.js 가 실행하고, Vercel에서는 api/expenses/*.js · api/chat.js 가 함수로 실행합니다.
// Supabase 접속 정보는 이 서버 프로세스의 환경변수로만 읽고, 브라우저 코드에는 넣지 않습니다.
import express from 'express';
import { createClient } from '@supabase/supabase-js';
import { validateExpense } from '../src/lib.js'; // 화면과 같은 검사 규칙·카테고리 목록 사용
import { handleChat } from './chat.js';

// 화면(vite.config.js)과 같은 이름의 환경변수를 우선 사용 → 화면과 API가 항상 같은 Supabase 프로젝트를 봄
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
const SUPABASE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_KEY;

// 관리자 키(secret / service_role)는 RLS를 우회하므로 받지 않음
function isAdminKey(key) {
  if (key.startsWith('sb_secret_')) return true;
  if (key.startsWith('eyJ')) {
    try { return JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString()).role !== 'anon'; } catch { return true; }
  }
  return false;
}

// 설정 문제는 import 시점에 죽이지 않고 기록해 둠 (Vercel 함수가 원인 모를 500으로 죽지 않도록)
export const configError =
  !SUPABASE_URL || !SUPABASE_KEY
    ? 'Supabase 환경변수가 없습니다. .env.local(배포 시에는 Vercel 환경변수)에 NEXT_PUBLIC_SUPABASE_URL 과 NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY 를 넣어 주세요.'
    : isAdminKey(SUPABASE_KEY)
      ? 'Supabase 키 자리에 관리자(secret/service_role) 키가 들어 있습니다. publishable 키로 바꿔 주세요.'
      : null;

const supabase = configError ? null : createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: false },
});
export const app = express();
app.use(express.json({ limit: '64kb' })); // 챗봇 대화 기록 포함

// 환경변수 설정이 잘못됐으면 모든 API가 이유를 담아 500으로 응답 (키 값은 내보내지 않음)
app.use('/api', (req, res, next) => {
  if (!configError) return next();
  console.error('[server]', configError);
  res.status(500).json({ error: '서버 설정 오류: ' + configError });
});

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

// AI 챗봇: 말로 지출 기록 · 질문 답변 (server/chat.js)
app.post('/api/chat', requireUser, handleChat);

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

// 지출 수정 (화면은 PATCH 사용, PUT도 같은 동작으로 받음)
async function updateExpense(req, res, next) {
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
}
app.patch('/api/expenses/:id', updateExpense);
app.put('/api/expenses/:id', updateExpense);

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

// 없는 API 경로·메서드는 JSON 404 (화면 페이지와 섞이지 않게)
app.use('/api', (req, res) => {
  res.status(404).json({ error: `없는 API 입니다: ${req.method} ${req.baseUrl}${req.path}` });
});

// 에러 처리: 상세 내용은 서버 콘솔에만 남기고, 브라우저에는 일반 메시지만 보냄
app.use((err, req, res, next) => {
  // 잘못된 JSON·너무 큰 요청 등 요청 쪽 문제는 400번대로
  if (err.status >= 400 && err.status < 500) {
    return res.status(err.status).json({ error: err.type === 'entity.too.large' ? '요청이 너무 큽니다.' : '요청 형식이 올바르지 않습니다.' });
  }
  console.error('[server]', err.code ?? '', err.message);
  res.status(500).json({ error: '서버 오류가 발생했습니다. 서버 로그를 확인해 주세요.' });
});

export default app;
