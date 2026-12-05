'use strict';
/* ==========================================================================
   BAZZXX AI — lib/search.js
   Mesin "Deep Searching": mencari di Wikipedia (id + en) dan DuckDuckGo,
   lalu membaca isi halaman teratas. Tanpa API key tambahan.
   ========================================================================== */
const dns = require('dns').promises;
const net = require('net');
const { URL } = require('url');

const UA = 'Mozilla/5.0 (compatible; BAZZXX-AI/1.0)';

const ENTITIES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&apos;': "'", '&nbsp;': ' ' };
const decodeEntities = (s) => String(s)
  .replace(/&(amp|lt|gt|quot|apos|nbsp|#39);/g, (m) => ENTITIES[m] || m)
  .replace(/&#(\d+);/g, (_, n) => { try { return String.fromCodePoint(Number(n)); } catch (_) { return ' '; } });
const stripTags = (s) => decodeEntities(String(s).replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();

function isPrivateIp(ip) {
  if (net.isIPv6(ip)) {
    const l = ip.toLowerCase();
    return l === '::1' || l === '::' || /^f[cd]/.test(l) || l.startsWith('fe80') || l.startsWith('::ffff:');
  }
  const p = ip.split('.').map(Number);
  return p[0] === 10 || p[0] === 127 || p[0] === 0 ||
    (p[0] === 169 && p[1] === 254) || (p[0] === 172 && p[1] >= 16 && p[1] <= 31) ||
    (p[0] === 192 && p[1] === 168) || (p[0] === 100 && p[1] >= 64 && p[1] <= 127);
}

/* Cegah SSRF: jangan pernah membaca alamat jaringan internal/lokal. */
async function assertPublic(urlStr) {
  const u = new URL(urlStr);
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('Protokol tidak diizinkan');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  const addrs = net.isIP(host) ? [{ address: host }] : await dns.lookup(host, { all: true });
  if (!addrs.length || addrs.some((a) => isPrivateIp(a.address))) throw new Error('Alamat internal diblokir');
}

/* Ubah HTML menjadi teks bersih: ambil paragraf, judul, dan item daftar. */
function htmlToText(html) {
  let h = String(html)
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|svg|nav|footer|header|form|aside|iframe)\b[\s\S]*?<\/\1>/gi, ' ');
  const main = h.match(/<(article|main)\b[\s\S]*?<\/\1>/i);
  if (main && main[0].length > 500) h = main[0];
  const out = [];
  const re = /<(h[1-3]|p|li)\b[^>]*>([\s\S]*?)<\/\1>/gi;
  let m;
  while ((m = re.exec(h))) {
    const t = stripTags(m[2]);
    if (m[1][0] === 'h' ? t.length > 3 : t.length > 40) out.push(t);
  }
  return out.join('\n');
}

module.exports = function createSearch(cfg, upstream, log) {
  const sc = cfg.search;

  /* Ambil teks dari URL (ikuti redirect, batasi ukuran, hentikan bila terlalu besar). */
  async function getText(urlStr, opt = {}) {
    let current = urlStr;
    for (let hop = 0; hop <= 3; hop++) {
      if (opt.checkPrivate) await assertPublic(current);
      const res = await upstream.request(current, {
        headers: { 'User-Agent': UA, Accept: opt.accept || 'text/html,application/xhtml+xml', 'Accept-Language': 'id,en;q=0.8' },
        timeout: opt.timeout || 9000,
      });
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        current = new URL(res.headers.location, current).toString();
        continue;
      }
      if (res.statusCode !== 200) { res.resume(); throw new Error('HTTP ' + res.statusCode); }
      const type = String(res.headers['content-type'] || '');
      if (opt.requireText && !/text\/html|text\/plain|xml/.test(type)) { res.resume(); throw new Error('Bukan halaman teks'); }
      return await new Promise((resolve, reject) => {
        const parts = [];
        let n = 0;
        const limit = opt.limit || 500000;
        res.on('data', (c) => {
          n += c.length; parts.push(c);
          if (n > limit) { res.destroy(); resolve(Buffer.concat(parts).toString('utf8')); }
        });
        res.on('end', () => resolve(Buffer.concat(parts).toString('utf8')));
        res.on('error', (e) => (n > 0 ? resolve(Buffer.concat(parts).toString('utf8')) : reject(e)));
      });
    }
    throw new Error('Terlalu banyak pengalihan');
  }

  /* --------------------------- Wikipedia --------------------------- */
  async function wikiSearch(query, lang) {
    const base = sc.wikiBase.replace('{lang}', lang);
    const url = base + '/w/api.php?action=query&list=search&format=json&utf8=1&srlimit=4&srsearch=' + encodeURIComponent(query);
    const j = JSON.parse(await getText(url, { accept: 'application/json', timeout: 8000 }));
    return ((j.query && j.query.search) || []).map((r) => ({
      title: r.title + ' — Wikipedia (' + lang + ')',
      url: base + '/wiki/' + encodeURIComponent(String(r.title).replace(/ /g, '_')),
      snippet: stripTags(r.snippet || ''),
      source: 'wikipedia', wikiBase: base, wikiTitle: r.title,
    }));
  }

  async function wikiExtract(r) {
    const url = r.wikiBase + '/w/api.php?action=query&prop=extracts&explaintext=1&exchars=2800&format=json&utf8=1&redirects=1&titles=' +
      encodeURIComponent(r.wikiTitle);
    const j = JSON.parse(await getText(url, { accept: 'application/json', timeout: 8000 }));
    const pages = (j.query && j.query.pages) || {};
    const first = pages[Object.keys(pages)[0]];
    return (first && first.extract) || '';
  }

  /* --------------------------- DuckDuckGo -------------------------- */
  async function ddgSearch(query) {
    const html = await getText(sc.ddgBase + '/html/?kl=id-id&q=' + encodeURIComponent(query), { timeout: 9000 });
    const anchors = [...html.matchAll(/<a\b[^>]*class="[^"]*\bresult__a\b[^"]*"[^>]*>([\s\S]*?)<\/a>/g)];
    const snippets = [...html.matchAll(/<a\b[^>]*class="[^"]*\bresult__snippet\b[^"]*"[^>]*>([\s\S]*?)<\/a>/g)];
    const out = [];
    anchors.forEach((m, i) => {
      const tag = m[0].slice(0, m[0].indexOf('>') + 1);
      let href = decodeEntities((tag.match(/href="([^"]+)"/) || [])[1] || '');
      if (href.startsWith('//')) href = 'https:' + href;
      try {
        const u = new URL(href);
        if (u.searchParams.get('uddg')) href = u.searchParams.get('uddg');
      } catch (_) { return; }
      if (!/^https?:\/\//i.test(href) || /duckduckgo\.com\/y\.js/.test(href)) return;
      out.push({
        title: stripTags(m[1]) || href, url: href,
        snippet: snippets[i] ? stripTags(snippets[i][1]) : '', source: 'web',
      });
    });
    return out.slice(0, 5);
  }

  /* ------------------------ Baca isi halaman ----------------------- */
  async function readSource(r) {
    if (r.source === 'wikipedia') return (await wikiExtract(r)).trim();
    const html = await getText(r.url, { timeout: 9000, limit: 500000, checkPrivate: !sc.allowPrivate, requireText: true });
    return htmlToText(html).slice(0, 2600).trim();
  }

  const domainOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (_) { return ''; } };

  /* --------------------------- Orkestrasi -------------------------- */
  async function run({ queries, emit }) {
    emit({ step: 'search', queries });
    const perQuery = await Promise.all(queries.map(async (q) => {
      const jobs = await Promise.allSettled([wikiSearch(q, 'id'), wikiSearch(q, 'en'), ddgSearch(q)]);
      const found = [];
      jobs.forEach((j, i) => {
        if (j.status === 'fulfilled') found.push(...j.value);
        else log('warn', 'pencarian ' + ['wiki-id', 'wiki-en', 'ddg'][i] + ' gagal: ' + (j.reason && j.reason.message));
      });
      emit({ step: 'searched', query: q, count: found.length });
      return found;
    }));

    // Gabungkan bergantian antar-kueri, buang duplikat.
    const seen = new Set();
    const merged = [];
    for (let i = 0; merged.length < 8 && perQuery.some((l) => i < l.length); i++) {
      for (const list of perQuery) {
        const r = list[i];
        if (!r) continue;
        const key = r.url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
        if (seen.has(key)) continue;
        seen.add(key);
        merged.push(r);
      }
    }
    const top = merged.slice(0, 6);
    emit({ step: 'found', count: top.length });

    await Promise.all(top.slice(0, 5).map(async (r, i) => {
      try { r.text = await readSource(r); } catch (e) { r.text = ''; log('warn', 'gagal baca ' + r.url + ': ' + e.message); }
      emit({ step: 'read', n: i + 1, title: r.title, url: r.url, ok: !!r.text });
    }));

    return top.map((r, i) => ({
      n: i + 1, title: r.title, url: r.url, domain: domainOf(r.url),
      snippet: (r.snippet || '').slice(0, 240), text: r.text || '',
    }));
  }

  return { run, htmlToText, stripTags };
};
