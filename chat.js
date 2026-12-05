/* ==========================================================================
   BAZZXX AI — chat.js : tampilan percakapan, alat (+), dan alur kirim pesan
   ========================================================================== */
(function () {
  'use strict';
  const BZ = (window.BZ = window.BZ || {});
  const { $, el, icon, esc } = BZ;

  const GENRES = { fantasi: 'Fantasi', petualangan: 'Petualangan', horor: 'Horor', romantis: 'Romantis', misteri: 'Misteri', scifi: 'Sci-Fi', komedi: 'Komedi', dongeng: 'Dongeng' };
  const LENGTHS = { pendek: 'Pendek', sedang: 'Sedang', panjang: 'Panjang' };
  const ASPECTS = { '1:1': 'Persegi 1:1', '16:9': 'Lebar 16:9', '9:16': 'Tegak 9:16', '4:3': 'Klasik 4:3' };
  const STYLES = { bebas: 'Bebas', realistis: 'Realistis', anime: 'Anime', pixel: 'Pixel art', lukis: 'Lukisan', '3d': '3D', neon: 'Neon', fantasi: 'Fantasi' };
  const TOOLS = {
    image: { name: 'Buat Gambar', ico: 'image', ph: 'Deskripsikan gambar yang kamu mau…' },
    story: { name: 'Buat Cerita', ico: 'book', ph: 'Tulis ide ceritamu (kosongkan untuk kejutan)…' },
    search: { name: 'Deep Searching', ico: 'search', ph: 'Apa yang ingin diriset secara mendalam?' },
    canvas: { name: 'Canvas', ico: 'canvas', ph: 'Apa yang ingin dibuat di canvas?' },
  };
  const SUGGESTIONS = [
    { emo: '💬', text: 'Jelaskan lubang hitam seperti aku berumur 10 tahun' },
    { emo: '🎨', text: 'Kucing astronot minum kopi di bulan', tool: 'image', style: 'pixel' },
    { emo: '📖', text: 'Petualangan robot kecil yang mencari bintang jatuh', tool: 'story', genre: 'petualangan' },
    { emo: '🔎', text: 'Perkembangan terbaru energi surya di Indonesia', tool: 'search' },
    { emo: '🧩', text: 'Buat game tebak angka seru dengan efek pixel', tool: 'canvas', canvas: 'code' },
    { emo: '🗺️', text: 'Mind map belajar JavaScript dari nol', tool: 'canvas', canvas: 'mindmap' },
  ];

  const C = { id: null, created: 0, messages: [], busy: false, abort: null, tool: null, attach: null, live: null, rec: null, speaking: null };
  let opt = {}, promptEl, messagesEl, panelEl;
  const rafs = new Set();

  /* ------------------------------ Util ------------------------------ */
  const nearBottom = () => messagesEl.scrollHeight - messagesEl.scrollTop - messagesEl.clientHeight < 140;
  function scrollDown(force) {
    if (!force && !nearBottom()) { $('#btn-scroll-down').classList.add('show'); return; }
    messagesEl.scrollTop = messagesEl.scrollHeight;
    $('#btn-scroll-down').classList.remove('show');
  }
  const nowId = () => 'm' + BZ.uid();
  const parseLabel = (m) => String((m && m.label) || '').split('|');
  const setBusy = (b) => {
    C.busy = b;
    $('#btn-send').hidden = b;
    $('#btn-stop').hidden = !b;
    $('#composer').classList.toggle('is-busy', b);
  };

  function inferCanvasType(t) {
    t = String(t).toLowerCase();
    if (/mind ?map|peta pikiran|peta konsep/.test(t)) return 'mindmap';
    if (/kuis|quiz|soal pilihan|latihan soal/.test(t)) return 'quiz';
    if (/checklist|to-?do|daftar tugas|rencana|jadwal/.test(t)) return 'checklist';
    if (/tabel|table|spreadsheet|rekap/.test(t)) return 'table';
    if (/kode|code|program|script|web|html|game|aplikasi|fungsi|css|javascript|python|website|halaman/.test(t)) return 'code';
    return null;
  }

  function pickCanvasType(text, tool) {
    if (tool.explicit && tool.canvasType) return tool.canvasType;
    const has = BZ.canvas.hasContent();
    const create = /\b(buat|bikin|buatkan|bikinkan|tulis|tuliskan|susun|rancang|create|make|generate)\b/i.test(text);
    if (has && !create) return BZ.canvas.getType();
    return inferCanvasType(text) || (has ? BZ.canvas.getType() : 'doc');
  }

  /* ------------------------------ Render pesan ------------------------------ */
  function modelLabel(m) {
    const name = m.model && opt.modelName ? opt.modelName(m.model) : '';
    return [name, m.engine ? m.engine.replace(/:free$/, '') : '', BZ.fmtClock(m.ts)].filter(Boolean).join(' · ');
  }

  function toolButton(title, ico, fn) {
    return el('button', { type: 'button', class: 'mini', title, 'aria-label': title, html: icon(ico), on: { click: (e) => fn(e.currentTarget) } });
  }

  function buildSources(list) {
    return el('div', { class: 'sources' }, list.map((s) => {
      const a = el('a', { class: 'source-chip', href: s.url, target: '_blank', rel: 'noopener noreferrer', title: s.title }, el('b', { text: String(s.n) }), el('span', { text: s.domain || s.title }));
      return a;
    }));
  }

  function buildImageCard(m) {
    const info = m.imageInfo || {};
    const img = el('img', { src: m.image, alt: info.prompt || 'Gambar buatan AI', loading: 'lazy' });
    img.addEventListener('click', () => openLightbox(m.image));
    const acts = el('div', { class: 'img-actions' },
      el('button', { type: 'button', class: 'btn-ghost', html: icon('download', 'sm') + ' Unduh', on: { click: () => downloadImage(m.image, info.prompt) } }),
      el('button', { type: 'button', class: 'btn-ghost', html: icon('refresh', 'sm') + ' Buat ulang', on: { click: () => regenerate() } }));
    return el('div', { class: 'img-card' }, img, el('div', { class: 'img-meta' },
      info.prompt ? el('p', { text: info.prompt }) : null,
      el('small', { text: (m.label ? m.label : info.provider || '') + (info.w ? ' · ' + info.w + '×' + info.h : '') }), acts));
  }

  function openLightbox(src) {
    $('#lightbox-img').src = src;
    const dl = $('#lightbox-dl');
    dl.href = src; dl.download = 'bazzxx-gambar';
    $('#lightbox').hidden = false;
    BZ.sfx.pop();
  }
  async function downloadImage(src, name) {
    try {
      const blob = await (await fetch(src)).blob();
      const ext = (blob.type.split('/')[1] || 'png').replace('svg+xml', 'svg');
      BZ.download('bazzxx-' + String(name || 'gambar').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 30) + '.' + ext, blob);
    } catch (_) { BZ.toast('Gagal mengunduh gambar', 'error'); }
  }

  function speak(text, btn) {
    if (!('speechSynthesis' in window)) { BZ.toast('Peramban ini tidak mendukung suara.'); return; }
    const was = C.speaking;
    speechSynthesis.cancel();
    if (C.speaking) { C.speaking.classList.remove('is-on'); C.speaking = null; }
    if (was === btn) return;
    const u = new SpeechSynthesisUtterance(BZ.md.toPlain(text).slice(0, 3500));
    u.lang = 'id-ID';
    u.onend = u.onerror = () => { btn.classList.remove('is-on'); if (C.speaking === btn) C.speaking = null; };
    btn.classList.add('is-on'); C.speaking = btn;
    speechSynthesis.speak(u);
  }

  function buildMessage(m, index) {
    const isUser = m.role === 'user';
    const root = el('div', { class: 'msg ' + (isUser ? 'user' : 'ai'), data: { id: m.id || '' } });
    const refs = { root };
    const main = el('div', { class: 'msg-main' });
    root.append(el('div', { class: 'msg-avatar', text: isUser ? (opt.user ? opt.user().slice(0, 1).toUpperCase() : 'U') : 'BZ' }), main);

    if (isUser) {
      const b = el('div', { class: 'bubble' });
      if (m.image) b.append(el('img', { class: 'msg-img', src: m.image, alt: 'Lampiran' }));
      if (m.kind && m.kind !== 'chat') b.append(el('small', { class: 'msg-kind', text: TOOLS[m.kind] ? TOOLS[m.kind].name : '' }), document.createElement('br'));
      b.append(document.createTextNode(m.content));
      main.append(b);
      main.append(el('div', { class: 'msg-tools' }, toolButton('Salin', 'copy', async () => BZ.toast((await BZ.copyText(m.content)) ? 'Disalin' : 'Gagal menyalin', 'ok'))));
      return refs;
    }

    if (m.reasoning) {
      refs.think = el('details', { class: 'think' }, el('summary', null, el('i', { class: 'think-dot' }), el('span', { text: 'Proses berpikir' })), el('div', { class: 'think-body', text: m.reasoning }));
      main.append(refs.think);
    }
    if (m.steps && m.steps.length) {
      refs.steps = el('div', { class: 'steps' }, m.steps.map((s) => el('div', { class: 'step done' }, el('i', { class: 'st-ico' }), el('span', { text: s }))));
      main.append(refs.steps);
    }
    refs.bubble = el('div', { class: 'bubble' + (m.error ? ' error' : '') + (m.kind === 'story' ? ' story' : '') });
    refs.body = el('div', { class: 'md' });
    refs.bubble.append(refs.body);
    main.append(refs.bubble);
    fillBody(refs, m);
    if (m.image && m.kind === 'image') main.append(buildImageCard(m));
    if (m.sources && m.sources.length) { refs.sources = buildSources(m.sources); main.append(refs.sources); }
    if (m.kind === 'canvas' && !m.error && BZ.canvas.hasContent()) {
      main.append(el('button', { type: 'button', class: 'source-chip', html: icon('canvas', 'sm') + '<span>Buka canvas</span>', on: { click: () => BZ.canvas.open() } }));
    }

    const tools = el('div', { class: 'msg-tools' });
    tools.append(toolButton('Salin', 'copy', async () => BZ.toast((await BZ.copyText(m.content)) ? 'Disalin' : 'Gagal menyalin', 'ok')));
    if (!m.error && m.content) tools.append(toolButton('Bacakan', 'volume', (b) => speak(m.content, b)));
    if (index === C.messages.length - 1) tools.append(toolButton('Buat ulang jawaban', 'refresh', () => regenerate()));
    main.append(tools);
    refs.foot = el('div', { class: 'msg-foot', text: modelLabel(m) });
    main.append(refs.foot);
    return refs;
  }

  function fillBody(refs, m) {
    if (m.error) {
      refs.bubble.innerHTML = '';
      refs.bubble.append(el('span', { class: 'err-title', text: 'Ups, ada kendala' }), document.createTextNode(m.error),
        el('div', null, el('button', { type: 'button', class: 'btn-ghost', html: icon('refresh', 'sm') + ' Coba lagi', on: { click: () => regenerate() } })));
      return;
    }
    refs.body.innerHTML = BZ.md.render(m.content || '', { sources: m.sources });
  }

  function renderAll() {
    messagesEl.innerHTML = '';
    C.messages.forEach((m, i) => messagesEl.append(buildMessage(m, i).root));
    panelEl.classList.toggle('has-messages', C.messages.length > 0);
    scrollDown(true);
  }

  /* ------------------------------ Penyimpanan ------------------------------ */
  const save = BZ.debounce(async () => {
    const msgs = C.messages.filter((m) => !m.error && (m.content || m.image));
    if (!msgs.length || !C.id) return;
    try {
      const r = await BZ.api.putChat(C.id, {
        mode: 'chat', created: C.created, model: opt.settings ? opt.settings().model : 'nano',
        messages: msgs.map((m) => ({ id: m.id, role: m.role, content: m.content, ts: m.ts, model: m.model, engine: m.engine, kind: m.kind, label: m.label, reasoning: m.reasoning, image: m.image, imageInfo: m.imageInfo, sources: m.sources, steps: m.steps })),
        canvas: BZ.canvas.serialize(),
      });
      if (opt.onSaved) opt.onSaved({ id: C.id, title: r.title, updated: r.updated });
    } catch (e) { console.warn('simpan chat gagal:', e.message); }
  }, 500);

  /* ------------------------------ Alat (+) ------------------------------ */
  function renderToolBar() {
    const bar = $('#tool-bar');
    bar.innerHTML = '';
    const t = C.tool;
    bar.hidden = !t;
    promptEl.placeholder = t ? TOOLS[t.kind].ph : (window.innerWidth < 520 ? 'Tanya BAZZXX…' : 'Tanyakan apa saja ke BAZZXX…');
    $('#btn-plus').classList.toggle('is-on', !!t);
    if (!t) return;
    const sel = (map, key, label) => {
      const s = el('select', { class: 'tool-sel', 'aria-label': label });
      Object.keys(map).forEach((k) => s.append(el('option', { value: k, text: map[k], selected: t[key] === k })));
      s.addEventListener('change', () => { t[key] = s.value; BZ.sfx.click(); });
      return s;
    };
    const chip = el('span', { class: 'tool-chip', html: icon(TOOLS[t.kind].ico, 'sm') });
    chip.append(el('span', { text: TOOLS[t.kind].name }), el('button', { type: 'button', 'aria-label': 'Matikan alat', html: icon('close'), on: { click: () => setTool(null) } }));
    bar.append(chip);
    if (t.kind === 'story') bar.append(sel(GENRES, 'genre', 'Genre'), sel(LENGTHS, 'length', 'Panjang cerita'));
    if (t.kind === 'image') bar.append(sel(ASPECTS, 'aspect', 'Rasio'), sel(STYLES, 'style', 'Gaya'));
    if (t.kind === 'canvas') {
      Object.keys(BZ.canvas.TYPES).forEach((k) => {
        bar.append(el('button', { type: 'button', class: 'chip' + (t.canvasType === k ? ' is-active' : ''), text: BZ.canvas.TYPES[k].label,
          on: { click: () => { t.explicit = t.canvasType !== k; t.canvasType = t.explicit ? k : null; if (t.canvasType) BZ.canvas.setType(k); BZ.sfx.click(); renderToolBar(); } } }));
      });
    }
  }

  function setTool(kind, extra) {
    if (!kind || (C.tool && C.tool.kind === kind && !extra)) { if (!extra) { C.tool = null; } }
    if (kind && !(C.tool && C.tool.kind === kind && !extra)) {
      C.tool = Object.assign({ kind, genre: 'fantasi', length: 'sedang', aspect: '1:1', style: 'bebas', canvasType: null }, extra || {});
    }
    if (C.tool && C.tool.kind === 'canvas') {
      if (window.innerWidth > 900) BZ.canvas.open(C.tool.canvasType || undefined);
    } else if (BZ.canvas.isOpen() && !BZ.canvas.hasContent()) BZ.canvas.close();
    renderToolBar();
    closePlus();
    promptEl.focus();
  }

  function closePlus() { $('#plus-menu').classList.remove('open'); $('#btn-plus').setAttribute('aria-expanded', 'false'); }
  function togglePlus() {
    const m = $('#plus-menu'), open = !m.classList.contains('open');
    m.classList.toggle('open', open);
    $('#btn-plus').setAttribute('aria-expanded', String(open));
    BZ.sfx.click();
  }

  /* ------------------------------ Lampiran gambar ------------------------------ */
  function shrink(img, max, q) {
    const k = Math.min(1, max / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', q);
  }
  function attachFile(file) {
    if (!file || !/^image\//.test(file.type)) { BZ.toast('Pilih file gambar (PNG, JPG, WebP).', 'error'); return; }
    if (file.size > 12e6) { BZ.toast('Gambar terlalu besar (maks 12 MB).', 'error'); return; }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      let full = shrink(img, 1024, 0.82);
      if (full.length > 1.3e6) full = shrink(img, 720, 0.7);
      C.attach = { full, thumb: shrink(img, 220, 0.7) };
      URL.revokeObjectURL(url);
      renderAttach();
      BZ.sfx.pop();
    };
    img.onerror = () => { URL.revokeObjectURL(url); BZ.toast('Gambar tidak bisa dibaca.', 'error'); };
    img.src = url;
  }
  function renderAttach() {
    const box = $('#attach-preview');
    box.innerHTML = '';
    box.hidden = !C.attach;
    if (!C.attach) return;
    box.append(el('div', { class: 'thumb' }, el('img', { src: C.attach.thumb, alt: 'Lampiran' }),
      el('button', { type: 'button', 'aria-label': 'Hapus lampiran', html: icon('close'), on: { click: () => { C.attach = null; renderAttach(); } } })),
    el('span', { text: 'Gambar dilampirkan — akan dibaca oleh model Extreme 4.7 (mendukung gambar).' }));
  }

  /* ------------------------------ Kirim ------------------------------ */
  function submit() {
    if (C.busy) return;
    let text = promptEl.value.trim();
    const t = C.tool;
    if (!text && !C.attach && !(t && t.kind === 'story')) return;
    if (t && t.kind === 'image' && text.length < 3) { BZ.toast('Tulis dulu deskripsi gambarnya (minimal 3 huruf).'); return; }
    const q = opt.quota ? opt.quota() : null;
    if (q && !q.unlimited && q.remaining <= 0) { BZ.toast('Kuota hari ini habis. Kuota direset otomatis tengah malam (WIB).', 'error', 4200); return; }

    let kind = 'chat', label = '';
    if (t) {
      kind = t.kind;
      if (kind === 'story') { label = t.genre + '|' + t.length; if (!text) text = 'Buatkan cerita orisinal yang menarik untukku.'; }
      else if (kind === 'image') label = t.aspect + '|' + t.style;
      else if (kind === 'canvas') { label = pickCanvasType(text, t); }
    }
    const um = { id: nowId(), role: 'user', content: text || 'Jelaskan gambar ini.', ts: Date.now(), kind, label };
    if (C.attach) { um.image = C.attach.thumb; um._full = C.attach.full; }
    if (!C.created) C.created = Date.now();
    C.messages.push(um);
    promptEl.value = ''; BZ.autosize(promptEl);
    C.attach = null; renderAttach();
    if (t && t.kind !== 'canvas') C.tool = null;
    renderToolBar();
    renderAll();
    BZ.sfx.send();
    runTurn();
  }

  function newLive(m) {
    const refs = buildMessage(m, C.messages.length);
    refs.root.querySelector('.msg-tools').remove();
    refs.bubble.classList.add('streaming');
    refs.body.innerHTML = '<span class="typing"><i></i><i></i><i></i></span>';
    messagesEl.append(refs.root);
    scrollDown(true);
    return refs;
  }

  async function runTurn() {
    const um = [...C.messages].reverse().find((m) => m.role === 'user');
    if (!um) return;
    const kind = um.kind || 'chat';
    const parts = parseLabel(um);
    const am = { id: nowId(), role: 'assistant', content: '', ts: Date.now(), kind };
    const live = newLive(am);
    C.live = live;
    setBusy(true);
    C.abort = new AbortController();
    try {
      if (kind === 'image') await runImage(um, am, live, parts);
      else await runStream(um, am, live, parts);
    } catch (e) {
      if (e && e.name === 'AbortError') {
        finishMessage(am, live, { stopped: true });
      } else {
        am.error = e.message || 'Terjadi kesalahan tak terduga.';
        am.content = '';
        if (opt.refreshQuota) opt.refreshQuota();
        BZ.sfx.error();
        finishMessage(am, live, {});
      }
    } finally {
      setBusy(false);
      C.abort = null; C.live = null;
    }
  }

  function finishMessage(am, live, o) {
    live.bubble.classList.remove('streaming');
    if (live.think) live.think.classList.remove('live');
    if (o.stopped) {
      if (!am.content && !am.image) { live.root.remove(); if (BZ.canvas.state.draft) BZ.canvas.endStream(null, false); return; }
      am.content += '\n\n*(dihentikan)*';
    }
    if (!am.error && !am.content && !am.image) { live.root.remove(); return; }
    am.model = am.model || (opt.settings ? opt.settings().model : '');
    C.messages.push(am);
    renderAll();
    save();
  }

  /* ---- Gambar ---- */
  async function runImage(um, am, live, parts) {
    const aspect = parts[0] || '1:1', style = parts[1] || 'bebas';
    const [w, h] = aspect.split(':').map(Number);
    live.body.innerHTML = '';
    live.body.append(el('div', { class: 'img-skel', style: 'aspect-ratio:' + w + '/' + h + ';max-width:420px', text: 'Melukis piksel demi piksel…' }));
    const r = await BZ.api.image({ prompt: um.content, aspect, style }, C.abort.signal);
    if (opt.onQuota) opt.onQuota(r.quota);
    am.kind = 'image'; am.image = r.url; am.imageInfo = { prompt: r.prompt || um.content, provider: r.provider, w: r.w, h: r.h };
    am.label = r.label || r.provider;
    am.model = '';
    am.content = r.provider === 'art'
      ? 'Layanan gambar AI gratis sedang penuh/dibatasi, jadi ini **seni generatif** yang dibuat dari kata-kata promptmu (bukan hasil foto AI). Coba lagi beberapa saat lagi untuk hasil model gambar.'
      : 'Ini gambar untuk: *' + um.content + '*';
    BZ.sfx.win();
    finishMessage(am, live, {});
  }

  /* ---- Chat / cerita / riset / canvas ---- */
  async function runStream(um, am, live, parts) {
    const s = opt.settings ? opt.settings() : {};
    const kind = um.kind || 'chat';
    const mode = kind === 'search' ? 'deepsearch' : kind === 'story' ? 'story' : kind === 'canvas' ? 'canvas' : 'chat';
    const canvasType = kind === 'canvas' ? (parts[0] || inferCanvasType(um.content) || 'doc') : undefined;
    const hist = C.messages.filter((m) => !m.error && (m.content || m.image));
    const messages = hist.map((m) => ({ role: m.role, content: m.content }));
    const lastImg = um._full || um.image;
    if (lastImg) messages[messages.length - 1].images = [lastImg];

    const payload = { mode, model: s.model, style: s.style, nickname: s.nickname, messages };
    if (kind === 'story') { payload.genre = parts[0] || 'fantasi'; payload.length = parts[1] || 'sedang'; }
    if (kind === 'canvas') { payload.canvasType = canvasType; payload.canvasDoc = BZ.canvas.hasContent() && BZ.canvas.getType() === canvasType ? BZ.canvas.getText() : ''; BZ.canvas.beginStream(canvasType); }

    let raw = '', reasoning = '', paintQ = 0, got = false, thinkOpen = false;
    const steps = [], stepEls = [];
    const addStep = (text, state) => {
      const row = el('div', { class: 'step ' + (state || 'run') }, el('i', { class: 'st-ico' }), el('span', { text }));
      stepEls.push(row); steps.push(text);
      if (!live.steps) { live.steps = el('div', { class: 'steps' }); live.bubble.before(live.steps); }
      live.steps.append(row);
      return row;
    };
    const doneStep = (row, text, fail) => { if (!row) return; row.classList.remove('run'); row.classList.add(fail ? 'fail' : 'done'); if (text) row.lastChild.textContent = text; };
    let stepPlan = null, stepSearch = null, stepWrite = null;

    const paint = () => {
      paintQ = 0;
      if (!raw) return;
      let shown = raw;
      if (kind === 'canvas') {
        const p = BZ.canvas.parseOutput(raw, true);
        shown = p.chat || (p.has ? '' : raw);
        if (p.has) BZ.canvas.stream(p);
        if (!shown) shown = '*Menulis di panel Canvas…*';
      }
      live.body.innerHTML = BZ.md.render(shown, { sources: am.sources });
      scrollDown(false);
    };
    const queue = () => { if (!paintQ) paintQ = requestAnimationFrame(paint); };
    const quiet = () => { if (live.think && thinkOpen) { live.think.classList.remove('live'); thinkOpen = false; live.think.querySelector('span').textContent = 'Proses berpikir'; } };

    let failure = null;
    await BZ.api.chatStream(payload, {
      meta(d) { am.model = d.model; if (opt.onQuota) opt.onQuota(d.quota); },
      status(d) {
        if (d.step === 'plan') stepPlan = addStep(d.text);
        else if (d.step === 'plan-done') { doneStep(stepPlan, 'Rencana: ' + d.text); stepPlan = null; }
        else if (d.step === 'search') stepSearch = addStep('Mencari: ' + (d.queries || []).join(' · '));
        else if (d.step === 'found') { doneStep(stepSearch, 'Menemukan ' + d.count + ' sumber relevan'); stepSearch = null; }
        else if (d.step === 'read') { const r = addStep((d.ok ? 'Membaca: ' : 'Gagal dibaca: ') + (d.title || d.url), d.ok ? 'done' : 'fail'); void r; }
        else if (d.step === 'write') stepWrite = addStep(d.text);
        scrollDown(false);
      },
      sources(d) { am.sources = d.sources; if (live.sources) live.sources.remove(); live.sources = buildSources(d.sources); live.bubble.after(live.sources); },
      engine(d) {
        am.engine = d.slug;
        if (d.restart) { raw = ''; reasoning = ''; if (live.think) live.think.querySelector('.think-body').textContent = ''; }
      },
      reasoning(d) {
        reasoning += d.t;
        if (!live.think) {
          live.think = el('details', { class: 'think live', open: '' }, el('summary', null, el('i', { class: 'think-dot' }), el('span', { text: 'Berpikir…' })), el('div', { class: 'think-body' }));
          live.bubble.before(live.think);
          thinkOpen = true;
        }
        const b = live.think.querySelector('.think-body');
        b.textContent = reasoning; b.scrollTop = b.scrollHeight;
      },
      delta(d) {
        if (!got) { got = true; quiet(); if (live.think) live.think.removeAttribute('open'); }
        raw += d.t; queue();
      },
      done(d) { if (opt.onQuota && d.quota) opt.onQuota(d.quota); },
      error(d) { failure = d; if (opt.onQuota && d.quota) opt.onQuota(d.quota); },
    }, C.abort.signal).catch((e) => { if (e && e.name === 'AbortError') { cancelAnimationFrame(paintQ); settle(true); throw e; } throw e; });

    cancelAnimationFrame(paintQ);
    if (stepWrite) doneStep(stepWrite);
    stepEls.forEach((r) => { if (r.classList.contains('run')) doneStep(r); });
    if (reasoning) am.reasoning = reasoning;
    if (steps.length) am.steps = steps;
    if (failure && !raw.trim()) {
      if (kind === 'canvas') BZ.canvas.endStream(null, false);
      throw new Error(failure.message);
    }
    settle(false);
    am.label = '';
    finishMessage(am, live, {});

    function settle(stopped) {
      if (kind === 'canvas') {
        let p = BZ.canvas.parseOutput(raw, false);
        if (!p.has) {
          const fb = raw.trim() ? BZ.canvas.fallback(raw, canvasType) : null;
          p = fb ? Object.assign({ has: true }, fb) : p;
        }
        if (p.has && p.body.trim()) {
          BZ.canvas.endStream(p, true);
          am.content = p.chat || 'Selesai! Hasilnya ada di panel Canvas — kamu bisa mengeditnya langsung atau minta revisi di chat.';
        } else {
          BZ.canvas.endStream(null, false);
          am.content = raw.trim() || '';
        }
      } else am.content = raw;
      if (failure && raw.trim()) am.content += '\n\n*(koneksi terputus: ' + failure.message + ')*';
      if (stopped) return;
    }
  }

  function regenerate() {
    if (C.busy) return;
    while (C.messages.length && C.messages[C.messages.length - 1].role === 'assistant') C.messages.pop();
    if (!C.messages.length) return;
    renderAll();
    BZ.sfx.send();
    runTurn();
  }

  function stop() { if (C.abort) C.abort.abort(); }

  /* ------------------------------ Dikte suara ------------------------------ */
  function toggleMic() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { BZ.toast('Dikte suara tidak didukung peramban ini (coba Chrome).'); return; }
    const btn = $('#btn-mic');
    if (C.rec) { C.rec.stop(); return; }
    const rec = new SR();
    rec.lang = 'id-ID'; rec.interimResults = true; rec.continuous = false;
    const base = promptEl.value ? promptEl.value + ' ' : '';
    rec.onresult = (e) => {
      let t = '';
      for (let i = 0; i < e.results.length; i++) t += e.results[i][0].transcript;
      promptEl.value = base + t; BZ.autosize(promptEl);
    };
    rec.onerror = (e) => { if (e.error !== 'aborted' && e.error !== 'no-speech') BZ.toast('Mikrofon: ' + e.error, 'error'); };
    rec.onend = () => { btn.classList.remove('is-on'); C.rec = null; };
    try { rec.start(); C.rec = rec; btn.classList.add('is-on'); BZ.sfx.pop(); } catch (_) { BZ.toast('Mikrofon tidak bisa diakses.', 'error'); }
  }

  /* ------------------------------ Chat: baru / buka ------------------------------ */
  function newChat(keepCanvas) {
    stop();
    save.flush();
    C.id = BZ.chatId(); C.created = 0; C.messages = []; C.tool = null; C.attach = null;
    if (!keepCanvas) { BZ.canvas.reset(); BZ.canvas.close(); }
    renderAttach(); renderToolBar(); renderAll();
    if (opt.onChatChanged) opt.onChatChanged(C.id);
  }

  async function loadChat(id) {
    stop();
    save.flush();
    const d = await BZ.api.getChat(id);
    C.id = d.id; C.created = d.created || Date.now();
    C.messages = (d.messages || []).map((m) => Object.assign({}, m));
    C.tool = null; C.attach = null;
    BZ.canvas.restore(d.canvas);
    if (!d.canvas) BZ.canvas.close();
    renderAttach(); renderToolBar(); renderAll();
    if (opt.onChatChanged) opt.onChatChanged(C.id);
  }

  function renderSuggestions() {
    const box = $('#suggestions');
    box.innerHTML = '';
    SUGGESTIONS.forEach((s) => {
      box.append(el('button', { type: 'button', class: 'suggest', html: '<span class="emo">' + s.emo + '</span><span>' + esc(s.text) + '</span>',
        on: { click: () => {
          if (C.busy) return;
          if (s.tool) setTool(s.tool, { genre: s.genre, style: s.style, canvasType: s.canvas || null, explicit: !!s.canvas });
          promptEl.value = s.text; BZ.autosize(promptEl);
          submit();
        } } }));
    });
  }

  /* ------------------------------ Init ------------------------------ */
  function init(o) {
    opt = o || {};
    promptEl = $('#prompt'); messagesEl = $('#messages'); panelEl = $('#chat-panel');
    renderSuggestions();
    C.id = BZ.chatId();

    $('#composer').addEventListener('submit', (e) => { e.preventDefault(); submit(); });
    $('#btn-stop').addEventListener('click', stop);
    promptEl.addEventListener('input', () => BZ.autosize(promptEl));
    promptEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(); }
    });
    promptEl.addEventListener('paste', (e) => {
      const f = Array.from((e.clipboardData && e.clipboardData.files) || []).find((x) => /^image\//.test(x.type));
      if (f) { e.preventDefault(); attachFile(f); }
    });
    ['dragover', 'drop'].forEach((ev) => panelEl.addEventListener(ev, (e) => {
      if (!e.dataTransfer || !Array.from(e.dataTransfer.types || []).includes('Files')) return;
      e.preventDefault();
      if (ev === 'drop') attachFile(e.dataTransfer.files[0]);
    }));
    $('#btn-plus').addEventListener('click', (e) => { e.stopPropagation(); togglePlus(); });
    $('#plus-menu').addEventListener('click', (e) => {
      const b = e.target.closest('[data-tool]');
      if (!b) return;
      const k = b.dataset.tool;
      if (k === 'attach') { closePlus(); $('#file-input').click(); } else setTool(k);
    });
    document.addEventListener('click', (e) => { if (!e.target.closest('.plus-wrap')) closePlus(); });
    $('#file-input').addEventListener('change', (e) => { attachFile(e.target.files[0]); e.target.value = ''; });
    $('#btn-mic').addEventListener('click', toggleMic);
    $('#btn-scroll-down').addEventListener('click', () => scrollDown(true));
    messagesEl.addEventListener('scroll', () => { if (nearBottom()) $('#btn-scroll-down').classList.remove('show'); });
    messagesEl.addEventListener('click', async (e) => {
      const cb = e.target.closest('[data-copy-code]');
      if (cb) {
        const code = cb.closest('.codeblock').querySelector('pre').textContent;
        BZ.toast((await BZ.copyText(code)) ? 'Kode disalin' : 'Gagal menyalin', 'ok');
        return;
      }
      const im = e.target.closest('.msg-img');
      if (im) openLightbox(im.src);
    });
    $('#lightbox-close').addEventListener('click', () => { $('#lightbox').hidden = true; });
    $('#lightbox').addEventListener('click', (e) => { if (e.target.id === 'lightbox') $('#lightbox').hidden = true; });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#lightbox').hidden) $('#lightbox').hidden = true; });

    BZ.canvas.init({
      onType: (k) => {
        if (!C.tool || C.tool.kind !== 'canvas') setTool('canvas', { canvasType: k, explicit: true }); else { C.tool.canvasType = k; C.tool.explicit = true; renderToolBar(); }
        if (window.innerWidth <= 900) { BZ.canvas.close(true); BZ.toast('Jenis dipilih. Tulis permintaanmu di kolom chat.'); promptEl.focus(); }
      },
      onChange: () => save(),
      onClose: () => { if (C.tool && C.tool.kind === 'canvas') { C.tool = null; renderToolBar(); } },
    });
    renderToolBar();
    renderAll();
  }

  BZ.chat = { init, newChat, loadChat, stop, save, isBusy: () => C.busy, id: () => C.id, hasMessages: () => C.messages.length > 0, setTool, submit, state: C, renderAll };
  void rafs;
})();
