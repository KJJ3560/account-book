import { defineConfig, loadEnv } from 'vite';

// 브라우저에 넘기는 값은 Supabase 주소와 "공개용(publishable)" 키 두 개뿐입니다.
// 관리자 키(service_role / sb_secret_)가 들어오면 실행 자체를 막습니다.
function publicSupabaseEnv(mode) {
  const env = loadEnv(mode, process.cwd(), ''); // .env, .env.local 읽기 (이 설정 파일 안에서만 사용)
  const url = env.NEXT_PUBLIC_SUPABASE_URL || env.SUPABASE_URL;
  const key = env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error('.env.local 에 NEXT_PUBLIC_SUPABASE_URL 과 NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY 가 필요합니다.');

  let isSecret = key.startsWith('sb_secret_');
  if (key.startsWith('eyJ')) { // 예전 JWT 형식 키라면 역할(role)을 확인
    try { isSecret ||= JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString()).role !== 'anon'; } catch { isSecret = true; }
  }
  if (isSecret) throw new Error('브라우저용 키 자리에 관리자(secret/service_role) 키가 들어 있습니다. publishable 키로 바꿔 주세요.');
  return { url, key };
}

export default defineConfig(({ mode }) => {
  const { url, key } = publicSupabaseEnv(mode);
  return {
    define: {
      __SUPABASE_URL__: JSON.stringify(url),
      __SUPABASE_PUBLISHABLE_KEY__: JSON.stringify(key),
    },
    server: {
      host: '127.0.0.1', // 이 컴퓨터에서만 접속 가능
      port: 5173,
      open: '/expenses.html',
      // 브라우저의 /api 요청을 Node 서버(3001)로 넘김
      proxy: {
        '/api': 'http://127.0.0.1:3001',
      },
    },
    build: {
      rollupOptions: {
        input: { expenses: 'expenses.html' },
      },
    },
  };
});
