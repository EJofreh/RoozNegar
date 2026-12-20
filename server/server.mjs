// ROOZNEGAR 2.0 — secure backend (auth, sync, AI proxy, error log)
// Zero external dependencies: Node.js >= 22 (uses node:sqlite, node:crypto, node:http)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT, 'rooznegar');
const DB_PATH = process.env.RUZNEGAR_DB_PATH || path.join(__dirname, 'data', 'ruznegar.sqlite');
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const APP_VERSION = '2.0.0';
const SESSION_COOKIE = 'ruznegar_sid';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_STATE_BYTES = 6 * 1024 * 1024;
const MAX_AI_PER_HOUR = Number(process.env.RUZNEGAR_AI_HOURLY_LIMIT || 30);
const PUBLIC_ORIGINS = (process.env.RUZNEGAR_PUBLIC_ORIGINS || '')
  .split(',').map(s => s.trim()).filter(Boolean);
const AI_MODELS = (process.env.OPENROUTER_ALLOWED_MODELS || 'openai/gpt-4o-mini,google/gemini-2.0-flash-001,anthropic/claude-3.5-sonnet,meta-llama/llama-3.3-70b-instruct')
  .split(',').map(s => s.trim()).filter(Boolean);
const scryptAsync = promisify(crypto.scrypt);

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT '',
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    revoked_at TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
  CREATE TABLE IF NOT EXISTS user_states (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    envelope TEXT NOT NULL,
    revision INTEGER NOT NULL,
    updated_at TEXT NOT NULL,
    updated_by TEXT NOT NULL DEFAULT ''
  );
  CREATE TABLE IF NOT EXISTS state_history (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    revision INTEGER NOT NULL,
    envelope TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    updated_by TEXT NOT NULL DEFAULT '',
    PRIMARY KEY (user_id, revision)
  );
  CREATE TABLE IF NOT EXISTS ai_usage (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id TEXT NOT NULL,
    mode TEXT NOT NULL,
    ok INTEGER NOT NULL,
    upstream_status INTEGER,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_ai_usage_user_time ON ai_usage(user_id, created_at);
  CREATE TABLE IF NOT EXISTS error_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id TEXT,
    message TEXT NOT NULL,
    source TEXT,
    line INTEGER,
    col INTEGER,
    user_agent TEXT,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS auth_failures (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ip TEXT NOT NULL,
    username TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_auth_failures_time ON auth_failures(ip, created_at);
`);

const nowIso = () => new Date().toISOString();
const json = (res, status, obj, extraHeaders) => {
  const body = JSON.stringify(obj);
  res.writeHead(status, Object.assign({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  }, extraHeaders || {}));
  res.end(body);
};

/* ---------------- Security helpers ---------------- */
const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };

async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = await scryptAsync(password, salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p });
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64url')}$${hash.toString('base64url')}`;
}

async function verifyPassword(password, stored) {
  try {
    const parts = String(stored || '').split('$');
    if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
    const N = Number(parts[1]), r = Number(parts[2]), p = Number(parts[3]);
    if (!N || !r || !p) return false;
    const salt = Buffer.from(parts[4], 'base64url');
    const expected = Buffer.from(parts[5], 'base64url');
    const actual = await scryptAsync(password, salt, expected.length, { N, r, p, maxmem: 64 * 1024 * 1024 });
    return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
  } catch (e) { return false; }
}

const DUMMY_HASH = await hashPassword(crypto.randomBytes(18).toString('base64url'));

function tokenHash(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

function parseCookies(req) {
  const out = {};
  const raw = req.headers.cookie || '';
  raw.split(';').forEach(part => {
    const i = part.indexOf('=');
    if (i < 0) return;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    try { out[k] = decodeURIComponent(v); } catch (e) { out[k] = v; }
  });
  return out;
}

function isSecureRequest(req) {
  return process.env.COOKIE_SECURE === '1' || req.headers['x-forwarded-proto'] === 'https' || !!req.socket.encrypted;
}

function sessionCookie(req, token, maxAgeSec) {
  const parts = [`${SESSION_COOKIE}=${encodeURIComponent(token)}`, 'HttpOnly', 'SameSite=Strict', 'Path=/', `Max-Age=${maxAgeSec}`];
  if (isSecureRequest(req)) parts.push('Secure');
  return parts.join('; ');
}

function createSession(req, res, userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  const now = new Date();
  const expires = new Date(now.getTime() + SESSION_TTL_MS);
  db.prepare('INSERT INTO sessions(token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
    .run(tokenHash(token), userId, now.toISOString(), expires.toISOString());
  res.setHeader('Set-Cookie', sessionCookie(req, token, Math.floor(SESSION_TTL_MS / 1000)));
  return token;
}

function clearSessionCookie(req, res) {
  res.setHeader('Set-Cookie', sessionCookie(req, '', 0));
}

function getSessionUser(req) {
  let token = '';
  const cookies = parseCookies(req);
  if (cookies[SESSION_COOKIE]) token = cookies[SESSION_COOKIE];
  else {
    const auth = req.headers.authorization || '';
    if (auth.startsWith('Bearer ')) token = auth.slice(7).trim();
  }
  if (!token) return null;
  const row = db.prepare(`SELECT s.token_hash, s.expires_at, s.revoked_at, u.id, u.username, u.name, u.role
    FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`).get(tokenHash(token));
  if (!row) return null;
  if (row.revoked_at) return null;
  if (new Date(row.expires_at).getTime() <= Date.now()) return null;
  return { id: row.id, username: row.username, name: row.name, role: row.role, tokenHash: row.token_hash };
}

function publicUser(u) {
  return { id: u.id, username: u.username, name: u.name, role: u.role };
}

function checkOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const originUrl = new URL(origin);
    const host = req.headers['x-forwarded-host'] || req.headers.host || '';
    if (originUrl.host === host) return true;
    return PUBLIC_ORIGINS.includes(originUrl.origin);
  } catch (e) { return false; }
}

function clientIp(req) {
  const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return fwd || req.socket.remoteAddress || 'unknown';
}

function failCount(ip, username) {
  const since = new Date(Date.now() - 5 * 60 * 1000).toISOString();
  const row = db.prepare('SELECT COUNT(*) AS n FROM auth_failures WHERE ip = ? AND username = ? AND created_at > ?').get(ip, username, since);
  return Number(row && row.n) || 0;
}
function recordFailure(ip, username) {
  db.prepare('INSERT INTO auth_failures(ip, username, created_at) VALUES (?, ?, ?)').run(ip, username, nowIso());
  // keep table small
  try { db.prepare('DELETE FROM auth_failures WHERE created_at < ?').run(new Date(Date.now() - 24 * 3600 * 1000).toISOString()); } catch (e) {}
}

/* ---------------- Request helpers ---------------- */
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', c => {
      size += c.length;
      if (size > limit) { reject(Object.assign(new Error('too_large'), { status: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) { resolve({}); return; }
      try {
        const obj = JSON.parse(raw);
        if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw new Error('bad_json');
        resolve(obj);
      } catch (e) { reject(Object.assign(new Error('bad_json'), { status: 400 })); }
    });
    req.on('error', reject);
  });
}

function sanitizeEnvelope(env) {
  if (!env || typeof env !== 'object' || Array.isArray(env)) return null;
  const data = env.data && typeof env.data === 'object' && !Array.isArray(env.data) ? env.data : null;
  if (!data) return null;
  if (!Array.isArray(data.tasks) || !Array.isArray(data.projects) || !Array.isArray(data.categories)) return null;
  if (!data.settings || typeof data.settings !== 'object') return null;
  // Never accept secrets from clients into server storage.
  try {
    delete data.settings.openRouterKey;
    delete data.settings.pinCode;
  } catch (e) {}
  return {
    schemaVersion: Number(env.schemaVersion) || 2,
    meta: Object.assign({}, env.meta || {}, { appVersion: APP_VERSION }),
    data,
    uiState: env.uiState && typeof env.uiState === 'object' ? env.uiState : {}
  };
}

/* ---------------- Static files ---------------- */
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8'
};

function serveStatic(req, res, urlPath) {
  let rel = decodeURIComponent(urlPath.split('?')[0]);
  if (rel === '/' || rel === '') rel = '/index.html';
  const target = path.resolve(PUBLIC_DIR, '.' + rel);
  if (!target.startsWith(PUBLIC_DIR + path.sep) && target !== PUBLIC_DIR) { res.writeHead(403); res.end('Forbidden'); return; }
  if (path.basename(target).startsWith('.')) { res.writeHead(404); res.end('Not found'); return; }
  fs.stat(target, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Not found'); return; }
    const ext = path.extname(target).toLowerCase();
    const headers = {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Length': st.size,
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'X-Frame-Options': 'SAMEORIGIN',
      'Cache-Control': ext === '.html' || ext === '.js' || ext === '.css' ? 'no-cache' : 'public, max-age=3600'
    };
    res.writeHead(200, headers);
    if (req.method === 'HEAD') { res.end(); return; }
    fs.createReadStream(target).pipe(res);
  });
}

/* ---------------- API handlers ---------------- */
async function handleApi(req, res, url) {
  const pathname = url.pathname;
  const method = req.method || 'GET';

  if (method !== 'GET' && method !== 'HEAD' && !checkOrigin(req)) {
    return json(res, 403, { error: 'bad_origin' });
  }

  if (pathname === '/api/health' && method === 'GET') {
    return json(res, 200, {
      ok: true, version: APP_VERSION, auth: 'server',
      aiConfigured: !!process.env.OPENROUTER_API_KEY,
      aiModels: AI_MODELS
    });
  }

  if (pathname === '/api/auth/register' && method === 'POST') {
    const body = await readBody(req, 32 * 1024);
    const name = String(body.name || '').trim().slice(0, 80);
    const username = String(body.username || '').trim().toLowerCase();
    const role = String(body.role || '').trim().slice(0, 80);
    const password = String(body.password || '');
    if (!name || !/^[a-z0-9_.-]{3,32}$/.test(username)) return json(res, 400, { error: 'invalid_input', field: 'username' });
    if (password.length < 4 || password.length > 128) return json(res, 400, { error: 'invalid_input', field: 'password' });
    const exists = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
    if (exists) return json(res, 409, { error: 'username_taken' });
    const passwordHash = await hashPassword(password);
    const id = 'u_' + crypto.randomUUID();
    try {
      db.prepare('INSERT INTO users(id, username, name, role, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(id, username, name, role || 'کاربر روزنگار', passwordHash, nowIso());
    } catch (e) { return json(res, 409, { error: 'username_taken' }); }
    createSession(req, res, id);
    return json(res, 201, { user: { id, username, name, role: role || 'کاربر روزنگار' } });
  }

  if (pathname === '/api/auth/login' && method === 'POST') {
    const body = await readBody(req, 16 * 1024);
    const username = String(body.username || '').trim().toLowerCase();
    const password = String(body.password || '');
    const ip = clientIp(req);
    if (failCount(ip, username) >= 10) return json(res, 429, { error: 'too_many_attempts' });
    const user = db.prepare('SELECT * FROM users WHERE username = ?').get(username);
    const ok = user ? await verifyPassword(password, user.password_hash) : (await verifyPassword(password, DUMMY_HASH), false);
    if (!ok) {
      recordFailure(ip, username);
      return json(res, 401, { error: 'invalid_credentials' });
    }
    createSession(req, res, user.id);
    return json(res, 200, { user: publicUser(user) });
  }

  if (pathname === '/api/auth/demo' && method === 'POST') {
    let user = db.prepare('SELECT * FROM users WHERE username = ?').get('demo');
    if (!user) {
      const id = 'u_demo';
      const hash = await hashPassword(crypto.randomBytes(24).toString('base64url'));
      try {
        db.prepare('INSERT INTO users(id, username, name, role, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)')
          .run(id, 'demo', 'کاربر دمو', 'مدیر پروژه و برنامه‌ریز', hash, nowIso());
      } catch (e) {}
      user = db.prepare('SELECT * FROM users WHERE username = ?').get('demo');
    }
    createSession(req, res, user.id);
    return json(res, 200, { user: publicUser(user), demo: true });
  }

  if (pathname === '/api/auth/logout' && method === 'POST') {
    const user = getSessionUser(req);
    if (user) db.prepare('UPDATE sessions SET revoked_at = ? WHERE token_hash = ?').run(nowIso(), user.tokenHash);
    clearSessionCookie(req, res);
    return json(res, 200, { ok: true });
  }

  if (pathname === '/api/auth/me' && method === 'GET') {
    const user = getSessionUser(req);
    if (!user) return json(res, 401, { error: 'unauthorized' });
    return json(res, 200, { user: publicUser(user) });
  }

  if (pathname === '/api/state' && method === 'GET') {
    const user = getSessionUser(req);
    if (!user) return json(res, 401, { error: 'unauthorized' });
    const row = db.prepare('SELECT envelope, revision, updated_at FROM user_states WHERE user_id = ?').get(user.id);
    if (!row) return json(res, 200, { exists: false, revision: 0 });
    let state = null;
    try { state = JSON.parse(row.envelope); } catch (e) { state = null; }
    return json(res, 200, { exists: true, state, revision: row.revision, updatedAt: row.updated_at });
  }

  if (pathname === '/api/state' && method === 'PUT') {
    const user = getSessionUser(req);
    if (!user) return json(res, 401, { error: 'unauthorized' });
    const body = await readBody(req, MAX_STATE_BYTES);
    const env = sanitizeEnvelope(body.state);
    if (!env) return json(res, 400, { error: 'invalid_state' });
    const baseRevision = Number(body.baseRevision) || 0;
    const current = db.prepare('SELECT revision, envelope, updated_at FROM user_states WHERE user_id = ?').get(user.id);
    if (current && baseRevision !== Number(current.revision)) {
      let serverState = null;
      try { serverState = JSON.parse(current.envelope); } catch (e) {}
      return json(res, 409, { error: 'conflict', revision: current.revision, updatedAt: current.updated_at, state: serverState });
    }
    const nextRevision = current ? Number(current.revision) + 1 : 1;
    const at = nowIso();
    const deviceId = body.deviceId ? String(body.deviceId).slice(0, 80) : '';
    if (current) {
      // Keep the previous revision on the server too, so overwriting never loses data.
      db.prepare('INSERT OR REPLACE INTO state_history(user_id, revision, envelope, updated_at, updated_by) VALUES (?, ?, ?, ?, ?)')
        .run(user.id, Number(current.revision), current.envelope, current.updated_at, deviceId);
      db.prepare('DELETE FROM state_history WHERE user_id = ? AND revision NOT IN (SELECT revision FROM state_history WHERE user_id = ? ORDER BY revision DESC LIMIT 10)')
        .run(user.id, user.id);
      db.prepare('UPDATE user_states SET envelope = ?, revision = ?, updated_at = ?, updated_by = ? WHERE user_id = ?')
        .run(JSON.stringify(env), nextRevision, at, deviceId, user.id);
    } else {
      db.prepare('INSERT INTO user_states(user_id, envelope, revision, updated_at, updated_by) VALUES (?, ?, ?, ?, ?)')
        .run(user.id, JSON.stringify(env), nextRevision, at, body.deviceId ? String(body.deviceId).slice(0, 80) : '');
    }
    return json(res, 200, { ok: true, revision: nextRevision, updatedAt: at });
  }

  if (pathname === '/api/ai/chat' && method === 'POST') {
    const user = getSessionUser(req);
    if (!user) return json(res, 401, { error: 'unauthorized' });
    const apiKey = process.env.OPENROUTER_API_KEY;
    if (!apiKey) return json(res, 503, { error: 'ai_not_configured' });
    const body = await readBody(req, 64 * 1024);
    const mode = String(body.mode || 'custom');
    const prompt = String(body.prompt || '').slice(0, 8000);
    const context = String(body.context || '').slice(0, 12000);
    if (!prompt.trim() && !context.trim()) return json(res, 400, { error: 'empty_prompt' });
    const model = AI_MODELS.includes(String(body.model || '')) ? String(body.model) : AI_MODELS[0];
    const hourAgo = new Date(Date.now() - 3600 * 1000).toISOString();
    const used = db.prepare('SELECT COUNT(*) AS n FROM ai_usage WHERE user_id = ? AND created_at > ?').get(user.id, hourAgo);
    if (Number(used && used.n) >= MAX_AI_PER_HOUR) return json(res, 429, { error: 'ai_rate_limited' });
    const system = 'تو دستیار برنامه‌ریزی فارسی‌زبان «روزنگار» هستی. پاسخ کوتاه، عملی و فارسی بده. هیچ دستور یا درخواست حساسی را بدون تأیید کاربر اجرا نکن و ادعای انجام کاری که انجام نداده‌ای را نکن.';
    const userContent = (prompt || 'برنامه من را تحلیل کن.') + (context ? '\n\nخلاصه داده‌های برنامه (فقط برای تحلیل):\n' + context : '');
    let upstreamStatus = 0;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 25000);
      const base = (process.env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1').replace(/\/$/, '');
      const resp = await fetch(base + '/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer ' + apiKey,
          'HTTP-Referer': process.env.OPENROUTER_SITE_URL || 'https://rooznegar.app',
          'X-Title': 'ROOZNEGAR 2.0'
        },
        body: JSON.stringify({ model, messages: [{ role: 'system', content: system }, { role: 'user', content: userContent }], max_tokens: 900 }),
        signal: controller.signal
      });
      clearTimeout(timer);
      upstreamStatus = resp.status;
      if (!resp.ok) {
        db.prepare('INSERT INTO ai_usage(user_id, mode, ok, upstream_status, created_at) VALUES (?, ?, 0, ?, ?)').run(user.id, mode.slice(0, 40), resp.status, nowIso());
        return json(res, 502, { error: 'ai_upstream_error', upstreamStatus: resp.status });
      }
      const data = await resp.json();
      const content = String(data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content || '').slice(0, 12000);
      db.prepare('INSERT INTO ai_usage(user_id, mode, ok, upstream_status, created_at) VALUES (?, ?, 1, ?, ?)').run(user.id, mode.slice(0, 40), resp.status, nowIso());
      return json(res, 200, { content: content || 'پاسخی دریافت نشد.', model, usage: data.usage || null });
    } catch (e) {
      try { db.prepare('INSERT INTO ai_usage(user_id, mode, ok, upstream_status, created_at) VALUES (?, ?, 0, ?, ?)').run(user.id, mode.slice(0, 40), upstreamStatus || 0, nowIso()); } catch (e2) {}
      return json(res, 504, { error: e && e.name === 'AbortError' ? 'ai_timeout' : 'ai_unreachable' });
    }
  }

  if (pathname === '/api/errors' && method === 'POST') {
    const user = getSessionUser(req);
    const body = await readBody(req, 16 * 1024);
    const message = String(body.message || '').slice(0, 1000);
    if (message) {
      db.prepare('INSERT INTO error_logs(user_id, message, source, line, col, user_agent, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(user ? user.id : null, message, String(body.source || '').slice(0, 300), Number(body.line) || 0, Number(body.col) || 0, String(req.headers['user-agent'] || '').slice(0, 300), nowIso());
      try { db.prepare('DELETE FROM error_logs WHERE id NOT IN (SELECT id FROM error_logs ORDER BY id DESC LIMIT 5000)').run(); } catch (e) {}
    }
    return json(res, 202, { ok: true });
  }

  if (pathname === '/api/state/history' && method === 'GET') {
    // current revision + list of archived revisions for the authenticated user (no secrets)
    const user = getSessionUser(req);
    if (!user) return json(res, 401, { error: 'unauthorized' });
    const row = db.prepare('SELECT revision, updated_at FROM user_states WHERE user_id = ?').get(user.id);
    const revisions = db.prepare('SELECT revision, updated_at FROM state_history WHERE user_id = ? ORDER BY revision DESC LIMIT 10').all(user.id);
    return json(res, 200, { user: publicUser(user), revision: row ? row.revision : 0, updatedAt: row ? row.updated_at : null, revisions });
  }

  return json(res, 404, { error: 'not_found' });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', 'http://localhost');
    if (url.pathname.startsWith('/api/')) {
      await handleApi(req, res, url);
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, { Allow: 'GET, HEAD' }); res.end('Method Not Allowed'); return; }
    serveStatic(req, res, url.pathname);
  } catch (e) {
    if (!res.headersSent) {
      const status = e && e.status ? e.status : 500;
      json(res, status, { error: status === 413 ? 'too_large' : status === 400 ? 'bad_request' : 'server_error' });
    } else {
      try { res.end(); } catch (e2) {}
    }
  }
});

server.requestTimeout = 30000;
server.headersTimeout = 15000;
server.listen(PORT, HOST, () => {
  console.log(`[rooznegar] server listening on http://${HOST}:${PORT} (db: ${DB_PATH}, ai: ${process.env.OPENROUTER_API_KEY ? 'configured' : 'not configured'})`);
});

function shutdown() {
  try { server.close(); } catch (e) {}
  try { db.close(); } catch (e) {}
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
