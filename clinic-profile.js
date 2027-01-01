(function () {
  const STORAGE_PREFIX = 'sdc_user_profile_v1:';
  const memoryProfiles = new Map();
  let activeModalBackdrop = null;
  let draftPhotoDataUrl = '';

  function getSessionSafe() {
    try {
      if (window.SDC_HEADER && typeof window.SDC_HEADER.getSession === 'function') {
        return window.SDC_HEADER.getSession() || null;
      }
      const raw = sessionStorage.getItem('sdc_auth_session');
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed && parsed.token && Number(parsed.expiresAt || 0) > Date.now()) return parsed;
    } catch (_) {}
    return null;
  }

  function getEndpointSafe() {
    try {
      if (window.SDC_HEADER && typeof window.SDC_HEADER.getEndpoint === 'function') {
        return String(window.SDC_HEADER.getEndpoint() || '').trim();
      }
      return String(sessionStorage.getItem('sdc_script_url') || '').trim();
    } catch (_) {
      return '';
    }
  }

  function getProfileKey(session) {
    const user = String(session?.user || session?.username || session?.role || 'default').trim().toUpperCase();
    return STORAGE_PREFIX + user;
  }

  function normalizeMobile(val) {
    const digits = String(val || '').replace(/\D/g, '');
    return digits.length > 10 ? digits.slice(-10) : digits;
  }

  function getInitials(name) {
    const parts = String(name || 'SD').trim().split(/\s+/).filter(Boolean);
    return ((parts[0]?.[0] || '') + (parts[1]?.[0] || parts[0]?.[1] || '')).toUpperCase() || 'SD';
  }

  function escapeAttr(val) {
    return String(val ?? '')
      .replace(/&/g, '&amp;')
      .replace(/"/g, '&quot;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function getWelcomeName(session = getSessionSafe()) {
    if (!session) return '';
    const profile = loadProfile(session);
    return String(
      profile?.name ||
      session.profileName ||
      session.displayName ||
      session.fullName ||
      session.user ||
      session.username ||
      ''
    ).trim();
  }

  function notifyProfileChanged(session) {
    const active = session || getSessionSafe();
    window.dispatchEvent(new CustomEvent('sdc:profile-changed', {
      detail: { profile: active ? loadProfile(active) : null, welcomeName: getWelcomeName(active) }
    }));
  }

  function loadProfile(session) {
    const key = getProfileKey(session);
    try {
      const raw = sessionStorage.getItem(key);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          memoryProfiles.set(key, parsed);
          return parsed;
        }
      }
    } catch (_) {}
    return memoryProfiles.get(key) || { name: session?.user || session?.role || '', mobile: '', photo: '' };
  }

  function saveProfileLocal(session, profile) {
    const key = getProfileKey(session);
    const clean = {
      name: String(profile.name || '').trim(),
      mobile: normalizeMobile(profile.mobile),
      photo: String(profile.photo || ''),
      updatedAt: new Date().toISOString()
    };
    memoryProfiles.set(key, clean);
    try { sessionStorage.setItem(key, JSON.stringify(clean)); } catch (_) {}
    notifyProfileChanged(session);
    return clean;
  }

  async function compressImageFile(file, maxSize = 200, quality = 0.72) {
    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Could not read image file.'));
      reader.readAsDataURL(file);
    });

    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Invalid image format.'));
      el.src = dataUrl;
    });

    const scale = Math.min(1, maxSize / Math.max(img.width || 1, img.height || 1));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', quality);
  }

  async function syncProfileWithServer(session, profile, action = 'saveProfile') {
    const endpoint = getEndpointSafe();
    if (!/^https:\/\//i.test(endpoint) || !session?.token) {
      return { ok: false, profile: null, message: 'Endpoint or session is missing.' };
    }
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({
          action,
          authToken: session.token,
          username: session.user || session.username || '',
          profile
        })
      });
      if (!res.ok) {
        return { ok: false, profile: null, message: `Server returned HTTP ${res.status}.` };
      }
      const data = await res.json();
      if (!data || data.result !== 'success') {
        return { ok: false, profile: null, message: data?.message || 'Profile sync failed.' };
      }
      return { ok: true, profile: data.profile || null, message: '' };
    } catch (err) {
      return { ok: false, profile: null, message: err?.message || 'Could not reach server.' };
    }
  }

  function injectStyles() {
    if (document.getElementById('sdcProfileStyles')) return;
    const style = document.createElement('style');
    style.id = 'sdcProfileStyles';
    style.textContent = `
      .sdc-profile-backdrop {
        position: fixed; inset: 0; z-index: 10000; display: none;
        align-items: center; justify-content: center; padding: 16px;
        background: rgba(10, 29, 31, 0.56);
      }
      .sdc-profile-backdrop.open { display: flex; }
      .sdc-profile-card {
        width: 100%; max-width: 420px; background: #fff; border-radius: 14px;
        overflow: hidden; box-shadow: 0 18px 48px rgba(0,0,0,0.25);
      }
      .sdc-profile-head {
        background: linear-gradient(135deg, #004e52 0%, #007075 100%);
        color: #fff;
        padding: 16px 20px;
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 12px;
        border-bottom: 1px solid rgba(255, 255, 255, 0.14);
      }
      .sdc-profile-head-left {
        display: flex;
        align-items: center;
        gap: 11px;
        min-width: 0;
      }
      .sdc-profile-head-ico {
        width: 38px;
        height: 38px;
        border-radius: 10px;
        background: rgba(255, 255, 255, 0.16);
        border: 1px solid rgba(255, 255, 255, 0.28);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        font-size: 17px;
        flex-shrink: 0;
      }
      .sdc-profile-head-title {
        display: block;
        font-size: 15.5px;
        font-weight: 800;
        line-height: 1.2;
        letter-spacing: -0.01em;
      }
      .sdc-profile-head-sub {
        display: block;
        font-size: 11.5px;
        font-weight: 500;
        color: rgba(255, 255, 255, 0.85);
        margin-top: 2px;
        line-height: 1.2;
      }
      .sdc-profile-close-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 34px;
        height: 34px;
        padding: 0;
        border-radius: 9px;
        background: rgba(255, 255, 255, 0.14);
        border: 1px solid rgba(255, 255, 255, 0.24);
        color: #fff;
        font-size: 20px;
        font-weight: 400;
        line-height: 1;
        cursor: pointer;
        flex-shrink: 0;
        transition: background-color 0.18s ease, transform 0.15s ease;
      }
      .sdc-profile-close-btn:hover {
        background: rgba(255, 255, 255, 0.26);
      }
      .sdc-profile-close-btn:active {
        transform: scale(0.94);
      }
      .sdc-profile-body { padding: 18px; display: grid; gap: 12px; }
      .sdc-photo-row { display: flex; align-items: center; gap: 14px; }
      .sdc-photo-preview {
        width: 68px; height: 68px; border-radius: 50%; object-fit: cover;
        border: 2px solid #00565a; background: #e6f2f2; color: #003d40;
        display: grid; place-items: center; font-size: 20px; font-weight: 800; overflow: hidden;
      }
      .sdc-profile-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 6px; }
      @media print { .sdc-profile-backdrop { display: none !important; } }
    `;
    document.head.appendChild(style);
  }

  function ensureModal() {
    injectStyles();
    if (activeModalBackdrop) return activeModalBackdrop;
    const wrap = document.createElement('div');
    wrap.className = 'sdc-profile-backdrop';
    wrap.innerHTML = `
      <div class="sdc-profile-card" role="dialog" aria-modal="true" aria-label="User Profile">
        <div class="sdc-profile-head">
          <div class="sdc-profile-head-left">
            <span class="sdc-profile-head-ico" aria-hidden="true">&#128100;</span>
            <div>
              <strong class="sdc-profile-head-title">User Profile</strong>
              <span class="sdc-profile-head-sub">Update your name, mobile, and photo</span>
            </div>
          </div>
          <button type="button" id="sdcProfClose" class="sdc-profile-close-btn" aria-label="Close profile dialog">&times;</button>
        </div>
        <form id="sdcProfForm" class="sdc-profile-body">
          <div class="sdc-photo-row">
            <div id="sdcProfPreview" class="sdc-photo-preview">SD</div>
            <div style="display:flex;flex-direction:column;gap:6px;">
              <label for="sdcProfPhotoInput" style="font-size:12px;font-weight:700;cursor:pointer;color:#00565a;">Upload Photo</label>
              <input type="file" id="sdcProfPhotoInput" accept="image/*">
              <button type="button" id="sdcProfRemovePhoto" style="align-self:flex-start;background:#e9f0f0;color:#243b3e;border:0;border-radius:7px;padding:5px 10px;font-size:11.5px;font-weight:700;cursor:pointer;">Remove Photo</button>
            </div>
          </div>
          <div>
            <label for="sdcProfName" style="display:block;font-size:12px;font-weight:700;margin-bottom:4px;">Display Name</label>
            <input type="text" id="sdcProfName" placeholder="e.g. Dr. Dipansh Joshi" style="width:100%;padding:9px 11px;border:1.5px solid #d2e0e1;border-radius:9px;">
          </div>
          <div>
            <label for="sdcProfMobile" style="display:block;font-size:12px;font-weight:700;margin-bottom:4px;">Mobile Number (10 digits)</label>
            <input type="tel" id="sdcProfMobile" maxlength="10" inputmode="numeric" placeholder="9876543210" style="width:100%;padding:9px 11px;border:1.5px solid #d2e0e1;border-radius:9px;">
          </div>
          <div id="sdcProfErr" style="display:none;color:#c93b3b;font-size:12px;font-weight:700;"></div>
          <div class="sdc-profile-actions">
            <button type="button" id="sdcProfCancel" style="background:#e9f0f0;color:#243b3e;border:0;border-radius:9px;padding:9px 14px;font-weight:700;cursor:pointer;">Cancel</button>
            <button type="submit" id="sdcProfSave" style="background:#00565a;color:#fff;border:0;border-radius:9px;padding:9px 16px;font-weight:700;cursor:pointer;">Save Profile</button>
          </div>
        </form>
      </div>
    `;
    document.body.appendChild(wrap);
    activeModalBackdrop = wrap;

    const close = () => {
      if (window.SDC_BLOCKER?.isBlocking?.()) return;
      wrap.classList.remove('open');
    };
    wrap.querySelector('#sdcProfClose').addEventListener('click', close);
    wrap.querySelector('#sdcProfCancel').addEventListener('click', close);
    wrap.addEventListener('click', (e) => { if (e.target === wrap) close(); });

    const mobileEl = wrap.querySelector('#sdcProfMobile');
    const errEl = wrap.querySelector('#sdcProfErr');
    const saveBtn = wrap.querySelector('#sdcProfSave');
    const cancelBtn = wrap.querySelector('#sdcProfCancel');
    const closeBtn = wrap.querySelector('#sdcProfClose');
    const nameInput = wrap.querySelector('#sdcProfName');
    const photoInput = wrap.querySelector('#sdcProfPhotoInput');
    const removePhotoBtn = wrap.querySelector('#sdcProfRemovePhoto');

    mobileEl.addEventListener('input', () => {
      mobileEl.value = normalizeMobile(mobileEl.value);
    });

    photoInput.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        draftPhotoDataUrl = await compressImageFile(file);
        errEl.style.display = 'none';
        renderPreview(nameInput.value, draftPhotoDataUrl);
      } catch (err) {
        errEl.textContent = err.message || 'Unable to process image.';
        errEl.style.display = 'block';
      }
    });

    removePhotoBtn.addEventListener('click', () => {
      draftPhotoDataUrl = '';
      photoInput.value = '';
      errEl.style.display = 'none';
      renderPreview(nameInput.value, '');
    });

    wrap.querySelector('#sdcProfForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const session = getSessionSafe();
      if (!session?.token) {
        window.SDC_HEADER?.requireAuth?.();
        return;
      }
      const nameVal = nameInput.value.trim();
      const mobileVal = normalizeMobile(mobileEl.value);
      if (mobileVal && mobileVal.length !== 10) {
        errEl.textContent = 'Enter a valid 10-digit mobile number or leave blank.';
        errEl.style.display = 'block';
        return;
      }
      errEl.style.display = 'none';

      const controls = [saveBtn, cancelBtn, closeBtn, nameInput, mobileEl, photoInput, removePhotoBtn];
      controls.forEach(el => { if (el) el.disabled = true; });
      const prevBtnText = saveBtn.textContent;
      saveBtn.textContent = 'Saving...';

      const draft = { name: nameVal, mobile: mobileVal, photo: draftPhotoDataUrl };
      const runSave = () => syncProfileWithServer(session, draft, 'saveProfile');
      let syncRes;
      try {
        syncRes = window.SDC_BLOCKER?.run
          ? await window.SDC_BLOCKER.run('Saving profile...', runSave)
          : await runSave();
      } finally {
        controls.forEach(el => { if (el) el.disabled = false; });
        saveBtn.textContent = prevBtnText;
      }

      if (!syncRes.ok) {
        errEl.textContent = syncRes.message || 'Could not save profile to Google Sheet.';
        errEl.style.display = 'block';
        return;
      }

      saveProfileLocal(session, syncRes.profile || draft);
      renderChip();
      wrap.classList.remove('open');
    });

    return wrap;
  }

  function renderPreview(name, photo) {
    const el = activeModalBackdrop?.querySelector('#sdcProfPreview');
    if (!el) return;
    if (photo) {
      el.innerHTML = `<img src="${escapeAttr(photo)}" alt="Profile photo" style="width:100%;height:100%;object-fit:cover;object-position:50% 22%;">`;
    } else {
      el.textContent = getInitials(name);
    }
  }

  function openModal() {
    injectStyles();
    const session = getSessionSafe();
    if (!session?.token) {
      window.SDC_HEADER?.requireAuth?.();
      return;
    }
    const wrap = ensureModal();
    const current = loadProfile(session);
    draftPhotoDataUrl = current.photo || '';
    wrap.querySelector('#sdcProfName').value = current.name || session.user || '';
    wrap.querySelector('#sdcProfMobile').value = current.mobile || '';
    wrap.querySelector('#sdcProfPhotoInput').value = '';
    wrap.querySelector('#sdcProfErr').style.display = 'none';
    renderPreview(current.name || session.user || '', draftPhotoDataUrl);
    wrap.classList.add('open');
  }

 
  function clearMemoryProfiles() {
    memoryProfiles.clear();
    draftPhotoDataUrl = '';
  }
  
  function renderChip() {
    injectStyles();
    document.getElementById('sdcProfileChip')?.remove();

    const avatarBtn = document.getElementById('sdcBrandAvatar');
    const session = getSessionSafe();
    if (!avatarBtn) return;
    if (!session?.token) {
      avatarBtn.style.display = 'none';
      return;
    }

    const profile = loadProfile(session);
    const label = profile.name || session.user || session.role || 'Profile';
    const titleText = profile.mobile ? `${label} (+91 ${profile.mobile})` : `${label}`;
    avatarBtn.style.display = '';
    avatarBtn.title = titleText;
    avatarBtn.setAttribute('aria-label', titleText);
    avatarBtn.innerHTML = profile.photo
      ? `<img src="${escapeAttr(profile.photo)}" alt="${escapeAttr(label)}" style="width:100%;height:100%;object-fit:cover;object-position:50% 22%;pointer-events:none;user-select:none;">`
      : escapeAttr(getInitials(label));
    notifyProfileChanged(session);
  }

  window.SDC_PROFILE = {
    open: openModal,
    refresh: renderChip,
    get: () => loadProfile(getSessionSafe()),
    getWelcomeName,
    clearMemory: clearMemoryProfiles
  };
 
 function initProfileModule() {
  injectStyles();
  renderChip();
  const session = getSessionSafe();
  if (!session?.token) return;

  const key = getProfileKey(session);
  let hasCached = false;
  try {
    const raw = sessionStorage.getItem(key);
    if (raw) hasCached = true;
  } catch (_) {}

  if (!hasCached) {
    syncProfileWithServer(session, loadProfile(session), 'getProfile').then((syncRes) => {
      if (syncRes.ok && syncRes.profile) {
        saveProfileLocal(session, syncRes.profile);
        renderChip();
      }
    });
  }
}
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initProfileModule, { once: true });
  } else {
    initProfileModule();
  }
  window.addEventListener('sdc:auth-changed', () => {
    if (!getSessionSafe()) clearMemoryProfiles();
    renderChip();
  });
})();
