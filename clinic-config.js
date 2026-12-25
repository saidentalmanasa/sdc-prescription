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
			sessionStorage.setItem('sdc_script_url', sheetUrl);
		  } catch (_) {}
		  return sheetUrl;
		}
    } catch (_) {}
    return null;
  };
})();
