/* Test harness: loads the real rooznegar frontend scripts into jsdom and connects fetch/localStorage/cookies to the real backend. */
const fs = require('fs');
const path = require('path');
const { JSDOM, VirtualConsole } = require('jsdom');
const nodeCrypto = require('crypto');

const ROOT = path.resolve(__dirname, '..', '..', 'rooznegar');
const BASE = process.env.RUZNEGAR_TEST_BASE || 'http://127.0.0.1:3000';

function extractInlineScripts(html) {
  const out = [];
  const re = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g;
  let m;
  while ((m = re.exec(html))) out.push(m[1]);
  return out;
}

function simpleHash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h += (h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24);
  }
  return (h >>> 0).toString(16);
}

async function createApp(opts = {}) {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const stripped = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', (e) => errors.push('jsdomError:' + (e && e.message ? e.message : String(e))));
  virtualConsole.on('error', (...a) => errors.push('console.error:' + a.map(String).join(' ').slice(0, 300)));
  const dom = new JSDOM(stripped, {
    url: BASE + '/index.html',
    runScripts: 'dangerously',
    pretendToBeVisual: true,
    virtualConsole
  });
  const { window } = dom;
  Object.defineProperty(window, 'crypto', { value: nodeCrypto.webcrypto, configurable: true });
  window.lucide = { createIcons() {} };
  function Chart() { return { destroy() {}, update() {}, resize() {} }; }
  Chart.defaults = { font: { family: 'sans-serif' }, color: '#111' };
  Chart.register = () => {};
  window.Chart = Chart;
  window.html2pdf = () => ({ set() { return this; }, from() { return this; }, save() { return Promise.resolve(); } });
  if (!window.ResizeObserver) window.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  if (!window.matchMedia) window.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} });
  window.scrollTo = () => {};

  const cookies = opts.cookies || new Map();
  const realFetch = global.fetch;
  window.fetch = async (input, init = {}) => {
    let url = typeof input === 'string' ? input : (input && input.url) || String(input);
    if (url.startsWith('/')) url = BASE + url;
    const headers = new Headers(init.headers || {});
    if (cookies.size && init.credentials !== 'omit') headers.set('Cookie', Array.from(cookies.entries()).map(([k, v]) => k + '=' + v).join('; '));
    if (opts.fetchOverride) {
      const overridden = await opts.fetchOverride(url, Object.assign({}, init, { headers }), realFetch);
      if (overridden !== undefined) return overridden;
    }
    const res = await realFetch(url, Object.assign({}, init, { headers }));
    const setCookies = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
    for (const sc of setCookies) {
      const pair = sc.split(';')[0];
      const i = pair.indexOf('=');
      if (i < 0) continue;
      const k = pair.slice(0, i).trim(), v = pair.slice(i + 1).trim();
      if (/Max-Age=0/i.test(sc)) cookies.delete(k); else cookies.set(k, v);
    }
    return res;
  };
  window.AbortController = global.AbortController;
  window.Headers = Headers;

  if (opts.seed) {
    for (const [k, v] of Object.entries(opts.seed)) window.localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
  }

  const scripts = extractInlineScripts(html);
  const appendScript = (code, label) => {
    try {
      const s = window.document.createElement('script');
      s.textContent = code;
      window.document.body.appendChild(s);
    } catch (e) { errors.push('script:' + (label || '') + ':' + e.message); }
  };
  appendScript(fs.readFileSync(path.join(ROOT, 'security.js'), 'utf8'), 'security');
  appendScript(fs.readFileSync(path.join(ROOT, 'cloud.js'), 'utf8'), 'cloud');
  appendScript(fs.readFileSync(path.join(ROOT, 'assistant.js'), 'utf8'), 'assistant');
  appendScript(fs.readFileSync(path.join(ROOT, 'theme-engine.js'), 'utf8'), 'theme-engine');
  appendScript(scripts[0], 'main');
  if (scripts[1]) appendScript(scripts[1], 'datepicker');
  try { window.document.dispatchEvent(new window.Event('DOMContentLoaded', { bubbles: true })); } catch (e) {}
  window.addEventListener('error', (e) => errors.push('windowError:' + String(e.message)));
  window.addEventListener('unhandledrejection', (e) => errors.push('rejection:' + String(e.reason)));

  const get = (expr) => {
    const fn = window.eval('(function(){ return (' + expr + '); })');
    return fn();
  };
  const run = async (code) => {
    const fn = window.eval('(async function(){ ' + code + ' })');
    return await fn();
  };
  const waitFor = async (fn, timeout = 5000, step = 50) => {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      try { if (await fn()) return true; } catch (e) {}
      await new Promise(r => setTimeout(r, step));
    }
    return false;
  };
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  return { dom, window, document: window.document, errors, cookies, get, run, waitFor, sleep, evalGlobal: (c) => window.eval(c), rawFetch: realFetch };
}

module.exports = { createApp, BASE, simpleHash };
