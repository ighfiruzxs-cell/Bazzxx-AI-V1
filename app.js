/* ==========================================================================
   BAZZXX AI — app.js : boot, login → loading → halaman utama, pengaturan, kuota
   ========================================================================== */
(function () {
  'use strict';
  const BZ = (window.BZ = window.BZ || {});
  const { $, $$, el, icon } = BZ;

  const DEFAULTS = { theme: 'fantasy', model: 'nano', style: 'santai', nickname: '', sound: true, fx: true, motion: true, shuffle: false, repeat: false, volume: 70, track: 0 };
  const FALLBACK_MODELS = [
    { id: 'nano', name: 'Nano 1.0', engine: 'Flint 1.1', tagline: 'Cepat & ringan' },
    { id: 'aqua', name: 'Aqua 2.4', engine: 'NVIDIA Nemotron 3 Ultra', tagline: 'Seimbang & bernalar' },
    { id: 'extreme', name: 'Extreme 4.7', engine: 'NVIDIA Nemotron 3.5 Super VL', tagline: 'Paling kuat + gambar' },
  ];
  const A = { user: null, settings: Object.assign({}, DEFAULTS), quota: null, quotaAt: 0, health: null, models: FALLBACK_MODELS, chats: [], resume: null, booted: false, mainReady: false };

  /* ------------------------------ Layar ------------------------------ */
  function showScreen(id) {
    $$('.screen').forEach((s) => s.classList.toggle('is-active', s.id === id));
    BZ.emit('screen', id);
  }

  /* ------------------------------ Tema & pengaturan ------------------------------ */
  function applyTheme(name, instant) {
    if (!['fantasy', 'void', 'sky'].includes(name)) name = 'fantasy';
    document.documentElement.dataset.theme = name;
    BZ.bg.setTheme(name, !!instant);
    BZ.store.set('theme', name);
    $$('.pick-card[data-theme]').forEach((c) => c.classList.toggle('is-active', c.dataset.theme === name));
    $$('.theme-orb').forEach((o) => o.classList.toggle('is-active', o.dataset.theme === name));
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = name === 'sky' ? '#4aa8ff' : name === 'void' ? '#000000' : '#1b1240';
  }

  const modelOf = (id) => A.models.find((m) => m.id === id) || A.models[0];
  function renderModel() {
    const m = modelOf(A.settings.model);
    $('#model-chip-name').textContent = m.name;
    $$('.pick-card[data-model]').forEach((c) => c.classList.toggle('is-active', c.dataset.model === A.settings.model));
  }

  const flushSettings = BZ.debounce(() => {
    if (!BZ.api.token) return;
    const s = A.settings;
    BZ.api.saveSettings({ theme: s.theme, model: s.model, style: s.style, nickname: s.nickname, sound: s.sound, fx: s.fx, motion: s.motion, shuffle: s.shuffle, repeat: s.repeat, volume: s.volume, track: s.track }).catch(() => null);
  }, 700);

  function setSetting(k, v, quiet) {
    A.settings[k] = v;
    switch (k) {
      case 'theme': applyTheme(v); break;
      case 'model': renderModel(); if (!quiet) BZ.toast('Model: ' + modelOf(v).name + ' · ' + modelOf(v).engine); break;
      case 'style': $$('#set-style .chip').forEach((c) => c.classList.toggle('is-active', c.dataset.style === v)); break;
      case 'nickname': heroTitle(); break;
      case 'sound': BZ.sfx.set(v); break;
      case 'fx': BZ.fx.set(v); break;
      case 'motion': BZ.bg.setMotion(v); break;
      default: break;
    }
    flushSettings();
  }

  function applySettings(s) {
    A.settings = Object.assign({}, DEFAULTS, s || {});
    BZ.sfx.set(A.settings.sound);
    BZ.fx.set(A.settings.fx);
    BZ.bg.setMotion(A.settings.motion);
    applyTheme(A.settings.theme, true);
    renderModel();
    $$('#set-style .chip').forEach((c) => c.classList.toggle('is-active', c.dataset.style === A.settings.style));
    $('#tg-fx').checked = A.settings.fx; $('#tg-motion').checked = A.settings.motion; $('#tg-sound').checked = A.settings.sound;
    $('#set-nickname').value = A.settings.nickname || '';
    heroTitle();
  }

  function heroTitle() {
    const n = A.settings.nickname || (A.user && A.user.username) || 'Pengguna';
    $('#hero-title').textContent = 'Halo, ' + n + '!';
    const name = (A.user && A.user.username) || 'pengguna';
    $('#user-name').textContent = name;
    $('#user-avatar').textContent = name.slice(0, 1).toUpperCase();
  }

  /* ------------------------------ Kuota ------------------------------ */
  function setQuota(q) {
    if (!q) return;
    A.quota = q; A.quotaAt = Date.now();
    const badge = $('#quota-badge');
    const had = badge.dataset.rem;
    if (q.unlimited) { $('#quota-text').textContent = 'No limit'; $('#quota-fill').style.width = '100%'; badge.classList.remove('low', 'empty'); badge.dataset.rem = 'inf'; }
    else {
      $('#quota-text').textContent = 'Limited: ' + q.remaining;
      $('#quota-fill').style.width = Math.max(0, Math.min(100, (q.remaining / Math.max(1, q.limit)) * 100)) + '%';
      badge.classList.toggle('low', q.remaining > 0 && q.remaining <= 3);
      badge.classList.toggle('empty', q.remaining <= 0);
      badge.dataset.rem = String(q.remaining);
    }
    if (had !== undefined && had !== badge.dataset.rem) { badge.classList.remove('bump'); void badge.offsetWidth; badge.classList.add('bump'); }
  }
  const resetLeft = () => (A.quota ? Math.max(0, A.quota.resetIn - Math.floor((Date.now() - A.quotaAt) / 1000)) : 0);
  async function refreshQuota() { try { const d = await BZ.api.me(); setQuota(d.quota); } catch (_) { /* abaikan */ } }
  setInterval(() => { if (A.quota && !A.quota.unlimited && resetLeft() <= 0 && BZ.api.token) refreshQuota(); }, 30000);

  /* ------------------------------ Riwayat chat ------------------------------ */
  async function loadChatList() {
    try { A.chats = (await BZ.api.listChats()).chats || []; } catch (e) { if (e.status === 401) throw e; A.chats = []; }
    renderChatList();
  }

  function renderChatList() {
    const box = $('#chat-list');
    const q = $('#chat-search').value.trim().toLowerCase();
    const list = A.chats.filter((c) => !q || String(c.title).toLowerCase().includes(q));
    box.innerHTML = '';
    if (!list.length) { box.append(el('div', { class: 'chat-empty', text: q ? 'Tidak ada chat yang cocok.' : 'Belum ada riwayat. Mulai ngobrol dulu ✦' })); return; }
    let group = '';
    list.forEach((c) => {
      const g = BZ.dayGroup(c.updated);
      if (g !== group) { group = g; box.append(el('div', { class: 'chat-group', text: g.toUpperCase() })); }
      const item = el('div', { class: 'chat-item' + (c.id === BZ.chat.id() ? ' is-active' : ''), role: 'button', tabindex: '0', data: { id: c.id } },
        el('span', { class: 'chat-title' }, c.title || 'Chat', el('small', { class: 'chat-meta', text: (c.count || 0) + ' pesan · ' + BZ.fmtClock(c.updated) })),
        el('button', { type: 'button', class: 'chat-del', title: 'Hapus chat', 'aria-label': 'Hapus chat', html: icon('trash', 'sm') }));
      const open = async () => {
        try { await BZ.chat.loadChat(c.id); renderChatList(); if (window.innerWidth <= 900) toggleSidebar(false); } catch (e) { BZ.toast(e.message, 'error'); }
      };
      item.addEventListener('click', (e) => {
        if (e.target.closest('.chat-del')) { e.stopPropagation(); deleteChat(c); } else open();
      });
      item.addEventListener('keydown', (e) => { if (e.key === 'Enter') open(); });
      box.append(item);
    });
  }

  async function deleteChat(c) {
    if (!(await BZ.confirm({ title: 'Hapus chat ini?', text: '"' + (c.title || 'Chat') + '" akan dihapus permanen.', ok: 'Hapus' }))) return;
    try {
      await BZ.api.deleteChat(c.id);
      A.chats = A.chats.filter((x) => x.id !== c.id);
      if (BZ.chat.id() === c.id) BZ.chat.newChat();
      renderChatList();
      BZ.toast('Chat dihapus');
    } catch (e) { BZ.toast(e.message, 'error'); }
  }

  function toggleSidebar(force) {
    const st = $('#stage');
    const open = typeof force === 'boolean' ? force : !st.classList.contains('sidebar-open');
    st.classList.toggle('sidebar-open', open);
    BZ.store.set('sidebar', open);
  }

  /* ------------------------------ Pop-up model ------------------------------ */
  function renderModelPop() {
    const pop = $('#model-pop');
    pop.innerHTML = '';
    A.models.forEach((m) => {
      pop.append(el('button', { type: 'button', role: 'menuitem', class: 'pop-item' + (m.id === A.settings.model ? ' is-active' : ''), html: '<b>' + BZ.esc(m.name) + '</b><small>' + BZ.esc(m.engine) + ' — ' + BZ.esc(m.tagline || '') + '</small>',
        on: { click: () => { setSetting('model', m.id); pop.hidden = true; BZ.sfx.click(); } } }));
    });
  }
  function toggleModelPop() {
    const pop = $('#model-pop');
    if (!pop.hidden) { pop.hidden = true; return; }
    renderModelPop();
    const r = $('#btn-model-chip').getBoundingClientRect();
    pop.style.top = (r.bottom + 8) + 'px';
    pop.style.left = Math.max(8, Math.min(window.innerWidth - pop.offsetWidth - 8, r.left + r.width / 2 - 160)) + 'px';
    pop.style.transform = 'none';
    pop.hidden = false;
    pop.style.left = Math.max(8, Math.min(window.innerWidth - pop.offsetWidth - 8, r.left + r.width / 2 - pop.offsetWidth / 2)) + 'px';
    BZ.sfx.click();
  }

  /* ------------------------------ Modal Info ------------------------------ */
  async function fillInfo() {
    const set = (id, v, cls) => { const n = $('#' + id); n.textContent = v; n.className = cls || ''; };
    set('inf-backend', 'memeriksa…');
    try {
      const h = await BZ.api.health();
      A.health = h;
      set('inf-backend', 'Online ✓', 'ok');
      set('inf-uptime', BZ.fmtLong(h.uptime));
      set('inf-node', h.node);
      set('inf-limit', h.limit <= 0 ? 'Tanpa batas' : h.limit + ' pesan/hari');
      set('inf-version', 'v' + h.version);
      set('inf-reset', h.limit <= 0 ? '—' : 'dalam ' + BZ.fmtLong(resetLeft()));
    } catch (e) {
      set('inf-backend', 'Offline ✗', 'bad');
      ['inf-uptime', 'inf-node', 'inf-limit', 'inf-reset', 'inf-version'].forEach((id) => set(id, '-'));
    }
  }

  /* ------------------------------ Pengaturan modal ------------------------------ */
  function switchTab(tab) {
    $$('#modal-settings .tab').forEach((t) => t.classList.toggle('is-active', t.dataset.tab === tab));
    $$('#modal-settings .tab-panel').forEach((p) => p.classList.toggle('is-active', p.dataset.panel === tab));
    BZ.emit('settings:tab', tab);
  }

  function exportChat() {
    const msgs = BZ.chat.state.messages;
    if (!msgs.length) { BZ.toast('Belum ada percakapan untuk diekspor.'); return; }
    const md = '# Percakapan BAZZXX AI\n\n' + msgs.map((m) => '**' + (m.role === 'user' ? (A.user ? A.user.username : 'Kamu') : 'BAZZXX') + '** · ' + new Date(m.ts).toLocaleString('id-ID') + '\n\n' + (m.content || (m.image ? '[gambar]' : '')) + (m.image && m.kind === 'image' ? '\n\n![gambar](' + location.origin + m.image + ')' : '')).join('\n\n---\n\n') + '\n';
    BZ.download('chat-bazzxx-' + new Date().toISOString().slice(0, 10) + '.md', md, 'text/markdown;charset=utf-8');
    BZ.toast('Chat diekspor');
  }

  function wireMain() {
    // Tab pengaturan
    $$('#modal-settings .tab').forEach((t) => t.addEventListener('click', () => { switchTab(t.dataset.tab); BZ.sfx.click(); }));
    $$('.pick-card[data-theme]').forEach((c) => c.addEventListener('click', () => { setSetting('theme', c.dataset.theme); BZ.sfx.pop(); BZ.bg.pulse(); }));
    $$('.pick-card[data-model]').forEach((c) => c.addEventListener('click', () => { setSetting('model', c.dataset.model); BZ.sfx.pop(); }));
    $$('#set-style .chip').forEach((c) => c.addEventListener('click', () => { setSetting('style', c.dataset.style); BZ.sfx.click(); }));
    $('#tg-fx').addEventListener('change', (e) => setSetting('fx', e.target.checked));
    $('#tg-motion').addEventListener('change', (e) => setSetting('motion', e.target.checked));
    $('#tg-sound').addEventListener('change', (e) => { setSetting('sound', e.target.checked); BZ.sfx.click(); });
    $('#set-nickname').addEventListener('input', (e) => setSetting('nickname', e.target.value.slice(0, 24)));
    $('#btn-export-all').addEventListener('click', exportChat);
    $('#btn-clear-all').addEventListener('click', async () => {
      if (!(await BZ.confirm({ title: 'Hapus semua riwayat?', text: 'Semua chat milikmu akan dihapus permanen dan tidak bisa dikembalikan.', ok: 'Hapus semua' }))) return;
      try { await BZ.api.deleteAllChats(); A.chats = []; BZ.chat.newChat(); renderChatList(); BZ.toast('Semua riwayat dihapus'); } catch (e) { BZ.toast(e.message, 'error'); }
    });

    // Topbar
    $('#btn-settings').addEventListener('click', () => { BZ.modals.open('modal-settings'); BZ.sfx.click(); });
    $('#btn-info').addEventListener('click', () => { BZ.modals.open('modal-info'); BZ.sfx.click(); fillInfo(); });
    $('#btn-history').addEventListener('click', () => { toggleSidebar(); BZ.sfx.click(); });
    $('#btn-close-sidebar').addEventListener('click', () => toggleSidebar(false));
    $('#sidebar-scrim').addEventListener('click', () => toggleSidebar(false));
    $('#btn-model-chip').addEventListener('click', (e) => { e.stopPropagation(); toggleModelPop(); });
    document.addEventListener('click', (e) => { if (!e.target.closest('#model-pop,#btn-model-chip')) $('#model-pop').hidden = true; });
    $('#quota-badge').addEventListener('click', () => {
      const q = A.quota;
      if (!q) return;
      BZ.toast(q.unlimited ? 'Kuota tanpa batas ✦' : 'Sisa ' + q.remaining + ' dari ' + q.limit + ' pesan · reset dalam ' + BZ.fmtLong(resetLeft()), '', 3600);
    });
    BZ.on('open-music', () => { BZ.modals.open('modal-settings'); switchTab('music'); });

    // Sidebar
    $('#btn-new-chat').addEventListener('click', () => { BZ.chat.newChat(); renderChatList(); BZ.sfx.pop(); if (window.innerWidth <= 900) toggleSidebar(false); $('#prompt').focus(); });
    $('#chat-search').addEventListener('input', renderChatList);
    $('#btn-logout').addEventListener('click', async () => {
      if (!(await BZ.confirm({ title: 'Keluar dari BAZZXX?', text: 'Kamu bisa masuk lagi kapan saja dengan username dan password yang sama.', ok: 'Keluar' }))) return;
      BZ.chat.save.flush && BZ.chat.save.flush();
      await BZ.api.logout();
      BZ.api.setToken(null);
      location.reload();
    });

    // Brand: easter egg bintang
    let taps = 0, tapTimer = 0;
    $('#brand').addEventListener('click', (e) => {
      const r = e.currentTarget.getBoundingClientRect();
      BZ.fx.burst(r.left + r.width / 2, r.top + r.height / 2, { count: 22, force: true });
      BZ.sfx.pop(); BZ.bg.pulse();
      taps++; clearTimeout(tapTimer); tapTimer = setTimeout(() => { taps = 0; }, 1400);
      if (taps >= 5) { taps = 0; BZ.fx.confetti(); BZ.sfx.win(); BZ.toast('✦ Kamu menemukan bintang rahasia BAZZXX!', 'ok', 3600); }
    });

    // Efek jejak kursor & klik ripple
    window.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' && $('#screen-main').classList.contains('is-active')) BZ.fx.trail(e.clientX, e.clientY); }, { passive: true });
    document.addEventListener('pointerdown', (e) => {
      const b = e.target.closest('.btn-primary,.btn-ghost,.btn-new,.send-btn,.plus-btn,.suggest');
      if (b) BZ.ripple(b, e);
    });
  }

  /* ------------------------------ Pintasan keyboard ------------------------------ */
  function wireKeys() {
    document.addEventListener('keydown', (e) => {
      const main = $('#screen-main').classList.contains('is-active');
      if (!main) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); BZ.chat.newChat(); renderChatList(); $('#prompt').focus(); }
      else if (mod && e.key === '/') { e.preventDefault(); $('#prompt').focus(); }
      else if (mod && e.key === ',') { e.preventDefault(); BZ.modals.open('modal-settings'); }
      else if (e.key === 'Escape') {
        if (!$('#model-pop').hidden) { $('#model-pop').hidden = true; return; }
        if (BZ.modals.closeTop()) return;
        if (!$('#lightbox').hidden) return;
        if (BZ.canvas.state.full) return; // ditangani canvas.js
        if ($('#plus-menu').classList.contains('open')) { $('#btn-plus').click(); return; }
        if (window.innerWidth <= 900 && $('#stage').classList.contains('sidebar-open')) { toggleSidebar(false); return; }
        if (BZ.canvas.isOpen()) BZ.canvas.close();
      }
    }, true);
  }

  /* ------------------------------ Main UI (sekali) ------------------------------ */
  function initMain() {
    if (A.mainReady) return;
    A.mainReady = true;
    BZ.music.onChange = (m) => { Object.assign(A.settings, { volume: m.volume, shuffle: m.shuffle, repeat: m.repeat, track: m.track }); flushSettings(); };
    BZ.music.init(A.settings);
    BZ.chat.init({
      settings: () => A.settings,
      user: () => (A.user ? A.user.username : 'U'),
      quota: () => A.quota,
      onQuota: setQuota,
      refreshQuota,
      modelName: (id) => modelOf(id).name,
      onSaved: (r) => {
        const n = BZ.chat.state.messages.length;
        const ex = A.chats.find((c) => c.id === r.id);
        if (ex) Object.assign(ex, { title: r.title, updated: r.updated, count: n });
        else A.chats.unshift({ id: r.id, title: r.title, updated: r.updated, created: Date.now(), count: n });
        A.chats.sort((a, b) => b.updated - a.updated);
        renderChatList();
      },
      onChatChanged: () => renderChatList(),
    });
    wireMain();
    wireKeys();
    toggleSidebar(BZ.store.get('sidebar', window.innerWidth > 900) && window.innerWidth > 900);
    window.addEventListener('beforeunload', () => { if (BZ.chat.save.flush) BZ.chat.save.flush(); });
  }

  /* ------------------------------ Login ------------------------------ */
  function setLoginError(msg) { $('#login-error').textContent = msg || ''; }

  function morphName(name) {
    const n = $('#welcome-name');
    const next = name.trim() || 'Pengguna';
    if (n.textContent === next) return;
    n.textContent = next;
    n.classList.remove('pop'); void n.offsetWidth; n.classList.add('pop');
  }

  async function checkBackend() {
    try {
      const h = await BZ.api.health();
      A.health = h;
      if (h.models && h.models.length) A.models = h.models;
      if (h.customSky) BZ.bg.setSkyImage('/img/' + h.customSky);
      if ($('#login-error').dataset.kind === 'offline') { setLoginError(''); $('#login-error').dataset.kind = ''; }
      return true;
    } catch (e) {
      setLoginError('Backend belum menyala. Jalankan "node server.js" di folder bazzxx, lalu muat ulang halaman.');
      $('#login-error').dataset.kind = 'offline';
      return false;
    }
  }

  async function tryResume() {
    if (!BZ.api.token) return;
    try {
      const d = await BZ.api.me();
      A.resume = d;
      $('#inp-user').value = d.user.username;
      $('#inp-pass').placeholder = 'Sesi tersimpan — langsung tekan start';
      morphName(d.user.username);
    } catch (_) { BZ.api.setToken(null); }
  }

  async function onLogin(e) {
    e.preventDefault();
    const btn = $('#btn-start'), form = $('#login-form');
    const username = $('#inp-user').value.trim(), password = $('#inp-pass').value;
    setLoginError('');
    const fail = (m) => { setLoginError(m); form.classList.remove('shake'); void form.offsetWidth; form.classList.add('shake'); BZ.sfx.error(); };
    if (!A.health && !(await checkBackend())) { fail($('#login-error').textContent); return; }
    if (A.resume && !password && username.toLowerCase() === A.resume.user.username.toLowerCase()) {
      A.user = A.resume.user; A.quota = null;
      return enterLoading(A.resume.settings, A.resume.quota);
    }
    if (!/^[A-Za-z0-9_.-]{3,20}$/.test(username)) return fail('Username 3–20 karakter: huruf, angka, titik, strip, atau garis bawah.');
    if (password.length < 4) return fail('Password minimal 4 karakter.');
    btn.classList.add('is-busy'); btn.querySelector('.btn-start-label').textContent = 'menghubungkan';
    try {
      const d = await BZ.api.login(username, password);
      BZ.api.setToken(d.token);
      BZ.store.set('username', d.user.username);
      A.user = d.user;
      if (d.isNew) BZ.toast('Akun baru dibuat. Selamat datang, ' + d.user.username + '! ✦', 'ok', 3600);
      enterLoading(d.settings, d.quota);
    } catch (err) {
      fail(err.message);
    } finally {
      btn.classList.remove('is-busy'); btn.querySelector('.btn-start-label').textContent = 'start journey';
    }
  }

  async function enterLoading(settings, quota) {
    BZ.sfx.win();
    const r = $('#btn-start').getBoundingClientRect();
    BZ.fx.burst(r.left + r.width / 2, r.top + r.height / 2, { count: 30, force: true });
    A.settings = Object.assign({}, DEFAULTS, settings || {}, { theme: (settings && settings.theme) || BZ.store.get('theme', 'fantasy') });
    applyTheme(A.settings.theme, false);
    showScreen('screen-loading');
    const tasks = [
      { label: 'Menghubungi backend…', weight: 2, run: async () => { A.health = await BZ.api.health(); if (A.health.models) A.models = A.health.models; } },
      { label: 'Memeriksa sesi…', weight: 2, run: async () => { const d = await BZ.api.me(); A.user = d.user; A.settings = Object.assign({}, DEFAULTS, d.settings || {}); A.quota = d.quota; A.quotaAt = Date.now(); } },
      { label: 'Menyiapkan tema & suara…', weight: 2, run: async () => { initMainOnce(); applySettings(A.settings); setQuota(A.quota || quota); } },
      { label: 'Memuat riwayat chat…', weight: 3, run: loadChatList },
      { label: 'Menyalakan pemutar musik…', weight: 1, run: async () => { BZ.music.init && initMainOnce(); } },
    ];
    const res = await BZ.loader.run(tasks, { minMs: 3000 });
    if (res.auth) { BZ.toast('Sesi berakhir. Silakan masuk lagi.', 'error'); BZ.api.setToken(null); A.resume = null; showScreen('screen-login'); return; }
    showScreen('screen-main');
    BZ.chat.newChat(true);
    setTimeout(() => $('#prompt').focus(), 400);
    BZ.toast('Selamat datang, ' + (A.settings.nickname || A.user.username) + '! ✦', 'ok');
  }
  function initMainOnce() { if (!A.mainReady) initMain(); }

  function wireLogin() {
    const saved = BZ.store.get('username', '');
    if (saved) { $('#inp-user').value = saved; morphName(saved); }
    $('#inp-user').addEventListener('input', (e) => { morphName(e.target.value); if (A.resume && e.target.value.trim().toLowerCase() !== A.resume.user.username.toLowerCase()) { A.resume = null; $('#inp-pass').placeholder = 'Masukkan Password'; } });
    $('#btn-eye').addEventListener('click', () => {
      const p = $('#inp-pass'), show = p.type === 'password';
      p.type = show ? 'text' : 'password';
      $('#btn-eye').innerHTML = icon(show ? 'eyeoff' : 'eye');
      $('#btn-eye').setAttribute('aria-label', show ? 'Sembunyikan password' : 'Tampilkan password');
      BZ.sfx.click();
    });
    $('#login-form').addEventListener('submit', onLogin);
    $$('.theme-orb').forEach((o) => o.addEventListener('click', () => { applyTheme(o.dataset.theme); BZ.sfx.pop(); BZ.bg.pulse(); }));
    // Emblem mengikuti kursor
    const emb = $('#emblem');
    window.addEventListener('pointermove', (e) => {
      if (!$('#screen-login').classList.contains('is-active')) return;
      const x = (e.clientX / window.innerWidth - 0.5) * 2, y = (e.clientY / window.innerHeight - 0.5) * 2;
      emb.style.transform = 'translate(' + (x * 8).toFixed(1) + 'px,' + (y * 6).toFixed(1) + 'px) rotate(' + (x * 4).toFixed(1) + 'deg)';
    }, { passive: true });
    emb.addEventListener('click', (e) => { BZ.fx.burst(e.clientX, e.clientY, { count: 20, force: true }); BZ.sfx.pop(); BZ.bg.pulse(); });
    BZ.on('auth:expired', () => {
      if (!$('#screen-main').classList.contains('is-active')) return;
      BZ.toast('Sesi berakhir. Memuat ulang…', 'error');
      BZ.api.setToken(null);
      setTimeout(() => location.reload(), 1200);
    });
    window.addEventListener('online', checkBackend);
  }

  /* ------------------------------ Boot ------------------------------ */
  async function boot() {
    BZ.loadFonts();
    BZ.bg.init();
    applyTheme(BZ.store.get('theme', 'fantasy'), true);
    BZ.modals.stack.length = 0;
    wireLogin();
    const ok = await checkBackend();
    if (ok) await tryResume();
    if (!ok) { const t = setInterval(async () => { if (await checkBackend()) { clearInterval(t); tryResume(); } }, 4000); }
    A.booted = true;
    setTimeout(() => { if ($('#screen-login').classList.contains('is-active')) $(A.resume ? '#btn-start' : '#inp-user').focus(); }, 500);
  }

  BZ.app = { state: A, boot, showScreen, setSetting, setQuota };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
