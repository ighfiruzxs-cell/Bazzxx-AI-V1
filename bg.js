/* ==========================================================================
   BAZZXX AI — bg.js : latar animasi tiga tema
   Fantasy = nebula ungu/biru/pink + meteor biru · Void = bintang putih · Sky = langit & awan
   ========================================================================== */
(function () {
  'use strict';
  const BZ = (window.BZ = window.BZ || {});
  const TAU = Math.PI * 2;
  const rand = (a, b) => a + Math.random() * (b - a);
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const mouse = { x: 0, y: 0, tx: 0, ty: 0 }; // -1..1

  /* ------------------------------ Noise (untuk awan) ------------------------------ */
  function hash2(x, y, seed) {
    let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  }
  const smooth = (t) => t * t * (3 - 2 * t);
  function vnoise(x, y, seed) {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const a = hash2(xi, yi, seed), b = hash2(xi + 1, yi, seed), c = hash2(xi, yi + 1, seed), d = hash2(xi + 1, yi + 1, seed);
    const u = smooth(xf), v = smooth(yf);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }
  function fbm(x, y, seed, oct) {
    let s = 0, amp = 0.5, f = 1;
    for (let i = 0; i < oct; i++) { s += amp * vnoise(x * f, y * f, seed + i * 31); f *= 2; amp *= 0.5; }
    return s;
  }
  const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

  /* Sprite awan kumulus: bentuk dari fBm + pencahayaan dari atas. */
  function makeCloud(seed, W, H) {
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d');
    const img = g.createImageData(W, H);
    const dens = new Float32Array(W * H);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const nx = (x / W - 0.5) * 2, ny = (y / H - 0.64) * 2;
        const shape = 1 - (nx * nx * 0.95 + (ny < 0 ? ny * ny * 1.5 : ny * ny * 6));
        const n = fbm((x / W) * 5 + seed, (y / H) * 3.2 + seed * 0.7, seed, 5);
        dens[y * W + x] = shape * 1.1 + (n - 0.5) * 1.55 - 0.1;
      }
    }
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = y * W + x, dd = dens[i];
        const a = sstep(0.0, 0.34, dd);
        if (a <= 0) continue;
        const up = dens[Math.max(0, y - 5) * W + x];
        const lit = clamp(0.62 + (dd - up) * 2.4, 0, 1);
        const depth = clamp(dd * 0.9, 0, 1);
        const k = clamp(lit * 0.85 + (1 - depth) * 0.25 - (y / H) * 0.22, 0, 1);
        const p = i * 4;
        img.data[p] = 150 + 105 * k;
        img.data[p + 1] = 172 + 83 * k;
        img.data[p + 2] = 205 + 50 * k;
        img.data[p + 3] = a * 255;
      }
    }
    g.putImageData(img, 0, 0);
    return c;
  }

  /* ------------------------------ Renderer: FANTASY ------------------------------ */
  const fantasy = {
    init(w, h) {
      this.w = w; this.h = h;
      this.stars = Array.from({ length: Math.round((w * h) / 8500) }, () => ({ x: Math.random() * w, y: Math.random() * h, r: rand(0.5, 1.7), a: rand(0.35, 1), sp: rand(0.8, 3), ph: rand(0, TAU), z: rand(0.2, 1) }));
      this.blobs = [
        { cx: 0.18, cy: 0.28, r: 0.62, c: '168,85,247', sx: 0.11, sy: 0.08, ph: 0 },
        { cx: 0.82, cy: 0.22, r: 0.55, c: '56,189,248', sx: 0.09, sy: 0.12, ph: 2 },
        { cx: 0.55, cy: 0.88, r: 0.66, c: '244,114,182', sx: 0.1, sy: 0.07, ph: 4 },
        { cx: 0.08, cy: 0.92, r: 0.5, c: '99,102,241', sx: 0.07, sy: 0.1, ph: 1 },
        { cx: 0.92, cy: 0.78, r: 0.46, c: '192,38,211', sx: 0.12, sy: 0.09, ph: 3 },
      ];
      this.neb = document.createElement('canvas');
      this.neb.width = Math.max(2, Math.round(w / 5)); this.neb.height = Math.max(2, Math.round(h / 5));
      this.meteors = [];
      this.next = 0.6;
    },
    spawn() {
      const a = (rand(26, 48) * Math.PI) / 180, sp = rand(650, 1050);
      const fromTop = Math.random() < 0.6;
      this.meteors.push({
        x: fromTop ? rand(this.w * 0.2, this.w * 1.1) : this.w + 40, y: fromTop ? -40 : rand(0, this.h * 0.45),
        vx: -Math.cos(a) * sp, vy: Math.sin(a) * sp, len: rand(130, 280), wd: rand(1.6, 3),
      });
    },
    pulse() { for (let i = 0; i < 4; i++) setTimeout(() => this.spawn(), i * 110); },
    draw(ctx, t, dt, w, h) {
      const g = ctx.createLinearGradient(0, 0, w, h);
      g.addColorStop(0, '#1b0b4a'); g.addColorStop(1, '#0d0626');
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);

      const nb = this.neb, ng = nb.getContext('2d'), nw = nb.width, nh = nb.height;
      ng.clearRect(0, 0, nw, nh);
      ng.globalCompositeOperation = 'lighter';
      for (const b of this.blobs) {
        const x = (b.cx + Math.sin(t * b.sx + b.ph) * 0.09) * nw - mouse.x * 6;
        const y = (b.cy + Math.cos(t * b.sy + b.ph) * 0.08) * nh - mouse.y * 4;
        const r = b.r * Math.max(nw, nh);
        const rg = ng.createRadialGradient(x, y, 0, x, y, r);
        rg.addColorStop(0, 'rgba(' + b.c + ',.42)'); rg.addColorStop(0.55, 'rgba(' + b.c + ',.14)'); rg.addColorStop(1, 'rgba(' + b.c + ',0)');
        ng.fillStyle = rg;
        ng.fillRect(0, 0, nw, nh);
      }
      ctx.globalCompositeOperation = 'lighter';
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(nb, 0, 0, w, h);

      for (const s of this.stars) {
        const tw = 0.45 + 0.55 * Math.sin(t * s.sp + s.ph);
        ctx.globalAlpha = s.a * tw;
        ctx.fillStyle = s.r > 1.3 ? '#cfe8ff' : '#fff';
        const x = s.x - mouse.x * s.z * 16, y = s.y - mouse.y * s.z * 10;
        if (s.r < 1.1) ctx.fillRect(x, y, 1.6, 1.6); else { ctx.beginPath(); ctx.arc(x, y, s.r, 0, TAU); ctx.fill(); }
      }
      ctx.globalAlpha = 1;

      this.next -= dt;
      if (this.next <= 0) { this.spawn(); this.next = rand(0.9, 2.6); }
      ctx.lineCap = 'round';
      this.meteors = this.meteors.filter((m) => m.x > -400 && m.y < h + 400);
      for (const m of this.meteors) {
        m.x += m.vx * dt; m.y += m.vy * dt;
        const d = Math.hypot(m.vx, m.vy), tx = m.x - (m.vx / d) * m.len, ty = m.y - (m.vy / d) * m.len;
        const lg = ctx.createLinearGradient(m.x, m.y, tx, ty);
        lg.addColorStop(0, 'rgba(210,238,255,1)'); lg.addColorStop(0.25, 'rgba(56,189,248,.65)'); lg.addColorStop(1, 'rgba(56,189,248,0)');
        ctx.strokeStyle = lg; ctx.lineWidth = m.wd * 3.2; ctx.globalAlpha = 0.28;
        ctx.beginPath(); ctx.moveTo(m.x, m.y); ctx.lineTo(tx, ty); ctx.stroke();
        ctx.lineWidth = m.wd; ctx.globalAlpha = 1;
        ctx.beginPath(); ctx.moveTo(m.x, m.y); ctx.lineTo(tx, ty); ctx.stroke();
        ctx.fillStyle = '#fff';
        ctx.beginPath(); ctx.arc(m.x, m.y, m.wd * 1.1, 0, TAU); ctx.fill();
      }
      ctx.globalCompositeOperation = 'source-over';
    },
  };

  /* ------------------------------ Renderer: VOID ------------------------------ */
  const voidTheme = {
    init(w, h) {
      this.R = Math.hypot(w, h) / 2;
      const n = Math.min(2200, Math.round((this.R * this.R * 4) / 3000));
      this.stars = Array.from({ length: n }, () => {
        const k = Math.random();
        const layer = k < 0.7 ? 0 : k < 0.95 ? 1 : 2;
        return { x: rand(-this.R, this.R), y: rand(-this.R, this.R), layer, r: layer === 0 ? rand(0.5, 0.95) : layer === 1 ? rand(0.95, 1.5) : rand(1.5, 2.3), a: rand(0.4, 1), sp: rand(0.6, 3.2), ph: rand(0, TAU) };
      });
      this.warp = 0;
    },
    pulse() { this.warp = 1; },
    draw(ctx, t, dt, w, h) {
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, w, h);
      this.warp = Math.max(0, this.warp - dt * 1.3);
      const wp = this.warp * this.warp;
      ctx.save();
      ctx.translate(w / 2, h / 2);
      ctx.rotate(t * 0.0045);
      ctx.fillStyle = '#fff';
      ctx.strokeStyle = '#fff';
      for (const s of this.stars) {
        const z = (s.layer + 1) * 0.33;
        const x = s.x - mouse.x * z * 26, y = s.y - mouse.y * z * 16;
        ctx.globalAlpha = s.a * (0.5 + 0.5 * Math.sin(t * s.sp + s.ph));
        if (wp > 0.02) {
          ctx.lineWidth = s.r;
          ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + x * wp * 0.3 * z, y + y * wp * 0.3 * z); ctx.stroke();
        } else if (s.layer === 0) ctx.fillRect(x, y, s.r * 1.6, s.r * 1.6);
        else {
          ctx.beginPath(); ctx.arc(x, y, s.r, 0, TAU); ctx.fill();
          if (s.layer === 2) {
            ctx.lineWidth = 0.7;
            ctx.beginPath(); ctx.moveTo(x - s.r * 4, y); ctx.lineTo(x + s.r * 4, y); ctx.moveTo(x, y - s.r * 4); ctx.lineTo(x, y + s.r * 4); ctx.stroke();
          }
        }
      }
      ctx.restore();
      ctx.globalAlpha = 1;
    },
  };

  /* ------------------------------ Renderer: SKY ------------------------------ */
  const sky = {
    sprites: [], building: false, photo: null,
    buildSprites() {
      if (this.building || this.sprites.length >= 5) return;
      this.building = true;
      const step = () => {
        this.sprites.push(makeCloud(this.sprites.length * 7 + 3, 460, 220));
        if (this.sprites.length < 5) setTimeout(step, 30);
        else { this.building = false; this.layout(); BZ.bg.redraw(); }
      };
      setTimeout(step, 20);
    },
    layout() {
      const w = this.w, h = this.h, n = this.sprites.length;
      if (!n) { this.clouds = []; return; }
      const mk = (count, s0, s1, y0, y1, v0, v1, alpha, par) => Array.from({ length: count }, () => ({
        sp: this.sprites[Math.floor(Math.random() * n)], scale: rand(s0, s1), x: rand(-300, w), y: rand(y0, y1) * h, v: rand(v0, v1), alpha, par,
      }));
      this.clouds = [].concat(mk(6, 0.45, 0.7, 0.04, 0.42, 4, 8, 0.6, 8), mk(5, 0.8, 1.15, 0.18, 0.6, 9, 15, 0.86, 16), mk(3, 1.4, 2.0, 0.5, 0.9, 18, 28, 0.95, 30));
    },
    init(w, h) {
      this.w = w; this.h = h; this.boost = 0;
      this.birds = Array.from({ length: 4 }, (_, i) => ({ x: rand(0, w), y: rand(0.1, 0.4) * h, v: rand(26, 44), ph: rand(0, TAU), s: rand(7, 12), i }));
      this.buildSprites();
      this.layout();
    },
    pulse() { this.boost = 1; },
    setPhoto(img) { this.photo = img; },
    draw(ctx, t, dt, w, h) {
      ctx.globalCompositeOperation = 'source-over';
      if (this.photo) {
        const iw = this.photo.naturalWidth, ih = this.photo.naturalHeight, s = Math.max(w / iw, h / ih);
        ctx.drawImage(this.photo, (w - iw * s) / 2, (h - ih * s) / 2, iw * s, ih * s);
      } else {
        const g = ctx.createLinearGradient(0, 0, 0, h);
        g.addColorStop(0, '#1a6ddf'); g.addColorStop(0.5, '#4aa8f5'); g.addColorStop(1, '#d4ecff');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
      }
      const sx = w * 0.84 - mouse.x * 14, sy = h * 0.13 - mouse.y * 8, sr = Math.max(w, h) * (0.5 + this.boost * 0.15);
      const sg = ctx.createRadialGradient(sx, sy, 0, sx, sy, sr);
      sg.addColorStop(0, 'rgba(255,255,235,.95)'); sg.addColorStop(0.08, 'rgba(255,248,210,.55)'); sg.addColorStop(0.4, 'rgba(255,255,255,.12)'); sg.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = sg;
      ctx.fillRect(0, 0, w, h);
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(t * 0.02);
      for (let i = 0; i < 7; i++) {
        ctx.rotate(TAU / 7);
        const rg = ctx.createLinearGradient(0, 0, sr * 1.2, 0);
        rg.addColorStop(0, 'rgba(255,255,255,.14)'); rg.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = rg;
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(sr * 1.2, -sr * 0.07); ctx.lineTo(sr * 1.2, sr * 0.07); ctx.fill();
      }
      ctx.restore();

      this.boost = Math.max(0, this.boost - dt * 0.8);
      for (const c of this.clouds || []) {
        const sw = 460 * c.scale, sh = 220 * c.scale;
        c.x += c.v * dt * (1 + this.boost * 7);
        if (c.x > w + 40) c.x = -sw - 40;
        ctx.globalAlpha = c.alpha;
        ctx.drawImage(c.sp, c.x - mouse.x * c.par, c.y - mouse.y * c.par * 0.5, sw, sh);
      }
      ctx.globalAlpha = 0.7;
      ctx.strokeStyle = '#2d4c70';
      ctx.lineWidth = 1.5;
      ctx.lineCap = 'round';
      for (const b of this.birds) {
        b.x += b.v * dt;
        if (b.x > w + 30) { b.x = -30; b.y = rand(0.08, 0.4) * h; }
        const y = b.y + Math.sin(t * 0.7 + b.ph) * 12, f = Math.sin(t * 7 + b.ph) * b.s * 0.5;
        ctx.beginPath(); ctx.moveTo(b.x - b.s, y - f); ctx.quadraticCurveTo(b.x - b.s * 0.3, y - b.s * 0.45, b.x, y); ctx.quadraticCurveTo(b.x + b.s * 0.3, y - b.s * 0.45, b.x + b.s, y - f); ctx.stroke();
      }
      ctx.globalAlpha = 1;
    },
  };

  const renderers = { fantasy, void: voidTheme, sky };

  /* ------------------------------ Manajer ------------------------------ */
  const bg = {
    cv: null, ctx: null, w: 0, h: 0, rend: null, theme: null, motion: true, raf: 0, last: 0, t0: 0,

    init() {
      this.cv = BZ.$('#bg-canvas');
      this.ctx = this.cv.getContext('2d');
      const onResize = BZ.debounce(() => this.resize(), 160);
      window.addEventListener('resize', onResize);
      window.addEventListener('pointermove', (e) => { mouse.tx = (e.clientX / window.innerWidth - 0.5) * 2; mouse.ty = (e.clientY / window.innerHeight - 0.5) * 2; }, { passive: true });
      document.addEventListener('visibilitychange', () => (document.hidden ? this.stop() : this.start()));
      this.resize(true);
    },

    resize(skipInit) {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      this.w = window.innerWidth; this.h = window.innerHeight;
      this.cv.width = Math.round(this.w * dpr); this.cv.height = Math.round(this.h * dpr);
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (this.rend && !skipInit) { this.rend.init(this.w, this.h); this.redraw(); }
    },

    setTheme(name, instant) {
      if (!renderers[name] || this.theme === name) return;
      const swap = () => {
        this.theme = name;
        this.rend = renderers[name];
        this.rend.init(this.w, this.h);
        this.cv.style.opacity = '1';
        this.redraw();
        this.start();
      };
      if (instant || !this.rend) { swap(); return; }
      this.cv.style.transition = 'opacity .25s';
      this.cv.style.opacity = '0';
      setTimeout(swap, 260);
    },

    setMotion(on) {
      this.motion = !!on;
      if (this.motion) this.start(); else { this.stop(); this.redraw(); }
    },

    frame(now) {
      this.raf = requestAnimationFrame((n) => this.frame(n));
      const dt = Math.min(0.05, (now - this.last) / 1000);
      this.last = now;
      mouse.x += (mouse.tx - mouse.x) * 0.06; mouse.y += (mouse.ty - mouse.y) * 0.06;
      this.rend.draw(this.ctx, (now - this.t0) / 1000, dt, this.w, this.h);
    },

    start() {
      if (this.raf || !this.rend || !this.motion || document.hidden) return;
      this.last = performance.now();
      if (!this.t0) this.t0 = this.last;
      this.raf = requestAnimationFrame((n) => this.frame(n));
    },
    stop() { if (this.raf) cancelAnimationFrame(this.raf); this.raf = 0; },
    redraw() { if (this.rend && !this.raf) this.rend.draw(this.ctx, 3, 0, this.w, this.h); },
    pulse() { if (this.rend && this.rend.pulse) this.rend.pulse(); },
    setSkyImage(url) {
      const img = new Image();
      img.onload = () => { sky.setPhoto(img); this.redraw(); };
      img.src = url;
    },
  };

  BZ.bg = bg;
})();
