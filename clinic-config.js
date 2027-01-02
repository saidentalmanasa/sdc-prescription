(function () {
  // Bootstrapper: reads SCRIPT_URL from Clinic_Config sheet via a lightweight public/bootstrap action
  // or falls back to the initial deployment URL if no sheet override is returned.
  const BOOTSTRAP_URL = 'https://script.google.com/macros/s/AKfycbypwhEjYyD10HgVFFoaazwb3oZUnEYqN5o8D_szUzI_KzllDeWHos475xFvrioIuYuJsQ/exec';
  

  window.SDC_CONFIG = Object.freeze({
    BOOTSTRAP_URL: BOOTSTRAP_URL,
    SCRIPT_URL: BOOTSTRAP_URL,
    CONFIG_SHEET_NAME: 'Clinic_Config',
    CONFIG_KEY: 'SCRIPT_URL',
	SESSION_TIMEOUT_KEY: 'SESSION_TIMEOUT_MINUTES',
	DEFAULT_SESSION_TIMEOUT_MIN: 30,
    LOOKUP_ACTION: 'getPrescriptions',
    SESSION_KEY: 'sdc_auth_session',
    LOCK_KEY: 'sdc_login_lock',
    SCRIPT_URL_KEY: 'sdc_script_url',
    LOOKUP_ACTION_KEY: 'sdc_lookup_action'
  });

  // Shared fetch helper with timeout (prevents hanging requests)
  window.SDC_FETCH_JSON = async function sdcFetchJson(url, options = {}, timeoutMs = 15000) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, { ...options, signal: ctrl.signal });
      const text = await res.text();
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 120)}`);
      return JSON.parse(text);
    } finally {
      clearTimeout(timer);
    }
  };

  // Cached SCRIPT_URL lookup (only hits server once per browser session unless forced)
  window.SDC_LOAD_SHEET_SCRIPT_URL = async function loadSheetScriptUrl(forceRefresh = false) {
    if (!forceRefresh) {
      try {
        const cached = (sessionStorage.getItem(window.SDC_CONFIG.SCRIPT_URL_KEY) || '').trim();
        if (/^https:\/\//i.test(cached)) return cached;
      } catch (_) {}
    }
    try {
      const data = await window.SDC_FETCH_JSON(
        `${BOOTSTRAP_URL}?action=getConfigValue&key=SCRIPT_URL`,
        { cache: 'no-store' },
        8000
      );
      const sheetUrl = String((data && (data.value || data.scriptUrl)) || '').trim();
      if (/^https:\/\//i.test(sheetUrl)) {
        try { sessionStorage.setItem(window.SDC_CONFIG.SCRIPT_URL_KEY, sheetUrl); } catch (_) {}
        return sheetUrl;
      }
    } catch (_) {}
    return null;
  };
  
  window.SDC_LOAD_SESSION_TIMEOUT_MIN = async function loadSessionTimeoutMin(forceRefresh = false) {
    const fallback = Number(window.SDC_CONFIG.DEFAULT_SESSION_TIMEOUT_MIN) || 30;
    const key = window.SDC_CONFIG.SESSION_TIMEOUT_KEY || 'SESSION_TIMEOUT_MINUTES';
    const cacheKey = 'sdc_session_timeout_min';

    if (!forceRefresh) {
      try {
        const cached = Number(sessionStorage.getItem(cacheKey));
        if (Number.isFinite(cached) && cached > 0) return cached;
      } catch (_) {}
    }

    try {
      const bust = forceRefresh ? `&_ts=${Date.now()}` : '';
      const data = await window.SDC_FETCH_JSON(
        `${BOOTSTRAP_URL}?action=getConfigValue&key=${encodeURIComponent(key)}${bust}`,
        { cache: 'no-store' },
        8000
      );
      const mins = Number(data && (data.value ?? data.sessionTimeoutMinutes));
      if (Number.isFinite(mins) && mins > 0) {
        const clamped = Math.min(480, Math.max(0.5, mins));
        try { sessionStorage.setItem(cacheKey, String(clamped)); } catch (_) {}
        return clamped;
      }
    } catch (_) {}

    return fallback;
  };

  // Modular deduplication / idempotency guard for all clinic tables.
  // Prevents double-submits, retry duplicates, and identical accidental writes.
  window.SDC_DEDUP = (function () {
    const STORAGE_KEY = 'sdc_dedup_ledger_v1';
    const memoryMap = new Map();

    function readStore() {
      try {
        const raw = sessionStorage.getItem(STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object') return parsed;
        }
      } catch (_) {}
      const obj = {};
      memoryMap.forEach((v, k) => { obj[k] = v; });
      return obj;
    }

    function writeStore(store) {
      memoryMap.clear();
      Object.entries(store || {}).forEach(([k, v]) => memoryMap.set(k, v));
      try { sessionStorage.setItem(STORAGE_KEY, JSON.stringify(store)); } catch (_) {}
    }

    function prune(store, now) {
      const next = {};
      Object.entries(store || {}).forEach(([k, entry]) => {
        if (entry && Number(entry.expiresAt || 0) > now) next[k] = entry;
      });
      return next;
    }

    function hashParts(parts) {
      const str = (Array.isArray(parts) ? parts : [parts])
        .map(p => String(p ?? '').trim().toUpperCase().replace(/\s+/g, ' '))
        .join('|');
      let h = 2166136261;
      for (let i = 0; i < str.length; i++) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 16777619);
      }
      return 'DEDUP_' + (h >>> 0).toString(16).toUpperCase().padStart(8, '0');
    }

    function buildKey(table, parts) {
      return `${String(table || 'TABLE').trim().toUpperCase()}:${hashParts(parts)}`;
    }

    function check(key) {
      const now = Date.now();
      const store = prune(readStore(), now);
      writeStore(store);
      const entry = store[key];
      if (!entry) return { status: 'CLEAR' };
      if (entry.state === 'IN_FLIGHT') return { status: 'IN_FLIGHT', entry };
      if (entry.state === 'COMMITTED') return { status: 'DUPLICATE', entry };
      return { status: 'CLEAR' };
    }

    function claim(key, ttlMs = 300000, meta = {}) {
      const now = Date.now();
      const store = prune(readStore(), now);
      const existing = store[key];
      if (existing && (existing.state === 'IN_FLIGHT' || existing.state === 'COMMITTED')) {
        return { ok: false, status: existing.state, entry: existing };
      }
      store[key] = { state: 'IN_FLIGHT', createdAt: now, expiresAt: now + ttlMs, meta };
      writeStore(store);
      return { ok: true, status: 'CLAIMED' };
    }

    function commit(key, ttlMs = 300000, meta = {}) {
      const now = Date.now();
      const store = prune(readStore(), now);
      const prev = store[key] || {};
      store[key] = {
        state: 'COMMITTED',
        createdAt: prev.createdAt || now,
        committedAt: now,
        expiresAt: now + ttlMs,
        meta: Object.assign({}, prev.meta || {}, meta || {})
      };
      writeStore(store);
    }

    function release(key) {
      const now = Date.now();
      const store = prune(readStore(), now);
      delete store[key];
      writeStore(store);
    }

    function isDuplicateResponse(data) {
      if (!data || typeof data !== 'object') return false;
      const msg = String(data.message || data.error || '').toLowerCase();
      return data.duplicate === true || data.isDuplicate === true || /duplicate|already exists|idempotent/.test(msg);
    }

    return { buildKey, check, claim, commit, release, isDuplicateResponse };
  })();
})();
