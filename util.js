/* ==========================================================================
   BAZZXX AI — util.js : helper umum, efek partikel, suara, toast, modal
   ========================================================================== */
(function () {
  'use strict';
  const BZ = (window.BZ = window.BZ || {});

  /* ------------------------------ DOM ------------------------------ */
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function el(tag, props, ...kids) {
    const n = document.createElement(tag);
    for (const k of Object.keys(props || {})) {
      const v = props[k];
      if (v == null || v === false) continue;
      if (k === 'class') n.className = v;
      else if (k === 'text') n.textContent = v;
      else if (k === 'html') n.innerHTML = v;
      else if (k === 'on') for (const ev of Object.keys(v)) n.addEventListener(ev, v[ev]);
      else if (k === 'data') for (const d of Object.keys(v)) n.dataset[d] = v[d];
      else n.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat()) if (kid != null && kid !== false) n.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    return n;
  }

  const icon = (name, cls) => '<svg class="ico' + (cls ? ' ' + cls : '') + '"><use href="#i-' + name + '"/></svg>';

  /* Event bus mini */
  const bus = {};
  const on = (e, fn) => { (bus[e] = bus[e] || []).push(fn); };
  const emit = (e, d) => (bus[e] || []).slice().forEach((fn) => { try { fn(d); } catch (err) { console.error(err); } });

  /* Penyimpanan lokal yang aman (bisa gagal di mode privat) */
  const store = {
    get(k, d) { try { const v = localStorage.getItem('bzx.' + k); return v == null ? d : JSON.parse(v); } catch (_) { return d; } },
    set(k, v) { try { localStorage.setItem('bzx.' + k, JSON.stringify(v)); } catch (_) { /* abaikan */ } },
    del(k) { try { localStorage.removeItem('bzx.' + k); } catch (_) { /* abaikan */ } },
  };

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const chatId = () => 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const debounce = (fn, ms) => { let t; const d = (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; d.flush = () => { clearTimeout(t); fn(); }; return d; };
  const isTouch = () => window.matchMedia && matchMedia('(pointer: coarse)').matches;

  const pad = (n) => String(n).padStart(2, '0');
  const fmtClock = (ts) => { const d = new Date(ts); return pad(d.getHours()) + ':' + pad(d.getMinutes()); };
  const fmtDur = (s) => { s = Math.max(0, Math.floor(s || 0)); return Math.floor(s / 60) + ':' + pad(s % 60); };
  function fmtLong(sec) {
    sec = Math.max(0, Math.floor(sec));
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60);
    if (h) return h + ' jam ' + m + ' menit';
    if (m) return m + ' menit ' + (sec % 60) + ' detik';
    return sec + ' detik';
  }
  function dayGroup(ts) {
    const start = new Date(); start.setHours(0, 0, 0, 0);
    const diff = Math.floor((start.getTime() - ts) / 86400000) + 1;
    if (ts >= start.getTime()) return 'Hari ini';
    if (diff <= 1) return 'Kemarin';
    if (diff <= 7) return '7 hari terakhir';
    return 'Lebih lama';
  }

  function autosize(ta) {
    ta.style.height = 'auto';
    ta.style.height = Math.min(ta.scrollHeight, 180) + 'px';
  }

  async function copyText(text) {
    try {
      if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); return true; }
    } catch (_) { /* lanjut ke cara lama */ }
    const ta = el('textarea', { style: 'position:fixed;left:-9999px;top:0;opacity:0' });
    ta.value = text;
    document.body.append(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (_) { ok = false; }
    ta.remove();
    return ok;
  }

  function download(name, data, mime) {
    const blob = data instanceof Blob ? data : new Blob([data], { type: mime || 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = el('a', { href: url, download: name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  function ripple(btn, e) {
    const r = btn.getBoundingClientRect();
    const size = Math.max(r.width, r.height);
    const s = el('span', { class: 'ripple', style: 'width:' + size + 'px;height:' + size + 'px;left:' + ((e.clientX || r.left + r.width / 2) - r.left - size / 2) + 'px;top:' + ((e.clientY || r.top + r.height / 2) - r.top - size / 2) + 'px' });
    btn.append(s);
    setTimeout(() => s.remove(), 750);
  }

  /* Font pixel & UI dimuat hanya bila online (supaya tidak ada galat saat offline). */
  function loadFonts() {
    if (!navigator.onLine) return;
    const l = el('link', { rel: 'stylesheet', href: 'https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;600&family=Press+Start+2P&family=Space+Grotesk:wght@400;500;600;700&display=swap' });
    document.head.append(l);
  }

  /* ------------------------------ Suara ------------------------------ */
  const sfx = (() => {
    let ctx = null, enabled = true;
    function tone(freq, dur, type, vol, delay, slide) {
      if (!enabled) return;
      try {
        ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
        if (ctx.state === 'suspended') ctx.resume();
        const t0 = ctx.currentTime + (delay || 0);
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = type || 'square';
        o.frequency.setValueAtTime(freq, t0);
        if (slide) o.frequency.linearRampToValueAtTime(freq + slide, t0 + dur);
        g.gain.setValueAtTime(vol || 0.035, t0);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
        o.connect(g); g.connect(ctx.destination);
        o.start(t0); o.stop(t0 + dur + 0.02);
      } catch (_) { /* audio tidak tersedia */ }
    }
    return {
      set(v) { enabled = !!v; },
      click() { tone(620, 0.04); },
      send() { tone(440, 0.07); tone(880, 0.1, 'square', 0.035, 0.07); },
      receive() { tone(880, 0.08, 'triangle', 0.05); tone(587, 0.14, 'triangle', 0.05, 0.08); },
      pop() { tone(990, 0.07, 'square', 0.04, 0, 500); },
      error() { tone(170, 0.22, 'sawtooth', 0.045); },
      win() { [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.12, 'square', 0.035, i * 0.09)); },
    };
  })();

  /* ---------------------------- Partikel pixel ---------------------------- */
  const fx = (() => {
    const cv = $('#fx-canvas');
    const ctx = cv.getContext('2d');
    let parts = [], raf = 0, last = 0, w = 0, h = 0, dpr = 1, enabled = true, lastTrail = 0;

    function resize() {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = window.innerWidth; h = window.innerHeight;
      cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    window.addEventListener('resize', resize);
    resize();

    const palette = () => {
      const cs = getComputedStyle(document.documentElement);
      return ['--primary', '--secondary', '--accent'].map((v) => cs.getPropertyValue(v).trim() || '#fff');
    };

    function kick() { if (!raf) { last = performance.now(); raf = requestAnimationFrame(loop); } }

    function loop(t) {
      const dt = Math.min(0.05, (t - last) / 1000);
      last = t;
      ctx.clearRect(0, 0, w, h);
      parts = parts.filter((p) => (p.life += dt) < p.max && p.y < h + 40);
      for (const p of parts) {
        p.vy += p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
        ctx.globalAlpha = Math.max(0, 1 - p.life / p.max);
        ctx.fillStyle = p.c;
        if (p.spin) { ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.fillRect(-p.s, -p.s / 2, p.s * 2, p.s); ctx.restore(); }
        else { const s = Math.max(2, Math.round(p.s / 2) * 2); ctx.fillRect(Math.round(p.x / 2) * 2, Math.round(p.y / 2) * 2, s, s); }
      }
      ctx.globalAlpha = 1;
      if (parts.length) raf = requestAnimationFrame(loop);
      else { raf = 0; ctx.clearRect(0, 0, w, h); }
    }

    return {
      set(v) { enabled = !!v; },
      burst(x, y, o) {
        o = o || {};
        if (!enabled && !o.force) return;
        const cols = o.colors || palette(), n = o.count || 16, sp = o.speed || 340;
        for (let i = 0; i < n; i++) {
          const a = Math.random() * Math.PI * 2, v = sp * (0.3 + Math.random() * 0.7);
          parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - sp * 0.25, g: 800, life: 0, max: 0.5 + Math.random() * 0.6, s: 3 + Math.random() * (o.size || 5), c: cols[i % cols.length], rot: 0, vr: 0 });
        }
        kick();
      },
      confetti() {
        if (!enabled) return;
        const cols = palette().concat(['#fbbf24', '#4ade80']);
        for (let i = 0; i < 110; i++) {
          parts.push({ x: Math.random() * w, y: -20 - Math.random() * 120, vx: (Math.random() - 0.5) * 160, vy: 120 + Math.random() * 220, g: 260, life: 0, max: 2.4 + Math.random() * 1.4, s: 4 + Math.random() * 5, c: cols[i % cols.length], rot: Math.random() * 6, vr: (Math.random() - 0.5) * 9, spin: true });
        }
        kick();
      },
      trail(x, y) {
        if (!enabled) return;
        const now = performance.now();
        if (now - lastTrail < 45) return;
        lastTrail = now;
        const c = palette();
        parts.push({ x, y, vx: (Math.random() - 0.5) * 40, vy: 30 + Math.random() * 40, g: 60, life: 0, max: 0.55, s: 2 + Math.random() * 3, c: c[Math.floor(Math.random() * 3)], rot: 0, vr: 0 });
        kick();
      },
    };
  })();

  /* ------------------------------ Toast ------------------------------ */
  function toast(msg, type, ms) {
    const box = $('#toasts');
    if (!box) return;
    const t = el('div', { class: 'toast' + (type ? ' ' + type : ''), text: msg });
    box.append(t);
    while (box.children.length > 3) box.firstChild.remove();
    setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 330); }, ms || 2800);
  }

  /* ------------------------------ Modal ------------------------------ */
  const modals = {
    stack: [],
    open(id) {
      const m = document.getElementById(id);
      if (!m) return;
      m.classList.add('open');
      m.setAttribute('aria-hidden', 'false');
      if (!this.stack.includes(id)) this.stack.push(id);
      emit('modal:open', id);
    },
    close(id) {
      const m = document.getElementById(id);
      if (!m || !m.classList.contains('open')) return;
      m.classList.remove('open');
      m.setAttribute('aria-hidden', 'true');
      this.stack = this.stack.filter((x) => x !== id);
      emit('modal:close', id);
    },
    closeTop() {
      const id = this.stack[this.stack.length - 1];
      if (!id) return false;
      this.close(id);
      return true;
    },
  };
  document.addEventListener('click', (e) => {
    const c = e.target.closest('[data-close]');
    const m = c && c.closest('.modal');
    if (m) modals.close(m.id);
  });

  function confirmDialog(o) {
    return new Promise((resolve) => {
      $('#confirm-title').textContent = o.title || 'Yakin?';
      $('#confirm-text').textContent = o.text || '';
      $('#confirm-ok').textContent = o.ok || 'Ya, lanjut';
      let done = false;
      const finish = (v) => {
        if (done) return;
        done = true;
        $('#confirm-ok').onclick = $('#confirm-cancel').onclick = null;
        modals.close('modal-confirm');
        resolve(v);
      };
      $('#confirm-ok').onclick = () => finish(true);
      $('#confirm-cancel').onclick = () => finish(false);
      on('modal:close', function once(id) { if (id === 'modal-confirm') { finish(false); (bus['modal:close'] || []).splice((bus['modal:close'] || []).indexOf(once), 1); } });
      modals.open('modal-confirm');
      setTimeout(() => $('#confirm-ok').focus(), 60);
    });
  }

  Object.assign(BZ, { $, $$, esc, el, icon, on, emit, store, sleep, clamp, uid, chatId, debounce, isTouch, fmtClock, fmtDur, fmtLong, dayGroup, autosize, copyText, download, ripple, loadFonts, sfx, fx, toast, modals, confirm: confirmDialog });
})();
