/* ROOZNEGAR 2.0 — cloud client (server auth, sync, AI proxy)
   No secret keys live here. All privileged calls go to /api and the server owns the OpenRouter key. */
(function () {
  'use strict';
  var configuredBase = (typeof window.RUZNEGAR_API_BASE === 'string') ? window.RUZNEGAR_API_BASE : '';
  var API_BASE = configuredBase.replace(/\/$/, '');
  // In APK (file://) with no configured server, stay fully offline and make no network requests.
  // When served over http(s) (same origin), the API is available even without an explicit base.
  var isFileOrigin = (typeof location !== 'undefined' && String(location.protocol || '').toLowerCase() === 'file:');
  var SERVER_ENABLED = API_BASE.length > 0 || !isFileOrigin;
  var state = { available: false, health: null, lastHealthAt: 0, lastError: SERVER_ENABLED ? '' : 'disabled' };
  var healthPromise = null;

  function apiUrl(path) { return API_BASE + path; }

  async function request(path, opts) {
    opts = opts || {};
    var controller = new AbortController();
    var timeoutMs = opts.timeoutMs || 12000;
    var timer = setTimeout(function () { controller.abort(); }, timeoutMs);
    var headers = Object.assign({ 'Accept': 'application/json' }, opts.headers || {});
    var init = { method: opts.method || 'GET', headers: headers, credentials: 'include', signal: controller.signal, cache: 'no-store' };
    if (opts.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(opts.body);
    }
    var resp, text, data;
    try {
      resp = await fetch(apiUrl(path), init);
      text = await resp.text();
      try { data = text ? JSON.parse(text) : {}; } catch (e) { data = {}; }
    } catch (e) {
      var netErr = new Error(e && e.name === 'AbortError' ? 'timeout' : 'network');
      netErr.code = e && e.name === 'AbortError' ? 'timeout' : 'network';
      netErr.status = 0;
      throw netErr;
    } finally { clearTimeout(timer); }
    if (!resp.ok) {
      var err = new Error((data && data.error) || ('http_' + resp.status));
      err.code = (data && data.error) || ('http_' + resp.status);
      err.status = resp.status;
      err.data = data;
      if (resp.status === 401) {
        try { window.dispatchEvent(new CustomEvent('ruznegar-cloud-unauthorized')); } catch (e2) {}
      }
      throw err;
    }
    return data;
  }

  async function refreshHealth(force) {
    if (!SERVER_ENABLED) return null;
    if (!force && state.lastHealthAt && Date.now() - state.lastHealthAt < 15000) return state.health;
    if (healthPromise) return healthPromise;
    healthPromise = (async function () {
      try {
        var h = await request('/api/health', { timeoutMs: 6000 });
        if (!h || !h.ok) throw new Error('bad_health');
        state.health = h;
        state.available = true;
        state.lastError = '';
        state.lastHealthAt = Date.now();
      } catch (e) {
        state.available = false;
        state.health = null;
        state.lastError = e && e.code ? e.code : 'unreachable';
        state.lastHealthAt = Date.now();
      } finally {
        healthPromise = null;
        try { window.dispatchEvent(new CustomEvent('ruznegar-cloud-status', { detail: { available: state.available, health: state.health, error: state.lastError } })); } catch (e3) {}
      }
      return state.health;
    })();
    return healthPromise;
  }

  function getStatus() {
    return {
      available: state.available,
      health: state.health,
      lastError: state.lastError,
      serverEnabled: SERVER_ENABLED,
      apiBase: API_BASE,
      aiConfigured: !!(state.available && state.health && state.health.aiConfigured)
    };
  }

  async function register(payload) { await refreshHealth(); return request('/api/auth/register', { method: 'POST', body: payload }); }
  async function login(payload) { await refreshHealth(); return request('/api/auth/login', { method: 'POST', body: payload }); }
  async function demoLogin() { await refreshHealth(); return request('/api/auth/demo', { method: 'POST', body: {} }); }
  async function logout() { try { return await request('/api/auth/logout', { method: 'POST', body: {} }); } catch (e) { return { ok: false }; } }
  async function me() { return request('/api/auth/me'); }
  async function getState() { return request('/api/state', { timeoutMs: 15000 }); }
  async function putState(envelope, baseRevision, deviceId) {
    return request('/api/state', { method: 'PUT', timeoutMs: 25000, body: { state: envelope, baseRevision: Number(baseRevision) || 0, deviceId: deviceId || '' } });
  }
  async function aiChat(payload) {
    return request('/api/ai/chat', { method: 'POST', timeoutMs: 30000, body: payload });
  }
  async function reportError(info) {
    try { return await request('/api/errors', { method: 'POST', timeoutMs: 5000, body: info || {} }); } catch (e) { return null; }
  }

  window.RuznegarCloud = {
    apiUrl: apiUrl,
    request: request,
    refreshHealth: refreshHealth,
    getStatus: getStatus,
    register: register,
    login: login,
    demoLogin: demoLogin,
    logout: logout,
    me: me,
    getState: getState,
    putState: putState,
    aiChat: aiChat,
    reportError: reportError
  };
  // try an early health probe without blocking page parsing
  try { refreshHealth(); } catch (e) {}
})();
