// 브라우저용 Supabase 클라이언트 — 로그인/회원가입/로그아웃에만 사용합니다.
// 공개용(publishable) 키만 쓰며, 데이터 접근은 RLS가 막습니다. 관리자 키는 여기에 절대 넣지 않습니다.
// __SUPABASE_URL__ / __SUPABASE_PUBLISHABLE_KEY__ 는 vite.config.js 가 검사한 뒤 넣어 줍니다.
import { createClient } from '@supabase/supabase-js';

export const supabase = createClient(__SUPABASE_URL__, __SUPABASE_PUBLISHABLE_KEY__, {
  auth: {
    persistSession: true,     // 새로고침해도 로그인 유지
    autoRefreshToken: true,   // 토큰 만료 전 자동 갱신
    detectSessionInUrl: true, // 인증 메일 링크로 돌아왔을 때 로그인 처리
    flowType: 'pkce',
  },
});

// API 서버에 보낼 현재 로그인 토큰 (없으면 null)
export async function accessToken() {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

// Supabase Auth 오류 → 한국어 안내
export function authErrorMessage(error) {
  const byCode = {
    invalid_credentials: '이메일 또는 비밀번호가 올바르지 않아요.',
    email_not_confirmed: '이메일 인증이 아직 안 됐어요. 메일함의 인증 링크를 눌러 주세요.',
    user_already_exists: '이미 가입된 이메일이에요. 로그인해 주세요.',
    email_exists: '이미 가입된 이메일이에요. 로그인해 주세요.',
    weak_password: '비밀번호가 너무 약해요. 더 길고 복잡하게 정해 주세요.',
    over_email_send_rate_limit: '인증 메일 발송 한도를 넘었어요. 잠시 후 다시 시도해 주세요.',
    over_request_rate_limit: '요청이 너무 많아요. 잠시 후 다시 시도해 주세요.',
    email_address_invalid: '사용할 수 없는 이메일 주소예요.',
    signup_disabled: '현재 회원가입이 꺼져 있어요. (Supabase 설정 확인 필요)',
    otp_expired: '인증 링크가 만료됐어요. 같은 이메일로 다시 회원가입하면 새 인증 메일이 와요.',
  };
  return byCode[error?.code] ?? error?.message ?? '알 수 없는 오류가 발생했어요.';
}
