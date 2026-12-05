#!/usr/bin/env node
'use strict';
/* ==========================================================================
   BAZZXX AI — server.js  (FILE INTI / BACKEND)
   Jalankan:  node server.js     lalu buka  http://localhost:3000
   Tanpa dependency: cukup Node.js 16+ (disarankan 18+).
   ========================================================================== */
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const zlib = require('zlib');
const { URL } = require('url');

if (Number(process.versions.node.split('.')[0]) < 16) {
  console.error('\n  BAZZXX butuh Node.js 16 atau lebih baru. Versi kamu: ' + process.version + '\n  Unduh di https://nodejs.org\n');
  process.exit(1);
}

/* ==========================================================================
   1. KONFIGURASI INTI  ←  API KEY OPENROUTER KAMU ADA DI SINI
   ========================================================================== */
const OPENROUTER_API_KEY = process.env.OPENROUTER_API_KEY ||
  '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';

const env = process.env;
const num = (v, d) => (v !== undefined && v !== '' && Number.isFinite(Number(v)) ? Number(v) : d);
const list = (v, d) => (v ? String(v).split(',').map((s) => s.trim()).filter(Boolean) : d);

const cfg = {
  apiKey: OPENROUTER_API_KEY,
  openrouterBase: (env.OPENROUTER_BASE || 'https://openrouter.ai/api/v1').replace(/\/$/, ''),
  siteUrl: env.SITE_URL || 'http://localhost:3000',
  siteName: 'BAZZXX AI',
  port: num(env.PORT, 3000),
  host: env.HOST || '0.0.0.0',
  dailyLimit: num(env.DAILY_LIMIT, 15),        // 0 = tanpa batas ("No limit")
  timezone: env.APP_TIMEZONE || 'Asia/Jakarta', // zona waktu reset kuota harian
  sessionDays: 30,
  maxBody: 1.5e6,
  idleMs: 90000,
  maxUsers: num(env.MAX_USERS, 500),
  allowRegister: env.ALLOW_REGISTER !== '0',
  trustProxy: env.TRUST_PROXY === '1',
  dataDir: path.resolve(env.DATA_DIR || path.join(__dirname, 'data')),
  publicDir: path.join(__dirname, 'public'),
  imageBase: (env.IMAGE_BASE || 'https://image.pollinations.ai').replace(/\/$/, ''),
  imageModel: env.IMAGE_MODEL || 'google/gemini-2.5-flash-image',
  imageProviders: list(env.IMAGE_PROVIDERS, ['pollinations', 'openrouter', 'art']),
  search: {
    wikiBase: env.WIKI_BASE || 'https://{lang}.wikipedia.org',
    ddgBase: (env.DDG_BASE || 'https://html.duckduckgo.com').replace(/\/$/, ''),
    allowPrivate: env.SEARCH_ALLOW_PRIVATE === '1',
  },
};

/* Tiga model AI. "upstream" = urutan model OpenRouter yang dicoba (yang gratis lebih dulu). */
const MODELS = {
  nano: {
    id: 'nano', name: 'Nano 1.0', engine: 'Flint 1.1', tagline: 'Super cepat & ringan',
    upstream: list(env.MODEL_NANO, ['recursive/flint-v1.1:free', 'recursive/flint-v1.0:free']),
    vision: false, extra: 0,
  },
  aqua: {
    id: 'aqua', name: 'Aqua 2.4', engine: 'NVIDIA Nemotron 3 Ultra', tagline: 'Seimbang & cerdas bernalar',
    upstream: list(env.MODEL_AQUA, ['nvidia/nemotron-3-ultra-550b-a55b:free', 'nvidia/nemotron-3-ultra-550b-a55b']),
    vision: false, extra: 2000,
  },
  extreme: {
    id: 'extreme', name: 'Extreme 4.7', engine: 'NVIDIA Nemotron 3.5 Super VL', tagline: 'Paling kuat + bisa melihat gambar',
    upstream: list(env.MODEL_EXTREME, ['nvidia/nemotron-3.5-super-vl:free', 'nvidia/nemotron-3.5-super-vl']),
    vision: true, extra: 2000,
  },
};
cfg.plannerModels = [...MODELS.nano.upstream, ...MODELS.aqua.upstream];

/* ==========================================================================
   2. MODUL
   ========================================================================== */
const C = process.stdout.isTTY ? { r: '\x1b[0m', d: '\x1b[2m', y: '\x1b[33m', R: '\x1b[31m', g: '\x1b[32m', c: '\x1b[36m', m: '\x1b[35m' }
  : { r: '', d: '', y: '', R: '', g: '', c: '', m: '' };
function log(level, msg) {
  const t = new Date().toLocaleTimeString('id-ID', { hour12: false });
  const col = level === 'error' ? C.R : level === 'warn' ? C.y : C.c;
  console.log(C.d + t + C.r + ' ' + col + level.toUpperCase().padEnd(5) + C.r + ' ' + msg);
}

const store = require('./lib/store')(cfg);
const upstream = require('./lib/upstream')(cfg, log);
const prompts = require('./lib/prompts');
const search = require('./lib/search')(cfg, upstream, log);
const images = require('./lib/images')(cfg, upstream, store, log);

/* ==========================================================================
   3. UTILITAS HTTP
   ========================================================================== */
class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

const hits = new Map();
function rateLimit(key, max, windowMs) {
  const now = Date.now();
  const arr = (hits.get(key) || []).filter((t) => now - t < windowMs);
  if (arr.length >= max) { hits.set(key, arr); return false; }
  arr.push(now);
  hits.set(key, arr);
  return true;
}
setInterval(() => { const now = Date.now(); for (const [k, v] of hits) if (!v.some((t) => now - t < 86400000)) hits.delete(k); }, 600000).unref();

function clientIp(req) {
  if (cfg.trustProxy && req.headers['x-forwarded-for']) return String(req.headers['x-forwarded-for']).split(',')[0].trim();
  return req.socket.remoteAddress || 'unknown';
}

function sendJSON(res, status, obj, headers) {
  if (res.headersSent) return;
  const body = JSON.stringify(obj);
  res.writeHead(status, Object.assign({
    'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body), 'Cache-Control': 'no-store',
  }, headers || {}));
  res.end(body);
}

function readBody(req, limit) {
  const max = limit || cfg.maxBody;
  return new Promise((resolve, reject) => {
    const parts = [];
    let n = 0, tooBig = false;
    req.on('data', (c) => { n += c.length; if (n > max) tooBig = true; else parts.push(c); });
    req.on('end', () => {
      if (tooBig) return reject(new HttpError(413, 'Data terlalu besar.'));
      if (!parts.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(parts).toString('utf8'))); } catch (_) { reject(new HttpError(400, 'Format JSON tidak valid.')); }
    });
    req.on('error', reject);
  });
}

const publicUser = (u) => ({ username: u.username, created: u.created });
const publicModels = () => Object.values(MODELS).map((m) => ({ id: m.id, name: m.name, engine: m.engine, tagline: m.tagline, vision: m.vision }));

/* ==========================================================================
   4. VALIDASI
   ========================================================================== */
const bool = (v) => typeof v === 'boolean';
const SETTING_RULES = {
  theme: (v) => ['fantasy', 'void', 'sky'].includes(v),
  model: (v) => !!MODELS[v],
  style: (v) => !!prompts.STYLES[v],
  nickname: (v) => typeof v === 'string' && v.length <= 24,
  sound: bool, fx: bool, motion: bool, shuffle: bool, repeat: bool,
  volume: (v) => Number.isInteger(v) && v >= 0 && v <= 100,
  track: (v) => Number.isInteger(v) && v >= 0 && v <= 50,
};

const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');

function cleanMessage(m) {
  if (!m || (m.role !== 'user' && m.role !== 'assistant')) return null;
  const out = { role: m.role, content: str(m.content, 60000), ts: Number(m.ts) || Date.now() };
  for (const k of ['id', 'model', 'engine', 'kind', 'error', 'label']) if (m[k] != null) out[k] = str(m[k], 120);
  if (m.reasoning) out.reasoning = str(m.reasoning, 20000);
  if (typeof m.image === 'string' && (m.image.startsWith('/media/') || (m.image.startsWith('data:image/') && m.image.length < 400000))) out.image = m.image;
  if (m.imageInfo && typeof m.imageInfo === 'object') {
    out.imageInfo = { prompt: str(m.imageInfo.prompt, 700), provider: str(m.imageInfo.provider, 60), w: Number(m.imageInfo.w) || 0, h: Number(m.imageInfo.h) || 0 };
  }
  if (Array.isArray(m.sources)) {
    out.sources = m.sources.slice(0, 10).map((s) => ({ n: Number(s.n) || 0, title: str(s.title, 160), url: str(s.url, 500), domain: str(s.domain, 80) }));
  }
  if (Array.isArray(m.steps)) out.steps = m.steps.slice(0, 40).map((s) => str(s, 200));
  return out;
}

function cleanChat(id, body, old) {
  const messages = (Array.isArray(body.messages) ? body.messages : []).slice(-300).map(cleanMessage).filter(Boolean);
  if (!messages.length) throw new HttpError(400, 'Chat kosong.');
  let canvas = null;
  if (body.canvas && typeof body.canvas === 'object') {
    canvas = {
      type: Object.keys(prompts.CANVAS).includes(body.canvas.type) ? body.canvas.type : 'doc',
      title: str(body.canvas.title, 120),
      versions: (Array.isArray(body.canvas.versions) ? body.canvas.versions : []).slice(-20).map((v) => str(v, 120000)),
      idx: Number(body.canvas.idx) || 0,
      lang: str(body.canvas.lang, 30),
    };
  }
  const firstUser = messages.find((m) => m.role === 'user');
  return {
    id, mode: str(body.mode, 20) || 'chat',
    title: str(body.title, 80) || (firstUser ? firstUser.content.replace(/\s+/g, ' ').slice(0, 48) : 'Chat baru'),
    created: (old && old.created) || Number(body.created) || Date.now(),
    updated: Date.now(), model: MODELS[body.model] ? body.model : 'nano',
    messages, canvas,
  };
}

/* ==========================================================================
   5. RUTE API
   ========================================================================== */
const routes = [];
const route = (method, pattern, handler, auth = true) => routes.push({ method, re: new RegExp('^' + pattern + '$'), handler, auth });

const skyFile = () => ['sky.jpg', 'sky.jpeg', 'sky.png', 'sky.webp'].find((f) => fs.existsSync(path.join(cfg.publicDir, 'img', f))) || null;

route('GET', '/api/health', ({ res }) => {
  sendJSON(res, 200, {
    ok: true, name: 'BAZZXX AI', version: '1.0.0', node: process.version, uptime: Math.round(process.uptime()),
    time: Date.now(), limit: cfg.dailyLimit, timezone: cfg.timezone, keyConfigured: !!cfg.apiKey,
    models: publicModels(), customSky: skyFile(), allowRegister: cfg.allowRegister,
    music: true,
  });
}, false);

route('POST', '/api/auth/login', async ({ req, res }) => {
  const ip = clientIp(req);
  if (!rateLimit('login:' + ip, 15, 60000)) throw new HttpError(429, 'Terlalu banyak percobaan. Tunggu semenit lalu coba lagi.');
  const b = await readBody(req);
  const username = String(b.username || '').trim();
  const password = String(b.password || '');
  if (!/^[A-Za-z0-9_.-]{3,20}$/.test(username)) throw new HttpError(400, 'Username 3-20 karakter: huruf, angka, titik, strip, atau garis bawah.');
  if (password.length < 4 || password.length > 64) throw new HttpError(400, 'Password minimal 4 karakter (maksimal 64).');

  let user = store.findByName(username);
  let isNew = false;
  if (user) {
    if (!(await store.checkPassword(password, user.pass))) throw new HttpError(401, 'Password salah untuk username ini.');
  } else {
    if (!cfg.allowRegister) throw new HttpError(403, 'Pendaftaran akun baru sedang ditutup.');
    if (store.countUsers() >= cfg.maxUsers) throw new HttpError(403, 'Kapasitas pengguna penuh.');
    if (!rateLimit('reg:' + ip, 8, 86400000)) throw new HttpError(429, 'Terlalu banyak akun baru dari jaringan ini hari ini.');
    user = await store.createUser(username, password);
    isNew = true;
    log('info', 'akun baru: ' + username);
  }
  store.touch(user);
  sendJSON(res, 200, {
    token: store.createSession(user.id), isNew, user: publicUser(user),
    quota: store.quotaOf(user), settings: user.settings || {},
  });
}, false);

route('POST', '/api/auth/logout', ({ res, token }) => { store.destroySession(token); sendJSON(res, 200, { ok: true }); });

route('GET', '/api/me', ({ res, user }) => {
  store.touch(user);
  sendJSON(res, 200, { user: publicUser(user), quota: store.quotaOf(user), settings: user.settings || {} });
});

route('PUT', '/api/settings', async ({ req, res, user }) => {
  const b = await readBody(req, 20000);
  user.settings = user.settings || {};
  for (const k of Object.keys(SETTING_RULES)) {
    if (k in b && SETTING_RULES[k](b[k])) user.settings[k] = b[k];
  }
  store.saveUsers();
  sendJSON(res, 200, { ok: true, settings: user.settings });
});

route('GET', '/api/chats', ({ res, user }) => sendJSON(res, 200, { chats: store.listChats(user) }));

route('DELETE', '/api/chats', ({ res, user }) => { store.deleteAllChats(user); sendJSON(res, 200, { ok: true }); });

route('GET', '/api/chats/([a-z0-9_-]+)', ({ res, user, m }) => {
  const chat = store.getChat(user, m[1]);
  if (!chat) throw new HttpError(404, 'Chat tidak ditemukan.');
  sendJSON(res, 200, chat);
});

route('PUT', '/api/chats/([a-z0-9_-]+)', async ({ req, res, user, m }) => {
  if (!store.isChatId(m[1])) throw new HttpError(400, 'ID chat tidak valid.');
  const body = await readBody(req, 6e6);
  const chat = cleanChat(m[1], body, store.getChat(user, m[1]));
  store.saveChat(user, m[1], chat);
  sendJSON(res, 200, { ok: true, title: chat.title, updated: chat.updated });
});

route('DELETE', '/api/chats/([a-z0-9_-]+)', ({ res, user, m }) => {
  sendJSON(res, 200, { ok: store.deleteChat(user, m[1]) });
});

/* ---------------------------- Chat (SSE) ---------------------------- */
const activeStreams = new Map();
const MODE_TOKENS = { chat: 4096, story: 6000, canvas: 8000, deepsearch: 5000 };
const MODE_TEMP = { chat: 0.7, story: 0.95, canvas: 0.5, deepsearch: 0.3 };

function normalizeChat(b, user) {
  const mode = ['chat', 'story', 'deepsearch', 'canvas'].includes(b.mode) ? b.mode : 'chat';
  const raw = (Array.isArray(b.messages) ? b.messages : []).slice(-24);
  const msgs = [];
  for (const m of raw) {
    if (!m || (m.role !== 'user' && m.role !== 'assistant')) continue;
    const content = str(m.content, 14000).trim();
    if (content || (m.images && m.images.length)) msgs.push({ role: m.role, content, images: Array.isArray(m.images) ? m.images.slice(0, 1) : [] });
  }
  while (msgs.length && msgs[msgs.length - 1].role !== 'user') msgs.pop();
  if (!msgs.length) throw new HttpError(400, 'Pesan kosong.');
  // Anggaran karakter: pertahankan pesan terbaru.
  let budget = 32000;
  const kept = [];
  for (let i = msgs.length - 1; i >= 0; i--) {
    budget -= msgs[i].content.length;
    if (budget < 0 && kept.length) break;
    kept.unshift(msgs[i]);
  }
  const last = kept[kept.length - 1];
  const images = (last.images || []).filter((s) => typeof s === 'string' && /^data:image\/(png|jpeg|webp|gif);base64,/.test(s) && s.length < 1.4e6);
  let modelId = MODELS[b.model] ? b.model : ((user.settings && user.settings.model) || 'nano');
  if (images.length && !MODELS[modelId].vision) modelId = 'extreme'; // hanya model VL yang bisa melihat gambar
  return {
    mode, modelId, kept, images,
    style: prompts.STYLES[b.style] ? b.style : ((user.settings && user.settings.style) || 'santai'),
    nickname: str(b.nickname || (user.settings && user.settings.nickname), 24).replace(/["\n\r]/g, '').trim(),
    genre: str(b.genre, 20), length: str(b.length, 20),
    canvasType: prompts.CANVAS[b.canvasType] ? b.canvasType : 'doc',
    canvasDoc: str(b.canvasDoc, 16000),
  };
}

route('POST', '/api/chat', async ({ req, res, user }) => {
  const v = normalizeChat(await readBody(req, 4e6), user);
  const model = MODELS[v.modelId];
  if ((activeStreams.get(user.id) || 0) >= 2) throw new HttpError(429, 'Tunggu jawaban sebelumnya selesai dulu.');
  if (!store.consumeQuota(user)) throw new HttpError(429, 'Kuota harian habis. Kuota akan direset otomatis.');

  activeStreams.set(user.id, (activeStreams.get(user.id) || 0) + 1);
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive', 'X-Accel-Buffering': 'no',
  });
  const send = (event, data) => { if (!res.writableEnded && !res.destroyed) res.write('event: ' + event + '\ndata: ' + JSON.stringify(data) + '\n\n'); };
  const ac = new AbortController();
  res.on('close', () => { if (!res.writableEnded) ac.abort(); });
  const beat = setInterval(() => { if (!res.writableEnded) res.write(': ping\n\n'); }, 12000);

  let produced = 0;
  send('meta', { model: model.id, name: model.name, quota: store.quotaOf(user) });
  try {
    let sources = [];
    const question = v.kept[v.kept.length - 1].content;

    if (v.mode === 'deepsearch') {
      send('status', { step: 'plan', text: 'Merencanakan pencarian…' });
      let plan;
      try {
        const out = await upstream.complete({
          candidates: cfg.plannerModels, messages: prompts.plannerMessages(question),
          maxTokens: 500, timeoutMs: 14000, signal: ac.signal,
        });
        plan = prompts.parsePlan(out.text, question);
      } catch (e) {
        if (ac.signal.aborted) throw e;
        plan = prompts.parsePlan('', question);
      }
      send('status', { step: 'plan-done', text: plan.title, queries: plan.queries });
      sources = await search.run({ queries: plan.queries, emit: (ev) => send('status', ev) });
      send('sources', { sources: sources.map((s) => ({ n: s.n, title: s.title, url: s.url, domain: s.domain, snippet: s.snippet })) });
      send('status', { step: 'write', text: 'Menyusun laporan…' });
    }

    const system = prompts.buildSystem({
      mode: v.mode, style: v.style, nickname: v.nickname, genre: v.genre, length: v.length,
      canvasType: v.canvasType, canvasDoc: v.canvasDoc, sources,
      now: new Date().toLocaleString('id-ID', { timeZone: cfg.timezone, dateStyle: 'full', timeStyle: 'short' }),
    });
    const messages = [{ role: 'system', content: system }].concat(v.kept.map((m, i) => {
      if (i === v.kept.length - 1 && v.images.length) {
        return { role: 'user', content: [{ type: 'text', text: m.content || 'Jelaskan gambar ini.' }]
          .concat(v.images.map((u) => ({ type: 'image_url', image_url: { url: u } }))) };
      }
      return { role: m.role, content: m.content };
    }));

    for await (const ev of upstream.stream({
      candidates: model.upstream, messages, signal: ac.signal,
      maxTokens: (MODE_TOKENS[v.mode] || 4096) + model.extra, temperature: MODE_TEMP[v.mode] || 0.7,
    })) {
      if (ev.type === 'delta') { produced += ev.text.length; send('delta', { t: ev.text }); }
      else if (ev.type === 'reasoning') send('reasoning', { t: ev.text });
      else if (ev.type === 'meta') send('engine', { slug: ev.slug, restart: !!ev.restart });
      else if (ev.type === 'done') send('done', { finish: ev.finish, usage: ev.usage || null, quota: store.quotaOf(user) });
    }
  } catch (err) {
    if (!produced) store.refundQuota(user);
    if (!ac.signal.aborted) {
      const e = upstream.friendly(err);
      log('warn', 'chat gagal (' + user.username + '): ' + e.message);
      send('error', { message: e.message, refunded: !produced, quota: store.quotaOf(user) });
    }
  } finally {
    clearInterval(beat);
    activeStreams.set(user.id, Math.max(0, (activeStreams.get(user.id) || 1) - 1));
    if (!res.writableEnded) res.end();
  }
});

/* ------------------------------ Gambar ------------------------------ */
route('POST', '/api/image', async ({ req, res, user }) => {
  const b = await readBody(req, 20000);
  const prompt = str(b.prompt, 600).trim();
  if (prompt.length < 3) throw new HttpError(400, 'Deskripsi gambar terlalu pendek.');
  if ((activeStreams.get(user.id) || 0) >= 2) throw new HttpError(429, 'Tunggu proses sebelumnya selesai dulu.');
  if (!store.consumeQuota(user)) throw new HttpError(429, 'Kuota harian habis. Kuota akan direset otomatis.');
  activeStreams.set(user.id, (activeStreams.get(user.id) || 0) + 1);
  const ac = new AbortController();
  res.on('close', () => { if (!res.writableEnded) ac.abort(); });
  try {
    const out = await images.generate({
      prompt, aspect: ['1:1', '16:9', '9:16', '4:3'].includes(b.aspect) ? b.aspect : '1:1',
      style: prompts.IMAGE_STYLES[b.style] !== undefined ? b.style : 'bebas', signal: ac.signal,
    });
    sendJSON(res, 200, Object.assign(out, { quota: store.quotaOf(user) }));
  } catch (err) {
    store.refundQuota(user);
    throw new HttpError(502, err.message || 'Gagal membuat gambar.');
  } finally {
    activeStreams.set(user.id, Math.max(0, (activeStreams.get(user.id) || 1) - 1));
  }
});

/* ==========================================================================
   6. FILE STATIS & MEDIA
   ========================================================================== */
const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2', '.mp3': 'audio/mpeg', '.map': 'application/json',
};
const COMPRESSIBLE = /^(text\/|application\/(javascript|json)|image\/svg)/;
const gzCache = new Map();

function notFound(res) {
  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('404 — tidak ditemukan');
}

function serveFile(req, res, file, opt = {}) {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) return notFound(res);
    const ext = path.extname(file).toLowerCase();
    const type = MIME[ext] || 'application/octet-stream';
    const etag = 'W/"' + st.size.toString(16) + '-' + Math.floor(st.mtimeMs).toString(16) + '"';
    const headers = {
      'Content-Type': type, ETag: etag, 'Last-Modified': st.mtime.toUTCString(),
      'Cache-Control': opt.cache || (ext === '.html' ? 'no-cache' : 'public, max-age=300'),
    };
    if (opt.csp) headers['Content-Security-Policy'] = opt.csp;
    if (req.headers['if-none-match'] === etag) { res.writeHead(304, headers); return res.end(); }
    const gz = COMPRESSIBLE.test(type) && st.size > 1024 && /\bgzip\b/.test(req.headers['accept-encoding'] || '');
    if (!gz) {
      headers['Content-Length'] = st.size;
      res.writeHead(200, headers);
      if (req.method === 'HEAD') return res.end();
      return fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
    }
    const send = (buf) => {
      Object.assign(headers, { 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding', 'Content-Length': buf.length });
      res.writeHead(200, headers);
      res.end(req.method === 'HEAD' ? undefined : buf);
    };
    const key = file + etag;
    if (gzCache.has(key)) return send(gzCache.get(key));
    fs.readFile(file, (e, data) => {
      if (e) return notFound(res);
      zlib.gzip(data, (e2, buf) => {
        if (e2) return notFound(res);
        if (gzCache.size > 80) gzCache.clear();
        gzCache.set(key, buf);
        send(buf);
      });
    });
  });
}

function serveStatic(req, res, pathname) {
  let rel;
  try { rel = decodeURIComponent(pathname); } catch (_) { return notFound(res); }
  if (rel === '/') rel = '/index.html';
  const file = path.normalize(path.join(cfg.publicDir, rel));
  const inside = file === cfg.publicDir || file.startsWith(cfg.publicDir + path.sep);
  if (!inside || rel.split('/').some((p) => p.startsWith('.'))) return notFound(res);
  serveFile(req, res, file);
}

/* ==========================================================================
   7. SERVER
   ========================================================================== */
async function handle(req, res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  const started = Date.now();
  let url;
  try { url = new URL(req.url, 'http://localhost'); } catch (_) { res.writeHead(400); return res.end(); }
  const pathname = url.pathname;

  try {
    if (pathname.startsWith('/api/')) {
      res.on('finish', () => { if (pathname !== '/api/health') log('info', C.d + req.method + C.r + ' ' + pathname + ' ' + res.statusCode + ' ' + (Date.now() - started) + 'ms'); });
      for (const r of routes) {
        if (r.method !== req.method) continue;
        const m = r.re.exec(pathname);
        if (!m) continue;
        const ctx = { req, res, url, m, user: null, token: null };
        if (r.auth) {
          const h = /^Bearer\s+(.+)$/.exec(req.headers.authorization || '');
          ctx.token = h ? h[1] : null;
          ctx.user = store.userByToken(ctx.token);
          if (!ctx.user) throw new HttpError(401, 'Sesi berakhir. Silakan masuk lagi.');
        }
        return await r.handler(ctx);
      }
      throw new HttpError(404, 'Endpoint tidak ditemukan.');
    }

    if (pathname === '/favicon.ico') { res.writeHead(204); return res.end(); }

    const media = /^\/media\/([a-f0-9]{18}\.(?:png|jpg|webp|gif|svg))$/.exec(pathname);
    if (media && (req.method === 'GET' || req.method === 'HEAD')) {
      return serveFile(req, res, path.join(store.mediaDir, media[1]), {
        cache: 'public, max-age=31536000, immutable',
        csp: "default-src 'none'; style-src 'unsafe-inline'; img-src data:",
      });
    }

    if (req.method === 'GET' || req.method === 'HEAD') return serveStatic(req, res, pathname);
    throw new HttpError(405, 'Metode tidak diizinkan.');
  } catch (err) {
    if (err instanceof HttpError) return sendJSON(res, err.status, { error: err.message });
    log('error', (err && err.stack) || String(err));
    if (!res.headersSent) sendJSON(res, 500, { error: 'Terjadi kesalahan di server. Coba lagi.' });
    else res.end();
  }
}

const server = http.createServer(handle);
server.keepAliveTimeout = 65000;

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    console.error('\n  Port ' + cfg.port + ' sedang dipakai program lain.\n  Coba:  PORT=' + (cfg.port + 1) + ' node server.js   (Windows: set PORT=' + (cfg.port + 1) + ' && node server.js)\n');
  } else console.error(e);
  process.exit(1);
});

server.listen(cfg.port, cfg.host, () => {
  const lan = [];
  for (const list2 of Object.values(os.networkInterfaces())) {
    for (const i of list2 || []) if (i.family === 'IPv4' && !i.internal) lan.push('http://' + i.address + ':' + cfg.port);
  }
  const k = cfg.apiKey;
  console.log('\n' + C.m + '  ╔══════════════════════════════════════════╗');
  console.log('  ║   B A Z Z X X   A I   —   backend aktif  ║');
  console.log('  ╚══════════════════════════════════════════╝' + C.r);
  console.log('  ' + C.g + '▶ Buka di browser :' + C.r + ' http://localhost:' + cfg.port);
  if (lan.length) console.log('  ' + C.g + '▶ Dari HP / LAN   :' + C.r + ' ' + lan.join('  '));
  console.log('  API key OpenRouter : ' + (k ? k.slice(0, 10) + '…' + k.slice(-4) : C.R + 'KOSONG!' + C.r));
  console.log('  Kuota harian       : ' + (cfg.dailyLimit > 0 ? cfg.dailyLimit + ' pesan/pengguna' : 'tanpa batas'));
  console.log('  Data tersimpan di  : ' + cfg.dataDir);
  console.log('  Tekan Ctrl+C untuk mematikan.\n');
  store.cleanupSessions();
  store.cleanupMedia(30);
});

function shutdown() {
  log('info', 'mematikan server…');
  store.flushAll();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
process.on('uncaughtException', (e) => log('error', 'uncaughtException: ' + (e && e.stack || e)));
process.on('unhandledRejection', (e) => log('error', 'unhandledRejection: ' + (e && e.stack || e)));
