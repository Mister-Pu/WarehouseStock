/* ==========================================================================
   Smart Warehouse v3.0.0 — Core Module (Production Only)
   Paired with: Code.gs v4.3 (Google Apps Script)
   Responsibilities: Config, RBAC 5 Roles, Safe Storage, Network/API,
                     Auth/Session, Date DD-MM-YYYY Utilities, Shell & Routing
   ========================================================================== */

const APP_VERSION = 'v3.0.0';
const LS_API = 'wh_api_url';
const LS_SESSION = 'wh_session_v3';
const API_TIMEOUT_MS = 45000;

/* ==================== SAFE STORAGE WRAPPER ==================== */
const safeStorage = (() => {
  const mem = {};
  return {
    get(key) {
      try { return window.localStorage.getItem(key); }
      catch (e) { return Object.prototype.hasOwnProperty.call(mem, key) ? mem[key] : null; }
    },
    set(key, val) {
      try { window.localStorage.setItem(key, String(val)); }
      catch (e) { mem[key] = String(val); }
    },
    remove(key) {
      try { window.localStorage.removeItem(key); }
      catch (e) { delete mem[key]; }
    }
  };
})();

/* ==================== RBAC 5 ROLES (+ LEGACY FALLBACK) ==================== */
const ROLE_CONFIG = {
  ADMIN: {
    label: 'ADMIN',
    badgeClass: 'bg-purple-100 text-purple-700',
    dotClass: 'bg-purple-400',
    defaultView: 'home',
    views: ['home', 'dashboard', 'stock-in', 'balance', 'stock-out', 'logistic', 'report', 'master', 'settings'],
    nav: [
      { view: 'home', icon: 'fa-house', label: 'หน้าหลัก' },
      { view: 'stock-in', icon: 'fa-box-open', label: 'Stock In' },
      { view: 'balance', icon: 'fa-boxes-stacked', label: 'Balance' },
      { view: 'stock-out', icon: 'fa-truck-fast', label: 'Stock Out' },
      { view: 'logistic', icon: 'fa-clipboard-list', label: 'LD' },
      { view: 'report', icon: 'fa-chart-column', label: 'Report' }
    ]
  },
  EXECUTIVE: {
    label: 'EXECUTIVE',
    badgeClass: 'bg-indigo-100 text-indigo-700',
    dotClass: 'bg-indigo-400',
    defaultView: 'dashboard',
    views: ['home', 'dashboard', 'balance', 'logistic', 'report', 'master', 'settings'],
    nav: [
      { view: 'dashboard', icon: 'fa-chart-pie', label: 'Dashboard' },
      { view: 'balance', icon: 'fa-boxes-stacked', label: 'Balance' },
      { view: 'logistic', icon: 'fa-clipboard-list', label: 'LD' },
      { view: 'report', icon: 'fa-chart-column', label: 'Report' },
      { view: 'settings', icon: 'fa-gear', label: 'บัญชี' }
    ]
  },
  LOGISTIC: {
    label: 'LOGISTIC',
    badgeClass: 'bg-sky-100 text-sky-700',
    dotClass: 'bg-sky-400',
    defaultView: 'logistic',
    views: ['home', 'logistic', 'master', 'settings'],
    nav: [
      { view: 'logistic', icon: 'fa-clipboard-list', label: 'เอกสาร LD' },
      { view: 'master', icon: 'fa-barcode', label: 'Master' },
      { view: 'settings', icon: 'fa-gear', label: 'บัญชี' }
    ]
  },
  STOCK_IN: {
    label: 'STOCK IN',
    badgeClass: 'bg-emerald-100 text-emerald-700',
    dotClass: 'bg-emerald-400',
    defaultView: 'stock-in',
    views: ['home', 'stock-in', 'balance', 'settings'],
    nav: [
      { view: 'stock-in', icon: 'fa-box-open', label: 'รับเข้าสินค้า' },
      { view: 'balance', icon: 'fa-boxes-stacked', label: 'Balance' },
      { view: 'settings', icon: 'fa-gear', label: 'บัญชี' }
    ]
  },
  STOCK_OUT: {
    label: 'STOCK OUT',
    badgeClass: 'bg-orange-100 text-orange-700',
    dotClass: 'bg-orange-400',
    defaultView: 'stock-out',
    views: ['home', 'stock-out', 'balance', 'report', 'settings'],
    nav: [
      { view: 'stock-out', icon: 'fa-truck-fast', label: 'จ่ายออก' },
      { view: 'balance', icon: 'fa-boxes-stacked', label: 'Balance' },
      { view: 'report', icon: 'fa-file-lines', label: 'ประวัติจ่าย' },
      { view: 'settings', icon: 'fa-gear', label: 'บัญชี' }
    ]
  },
  STAFF: {
    label: 'STAFF',
    badgeClass: 'bg-teal-100 text-teal-700',
    dotClass: 'bg-teal-400',
    defaultView: 'home',
    views: ['home', 'stock-in', 'balance', 'stock-out', 'report', 'settings'],
    nav: [
      { view: 'home', icon: 'fa-house', label: 'หน้าหลัก' },
      { view: 'stock-in', icon: 'fa-box-open', label: 'Stock In' },
      { view: 'balance', icon: 'fa-boxes-stacked', label: 'Balance' },
      { view: 'stock-out', icon: 'fa-truck-fast', label: 'Stock Out' },
      { view: 'report', icon: 'fa-chart-column', label: 'Report' }
    ]
  },
  VIEWER: {
    label: 'VIEWER',
    badgeClass: 'bg-slate-200 text-slate-700',
    dotClass: 'bg-slate-400',
    defaultView: 'home',
    views: ['home', 'dashboard', 'balance', 'logistic', 'report', 'master', 'settings'],
    nav: [
      { view: 'home', icon: 'fa-house', label: 'หน้าหลัก' },
      { view: 'balance', icon: 'fa-boxes-stacked', label: 'Balance' },
      { view: 'logistic', icon: 'fa-clipboard-list', label: 'LD' },
      { view: 'report', icon: 'fa-chart-column', label: 'Report' },
      { view: 'settings', icon: 'fa-gear', label: 'บัญชี' }
    ]
  }
};

/* ==================== GLOBAL APPLICATION STATE ==================== */
const state = {
  apiUrl: (safeStorage.get(LS_API) || '').trim(),
  session: null,
  scriptVersion: '',
  lastSync: '',

  // Server datasets
  master: [],
  lots: [],
  transactions: [],
  ldPlans: [],
  pendingTrips: [],
  slocItems: [],
  slocSelectedIds: [],
  adjustReasons: [],
  users: [],
  dbStats: null,

  // Admin backup & offline archive
  backedUpYears: {},
  offlineArchive: null,

  // Active UI state
  view: 'home',
  stockInTab: 'entry',
  balFilter: 'all',
  ldViewMode: 'trips',
  expandedTrips: {},
  reportTab: 'tx',

  // Stock In & Out working carts
  selectedIn: null,
  selectedOut: null,
  cartIn: [],
  cartOut: [],

  // Stock Out 3-step Blind Verification state
  outStep: 1,
  outBlind: {
    tripKey: '',
    selectedDeliveries: [],
    verifyAttempts: 0,
    lastResult: null,
    revealedOverride: false
  },

  // Runtime guards & hardware
  busyLocks: {},
  deferredInstallPrompt: null,
  scanner: null,
  scannerTarget: 'in'
};

/* ==================== CORE UTILITIES ==================== */
const $ = id => document.getElementById(id);

/** Escapes HTML text & attribute values safely */
function esc(s) {
  return String(s === null || s === undefined ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Encodes a string safely for inline JS string arguments */
function escJs(s) {
  return String(s === null || s === undefined ? '' : s)
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/"/g, '&quot;')
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n');
}

function parseN(v) {
  const s = String(v === null || v === undefined ? '' : v).replace(/,/g, '').trim();
  if (!s || s === '-') return 0;
  const n = parseFloat(s);
  return Number.isNaN(n) ? 0 : n;
}

const fmtNum = n => Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });
const fmtTon = n => Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pad2 = n => String(parseInt(n, 10)).padStart(2, '0');

function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function nowIso() {
  const d = new Date();
  return `${todayStr()} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

function nowTimeStr() {
  return new Date().toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' });
}

/** Normalizes Excel serial, DD-MM-YY, DD-MM-YYYY (CE/BE), or YYYY-MM-DD into YYYY-MM-DD */
function normalizeClientDate(v) {
  if (v === null || v === undefined || v === '') return '';
  if (typeof v === 'number' && v > 20000 && v < 80000) {
    const dt = new Date(Math.round((v - 25569) * 86400 * 1000));
    if (!Number.isNaN(dt.getTime())) {
      return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
    }
  }
  const s = String(v).replace(/^'+/, '').trim();
  if (!s) return '';

  let m = s.match(/^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})/);
  if (m) {
    let yr = parseInt(m[1], 10);
    if (yr > 2400) yr -= 543;
    return `${yr}-${pad2(m[2])}-${pad2(m[3])}`;
  }
  m = s.match(/^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{4})/);
  if (m) {
    let yr = parseInt(m[3], 10);
    if (yr > 2400) yr -= 543;
    return `${yr}-${pad2(m[2])}-${pad2(m[1])}`;
  }
  m = s.match(/^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{2})$/);
  if (m) {
    return `${2000 + parseInt(m[3], 10)}-${pad2(m[2])}-${pad2(m[1])}`;
  }
  return s.slice(0, 10);
}

/** Standard display format across the entire app: DD-MM-YYYY */
function fmtDateTH(val) {
  if (!val) return '-';
  const iso = normalizeClientDate(val);
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : String(val);
}

/** Standard timestamp display format: DD-MM-YYYY HH:mm:ss */
function fmtDateTimeTH(val) {
  if (!val) return '-';
  const s = String(val).trim();
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}:\d{2}(?::\d{2})?)/);
  if (m) return `${m[3]}-${m[2]}-${m[1]} ${m[4]}`;
  return fmtDateTH(s);
}

function diffDays(dateStr, refStr) {
  const a = normalizeClientDate(dateStr);
  const b = normalizeClientDate(refStr || todayStr());
  if (!a || !b) return 0;
  const d1 = new Date(a + 'T00:00:00');
  const d2 = new Date(b + 'T00:00:00');
  if (Number.isNaN(d1.getTime()) || Number.isNaN(d2.getTime())) return 0;
  return Math.max(0, Math.floor((d2 - d1) / 86400000));
}

function getMasterByMat(mat) {
  const k = String(mat || '').trim().toUpperCase();
  return state.master.find(m => String(m.material || '').trim().toUpperCase() === k);
}

function calcTons(material, qtyEa) {
  const m = getMasterByMat(material);
  const w = m ? parseN(m.weight) : 0;
  return (parseN(qtyEa) * w) / 1000;
}

function getRoleCfg() {
  const role = String(state.session?.role || 'VIEWER').toUpperCase();
  return ROLE_CONFIG[role] || ROLE_CONFIG.VIEWER;
}

function getAuthPayload() {
  if (!state.session) return null;
  return {
    username: state.session.username,
    token: state.session.token
  };
}

/** Prevents double-submission on slow mobile networks */
async function withActionLock(lockKey, asyncFn) {
  if (state.busyLocks[lockKey]) return;
  state.busyLocks[lockKey] = true;
  try {
    return await asyncFn();
  } finally {
    delete state.busyLocks[lockKey];
  }
}

/* ==================== UI FEEDBACK (LOADING, TOAST, CONFIRM) ==================== */
function setLoading(on, msg = 'โปรดรอสักครู่') {
  const txt = $('loading-text');
  const ov = $('loading-overlay');
  if (txt) txt.textContent = msg;
  if (ov) ov.classList.toggle('hidden', !on);
}

function showToast(msg, type = 'info') {
  const container = $('toast-container');
  if (!container) return;
  const colors = {
    success: 'bg-emerald-600 text-white',
    error: 'bg-rose-600 text-white',
    warn: 'bg-amber-500 text-white',
    info: 'bg-slate-900 text-white'
  };
  const icons = {
    success: 'fa-circle-check',
    error: 'fa-circle-exclamation',
    warn: 'fa-triangle-exclamation',
    info: 'fa-circle-info'
  };
  const el = document.createElement('div');
  el.className = `pointer-events-auto rounded-xl px-4 py-3 shadow-xl flex items-center gap-2.5 text-xs font-bold ${colors[type] || colors.info}`;
  el.innerHTML = `<i class="fa-solid ${icons[type] || icons.info} text-sm shrink-0"></i><span class="flex-1">${esc(msg)}</span>`;
  container.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity .25s';
    setTimeout(() => el.remove(), 260);
  }, 3600);
}

function showConfirm(msg, title = 'ยืนยันการทำรายการ') {
  return new Promise(resolve => {
    const modal = $('confirm-modal');
    if (!modal) return resolve(false);
    $('confirm-title').textContent = title;
    $('confirm-msg').textContent = msg;
    modal.classList.remove('hidden');

    const cleanup = val => {
      modal.classList.add('hidden');
      $('confirm-ok-btn').onclick = null;
      $('confirm-cancel-btn').onclick = null;
      resolve(val);
    };
    $('confirm-ok-btn').onclick = () => cleanup(true);
    $('confirm-cancel-btn').onclick = () => cleanup(false);
  });
}

/* ==================== PWA INSTALL HANDLER ==================== */
window.addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  state.deferredInstallPrompt = e;
  document.querySelectorAll('.pwa-install-btn').forEach(b => b.classList.remove('hidden'));
});

async function triggerPwaInstall() {
  if (!state.deferredInstallPrompt) {
    return showToast('กดเมนู ⋮ บนเบราว์เซอร์แล้วเลือก "เพิ่มลงในหน้าจอหลัก / ติดตั้งแอป"', 'info');
  }
  state.deferredInstallPrompt.prompt();
  const { outcome } = await state.deferredInstallPrompt.userChoice;
  if (outcome === 'accepted') {
    state.deferredInstallPrompt = null;
    document.querySelectorAll('.pwa-install-btn').forEach(b => b.classList.add('hidden'));
    showToast('กำลังติดตั้งแอป Smart Warehouse ลงอุปกรณ์ของคุณ', 'success');
  }
}

/* ==================== NETWORK LAYER (GOOGLE APPS SCRIPT) ==================== */
async function fetchJsonSafe(url, options = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), API_TIMEOUT_MS);
  try {
    const resp = await fetch(url, { ...options, signal: ctrl.signal });
    const rawText = await resp.text();
    if (!resp.ok) {
      throw new Error(`เซิร์ฟเวอร์ตอบกลับสถานะผิดพลาด (HTTP ${resp.status})`);
    }
    let data;
    try {
      data = JSON.parse(rawText);
    } catch (parseErr) {
      throw new Error('เซิร์ฟเวอร์ไม่ส่งข้อมูล JSON กลับมา กรุณาตรวจสอบลิงก์ Deploy ของ Code.gs (ต้องตั้งสิทธิ์ "ทุกคน")');
    }
    if (data.status === 'auth_error' || data.status === 'auth_required') {
      logout(true);
      throw new Error(data.message || 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่');
    }
    return data;
  } catch (err) {
    if (err.name === 'AbortError') {
      throw new Error('การเชื่อมต่อใช้เวลานานเกินไป กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function apiPost(payload, customUrl) {
  const targetUrl = (customUrl || state.apiUrl || '').trim();
  if (!targetUrl) {
    throw new Error('ยังไม่ได้ตั้งค่าลิงก์ Google Sheets Web App URL');
  }
  return fetchJsonSafe(targetUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(payload)
  });
}

async function apiGet(params = {}) {
  const targetUrl = (state.apiUrl || '').trim();
  if (!targetUrl) {
    throw new Error('ยังไม่ได้ตั้งค่าลิงก์ Google Sheets Web App URL');
  }
  const qs = new URLSearchParams({ ...params, _t: String(Date.now()) }).toString();
  const sep = targetUrl.includes('?') ? '&' : '?';
  return fetchJsonSafe(`${targetUrl}${sep}${qs}`, { method: 'GET' });
}

function applyServerPayload(res) {
  if (!res || typeof res !== 'object') return;
  if (res.scriptVersion) state.scriptVersion = res.scriptVersion;
  if (res.user) {
    state.session = { ...(state.session || {}), ...res.user };
    safeStorage.set(LS_SESSION, JSON.stringify(state.session));
  }
  if (Array.isArray(res.master)) state.master = res.master;
  if (Array.isArray(res.lots)) state.lots = res.lots;
  if (Array.isArray(res.transactions)) state.transactions = res.transactions;
  if (Array.isArray(res.ldPlans)) state.ldPlans = res.ldPlans;
  if (Array.isArray(res.pendingTrips)) state.pendingTrips = res.pendingTrips;
  if (Array.isArray(res.slocItems)) state.slocItems = res.slocItems;
  if (Array.isArray(res.adjustReasons)) state.adjustReasons = res.adjustReasons;
  if (Array.isArray(res.users)) state.users = res.users;
  if (res.dbStats) state.dbStats = res.dbStats;
  state.lastSync = nowTimeStr();
}

async function syncFromServer(showNotice = false) {
  if (!state.apiUrl || !state.session) return;
  return withActionLock('sync', async () => {
    setLoading(true, 'กำลังซิงค์ข้อมูลล่าสุดจาก Google Sheets...');
    try {
      const data = await apiGet({
        username: state.session.username,
        token: state.session.token
      });
      if (data.status !== 'ok') {
        throw new Error(data.message || 'ซิงค์ข้อมูลไม่สำเร็จ');
      }
      applyServerPayload(data);
      updateSyncHeader();
      refreshAllViews();
      if (showNotice) showToast('ซิงค์ข้อมูลล่าสุดจาก Google Sheets เรียบร้อย', 'success');
    } catch (err) {
      showToast(err.message || 'เชื่อมต่อ Google Sheets ไม่ได้', 'error');
    } finally {
      setLoading(false);
    }
  });
}

function updateSyncHeader() {
  const modeBadge = $('login-mode-badge');
  const syncStatus = $('header-sync-status');
  const gsBadge = $('header-gs-badge');

  if (state.apiUrl) {
    if (modeBadge) {
      modeBadge.textContent = state.scriptVersion
        ? `Google Sheets Online (GS v${state.scriptVersion})`
        : 'Google Sheets Online';
      modeBadge.className = 'text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-500/25 text-emerald-200 border border-emerald-400/30';
    }
    if (syncStatus) {
      syncStatus.textContent = `● Google Sheets (${state.lastSync || nowTimeStr()} • ${fmtNum(state.master.length)} SKU)`;
    }
    if (gsBadge) {
      gsBadge.textContent = state.scriptVersion ? `GS: v${state.scriptVersion}` : 'GS';
      gsBadge.classList.remove('hidden');
    }
  } else {
    if (modeBadge) {
      modeBadge.textContent = 'ยังไม่ได้เชื่อมลิงก์ Google Sheets';
      modeBadge.className = 'text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-rose-500/25 text-rose-200 border border-rose-400/30';
    }
    if (syncStatus) syncStatus.textContent = '● ยังไม่เชื่อมต่อเซิร์ฟเวอร์';
    if (gsBadge) gsBadge.classList.add('hidden');
  }
}

/* ==================== AUTHENTICATION & APP SHELL ==================== */
async function handleLoginSubmit(e) {
  e.preventDefault();
  const username = ($('login-user')?.value || '').trim().toLowerCase();
  const password = $('login-pass')?.value || '';

  if (!state.apiUrl) {
    showToast('กรุณาตั้งค่าลิงก์ Google Sheets (Code.gs v4.3) ก่อนเข้าสู่ระบบ', 'warn');
    openApiModal();
    return;
  }
  if (!username || !password) {
    return showToast('กรุณากรอกชื่อผู้ใช้และรหัสผ่าน', 'warn');
  }

  return withActionLock('login', async () => {
    setLoading(true, 'กำลังตรวจสอบบัญชีกับ Google Sheets...');
    try {
      const res = await apiPost({ action: 'login', username, password });
      if (res.status !== 'ok') {
        throw new Error(res.message || 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');
      }
      state.session = res.user;
      safeStorage.set(LS_SESSION, JSON.stringify(state.session));
      applyServerPayload(res);
      enterApp();
      showToast(`ยินดีต้อนรับ ${state.session.displayName}`, 'success');
    } catch (err) {
      showToast(err.message || 'เข้าสู่ระบบไม่สำเร็จ', 'error');
    } finally {
      setLoading(false);
    }
  });
}

function enterApp() {
  $('login-screen')?.classList.add('hidden');
  $('app-shell')?.classList.remove('hidden');
  applyRoleUI();
  updateSyncHeader();

  // Initialize default date inputs to today
  const td = todayStr();
  if ($('in-date') && !$('in-date').value) $('in-date').value = td;
  if ($('out-date') && !$('out-date').value) $('out-date').value = td;
  if ($('in-hist-from') && !$('in-hist-from').value) $('in-hist-from').value = td;
  if ($('in-hist-to') && !$('in-hist-to').value) $('in-hist-to').value = td;

  const cfg = getRoleCfg();
  switchView(cfg.defaultView);
}

function applyRoleUI() {
  if (!state.session) return;
  const cfg = getRoleCfg();
  const role = String(state.session.role || '').toUpperCase();
  const isAdmin = role === 'ADMIN';
  const canWriteLd = role === 'ADMIN' || role === 'LOGISTIC';

  if ($('home-role-badge')) {
    $('home-role-badge').textContent = cfg.label;
    $('home-role-badge').className = `text-[10px] font-extrabold px-2.5 py-0.5 rounded-full ${cfg.badgeClass} shrink-0`;
  }
  if ($('home-user-greeting')) $('home-user-greeting').textContent = `สวัสดี, ${state.session.displayName}`;
  if ($('home-today-label')) $('home-today-label').textContent = fmtDateTH(todayStr());
  if ($('header-user-name')) $('header-user-name').textContent = state.session.displayName;
  if ($('header-role-dot')) $('header-role-dot').className = `w-2 h-2 rounded-full ${cfg.dotClass}`;
  if ($('set-user-info')) $('set-user-info').textContent = `${state.session.displayName} (${state.session.username}) • สิทธิ์ ${cfg.label}`;
  if ($('set-api-url')) $('set-api-url').value = state.apiUrl;

  document.querySelectorAll('[data-role-view]').forEach(el => {
    el.classList.toggle('hidden', !cfg.views.includes(el.dataset.roleView));
  });
  document.querySelectorAll('.admin-only').forEach(el => {
    el.classList.toggle('hidden', !isAdmin);
  });
  document.querySelectorAll('.ld-write-only').forEach(el => {
    el.classList.toggle('hidden', !canWriteLd);
  });

  const navInner = $('bottom-nav-inner');
  if (navInner) {
    navInner.innerHTML = cfg.nav.map(item => `
      <button type="button" data-nav-view="${esc(item.view)}" onclick="switchView('${escJs(item.view)}')" class="flex flex-col items-center gap-0.5 px-2 py-1 text-slate-400 hover:text-white transition">
        <i class="fa-solid ${esc(item.icon)} text-base"></i>
        <span class="text-[10px] font-bold">${esc(item.label)}</span>
      </button>`).join('');
  }
}

function updateBottomNavActive() {
  document.querySelectorAll('[data-nav-view]').forEach(btn => {
    const active = btn.dataset.navView === state.view;
    btn.className = `flex flex-col items-center gap-0.5 px-2 py-1 transition ${active ? 'text-sky-400' : 'text-slate-400 hover:text-white'}`;
  });
}

function switchView(name) {
  const cfg = getRoleCfg();
  if (!cfg.views.includes(name)) name = cfg.defaultView;
  state.view = name;

  const allViews = ['home', 'dashboard', 'stock-in', 'balance', 'stock-out', 'logistic', 'report', 'master', 'settings'];
  allViews.forEach(v => {
    $('view-' + v)?.classList.toggle('hidden', v !== name);
  });

  updateBottomNavActive();
  window.scrollTo({ top: 0, behavior: 'smooth' });
  refreshAllViews();
}

function refreshAllViews() {
  // Update Home banner summary pills
  const totalBalTon = state.lots.reduce((s, l) => s + calcTons(l.material, l.qtyBalance), 0);
  if ($('home-balance-pill')) $('home-balance-pill').textContent = `คงเหลือ ${fmtTon(totalBalTon)} ตัน`;
  if ($('home-master-pill')) $('home-master-pill').textContent = `${fmtNum(state.master.length)} SKU`;

  const pendingCnt = state.pendingTrips.length;
  if ($('home-ld-pill')) $('home-ld-pill').textContent = `${fmtNum(pendingCnt)} เที่ยวรอเทียบ`;
  if ($('home-pending-trips-pill')) {
    $('home-pending-trips-pill').textContent = pendingCnt ? `${fmtNum(pendingCnt)} คันรอเทียบ LD` : 'จ่ายหลายสินค้า';
  }

  const outTxs = state.transactions.filter(t => t.type === 'OUT');
  const verifiedOut = outTxs.filter(t => t.ldVerified && t.ldVerified !== 'NO').length;
  const ldRate = outTxs.length ? ((verifiedOut / outTxs.length) * 100).toFixed(0) : '0';
  if ($('home-dash-pill')) $('home-dash-pill').textContent = `เทียบ LD ${ldRate}%`;

  // Render active view safely (cross-module checks)
  if (state.view === 'dashboard' && typeof renderDashboard === 'function') renderDashboard();
  if (state.view === 'stock-in') {
    if (typeof renderCart === 'function') renderCart('in');
    if (typeof updateSloc1001Badge === 'function') updateSloc1001Badge();
    if (state.stockInTab === 'sloc' && typeof renderSloc1001 === 'function') renderSloc1001();
    if (state.stockInTab === 'history' && typeof renderStockInHistory === 'function') renderStockInHistory();
  }
  if (state.view === 'stock-out') {
    if (typeof renderCart === 'function') renderCart('out');
    if (typeof renderOutTripOptions === 'function') renderOutTripOptions();
  }
  if (state.view === 'balance') {
    if (typeof renderBalance === 'function') renderBalance();
    if (typeof renderAdjustHistory === 'function') renderAdjustHistory();
    if ($('bal-open-adjust-btn') && typeof canAdjustStock === 'function') {
      $('bal-open-adjust-btn').classList.toggle('hidden', !canAdjustStock());
    }
  }
  if (state.view === 'logistic' && typeof renderLogistic === 'function') renderLogistic();
  if (state.view === 'report' && typeof renderReport === 'function') renderReport();
  if (state.view === 'master' && typeof renderMaster === 'function') renderMaster();
  if (state.view === 'settings') {
    if (typeof renderUsers === 'function') renderUsers();
    if (typeof renderAdjustReasonsAdmin === 'function') renderAdjustReasonsAdmin();
    if (typeof renderBackupStats === 'function') renderBackupStats();
    if (typeof renderSettingsQr === 'function') renderSettingsQr();
  }
}

function logout(silent = false) {
  safeStorage.remove(LS_SESSION);
  state.session = null;
  state.cartIn = [];
  state.cartOut = [];
  state.selectedIn = null;
  state.selectedOut = null;
  state.slocSelectedIds = [];
  if (typeof resetOutBlindState === 'function') resetOutBlindState();
  $('ld-import-alert')?.classList.add('hidden');
  $('app-shell')?.classList.add('hidden');
  $('login-screen')?.classList.remove('hidden');
  if ($('login-pass')) $('login-pass').value = '';
  updateSyncHeader();
  if (!silent) showToast('ออกจากระบบเรียบร้อยแล้ว', 'info');
}

/* ==================== API CONNECTION & PASSWORD SETTINGS ==================== */
function openApiModal() {
  if ($('modal-api-url')) $('modal-api-url').value = state.apiUrl;
  $('api-modal')?.classList.remove('hidden');
}

function closeApiModal() {
  $('api-modal')?.classList.add('hidden');
}

async function testAndSaveApiUrl(url) {
  const clean = (url || '').trim();
  if (!clean) {
    showToast('กรุณาวางลิงก์ Google Apps Script Web App URL (.../exec)', 'warn');
    return false;
  }
  if (!/^https?:\/\/.+/i.test(clean)) {
    showToast('รูปแบบลิงก์ไม่ถูกต้อง ต้องขึ้นต้นด้วย https://', 'error');
    return false;
  }

  return withActionLock('testApi', async () => {
    setLoading(true, 'กำลังทดสอบการเชื่อมต่อ Google Apps Script...');
    try {
      const data = await apiPost({ action: 'ping' }, clean);
      if (data.status !== 'ok') {
        throw new Error(data.message || 'เซิร์ฟเวอร์ไม่พร้อมใช้งาน');
      }
      state.apiUrl = clean;
      state.scriptVersion = data.scriptVersion || '';
      safeStorage.set(LS_API, clean);
      updateSyncHeader();
      showToast(`เชื่อมต่อสำเร็จ! (Code.gs v${state.scriptVersion || '?'})`, 'success');
      return true;
    } catch (err) {
      showToast('เชื่อมต่อไม่ได้: ' + err.message, 'error');
      return false;
    } finally {
      setLoading(false);
    }
  });
}

async function saveApiUrlFromModal() {
  const ok = await testAndSaveApiUrl($('modal-api-url')?.value);
  if (ok) closeApiModal();
}

async function saveApiUrlFromSettings() {
  const ok = await testAndSaveApiUrl($('set-api-url')?.value);
  if (ok) logout(true);
}

async function handleChangeMyPassword() {
  const oldPassword = $('pw-old')?.value || '';
  const newPassword = $('pw-new')?.value || '';
  if (!oldPassword || newPassword.length < 4) {
    return showToast('กรุณากรอกรหัสผ่านเดิม และรหัสผ่านใหม่อย่างน้อย 4 ตัวอักษร', 'warn');
  }

  return withActionLock('changePw', async () => {
    setLoading(true, 'กำลังอัปเดตรหัสผ่าน...');
    try {
      const res = await apiPost({
        action: 'changePassword',
        auth: getAuthPayload(),
        oldPassword,
        newPassword
      });
      if (res.status !== 'ok') throw new Error(res.message || 'เปลี่ยนรหัสผ่านไม่สำเร็จ');
      if ($('pw-old')) $('pw-old').value = '';
      if ($('pw-new')) $('pw-new').value = '';
      showToast('เปลี่ยนรหัสผ่านเรียบร้อยแล้ว', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  });
}

/* ==================== APPLICATION BOOTSTRAP ==================== */
function initApp() {
  document.querySelectorAll('.app-version-text').forEach(el => {
    el.textContent = APP_VERSION;
  });

  // Restore saved session if API URL is configured
  const savedSessionRaw = safeStorage.get(LS_SESSION);
  if (state.apiUrl && savedSessionRaw) {
    try {
      const parsed = JSON.parse(savedSessionRaw);
      if (parsed && parsed.username && parsed.token) {
        state.session = parsed;
        enterApp();
        syncFromServer(false);
        return;
      }
    } catch (e) {
      safeStorage.remove(LS_SESSION);
    }
  }

  updateSyncHeader();
}

document.addEventListener('DOMContentLoaded', initApp);

/* ==================== SETTINGS QR CODE SHARE ==================== */
function getShareableAppUrl() {
  return window.location.origin + window.location.pathname;
}

function renderSettingsQr() {
  const img = document.getElementById('settings-qr-img');
  const urlInput = document.getElementById('settings-app-url');
  if (!img || !urlInput) return;

  const appUrl = getShareableAppUrl();
  urlInput.value = appUrl;
  img.src = `https://api.qrserver.com/v1/create-qr-code/?size=300x300&margin=6&data=${encodeURIComponent(appUrl)}`;
}

function copyAppUrl() {
  const url = getShareableAppUrl();
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(url)
      .then(() => {
        if (typeof showToast === 'function') showToast('คัดลอกลิงก์แอปแล้ว', 'success');
        else alert('คัดลอกลิงก์แอปแล้ว:\n' + url);
      })
      .catch(() => fallbackCopyAppUrl(url));
  } else {
    fallbackCopyAppUrl(url);
  }
}

function fallbackCopyAppUrl(url) {
  const input = document.getElementById('settings-app-url');
  if (input) {
    input.select();
    input.setSelectionRange(0, 99999);
    try { document.execCommand('copy'); } catch (e) {}
  }
  if (typeof showToast === 'function') showToast('คัดลอกลิงก์แอปแล้ว', 'success');
}

function openQrInNewTab() {
  const appUrl = getShareableAppUrl();
  const hiResUrl = `https://api.qrserver.com/v1/create-qr-code/?size=600x600&margin=12&data=${encodeURIComponent(appUrl)}`;
  window.open(hiResUrl, '_blank', 'noopener');
}

// โหลด QR Code อัตโนมัติเมื่อเปิดหน้า Settings หรือโหลดหน้าเว็บเสร็จ
document.addEventListener('DOMContentLoaded', renderSettingsQr);
setTimeout(renderSettingsQr, 300);
