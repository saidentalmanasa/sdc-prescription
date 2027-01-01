(function () {
  const DEFAULT_EXEC_URL = (window.SDC_CONFIG && window.SDC_CONFIG.SCRIPT_URL) || '';
  const SCRIPT_URL_KEY = 'sdc_script_url';
  const LOOKUP_ACTION_KEY = 'sdc_lookup_action';
  const AUTH_SESSION_KEY = 'sdc_auth_session';
  let cachedUsers = [];
	let cachedUsersAt = 0;
	const USERS_CACHE_TTL_MS = 2 * 60 * 1000;

  function normalizeUser(val) {
    return String(val || '').trim().toLowerCase();
  }

  function escapeHtml(val) {
    return String(val ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function getSession() {
    try {
      const raw = sessionStorage.getItem(AUTH_SESSION_KEY);
      if (!raw) return null;
      const s = JSON.parse(raw);
      if (!s || !s.token || Number(s.expiresAt) <= Date.now()) {
        sessionStorage.removeItem(AUTH_SESSION_KEY);
        return null;
      }
      return s;
    } catch (_) { return null; }
  }

	window.addEventListener('focus', () => {
	  if (!isLoginPage_() && !sdcLoggingOut) checkSessionExpiredNow_();
	});
  function getWelcomeName(session) {
    if (!session) return '';
    try {
      if (window.SDC_PROFILE && typeof window.SDC_PROFILE.getWelcomeName === 'function') {
        const n = String(window.SDC_PROFILE.getWelcomeName(session) || '').trim();
        if (n) return n;
      }
      const userKey = String(session.user || session.username || session.role || 'default').trim().toUpperCase();
      const rawProf = sessionStorage.getItem(`sdc_user_profile_v1:${userKey}`);
      if (rawProf) {
        const prof = JSON.parse(rawProf);
        if (prof && String(prof.name || '').trim()) return String(prof.name).trim();
      }
    } catch (_) {}
    return String(session.profileName || session.displayName || session.fullName || session.user || session.username || 'Staff').trim();
  }

  function toCamelCaseWords(val) {
    return String(val || '')
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .map(part => {
        const lower = part.toLowerCase();
        if (/^(dr|mr|mrs|ms)\.?$/i.test(lower)) {
          return lower.charAt(0).toUpperCase() + lower.slice(1).replace(/\.$/, '') + '.';
        }
        return lower.charAt(0).toUpperCase() + lower.slice(1);
      })
      .join(' ');
  }

  function formatRoleLabel(role) {
    const clean = String(role || 'STAFF').trim();
    return clean
      .split(/[\s_-]+/)
      .filter(Boolean)
      .map(part => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
      .join(' ');
  }

  function getBrandTitleHtml(session) {
    if (!session) return 'Shree Sai Dental Clinic (Manasa)';
    const welcomeName = toCamelCaseWords(getWelcomeName(session));
    const roleLabel = formatRoleLabel(session.role);
    return `Shree Sai Dental Clinic (Manasa)<br><span class="brand-welcome">Welcome, ${escapeHtml(welcomeName)} (${escapeHtml(roleLabel)})</span>`;
  }

  function getBrandSubtitle(session) {
    if (!session) return 'Manasa &middot; Clinic Suite';
    const welcomeName = toCamelCaseWords(getWelcomeName(session));
    const roleLabel = formatRoleLabel(session.role);
    return `Welcome, ${escapeHtml(welcomeName)} (${escapeHtml(roleLabel)})`;
  }

  function isAdminSession(session) {
    return Boolean(session && String(session.role || '').toUpperCase() === 'ADMIN');
  }

  function canAccessSettings(session) {
    if (!session) return false;
    if (isAdminSession(session)) return true;
    const p = session.permissions || {};
    return Boolean(p.canSettings || p.canManageUsers);
  }

 function canManageUsers(session) {
    return isAdminSession(session);
  }

  function canAddOrRemoveUsers(session) {
    return isAdminSession(session);
  }

  function requireAuth() {
    const path = (window.location.pathname || '').toLowerCase();
    if (path.endsWith('index.html') || path.endsWith('/') || path === '') return null;
    const s = getSession();
    if (!s) {
      const page = path.split('/').pop() || 'index.html';
      const safeNext = /^(prescription|receipt|patient-lookup)\.html$/i.test(page) ? page : 'prescription.html';
      window.location.replace(`./index.html?next=${encodeURIComponent(safeNext)}`);
      return null;
    }
    if (getActivePage() === 'lookup' && !isAdminSession(s)) {
      window.location.replace('./prescription.html');
      return null;
    }
    return s;
  }

  let sdcIdleTimer = null;
	let sdcLastTouchMs = 0;

	function clearSessionTimeoutWatcher_() {
	  if (sdcIdleTimer) {
		clearTimeout(sdcIdleTimer);
		sdcIdleTimer = null;
	  }
	  if (window.__sdcExpiryPollId) {
		clearInterval(window.__sdcExpiryPollId);
		window.__sdcExpiryPollId = null;
	  }
	  sdcLastTouchMs = 0;
	}
	let sdcLoggingOut = false;
	 
	 
	function closeMobileNavGlobal_() {
    const navGroup = document.getElementById('sdcNavGroup');
    const navBackdrop = document.getElementById('sdcNavBackdrop');
    const hamburgerBtn = document.getElementById('sdcHamburgerBtn');
    const menu = document.getElementById('sdcSettingsMenu');
    const settingsBtn = document.getElementById('sdcSettingsBtn');

    menu?.classList.remove('open');
    settingsBtn?.setAttribute('aria-expanded', 'false');
    navGroup?.classList.remove('open');
    navBackdrop?.classList.remove('open');
    document.documentElement.classList.remove('sdc-mobile-nav-open');
    document.body.classList.remove('sdc-mobile-nav-open');
    if (hamburgerBtn) {
      hamburgerBtn.setAttribute('aria-expanded', 'false');
      hamburgerBtn.setAttribute('aria-label', 'Open navigation menu');
      hamburgerBtn.innerHTML = '&#9776;';
    }
  }

  function logout() {
    if (sdcLoggingOut) return;
    sdcLoggingOut = true;

    const endpoint = getEndpoint();
    let prevSession = null;
    try {
      prevSession = JSON.parse(sessionStorage.getItem(AUTH_SESSION_KEY) || 'null');
    } catch (_) {}

    try { closeMobileNavGlobal_(); } catch (_) {}
    clearSessionTimeoutWatcher_();
    clearClientSessionData_();
    try { localStorage.setItem('sdc_logout_signal', String(Date.now())); } catch (_) {}
    try { window.SDC_PROFILE?.clearMemory?.(); } catch (_) {}
    window.dispatchEvent(new Event('sdc:auth-changed'));

    const token = prevSession && (prevSession.token || prevSession.authToken);
    if (token && /^https:\/\//i.test(endpoint)) {
      const payload = JSON.stringify({ action: 'logout', authToken: token });
      try {
        fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: payload,
          keepalive: true
        }).catch(() => {});
      } catch (_) {
        if (navigator.sendBeacon) {
          try {
            navigator.sendBeacon(endpoint, new Blob([payload], { type: 'text/plain;charset=utf-8' }));
          } catch (_) {}
        }
      }
    }

    const loginUrl = new URL('./index.html', window.location.href).toString();
    try {
      window.location.replace(loginUrl);
    } catch (_) {
      window.location.href = loginUrl;
    }

    setTimeout(() => {
      if (!isLoginPage_()) window.location.href = loginUrl;
      sdcLoggingOut = false;
    }, 600);
  }
	function applySessionTimeoutMinutes(minutes, options = {}) {
	  const num = Number(minutes);
	  if (!Number.isFinite(num) || num <= 0) return false;
	  const clamped = Math.min(480, Math.max(0.5, num));

	  try {
		sessionStorage.setItem('sdc_session_timeout_min', String(clamped));
		if (options.broadcast !== false) {
		  localStorage.setItem('sdc_timeout_signal', JSON.stringify({
			minutes: clamped,
			at: Date.now()
		  }));
		}
	  } catch (_) {}

	  const s = getSession();
	  if (s && options.rearm !== false) {
		const ms = Math.round(clamped * 60 * 1000);
		const now = Date.now();
		s.timeoutMs = ms;
		s.lastActivityAt = now;
		s.expiresAt = now + ms;
		try { sessionStorage.setItem(AUTH_SESSION_KEY, JSON.stringify(s)); } catch (_) {}
		scheduleIdleCheck(s.expiresAt);
	  }
	  return true;
	}
	function clearClientSessionData_() {
    try {
      sessionStorage.removeItem(AUTH_SESSION_KEY);
      sessionStorage.removeItem('sdc_session_timeout_min');
      sessionStorage.removeItem('sdc_dedup_ledger_v1');
      sessionStorage.removeItem('sdc_patient_flags_v1');
      sessionStorage.removeItem((window.SDC_CONFIG && window.SDC_CONFIG.LOCK_KEY) || 'sdc_login_lock');
      Object.keys(sessionStorage)
        .filter((k) => k.startsWith('sdc_user_profile_v1:'))
        .forEach((k) => sessionStorage.removeItem(k));
    } catch (_) {}
  }
  function getActivePage() {
    const path = (window.location.pathname || '').toLowerCase();
    if (path.endsWith('receipt.html') || path.includes('receipt')) return 'receipt';
    if (path.endsWith('patient-lookup.html') || path.includes('patient-lookup')) return 'lookup';
    return 'prescription';
  }

  function applyUrlEndpointOverride() {
    try {
      const override = (new URLSearchParams(window.location.search).get('endpoint') || '').trim();
      if (/^https:\/\//i.test(override)) sessionStorage.setItem(SCRIPT_URL_KEY, override);
    } catch (_) {}
  }

  function ensureEndpointSeeded() {
    try {
      const cur = (sessionStorage.getItem(SCRIPT_URL_KEY) || '').trim();
      if (!/^https:\/\//i.test(cur) && DEFAULT_EXEC_URL) {
        sessionStorage.setItem(SCRIPT_URL_KEY, DEFAULT_EXEC_URL);
      }
      if (!sessionStorage.getItem(LOOKUP_ACTION_KEY)) {
        sessionStorage.setItem(LOOKUP_ACTION_KEY, 'getPrescriptions');
      }
    } catch (_) {}
  }

  function getEndpoint() {
    try { return (sessionStorage.getItem(SCRIPT_URL_KEY) || DEFAULT_EXEC_URL).trim(); }
    catch (_) { return DEFAULT_EXEC_URL; }
  }

  function getLookupAction() {
    try { return (sessionStorage.getItem(LOOKUP_ACTION_KEY) || 'getPrescriptions').trim(); }
    catch (_) { return 'getPrescriptions'; }
  }

  async function parseJsonSafe(res) {
    const text = await res.text();
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return JSON.parse(text);
  }

  function validateNumericPassword(pwd) {
    return /^\d{4,20}$/.test(String(pwd || ''));
  }

  function buildToothLoaderMarkup(gradId) {
    const clipId = `${gradId}Clip`;
    return (
      '<div class="sdc-tooth-loader" aria-hidden="true">' +
        '<div class="sdc-tooth-ring"></div>' +
        `<svg class="sdc-tooth-svg" viewBox="0 0 64 68" role="presentation">` +
          '<defs>' +
            `<linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">` +
              '<stop offset="0%" stop-color="#00b4b4" stop-opacity="0.92"/>' +
              '<stop offset="100%" stop-color="#00565a" stop-opacity="0.98"/>' +
            '</linearGradient>' +
            `<clipPath id="${clipId}">` +
              '<path d="M18 8c-6.5 0-11 5.2-10.5 12.6.4 5.8 3.2 10.6 5.4 16.4 2.1 5.5 2.7 13.7 3.9 20.5.7 3.8 2.8 5.5 5.2 5.5 2.6 0 4.2-2.5 5.3-8.6.7-3.9 1.3-6.6 2.7-6.6s2 2.7 2.7 6.6c1.1 6.1 2.7 8.6 5.3 8.6 2.4 0 4.5-1.7 5.2-5.5 1.2-6.8 1.8-15 3.9-20.5 2.2-5.8 5-10.6 5.4-16.4C57 13.2 52.5 8 46 8c-4.7 0-8.1 2.6-14 2.6S22.7 8 18 8z"/>' +
            '</clipPath>' +
          '</defs>' +
          '<path class="sdc-tooth-outline" d="M18 8c-6.5 0-11 5.2-10.5 12.6.4 5.8 3.2 10.6 5.4 16.4 2.1 5.5 2.7 13.7 3.9 20.5.7 3.8 2.8 5.5 5.2 5.5 2.6 0 4.2-2.5 5.3-8.6.7-3.9 1.3-6.6 2.7-6.6s2 2.7 2.7 6.6c1.1 6.1 2.7 8.6 5.3 8.6 2.4 0 4.5-1.7 5.2-5.5 1.2-6.8 1.8-15 3.9-20.5 2.2-5.8 5-10.6 5.4-16.4C57 13.2 52.5 8 46 8c-4.7 0-8.1 2.6-14 2.6S22.7 8 18 8z"/>' +
          `<g clip-path="url(#${clipId})">` +
            `<rect class="sdc-tooth-liquid" fill="url(#${gradId})" x="4" y="8" width="56" height="58" rx="6"/>` +
          '</g>' +
          '<path class="sdc-tooth-outline" style="fill:none;" d="M18 8c-6.5 0-11 5.2-10.5 12.6.4 5.8 3.2 10.6 5.4 16.4 2.1 5.5 2.7 13.7 3.9 20.5.7 3.8 2.8 5.5 5.2 5.5 2.6 0 4.2-2.5 5.3-8.6.7-3.9 1.3-6.6 2.7-6.6s2 2.7 2.7 6.6c1.1 6.1 2.7 8.6 5.3 8.6 2.4 0 4.5-1.7 5.2-5.5 1.2-6.8 1.8-15 3.9-20.5 2.2-5.8 5-10.6 5.4-16.4C57 13.2 52.5 8 46 8c-4.7 0-8.1 2.6-14 2.6S22.7 8 18 8z"/>' +
          '<path class="sdc-tooth-shine" d="M16 17c-1.5 3.8-.5 8.5 1.5 12.5"/>' +
          '<circle class="sdc-tooth-spark" cx="48" cy="15" r="2.2"/>' +
        '</svg>' +
      '</div>'
    );
  }

  const SDC_BLOCKER = (() => {
    let depth = 0;
    let el = null;
    let textEl = null;

    function ensureEl() {
      if (el) return el;
      el = document.createElement('div');
      el.id = 'sdcGlobalBlocker';
      el.className = 'sdc-global-blocker';
      el.setAttribute('role', 'alertdialog');
      el.setAttribute('aria-modal', 'true');
      el.setAttribute('aria-live', 'assertive');
      el.innerHTML =
        '<div class="sdc-global-blocker-card">' +
          buildToothLoaderMarkup('sdcBlockerToothGrad') +
          '<span id="sdcGlobalBlockerText">Working...</span>' +
          '<div class="sdc-tooth-dots" aria-hidden="true"><span></span><span></span><span></span></div>' +
        '</div>';
      el.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
      });
      document.body.appendChild(el);
      textEl = el.querySelector('#sdcGlobalBlockerText');
      return el;
    }

    function isBlocking() {
      return depth > 0;
    }

    function block(message) {
      ensureHeaderStyles();
      ensureEl();
      depth += 1;
      if (textEl && message) textEl.textContent = message;
      el.classList.add('open');
      document.documentElement.classList.add('sdc-screen-locked');
      document.body.classList.add('sdc-screen-locked');
    }

    function unblock() {
      depth = Math.max(0, depth - 1);
      if (depth > 0 || !el) return;
      el.classList.remove('open');
      document.documentElement.classList.remove('sdc-screen-locked');
      document.body.classList.remove('sdc-screen-locked');
    }

    async function run(message, fn) {
      block(message);
      try {
        return await fn();
      } finally {
        unblock();
      }
    }

    return { block, unblock, run, isBlocking };
  })();

  window.SDC_BLOCKER = SDC_BLOCKER;

  function setBtnLoading(btn, isLoading, loadingText, idleText) {
    if (!btn) return;
    if (isLoading) {
      btn.dataset.idleText = btn.textContent;
      btn.disabled = true;
      btn.innerHTML = `<span class="sdc-spinner"></span>${loadingText || 'Saving...'}`;
    } else {
      btn.disabled = false;
      btn.textContent = idleText || btn.dataset.idleText || btn.textContent;
    }
  }

  function setModalLoading(barId, isLoading, text, lockIds) {
    const bar = document.getElementById(barId);
    if (bar) {
      bar.classList.toggle('active', Boolean(isLoading));
      const label = bar.querySelector('.sdc-loading-text');
      if (label && text) label.textContent = text;
    }
    (lockIds || []).forEach(id => {
      const el = document.getElementById(id);
      if (el) el.disabled = Boolean(isLoading);
    });
  }

  function showUsersMessage(text, isError) {
    const msgEl = document.getElementById('sdcUsersMsg');
    if (!msgEl) return;
    msgEl.style.color = isError ? '#c93b3b' : '#157a46';
    msgEl.textContent = text;
    msgEl.style.display = 'block';
  }

  function ensureHeaderStyles() {
    if (document.getElementById('sdcCommonHeaderStyle')) return;
    const style = document.createElement('style');
    style.id = 'sdcCommonHeaderStyle';
    style.textContent = `
      .topbar { position: sticky; top: 0; z-index: 60; background: linear-gradient(135deg, #00565a 0%, #007075 100%); color: #fff; box-shadow: 0 3px 14px rgba(0,48,51,0.16); padding: 12px 20px; }
      .topbar-inner { max-width: 1320px; margin: 0 auto; display: flex; align-items: center; justify-content: space-between; gap: 14px; flex-wrap: wrap; }
      .brand { display: flex; align-items: center; gap: 12px; }
      .brand-avatar {
        width: 52px; height: 52px; border-radius: 50%;
        background: rgba(255,255,255,0.16); color: #fff;
        border: 2px solid rgba(255,255,255,0.55);
        box-shadow: 0 2px 8px rgba(0,0,0,0.18);
        display: inline-grid; place-items: center;
        font-size: 14px; font-weight: 800; letter-spacing: 0.02em;
        flex-shrink: 0; overflow: hidden; padding: 0;
        pointer-events: none; user-select: none; -webkit-user-drag: none; cursor: default;
      }
      .brand-avatar img {
        width: 100%; height: 100%; object-fit: cover; object-position: 50% 22%;
        display: block; pointer-events: none; user-select: none; -webkit-user-drag: none;
      }
      .brand-title { font-size: 16px; font-weight: 700; line-height: 1.25; }
      .brand-title .brand-welcome { display: block; font-size: 12.5px; font-weight: 600; opacity: 0.94; margin-top: 2px; }
      .brand-sub { display: none; }
      .nav-group { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
      .clinic-nav { display: flex; gap: 4px; background: rgba(0,0,0,0.16); padding: 4px; border-radius: 10px; }
      .clinic-nav a { text-decoration: none; color: rgba(255,255,255,0.92); font-size: 12.5px; font-weight: 600; padding: 7px 14px; border-radius: 7px; }
      .clinic-nav a.active { background: #fff; color: #00565a; }
      .btn-print-top { background: rgba(255,255,255,0.16); color: #fff; border: 1px solid rgba(255,255,255,0.32); padding: 8px 13px; border-radius: 8px; font-size: 12.5px; font-weight: 600; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; }
      .sdc-settings-wrap { position: relative; display: inline-block; }
      .sdc-settings-caret {
        display: inline-block;
        margin-left: auto;
        font-size: 11px;
        opacity: 0.85;
        transition: transform 0.25s cubic-bezier(0.22, 1, 0.36, 1);
      }
      #sdcSettingsBtn[aria-expanded="true"] .sdc-settings-caret {
        transform: rotate(180deg);
      }
      .sdc-settings-menu {
        position: absolute;
        right: 0;
        top: calc(100% + 8px);
        min-width: 236px;
        background: #ffffff;
        color: #162426;
        border-radius: 13px;
        box-shadow: 0 14px 36px rgba(0, 42, 45, 0.24), 0 2px 6px rgba(0, 42, 45, 0.08);
        border: 1px solid #d2e3e4;
        padding: 6px;
        z-index: 210;
        opacity: 0;
        visibility: hidden;
        pointer-events: none;
        transform: translateY(-8px) scale(0.97);
        transform-origin: top right;
        transition: opacity 0.22s ease, transform 0.26s cubic-bezier(0.22, 1, 0.36, 1), visibility 0.22s ease;
      }
      .sdc-settings-menu.open {
        opacity: 1;
        visibility: visible;
        pointer-events: auto;
        transform: translateY(0) scale(1);
      }
      .sdc-settings-item {
        width: 100%;
        display: flex;
        align-items: center;
        gap: 10px;
        background: transparent;
        border: 0;
        color: #162426;
        text-align: left;
        padding: 10px 12px;
        border-radius: 9px;
        font-size: 13px;
        font-weight: 600;
        cursor: pointer;
        opacity: 0;
        transform: translateX(-8px);
        transition: background-color 0.16s ease, color 0.16s ease, opacity 0.22s ease, transform 0.26s cubic-bezier(0.22, 1, 0.36, 1);
      }
      .sdc-settings-menu.open .sdc-settings-item {
        opacity: 1;
        transform: translateX(0);
      }
      .sdc-settings-menu.open .sdc-settings-item:nth-child(1) { transition-delay: 0.03s; }
      .sdc-settings-menu.open .sdc-settings-item:nth-child(2) { transition-delay: 0.07s; }
      .sdc-settings-menu.open .sdc-settings-item:nth-child(3) { transition-delay: 0.11s; }
      .sdc-settings-menu.open .sdc-settings-item:nth-child(4) { transition-delay: 0.15s; }
      .sdc-settings-item:hover {
        background: #eaf4f4;
        color: #00565a;
      }
      .sdc-settings-item:active {
        transform: scale(0.98);
      }
      .sdc-settings-ico {
        width: 26px;
        height: 26px;
        border-radius: 7px;
        background: #eef6f6;
        color: #00565a;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        font-size: 13px;
        flex-shrink: 0;
        transition: background-color 0.16s ease, color 0.16s ease;
      }
      .sdc-settings-item:hover .sdc-settings-ico {
        background: #00565a;
        color: #fff;
      }
      .sdc-settings-label {
        flex: 1;
        min-width: 0;
        line-height: 1.25;
      }
      .sdc-modal-backdrop { display: none; position: fixed; inset: 0; z-index: 9999; background: rgba(10,29,31,0.56); align-items: center; justify-content: center; padding: 14px; }
      .sdc-modal-backdrop.open { display: flex; }
      .sdc-modal-card { background: #fff; color: #162426; border-radius: 14px; width: 100%; max-width: 490px; max-height: 90vh; display: flex; flex-direction: column; overflow: hidden; box-shadow: 0 18px 42px rgba(0,0,0,0.25); }
      .sdc-modal-header { padding: 14px 18px; background: #00565a; color: #fff; display: flex; justify-content: space-between; align-items: center; flex-shrink: 0; }
      .sdc-modal-close { background: rgba(255,255,255,0.18); border: 0; color: #fff; width: 32px; height: 32px; border-radius: 8px; cursor: pointer; font-size: 18px; line-height: 1; }
      .sdc-modal-body { padding: 16px 18px; overflow-y: auto; }
      .sdc-field { margin-bottom: 12px; }
      .sdc-field label { display: block; font-size: 12px; font-weight: 700; margin-bottom: 5px; }
      .sdc-field input[type="text"], .sdc-field input[type="password"], .sdc-field select { width: 100%; padding: 9px 11px; border: 1.5px solid #d2e0e1; border-radius: 9px; font-size: 13.5px; background: #fbfdfd; box-sizing: border-box; }
      .sdc-perm-box { background: #f4f9f9; border: 1px solid #d2e0e1; border-radius: 9px; padding: 10px 12px; margin: 12px 0; }
      .sdc-perm-box label { display: flex; align-items: center; gap: 8px; font-size: 12.5px; font-weight: 600; margin: 6px 0; cursor: pointer; }
      .sdc-modal-footer { display: flex; gap: 10px; justify-content: flex-end; flex-wrap: wrap; margin-top: 12px; }
      .sdc-btn { border: 0; border-radius: 9px; padding: 9px 15px; cursor: pointer; font-weight: 700; font-size: 13px; display: inline-flex; align-items: center; gap: 6px; }
      .sdc-btn:disabled { opacity: 0.7; cursor: not-allowed; }
      .sdc-btn-primary { background: #00565a; color: #fff; }
      .sdc-btn-secondary { background: #e9f0f0; color: #243b3e; }
      .sdc-btn-danger { background: #b83232; color: #fff; }
      .sdc-tabs { display: flex; gap: 6px; border-bottom: 1.5px solid #d7e5e6; padding-bottom: 10px; margin-bottom: 12px; }
      .sdc-tab-btn { flex: 1; border: 1.5px solid #d2e0e1; background: #f4f9f9; color: #243b3e; border-radius: 9px; padding: 8px 12px; font-size: 13px; font-weight: 700; cursor: pointer; transition: all 0.15s ease; }
      .sdc-tab-btn:hover { background: #e8f3f3; }
      .sdc-tab-btn.active { background: #00565a; color: #fff; border-color: #00565a; }
      .sdc-tab-panel[hidden] { display: none; }
      .sdc-loading-bar { display: none; align-items: center; gap: 9px; padding: 10px 12px; margin-bottom: 12px; border-radius: 9px; background: #eef7f7; border: 1px solid #c6e0e2; color: #00565a; font-size: 12.5px; font-weight: 700; }
      .sdc-loading-bar.active { display: flex; }
      .sdc-loading-bar .sdc-spinner { border-color: rgba(0,86,90,0.25); border-top-color: #00565a; }
      .sdc-spinner { width: 14px; height: 14px; border: 2px solid rgba(255,255,255,0.4); border-top-color: #fff; border-radius: 50%; animation: sdc-spin 0.7s linear infinite; display: inline-block; }
      html.sdc-screen-locked, body.sdc-screen-locked { overflow: hidden !important; pointer-events: none !important; user-select: none !important; }
      .sdc-global-blocker { display: none; position: fixed; inset: 0; z-index: 2147483647; background: rgba(0, 61, 64, 0.56); backdrop-filter: blur(3px); align-items: center; justify-content: center; padding: 16px; pointer-events: all !important; cursor: wait; }
      .sdc-global-blocker.open { display: flex; }
      .sdc-global-blocker-card { background: #fff; color: #003d40; border: 1px solid #c6e0e2; border-radius: 14px; padding: 22px 26px; display: flex; flex-direction: column; align-items: center; gap: 10px; min-width: 230px; text-align: center; font-weight: 700; font-size: 14px; box-shadow: 0 18px 46px rgba(0,0,0,0.34); }
      .sdc-tooth-loader { position: relative; width: 68px; height: 72px; display: grid; place-items: center; }
      .sdc-tooth-svg { width: 54px; height: 58px; overflow: visible; filter: drop-shadow(0 6px 14px rgba(0, 86, 90, 0.2)); animation: sdcToothFloat 1.8s ease-in-out infinite; }
      .sdc-tooth-outline { fill: #ffffff; stroke: #00565a; stroke-width: 2.6; stroke-linejoin: round; stroke-linecap: round; }
      .sdc-tooth-liquid { animation: sdcToothFill 1.8s ease-in-out infinite; }
      .sdc-tooth-shine { fill: none; stroke: rgba(255, 255, 255, 0.88); stroke-width: 2.2; stroke-linecap: round; }
      .sdc-tooth-spark { fill: #00a8a8; animation: sdcToothSpark 1.6s ease-in-out infinite; transform-origin: 48px 15px; }
      .sdc-tooth-ring { position: absolute; inset: 0; border-radius: 999px; border: 2px solid rgba(0, 86, 90, 0.2); border-top-color: #007075; animation: sdcRingSpin 1.35s linear infinite; }
      .sdc-tooth-dots { display: inline-flex; gap: 4px; margin-top: 2px; }
      .sdc-tooth-dots span { width: 6px; height: 6px; border-radius: 999px; background: #00565a; opacity: 0.35; animation: sdcDotPulse 1.1s ease-in-out infinite; }
      .sdc-tooth-dots span:nth-child(2) { animation-delay: 0.18s; }
      .sdc-tooth-dots span:nth-child(3) { animation-delay: 0.36s; }
      @keyframes sdcToothFloat { 0%, 100% { transform: translateY(0px) scale(1); } 50% { transform: translateY(-3px) scale(1.03); } }
      @keyframes sdcToothFill { 0% { transform: translateY(48px); } 55% { transform: translateY(6px); } 100% { transform: translateY(48px); } }
      @keyframes sdcToothSpark { 0%, 100% { opacity: 0.2; transform: scale(0.7); } 50% { opacity: 1; transform: scale(1.25); } }
      @keyframes sdcRingSpin { to { transform: rotate(360deg); } }
      @keyframes sdcDotPulse { 0%, 100% { opacity: 0.25; transform: scale(0.85); } 50% { opacity: 1; transform: scale(1.15); } }
      @keyframes sdc-spin { to { transform: rotate(360deg); } }

      /* Mobile hamburger button (left side) */
      .sdc-hamburger-btn {
        display: none;
        align-items: center;
        justify-content: center;
        width: 40px;
        height: 40px;
        padding: 0;
        border-radius: 9px;
        background: rgba(255,255,255,0.16);
        border: 1px solid rgba(255,255,255,0.34);
        color: #fff;
        font-size: 20px;
        line-height: 1;
        cursor: pointer;
        flex-shrink: 0;
        transition: background-color 0.2s ease, transform 0.15s ease;
      }
      .sdc-hamburger-btn:hover { background: rgba(255,255,255,0.26); }
      .sdc-hamburger-btn:active { transform: scale(0.95); }

      /* Backdrop overlay for mobile slide-out drawer */
      .sdc-nav-backdrop {
        display: none;
        position: fixed;
        inset: 0;
        z-index: 190;
        background: rgba(0, 32, 34, 0.48);
        backdrop-filter: blur(2px);
        opacity: 0;
        pointer-events: none;
        transition: opacity 0.28s ease;
      }
      .sdc-nav-backdrop.open {
        opacity: 1;
        pointer-events: auto;
      }
      html.sdc-mobile-nav-open,
      body.sdc-mobile-nav-open {
        overflow: hidden !important;
        overscroll-behavior: none !important;
      }

      /* Drawer header inside mobile menu (hidden on desktop) */
      .sdc-drawer-head {
        display: none;
      }

      @media (max-width: 820px) {
        .topbar { padding: 10px 14px; }
        .topbar-inner {
          flex-wrap: nowrap;
          justify-content: flex-start;
          gap: 10px;
        }
        .sdc-hamburger-btn {
          display: inline-flex;
          order: -1;
        }
        .brand {
          flex: 1 1 auto;
          min-width: 0;
          gap: 10px;
        }
        .brand-avatar { width: 40px; height: 40px; font-size: 13px; }
        .brand-title { font-size: 14px; line-height: 1.2; }
        .brand-title .brand-welcome { font-size: 11px; }

        .sdc-nav-backdrop { display: block; }

        /* Left-to-right slide-in vertical drawer */
        .nav-group {
          position: fixed;
          top: 0;
          left: 0;
          bottom: 0;
          z-index: 200;
          width: min(295px, 82vw);
          max-width: 100%;
          display: flex;
          flex-direction: column;
          align-items: stretch;
          gap: 6px;
          padding: 0 14px 20px;
          margin: 0;
          background: linear-gradient(180deg, #004e52 0%, #00666b 100%);
          color: #fff;
          box-shadow: 6px 0 28px rgba(0, 28, 30, 0.36);
          overflow-y: auto;
          transform: translateX(-104%);
          opacity: 0.6;
          transition: transform 0.32s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.25s ease;
          pointer-events: none;
        }
        .nav-group.open {
          transform: translateX(0);
          opacity: 1;
          pointer-events: auto;
        }

        .sdc-drawer-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          padding: 16px 2px 14px;
          margin-bottom: 8px;
          border-bottom: 1px solid rgba(255,255,255,0.2);
          font-size: 15px;
          font-weight: 700;
          color: #fff;
        }
        .sdc-drawer-close {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          width: 34px;
          height: 34px;
          border-radius: 8px;
          border: 1px solid rgba(255,255,255,0.3);
          background: rgba(255,255,255,0.14);
          color: #fff;
          font-size: 20px;
          line-height: 1;
          cursor: pointer;
        }
        .sdc-drawer-close:hover { background: rgba(255,255,255,0.25); }

        .clinic-nav {
          display: flex;
          flex-direction: column;
          width: 100%;
          padding: 0;
          gap: 4px;
          background: transparent;
          border-radius: 0;
        }
        .clinic-nav a,
        .btn-print-top {
          display: flex;
          align-items: center;
          justify-content: flex-start;
          width: 100%;
          padding: 12px 14px;
          border-radius: 10px;
          font-size: 14px;
          font-weight: 600;
          text-align: left;
          color: rgba(255,255,255,0.95);
          background: rgba(255,255,255,0.08);
          border: 1px solid rgba(255,255,255,0.12);
          box-sizing: border-box;
          transition: background-color 0.18s ease, transform 0.28s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.25s ease;
        }
        .clinic-nav a:hover,
        .btn-print-top:hover {
          background: rgba(255,255,255,0.18);
        }
        .clinic-nav a.active {
          background: #fff;
          color: #00565a;
          border-color: #fff;
          box-shadow: 0 3px 10px rgba(0,0,0,0.16);
        }

        /* Subtle staggered slide-in for list items */
        .nav-group .clinic-nav a,
        .nav-group .btn-print-top,
        .nav-group .sdc-settings-wrap {
          transform: translateX(-14px);
          opacity: 0;
          transition: transform 0.3s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.25s ease, background-color 0.18s ease;
        }
        .nav-group.open .clinic-nav a,
        .nav-group.open .btn-print-top,
        .nav-group.open .sdc-settings-wrap {
          transform: translateX(0);
          opacity: 1;
        }
        .nav-group.open .clinic-nav a:nth-child(1) { transition-delay: 0.05s; }
        .nav-group.open .clinic-nav a:nth-child(2) { transition-delay: 0.09s; }
        .nav-group.open .clinic-nav a:nth-child(3) { transition-delay: 0.13s; }
        .nav-group.open > .btn-print-top { transition-delay: 0.17s; }
        .nav-group.open > .sdc-settings-wrap { transition-delay: 0.20s; }
        .nav-group.open > #sdcLogoutBtn { transition-delay: 0.24s; margin-top: auto; }

        .sdc-settings-wrap { width: 100%; }
        .sdc-settings-menu {
          position: static;
          width: 100%;
          min-width: 0;
          margin-top: 0;
          padding: 0 6px;
          max-height: 0;
          overflow: hidden;
          opacity: 0;
          visibility: hidden;
          transform: translateY(-4px);
          transform-origin: top center;
          box-shadow: none;
          border: 1px solid transparent;
          background: rgba(255, 255, 255, 0.11);
          border-radius: 11px;
          transition: max-height 0.32s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.24s ease, margin-top 0.24s ease, padding 0.24s ease, transform 0.26s ease, border-color 0.24s ease, visibility 0.24s ease;
        }
        .sdc-settings-menu.open {
          max-height: 320px;
          margin-top: 6px;
          padding: 6px;
          opacity: 1;
          visibility: visible;
          transform: translateY(0);
          border-color: rgba(255, 255, 255, 0.2);
        }
        .sdc-settings-item {
          padding: 10px 11px;
          font-size: 13.5px;
          color: rgba(255, 255, 255, 0.96);
          border-radius: 8px;
        }
        .sdc-settings-item:hover {
          background: rgba(255, 255, 255, 0.16);
          color: #fff;
        }
        .sdc-settings-ico {
          background: rgba(255, 255, 255, 0.16);
          color: #fff;
        }
        .sdc-settings-item:hover .sdc-settings-ico {
          background: #fff;
          color: #00565a;
        }
      }

      @media print { .topbar, .sdc-nav-backdrop, .sdc-modal-backdrop, .sdc-global-blocker { display: none !important; } }
    `;
    document.head.appendChild(style);
  }

  function ensureEndpointModal() {
    let backdrop = document.getElementById('sdcEndpointModal');
    if (backdrop) return backdrop;
    backdrop = document.createElement('div');
    backdrop.id = 'sdcEndpointModal';
    backdrop.className = 'sdc-modal-backdrop';
    backdrop.innerHTML = `
      <div class="sdc-modal-card">
        <div class="sdc-modal-header">
          <h2 style="font-size:15.5px;margin:0;">Endpoint Settings</h2>
          <button type="button" class="sdc-modal-close" id="sdcCloseEpBtn">&times;</button>
        </div>
        <div class="sdc-modal-body">
          <div class="sdc-loading-bar" id="sdcEpLoading" role="status" aria-live="polite">
            <span class="sdc-spinner"></span>
            <span class="sdc-loading-text">Saving endpoint settings...</span>
          </div>
          <div class="sdc-field">
            <label for="sdcModalScriptUrl">Apps Script Web App URL</label>
            <input type="text" id="sdcModalScriptUrl">
          </div>
          <div class="sdc-field">
            <label for="sdcModalLookupAction">Lookup Action</label>
            <input type="text" id="sdcModalLookupAction">
          </div>
          <div id="sdcEpErr" style="display:none;font-size:12px;font-weight:700;"></div>
          <div class="sdc-modal-footer">
            <button type="button" class="sdc-btn sdc-btn-secondary" id="sdcCancelEpBtn">Cancel</button>
            <button type="button" class="sdc-btn sdc-btn-primary" id="sdcSaveEpBtn">Save</button>
          </div>
        </div>
      </div>`;
    document.body.appendChild(backdrop);

    const close = () => {
      if (SDC_BLOCKER.isBlocking()) return;
      backdrop.classList.remove('open');
    };
    document.getElementById('sdcCloseEpBtn').addEventListener('click', close);
    document.getElementById('sdcCancelEpBtn').addEventListener('click', close);
    backdrop.addEventListener('click', e => { if (e.target === backdrop) close(); });

    document.getElementById('sdcSaveEpBtn').addEventListener('click', async () => {
      const saveBtn = document.getElementById('sdcSaveEpBtn');
      const url = document.getElementById('sdcModalScriptUrl').value.trim();
      const act = document.getElementById('sdcModalLookupAction').value.trim() || 'getPrescriptions';
      const err = document.getElementById('sdcEpErr');
      err.style.display = 'none';
      if (!/^https:\/\//i.test(url)) {
        err.style.color = '#c93b3b';
        err.textContent = 'URL must start with https://';
        err.style.display = 'block';
        return;
      }
      const session = getSession();
      if (!canAccessSettings(session)) {
        err.style.color = '#c93b3b';
        err.textContent = 'Permission denied.';
        err.style.display = 'block';
        return;
      }
      const lockIds = ['sdcModalScriptUrl', 'sdcModalLookupAction', 'sdcCancelEpBtn', 'sdcCloseEpBtn'];
      setModalLoading('sdcEpLoading', true, 'Saving endpoint settings...', lockIds);
      setBtnLoading(saveBtn, true, 'Saving...', 'Save');
      try {
        await SDC_BLOCKER.run('Saving endpoint settings...', async () => {
          const res = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: JSON.stringify({ action: 'updateConfig', authToken: session.token, config: { scriptUrl: url, lookupAction: act } }),
          });
          const data = await parseJsonSafe(res);
          if (!data || data.result !== 'success') {
            err.style.color = '#c93b3b';
            err.textContent = data?.message || 'Save failed.';
            err.style.display = 'block';
            return;
          }
          sessionStorage.setItem(SCRIPT_URL_KEY, url);
          sessionStorage.setItem(LOOKUP_ACTION_KEY, act);
          backdrop.classList.remove('open');
        });
      } catch (e) {
        err.style.color = '#c93b3b';
        err.textContent = e.message || 'Could not save endpoint settings.';
        err.style.display = 'block';
      } finally {
        setBtnLoading(saveBtn, false, '', 'Save');
        setModalLoading('sdcEpLoading', false, '', lockIds);
      }
    });
    return backdrop;
  }

  function isActiveUser(user) {
    return String((user && user.status) || 'active').trim().toLowerCase() === 'active';
  }

  function buildUserOptionHtml(users) {
    const activeUsers = (Array.isArray(users) ? users : []).filter(isActiveUser);
    return activeUsers.map(u => {
      const label = `${u.username} (${u.role})`;
      return `<option value="${escapeHtml(u.username)}">${escapeHtml(label)}</option>`;
    }).join('');
  }

  function syncPermissionCheckboxes() {
    const select = document.getElementById('sdcTargetUserSelect');
    const permBox = document.getElementById('sdcPermBox');
    const session = getSession();
    if (!select) return;
    const uname = select.value;
    const rec = cachedUsers.find(u => normalizeUser(u.username) === normalizeUser(uname));
    const isTargetAdmin = rec && String(rec.role).toUpperCase() === 'ADMIN';
    const cbSettings = document.getElementById('sdcPermSettings');
    const cbUsers = document.getElementById('sdcPermUsers');
    const savePermBtn = document.getElementById('sdcSavePermBtn');
    if (permBox && cbSettings) {
      const p = (rec && rec.permissions) || {};
      cbSettings.checked = isTargetAdmin ? true : Boolean(p.canSettings);
      cbSettings.disabled = isTargetAdmin || !isAdminSession(session);
      if (savePermBtn) savePermBtn.disabled = isTargetAdmin || !isAdminSession(session);
    }
  }

  function renderUserSelectOptions(selectedUsername) {
    const select = document.getElementById('sdcTargetUserSelect');
    if (!select) return;
    if (!cachedUsers.length) {
      select.innerHTML = '<option value="">No users found</option>';
      syncPermissionCheckboxes();
      return;
    }
    const targetNorm = normalizeUser(selectedUsername);
    select.innerHTML = buildUserOptionHtml(cachedUsers);
    if (targetNorm) {
      const match = cachedUsers.find(u => normalizeUser(u.username) === targetNorm);
      if (match) select.value = match.username;
    }
    syncPermissionCheckboxes();
  }

  function ensureAdminUsersModal() {
    const isAdmin = isAdminSession(getSession());
    let backdrop = document.getElementById('sdcUsersModal');
    if (backdrop && backdrop.dataset.renderedForAdmin !== String(isAdmin)) {
      backdrop.remove();
      backdrop = null;
    }
    if (backdrop) return backdrop;

    backdrop = document.createElement('div');
    backdrop.id = 'sdcUsersModal';
    backdrop.className = 'sdc-modal-backdrop';
    backdrop.dataset.renderedForAdmin = String(isAdmin);
    backdrop.innerHTML = `
      <div class="sdc-modal-card">
        <div class="sdc-modal-header">
          <h2 style="font-size:15.5px;margin:0;">Change Password</h2>
          <button type="button" class="sdc-modal-close" id="sdcCloseUsersBtn">&times;</button>
        </div>
        <div class="sdc-modal-body">
          <div class="sdc-loading-bar" id="sdcUsersLoading" role="status" aria-live="polite">
            <span class="sdc-spinner"></span>
            <span class="sdc-loading-text">Loading users...</span>
          </div>
          <div class="sdc-field">
            <label for="sdcTargetUserSelect">User Account</label>
            <select id="sdcTargetUserSelect"></select>
          </div>
          <div class="sdc-field">
            <label for="sdcNewPasswordInput">New Password (4-20 digits only)</label>
            <input type="password" id="sdcNewPasswordInput" inputmode="numeric" maxlength="20" autocomplete="new-password" placeholder="4-20 digits only">
          </div>
          <div class="sdc-field">
            <label for="sdcConfirmPasswordInput">Confirm New Password</label>
            <input type="password" id="sdcConfirmPasswordInput" inputmode="numeric" maxlength="20" autocomplete="new-password" placeholder="Re-enter digits">
          </div>
          ${isAdmin ? `
          <div class="sdc-perm-box" id="sdcPermBox">
            <div style="font-size:12px;font-weight:700;margin-bottom:4px;">User Permissions (Admin Only)</div>
            <label><input type="checkbox" id="sdcPermSettings"> Show Settings / Endpoint</label>
            <div style="margin-top:8px;">
              <button type="button" class="sdc-btn sdc-btn-secondary" id="sdcSavePermBtn">Save Permissions</button>
            </div>
          </div>` : ''}
          <div id="sdcUsersMsg" style="display:none;font-size:12px;font-weight:700;margin-bottom:8px;"></div>
          <div class="sdc-modal-footer">
            <button type="button" class="sdc-btn sdc-btn-secondary" id="sdcCancelUsersBtn">Close</button>
            <button type="button" class="sdc-btn sdc-btn-primary" id="sdcSavePasswordBtn">Update Password</button>
          </div>
        </div>
      </div>`;
    document.body.appendChild(backdrop);

    const close = () => {
      if (SDC_BLOCKER.isBlocking()) return;
      backdrop.classList.remove('open');
      document.getElementById('sdcNewPasswordInput').value = '';
      document.getElementById('sdcConfirmPasswordInput').value = '';
    };
    document.getElementById('sdcCloseUsersBtn').addEventListener('click', close);
    document.getElementById('sdcCancelUsersBtn').addEventListener('click', close);
    backdrop.addEventListener('click', e => { if (e.target === backdrop) close(); });
    document.getElementById('sdcTargetUserSelect').addEventListener('change', syncPermissionCheckboxes);

    document.getElementById('sdcSavePermBtn')?.addEventListener('click', async () => {
      const savePermBtn = document.getElementById('sdcSavePermBtn');
      const session = getSession();
      const targetUsername = document.getElementById('sdcTargetUserSelect').value;
      const permissions = {
        canSettings: Boolean(document.getElementById('sdcPermSettings')?.checked),
        canManageUsers: false,
      };
      const msgEl = document.getElementById('sdcUsersMsg');
      if (msgEl) msgEl.style.display = 'none';
      if (!isAdminSession(session) || !targetUsername) return;

      const lockIds = ['sdcTargetUserSelect', 'sdcNewPasswordInput', 'sdcConfirmPasswordInput', 'sdcPermSettings', 'sdcPermUsers', 'sdcSavePasswordBtn', 'sdcCancelUsersBtn', 'sdcCloseUsersBtn'];
      setModalLoading('sdcUsersLoading', true, 'Saving permissions...', lockIds);
      setBtnLoading(savePermBtn, true, 'Saving...', 'Save Permissions');
      try {
        await SDC_BLOCKER.run('Saving permissions...', async () => {
          const res = await fetch(getEndpoint(), {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: JSON.stringify({ action: 'adminSetUserPermissions', authToken: session.token, targetUsername, permissions }),
          });
          const data = await parseJsonSafe(res);
          if (!data || data.result !== 'success') {
            showUsersMessage(data?.message || 'Could not update permissions.', true);
            return;
          }
          const rec = cachedUsers.find(u => normalizeUser(u.username) === normalizeUser(targetUsername));
          if (rec) rec.permissions = data.permissions || permissions;
          showUsersMessage(data.message || `Permissions updated for ${targetUsername}.`, false);
        });
      } catch (e) {
        showUsersMessage(e.message || 'Could not save permissions.', true);
      } finally {
        setBtnLoading(savePermBtn, false, '', 'Save Permissions');
        setModalLoading('sdcUsersLoading', false, '', lockIds);
        syncPermissionCheckboxes();
      }
    });

    document.getElementById('sdcSavePasswordBtn').addEventListener('click', async () => {
      const saveBtn = document.getElementById('sdcSavePasswordBtn');
      const session = getSession();
      const targetUsername = document.getElementById('sdcTargetUserSelect').value;
      const newPassword = document.getElementById('sdcNewPasswordInput').value;
      const confirmPassword = document.getElementById('sdcConfirmPasswordInput').value;
      const msgEl = document.getElementById('sdcUsersMsg');
      if (msgEl) msgEl.style.display = 'none';

      if (!canManageUsers(session)) {
        showUsersMessage('Permission denied.', true);
        return;
      }
      if (!targetUsername) {
        showUsersMessage('Select a user account.', true);
        return;
      }
      if (!validateNumericPassword(newPassword)) {
        showUsersMessage('Password must be 4-20 digits only.', true);
        return;
      }
      if (newPassword !== confirmPassword) {
        showUsersMessage('Passwords do not match.', true);
        return;
      }

      const lockIds = ['sdcTargetUserSelect', 'sdcNewPasswordInput', 'sdcConfirmPasswordInput', 'sdcPermSettings', 'sdcPermUsers', 'sdcSavePermBtn', 'sdcCancelUsersBtn', 'sdcCloseUsersBtn'];
      setModalLoading('sdcUsersLoading', true, 'Updating password...', lockIds);
      setBtnLoading(saveBtn, true, 'Updating...', 'Update Password');
      try {
        await SDC_BLOCKER.run('Updating password...', async () => {
          const res = await fetch(getEndpoint(), {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: JSON.stringify({
              action: 'adminSetUserPassword',
              authToken: session.token,
              targetUsername,
              newPassword,
            }),
          });
          const data = await parseJsonSafe(res);
          if (!data || data.result !== 'success') {
            showUsersMessage(data?.message || 'Password update failed.', true);
            return;
          }
          document.getElementById('sdcNewPasswordInput').value = '';
          document.getElementById('sdcConfirmPasswordInput').value = '';
          showUsersMessage(data.message || `Password updated for ${targetUsername}.`, false);
        });
      } catch (e) {
        showUsersMessage(e.message || 'Could not update password.', true);
      } finally {
        setBtnLoading(saveBtn, false, '', 'Update Password');
        setModalLoading('sdcUsersLoading', false, '', lockIds);
        syncPermissionCheckboxes();
      }
    });

    return backdrop;
  }

  async function refreshUsersList(preferredUsername, options = {}) {
	  const session = getSession();
	  if (!session) return;

	  if (!options.force && cachedUsers.length && (Date.now() - cachedUsersAt) < USERS_CACHE_TTL_MS) {
		renderUserSelectOptions(preferredUsername);
		syncManageUserSelect(preferredUsername);
		return;
	  }
    const endpoint = getEndpoint();
    if (!/^https:\/\//i.test(endpoint)) {
      const errText = 'No Apps Script endpoint configured. Open Settings -> Endpoint.';
      showUsersMessage(errText, true);
      showManageUsersMessage(errText, true);
      return;
    }
    const select = document.getElementById('sdcTargetUserSelect');
    const manageSelect = document.getElementById('sdcManageTargetUserSelect');
    const barId = options.barId || null;
    const lockIds = options.lockIds || [];
    const blockerText = options.blockerText || options.loadingText || 'Loading users...';
    if (barId) setModalLoading(barId, true, options.loadingText || 'Loading users...', lockIds);
    if (!isAdminSession(session)) {
      const errText = 'Admin privileges required to list users.';
      showUsersMessage(errText, true);
      showManageUsersMessage(errText, true);
      return;
    }

    try {
      await SDC_BLOCKER.run(blockerText, async () => {
        const url = `${endpoint}?action=listUsers&authToken=${encodeURIComponent(session.token)}`;
        const res = await fetch(url);
        const data = await parseJsonSafe(res);
        if (!data || data.result !== 'success' || !Array.isArray(data.users)) {
          if (select) select.innerHTML = '';
          if (manageSelect) manageSelect.innerHTML = '';
          const errText = data?.message || 'Failed to load users.';
          showUsersMessage(errText, true);
          showManageUsersMessage(errText, true);
          return;
        }
        
		cachedUsers = Array.isArray(data.users) ? data.users : [];
		cachedUsersAt = Date.now();
        renderUserSelectOptions(preferredUsername || (select ? select.value : ''));
        syncManageUserSelect(preferredUsername);
      });
    } finally {
      if (barId) setModalLoading(barId, false, '', lockIds);
    }
  }

  async function openAdminUsersModal() {
    const session = getSession();
    if (!canManageUsers(session)) return;
    const modal = ensureAdminUsersModal();
    const select = document.getElementById('sdcTargetUserSelect');
    const msgEl = document.getElementById('sdcUsersMsg');
    if (msgEl) msgEl.style.display = 'none';
    select.innerHTML = '<option value="">Loading users...</option>';
    modal.classList.add('open');

    try {
      await refreshUsersList(null, {
        barId: 'sdcUsersLoading',
        loadingText: 'Loading users...',
        blockerText: 'Loading users...',
        lockIds: ['sdcTargetUserSelect', 'sdcNewPasswordInput', 'sdcConfirmPasswordInput', 'sdcSavePasswordBtn', 'sdcSavePermBtn', 'sdcCancelUsersBtn', 'sdcCloseUsersBtn']
      });
    } catch (e) {
      select.innerHTML = '';
      showUsersMessage(e.message || 'Could not fetch users.', true);
    }
  }

  function showManageUsersMessage(text, isError) {
    const msgEl = document.getElementById('sdcManageUsersMsg');
    if (!msgEl) return;
    msgEl.style.color = isError ? '#c93b3b' : '#157a46';
    msgEl.textContent = text;
    msgEl.style.display = 'block';
  }

  function syncManageUserSelect(selectedUsername) {
    const select = document.getElementById('sdcManageTargetUserSelect');
    const removeBtn = document.getElementById('sdcRemoveUserBtn');
    const session = getSession();
    if (!select) return;
    if (!cachedUsers.length) {
      select.innerHTML = '<option value="">No users found</option>';
      if (removeBtn) removeBtn.disabled = true;
      return;
    }
    const targetNorm = normalizeUser(selectedUsername || select.value);
    select.innerHTML = buildUserOptionHtml(cachedUsers);

    if (targetNorm) {
      const match = cachedUsers.find(u => normalizeUser(u.username) === targetNorm);
      if (match) select.value = match.username;
    }
    const uname = select.value;
    const rec = cachedUsers.find(u => normalizeUser(u.username) === normalizeUser(uname));
    const isSelf = Boolean(session && normalizeUser(uname) === normalizeUser(session.user || session.username));
    if (removeBtn) {
      removeBtn.disabled = !uname || isSelf || Boolean(rec && String(rec.status || '').toLowerCase() === 'disabled');
    }
  }

  function setManageUsersTab(tabName) {
    const normalized = tabName === 'remove' ? 'remove' : 'add';
    const addTab = document.getElementById('sdcTabAddUser');
    const removeTab = document.getElementById('sdcTabRemoveUser');
    const addPanel = document.getElementById('sdcPanelAddUser');
    const removePanel = document.getElementById('sdcPanelRemoveUser');
    const msgEl = document.getElementById('sdcManageUsersMsg');

    if (addTab) {
      const active = normalized === 'add';
      addTab.classList.toggle('active', active);
      addTab.setAttribute('aria-selected', active ? 'true' : 'false');
    }
    if (removeTab) {
      const active = normalized === 'remove';
      removeTab.classList.toggle('active', active);
      removeTab.setAttribute('aria-selected', active ? 'true' : 'false');
    }
    if (addPanel) addPanel.hidden = normalized !== 'add';
    if (removePanel) removePanel.hidden = normalized !== 'remove';
    if (msgEl) msgEl.style.display = 'none';
    resetManageUsersForm();
  }

  function resetManageUsersForm() {
    const userEl = document.getElementById('sdcNewUsername');
    const roleEl = document.getElementById('sdcNewUserRole');
    const pinEl = document.getElementById('sdcNewUserPin');
    const msgEl = document.getElementById('sdcManageUsersMsg');
    if (userEl) userEl.value = '';
    if (roleEl) roleEl.value = 'STAFF';
    if (pinEl) pinEl.value = '';
    if (msgEl) {
      msgEl.textContent = '';
      msgEl.style.display = 'none';
    }
  }

  function ensureManageUsersModal() {
    let backdrop = document.getElementById('sdcManageUsersModal');
    if (backdrop) return backdrop;

    backdrop = document.createElement('div');
    backdrop.id = 'sdcManageUsersModal';
    backdrop.className = 'sdc-modal-backdrop';
    backdrop.innerHTML = `
      <div class="sdc-modal-card">
        <div class="sdc-modal-header">
          <h2 style="font-size:15.5px;margin:0;">Add / Remove Users</h2>
          <button type="button" class="sdc-modal-close" id="sdcCloseManageUsersBtn">&times;</button>
        </div>
        <div class="sdc-modal-body">
          <div class="sdc-loading-bar" id="sdcManageUsersLoading" role="status" aria-live="polite">
            <span class="sdc-spinner"></span>
            <span class="sdc-loading-text">Loading users...</span>
          </div>
          <div class="sdc-tabs" role="tablist" aria-label="Manage Users Tabs">
            <button type="button" class="sdc-tab-btn active" id="sdcTabAddUser" role="tab" aria-selected="true" aria-controls="sdcPanelAddUser">Add User</button>
            <button type="button" class="sdc-tab-btn" id="sdcTabRemoveUser" role="tab" aria-selected="false" aria-controls="sdcPanelRemoveUser">Remove User</button>
          </div>

          <div class="sdc-tab-panel" id="sdcPanelAddUser" role="tabpanel" aria-labelledby="sdcTabAddUser">
            <div class="sdc-perm-box" id="sdcAddUserBox" style="margin-top:0;">
              <div style="font-size:12px;font-weight:700;margin-bottom:6px;">Add User (Admin Only)</div>
              <div class="sdc-field">
                <label for="sdcNewUsername">Username</label>
                <input type="text" id="sdcNewUsername" autocomplete="off" placeholder="e.g. staff2">
              </div>
              <div class="sdc-field">
                <label for="sdcNewUserRole">Role</label>
                <select id="sdcNewUserRole">
                  <option value="STAFF">STAFF</option>
                  <option value="ADMIN">ADMIN</option>
                </select>
              </div>
              <div class="sdc-field">
                <label for="sdcNewUserPin">Initial PIN (4-20 digits)</label>
                <input type="password" id="sdcNewUserPin" inputmode="numeric" maxlength="20" autocomplete="new-password" placeholder="4-20 digits">
              </div>
              <button type="button" class="sdc-btn sdc-btn-primary" id="sdcAddUserBtn">Add User</button>
            </div>
          </div>

          <div class="sdc-tab-panel" id="sdcPanelRemoveUser" role="tabpanel" aria-labelledby="sdcTabRemoveUser" hidden>
            <div class="sdc-perm-box" id="sdcRemoveUserBox" style="margin-top:0;">
              <div style="font-size:12px;font-weight:700;margin-bottom:6px;">Remove / Disable User (Admin Only)</div>
              <div class="sdc-field">
                <label for="sdcManageTargetUserSelect">User Account</label>
                <select id="sdcManageTargetUserSelect"></select>
              </div>
              <button type="button" class="sdc-btn sdc-btn-danger" id="sdcRemoveUserBtn">Disable Selected User</button>
            </div>
          </div>

          <div id="sdcManageUsersMsg" style="display:none;font-size:12px;font-weight:700;margin-bottom:8px;"></div>
          <div class="sdc-modal-footer">
            <button type="button" class="sdc-btn sdc-btn-secondary" id="sdcCancelManageUsersBtn">Close</button>
          </div>
        </div>
      </div>`;
    document.body.appendChild(backdrop);

    const close = () => {
      if (SDC_BLOCKER.isBlocking()) return;
      backdrop.classList.remove('open');
      resetManageUsersForm();
    };

    document.getElementById('sdcCloseManageUsersBtn').addEventListener('click', close);
    document.getElementById('sdcCancelManageUsersBtn').addEventListener('click', close);
    backdrop.addEventListener('click', e => { if (e.target === backdrop) close(); });

    document.getElementById('sdcTabAddUser').addEventListener('click', () => setManageUsersTab('add'));
    document.getElementById('sdcTabRemoveUser').addEventListener('click', () => setManageUsersTab('remove'));
    document.getElementById('sdcManageTargetUserSelect').addEventListener('change', () => syncManageUserSelect());

    document.getElementById('sdcAddUserBtn')?.addEventListener('click', async () => {
      const addBtn = document.getElementById('sdcAddUserBtn');
      const session = getSession();
      const username = (document.getElementById('sdcNewUsername')?.value || '').trim();
      const role = (document.getElementById('sdcNewUserRole')?.value || 'STAFF').toUpperCase();
      const password = document.getElementById('sdcNewUserPin')?.value || '';
      const msgEl = document.getElementById('sdcManageUsersMsg');
      if (msgEl) msgEl.style.display = 'none';

      if (!canAddOrRemoveUsers(session)) {
        showManageUsersMessage('Admin privileges required.', true);
        return;
      }
      if (!username) {
        showManageUsersMessage('Enter a username.', true);
        return;
      }
      if (/\s/.test(username)) {
        showManageUsersMessage('Username cannot contain spaces (use e.g. shivam.sen or shivam_sen).', true);
        return;
      }
      if (!validateNumericPassword(password)) {
        showManageUsersMessage('Initial PIN must be 4-20 digits only.', true);
        return;
      }

      const lockIds = ['sdcTabAddUser', 'sdcTabRemoveUser', 'sdcNewUsername', 'sdcNewUserRole', 'sdcNewUserPin', 'sdcManageTargetUserSelect', 'sdcRemoveUserBtn', 'sdcCancelManageUsersBtn', 'sdcCloseManageUsersBtn'];
      setModalLoading('sdcManageUsersLoading', true, 'Saving user...', lockIds);
      setBtnLoading(addBtn, true, 'Adding...', 'Add User');
      try {
        let addedMsg = '';
        await SDC_BLOCKER.run('Saving user...', async () => {
          const res = await fetch(getEndpoint(), {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: JSON.stringify({
              action: 'adminAddUser',
              authToken: session.token,
              username,
              role,
              password,
            }),
          });
          const data = await parseJsonSafe(res);
          if (!data || data.result !== 'success') {
            showManageUsersMessage(data?.message || 'Could not add user.', true);
            return;
          }
          addedMsg = data.message || `User ${username} added.`;
          document.getElementById('sdcNewUsername').value = '';
          document.getElementById('sdcNewUserPin').value = '';
          await refreshUsersList(username, {force: true, blockerText: 'Refreshing users...' });
          syncManageUserSelect(username);
          showManageUsersMessage(addedMsg, false);
        });
      } catch (e) {
        showManageUsersMessage(e.message || 'Could not add user.', true);
      } finally {
        setBtnLoading(addBtn, false, '', 'Add User');
        setModalLoading('sdcManageUsersLoading', false, '', lockIds);
      }
    });

    document.getElementById('sdcRemoveUserBtn')?.addEventListener('click', async () => {
      const removeBtn = document.getElementById('sdcRemoveUserBtn');
      const session = getSession();
      const targetUsername = document.getElementById('sdcManageTargetUserSelect').value;
      const msgEl = document.getElementById('sdcManageUsersMsg');
      if (msgEl) msgEl.style.display = 'none';

      if (!canAddOrRemoveUsers(session)) {
        showManageUsersMessage('Admin privileges required.', true);
        return;
      }
      if (!targetUsername) {
        showManageUsersMessage('Select a user account.', true);
        return;
      }
      if (normalizeUser(targetUsername) === normalizeUser(session.user || session.username)) {
        showManageUsersMessage('You cannot disable your own active account.', true);
        return;
      }

      const lockIds = ['sdcTabAddUser', 'sdcTabRemoveUser', 'sdcNewUsername', 'sdcNewUserRole', 'sdcNewUserPin', 'sdcManageTargetUserSelect', 'sdcAddUserBtn', 'sdcCancelManageUsersBtn', 'sdcCloseManageUsersBtn'];
      setModalLoading('sdcManageUsersLoading', true, 'Deleting user...', lockIds);
      setBtnLoading(removeBtn, true, 'Disabling...', 'Disable Selected User');
      try {
        let removedMsg = '';
        await SDC_BLOCKER.run('Deleting user...', async () => {
          const res = await fetch(getEndpoint(), {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: JSON.stringify({
              action: 'adminRemoveUser',
              authToken: session.token,
              targetUsername,
            }),
          });
          const data = await parseJsonSafe(res);
          if (!data || data.result !== 'success') {
            showManageUsersMessage(data?.message || 'Could not disable user.', true);
            return;
          }
          removedMsg = data.message || `Disabled user ${targetUsername}.`;
          await refreshUsersList(targetUsername, {force: true, blockerText: 'Refreshing users...' });
          syncManageUserSelect(targetUsername);
          showManageUsersMessage(removedMsg, false);
        });
      } catch (e) {
        showManageUsersMessage(e.message || 'Could not disable user.', true);
      } finally {
        setBtnLoading(removeBtn, false, '', 'Disable Selected User');
        setModalLoading('sdcManageUsersLoading', false, '', lockIds);
      }
    });

    return backdrop;
  }

  async function openManageUsersModal() {
    const session = getSession();
    if (!canAddOrRemoveUsers(session)) return;
    const modal = ensureManageUsersModal();
    setManageUsersTab('add');
    resetManageUsersForm();
    const select = document.getElementById('sdcManageTargetUserSelect');
    const msgEl = document.getElementById('sdcManageUsersMsg');
    if (msgEl) msgEl.style.display = 'none';
    select.innerHTML = '<option value="">Loading users...</option>';
    modal.classList.add('open');

    try {
      await refreshUsersList(null, {
        barId: 'sdcManageUsersLoading',
        loadingText: 'Loading users...',
        blockerText: 'Loading users...',
        lockIds: ['sdcTabAddUser', 'sdcTabRemoveUser', 'sdcNewUsername', 'sdcNewUserRole', 'sdcNewUserPin', 'sdcManageTargetUserSelect', 'sdcAddUserBtn', 'sdcRemoveUserBtn', 'sdcCancelManageUsersBtn', 'sdcCloseManageUsersBtn']
      });
      syncManageUserSelect();
    } catch (e) {
      select.innerHTML = '';
      showManageUsersMessage(e.message || 'Could not fetch users.', true);
    }
  }

  function openEndpointModal() {
    const m = ensureEndpointModal();
    document.getElementById('sdcModalScriptUrl').value = getEndpoint();
    document.getElementById('sdcModalLookupAction').value = getLookupAction();
    document.getElementById('sdcEpErr').style.display = 'none';
    m.classList.add('open');
  }

  function renderHeader(mount) {
    ensureHeaderStyles();
    const active = getActivePage();
    const session = getSession();
    const isAdmin = isAdminSession(session);
    const showSettings = canAccessSettings(session);
    const showUsers = canManageUsers(session);
    const showAddRemoveUsers = canAddOrRemoveUsers(session);
    const showPrintReport = active === 'lookup';
    const printLabel = mount.dataset.printLabel || 'Print Report';
    mount.innerHTML = `
      <header class="topbar">
        <div class="topbar-inner">
          <div class="sdc-nav-backdrop" id="sdcNavBackdrop" aria-hidden="true"></div>
          <button type="button" class="sdc-hamburger-btn" id="sdcHamburgerBtn" aria-label="Open navigation menu" aria-expanded="false" aria-controls="sdcNavGroup">&#9776;</button>
          <div class="brand">
            ${session ? `<span class="brand-avatar" id="sdcBrandAvatar" aria-hidden="true">SD</span>` : ''}
            <div>
              <div class="brand-title" id="sdcBrandTitle">${getBrandTitleHtml(session)}</div>
              <div class="brand-sub" id="sdcBrandSub">${getBrandSubtitle(session)}</div>
            </div>
          </div>
          <div class="nav-group" id="sdcNavGroup">
            <div class="sdc-drawer-head">
              <span>Menu</span>
              <button type="button" class="sdc-drawer-close" id="sdcDrawerCloseBtn" aria-label="Close navigation menu">&times;</button>
            </div>
            <nav class="clinic-nav">
              <a href="./prescription.html" class="${active === 'prescription' ? 'active' : ''}">Prescription Pad</a>
              <a href="./receipt.html" class="${active === 'receipt' ? 'active' : ''}">Receipt Generator</a>
              ${isAdmin ? `<a href="./patient-lookup.html" class="${active === 'lookup' ? 'active' : ''}">Patient Lookup</a>` : ''}
            </nav>
            ${showPrintReport ? `<button type="button" class="btn-print-top" id="sdcPrintBtn">${escapeHtml(printLabel)}</button>` : ''}
            ${session ? `
            <div class="sdc-settings-wrap">
              <button type="button" class="btn-print-top" id="sdcSettingsBtn" aria-expanded="false" aria-haspopup="true" title="Settings">
                <span>&#9881; Settings</span>
                <span class="sdc-settings-caret" aria-hidden="true">&#9662;</span>
              </button>
              <div class="sdc-settings-menu" id="sdcSettingsMenu" role="menu">
                <button type="button" class="sdc-settings-item" id="sdcMenuProfileBtn" role="menuitem">
                  <span class="sdc-settings-ico" aria-hidden="true">&#128100;</span>
                  <span class="sdc-settings-label">User Profile</span>
                </button>
                ${showUsers ? `<button type="button" class="sdc-settings-item" id="sdcMenuUsersBtn" role="menuitem">
                  <span class="sdc-settings-ico" aria-hidden="true">&#128273;</span>
                  <span class="sdc-settings-label">Change Password</span>
                </button>` : ''}
                ${showAddRemoveUsers ? `<button type="button" class="sdc-settings-item" id="sdcMenuAddRemoveUsersBtn" role="menuitem">
                  <span class="sdc-settings-ico" aria-hidden="true">&#128101;</span>
                  <span class="sdc-settings-label">Add / Remove Users</span>
                </button>` : ''}
                ${showSettings ? `<button type="button" class="sdc-settings-item" id="sdcMenuEndpointBtn" role="menuitem">
                  <span class="sdc-settings-ico" aria-hidden="true">&#128279;</span>
                  <span class="sdc-settings-label">Endpoint</span>
                </button>` : ''}
              </div>
            </div>` : ''}
            <button type="button" class="btn-print-top" id="sdcLogoutBtn">Logout</button>
          </div>
        </div>
      </header>`;

    const navGroup = document.getElementById('sdcNavGroup');
    const navBackdrop = document.getElementById('sdcNavBackdrop');
    const hamburgerBtn = document.getElementById('sdcHamburgerBtn');
    const drawerCloseBtn = document.getElementById('sdcDrawerCloseBtn');
    const menu = document.getElementById('sdcSettingsMenu');
    const settingsBtn = document.getElementById('sdcSettingsBtn');

    const closeMenu = () => {
      menu?.classList.remove('open');
      settingsBtn?.setAttribute('aria-expanded', 'false');
    };

    const closeMobileNav = () => {
      navGroup?.classList.remove('open');
      navBackdrop?.classList.remove('open');
      document.documentElement.classList.remove('sdc-mobile-nav-open');
      document.body.classList.remove('sdc-mobile-nav-open');
      if (hamburgerBtn) {
        hamburgerBtn.setAttribute('aria-expanded', 'false');
        hamburgerBtn.setAttribute('aria-label', 'Open navigation menu');
        hamburgerBtn.innerHTML = '&#9776;';
      }
      closeMenu();
    };

    const openMobileNav = () => {
      navGroup?.classList.add('open');
      navBackdrop?.classList.add('open');
      document.documentElement.classList.add('sdc-mobile-nav-open');
      document.body.classList.add('sdc-mobile-nav-open');
      if (hamburgerBtn) {
        hamburgerBtn.setAttribute('aria-expanded', 'true');
        hamburgerBtn.setAttribute('aria-label', 'Close navigation menu');
        hamburgerBtn.innerHTML = '&times;';
      }
    };

    hamburgerBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (navGroup?.classList.contains('open')) closeMobileNav();
      else openMobileNav();
    });

    drawerCloseBtn?.addEventListener('click', closeMobileNav);
    navBackdrop?.addEventListener('click', closeMobileNav);

    settingsBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      const isOpen = menu?.classList.toggle('open');
      settingsBtn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
    });

    navGroup?.querySelectorAll('.clinic-nav a').forEach(link => {
      link.addEventListener('click', closeMobileNav);
    });

    document.addEventListener('click', (e) => {
      if (menu && !menu.contains(e.target) && e.target !== settingsBtn) closeMenu();
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && navGroup?.classList.contains('open') && !SDC_BLOCKER.isBlocking()) {
        closeMobileNav();
      }
    });

    window.addEventListener('resize', () => {
      if (window.innerWidth > 820) closeMobileNav();
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && SDC_BLOCKER.isBlocking()) {
        e.preventDefault();
        e.stopPropagation();
      }
    }, true);

    document.getElementById('sdcPrintBtn')?.addEventListener('click', () => {
      if (typeof window.SDC_HEADER_ON_PRINT === 'function') window.SDC_HEADER_ON_PRINT();
      else window.print();
    });
    function ensureProfileLoadedAndOpen() {
      if (window.SDC_PROFILE && typeof window.SDC_PROFILE.open === 'function') {
        window.SDC_PROFILE.open();
        return;
      }
      const existing = document.querySelector('script[src*="clinic-profile.js"]');
      if (existing) {
        let tries = 0;
        const poll = setInterval(() => {
          tries += 1;
          if (window.SDC_PROFILE && typeof window.SDC_PROFILE.open === 'function') {
            clearInterval(poll);
            window.SDC_PROFILE.open();
          } else if (tries > 20) {
            clearInterval(poll);
            alert('Profile module could not be loaded on this page.');
          }
        }, 100);
        return;
      }
      const script = document.createElement('script');
      script.src = './clinic-profile.js';
      script.onload = () => {
        if (window.SDC_PROFILE && typeof window.SDC_PROFILE.open === 'function') {
          window.SDC_PROFILE.open();
        } else {
          alert('Profile module loaded, but open() is unavailable.');
        }
      };
      script.onerror = () => {
        alert('Could not load ./clinic-profile.js on this page.');
      };
      document.head.appendChild(script);
    }

    document.getElementById('sdcMenuProfileBtn')?.addEventListener('click', () => {
      closeMobileNav();
      ensureProfileLoadedAndOpen();
    });
    document.getElementById('sdcMenuUsersBtn')?.addEventListener('click', () => {
      closeMobileNav();
      openAdminUsersModal();
    });
    document.getElementById('sdcMenuAddRemoveUsersBtn')?.addEventListener('click', () => {
      closeMobileNav();
      openManageUsersModal();
    });
    document.getElementById('sdcMenuEndpointBtn')?.addEventListener('click', () => {
      closeMobileNav();
      openEndpointModal();
    });
    document.getElementById('sdcLogoutBtn')?.addEventListener('click', logout);
    window.SDC_PROFILE?.refresh?.();
  }

  window.addEventListener('sdc:profile-changed', () => {
    const titleEl = document.getElementById('sdcBrandTitle');
    const subEl = document.getElementById('sdcBrandSub');
    const currentSession = getSession();
    if (currentSession) {
      if (titleEl) titleEl.innerHTML = getBrandTitleHtml(currentSession);
      if (subEl) subEl.innerHTML = getBrandSubtitle(currentSession);
    }
  });



	function getSessionTimeoutMs_(session) {
	  try {
		const storedMin = Number(sessionStorage.getItem('sdc_session_timeout_min'));
		if (Number.isFinite(storedMin) && storedMin > 0) {
		  return Math.round(storedMin * 60 * 1000);
		}
	  } catch (_) {}

	  const fromSession = Number(session && session.timeoutMs);
	  if (Number.isFinite(fromSession) && fromSession > 0) return fromSession;

	  const defaultMins = Number(window.SDC_CONFIG && window.SDC_CONFIG.DEFAULT_SESSION_TIMEOUT_MIN) || 30;
	  return Math.max(0.05, defaultMins) * 60 * 1000;
	}
	
	function touchSessionActivity() {
	  const s = getSession();
	  if (!s) {
		logout();
		return;
	  }

	  const now = Date.now();
	  if (now - sdcLastTouchMs < 10000) return;
	  sdcLastTouchMs = now;

	  const timeoutMs = getSessionTimeoutMs_(s);
	  s.timeoutMs = timeoutMs;
	  s.lastActivityAt = now;
	  s.expiresAt = now + timeoutMs;

	  try {
		sessionStorage.setItem(AUTH_SESSION_KEY, JSON.stringify(s));
	  } catch (_) {}

	  scheduleIdleCheck(s.expiresAt);
	}
	

	function scheduleIdleCheck(expiresAt) {
    if (sdcIdleTimer) clearTimeout(sdcIdleTimer);
    if (sdcLoggingOut) return;

    const target = Number(expiresAt);
    if (!Number.isFinite(target) || target <= 0) {
      logout();
      return;
    }

    const remaining = Math.max(0, target - Date.now());
    sdcIdleTimer = setTimeout(() => {
      if (sdcLoggingOut) return;
      const s = getSession();
      const currentExpiry = Number(s && s.expiresAt);
      if (!s || !Number.isFinite(currentExpiry) || currentExpiry <= Date.now()) {
        logout();
      } else {
        scheduleIdleCheck(currentExpiry);
      }
    }, remaining + 250);
  }

	let sdcTimeoutListenersBound = false;

	function isLoginPage_() {
	  const path = (window.location.pathname || '').toLowerCase();
	  return path.endsWith('index.html') || path.endsWith('/') || path === '';
	}

	function checkSessionExpiredNow_() {
	  if (isLoginPage_()) return false;
	  const hadSessionKey = (() => {
		try { return Boolean(sessionStorage.getItem(AUTH_SESSION_KEY)); }
		catch (_) { return false; }
	  })();
	  if (!getSession()) {
		if (hadSessionKey) logout();
		return true;
	  }
	  return false;
	}

	function startSessionTimeoutWatcher() {
	  const s = getSession();
	  if (!s) {
		logout();
		return;
	  }

	  const expiresAt = Number(s.expiresAt) || (Date.now() + getSessionTimeoutMs_(s));
	  if (expiresAt <= Date.now()) {
		logout();
		return;
	  }

	  scheduleIdleCheck(expiresAt);
	  syncTimeoutFromServerConfig_();

	  if (!window.__sdcExpiryPollId) {
		  window.__sdcExpiryPollId = setInterval(() => {
			if (isLoginPage_() || sdcLoggingOut) return;
			const raw = sessionStorage.getItem(AUTH_SESSION_KEY);
			if (!raw) return;
			const s = getSession();
			if (!s) {
			  logout();
			}
		  }, 3000);
		}

	  if (!sdcTimeoutListenersBound) {
		sdcTimeoutListenersBound = true;

		['click', 'keydown', 'scroll', 'touchstart'].forEach((evt) => {
		  window.addEventListener(evt, touchSessionActivity, { passive: true });
		});

		async function syncTimeoutFromServerConfig_() {
	  const session = getSession();
	  const endpoint = getEndpoint();
	  if (!session || !session.token || !/^https:\/\//i.test(endpoint)) return;
	  try {
		const sep = endpoint.indexOf('?') === -1 ? '?' : '&';
		const url = `${endpoint}${sep}action=getConfig&authToken=${encodeURIComponent(session.token)}&_ts=${Date.now()}`;
		const res = await fetch(url, { cache: 'no-store' });
		const data = await parseJsonSafe(res);
		let mins = Number(data && (data.sessionTimeoutMinutes ?? data.sessionTimeoutMin));
		if ((!data || data.result !== 'success' || !Number.isFinite(mins) || mins <= 0) &&
		    typeof window.SDC_LOAD_SESSION_TIMEOUT_MIN === 'function') {
		  mins = Number(await window.SDC_LOAD_SESSION_TIMEOUT_MIN(true));
		}
		if (Number.isFinite(mins) && mins > 0) {
		  const clamped = Math.min(480, Math.max(0.5, mins));
		  const currentStored = Number(sessionStorage.getItem('sdc_session_timeout_min'));
		  if (currentStored !== clamped) {
		    applySessionTimeoutMinutes(clamped, { broadcast: true });
		  }
		}
	  } catch (_) {}
	}

	document.addEventListener('visibilitychange', () => {
	  if (document.visibilityState === 'visible') {
		if (!checkSessionExpiredNow_()) syncTimeoutFromServerConfig_();
	  }
	});
	
	  }
	}
  function initClinicHeader() {
    applyUrlEndpointOverride();
    ensureEndpointSeeded();
    const activeSession = requireAuth();
    const mount = document.getElementById('clinicHeaderMount');
	   if (mount && activeSession) {
	  renderHeader(mount);
	  startSessionTimeoutWatcher();
	}
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initClinicHeader, { once: true });
  } else {
    initClinicHeader();
  }
	window.addEventListener('pageshow', (event) => {
    if (event.persisted) sdcLoggingOut = false;
    if (isLoginPage_()) return;
    if (event.persisted && !getSession()) {
      requireAuth();
      return;
    }
    checkSessionExpiredNow_();
  });
  window.addEventListener('storage', (event) => {
  if (event.key === 'sdc_logout_signal') {
    clearSessionTimeoutWatcher_();
    clearClientSessionData_();
    if (!isLoginPage_()) {
      window.location.replace(new URL('./index.html', window.location.href).toString());
    }
    return;
  }
  if (event.key === 'sdc_timeout_signal' && event.newValue) {
    try {
      const payload = JSON.parse(event.newValue);
      if (payload && Number(payload.minutes) > 0) {
        applySessionTimeoutMinutes(payload.minutes, { broadcast: false });
      }
    } catch (_) {}
  }
});
 window.SDC_HEADER = {
  getEndpoint,
  getSession,
  isAdminSession,
  canAccessSettings,
  canManageUsers,
  canAddOrRemoveUsers,
  requireAuth,
  logout,
  applySessionTimeoutMinutes,
  renderHeader,
  blocker: SDC_BLOCKER
};
})();