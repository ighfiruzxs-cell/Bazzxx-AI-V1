/* ==========================================================================
   BAZZXX AI — music.js : pemutar musik YouTube (IFrame API)
   Dua slider bergagang "( )" sesuai sketsa: posisi lagu & volume.
   ========================================================================== */
(function () {
  'use strict';
  const BZ = (window.BZ = window.BZ || {});
  const { $, el, esc, clamp } = BZ;

  const TRACKS = [
    { id: 'qGbRhkJ6wSI', title: 'Goyang Nasi Padang' },
    { id: 'SpN3RkuawHw', title: 'Singkong dan Keju' },
    { id: 'UJR_jLWE5a0', title: 'Dinda' },
    { id: '27RkYBYDMrQ', title: 'Lelaki Cadangan' },
    { id: 'UrAW7SLhtuw', title: 'Bukan Cinta Biasa' },
    { id: '4igv7NyOud4', title: 'Jarang Pulang' },
    { id: 'PjjC_7iXw3I', title: 'Одного' },
  ];
  const thumb = (id) => 'https://i.ytimg.com/vi/' + id + '/mqdefault.jpg';
  const watch = (id) => 'https://youtu.be/' + id;

  const m = { idx: -1, playing: false, shuffle: false, repeat: 'off', volume: 70, fails: 0, dragging: false, visible: false, settingsOpen: false, tab: 'theme', thumbsLoaded: false };
  let player = null, playerPromise = null, apiPromise = null, ticker = 0, followRaf = 0, lastRect = '';
  let seekSl, volSl;

  /* ------------------------------ YouTube API ------------------------------ */
  function loadApi() {
    if (window.YT && window.YT.Player) return Promise.resolve();
    if (apiPromise) return apiPromise;
    apiPromise = new Promise((resolve, reject) => {
      const prev = window.onYouTubeIframeAPIReady;
      const timer = setTimeout(() => { apiPromise = null; reject(new Error('timeout')); }, 15000);
      window.onYouTubeIframeAPIReady = () => { clearTimeout(timer); if (prev) prev(); resolve(); };
      const s = el('script', { src: 'https://www.youtube.com/iframe_api', async: true });
      s.onerror = () => { clearTimeout(timer); apiPromise = null; reject(new Error('gagal memuat')); };
      document.head.append(s);
    });
    return apiPromise;
  }

  function ensurePlayer() {
    if (playerPromise) return playerPromise;
    playerPromise = loadApi().then(() => new Promise((resolve, reject) => {
      const first = TRACKS[m.idx >= 0 ? m.idx : 0].id;
      const timer = setTimeout(() => reject(new Error('player timeout')), 15000);
      player = new window.YT.Player('yt-player', {
        width: '100%', height: '100%', videoId: first,
        playerVars: { autoplay: 0, controls: 0, disablekb: 1, fs: 0, modestbranding: 1, playsinline: 1, rel: 0, iv_load_policy: 3, origin: location.origin },
        events: {
          onReady: () => { clearTimeout(timer); try { player.setVolume(m.volume); } catch (_) { /* abaikan */ } resolve(player); },
          onStateChange: onState,
          onError: onError,
        },
      });
    })).catch((e) => {
      playerPromise = null;
      const hint = $('.mp-slot-hint');
      if (hint) hint.textContent = 'YouTube tidak bisa dimuat. Periksa koneksi internet, lalu buka tab ini lagi.';
      throw e;
    });
    return playerPromise;
  }

  /* ------------------------------ Event pemutar ------------------------------ */
  function onState(e) {
    const S = window.YT.PlayerState;
    if (e.data === S.PLAYING) {
      m.playing = true; m.fails = 0;
      startTicker();
      try { $('#mp-dur').textContent = BZ.fmtDur(player.getDuration()); } catch (_) { /* abaikan */ }
    } else if (e.data === S.PAUSED) m.playing = false;
    else if (e.data === S.ENDED) {
      m.playing = false;
      if (m.repeat === 'one') { player.seekTo(0, true); player.playVideo(); } else next(true);
    }
    refreshUi();
  }

  function onError(e) {
    m.fails++;
    const t = TRACKS[m.idx];
    BZ.toast('"' + (t ? t.title : 'Lagu') + '" tidak bisa diputar di sini (kode ' + e.data + '). Bisa dibuka lewat YouTube.', 'error', 4200);
    if (m.fails < TRACKS.length) setTimeout(() => next(false), 1400);
    else { m.playing = false; refreshUi(); }
  }

  function startTicker() {
    clearInterval(ticker);
    ticker = setInterval(() => {
      if (!player || !player.getCurrentTime) return;
      try {
        const cur = player.getCurrentTime(), dur = player.getDuration();
        if (!m.dragging && dur > 0) { seekSl.set(cur / dur); $('#mp-cur').textContent = BZ.fmtDur(cur); }
        $('#mp-dur').textContent = BZ.fmtDur(dur);
      } catch (_) { /* abaikan */ }
      if (!m.playing) clearInterval(ticker);
    }, 400);
  }

  /* ------------------------------ Kontrol ------------------------------ */
  async function play(i) {
    i = (i + TRACKS.length) % TRACKS.length;
    m.idx = i;
    refreshUi();
    notify();
    try {
      const p = await ensurePlayer();
      p.loadVideoById(TRACKS[i].id);
      p.setVolume(m.volume);
    } catch (_) {
      BZ.toast('Pemutar YouTube belum bisa dimuat. Periksa internet, atau buka lagunya langsung di YouTube.', 'error', 4200);
    }
  }

  function toggle() {
    if (m.idx < 0) { play(m.resume || 0); return; }
    if (!player) { play(m.idx); return; }
    try { if (m.playing) player.pauseVideo(); else player.playVideo(); } catch (_) { play(m.idx); }
  }

  function next(auto) {
    let i;
    if (m.shuffle && TRACKS.length > 1) { do { i = Math.floor(Math.random() * TRACKS.length); } while (i === m.idx); }
    else {
      i = m.idx + 1;
      if (i >= TRACKS.length) {
        if (auto && m.repeat === 'off') { m.playing = false; refreshUi(); return; }
        i = 0;
      }
    }
    play(i);
  }

  function prev() {
    try { if (player && player.getCurrentTime() > 3) { player.seekTo(0, true); return; } } catch (_) { /* abaikan */ }
    play(m.idx <= 0 ? TRACKS.length - 1 : m.idx - 1);
  }

  function notify() { if (BZ.music.onChange) BZ.music.onChange({ volume: m.volume, shuffle: m.shuffle, repeat: m.repeat !== 'off', track: m.idx >= 0 ? m.idx : (m.resume || 0) }); }

  /* ------------------------------ Slider ------------------------------ */
  function slider(root, o) {
    const fill = $('.slider-fill', root), knob = $('.slider-knob', root);
    let val = 0;
    const set = (v) => { val = clamp(v, 0, 1); fill.style.width = val * 100 + '%'; knob.style.left = val * 100 + '%'; root.setAttribute('aria-valuenow', String(Math.round(val * 100))); };
    const at = (e) => { const r = root.getBoundingClientRect(); return clamp((e.clientX - r.left) / r.width, 0, 1); };
    root.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      root.setPointerCapture(e.pointerId);
      root.classList.add('drag');
      if (o.start) o.start();
      set(at(e)); o.input(val);
    });
    root.addEventListener('pointermove', (e) => { if (root.classList.contains('drag')) { set(at(e)); o.input(val); } });
    const end = () => { if (!root.classList.contains('drag')) return; root.classList.remove('drag'); if (o.commit) o.commit(val); };
    root.addEventListener('pointerup', end);
    root.addEventListener('pointercancel', end);
    root.addEventListener('keydown', (e) => {
      const d = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 0.05 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -0.05 : 0;
      if (!d) return;
      e.preventDefault();
      set(val + d); o.input(val);
      if (o.commit) o.commit(val);
    });
    return { set, get: () => val };
  }

  /* ------------------------------ UI ------------------------------ */
  function renderPlaylist() {
    const box = $('#playlist');
    box.innerHTML = '';
    TRACKS.forEach((t, i) => {
      const row = el('div', { class: 'track', role: 'button', tabindex: '0', data: { i: String(i) } },
        el('img', { alt: '', loading: 'lazy', 'data-src': thumb(t.id) }),
        el('div', { class: 'track-info' }, el('b', { text: t.title }), el('small', { text: String(i + 1).padStart(2, '0') })),
        el('span', { class: 'eq paused', 'aria-hidden': 'true' }, el('i'), el('i'), el('i')));
      row.addEventListener('click', () => { if (i === m.idx && player) toggle(); else play(i); });
      row.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); row.click(); } });
      box.append(row);
    });
  }

  function loadThumbs() {
    if (m.thumbsLoaded) return;
    m.thumbsLoaded = true;
    document.querySelectorAll('#playlist img[data-src]').forEach((img) => { img.src = img.dataset.src; img.removeAttribute('data-src'); });
  }

  function refreshUi() {
    const t = m.idx >= 0 ? TRACKS[m.idx] : null;
    $('#mp-title').textContent = t ? t.title : 'Pilih lagu di bawah';
    $('#mp-sub').textContent = t ? (m.playing ? 'Sedang diputar' : 'Dijeda') : 'Diputar langsung dari YouTube';
    const open = $('#mp-open');
    open.hidden = !t;
    if (t) open.href = watch(t.id);
    const pb = $('#mp-play');
    pb.innerHTML = BZ.icon(m.playing ? 'pause' : 'play');
    $('#mp-shuffle').classList.toggle('is-on', m.shuffle);
    $('#mp-repeat').classList.toggle('is-on', m.repeat !== 'off');
    $('#mp-repeat').title = m.repeat === 'one' ? 'Ulangi satu lagu' : m.repeat === 'all' ? 'Ulangi semua' : 'Ulangi';
    document.querySelectorAll('#playlist .track').forEach((row, i) => {
      row.classList.toggle('is-active', i === m.idx);
      row.querySelector('.eq').classList.toggle('paused', !(i === m.idx && m.playing));
    });
    const pill = $('#np-pill');
    pill.hidden = !t;
    if (t) { $('#np-title').textContent = t.title; pill.querySelector('.eq').classList.toggle('paused', !m.playing); }
    if ('mediaSession' in navigator && t) {
      try {
        navigator.mediaSession.metadata = new MediaMetadata({ title: t.title, artist: 'BAZZXX Radio', artwork: [{ src: thumb(t.id), sizes: '320x180', type: 'image/jpeg' }] });
        navigator.mediaSession.playbackState = m.playing ? 'playing' : 'paused';
      } catch (_) { /* abaikan */ }
    }
  }

  /* Pemutar diparkir di luar layar saat tidak terlihat, dan dipasang tepat di atas "slot" saat tab Musik dibuka. */
  function place() {
    const holder = $('#yt-holder'), slot = $('#mp-slot');
    const r = slot.getBoundingClientRect();
    const key = [r.left, r.top, r.width, r.height].map(Math.round).join(',');
    if (key === lastRect && !holder.classList.contains('parked')) return;
    lastRect = key;
    holder.classList.remove('parked');
    Object.assign(holder.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
  }
  function park() {
    const holder = $('#yt-holder');
    holder.classList.add('parked');
    holder.style.left = holder.style.top = holder.style.width = holder.style.height = '';
    lastRect = '';
  }
  function follow() {
    if (!m.visible) { followRaf = 0; return; }
    place();
    followRaf = requestAnimationFrame(follow);
  }
  function syncVisible() {
    const v = m.settingsOpen && m.tab === 'music';
    if (v === m.visible) return;
    m.visible = v;
    if (v) { loadThumbs(); ensurePlayer().catch(() => null); follow(); }
    else { cancelAnimationFrame(followRaf); park(); }
  }

  /* ------------------------------ Publik ------------------------------ */
  function init(s) {
    s = s || {};
    m.volume = clamp(Number.isFinite(s.volume) ? s.volume : 70, 0, 100);
    m.shuffle = !!s.shuffle;
    m.repeat = s.repeat ? 'all' : 'off';
    m.idx = -1; // belum ada lagu yang diputar; simpan lagu terakhir untuk tombol putar
    m.resume = Number.isInteger(s.track) && s.track >= 0 && s.track < TRACKS.length ? s.track : 0;
    renderPlaylist();

    seekSl = slider($('#sl-seek'), {
      start: () => { m.dragging = true; },
      input: (v) => { try { $('#mp-cur').textContent = BZ.fmtDur(v * (player ? player.getDuration() : 0)); } catch (_) { /* abaikan */ } },
      commit: (v) => { m.dragging = false; try { if (player) player.seekTo(v * player.getDuration(), true); } catch (_) { /* abaikan */ } },
    });
    volSl = slider($('#sl-vol'), {
      input: (v) => { m.volume = Math.round(v * 100); $('#mp-vol-text').textContent = m.volume + '%'; try { if (player) player.setVolume(m.volume); } catch (_) { /* abaikan */ } },
      commit: () => notify(),
    });
    volSl.set(m.volume / 100);
    $('#mp-vol-text').textContent = m.volume + '%';

    $('#mp-play').addEventListener('click', toggle);
    $('#mp-next').addEventListener('click', () => next(false));
    $('#mp-prev').addEventListener('click', prev);
    $('#mp-shuffle').addEventListener('click', () => { m.shuffle = !m.shuffle; refreshUi(); notify(); BZ.toast(m.shuffle ? 'Acak: nyala' : 'Acak: mati'); });
    $('#mp-repeat').addEventListener('click', () => {
      m.repeat = m.repeat === 'off' ? 'all' : m.repeat === 'all' ? 'one' : 'off';
      refreshUi(); notify();
      BZ.toast(m.repeat === 'off' ? 'Ulangi: mati' : m.repeat === 'all' ? 'Ulangi semua lagu' : 'Ulangi satu lagu');
    });
    $('#np-pill').addEventListener('click', () => BZ.emit('open-music'));

    if ('mediaSession' in navigator) {
      try {
        navigator.mediaSession.setActionHandler('play', toggle);
        navigator.mediaSession.setActionHandler('pause', toggle);
        navigator.mediaSession.setActionHandler('nexttrack', () => next(false));
        navigator.mediaSession.setActionHandler('previoustrack', prev);
      } catch (_) { /* tidak didukung */ }
    }
    BZ.on('modal:open', (id) => { if (id === 'modal-settings') { m.settingsOpen = true; syncVisible(); } });
    BZ.on('modal:close', (id) => { if (id === 'modal-settings') { m.settingsOpen = false; syncVisible(); } });
    BZ.on('settings:tab', (tab) => { m.tab = tab; syncVisible(); });
    refreshUi();
  }

  BZ.music = { init, play, toggle, next, prev, tracks: TRACKS, state: m, onChange: null };
})();
