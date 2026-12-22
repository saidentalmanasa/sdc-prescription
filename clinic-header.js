(function () {
  const DEFAULT_EXEC_URL = 'https://script.google.com/macros/s/AKfycbz1SOe9NK7jtiOaJPmIFYYrUIv-DhxElRB-Q8yX7WAgcoGl0JdhPJ-_xhZ6P-TF6f_AdA/exec';
  const SCRIPT_URL_KEY = 'sdc_script_url';
  const LOOKUP_ACTION_KEY = 'sdc_lookup_action';
  const LOOKUP_PIN_KEY = 'sdc_lookup_pin';
  const STAFF_PIN_KEY = 'sdc_staff_pin';
  const ADMIN_PIN_KEY = 'sdc_admin_pin';

  function getActivePage() {
    const path = (window.location.pathname || '').toLowerCase();
    if (path.endsWith('receipt.html') || path.includes('receipt')) return 'receipt';
    if (path.endsWith('patient-lookup.html') || path.includes('patient-lookup')) return 'lookup';
    return 'prescription';
  }

  function applyUrlEndpointOverride() {
    try {
      const qs = new URLSearchParams(window.location.search);
      const override = (qs.get('endpoint') || qs.get('api') || '').trim();
      if (/^https:\/\//i.test(override)) {
        sessionStorage.setItem(SCRIPT_URL_KEY, override);
      }
    } catch (_) {}
  }

  function ensureEndpointSeeded() {
    try {
      const cur = (sessionStorage.getItem(SCRIPT_URL_KEY) || '').trim();
      if (!/^https:\/\//i.test(cur)) {
        sessionStorage.setItem(SCRIPT_URL_KEY, DEFAULT_EXEC_URL);
      }
      if (!sessionStorage.getItem(LOOKUP_ACTION_KEY)) {
        sessionStorage.setItem(LOOKUP_ACTION_KEY, 'getPrescriptions');
      }
    } catch (_) {}
  }

  function getEndpoint() {
    try {
      return (sessionStorage.getItem(SCRIPT_URL_KEY) || DEFAULT_EXEC_URL).trim();
    } catch (_) {
      return DEFAULT_EXEC_URL;
    }
  }

  function getLookupAction() {
    try {
      return (sessionStorage.getItem(LOOKUP_ACTION_KEY) || 'getPrescriptions').trim();
    } catch (_) {
      return 'getPrescriptions';
    }
  }

  async function parseJsonSafe(res) {
    const text = await res.text();
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 140) || res.statusText}`);
    try { return JSON.parse(text); } catch (_) { throw new Error('Invalid JSON response from Apps Script.'); }
  }

  function ensureHeaderStyles() {
    if (document.getElementById('sdcCommonHeaderStyle')) return;
    const style = document.createElement('style');
    style.id = 'sdcCommonHeaderStyle';
    style.textContent = `
      .topbar {
        position: sticky; top: 0; z-index: 60;
        background: linear-gradient(135deg, #00565a 0%, #007075 100%);
        color: #fff; box-shadow: 0 3px 14px rgba(0, 48, 51, 0.16);
        padding: 12px 20px;
      }
      .topbar-inner {
        max-width: 1320px; margin: 0 auto;
        display: flex; align-items: center; justify-content: space-between;
        gap: 14px; flex-wrap: wrap;
      }
      .brand { display: flex; align-items: center; gap: 11px; min-width: 0; }
      .brand-badge {
        width: 38px; height: 38px; border-radius: 10px;
        background: rgba(255, 255, 255, 0.18);
        border: 1px solid rgba(255, 255, 255, 0.3);
        display: grid; place-items: center; flex-shrink: 0;
      }
      .brand-badge svg { width: 20px; height: 20px; fill: #fff; }
      .brand-title { font-size: 16px; font-weight: 700; line-height: 1.2; color: #fff; }
      .brand-sub { font-size: 11.5px; opacity: 0.88; color: #fff; }
      .nav-group { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
      .clinic-nav {
        display: flex; gap: 4px;
        background: rgba(0, 0, 0, 0.16);
        padding: 4px; border-radius: 10px;
      }
      .clinic-nav a {
        text-decoration: none; color: rgba(255, 255, 255, 0.92);
        font-size: 12.5px; font-weight: 600; padding: 7px 14px;
        border-radius: 7px; white-space: nowrap; transition: all 0.15s ease;
      }
      .clinic-nav a:hover { background: rgba(255, 255, 255, 0.15); color: #fff; }
      .clinic-nav a.active { background: #fff; color: #00565a; box-shadow: 0 2px 6px rgba(0, 0, 0, 0.12); }
      .btn-print-top {
        background: rgba(255, 255, 255, 0.16); color: #fff;
        border: 1px solid rgba(255, 255, 255, 0.32);
        padding: 8px 13px; border-radius: 8px; font-size: 12.5px;
        font-weight: 600; cursor: pointer; white-space: nowrap;
        transition: background 0.15s ease;
      }
      .btn-print-top:hover { background: rgba(255, 255, 255, 0.26); }
      .btn-icon-top {
        width: 36px; height: 36px; padding: 0;
        display: inline-grid; place-items: center;
      }
      .btn-icon-top svg { width: 18px; height: 18px; transition: transform 0.25s ease; }
      .btn-icon-top:hover svg { transform: rotate(45deg); }

      .sdc-modal-backdrop {
        display: none; position: fixed; inset: 0; z-index: 9999;
        background: rgba(10, 29, 31, 0.56);
        align-items: center; justify-content: center; padding: 14px;
      }
      .sdc-modal-backdrop.open { display: flex; }
      .sdc-modal-card {
        position: relative; background: #fff; color: #162426;
        border-radius: 14px; width: 100%; max-width: 480px;
        box-shadow: 0 18px 48px rgba(0,0,0,0.25);
        overflow: hidden; max-height: 92dvh; display: flex; flex-direction: column;
      }
      .sdc-modal-header {
        padding: 14px 18px; background: #00565a; color: #fff;
        display: flex; align-items: center; justify-content: space-between; flex-shrink: 0;
      }
      .sdc-modal-close {
        background: rgba(255,255,255,0.18); border: 0; color: #fff;
        width: 32px; height: 32px; border-radius: 8px; cursor: pointer; font-size: 16px;
      }
      .sdc-settings-tabs {
        display: flex; gap: 6px; padding: 10px 18px 0;
        border-bottom: 1px solid #e6efef; background: #f8fbfb; flex-shrink: 0;
      }
      .sdc-settings-tab {
        background: transparent; border: 0; border-bottom: 2.5px solid transparent;
        padding: 9px 14px; font-size: 12.5px; font-weight: 700; color: #586a6d; cursor: pointer;
      }
      .sdc-settings-tab.active { color: #00565a; border-bottom-color: #00565a; }
      .sdc-modal-body { padding: 16px 18px; flex: 1 1 auto; overflow-y: auto; }
      .sdc-settings-panel { display: none; }
      .sdc-settings-panel.active { display: block; }
      .sdc-field { margin-bottom: 10px; }
      .sdc-field label { display: block; font-size: 12px; font-weight: 700; margin-bottom: 5px; color: #26393c; }
      .sdc-field input, .sdc-field select {
        width: 100%; padding: 9px 11px; border: 1.5px solid #d2e0e1;
        border-radius: 9px; font: inherit; font-size: 13.5px; background: #fbfdfd; color: #162426;
        min-height: 40px; box-sizing: border-box;
      }
      .sdc-field input.err, .sdc-field select.err { border-color: #c93b3b; background: #fef3f2; }
      .sdc-pin-wrap { position: relative; display: flex; align-items: center; }
      .sdc-pin-wrap input { padding-right: 56px; }
      .sdc-pin-toggle {
        position: absolute; right: 6px; background: transparent; border: 0;
        color: #586a6d; cursor: pointer; font-size: 11.5px; font-weight: 700; padding: 6px 8px;
      }
      .sdc-err-msg { display: none; color: #c93b3b; font-size: 11.5px; font-weight: 600; margin-top: 5px; }
      .sdc-modal-footer {
        padding: 12px 0 0; margin-top: 14px; border-top: 1px solid #e6efef;
        display: flex; gap: 10px; justify-content: flex-end; flex-wrap: wrap;
      }
      .sdc-btn {
        border: 0; border-radius: 9px; padding: 9px 15px; cursor: pointer;
        font-weight: 700; font-size: 12.5px; min-height: 38px;
      }
      .sdc-btn-primary { background: #00565a; color: #fff; }
      .sdc-btn-secondary { background: #e9f0f0; color: #243b3e; }
      .sdc-btn-outline { background: #fff; color: #00565a; border: 1.5px solid #00565a; }
      .sdc-modal-loading {
        display: none; position: absolute; inset: 0; background: rgba(255,255,255,0.92);
        z-index: 20; align-items: center; justify-content: center; flex-direction: column;
        gap: 10px; font-weight: 700; color: #003d40; font-size: 13px;
      }
      .sdc-modal-loading.active { display: flex; }
      .sdc-spinner {
        width: 26px; height: 26px; border: 3px solid #e6f2f2;
        border-top-color: #00565a; border-radius: 50%; animation: sdcSpin 0.75s linear infinite;
      }
      @keyframes sdcSpin { to { transform: rotate(360deg); } }
      @media print { .topbar, .sdc-modal-backdrop { display: none !important; } }
    `;
    document.head.appendChild(style);
  }

  function ensureSettingsModal() {
    let backdrop = document.getElementById('sdcCommonSettingsModal');
    if (backdrop) return backdrop;

    backdrop = document.createElement('div');
    backdrop.id = 'sdcCommonSettingsModal';
    backdrop.className = 'sdc-modal-backdrop';
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-modal', 'true');
    backdrop.setAttribute('aria-labelledby', 'sdcSettingsTitle');
    backdrop.innerHTML = `
      <div class="sdc-modal-card">
        <div class="sdc-modal-loading" id="sdcSettingsLoading">
          <div class="sdc-spinner" aria-hidden="true"></div>
          <span id="sdcSettingsLoadingText">Saving...</span>
        </div>
        <div class="sdc-modal-header">
          <h2 id="sdcSettingsTitle" style="font-size:15.5px;margin:0;">Clinic Settings</h2>
          <button type="button" class="sdc-modal-close" id="sdcCloseSettingsBtn" aria-label="Close">&times;</button>
        </div>
        <div class="sdc-settings-tabs" role="tablist">
          <button type="button" class="sdc-settings-tab active" data-tab="sdcEndpointPanel" role="tab">Endpoint</button>
          <button type="button" class="sdc-settings-tab" data-tab="sdcPinForm" role="tab">PINs</button>
        </div>
        <div class="sdc-modal-body">
          <div class="sdc-settings-panel active" id="sdcEndpointPanel">
            <div class="sdc-field">
              <label for="sdcModalScriptUrl">Apps Script Web App URL</label>
              <input type="text" id="sdcModalScriptUrl" placeholder="https://script.google.com/macros/s/.../exec">
            </div>
            <div class="sdc-field">
              <label for="sdcModalLookupAction">Lookup Action</label>
              <input type="text" id="sdcModalLookupAction" placeholder="e.g. getPrescriptions">
            </div>
            <div class="sdc-field" style="margin-bottom:0;">
              <label for="sdcEndpointAdminPin">Admin PIN (Optional if not enforced)</label>
              <div class="sdc-pin-wrap">
                <input type="password" id="sdcEndpointAdminPin" maxlength="4" inputmode="numeric" placeholder="4-digit Admin PIN" autocomplete="off">
                <button type="button" class="sdc-pin-toggle" data-target="sdcEndpointAdminPin">Show</button>
              </div>
              <div id="sdcEndpointErr" class="sdc-err-msg"></div>
            </div>
            <div class="sdc-modal-footer">
              <button type="button" class="sdc-btn sdc-btn-secondary" id="sdcCancelEndpointBtn">Cancel</button>
              <button type="button" class="sdc-btn sdc-btn-primary" id="sdcSaveEndpointBtn">Save Endpoint</button>
            </div>
          </div>

          <form class="sdc-settings-panel" id="sdcPinForm" novalidate>
            <div class="sdc-field">
              <label for="sdcPinTarget">Target PIN</label>
              <select id="sdcPinTarget">
                <option value="STAFF_PIN">Staff PIN (Save / Update)</option>
                <option value="LOOKUP_PIN">Lookup PIN (Fetch Records)</option>
              </select>
            </div>
            <div class="sdc-field">
              <label for="sdcAdminPin">Admin PIN (Required)</label>
              <div class="sdc-pin-wrap">
                <input type="password" id="sdcAdminPin" maxlength="4" inputmode="numeric" placeholder="4-digit Admin PIN" autocomplete="off">
                <button type="button" class="sdc-pin-toggle" data-target="sdcAdminPin">Show</button>
              </div>
            </div>
            <div class="sdc-field">
              <label for="sdcCurStaffPin" id="sdcCurPinLabel">Current Staff PIN (Required)</label>
              <input type="password" id="sdcCurStaffPin" maxlength="4" inputmode="numeric" placeholder="4 digits" autocomplete="off">
            </div>
            <div class="sdc-field" style="margin-bottom:0;">
              <label for="sdcNewPinVal">New PIN</label>
              <input type="password" id="sdcNewPinVal" maxlength="4" inputmode="numeric" placeholder="4 digits" autocomplete="off">
              <div id="sdcPinErr" class="sdc-err-msg"></div>
            </div>
            <div class="sdc-modal-footer" style="justify-content:space-between;">
              <button type="button" class="sdc-btn sdc-btn-outline" id="sdcClearPinsBtn" style="min-height:34px;padding:6px 11px;font-size:12px;">Clear Session PINs</button>
              <div style="display:flex;gap:8px;">
                <button type="button" class="sdc-btn sdc-btn-secondary" id="sdcCancelPinBtn">Cancel</button>
                <button type="submit" class="sdc-btn sdc-btn-primary" id="sdcSavePinBtn">Save PIN</button>
              </div>
            </div>
          </form>
        </div>
      </div>
    `;
    document.body.appendChild(backdrop);

    const loading = document.getElementById('sdcSettingsLoading');
    const pinErr = document.getElementById('sdcPinErr');
    const epErr = document.getElementById('sdcEndpointErr');

    function closeModal() {
      if (loading.classList.contains('active')) return;
      backdrop.classList.remove('open');
      pinErr.style.display = 'none';
      epErr.style.display = 'none';
      document.getElementById('sdcPinForm').reset();
    }

    function switchTab(tabId) {
      backdrop.querySelectorAll('.sdc-settings-tab').forEach(b => b.classList.toggle('active', b.dataset.tab === tabId));
      backdrop.querySelectorAll('.sdc-settings-panel').forEach(p => p.classList.toggle('active', p.id === tabId));
      pinErr.style.display = 'none';
      epErr.style.display = 'none';
    }

    function syncCurPin() {
      const isLookup = document.getElementById('sdcPinTarget').value === 'LOOKUP_PIN';
      document.getElementById('sdcCurPinLabel').textContent = isLookup
        ? 'Current Lookup PIN (Required)'
        : 'Current Staff PIN (Required)';
      try {
        const saved = sessionStorage.getItem(isLookup ? LOOKUP_PIN_KEY : STAFF_PIN_KEY);
        if (saved) document.getElementById('sdcCurStaffPin').value = saved;
      } catch (_) {}
    }

    document.getElementById('sdcCloseSettingsBtn').addEventListener('click', closeModal);
    document.getElementById('sdcCancelEndpointBtn').addEventListener('click', closeModal);
    document.getElementById('sdcCancelPinBtn').addEventListener('click', closeModal);
    backdrop.addEventListener('click', (e) => { if (e.target === backdrop) closeModal(); });
    backdrop.querySelectorAll('.sdc-settings-tab').forEach(b => b.addEventListener('click', () => switchTab(b.dataset.tab)));
    document.getElementById('sdcPinTarget').addEventListener('change', syncCurPin);

    backdrop.querySelectorAll('.sdc-pin-toggle').forEach(btn => {
      btn.addEventListener('click', () => {
        const inp = document.getElementById(btn.dataset.target);
        if (!inp) return;
        const show = inp.type === 'password';
        inp.type = show ? 'text' : 'password';
        btn.textContent = show ? 'Hide' : 'Show';
      });
    });

    ['sdcEndpointAdminPin', 'sdcAdminPin', 'sdcCurStaffPin', 'sdcNewPinVal'].forEach(id => {
      const el = document.getElementById(id);
      el.addEventListener('input', () => {
        el.value = el.value.replace(/\D/g, '').slice(0, 4);
        el.classList.remove('err');
        pinErr.style.display = 'none';
        epErr.style.display = 'none';
      });
    });

    document.getElementById('sdcClearPinsBtn').addEventListener('click', () => {
      try {
        sessionStorage.removeItem(ADMIN_PIN_KEY);
        sessionStorage.removeItem(STAFF_PIN_KEY);
        sessionStorage.removeItem(LOOKUP_PIN_KEY);
      } catch (_) {}
      ['sdcAdminPin', 'sdcCurStaffPin', 'sdcNewPinVal', 'sdcEndpointAdminPin'].forEach(id => {
        document.getElementById(id).value = '';
      });
      pinErr.style.color = '#18864b';
      pinErr.textContent = 'Session PINs cleared.';
      pinErr.style.display = 'block';
    });

    document.getElementById('sdcSaveEndpointBtn').addEventListener('click', async () => {
      const url = document.getElementById('sdcModalScriptUrl').value.trim();
      const act = document.getElementById('sdcModalLookupAction').value.trim() || 'getPrescriptions';
      const epPinEl = document.getElementById('sdcEndpointAdminPin');
      const epPin = epPinEl.value.trim();
      epErr.style.display = 'none';
      if (!/^https:\/\//i.test(url)) {
        epErr.textContent = 'Apps Script URL must start with https://';
        epErr.style.display = 'block';
        return;
      }
      if (epPin && !/^\d{4}$/.test(epPin)) {
        epPinEl.classList.add('err');
        epErr.textContent = 'Admin PIN must be 4 digits or left blank.';
        epErr.style.display = 'block';
        return;
      }
      loading.classList.add('active');
      try {
        const payload = { action: 'updateConfig', config: { scriptUrl: url, lookupAction: act } };
        if (/^\d{4}$/.test(epPin)) payload.adminPin = epPin;
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify(payload)
        });
        const data = await parseJsonSafe(res);
        if (!data || data.result !== 'success') throw new Error((data && data.message) || 'Failed to save endpoint.');
        sessionStorage.setItem(SCRIPT_URL_KEY, url);
        sessionStorage.setItem(LOOKUP_ACTION_KEY, act);
        sessionStorage.removeItem(ADMIN_PIN_KEY);
        loading.classList.remove('active');
        closeModal();
      } catch (err) {
        epErr.textContent = err.message || 'Failed to save endpoint.';
        epErr.style.display = 'block';
      } finally {
        loading.classList.remove('active');
      }
    });

    document.getElementById('sdcPinForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const target = document.getElementById('sdcPinTarget').value;
      const adminPin = document.getElementById('sdcAdminPin').value.trim();
      const currentStaffPin = document.getElementById('sdcCurStaffPin').value.trim();
      const newPin = document.getElementById('sdcNewPinVal').value.trim();
      pinErr.style.color = '#c93b3b';

      if (!/^\d{4}$/.test(adminPin)) {
        document.getElementById('sdcAdminPin').classList.add('err');
        pinErr.textContent = 'Enter a valid 4-digit Admin PIN.';
        pinErr.style.display = 'block';
        return;
      }
      if (!/^\d{4}$/.test(currentStaffPin)) {
        document.getElementById('sdcCurStaffPin').classList.add('err');
        pinErr.textContent = target === 'LOOKUP_PIN' ? 'Enter the current 4-digit Lookup PIN.' : 'Enter the current 4-digit Staff PIN.';
        pinErr.style.display = 'block';
        return;
      }
      if (!/^\d{4}$/.test(newPin)) {
        document.getElementById('sdcNewPinVal').classList.add('err');
        pinErr.textContent = 'Enter a valid 4-digit new PIN.';
        pinErr.style.display = 'block';
        return;
      }
      const endpoint = getEndpoint();
      loading.classList.add('active');
      try {
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({ action: 'updatePins', actorRole: 'ADMIN', adminPin, target, currentStaffPin, newPin })
        });
        const data = await parseJsonSafe(res);
        if (!data || data.result !== 'success') throw new Error((data && data.message) || 'PIN update failed.');
        if (target === 'LOOKUP_PIN') sessionStorage.setItem(LOOKUP_PIN_KEY, newPin);
        else sessionStorage.removeItem(STAFF_PIN_KEY);
        sessionStorage.removeItem(ADMIN_PIN_KEY);
        loading.classList.remove('active');
        closeModal();
      } catch (err) {
        pinErr.textContent = err.message || 'Could not update PIN.';
        pinErr.style.display = 'block';
      } finally {
        loading.classList.remove('active');
      }
    });

    backdrop._switchTab = switchTab;
    backdrop._syncCurPin = syncCurPin;
    return backdrop;
  }

  function openSettingsModal(tabId) {
    if (typeof window.SDC_HEADER_ON_SETTINGS === 'function') {
      window.SDC_HEADER_ON_SETTINGS(tabId);
      return;
    }
    const backdrop = ensureSettingsModal();
    const curUrl = getEndpoint();
    const curAct = getLookupAction();
    document.getElementById('sdcModalScriptUrl').value = curUrl;
    document.getElementById('sdcModalLookupAction').value = curAct;
    try {
      const ap = sessionStorage.getItem(ADMIN_PIN_KEY);
      if (ap) {
        document.getElementById('sdcAdminPin').value = ap;
        document.getElementById('sdcEndpointAdminPin').value = ap;
      }
    } catch (_) {}
    backdrop._syncCurPin();
    backdrop._switchTab(tabId === 'pinForm' ? 'sdcPinForm' : 'sdcEndpointPanel');
    backdrop.classList.add('open');

    if (/^https:\/\//i.test(curUrl)) {
      fetch(`${curUrl}?action=getConfig`).then(parseJsonSafe).then((data) => {
        if (data && data.result === 'success' && data.config) {
          const u = String(data.config.scriptUrl ?? data.config.SCRIPT_URL ?? '').trim();
          const a = String(data.config.lookupAction ?? data.config.LOOKUP_ACTION ?? '').trim();
          if (u) document.getElementById('sdcModalScriptUrl').value = u;
          if (a) document.getElementById('sdcModalLookupAction').value = a;
        }
      }).catch(() => {});
    }
  }

  function renderHeader(mount) {
    ensureHeaderStyles();
    const active = getActivePage();
    const showPrintReport = active === 'lookup';
    const printLabel = mount.dataset.printLabel || 'Print Report';
    mount.innerHTML = `
      <header class="topbar">
        <div class="topbar-inner">
          <div class="brand">
            <div class="brand-badge" aria-hidden="true">
              <svg viewBox="0 0 24 24"><path d="M12 2C9.2 2 6.5 3.6 5.6 6.2c-.8 2.4-.2 5.4.5 7.9.6 2.2 1.2 5.1 2.2 6.6.4.6 1.2 1.1 1.9.7.6-.4.8-1.4 1-2.5.2-1.2.4-2.4.8-2.4s.6 1.2.8 2.4c.2 1.1.4 2.1 1 2.5.7.4 1.5-.1 1.9-.7 1-1.5 1.6-4.4 2.2-6.6.7-2.5 1.3-5.5.5-7.9C17.5 3.6 14.8 2 12 2z"/></svg>
            </div>
            <div>
              <div class="brand-title">Shree Sai Dental Clinic</div>
              <div class="brand-sub">Manasa &middot; Clinic Suite</div>
            </div>
          </div>
          <div class="nav-group">
            <nav class="clinic-nav" aria-label="Clinic tools">
              <a href="./index.html" class="${active === 'prescription' ? 'active' : ''}">Prescription Pad</a>
              <a href="./receipt.html" class="${active === 'receipt' ? 'active' : ''}">Receipt Generator</a>
              <a href="./Patient-Lookup.html" class="${active === 'lookup' ? 'active' : ''}">Patient Lookup</a>
            </nav>
            <div id="sdcHeaderExtras" style="display:inline-flex;align-items:center;gap:8px;flex-wrap:wrap;"></div>
            ${showPrintReport ? `<button type="button" class="btn-print-top" id="sdcPrintBtn">${printLabel}</button>` : ''}
            <button type="button" class="btn-print-top btn-icon-top" id="openSettingsBtn" aria-label="Settings" title="Settings">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="3"></circle>
                <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"></path>
              </svg>
            </button>
          </div>
        </div>
      </header>
    `;

    const printBtn = document.getElementById('sdcPrintBtn');
    if (printBtn) {
      printBtn.addEventListener('click', () => {
        if (typeof window.SDC_HEADER_ON_PRINT === 'function') window.SDC_HEADER_ON_PRINT();
        else window.print();
      });
    }

    const settingsBtn = document.getElementById('openSettingsBtn');
    if (settingsBtn) {
      settingsBtn.addEventListener('click', () => openSettingsModal('endpointPanel'));
    }
  }

  applyUrlEndpointOverride();
  ensureEndpointSeeded();

  const mount = document.getElementById('clinicHeaderMount');
  if (mount) renderHeader(mount);

  window.SDC_HEADER = {
    DEFAULT_EXEC_URL,
    SCRIPT_URL_KEY,
    LOOKUP_ACTION_KEY,
    openEndpointModal: () => openSettingsModal('endpointPanel'),
    openSettingsModal,
    renderHeader,
    getEndpoint
  };
})();
