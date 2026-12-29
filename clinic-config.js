(function () {
  // Bootstrapper: reads SCRIPT_URL from Clinic_Config sheet via a lightweight public/bootstrap action
  // or falls back to the initial deployment URL if no sheet override is returned.
  const BOOTSTRAP_URL = 'https://script.google.com/macros/s/AKfycbz0YlOJzLhQgYayEXDu_oFGLwZTS6GBVQ5u7an3ckck6lGU8r4r-6D1mTwaLLNjbBbBBg/exec';

  window.SDC_CONFIG = Object.freeze({
    BOOTSTRAP_URL: BOOTSTRAP_URL,
    SCRIPT_URL: BOOTSTRAP_URL,
    CONFIG_SHEET_NAME: 'Clinic_Config',
    CONFIG_KEY: 'SCRIPT_URL',
    LOOKUP_ACTION: 'getPrescriptions',
    SESSION_KEY: 'sdc_auth_session',
    LOCK_KEY: 'sdc_login_lock',
    SCRIPT_URL_KEY: 'sdc_script_url',
    LOOKUP_ACTION_KEY: 'sdc_lookup_action'
  });

  // Fetches SCRIPT_URL from Clinic_Config (key: SCRIPT_URL) via Apps Script doGet.
  // Safe to call before login; never blocks UI if offline.
  window.SDC_LOAD_SHEET_SCRIPT_URL = async function loadSheetScriptUrl() {
    try {
      const url = `${BOOTSTRAP_URL}?action=getConfigValue&key=SCRIPT_URL`;
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) return null;
      const data = await res.json();
      const sheetUrl = String((data && (data.value || data.scriptUrl)) || '').trim();
      if (/^https:\/\//i.test(sheetUrl)) {
		  try {
			sessionStorage.setItem(window.SDC_CONFIG.SCRIPT_URL_KEY, sheetUrl);
		  } catch (_) {}
		  return sheetUrl;
		}
    } catch (_) {}
    return null;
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
