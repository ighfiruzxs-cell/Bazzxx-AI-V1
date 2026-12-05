'use strict';
/* ==========================================================================
   BAZZXX AI — lib/upstream.js
   Klien OpenRouter: streaming SSE, fallback antar-model, pesan error ramah.
   Memakai modul http/https bawaan Node (tanpa fetch) agar jalan di Node 16+.
   ========================================================================== */
const http = require('http');
const https = require('https');
const { URL } = require('url');

class UpstreamError extends Error {
  constructor(message, opt = {}) {
    super(message);
    this.name = 'UpstreamError';
    this.status = opt.status || 0;
    this.fatal = !!opt.fatal;      // true = jangan coba model lain
    this.deadMs = opt.deadMs || 0; // lama model ini "dikarantina" setelah gagal
    this.code = opt.code || '';
  }
}

const abortError = () => Object.assign(new Error('Dibatalkan'), { name: 'AbortError', code: 'ABORTED' });

module.exports = function createUpstream(cfg, log) {
  const dead = new Map(); // slug -> timestamp sampai kapan dilewati
  const isDead = (slug) => (dead.get(slug) || 0) > Date.now();
  const markDead = (slug, ms) => dead.set(slug, Date.now() + ms);

  const authHeaders = () => ({
    Authorization: 'Bearer ' + cfg.apiKey,
    'Content-Type': 'application/json',
    'HTTP-Referer': cfg.siteUrl,
    'X-Title': cfg.siteName,
  });

  /* ---------- HTTP dasar: kembalikan IncomingMessage setelah header tiba ---------- */
  function request(urlStr, opt = {}) {
    return new Promise((resolve, reject) => {
      let u;
      try { u = new URL(urlStr); } catch (e) { return reject(new UpstreamError('URL tidak valid')); }
      const lib = u.protocol === 'http:' ? http : https;
      const headers = Object.assign({ 'User-Agent': 'BAZZXX-AI/1.0' }, opt.headers || {});
      const body = opt.body == null ? null : (Buffer.isBuffer(opt.body) ? opt.body : String(opt.body));
      if (body != null) headers['Content-Length'] = Buffer.byteLength(body);

      let timer = null;
      const req = lib.request({
        protocol: u.protocol, hostname: u.hostname, port: u.port || undefined,
        path: u.pathname + u.search, method: opt.method || 'GET', headers,
      }, (res) => { clearTimeout(timer); resolve(res); });

      timer = setTimeout(() => {
        req.destroy(new UpstreamError('Koneksi ke server AI terlalu lama', { code: 'TIMEOUT', deadMs: 15000 }));
      }, opt.timeout || 30000);
      req.on('error', (err) => { clearTimeout(timer); reject(err); });

      if (opt.signal) {
        if (opt.signal.aborted) req.destroy(abortError());
        else opt.signal.addEventListener('abort', () => req.destroy(abortError()), { once: true });
      }
      if (body != null) req.write(body);
      req.end();
    });
  }

  function readAll(res, limit = 8e6) {
    return new Promise((resolve, reject) => {
      const parts = [];
      let n = 0;
      res.on('data', (c) => {
        n += c.length;
        if (n > limit) { res.destroy(); reject(new UpstreamError('Respons terlalu besar')); return; }
        parts.push(c);
      });
      res.on('end', () => resolve(Buffer.concat(parts)));
      res.on('error', reject);
    });
  }

  /* ---------- Terjemahkan status HTTP OpenRouter ke pesan Indonesia ---------- */
  function toError(status, text) {
    let msg = '';
    try {
      const j = JSON.parse(text);
      const e = j.error || {};
      msg = e.message || (e.metadata && e.metadata.raw) || j.message || '';
      if (typeof msg !== 'string') msg = JSON.stringify(msg);
    } catch (_) { msg = String(text || '').slice(0, 200); }
    const low = msg.toLowerCase();

    if (status === 401) {
      return new UpstreamError('API key OpenRouter ditolak (401). Periksa OPENROUTER_API_KEY di server.js.', { status, fatal: true });
    }
    if (/context|maximum.*length|too many tokens/.test(low) && status === 400) {
      return new UpstreamError('Percakapan terlalu panjang untuk model ini. Mulai chat baru.', { status, fatal: true });
    }
    if (status === 402) {
      return new UpstreamError('Kredit OpenRouter tidak cukup untuk model berbayar ini.', { status, deadMs: 600000 });
    }
    if (status === 429) {
      return new UpstreamError('Model sedang ramai / kena batas kecepatan (429).', { status, deadMs: 30000 });
    }
    if ((status === 400 || status === 404) &&
        /not a valid model|no endpoints found|not found|does not exist|no allowed providers|unavailable/.test(low)) {
      return new UpstreamError('Model tidak tersedia di OpenRouter.', { status, deadMs: 1800000 });
    }
    if (status === 403) return new UpstreamError('Permintaan ditolak oleh moderasi model (403).', { status, deadMs: 5000 });
    if (status >= 500 || status === 408) return new UpstreamError('Server model sedang bermasalah (' + status + ').', { status, deadMs: 20000 });
    return new UpstreamError('Model menolak permintaan (' + status + ')' + (msg ? ': ' + msg.slice(0, 140) : ''), { status, deadMs: 20000 });
  }

  /* Ubah error jaringan Node menjadi UpstreamError berbahasa Indonesia. */
  function friendly(err) {
    if (err instanceof UpstreamError) return err;
    if (err && err.name === 'AbortError') return err;
    const code = err && err.code;
    if (['ENOTFOUND', 'ECONNREFUSED', 'EAI_AGAIN', 'ENETUNREACH', 'EHOSTUNREACH'].includes(code)) {
      return new UpstreamError('Server tidak bisa terhubung ke OpenRouter. Periksa koneksi internet server.', { code, fatal: true });
    }
    if (code === 'ECONNRESET' || code === 'EPIPE') return new UpstreamError('Koneksi ke server AI terputus.', { code, deadMs: 10000 });
    if (code === 'IDLE') return new UpstreamError('Server AI diam terlalu lama.', { code, deadMs: 30000 });
    return new UpstreamError((err && err.message) || 'Kesalahan tak dikenal dari server AI', { code, deadMs: 10000 });
  }

  /* ---------- Streaming satu model ---------- */
  async function* streamOne(slug, payload, signal) {
    const res = await request(cfg.openrouterBase + '/chat/completions', {
      method: 'POST',
      headers: Object.assign(authHeaders(), { Accept: 'text/event-stream' }),
      body: JSON.stringify(Object.assign({}, payload, { model: slug, stream: true })),
      timeout: 30000,
      signal,
    });
    if (res.statusCode !== 200) {
      const text = (await readAll(res)).toString('utf8');
      throw toError(res.statusCode, text);
    }
    res.setEncoding('utf8');

    let idleTimer = null;
    const arm = () => {
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => res.destroy(Object.assign(new Error('idle'), { code: 'IDLE' })), cfg.idleMs);
    };
    arm();
    res.on('data', arm);

    let buf = '', announced = false, finish = null, usage = null, contentChars = 0;
    try {
      for await (const chunk of res) {
        buf += chunk;
        let nl;
        while ((nl = buf.indexOf('\n')) !== -1) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (!line || line[0] === ':' || line.indexOf('data:') !== 0) continue;
          const data = line.slice(5).trim();
          if (data === '[DONE]') continue;
          let j;
          try { j = JSON.parse(data); } catch (_) { continue; }
          if (j.error) throw toError(Number(j.error.code) || 502, JSON.stringify(j));
          if (j.usage) usage = j.usage;
          const c = j.choices && j.choices[0];
          if (!c) continue;
          const d = c.delta || {};
          const reasoning = typeof d.reasoning === 'string' ? d.reasoning
            : (typeof d.reasoning_content === 'string' ? d.reasoning_content : '');
          if (reasoning) {
            if (!announced) { announced = true; yield { type: 'meta', slug }; }
            yield { type: 'reasoning', text: reasoning };
          }
          if (typeof d.content === 'string' && d.content) {
            if (!announced) { announced = true; yield { type: 'meta', slug }; }
            contentChars += d.content.length;
            yield { type: 'delta', text: d.content };
          }
          if (c.finish_reason) finish = c.finish_reason;
        }
      }
    } finally {
      clearTimeout(idleTimer);
    }
    if (!contentChars) throw new UpstreamError('Model tidak menghasilkan jawaban (hanya berpikir).', { code: 'EMPTY', deadMs: 5000 });
    yield { type: 'done', finish, usage, slug };
  }

  const pickError = (errors) => {
    const msgs = [];
    for (const e of errors) if (!msgs.includes(e.message)) msgs.push(e.message);
    const first = errors.find((e) => e.status === 402 || e.status === 429) || errors[errors.length - 1];
    const err = new UpstreamError(msgs.slice(0, 3).join(' · '), { status: first && first.status });
    return err;
  };

  /* ---------- Streaming dengan fallback antar-kandidat ---------- */
  async function* stream({ candidates, messages, maxTokens, temperature, signal }) {
    let list = candidates.filter((s) => !isDead(s));
    if (!list.length) list = candidates.slice();
    const errors = [];
    let shownThinking = false; // sudah ada teks "berpikir" dari percobaan sebelumnya?
    for (let i = 0; i < list.length; i++) {
      const slug = list[i];
      let content = false;
      try {
        for await (const ev of streamOne(slug, { messages, max_tokens: maxTokens, temperature }, signal)) {
          if (ev.type === 'delta') content = true;
          if (ev.type === 'reasoning') shownThinking = true;
          if (ev.type === 'meta') ev.restart = shownThinking && i > 0;
          yield ev;
        }
        return;
      } catch (err) {
        if (signal && signal.aborted) throw abortError();
        const e = friendly(err);
        if (content) throw e; // sudah terlanjur menjawab, tidak bisa pindah model
        errors.push(e);
        if (e.deadMs) markDead(slug, e.deadMs);
        log('warn', 'model ' + slug + ' gagal: ' + e.message);
        if (e.fatal) throw e;
      }
    }
    throw pickError(errors);
  }

  /* ---------- Non-streaming (untuk perencana riset & penyempurna prompt gambar) ---------- */
  async function completeOne(slug, payload, timeoutMs, signal) {
    const ac = new AbortController();
    const onAbort = () => ac.abort();
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => ac.abort(), timeoutMs);
    try {
      const res = await request(cfg.openrouterBase + '/chat/completions', {
        method: 'POST', headers: authHeaders(), timeout: timeoutMs, signal: ac.signal,
        body: JSON.stringify(Object.assign({}, payload, { model: slug, stream: false })),
      });
      const text = (await readAll(res)).toString('utf8');
      if (res.statusCode !== 200) throw toError(res.statusCode, text);
      let j;
      try { j = JSON.parse(text); } catch (_) { throw new UpstreamError('Respons AI tidak valid', { deadMs: 10000 }); }
      if (j.error) throw toError(Number(j.error.code) || 502, text);
      const m = j.choices && j.choices[0] && j.choices[0].message;
      const out = m && typeof m.content === 'string' ? m.content.trim() : '';
      if (!out) throw new UpstreamError('Model mengembalikan jawaban kosong', { code: 'EMPTY', deadMs: 5000 });
      return { text: out, slug };
    } catch (err) {
      if (ac.signal.aborted && !(signal && signal.aborted)) {
        throw new UpstreamError('Model terlalu lama menjawab', { code: 'TIMEOUT', deadMs: 15000 });
      }
      throw err;
    } finally {
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onAbort);
    }
  }

  async function complete({ candidates, messages, maxTokens = 600, temperature = 0.4, timeoutMs = 15000, signal }) {
    let list = candidates.filter((s) => !isDead(s));
    if (!list.length) list = candidates.slice();
    const errors = [];
    for (const slug of list) {
      try {
        return await completeOne(slug, { messages, max_tokens: maxTokens, temperature }, timeoutMs, signal);
      } catch (err) {
        if (signal && signal.aborted) throw abortError();
        const e = friendly(err);
        errors.push(e);
        if (e.deadMs) markDead(slug, e.deadMs);
        if (e.fatal) throw e;
      }
    }
    throw pickError(errors);
  }

  return { request, readAll, stream, complete, authHeaders, friendly, UpstreamError, isDead };
};
