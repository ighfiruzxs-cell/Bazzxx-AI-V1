'use strict';
/* ==========================================================================
   BAZZXX AI — lib/images.js
   Pembuat gambar dengan rantai cadangan:
     1) Pollinations  (gratis, tanpa key, dibatasi 1 gambar / 45 detik / IP)
     2) OpenRouter    (model gambar via API key kamu, memakai kredit)
     3) art           (ilustrasi generatif SVG buatan sendiri — tidak pernah gagal)
   Urutan bisa diubah lewat env IMAGE_PROVIDERS, mis. "openrouter,pollinations,art".
   ========================================================================== */
const prompts = require('./prompts');

const ASPECTS = { '1:1': [768, 768], '16:9': [1024, 576], '9:16': [576, 1024], '4:3': [880, 664] };

/* ------------------- Ilustrasi generatif (cadangan terakhir) ------------------- */
function hash(str) {
  let h = 2166136261;
  for (const ch of String(str)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function rng(seed) {
  let s = seed | 0;
  return () => {
    s = (s + 0x6D2B79F5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function artSvg(text, w, h) {
  const seed = hash(text);
  const r = rng(seed);
  const hue = seed % 360;
  const c1 = 'hsl(' + hue + ' 70% 12%)';
  const c2 = 'hsl(' + ((hue + 55) % 360) + ' 70% 32%)';
  const c3 = 'hsl(' + ((hue + 300) % 360) + ' 90% 66%)';
  let stars = '';
  for (let i = 0; i < 90; i++) {
    stars += '<circle cx="' + (r() * w).toFixed(1) + '" cy="' + (r() * h * 0.7).toFixed(1) + '" r="' +
      (0.6 + r() * 1.6).toFixed(2) + '" fill="#fff" opacity="' + (0.25 + r() * 0.75).toFixed(2) + '"/>';
  }
  const px = w * (0.25 + r() * 0.5), py = h * (0.22 + r() * 0.2), pr = Math.min(w, h) * (0.12 + r() * 0.1);
  let mountains = '';
  for (let layer = 0; layer < 3; layer++) {
    const base = h * (0.62 + layer * 0.12);
    let d = 'M0 ' + h + ' L0 ' + base.toFixed(1);
    const steps = 6 + layer * 2;
    for (let i = 1; i <= steps; i++) {
      const x = (w / steps) * i;
      const y = base - r() * h * (0.2 - layer * 0.05);
      d += ' Q' + (x - w / steps / 2).toFixed(1) + ' ' + (y - 20 * r()).toFixed(1) + ' ' + x.toFixed(1) + ' ' + y.toFixed(1);
    }
    d += ' L' + w + ' ' + h + ' Z';
    mountains += '<path d="' + d + '" fill="hsl(' + ((hue + 20 * layer) % 360) + ' ' + (45 - layer * 8) + '% ' + (20 - layer * 5) + '%)" opacity="' + (0.9 - layer * 0.1) + '"/>';
  }
  const caption = esc(String(text).slice(0, 64));
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + w + ' ' + h + '" width="' + w + '" height="' + h + '">' +
    '<defs><linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + c1 + '"/><stop offset="1" stop-color="' + c2 + '"/></linearGradient>' +
    '<radialGradient id="pl" cx="35%" cy="30%"><stop offset="0" stop-color="#fff"/><stop offset="0.35" stop-color="' + c3 + '"/><stop offset="1" stop-color="' + c2 + '"/></radialGradient>' +
    '<filter id="gl" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="' + (pr * 0.35).toFixed(1) + '"/></filter></defs>' +
    '<rect width="100%" height="100%" fill="url(#bg)"/>' + stars +
    '<circle cx="' + px.toFixed(1) + '" cy="' + py.toFixed(1) + '" r="' + (pr * 1.6).toFixed(1) + '" fill="' + c3 + '" opacity="0.35" filter="url(#gl)"/>' +
    '<circle cx="' + px.toFixed(1) + '" cy="' + py.toFixed(1) + '" r="' + pr.toFixed(1) + '" fill="url(#pl)"/>' +
    '<ellipse cx="' + px.toFixed(1) + '" cy="' + py.toFixed(1) + '" rx="' + (pr * 1.7).toFixed(1) + '" ry="' + (pr * 0.4).toFixed(1) +
    '" fill="none" stroke="#fff" stroke-opacity="0.55" stroke-width="2" transform="rotate(' + (-18 + r() * 36).toFixed(1) + ' ' + px.toFixed(1) + ' ' + py.toFixed(1) + ')"/>' +
    mountains +
    '<text x="' + (w / 2) + '" y="' + (h - 26) + '" text-anchor="middle" font-family="sans-serif" font-size="' + Math.max(14, Math.round(w / 40)) + '" fill="#fff" opacity="0.9">' + caption + '</text>' +
    '<text x="' + (w - 14) + '" y="22" text-anchor="end" font-family="monospace" font-size="12" fill="#fff" opacity="0.5">BAZZXX · ilustrasi generatif</text></svg>';
}

module.exports = function createImages(cfg, upstream, store, log) {
  const extFor = (type) => (/png/.test(type) ? 'png' : /webp/.test(type) ? 'webp' : /gif/.test(type) ? 'gif' : 'jpg');

  async function viaPollinations(prompt, w, h, seed) {
    const url = cfg.imageBase + '/prompt/' + encodeURIComponent(prompt) +
      '?width=' + w + '&height=' + h + '&seed=' + seed + '&nologo=true&safe=false';
    let res = await upstream.request(url, { timeout: 75000, headers: { Accept: 'image/*' } });
    if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
      res.resume();
      res = await upstream.request(new URL(res.headers.location, url).toString(), { timeout: 75000, headers: { Accept: 'image/*' } });
    }
    if (res.statusCode !== 200) {
      res.resume();
      throw new Error(res.statusCode === 402 || res.statusCode === 429
        ? 'Pollinations sedang membatasi (1 gambar per 45 detik)' : 'Pollinations HTTP ' + res.statusCode);
    }
    const type = String(res.headers['content-type'] || '');
    if (!/^image\//.test(type)) { res.resume(); throw new Error('Pollinations tidak mengirim gambar'); }
    const buf = await upstream.readAll(res, 10e6);
    if (buf.length < 1000) throw new Error('Gambar Pollinations kosong');
    return { buf, ext: extFor(type) };
  }

  async function viaOpenRouter(prompt, aspect) {
    const model = cfg.imageModel;
    // Cara 1: endpoint khusus gambar OpenRouter.
    try {
      const res = await upstream.request(cfg.openrouterBase + '/images', {
        method: 'POST', headers: upstream.authHeaders(), timeout: 90000,
        body: JSON.stringify({ model, prompt, aspect_ratio: aspect }),
      });
      const text = (await upstream.readAll(res, 30e6)).toString('utf8');
      if (res.statusCode === 200) {
        const j = JSON.parse(text);
        const d = j.data && j.data[0];
        if (d && d.b64_json) return { buf: Buffer.from(d.b64_json, 'base64'), ext: extFor(d.media_type || 'image/png') };
      } else if (res.statusCode === 401 || res.statusCode === 402) {
        throw new Error('OpenRouter ' + res.statusCode + (res.statusCode === 402 ? ' (kredit tidak cukup)' : ' (key ditolak)'));
      }
    } catch (e) {
      if (/OpenRouter 40[12]/.test(e.message)) throw e;
    }
    // Cara 2: chat completions dengan modalities gambar.
    const res = await upstream.request(cfg.openrouterBase + '/chat/completions', {
      method: 'POST', headers: upstream.authHeaders(), timeout: 90000,
      body: JSON.stringify({ model, modalities: ['image', 'text'], messages: [{ role: 'user', content: prompt }] }),
    });
    const text = (await upstream.readAll(res, 30e6)).toString('utf8');
    if (res.statusCode !== 200) throw new Error('OpenRouter gambar HTTP ' + res.statusCode);
    const j = JSON.parse(text);
    const msg = j.choices && j.choices[0] && j.choices[0].message;
    const url = msg && msg.images && msg.images[0] && msg.images[0].image_url && msg.images[0].image_url.url;
    const m = /^data:(image\/[a-z+]+);base64,(.+)$/i.exec(url || '');
    if (!m) throw new Error('OpenRouter tidak mengembalikan gambar');
    return { buf: Buffer.from(m[2], 'base64'), ext: extFor(m[1]) };
  }

  /* Perhalus prompt pengguna menjadi prompt gambar bahasa Inggris (best-effort, 10 detik). */
  async function enhance(prompt, styleText, signal) {
    try {
      const out = await upstream.complete({
        candidates: cfg.plannerModels, messages: prompts.enhancerMessages(prompt, styleText),
        maxTokens: 240, timeoutMs: 10000, signal,
      });
      const t = out.text.replace(/^["'`\s]+|["'`\s]+$/g, '').replace(/\s+/g, ' ');
      if (t.length >= 8) return t.slice(0, 600);
    } catch (e) { log('warn', 'penyempurna prompt gambar dilewati: ' + e.message); }
    return prompt + (styleText ? ', ' + styleText : '');
  }

  async function generate({ prompt, aspect, style, signal }) {
    const size = ASPECTS[aspect] || ASPECTS['1:1'];
    const styleText = prompts.IMAGE_STYLES[style] || '';
    const finalPrompt = await enhance(prompt, styleText, signal);
    const seed = Math.floor(Math.random() * 1e6);
    const errors = [];

    for (const provider of cfg.imageProviders) {
      try {
        let out, label;
        if (provider === 'pollinations') { out = await viaPollinations(finalPrompt, size[0], size[1], seed); label = 'Pollinations'; }
        else if (provider === 'openrouter') { out = await viaOpenRouter(finalPrompt, aspect); label = 'OpenRouter · ' + cfg.imageModel; }
        else if (provider === 'art') {
          out = { buf: Buffer.from(artSvg(prompt, size[0], size[1]), 'utf8'), ext: 'svg' };
          label = 'Ilustrasi generatif (cadangan)';
        } else continue;
        const name = store.saveMedia(out.buf, out.ext);
        return { url: '/media/' + name, provider, label, prompt: finalPrompt, w: size[0], h: size[1], notes: errors };
      } catch (e) {
        errors.push(provider + ': ' + e.message);
        log('warn', 'gambar via ' + provider + ' gagal: ' + e.message);
      }
    }
    throw new Error('Semua penyedia gambar gagal. ' + errors.join(' | '));
  }

  return { generate, artSvg, ASPECTS };
};
