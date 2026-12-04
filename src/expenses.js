// 지출 화면 스크립트: DB에 직접 접속하지 않고, /api 서버만 호출합니다.
import { CATEGORIES, CATEGORY_NAMES, filterItems, monthlyTotals, toCSV } from './lib.js';
import { supabase, accessToken, authErrorMessage } from './auth.js';

const $ = id => document.getElementById(id);
const form = $('expenseForm');
const formTitle = $('formTitle');
const dateInput = $('date');
const amountInput = $('amount');
const descInput = $('desc');
const saveBtn = $('saveBtn');
const cancelBtn = $('cancelBtn');
const refreshBtn = $('refreshBtn');
const csvBtn = $('csvBtn');
const list = $('list');
const toast = $('toast');
const fFrom = $('fFrom');
const fTo = $('fTo');
const fCat = $('fCat');

let allItems = [];      // 서버에서 받은 전체 내역
let editingId = null;   // 수정 중인 항목 id (없으면 null)

const won = n => Number(n).toLocaleString('ko-KR') + '원';
const sum = arr => arr.reduce((s, i) => s + Number(i.amount), 0);
const catColor = Object.fromEntries(CATEGORIES);
const catOf = item => (catColor[item.category] ? item.category : '기타');

function today(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 10);
}

// "2026-12-03" → "오늘 · 12월 3일 (목)"
function dayLabel(date) {
  const d = new Date(date + 'T00:00:00');
  const base = `${d.getMonth() + 1}월 ${d.getDate()}일 (${'일월화수목금토'[d.getDay()]})`;
  if (date === today()) return '오늘 · ' + base;
  if (date === today(-1)) return '어제 · ' + base;
  return (d.getFullYear() !== new Date().getFullYear() ? d.getFullYear() + '년 ' : '') + base;
}

// "2026-02" → { from: "2026-02-01", to: "2026-02-28" }
function monthRange(month) {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(y, m, 0).getDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}` };
}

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

// ── 입력 폼 ─────────────────────────────────────────────

// 금액 입력 시 천 단위 쉼표 자동 표시
const setAmount = n => { amountInput.value = n ? Number(n).toLocaleString('ko-KR') : ''; };
amountInput.addEventListener('input', () => {
  setAmount(amountInput.value.replace(/\D/g, '').replace(/^0+/, '').slice(0, 10));
});

CATEGORIES.forEach(([name, color], i) => {
  const label = document.createElement('label');
  label.className = 'chip';
  label.style.setProperty('--c', color);
  label.innerHTML = `<input type="radio" name="category" value="${name}"${i === 0 ? ' checked' : ''}><span class="dot"></span>${name}`;
  $('cats').appendChild(label);
});
const selectedCategory = () => form.querySelector('input[name="category"]:checked')?.value || '기타';
const selectCategory = name => { form.querySelector(`input[name="category"][value="${name}"]`).checked = true; };

// 입력 모드로 되돌리기 (방금 고른 카테고리는 유지)
function resetForm() {
  const category = selectedCategory();
  editingId = null;
  form.reset();
  selectCategory(category);
  dateInput.value = today();
  formTitle.textContent = '지출 입력';
  saveBtn.textContent = '저장하기';
  cancelBtn.hidden = true;
}

function startEdit(item) {
  editingId = item.id;
  dateInput.value = item.date;
  setAmount(item.amount);
  descInput.value = item.description ?? '';
  selectCategory(catOf(item));
  formTitle.textContent = '지출 수정';
  saveBtn.textContent = '수정하기';
  cancelBtn.hidden = false;
  renderAll();
  form.scrollIntoView({ behavior: 'smooth', block: 'center' });
  amountInput.focus({ preventScroll: true });
}

function cancelEdit() {
  resetForm();
  renderAll();
}

cancelBtn.addEventListener('click', cancelEdit);
form.addEventListener('keydown', e => { if (e.key === 'Escape' && editingId !== null) cancelEdit(); });

form.addEventListener('submit', async e => {
  e.preventDefault();
  const amount = Number(amountInput.value.replace(/\D/g, ''));
  const description = descInput.value.trim();
  if (!amount) return showMsg('금액을 1원 이상 입력해 주세요.', true);
  if (!description) return showMsg('내용을 입력해 주세요.', true);

  const body = JSON.stringify({ date: dateInput.value, amount, description, category: selectedCategory() });
  const id = editingId;
  saveBtn.disabled = true;
  saveBtn.textContent = id !== null ? '수정 중…' : '저장 중…';
  try {
    if (id !== null) await api(`/api/expenses/${id}`, { method: 'PATCH', body });
    else await api('/api/expenses', { method: 'POST', body });
    resetForm();
    amountInput.focus();
    showMsg(id !== null ? '수정되었습니다!' : '저장되었습니다!');
    await loadList();
  } catch (err) {
    showMsg(err.message, true);
    saveBtn.textContent = editingId !== null ? '수정하기' : '저장하기';
  } finally {
    saveBtn.disabled = false;
  }
});

// ── 삭제 ─────────────────────────────────────────────

async function removeItem(item, li) {
  if (!confirm(`이 지출을 삭제할까요?\n\n${item.date} · ${catOf(item)} · ${item.description}\n${won(item.amount)}\n\n삭제하면 되돌릴 수 없어요.`)) return;
  li.querySelectorAll('button').forEach(b => (b.disabled = true));
  try {
    await api(`/api/expenses/${item.id}`, { method: 'DELETE' });
    if (editingId === item.id) resetForm();
    showMsg('삭제되었습니다.');
  } catch (err) {
    showMsg(err.message, true);
  }
  await loadList(); // 성공·실패와 관계없이 서버 기준으로 목록 다시 불러오기
}

// ── 화면 그리기 ─────────────────────────────────────────

function renderBreakdown(monthItems) {
  const box = $('breakdown'), bar = $('bar'), legend = $('legend');
  const total = sum(monthItems);
  box.hidden = total === 0;
  bar.innerHTML = legend.innerHTML = '';
  if (!total) return;
  const rows = CATEGORIES
    .map(([name, color]) => ({ name, color, value: sum(monthItems.filter(i => catOf(i) === name)) }))
    .filter(r => r.value > 0)
    .sort((a, b) => b.value - a.value);
  for (const r of rows) {
    const pct = Math.round((r.value / total) * 100);
    const seg = document.createElement('span');
    seg.style.setProperty('--c', r.color);
    seg.style.flex = r.value;
    seg.title = `${r.name} ${won(r.value)} (${pct}%)`;
    bar.appendChild(seg);
    const item = document.createElement('div');
    item.innerHTML = `<span class="dot" style="--c:${r.color}"></span>${r.name} <b>${won(r.value)}</b> ${pct}%`;
    legend.appendChild(item);
  }
  bar.setAttribute('aria-label', '이번 달 카테고리별 지출: ' +
    rows.map(r => `${r.name} ${Math.round((r.value / total) * 100)}%`).join(', '));
}

// 상단 요약은 검색 조건과 상관없이 항상 전체 기준
function renderSummary(items) {
  const monthItems = items.filter(i => i.date.startsWith(today().slice(0, 7)));
  $('monthTotal').textContent = won(sum(monthItems));
  $('todayTotal').textContent = won(sum(items.filter(i => i.date === today())));
  $('monthCount').textContent = monthItems.length + '건';
  renderBreakdown(monthItems);
}

function showEmpty(text) {
  list.innerHTML = '';
  const p = document.createElement('p');
  p.className = 'empty';
  p.textContent = text;
  list.appendChild(p);
}

const currentFilter = () => ({ from: fFrom.value, to: fTo.value, category: fCat.value });
const isFiltering = f => Boolean(f.from || f.to || f.category);

function renderList(items, f) {
  const filtering = isFiltering(f);
  $('totalLabel').textContent = filtering ? '검색 결과' : '전체';
  $('total').textContent = won(sum(items));
  const info = $('resultInfo');
  const badRange = f.from && f.to && f.from > f.to;
  info.classList.toggle('warn', Boolean(badRange));
  info.textContent = badRange ? '시작일이 종료일보다 늦어요.' : filtering ? `${items.length}건이 검색됐어요.` : '';

  if (allItems.length === 0) return showEmpty('아직 저장된 지출이 없어요.');
  if (items.length === 0) return showEmpty('조건에 맞는 지출이 없어요.');

  // 서버가 최신 날짜순으로 보내 주므로 순서대로 날짜별로 묶기
  const groups = new Map();
  for (const i of items) groups.has(i.date) ? groups.get(i.date).push(i) : groups.set(i.date, [i]);

  list.innerHTML = '';
  groups.forEach((dayItems, date) => {
    const head = document.createElement('div');
    head.className = 'day-head';
    head.innerHTML = `<strong>${dayLabel(date)}</strong><span>${won(sum(dayItems))}</span>`;
    const ul = document.createElement('ul');
    for (const item of dayItems) {
      const li = document.createElement('li');
      li.style.setProperty('--c', catColor[catOf(item)]); // 카드 왼쪽 색 띠
      li.classList.toggle('editing', item.id === editingId);
      li.innerHTML = `
        <div class="info">
          <span class="badge">${catOf(item)}</span>
          <div class="desc"></div>
        </div>
        <div class="amount"></div>
        <button class="edit" aria-label="수정" title="수정">✎</button>
        <button class="del" aria-label="삭제" title="삭제">✕</button>`;
      // 사용자 입력은 textContent로 넣어 HTML 삽입을 막음
      li.querySelector('.desc').textContent = item.description ?? '';
      li.querySelector('.amount').textContent = won(item.amount);
      li.querySelector('.edit').addEventListener('click', () => startEdit(item));
      li.querySelector('.del').addEventListener('click', () => removeItem(item, li));
      ul.appendChild(li);
    }
    list.append(head, ul);
  });
}

// 월별 합계: 카테고리 조건만 반영 (월을 누르면 그 달로 날짜 검색)
function renderMonths(items, f) {
  const box = $('months');
  $('monthNote').textContent = f.category ? `${f.category} 기준` : '전체 카테고리';
  box.innerHTML = '';
  const rows = monthlyTotals(items);
  if (rows.length === 0) {
    box.innerHTML = '<p class="empty">표시할 데이터가 없어요.</p>';
    return;
  }
  const max = Math.max(...rows.map(r => r.total));
  for (const r of rows) {
    const [y, m] = r.month.split('-');
    const range = monthRange(r.month);
    const active = f.from === range.from && f.to === range.to;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'month-row' + (active ? ' active' : '');
    btn.title = active ? '날짜 검색 해제' : `${y}년 ${Number(m)}월 내역만 보기`;
    btn.setAttribute('aria-pressed', active);
    btn.innerHTML = `
      <span class="m-label">${y}년 ${Number(m)}월<small>${r.count}건</small></span>
      <span class="m-track"><span class="m-fill" style="width:${((r.total / max) * 100).toFixed(1)}%"></span></span>
      <span class="m-total">${won(r.total)}</span>`;
    btn.addEventListener('click', () => {
      fFrom.value = active ? '' : range.from;
      fTo.value = active ? '' : range.to;
      renderAll();
    });
    box.appendChild(btn);
  }
}

function renderAll() {
  const f = currentFilter();
  renderSummary(allItems);
  renderList(filterItems(allItems, f), f);
  renderMonths(filterItems(allItems, { category: f.category }), f);
}

// ── 불러오기 · 검색 · 백업 ─────────────────────────────

async function loadList() {
  refreshBtn.disabled = true;
  refreshBtn.textContent = '불러오는 중…';
  try {
    allItems = await api('/api/expenses');
    if (editingId !== null && !allItems.some(i => i.id === editingId)) resetForm(); // 수정 중 항목이 사라졌으면
    renderAll();
  } catch (err) {
    showEmpty('목록을 불러오지 못했습니다: ' + err.message);
  } finally {
    refreshBtn.disabled = false;
    refreshBtn.textContent = '새로고침';
  }
}

CATEGORY_NAMES.forEach(name => fCat.add(new Option(name, name)));
[fFrom, fTo, fCat].forEach(el => {
  el.addEventListener('input', renderAll);
  el.addEventListener('change', renderAll);
});
$('fReset').addEventListener('click', () => {
  fFrom.value = fTo.value = fCat.value = '';
  renderAll();
});

csvBtn.addEventListener('click', async () => {
  await loadList(); // 백업 직전에 최신 데이터로
  if (allItems.length === 0) return showMsg('백업할 지출이 없어요.', true);
  // ﻿(BOM)를 붙여야 엑셀에서 한글이 깨지지 않음
  const blob = new Blob(['﻿' + toCSV(allItems)], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `가계부_백업_${today()}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  showMsg(`전체 ${allItems.length}건을 CSV 파일로 저장했어요.`);
});

refreshBtn.addEventListener('click', loadList);

// ── 로그인 · 회원가입 · 로그아웃 ─────────────────────────

const authForm = $('authForm');
const authEmail = $('authEmail');
const authPw = $('authPw');
const authPw2 = $('authPw2');
const authBtn = $('authBtn');
const authMsg = $('authMsg');
let authMode = 'login';
let currentUserId = null;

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
  await supabase.auth.signOut();
  $('logoutBtn').disabled = false;
  setAuthMsg('로그아웃했어요.');
});

function showSignedIn(session) {
  $('userEmail').textContent = session.user.email;
  $('userBar').hidden = false;
  $('authCard').hidden = true;
  $('app').hidden = false;
  if (session.user.id !== currentUserId) { // 다른 계정으로 바뀌었을 때만 새로 불러옴 (토큰 갱신 때는 그대로)
    currentUserId = session.user.id;
    resetForm();
    fFrom.value = fTo.value = fCat.value = '';
    loadList();
  }
}

function showSignedOut() {
  currentUserId = null;
  allItems = [];
  editingId = null;
  list.innerHTML = '';
  $('userBar').hidden = true;
  $('app').hidden = true;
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

dateInput.value = today();
