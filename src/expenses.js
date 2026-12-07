// AI 가계부 챗봇 화면: 대화로 지출을 기록하고, 저장된 지출을 카드로 보여 줍니다.
// DB나 Gemini에 직접 접속하지 않고 /api 서버만 호출합니다. (키는 모두 서버에만 있음)
import { supabase, accessToken, authErrorMessage } from './auth.js';

const $ = id => document.getElementById(id);
const chatEl = $('chat');
const cardsEl = $('cards');
const ledger = $('ledger');
const composer = $('composer');
const msgInput = $('msg');
const sendBtn = $('sendBtn');
const suggest = $('suggest');
const toast = $('toast');

const won = n => Number(n).toLocaleString('ko-KR') + '원';
const GREETING = '안녕하세요! 지출을 말로 알려 주시면 가계부에 기록해 드릴게요.\n예) "점심 김치찌개 9000원", "어제 택시 12,500원"\n"이번 달 얼마 썼어?"처럼 물어보셔도 돼요.';
const MAX_KEEP = 60;    // 새로고침해도 남겨 둘 대화 수
const HISTORY_FOR_AI = 12;

let items = [];          // 저장된 지출 (최신순)
let messages = [];       // { role: 'user' | 'ai', text, time, saved?, error? }
let sending = false;
let currentUserId = null;

function today(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 10);
}

// "2026-12-03" → "오늘" / "어제" / "12월 3일 (목)"
function dayLabel(date) {
  if (date === today()) return '오늘';
  if (date === today(-1)) return '어제';
  const d = new Date(date + 'T00:00:00');
  const base = `${d.getMonth() + 1}월 ${d.getDate()}일 (${'일월화수목금토'[d.getDay()]})`;
  return (d.getFullYear() !== new Date().getFullYear() ? d.getFullYear() + '년 ' : '') + base;
}

const clock = t => new Date(t).toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' });

let toastTimer;
function showMsg(text, isError = false) {
  toast.textContent = text;
  toast.classList.toggle('error', isError);
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), isError ? 4000 : 2500);
}

// API 호출: 로그인 토큰을 함께 보냄. 401이면 로그아웃 처리 후 로그인 화면으로.
async function api(path, options = {}) {
  const token = await accessToken();
  if (!token) {
    showSignedOut();
    throw new Error('로그인이 필요합니다.');
  }
  const res = await fetch(path, {
    ...options,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
  });
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) {
    await supabase.auth.signOut({ scope: 'local' });
    setAuthMsg(data.error || '다시 로그인해 주세요.', true);
  }
  if (!res.ok) throw new Error(data.error || `요청 실패 (${res.status})`);
  return data;
}

// ── 저장된 지출 카드 ─────────────────────────────────────

function renderCards(newIds = new Set()) {
  const month = today().slice(0, 7);
  $('monthTotal').textContent = won(items.filter(i => i.date.startsWith(month)).reduce((s, i) => s + Number(i.amount), 0));
  cardsEl.innerHTML = '';
  if (items.length === 0) {
    const li = document.createElement('li');
    li.className = 'cards-empty';
    li.textContent = '아직 저장된 지출이 없어요. 아래에 말로 적어 보세요.';
    cardsEl.appendChild(li);
    return;
  }
  for (const item of items) {
    const li = document.createElement('li');
    li.className = 'card' + (newIds.has(item.id) ? ' new' : '');
    li.innerHTML = `
      <div class="info"><div class="desc"></div><div class="sub"></div></div>
      <div class="amount num"></div>
      <button type="button" class="del" aria-label="삭제" title="삭제">✕</button>`;
    // 사용자 입력은 textContent로 넣어 HTML 삽입을 막음
    li.querySelector('.desc').textContent = item.description;
    li.querySelector('.sub').textContent = `${dayLabel(item.date)} · ${item.category || '기타'}`;
    li.querySelector('.amount').textContent = won(item.amount);
    li.querySelector('.del').addEventListener('click', () => removeItem(item, li));
    cardsEl.appendChild(li);
  }
  if (newIds.size) {
    cardsEl.scrollTop = 0;
    setTimeout(() => cardsEl.querySelectorAll('.card.new').forEach(c => c.classList.remove('new')), 2500);
  }
}

async function loadList(newIds) {
  try {
    items = await api('/api/expenses'); // 서버가 최신 날짜순으로 보내 줌
    renderCards(newIds);
  } catch (err) {
    cardsEl.innerHTML = '';
    const li = document.createElement('li');
    li.className = 'cards-empty';
    li.textContent = '지출 내역을 불러오지 못했어요: ' + err.message;
    cardsEl.appendChild(li);
  }
}

async function removeItem(item, li) {
  if (!confirm(`이 지출을 삭제할까요?\n\n${item.date} · ${item.description}\n${won(item.amount)}`)) return;
  li.querySelector('.del').disabled = true;
  try {
    await api(`/api/expenses/${item.id}`, { method: 'DELETE' });
    showMsg('삭제했어요.');
  } catch (err) {
    showMsg(err.message, true);
  }
  await loadList();
}

$('toggleLedger').addEventListener('click', e => {
  const collapsed = ledger.classList.toggle('collapsed');
  e.currentTarget.textContent = collapsed ? '펼치기' : '접기';
  e.currentTarget.setAttribute('aria-expanded', String(!collapsed));
});

// ── 대화 ─────────────────────────────────────────────

const storeKey = () => `chat:${currentUserId}`;
function persist() {
  try { sessionStorage.setItem(storeKey(), JSON.stringify(messages.slice(-MAX_KEEP))); } catch {}
}
function restore() {
  try { messages = JSON.parse(sessionStorage.getItem(storeKey())) || []; } catch { messages = []; }
  if (messages.length === 0) messages.push({ role: 'ai', text: GREETING, time: Date.now() });
}

function messageEl(m) {
  const row = document.createElement('div');
  row.className = `msg ${m.role}` + (m.error ? ' error' : '');
  const stack = document.createElement('div');
  stack.className = 'stack';
  if (m.role === 'ai') {
    const avatar = document.createElement('div');
    avatar.className = 'avatar';
    avatar.textContent = 'AI';
    avatar.setAttribute('aria-hidden', 'true');
    const name = document.createElement('div');
    name.className = 'name';
    name.textContent = '가계부 봇';
    row.appendChild(avatar);
    stack.appendChild(name);
  }
  const bubble = document.createElement('div');
  bubble.className = 'bubble';
  bubble.textContent = m.text;
  stack.appendChild(bubble);

  if (m.saved?.length) {
    const box = document.createElement('div');
    box.className = 'saved';
    const title = document.createElement('div');
    title.className = 'saved-title';
    title.textContent = `✓ ${m.saved.length}건 저장됨`;
    box.appendChild(title);
    for (const s of m.saved) {
      const r = document.createElement('div');
      r.className = 'saved-row';
      const left = document.createElement('span');
      left.textContent = `${dayLabel(s.date)} · ${s.description}`;
      const right = document.createElement('span');
      right.className = 'num';
      right.textContent = won(s.amount);
      r.append(left, right);
      box.appendChild(r);
    }
    stack.appendChild(box);
  }

  const time = document.createElement('span');
  time.className = 'time';
  time.textContent = clock(m.time);
  if (m.role === 'user') row.append(time, stack);
  else row.append(stack, time);
  return row;
}

const scrollToBottom = () => { chatEl.scrollTop = chatEl.scrollHeight; };

function renderChat() {
  chatEl.innerHTML = '';
  messages.forEach(m => chatEl.appendChild(messageEl(m)));
  suggest.hidden = messages.some(m => m.role === 'user');
  scrollToBottom();
}

function addMessage(m) {
  messages.push(m);
  chatEl.appendChild(messageEl(m));
  suggest.hidden = true;
  persist();
  scrollToBottom();
}

function showTyping() {
  const row = document.createElement('div');
  row.className = 'msg ai';
  row.id = 'typing';
  row.innerHTML = '<div class="avatar" aria-hidden="true">AI</div><div class="stack"><div class="bubble typing" aria-label="답변 작성 중"><i></i><i></i><i></i></div></div>';
  chatEl.appendChild(row);
  scrollToBottom();
}

async function send(text) {
  text = text.trim();
  if (!text || sending) return;
  sending = true;
  updateSendBtn();
  // 이번 메시지 전까지의 대화만 AI에게 맥락으로 전달 (오류 메시지는 제외)
  const history = messages.filter(m => !m.error).slice(-HISTORY_FOR_AI).map(({ role, text }) => ({ role, text }));
  addMessage({ role: 'user', text, time: Date.now() });
  msgInput.value = '';
  autoGrow();
  showTyping();
  try {
    const data = await api('/api/chat', { method: 'POST', body: JSON.stringify({ message: text, history, today: today() }) });
    $('typing')?.remove();
    addMessage({ role: 'ai', text: data.reply, time: Date.now(), saved: data.saved });
    if (data.saved?.length) await loadList(new Set(data.saved.map(s => s.id)));
  } catch (err) {
    $('typing')?.remove();
    addMessage({ role: 'ai', text: err.message || '문제가 생겼어요. 다시 시도해 주세요.', time: Date.now(), error: true });
  } finally {
    sending = false;
    updateSendBtn();
    msgInput.focus({ preventScroll: true });
  }
}

function autoGrow() {
  msgInput.style.height = 'auto';
  msgInput.style.height = Math.min(msgInput.scrollHeight, 120) + 'px';
}
function updateSendBtn() { sendBtn.disabled = sending || !msgInput.value.trim(); }

msgInput.addEventListener('input', () => { autoGrow(); updateSendBtn(); });
msgInput.addEventListener('keydown', e => {
  // 한글 입력 중(조합 중) Enter는 글자 확정이므로 전송하지 않음. Shift+Enter는 줄바꿈.
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
    e.preventDefault();
    send(msgInput.value);
  }
});
composer.addEventListener('submit', e => { e.preventDefault(); send(msgInput.value); });
suggest.addEventListener('click', e => { if (e.target.closest('button')) send(e.target.closest('button').textContent); });

// ── 로그인 · 회원가입 · 로그아웃 ─────────────────────────

const authForm = $('authForm');
const authEmail = $('authEmail');
const authPw = $('authPw');
const authPw2 = $('authPw2');
const authBtn = $('authBtn');
const authMsg = $('authMsg');
let authMode = 'login';

function setAuthMsg(text, isError = false) {
  authMsg.textContent = text;
  authMsg.classList.toggle('error', isError);
}

function setAuthMode(mode) {
  authMode = mode;
  $('tabLogin').setAttribute('aria-selected', mode === 'login');
  $('tabSignup').setAttribute('aria-selected', mode === 'signup');
  $('pw2Field').hidden = mode === 'login';
  authBtn.textContent = mode === 'login' ? '로그인' : '회원가입';
  authPw.autocomplete = mode === 'login' ? 'current-password' : 'new-password';
  $('authHint').textContent = mode === 'signup'
    ? '비밀번호는 8자 이상이에요. 가입하면 인증 메일이 발송되고, 메일의 링크를 눌러야 로그인할 수 있어요.' : '';
  setAuthMsg('');
}
$('tabLogin').addEventListener('click', () => setAuthMode('login'));
$('tabSignup').addEventListener('click', () => setAuthMode('signup'));

authForm.addEventListener('submit', async e => {
  e.preventDefault();
  const email = authEmail.value.trim();
  const password = authPw.value;
  if (!email || !authEmail.checkValidity()) return setAuthMsg('이메일 주소를 확인해 주세요.', true);
  if (password.length < 8) return setAuthMsg('비밀번호는 8자 이상이어야 해요.', true);
  if (authMode === 'signup' && password !== authPw2.value) return setAuthMsg('비밀번호 확인이 일치하지 않아요.', true);

  authBtn.disabled = true;
  setAuthMsg(authMode === 'login' ? '로그인 중…' : '가입 중…');
  try {
    if (authMode === 'login') {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) return setAuthMsg(authErrorMessage(error), true);
      authForm.reset();
      setAuthMsg('');
    } else {
      const { data, error } = await supabase.auth.signUp({
        email, password,
        options: { emailRedirectTo: `${location.origin}/expenses.html` },
      });
      if (error) return setAuthMsg(authErrorMessage(error), true);
      // 이미 가입된 이메일이면 Supabase가 (계정 존재 여부를 숨기려고) 성공처럼 응답하고 identities가 비어 있음
      if (data.user && data.user.identities?.length === 0) {
        return setAuthMsg('이미 가입된 이메일이에요. 로그인해 주세요.', true);
      }
      if (!data.session) {
        setAuthMode('login');
        authEmail.value = email;
        authPw.value = '';
        setAuthMsg(`${email} 로 인증 메일을 보냈어요. 메일의 링크를 누른 뒤 로그인해 주세요.`);
      }
    }
  } catch (err) {
    setAuthMsg('서버에 연결하지 못했어요: ' + err.message, true);
  } finally {
    authBtn.disabled = false;
  }
});

$('logoutBtn').addEventListener('click', async () => {
  $('logoutBtn').disabled = true;
  try { sessionStorage.removeItem(storeKey()); } catch {}
  await supabase.auth.signOut();
  $('logoutBtn').disabled = false;
  setAuthMsg('로그아웃했어요.');
});

const appParts = [ledger, chatEl, composer];

function showSignedIn(session) {
  $('userEmail').textContent = session.user.email;
  $('userBar').hidden = false;
  $('authCard').hidden = true;
  appParts.forEach(el => { el.hidden = false; });
  if (session.user.id !== currentUserId) { // 다른 계정으로 바뀌었을 때만 새로 불러옴 (토큰 갱신 때는 그대로)
    currentUserId = session.user.id;
    restore();
    renderChat();
    loadList();
  }
}

function showSignedOut() {
  currentUserId = null;
  items = [];
  messages = [];
  chatEl.innerHTML = '';
  cardsEl.innerHTML = '';
  $('userBar').hidden = true;
  appParts.forEach(el => { el.hidden = true; });
  suggest.hidden = true;
  $('authCard').hidden = false;
}

setAuthMode('login');

// 인증 메일 링크로 돌아왔을 때 오류가 있으면 안내하고 주소창 정리
{
  const params = new URLSearchParams(location.search + '&' + location.hash.slice(1));
  const code = params.get('error_code');
  if (params.get('error_description')) setAuthMsg(authErrorMessage({ code, message: params.get('error_description') }), true);
}

// 로그인 상태가 바뀔 때마다(처음 열 때 포함) 화면 전환
supabase.auth.onAuthStateChange((event, session) => {
  // 이 콜백 안에서 Supabase를 바로 다시 부르면 멈출 수 있어 다음 차례로 미룸
  setTimeout(() => {
    if (session) showSignedIn(session);
    else showSignedOut();
    if (/[?&#](code|error)/.test(location.href)) history.replaceState(null, '', location.pathname);
  }, 0);
});
