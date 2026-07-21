/* 그랬구나 — 웹 일기장 */

const $ = (s) => document.querySelector(s);

const KEY_ENTRIES = 'geuraetguna.entries';
const KEY_SETTINGS = 'geuraetguna.settings';
const DAYS = ['일', '월', '화', '수', '목', '금', '토'];

/* ── 저장소 ─────────────────────────────────────────── */
const store = {
  entries() {
    try { return JSON.parse(localStorage.getItem(KEY_ENTRIES)) || {}; }
    catch { return {}; }
  },
  setEntry(dateKey, text) {
    const all = store.entries();
    if (text.trim()) all[dateKey] = { text, updatedAt: Date.now() };
    else delete all[dateKey];           // 다 지우면 그 날 기록도 지운다
    localStorage.setItem(KEY_ENTRIES, JSON.stringify(all));
  },
  settings() {
    const base = { notifyOn: false, notifyTime: '21:30', lastNotified: '' };
    try { return Object.assign(base, JSON.parse(localStorage.getItem(KEY_SETTINGS))); }
    catch { return base; }
  },
  setSettings(patch) {
    const next = Object.assign(store.settings(), patch);
    localStorage.setItem(KEY_SETTINGS, JSON.stringify(next));
    syncToSW();
    return next;
  },
};

/**
 * 서비스 워커는 localStorage를 못 읽는다.
 * 알림 판단에 필요한 것만 추려서 워커 쪽에 복사해둔다.
 */
async function syncToSW() {
  const reg = await navigator.serviceWorker?.getRegistration();
  if (!reg || !reg.active) return;

  const s = store.settings();
  const written = Object.keys(store.entries()).sort().pop() || '';

  reg.active.postMessage({
    type: 'settings',
    settings: {
      notifyOn: s.notifyOn,
      notifyTime: s.notifyTime,
      lastNotified: s.lastNotified,
      lastWritten: written,
    },
  });
}

/* ── 날짜 도우미 ────────────────────────────────────── */
/** 로컬 시간 기준 'YYYY-MM-DD' (toISOString은 UTC라 날짜가 밀린다) */
function keyOf(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function labelOf(dateKey) {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return `${y}년 ${m}월 ${d}일 ${DAYS[dt.getDay()]}요일`;
}

const todayKey = () => keyOf(new Date());

/* ── 상태 ───────────────────────────────────────────── */
let viewing = todayKey();

/* ── 입장 화면 ──────────────────────────────────────── */
$('#welcome-date').textContent = labelOf(todayKey());
$('#comfort-text').textContent = comfortFor(todayKey());

$('#enter').addEventListener('click', () => {
  $('#welcome').classList.add('leaving');
  setTimeout(() => {
    $('#welcome').classList.add('hidden');
    $('#diary').classList.remove('hidden');
    $('#editor').focus();
  }, 620);
});

/* ── 에디터 ─────────────────────────────────────────── */
const editor = $('#editor');
const savehint = $('#savehint');
let saveTimer = null;
let hintTimer = null;

function openDate(dateKey) {
  viewing = dateKey;
  const entry = store.entries()[dateKey];
  editor.value = entry ? entry.text : '';

  const isToday = dateKey === todayKey();
  $('#editor-date').textContent = labelOf(dateKey);
  $('#greeting').textContent = isToday ? '오늘은 어땠어?' : '그날은 이랬구나';
  $('#btn-today').classList.toggle('hidden', isToday);

  renderList();
  updateNudge();
}

editor.addEventListener('input', () => {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    store.setEntry(viewing, editor.value);
    flashHint('저장했어요');
    renderList();
    updateNudge();
    syncToSW();
  }, 600);
});

// 탭을 닫거나 가릴 때 미처 못 넘긴 내용까지 확실히 저장
window.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    clearTimeout(saveTimer);
    store.setEntry(viewing, editor.value);
  } else {
    catchUpNotification();
  }
});

function flashHint(text) {
  savehint.textContent = text;
  savehint.classList.add('show');
  clearTimeout(hintTimer);
  hintTimer = setTimeout(() => savehint.classList.remove('show'), 1600);
}

$('#btn-today').addEventListener('click', () => openDate(todayKey()));

/* ── 지난 기록 ──────────────────────────────────────── */
function renderList() {
  const all = store.entries();
  const keys = Object.keys(all).sort().reverse().filter((k) => k !== todayKey());
  const list = $('#list');

  list.innerHTML = '';
  $('#empty').classList.toggle('hidden', keys.length > 0);
  $('#count').textContent = keys.length ? `${keys.length}일` : '';

  for (const k of keys) {
    const li = document.createElement('li');
    li.className = k === viewing ? 'active' : '';

    const date = document.createElement('p');
    date.className = 'li-date';
    date.textContent = labelOf(k);

    const text = document.createElement('p');
    text.className = 'li-text';
    text.textContent = all[k].text;

    li.append(date, text);
    li.addEventListener('click', () => {
      clearTimeout(saveTimer);
      store.setEntry(viewing, editor.value);   // 옮기기 전 현재 글 저장
      openDate(k);
      editor.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
    list.appendChild(li);
  }
}

/* ── 돌아오라는 한마디 ──────────────────────────────── */
function updateNudge() {
  const nudge = $('#nudge');
  const written = (store.entries()[todayKey()] || {}).text;
  const show = viewing === todayKey() && !written && pastNotifyTime();

  nudge.classList.toggle('hidden', !show);
  if (show) nudge.textContent = '오늘은 아직 비어 있어요. 한 줄이라도 괜찮아요.';
}

/** 오늘의 알림 시각이 이미 지났는지 */
function pastNotifyTime() {
  const [h, m] = store.settings().notifyTime.split(':').map(Number);
  const now = new Date();
  return now.getHours() * 60 + now.getMinutes() >= h * 60 + m;
}

/* ── 설정 시트 ──────────────────────────────────────── */
const sheet = $('#sheet');
const sheetBg = $('#sheet-bg');

function openSheet() {
  const s = store.settings();
  $('#notify-on').checked = s.notifyOn && Notification.permission === 'granted';
  $('#notify-time').value = s.notifyTime;
  updateNote();
  showBackupNote('');
  sheet.classList.remove('hidden');
  sheetBg.classList.remove('hidden');
}

function closeSheet() {
  sheet.classList.add('hidden');
  sheetBg.classList.add('hidden');
}

$('#btn-settings').addEventListener('click', openSheet);
$('#sheet-close').addEventListener('click', closeSheet);
sheetBg.addEventListener('click', closeSheet);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !sheet.classList.contains('hidden')) closeSheet();
});

function updateNote() {
  const note = $('#notify-note');
  note.classList.remove('warn');

  if (!('Notification' in window)) {
    note.textContent = '이 브라우저는 알림을 지원하지 않아요.';
    note.classList.add('warn');
    return;
  }
  if (Notification.permission === 'denied') {
    note.textContent = '브라우저에서 알림이 차단되어 있어요. 주소창 옆 자물쇠 아이콘에서 알림을 허용해주세요.';
    note.classList.add('warn');
    return;
  }
  note.textContent =
    '알림은 브라우저가 켜져 있을 때 가장 정확해요. 브라우저를 완전히 닫아두면 시간이 지나 다시 열었을 때 알려드립니다. ' +
    '홈 화면에 앱으로 설치해두면 더 잘 도착해요.';
}

$('#notify-on').addEventListener('change', async (e) => {
  if (!e.target.checked) {
    store.setSettings({ notifyOn: false });
    scheduleNext();
    return;
  }
  const ok = await ensurePermission();
  e.target.checked = ok;
  store.setSettings({ notifyOn: ok });
  updateNote();
  scheduleNext();
});

$('#notify-time').addEventListener('change', (e) => {
  store.setSettings({ notifyTime: e.target.value || '21:30' });
  scheduleNext();
  updateNudge();
  flashHint('알림 시각을 바꿨어요');
});

$('#btn-test').addEventListener('click', async () => {
  if (!(await ensurePermission())) { updateNote(); return; }
  notify('이렇게 알려드릴게요');
});

/* ── 백업: 내보내기 / 불러오기 ──────────────────────── */
const backupNote = $('#backup-note');

function showBackupNote(text, isWarn) {
  backupNote.textContent = text;
  backupNote.classList.toggle('warn', !!isWarn);
}

$('#btn-export').addEventListener('click', () => {
  clearTimeout(saveTimer);
  store.setEntry(viewing, editor.value);

  const entries = store.entries();
  const count = Object.keys(entries).length;
  if (!count) { showBackupNote('아직 내보낼 기록이 없어요.'); return; }

  const payload = {
    app: '그랬구나',
    version: 1,
    exportedAt: new Date().toISOString(),
    entries,
  };

  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8',
  });

  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `그랬구나-일기-${todayKey()}.json`;
  a.click();
  URL.revokeObjectURL(a.href);

  showBackupNote(`${count}일치를 파일로 내보냈어요.`);
});

$('#btn-import').addEventListener('click', () => $('#import-file').click());

$('#import-file').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';                 // 같은 파일을 다시 골라도 동작하도록
  if (!file) return;

  try {
    const incoming = parseBackup(await file.text());
    const result = mergeEntries(incoming);

    clearTimeout(saveTimer);
    openDate(viewing);                 // 지금 보던 날짜를 새 내용으로 다시 읽는다
    syncToSW();

    const parts = [`${result.added}일치를 불러왔어요`];
    if (result.updated) parts.push(`${result.updated}일은 더 최신 것으로 바꿨어요`);
    if (result.kept) parts.push(`${result.kept}일은 이미 있는 게 최신이라 그대로 뒀어요`);
    showBackupNote(parts.join('. ') + '.');
  } catch (err) {
    showBackupNote(`불러오지 못했어요: ${err.message}`, true);
  }
});

/** 백업 파일을 읽어 { 날짜: {text, updatedAt} } 형태로 정리한다 */
function parseBackup(raw) {
  let data;
  try { data = JSON.parse(raw); }
  catch { throw new Error('JSON 파일이 아닌 것 같아요'); }

  // 정식 백업 파일이면 entries 안에, 아니면 통째로 일기 묶음일 수도 있다
  const entries = data && typeof data === 'object' && data.entries ? data.entries : data;
  if (!entries || typeof entries !== 'object' || Array.isArray(entries)) {
    throw new Error('일기 형식이 아니에요');
  }

  const clean = {};
  for (const [key, value] of Object.entries(entries)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) continue;      // 날짜 키가 아니면 건너뛴다
    const text = typeof value === 'string' ? value : value && value.text;
    if (typeof text !== 'string' || !text.trim()) continue;
    const at = Number(value && value.updatedAt);
    clean[key] = { text, updatedAt: Number.isFinite(at) ? at : 0 };
  }

  if (!Object.keys(clean).length) throw new Error('불러올 일기가 없어요');
  return clean;
}

/**
 * 기존 일기를 지우지 않고 합친다.
 * 같은 날짜가 겹치면 updatedAt이 더 최신인 쪽을 남긴다.
 */
function mergeEntries(incoming) {
  const all = store.entries();
  let added = 0, updated = 0, kept = 0;

  for (const [key, entry] of Object.entries(incoming)) {
    const mine = all[key];
    if (!mine) { all[key] = entry; added++; }
    else if (entry.updatedAt > (mine.updatedAt || 0)) { all[key] = entry; updated++; }
    else kept++;
  }

  localStorage.setItem(KEY_ENTRIES, JSON.stringify(all));
  return { added, updated, kept };
}

/* ── 알림 ───────────────────────────────────────────── */
async function ensurePermission() {
  if (!('Notification' in window)) return false;
  if (Notification.permission === 'granted') return true;
  if (Notification.permission === 'denied') return false;
  return (await Notification.requestPermission()) === 'granted';
}

async function notify(title) {
  const opts = {
    body: '오늘 하루는 어땠어요? 한 줄만 적어두고 가요.',
    icon: 'icons/icon-192.png',
    badge: 'icons/icon-192.png',
    tag: 'geuraetguna-daily',      // 같은 태그라 중복으로 쌓이지 않는다
    renotify: true,
    data: { url: location.href },
  };

  // 서비스 워커로 띄워야 탭이 닫혀 있어도 클릭 처리가 된다
  const reg = await navigator.serviceWorker?.getRegistration();
  if (reg) reg.showNotification(title, opts);
  else new Notification(title, opts);
}

let notifyTimer = null;

/** 다음 알림 시각까지 타이머를 건다 (탭이 열려 있는 동안 유효) */
function scheduleNext() {
  clearTimeout(notifyTimer);
  const s = store.settings();
  if (!s.notifyOn || Notification.permission !== 'granted') return;

  const [h, m] = s.notifyTime.split(':').map(Number);
  const next = new Date();
  next.setHours(h, m, 0, 0);
  if (next <= new Date()) next.setDate(next.getDate() + 1);

  const delay = next - new Date();
  // setTimeout은 약 24.8일이 한계라, 하루치는 안전하다
  notifyTimer = setTimeout(() => {
    fireIfUnwritten();
    scheduleNext();
  }, delay);
}

function fireIfUnwritten() {
  const s = store.settings();
  const today = todayKey();
  if (s.lastNotified === today) return;                 // 오늘은 이미 알렸다
  if ((store.entries()[today] || {}).text) return;      // 이미 썼으면 방해하지 않는다

  store.setSettings({ lastNotified: today });
  notify('오늘의 한 줄');
}

/** 알림 시각이 지난 뒤에 들어온 경우, 뒤늦게라도 한 번 알려준다 */
function catchUpNotification() {
  const s = store.settings();
  if (!s.notifyOn || Notification.permission !== 'granted') return;
  if (!pastNotifyTime()) return;
  fireIfUnwritten();
  updateNudge();
}

/* ── 서비스 워커 ────────────────────────────────────── */
if ('serviceWorker' in navigator) {
  window.addEventListener('load', async () => {
    try {
      const reg = await navigator.serviceWorker.register('sw.js');
      await navigator.serviceWorker.ready;
      syncToSW();

      // 설치형 PWA에서는 브라우저가 알아서 주기적으로 깨워준다 (지원 시)
      if ('periodicSync' in reg) {
        const status = await navigator.permissions.query({ name: 'periodic-background-sync' });
        if (status.state === 'granted') {
          await reg.periodicSync.register('geuraetguna-check', { minInterval: 12 * 60 * 60 * 1000 });
        }
      }
    } catch (err) {
      console.warn('서비스 워커 등록 실패:', err);
    }
  });

  // 워커가 "알림 시각 지났는지 봐줘"라고 물어오면 페이지가 판단한다
  navigator.serviceWorker.addEventListener('message', (e) => {
    if (e.data && e.data.type === 'check') catchUpNotification();
  });
}

/* ── 시작 ───────────────────────────────────────────── */
openDate(todayKey());
scheduleNext();
catchUpNotification();
