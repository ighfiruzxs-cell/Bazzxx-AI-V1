/* ==========================================================================
   BAZZXX AI — loader.js : layar loading bertema pixel yang interaktif
   - Bar pixel terisi mengikuti pekerjaan nyata (cek backend, sesi, riwayat, dst.)
   - Ketuk bintang pixel yang jatuh untuk mempercepat loading
   ========================================================================== */
(function () {
  'use strict';
  const BZ = (window.BZ = window.BZ || {});
  const { $ } = BZ;
  const rand = (a, b) => a + Math.random() * (b - a);

  const GLYPH = {
    B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
    A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
    Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
    X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  };
  /* Roket menghadap atas (10 baris x 9 kolom), diputar 90° searah jarum jam saat digambar. */
  const ROCKET = ['....1....', '...121...', '...121...', '..12221..', '..12321..', '..12221..', '.1122211.', '.4.222.4.', '...555...', '....5....'];
  const ROCKET_B = ROCKET.slice(0, 8).concat(['....5....', '.........']);
  const ROCKET_COL = { 1: '#ffffff', 2: '#c4b5fd', 3: '#38bdf8', 4: '#f472b6', 5: '#fbbf24' };
  const BLOCKS = 24;

  function hexToRgb(h) {
    h = String(h).trim().replace('#', '');
    if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    const n = parseInt(h, 16);
    return Number.isNaN(n) ? [255, 255, 255] : [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function gradientAt(stops, t) {
    const seg = Math.min(stops.length - 2, Math.floor(t * (stops.length - 1)));
    const lt = t * (stops.length - 1) - seg;
    const a = stops[seg], b = stops[seg + 1];
    return 'rgb(' + a.map((v, i) => Math.round(v + (b[i] - v) * lt)).join(',') + ')';
  }
  function themeStops() {
    const cs = getComputedStyle(document.documentElement);
    return ['--secondary', '--primary', '--accent'].map((v) => hexToRgb(cs.getPropertyValue(v)));
  }

  function drawRocket(cv, frameB) {
    const rows = frameB ? ROCKET_B : ROCKET, R = rows.length, C = rows[0].length, px = 3;
    cv.width = R * px; cv.height = C * px;
    const g = cv.getContext('2d');
    g.clearRect(0, 0, cv.width, cv.height);
    for (let r = 0; r < R; r++) {
      for (let c = 0; c < C; c++) {
        const k = rows[r][c];
        if (k === '.') continue;
        // rotasi 90° searah jarum jam: (r, c) -> (x = R-1-r, y = c)
        g.fillStyle = ROCKET_COL[k];
        g.fillRect((R - 1 - r) * px, c * px, px, px);
      }
    }
  }

  function run(tasks, opt) {
    opt = opt || {};
    const minMs = opt.minMs || 3000;
    const track = $('#pixel-track'), bar = $('#pixel-bar'), runner = $('#pixel-runner');
    const statusEl = $('#pixel-status'), pctEl = $('#pixel-percent'), starEl = $('#star-count');
    const errBox = $('#loader-error'), errText = $('#loader-error-text'), retryBtn = $('#btn-retry');
    const logo = $('#pixel-logo'), stage = $('#loader-canvas');
    const stops = themeStops();

    // Bangun blok bar
    track.innerHTML = '';
    const blocks = [];
    for (let i = 0; i < BLOCKS; i++) {
      const b = document.createElement('i');
      b.style.setProperty('--c', gradientAt(stops, i / (BLOCKS - 1)));
      track.append(b);
      blocks.push(b);
    }
    // Roket
    runner.innerHTML = '';
    const rocket = document.createElement('canvas');
    runner.append(rocket);
    drawRocket(rocket, false);

    // Logo pixel BAZZXX (35 x 7 sel)
    const word = 'BAZZXX', CELL = 6;
    logo.width = 35 * CELL; logo.height = 7 * CELL;
    const lg = logo.getContext('2d');
    const cells = [];
    word.split('').forEach((ch, li) => {
      GLYPH[ch].forEach((row, y) => row.split('').forEach((v, x) => { if (v === '1') cells.push({ x: li * 6 + x, y, at: rand(0, 1.2) }); }));
    });

    // Kanvas bintang
    const sctx = stage.getContext('2d');
    let sw = 0, sh = 0, dpr = 1, stars = [], nextStar = 0;
    function sizeStage() {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      sw = window.innerWidth; sh = window.innerHeight;
      stage.width = Math.round(sw * dpr); stage.height = Math.round(sh * dpr);
      sctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    sizeStage();
    window.addEventListener('resize', sizeStage);

    let real = 0, shown = 0, boost = 0, caught = 0, allDone = false, finished = false, raf = 0, flame = 0;
    const started = performance.now();
    starEl.textContent = '0';
    pctEl.textContent = '0%';
    errBox.hidden = true;

    function onPointer(e) {
      const rect = stage.getBoundingClientRect();
      const px = e.clientX - rect.left, py = e.clientY - rect.top;
      let best = -1, bd = 1e9;
      stars.forEach((s, i) => { const d = Math.hypot(s.x - px, s.y - py); if (d < bd) { bd = d; best = i; } });
      if (best >= 0 && bd < stars[best].size * 1.7 + 16) {
        const s = stars.splice(best, 1)[0];
        boost += 0.05; caught++;
        starEl.textContent = String(caught);
        BZ.sfx.pop();
        BZ.fx.burst(e.clientX, e.clientY, { count: 14, force: true, colors: [s.color, '#fff', '#fbbf24'] });
      } else BZ.fx.burst(e.clientX, e.clientY, { count: 4, force: true, size: 3 });
    }
    stage.addEventListener('pointerdown', onPointer);

    function drawStars(dt, t) {
      sctx.clearRect(0, 0, sw, sh);
      nextStar -= dt;
      if (nextStar <= 0) {
        const cols = stops.map((c) => 'rgb(' + c.join(',') + ')');
        stars.push({ x: rand(30, sw - 30), y: -24, vy: rand(70, 170), size: rand(9, 17), color: cols[Math.floor(rand(0, 3))], ph: rand(0, 6) });
        nextStar = rand(0.25, 0.6);
      }
      stars = stars.filter((s) => s.y < sh + 30);
      for (const s of stars) {
        s.y += s.vy * dt;
        const u = Math.round(s.size / 3);
        const x = Math.round(s.x / u) * u, y = Math.round(s.y / u) * u;
        sctx.globalAlpha = 0.25 + 0.15 * Math.sin(t * 6 + s.ph);
        sctx.fillStyle = s.color;
        sctx.fillRect(x - u * 2, y - u * 2, u * 5, u * 5);
        sctx.globalAlpha = 1;
        sctx.fillStyle = '#fff';
        sctx.fillRect(x, y, u, u);
        sctx.fillStyle = s.color;
        sctx.fillRect(x - u, y, u, u); sctx.fillRect(x + u, y, u, u); sctx.fillRect(x, y - u, u, u); sctx.fillRect(x, y + u, u, u);
      }
    }

    function drawLogo(t) {
      lg.clearRect(0, 0, logo.width, logo.height);
      for (const c of cells) {
        if (t < c.at) continue;
        const k = Math.min(1, (t - c.at) * 4);
        lg.globalAlpha = k;
        lg.fillStyle = gradientAt(stops, ((c.x / 35) + t * 0.35) % 1 < 0.5 ? ((c.x / 35) + t * 0.35) % 1 * 2 : 2 - ((c.x / 35) + t * 0.35) % 1 * 2);
        const grow = (1 - k) * CELL * 0.4;
        lg.fillRect(c.x * CELL + grow, c.y * CELL + grow, CELL - 1 - grow * 2, CELL - 1 - grow * 2);
      }
      lg.globalAlpha = 1;
    }

    let last = performance.now();
    function frame(now) {
      if (finished) return;
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const elapsed = now - started;
      const timeP = Math.min(1, elapsed / minMs);
      const target = Math.min(real, Math.min(1, timeP + boost));
      shown += (target - shown) * 0.16;
      if (target - shown < 0.002) shown = target;

      const lit = Math.floor(shown * BLOCKS + 1e-6);
      blocks.forEach((b, i) => {
        const on = i < lit;
        if (on && !b.classList.contains('on')) { b.classList.add('on', 'pop'); setTimeout(() => b.classList.remove('pop'), 220); }
        else if (!on && b.classList.contains('on')) b.classList.remove('on');
      });
      const pct = Math.round(shown * 100);
      pctEl.textContent = pct + '%';
      bar.setAttribute('aria-valuenow', String(pct));
      runner.style.left = (shown * 100) + '%';
      if (Math.floor(now / 140) !== flame) { flame = Math.floor(now / 140); drawRocket(rocket, flame % 2 === 0); }

      drawLogo(elapsed / 1000);
      drawStars(dt, elapsed / 1000);

      if (allDone && shown >= 0.999 && timeP + boost >= 1) finish();
    }

    let resolver;
    function finish() {
      if (finished) return;
      finished = true;
      cancelAnimationFrame(raf);
      stage.removeEventListener('pointerdown', onPointer);
      window.removeEventListener('resize', sizeStage);
      statusEl.textContent = 'Siap meluncur!';
      pctEl.textContent = '100%';
      blocks.forEach((b) => b.classList.add('on'));
      BZ.sfx.win();
      BZ.fx.burst(window.innerWidth / 2, window.innerHeight / 2, { count: 40, speed: 560, force: true });
      setTimeout(() => resolver({ ok: true, stars: caught }), 520);
    }

    function showError(message) {
      return new Promise((res) => {
        errText.textContent = message;
        errBox.hidden = false;
        BZ.sfx.error();
        retryBtn.onclick = () => { errBox.hidden = true; res(); };
      });
    }

    async function exec() {
      let doneW = 0;
      const total = tasks.reduce((a, t) => a + t.weight, 0);
      for (const t of tasks) {
        for (;;) {
          statusEl.textContent = t.label;
          try { await t.run(); break; }
          catch (e) {
            if (e && e.status === 401) { cancelAnimationFrame(raf); finished = true; return { auth: true }; }
            await showError((e && e.message) || 'Terjadi kesalahan.');
          }
        }
        doneW += t.weight;
        real = doneW / total;
      }
      allDone = true;
      return null;
    }

    return new Promise((resolve) => {
      resolver = resolve;
      raf = requestAnimationFrame(frame);
      exec().then((r) => { if (r && r.auth) resolve({ ok: false, auth: true }); });
    });
  }

  BZ.loader = { run };
})();
