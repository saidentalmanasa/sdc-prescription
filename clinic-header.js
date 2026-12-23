(function () {
  const DEFAULT_EXEC_URL = 'https://script.google.com/macros/s/AKfycbxPSKscHW-2IKWpd0m-EUIlrlTgFMquuZMu4gg0tJBd1VQCp9SnQlnEpuKHlWj5y32yDw/exec';
  const SCRIPT_URL_KEY = 'sdc_script_url';
  const LOOKUP_ACTION_KEY = 'sdc_lookup_action';
  const AUTH_SESSION_KEY = 'sdc_auth_session';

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
    if (!session) return false;
    if (isAdminSession(session)) return true;
    return Boolean(session.permissions && session.permissions.canManageUsers);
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

  function logout() {
    try { sessionStorage.removeItem(AUTH_SESSION_KEY); } catch (_) {}
    window.location.replace('./index.html');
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
      if (!/^https:\/\//i.test(cur)) sessionStorage.setItem(SCRIPT_URL_KEY, DEFAULT_EXEC_URL);
      if (!sessionStorage.getItem(LOOKUP_ACTION_KEY)) sessionStorage.setItem(LOOKUP_ACTION_KEY, 'getPrescriptions');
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

  function ensureHeaderStyles() {
    if (document.getElementById('sdcCommonHeaderStyle')) return;
    const style = document.createElement('style');
    style.id = 'sdcCommonHeaderStyle';
    style.textContent = `
      .topbar { position: sticky; top: 0; z-index: 60; background: linear-gradient(135deg, #00565a 0%, #007075 100%); color: #fff; box-shadow: 0 3px 14px rgba(0,48,51,0.16); padding: 12px 20px; }
      .topbar-inner { max-width: 1320px; margin: 0 auto; display: flex; align-items: center; justify-content: space-between; gap: 14px; flex-wrap: wrap; }
      .brand { display: flex; align-items: center; gap: 11px; }
      .brand-title { font-size: 16px; font-weight: 700; }
      .brand-sub { font-size: 11.5px; opacity: 0.88; }
      .nav-group { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
      .clinic-nav { display: flex; gap: 4px; background: rgba(0,0,0,0.16); padding: 4px; border-radius: 10px; }
      .clinic-nav a { text-decoration: none; color: rgba(255,255,255,0.92); font-size: 12.5px; font-weight: 600; padding: 7px 14px; border-radius: 7px; }
      .clinic-nav a.active { background: #fff; color: #00565a; }
      .btn-print-top { background: rgba(255,255,255,0.16); color: #fff; border: 1px solid rgba(255,255,255,0.32); padding: 8px 13px; border-radius: 8px; font-size: 12.5px; font-weight: 600; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; }
      .sdc-settings-wrap { position: relative; display: inline-block; }
      .sdc-settings-menu { display: none; position: absolute; right: 0; top: calc(100% + 6px); min-width: 220px; background: #fff; color: #162426; border-radius: 11px; box-shadow: 0 12px 30px rgba(0,0,0,0.22); border: 1px solid #d7e5e6; padding: 6px; z-index: 200; }
      .sdc-settings-menu.open { display: block; }
      .sdc-settings-item { width: 100%; background: transparent; border: 0; color: #162426; text-align: left; padding: 9px 12px; border-radius: 8px; font-size: 13px; font-weight: 600; cursor: pointer; }
      .sdc-settings-item:hover { background: #eef6f6; color: #00565a; }
      .sdc-modal-backdrop { display: none; position: fixed; inset: 0; z-index: 9999; background: rgba(10,29,31,0.56); align-items: center; justify-content: center; padding: 14px; }
      .sdc-modal-backdrop.open { display: flex; }
      .sdc-modal-card { background: #fff; color: #162426; border-radius: 14px; width: 100%; max-width: 470px; overflow: hidden; box-shadow: 0 18px 42px rgba(0,0,0,0.25); }
      .sdc-modal-header { padding: 14px 18px; background: #00565a; color: #fff; display: flex; justify-content: space-between; align-items: center; }
      .sdc-modal-close { background: rgba(255,255,255,0.18); border: 0; color: #fff; width: 32px; height: 32px; border-radius: 8px; cursor: pointer; font-size: 18px; line-height: 1; }
      .sdc-modal-body { padding: 16px 18px; }
      .sdc-field { margin-bottom: 12px; }
      .sdc-field label { display: block; font-size: 12px; font-weight: 700; margin-bottom: 5px; }
      .sdc-field input[type="text"], .sdc-field input[type="password"], .sdc-field select { width: 100%; padding: 9px 11px; border: 1.5px solid #d2e0e1; border-radius: 9px; font-size: 13.5px; background: #fbfdfd; }
      .sdc-perm-box { background: #f4f9f9; border: 1px solid #d2e0e1; border-radius: 9px; padding: 10px 12px; margin: 12px 0; }
      .sdc-perm-box label { display: flex; align-items: center; gap: 8px; font-size: 12.5px; font-weight: 600; margin: 6px 0; cursor: pointer; }
      .sdc-modal-footer { display: flex; gap: 10px; justify-content: flex-end; flex-wrap: wrap; margin-top: 12px; }
      .sdc-btn { border: 0; border-radius: 9px; padding: 9px 15px; cursor: pointer; font-weight: 700; font-size: 13px; display: inline-flex; align-items: center; gap: 6px; }
      .sdc-btn:disabled { opacity: 0.7; cursor: not-allowed; }
      .sdc-btn-primary { background: #00565a; color: #fff; }
      .sdc-btn-secondary { background: #e9f0f0; color: #243b3e; }
      .sdc-spinner { width: 14px; height: 14px; border: 2px solid rgba(255,255,255,0.4); border-top-color: #fff; border-radius: 50%; animation: sdc-spin 0.7s linear infinite; display: inline-block; }
      @keyframes sdc-spin { to { transform: rotate(360deg); } }
      @media print { .topbar, .sdc-modal-backdrop { display: none !important; } }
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

    const close = () => backdrop.classList.remove('open');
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
      setBtnLoading(saveBtn, true, 'Saving...', 'Save');
      try {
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
        close();
      } catch (e) {
        err.style.color = '#c93b3b';
        err.textContent = e.message || 'Could not save endpoint settings.';
        err.style.display = 'block';
      } finally {
        setBtnLoading(saveBtn, false, '', 'Save');
      }
    });
    return backdrop;
  }

  let cachedUsers = [];

  function syncPermissionCheckboxes() {
    const select = document.getElementById('sdcTargetUserSelect');
    const permBox = document.getElementById('sdcPermBox');
    if (!select || !permBox) return;
    const uname = select.value;
    const rec = cachedUsers.find(u => u.username === uname);
    const isTargetAdmin = rec && String(rec.role).toUpperCase() === 'ADMIN';
    const cbSettings = document.getElementById('sdcPermSettings');
    const cbUsers = document.getElementById('sdcPermUsers');
    const savePermBtn = document.getElementById('sdcSavePermBtn');
    if (cbSettings && cbUsers) {
      const p = (rec && rec.permissions) || {};
      cbSettings.checked = isTargetAdmin ? true : Boolean(p.canSettings);
      cbUsers.checked = isTargetAdmin ? true : Boolean(p.canManageUsers);
      cbSettings.disabled = isTargetAdmin;
      cbUsers.disabled = isTargetAdmin;
      if (savePermBtn) savePermBtn.disabled = isTargetAdmin;
    }
  }

  function ensureAdminUsersModal() {
    let backdrop = document.getElementById('sdcUsersModal');
    if (backdrop) return backdrop;
    const isAdmin = isAdminSession(getSession());
    backdrop = document.createElement('div');
    backdrop.id = 'sdcUsersModal';
    backdrop.className = 'sdc-modal-backdrop';
    backdrop.innerHTML = `
      <div class="sdc-modal-card">
        <div class="sdc-modal-header">
          <h2 style="font-size:15.5px;margin:0;">Users, Passwords &amp; Permissions</h2>
          <button type="button" class="sdc-modal-close" id="sdcCloseUsersBtn">&times;</button>
        </div>
        <div class="sdc-modal-body">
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
            <label><input type="checkbox" id="sdcPermUsers"> Allow Users &amp; Passwords</label>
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
      backdrop.classList.remove('open');
      document.getElementById('sdcNewPasswordInput').value = '';
      document.getElementById('sdcConfirmPasswordInput').value = '';
    };
    document.getElementById('sdcCloseUsersBtn').addEventListener('click', close);
    document.getElementById('sdcCancelUsersBtn').addEventListener('click', close);
    backdrop.addEventListener('click', e => { if (e.target === backdrop) close(); });
    document.getElementById('sdcTargetUserSelect').addEventListener('change', syncPermissionCheckboxes);

    document.getElementById('sdcSavePermBtn')?.addEventListener('click', async () => {
      const msgEl = document.getElementById('sdcUsersMsg');
      const savePermBtn = document.getElementById('sdcSavePermBtn');
      const session = getSession();
      const targetUsername = document.getElementById('sdcTargetUserSelect').value;
      const permissions = {
        canSettings: Boolean(document.getElementById('sdcPermSettings')?.checked),
        canManageUsers: Boolean(document.getElementById('sdcPermUsers')?.checked),
      };
      msgEl.style.display = 'none';
      if (!isAdminSession(session) || !targetUsername) return;

      setBtnLoading(savePermBtn, true, 'Saving...', 'Save Permissions');
      try {
        const res = await fetch(getEndpoint(), {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({ action: 'adminSetUserPermissions', authToken: session.token, targetUsername, permissions }),
        });
        const data = await parseJsonSafe(res);
        if (!data || data.result !== 'success') {
          msgEl.style.color = '#c93b3b';
          msgEl.textContent = data?.message || 'Could not update permissions.';
          msgEl.style.display = 'block';
          return;
        }
        const rec = cachedUsers.find(u => u.username === targetUsername);
        if (rec) rec.permissions = data.permissions || permissions;
        msgEl.style.color = '#157a46';
        msgEl.textContent = data.message || `Permissions updated for ${targetUsername}.`;
        msgEl.style.display = 'block';
      } catch (e) {
        msgEl.style.color = '#c93b3b';
        msgEl.textContent = e.message || 'Could not save permissions.';
        msgEl.style.display = 'block';
      } finally {
        setBtnLoading(savePermBtn, false, '', 'Save Permissions');
      }
    });

    document.getElementById('sdcSavePasswordBtn').addEventListener('click', async () => {
      const msgEl = document.getElementById('sdcUsersMsg');
      const saveBtn = document.getElementById('sdcSavePasswordBtn');
      const session = getSession();
      const targetUsername = document.getElementById('sdcTargetUserSelect').value;
      const newPassword = document.getElementById('sdcNewPasswordInput').value;
      const confirmPassword = document.getElementById('sdcConfirmPasswordInput').value;

      msgEl.style.display = 'none';
      if (!canManageUsers(session)) {
        msgEl.style.color = '#c93b3b';
        msgEl.textContent = 'Permission denied.';
        msgEl.style.display = 'block';
        return;
      }
      if (!targetUsername) {
        msgEl.style.color = '#c93b3b';
        msgEl.textContent = 'Select a user account.';
        msgEl.style.display = 'block';
        return;
      }
      if (!validateNumericPassword(newPassword)) {
        msgEl.style.color = '#c93b3b';
        msgEl.textContent = 'Password must be 4-20 digits only.';
        msgEl.style.display = 'block';
        return;
      }
      if (newPassword !== confirmPassword) {
        msgEl.style.color = '#c93b3b';
        msgEl.textContent = 'Passwords do not match.';
        msgEl.style.display = 'block';
        return;
      }

      setBtnLoading(saveBtn, true, 'Updating...', 'Update Password');
      try {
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
          msgEl.style.color = '#c93b3b';
          msgEl.textContent = data?.message || 'Password update failed.';
          msgEl.style.display = 'block';
          return;
        }
        document.getElementById('sdcNewPasswordInput').value = '';
        document.getElementById('sdcConfirmPasswordInput').value = '';
        msgEl.style.color = '#157a46';
        msgEl.textContent = data.message || `Password updated for ${targetUsername}.`;
        msgEl.style.display = 'block';
      } catch (e) {
        msgEl.style.color = '#c93b3b';
        msgEl.textContent = e.message || 'Could not update password.';
        msgEl.style.display = 'block';
      } finally {
        setBtnLoading(saveBtn, false, '', 'Update Password');
      }
    });

    return backdrop;
  }

  async function openAdminUsersModal() {
    const session = getSession();
    if (!canManageUsers(session)) return;
    const modal = ensureAdminUsersModal();
    const select = document.getElementById('sdcTargetUserSelect');
    const msgEl = document.getElementById('sdcUsersMsg');
    msgEl.style.display = 'none';
    select.innerHTML = '<option value="">Loading users...</option>';
    modal.classList.add('open');

    try {
      const url = `${getEndpoint()}?action=listUsers&authToken=${encodeURIComponent(session.token)}`;
      const res = await fetch(url);
      const data = await parseJsonSafe(res);
      if (!data || data.result !== 'success' || !Array.isArray(data.users)) {
        select.innerHTML = '';
        msgEl.style.color = '#c93b3b';
        msgEl.textContent = data?.message || 'Failed to load users.';
        msgEl.style.display = 'block';
        return;
      }
      cachedUsers = data.users;
      select.innerHTML = cachedUsers.map(u =>
        `<option value="${String(u.username).replace(/"/g, '&quot;')}">${u.username} (${u.role})</option>`
      ).join('');
      syncPermissionCheckboxes();
    } catch (e) {
      select.innerHTML = '';
      msgEl.style.color = '#c93b3b';
      msgEl.textContent = e.message || 'Could not fetch users.';
      msgEl.style.display = 'block';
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
    const showPrintReport = active === 'lookup';
    const printLabel = mount.dataset.printLabel || 'Print Report';
    mount.innerHTML = `
      <header class="topbar">
        <div class="topbar-inner">
          <div class="brand">
            <div>
              <div class="brand-title">Shree Sai Dental Clinic</div>
              <div class="brand-sub">Manasa &middot; ${session ? `${session.user} (${session.role})` : 'Clinic Suite'}</div>
            </div>
          </div>
          <div class="nav-group">
            <nav class="clinic-nav">
              <a href="./prescription.html" class="${active === 'prescription' ? 'active' : ''}">Prescription Pad</a>
              <a href="./receipt.html" class="${active === 'receipt' ? 'active' : ''}">Receipt Generator</a>
              ${isAdmin ? `<a href="./patient-lookup.html" class="${active === 'lookup' ? 'active' : ''}">Patient Lookup</a>` : ''}
            </nav>
            ${showPrintReport ? `<button type="button" class="btn-print-top" id="sdcPrintBtn">${printLabel}</button>` : ''}
            ${showSettings ? `
            <div class="sdc-settings-wrap">
              <button type="button" class="btn-print-top" id="sdcSettingsBtn" aria-expanded="false" aria-haspopup="true" title="Settings">&#9881; Settings</button>
              <div class="sdc-settings-menu" id="sdcSettingsMenu" role="menu">
                ${showUsers ? `<button type="button" class="sdc-settings-item" id="sdcMenuUsersBtn" role="menuitem">Users &amp; Passwords</button>` : ''}
                <button type="button" class="sdc-settings-item" id="sdcMenuEndpointBtn" role="menuitem">Endpoint</button>
              </div>
            </div>` : ''}
            <button type="button" class="btn-print-top" id="sdcLogoutBtn">Logout</button>
          </div>
        </div>
      </header>`;

    const menu = document.getElementById('sdcSettingsMenu');
    const settingsBtn = document.getElementById('sdcSettingsBtn');
    const closeMenu = () => {
      menu?.classList.remove('open');
      settingsBtn?.setAttribute('aria-expanded', 'false');
    };

    settingsBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      const isOpen = menu?.classList.toggle('open');
      settingsBtn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
    });

    document.addEventListener('click', (e) => {
      if (menu && !menu.contains(e.target) && e.target !== settingsBtn) closeMenu();
    });

    document.getElementById('sdcPrintBtn')?.addEventListener('click', () => {
      if (typeof window.SDC_HEADER_ON_PRINT === 'function') window.SDC_HEADER_ON_PRINT();
      else window.print();
    });
    document.getElementById('sdcMenuUsersBtn')?.addEventListener('click', () => {
      closeMenu();
      openAdminUsersModal();
    });
    document.getElementById('sdcMenuEndpointBtn')?.addEventListener('click', () => {
      closeMenu();
      openEndpointModal();
    });
    document.getElementById('sdcLogoutBtn')?.addEventListener('click', logout);
  }

  applyUrlEndpointOverride();
  ensureEndpointSeeded();
  const activeSession = requireAuth();
  const mount = document.getElementById('clinicHeaderMount');
  if (mount && activeSession) renderHeader(mount);

  window.SDC_HEADER = { getEndpoint, getSession, isAdminSession, canAccessSettings, canManageUsers, requireAuth, logout, renderHeader };
})();
