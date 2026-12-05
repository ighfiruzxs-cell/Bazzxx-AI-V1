/* ==========================================================================
   BAZZXX AI — canvas.js : panel Canvas ala editor (inti + tampilan Kode & Naskah)
   Jenis lain (tabel, checklist, kuis, mind map) didaftarkan di file terpisah
   lewat BZ.canvas.views[jenis] = { tabs(ctx), defaultTab, mount(host, ctx) }.
   ========================================================================== */
(function () {
  'use strict';
  const BZ = (window.BZ = window.BZ || {});
  const { $, el, icon, clamp } = BZ;

  const START = '[[CANVAS_START]]', END = '[[CANVAS_END]]';
  const MAX_VERSIONS = 20;

  const TYPES = {
    code: { label: 'Kode', ico: 'code', hint: 'Program, halaman web, atau skrip — bisa dijalankan langsung.' },
    doc: { label: 'Naskah', ico: 'doc', hint: 'Esai, artikel, naskah video/pidato, surat, atau laporan.' },
    mindmap: { label: 'Mind Map', ico: 'mindmap', hint: 'Peta pikiran interaktif yang bisa digeser, dilipat, dan diedit.' },
    table: { label: 'Tabel', ico: 'table', hint: 'Data berbentuk tabel yang bisa diedit, diurutkan, dan diunduh CSV.' },
    checklist: { label: 'Checklist', ico: 'checklist', hint: 'Rencana dan daftar tugas dengan progres yang bisa dicentang.' },
    quiz: { label: 'Kuis', ico: 'quiz', hint: 'Kuis pilihan ganda yang bisa langsung dimainkan.' },
  };

  const TEMPLATES = {
    code: '<!doctype html>\n<html lang="id">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>Halo BAZZXX</title>\n<style>\n  body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #14102b; color: #fff; font-family: system-ui, sans-serif; }\n  button { padding: 12px 22px; border: 0; border-radius: 12px; background: #7c3aed; color: #fff; font-size: 16px; cursor: pointer; }\n</style>\n</head>\n<body>\n  <button id="b">Klik aku</button>\n  <script>\n    let n = 0;\n    document.getElementById("b").onclick = (e) => { e.target.textContent = "Diklik " + (++n) + "x"; };\n  </script>\n</body>\n</html>\n',
    doc: '# Judul Naskah\n\nMulai menulis di sini…\n\n## Bagian pertama\n\n- Poin penting\n- Poin lainnya\n',
    mindmap: '# Topik Utama\n- Cabang 1\n  - Ide A\n  - Ide B\n- Cabang 2\n  - Ide C\n- Cabang 3\n',
    table: '| Kolom A | Kolom B | Kolom C |\n|---|---|---|\n| | | |\n| | | |\n',
    checklist: '# Daftar Tugas\n\n## Hari ini\n- [ ] Tugas pertama\n- [ ] Tugas kedua\n- [x] Sudah selesai\n',
    quiz: JSON.stringify([{ q: 'Planet terbesar di tata surya adalah…', options: ['Bumi', 'Jupiter', 'Mars', 'Venus'], answer: 1, explain: 'Jupiter punya massa lebih dari dua kali massa semua planet lain digabung.' }], null, 2),
  };

  const EXT = {
    html: 'html', htm: 'html', svg: 'svg', javascript: 'js', js: 'js', typescript: 'ts', ts: 'ts', python: 'py', py: 'py', css: 'css',
    json: 'json', java: 'java', c: 'c', cpp: 'cpp', 'c++': 'cpp', csharp: 'cs', 'c#': 'cs', go: 'go', rust: 'rs', php: 'php',
    ruby: 'rb', bash: 'sh', sh: 'sh', shell: 'sh', sql: 'sql', kotlin: 'kt', swift: 'swift', markdown: 'md', md: 'md', yaml: 'yml',
  };
  const ALIAS = { js: 'javascript', node: 'javascript', mjs: 'javascript', htm: 'html', py: 'python', ts: 'typescript', sh: 'bash', shell: 'bash', md: 'markdown' };

  const views = {};
  const hooks = { onType: null, onChange: null, onClose: null };
  const S = { type: null, title: '', versions: [], idx: 0, lang: '', tab: null, draft: null, working: false, open: false, full: false };
  let inst = null, mountKey = '', tabsSig = '', raf = 0;

  /* ------------------------------ Util ------------------------------ */
  const show = (node, on) => { if (node) node.style.display = on ? '' : 'none'; };
  const isEmpty = () => !S.draft && !S.versions.length;
  const curType = () => (S.draft ? S.draft.type : S.type);
  const curLang = () => normLang(S.draft ? S.draft.lang : S.lang, text());
  const text = () => (S.draft ? S.draft.body : S.versions[S.idx] || '');
  const persist = BZ.debounce(() => { if (hooks.onChange) hooks.onChange(); }, 700);

  function normLang(lang, body) {
    let l = String(lang || '').toLowerCase().trim();
    l = ALIAS[l] || l;
    if (!l || l === 'text') {
      const b = String(body || '').trimStart().slice(0, 200).toLowerCase();
      if (/^<!doctype html|^<html|^<head|^<body/.test(b)) return 'html';
      if (/^<svg/.test(b)) return 'svg';
    }
    return l;
  }
  const isWeb = (l) => l === 'html' || l === 'svg';
  const isJs = (l) => l === 'javascript';

  function deriveTitle(body, type) {
    const m = String(body || '').match(/^\s*#\s+(.+)$/m);
    if (m) return m[1].replace(/[*_`#]/g, '').trim().slice(0, 80);
    const h = String(body || '').match(/<title>([^<]{1,80})<\/title>/i);
    if (h) return h[1].trim();
    return TYPES[type] ? TYPES[type].label : 'Canvas';
  }
  const slug = (s) => String(s || 'canvas').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'canvas';

  /* ------------------------------ Parser keluaran AI ------------------------------ */
  function cutPartial(s, marker) {
    for (let k = Math.min(marker.length - 1, s.length); k >= 2; k--) if (s.endsWith(marker.slice(0, k))) return s.slice(0, s.length - k);
    return s;
  }

  /* Memisahkan teks chat dan isi canvas dari keluaran streaming AI. */
  function parseOutput(raw, streaming) {
    raw = String(raw || '');
    const si = raw.indexOf(START);
    if (si < 0) return { chat: (streaming ? cutPartial(raw, START) : raw).trim(), has: false };
    const pre = raw.slice(0, si);
    const rest = raw.slice(si + START.length);
    const ei = rest.indexOf(END);
    let body, post = '', done = false;
    if (ei >= 0) { body = rest.slice(0, ei); post = rest.slice(ei + END.length); done = true; }
    else body = streaming ? cutPartial(rest, END) : rest;
    body = body.replace(/^[ \t]*\r?\n/, '');
    let title = '', lang = '';
    for (let i = 0; i < 3; i++) {
      const m = body.match(/^(TITLE|JUDUL|LANG|BAHASA)[ \t]*:[ \t]*(.*)\r?\n/i);
      if (!m) break;
      if (/^(TITLE|JUDUL)$/i.test(m[1])) title = m[2].trim().replace(/^["'`]|["'`]$/g, '').slice(0, 80);
      else lang = m[2].trim().toLowerCase().replace(/[^a-z0-9+#.-]/g, '').slice(0, 20);
      body = body.slice(m[0].length);
    }
    // Baris header yang belum lengkap (belum ada newline) disembunyikan dulu agar tidak berkedip di editor.
    if (!done && streaming && !body.includes('\n') && (/^(TITLE|JUDUL|LANG|BAHASA)\b/i.test(body) || /^(T|TI|TIT|TITL|J|JU|JUD|JUDU|L|LA|LAN|B|BA|BAH|BAHA|BAHAS)$/i.test(body.trim()))) body = '';
    const f = body.match(/^```([\w+#.-]*)[ \t]*\r?\n/);
    if (f) {
      body = body.slice(f[0].length).replace(/\r?\n```[ \t]*\s*$/, '\n');
      if (f[1] && !lang) lang = f[1].toLowerCase();
    }
    return { chat: (pre.trim() + (pre.trim() && post.trim() ? '\n\n' : '') + post.trim()).trim(), has: true, title, lang, body, done };
  }

  /* Cadangan bila model lupa memakai penanda. */
  function fallback(raw, type) {
    raw = String(raw || '').trim();
    if (!raw) return null;
    const fences = [];
    raw.replace(/```([\w+#.-]*)[ \t]*\r?\n([\s\S]*?)```/g, (all, lang, code) => { fences.push({ all, lang: lang.toLowerCase(), code }); return all; });
    fences.sort((a, b) => b.code.length - a.code.length);
    const best = fences[0];
    if (type === 'quiz') {
      const a = raw.indexOf('['), b = raw.lastIndexOf(']');
      if (a < 0 || b <= a) return null;
      return { chat: (raw.slice(0, a) + raw.slice(b + 1)).replace(/```(json)?/g, '').trim(), title: 'Kuis', lang: '', body: raw.slice(a, b + 1) };
    }
    if (type === 'code') {
      if (!best) return null;
      return { chat: raw.replace(best.all, '').trim(), title: deriveTitle(best.code, 'code'), lang: best.lang, body: best.code };
    }
    if (best && /^(markdown|md|)$/.test(best.lang) && best.code.length > raw.length * 0.5) {
      return { chat: raw.replace(best.all, '').trim(), title: deriveTitle(best.code, type), lang: '', body: best.code };
    }
    if (raw.length < 120) return null;
    return { chat: '', title: deriveTitle(raw, type), lang: '', body: raw };
  }

  /* ------------------------------ Tampilan bersama ------------------------------ */
  function mountText(host, ctx, cls, placeholder) {
    host.innerHTML = '';
    const ta = el('textarea', { class: cls, spellcheck: 'false', 'aria-label': 'Editor teks', placeholder: placeholder || '' });
    ta.value = ctx.text;
    ta.readOnly = !!ctx.streaming;
    ta.addEventListener('input', () => ctx.edit(ta.value));
    host.append(ta);
    return {
      update(t, o) { if (ta.value !== t) ta.value = t; ta.readOnly = !!(o && o.streaming); if (o && o.streaming) ta.scrollTop = ta.scrollHeight; },
      destroy() { /* tidak ada */ },
    };
  }

  /* ---- Kode ---- */
  function mountCodeEditor(host, ctx) {
    host.innerHTML = '';
    const gut = el('div', { class: 'code-gutter', 'aria-hidden': 'true' });
    const hl = el('pre', { class: 'code-hl', 'aria-hidden': 'true' }, el('code'));
    const ta = el('textarea', { class: 'code-input', spellcheck: 'false', autocapitalize: 'off', autocomplete: 'off', autocorrect: 'off', 'aria-label': 'Editor kode' });
    host.append(el('div', { class: 'code-editor' }, gut, hl, ta));
    let lang = ctx.lang, lines = 0, paintRaf = 0;
    const paint = () => {
      paintRaf = 0;
      const t = ta.value;
      hl.firstChild.innerHTML = BZ.md.highlight(t, lang) + '\n';
      const n = t.split('\n').length;
      if (n !== lines) { lines = n; gut.textContent = Array.from({ length: n }, (_, i) => i + 1).join('\n'); }
      sync();
    };
    const sync = () => { hl.scrollTop = ta.scrollTop; hl.scrollLeft = ta.scrollLeft; gut.scrollTop = ta.scrollTop; };
    const queue = () => { if (!paintRaf) paintRaf = requestAnimationFrame(paint); };
    ta.value = ctx.text;
    ta.readOnly = !!ctx.streaming;
    ta.addEventListener('scroll', sync);
    ta.addEventListener('input', () => { ctx.edit(ta.value); queue(); });
    ta.addEventListener('keydown', (e) => {
      if (ta.readOnly) return;
      const s = ta.selectionStart, en = ta.selectionEnd;
      if (e.key === 'Tab') {
        e.preventDefault();
        ta.setRangeText('  ', s, en, 'end');
        ta.dispatchEvent(new Event('input'));
      } else if (e.key === 'Enter' && s === en) {
        const lineStart = ta.value.lastIndexOf('\n', s - 1) + 1;
        const indent = (ta.value.slice(lineStart, s).match(/^[ \t]*/) || [''])[0];
        const extra = /[{[(]\s*$/.test(ta.value.slice(lineStart, s)) ? '  ' : '';
        e.preventDefault();
        ta.setRangeText('\n' + indent + extra, s, en, 'end');
        ta.dispatchEvent(new Event('input'));
      }
    });
    paint();
    return {
      update(t, o) {
        lang = (o && o.lang) || lang;
        if (ta.value !== t) ta.value = t;
        ta.readOnly = !!(o && o.streaming);
        queue();
        if (o && o.streaming) ta.scrollTop = ta.scrollHeight;
      },
      destroy() { cancelAnimationFrame(paintRaf); },
    };
  }

  function mountPreviewFrame(host, ctx) {
    host.innerHTML = '';
    const frame = el('iframe', { class: 'cv-frame', title: 'Pratinjau canvas', sandbox: 'allow-scripts allow-modals allow-forms allow-popups allow-pointer-lock', referrerpolicy: 'no-referrer' });
    host.append(frame);
    const wrap = (t, lang) => (lang === 'svg' ? '<!doctype html><meta charset="utf-8"><body style="margin:0;display:grid;place-items:center;min-height:100vh;background:#fff">' + t : t);
    let lang = ctx.lang, last = 0, timer = 0;
    const load = (t) => { frame.srcdoc = wrap(t, lang); last = Date.now(); };
    load(ctx.text);
    return {
      update(t, o) {
        lang = (o && o.lang) || lang;
        clearTimeout(timer);
        const wait = o && o.streaming ? Math.max(0, 1400 - (Date.now() - last)) : 0;
        timer = setTimeout(() => load(t), wait);
      },
      destroy() { clearTimeout(timer); frame.srcdoc = ''; },
    };
  }

  function sandboxBoot() {
    var send = function (k, args) {
      var out = [];
      for (var i = 0; i < args.length; i++) {
        var v = args[i];
        try { out.push(typeof v === 'string' ? v : typeof v === 'function' ? String(v) : v instanceof Error ? (v.stack || v.message) : JSON.stringify(v, function (_, x) { return typeof x === 'bigint' ? String(x) : x; }, 2)); }
        catch (e) { out.push(String(v)); }
      }
      parent.postMessage({ bzx: 1, k: k, m: out.join(' ') }, '*');
    };
    ['log', 'info', 'warn', 'error', 'debug'].forEach(function (k) { console[k] = function () { send(k === 'debug' || k === 'info' ? 'log' : k, arguments); }; });
    window.addEventListener('error', function (e) { send('error', [e.message + (e.lineno ? ' (baris ' + e.lineno + ')' : '')]); });
    window.addEventListener('unhandledrejection', function (e) { send('error', ['Promise ditolak: ' + ((e.reason && e.reason.message) || e.reason)]); });
  }

  function mountRunner(host, ctx) {
    host.innerHTML = '';
    host.style.display = 'flex';
    host.style.flexDirection = 'column';
    const out = el('pre', { class: 'cv-console', 'aria-live': 'polite' });
    const run = el('button', { type: 'button', class: 'btn-primary sm', html: icon('play', 'sm') + ' Jalankan' });
    const clear = el('button', { type: 'button', class: 'btn-ghost sm', text: 'Bersihkan' });
    host.append(el('div', { class: 'cv-runbar' }, run, clear, el('small', { text: 'Berjalan di sandbox terpisah' })), out);
    let frame = null, lastText = ctx.text;
    const line = (k, m) => { out.append(el('div', { class: k === 'error' ? 'err' : k === 'warn' ? 'warn' : k === 'sys' ? 'sys' : '', text: m })); out.scrollTop = out.scrollHeight; };
    const onMsg = (e) => { if (frame && e.source === frame.contentWindow && e.data && e.data.bzx) line(e.data.k, e.data.m); };
    window.addEventListener('message', onMsg);
    const stop = () => { if (frame) { frame.remove(); frame = null; } };
    const exec = () => {
      stop();
      out.innerHTML = '';
      line('sys', '▶ Menjalankan…');
      frame = el('iframe', { sandbox: 'allow-scripts', title: 'Sandbox', style: 'display:none' });
      frame.addEventListener('load', () => setTimeout(() => { if (frame) line('sys', '■ Selesai (kode asinkron mungkin masih berjalan)'); }, 350));
      frame.srcdoc = '<!doctype html><meta charset="utf-8"><script>(' + sandboxBoot.toString() + ')();<\/script><script>' + lastText.replace(/<\/script/gi, '<\\/script') + '\n<\/script>';
      host.append(frame);
    };
    run.addEventListener('click', exec);
    clear.addEventListener('click', () => { out.innerHTML = ''; });
    line('sys', 'Tekan "Jalankan" untuk mengeksekusi kode JavaScript ini. Hasil console.log tampil di sini.');
    return {
      update(t) { lastText = t; },
      destroy() { window.removeEventListener('message', onMsg); stop(); host.style.display = ''; host.style.flexDirection = ''; },
    };
  }

  views.code = {
    defaultTab: 'code',
    tabs(ctx) {
      const t = [{ id: 'code', label: 'Kode' }];
      if (isWeb(ctx.lang)) t.push({ id: 'preview', label: 'Pratinjau' });
      if (isJs(ctx.lang)) t.push({ id: 'run', label: 'Jalankan' });
      return t;
    },
    mount(host, ctx) {
      if (ctx.tab === 'preview') return mountPreviewFrame(host, ctx);
      if (ctx.tab === 'run') return mountRunner(host, ctx);
      return mountCodeEditor(host, ctx);
    },
  };

  /* ---- Naskah ---- */
  function mountDocPreview(host, ctx) {
    host.innerHTML = '';
    const box = el('div', { class: 'doc-prev md' });
    host.append(box);
    const draw = (t) => { box.innerHTML = BZ.md.render(t); };
    draw(ctx.text);
    return {
      update(t, o) { draw(t); if (o && o.streaming) host.scrollTop = host.scrollHeight; },
      destroy() { /* tidak ada */ },
    };
  }
  views.doc = {
    defaultTab: 'preview',
    tabs: () => [{ id: 'preview', label: 'Pratinjau' }, { id: 'edit', label: 'Edit' }],
    mount(host, ctx) { return ctx.tab === 'edit' ? mountText(host, ctx, 'doc-edit', 'Tulis naskahmu di sini…') : mountDocPreview(host, ctx); },
  };

  /* ------------------------------ Rangka panel ------------------------------ */
  function ctxBase(streaming) {
    return {
      type: curType(), tab: S.tab, text: text(), lang: curLang(), streaming: !!streaming,
      edit: onEdit, title: S.draft ? S.draft.title : S.title,
    };
  }

  function onEdit(t) {
    if (S.draft) return;
    S.versions[S.idx] = t;
    footer();
    persist();
  }

  function tabList() {
    const v = views[curType()];
    if (!v || isEmpty()) return [];
    return v.tabs(ctxBase(false));
  }

  function normTab() {
    const v = views[curType()];
    const tabs = tabList();
    if (!tabs.length) { S.tab = null; return; }
    if (!tabs.some((t) => t.id === S.tab)) S.tab = (v && v.defaultTab && tabs.some((t) => t.id === v.defaultTab)) ? v.defaultTab : tabs[0].id;
  }

  function renderTabs() {
    normTab();
    const tabs = tabList();
    const sig = tabs.map((t) => t.id).join(',') + '|' + S.tab;
    if (sig === tabsSig) return;
    tabsSig = sig;
    const box = $('#cv-tabs');
    box.innerHTML = '';
    show(box, tabs.length > 1);
    tabs.forEach((tb) => box.append(el('button', { type: 'button', class: 'chip' + (tb.id === S.tab ? ' is-active' : ''), text: tb.label, on: { click: () => setTab(tb.id) } })));
  }

  function chrome() {
    const t = curType();
    const info = t ? TYPES[t] : null;
    $('#cv-type-ico use').setAttribute('href', '#i-' + (info ? info.ico : 'canvas'));
    const ti = $('#cv-title');
    ti.placeholder = info ? info.label : 'Canvas';
    if (document.activeElement !== ti) ti.value = (S.draft ? S.draft.title : S.title) || '';
    const many = S.versions.length > 1 && !S.draft;
    show($('#cv-versions'), many);
    $('#cv-ver').textContent = 'v' + (S.idx + 1) + '/' + S.versions.length;
    $('#cv-prev').disabled = S.idx <= 0;
    $('#cv-next').disabled = S.idx >= S.versions.length - 1;
    const has = !isEmpty();
    ['cv-copy', 'cv-download'].forEach((id) => { $('#' + id).disabled = !has; });
    renderTabs();
    footer();
  }

  function footer() {
    const f = $('#cv-foot');
    const t = text();
    f.innerHTML = '';
    f.append(el('span', { text: isEmpty() ? 'Belum ada isi' : t.split('\n').length + ' baris · ' + t.length.toLocaleString('id-ID') + ' karakter' }));
    if (S.working) f.append(el('span', { class: 'cv-status' }, el('i'), 'AI sedang menulis…'));
    else if (!isEmpty()) f.append(el('span', { class: 'cv-status ok', text: 'Tersimpan otomatis' }));
  }

  function unmount() {
    if (inst && inst.destroy) { try { inst.destroy(); } catch (e) { console.error(e); } }
    inst = null;
  }

  function renderEmpty(body) {
    body.innerHTML = '';
    const hint = el('p', { text: 'Pilih jenis canvas, lalu tulis permintaanmu di kolom chat. AI akan menulis langsung di panel ini.' });
    const grid = el('div', { class: 'cv-types' });
    Object.keys(TYPES).forEach((k) => {
      const b = el('button', { type: 'button', class: 'cv-type' + (k === S.type ? ' is-active' : ''), html: icon(TYPES[k].ico) + '<span>' + TYPES[k].label + '</span>', data: { type: k } });
      b.addEventListener('click', () => {
        S.type = k;
        BZ.sfx.click();
        grid.querySelectorAll('.cv-type').forEach((n) => n.classList.toggle('is-active', n === b));
        hint.textContent = TYPES[k].hint + ' Tulis permintaanmu di chat, atau mulai manual.';
        manual.style.display = '';
        if (hooks.onType) hooks.onType(k);
      });
      grid.append(b);
    });
    const manual = el('button', { type: 'button', class: 'btn-ghost', text: 'Mulai manual dari template', style: S.type ? '' : 'display:none', on: { click: () => newManual(S.type) } });
    body.append(el('div', { class: 'cv-empty' }, el('h3', { text: 'CANVAS' }), hint, grid, manual));
  }

  function mount() {
    unmount();
    const body = $('#cv-body');
    body.innerHTML = '';
    body.scrollTop = 0;
    mountKey = curType() + '|' + S.tab + '|' + (isEmpty() ? 'e' : 'f');
    if (isEmpty()) { renderEmpty(body); return; }
    const v = views[curType()] || views.doc;
    inst = v.mount(body, ctxBase(!!S.draft));
  }

  function setTab(id) {
    if (S.tab === id) return;
    S.tab = id;
    tabsSig = '';
    renderTabs();
    mount();
  }

  function refresh(streaming) {
    chrome();
    const key = curType() + '|' + S.tab + '|' + (isEmpty() ? 'e' : 'f');
    if (!inst || key !== mountKey) mount();
    else inst.update(text(), { streaming: !!streaming, lang: curLang(), reset: true });
  }

  function setIdx(i) {
    if (S.draft) return;
    S.idx = clamp(i, 0, S.versions.length - 1);
    refresh(false);
    persist();
  }

  /* ------------------------------ Aksi publik ------------------------------ */
  function open(type) {
    if (type && TYPES[type] && isEmpty()) S.type = type;
    S.open = true;
    $('#stage').classList.add('canvas-open');
    refresh(!!S.draft);
    BZ.emit('canvas:open');
  }

  function close(silent) {
    if (!S.open) return;
    S.open = false;
    toggleFull(false);
    $('#stage').classList.remove('canvas-open');
    unmount();
    mountKey = '';
    if (hooks.onClose && !silent) hooks.onClose();
    BZ.emit('canvas:close');
  }

  function toggleFull(force) {
    S.full = typeof force === 'boolean' ? force : !S.full;
    $('#canvas-panel').classList.toggle('is-full', S.full);
    $('#cv-full').setAttribute('aria-pressed', String(S.full));
  }

  function newManual(type) {
    type = TYPES[type] ? type : 'doc';
    S.type = type; S.versions = [TEMPLATES[type]]; S.idx = 0; S.title = ''; S.lang = type === 'code' ? 'html' : ''; S.tab = null; tabsSig = '';
    open();
    S.tab = type === 'code' ? 'code' : S.tab;
    refresh(false);
    persist();
  }

  function reset() {
    S.type = null; S.title = ''; S.versions = []; S.idx = 0; S.lang = ''; S.tab = null; S.draft = null; S.working = false; tabsSig = '';
    if (S.open) refresh(false);
  }

  function restore(obj) {
    reset();
    if (obj && Array.isArray(obj.versions) && obj.versions.length && TYPES[obj.type]) {
      S.type = obj.type; S.title = obj.title || ''; S.versions = obj.versions.slice(-MAX_VERSIONS);
      S.idx = clamp(Number(obj.idx) || 0, 0, S.versions.length - 1); S.lang = obj.lang || '';
    }
    if (S.open) refresh(false);
    BZ.emit('canvas:restore', hasContent());
  }

  const hasContent = () => S.versions.length > 0;
  const serialize = () => (hasContent() ? { type: S.type, title: S.title, versions: S.versions.slice(), idx: S.idx, lang: S.lang } : null);

  /* ---- Streaming dari AI ---- */
  function beginStream(type) {
    type = TYPES[type] ? type : 'doc';
    S.draft = { type, title: '', lang: '', body: '' };
    S.working = true;
    S.tab = null; tabsSig = '';
    if (!S.open) { S.open = true; $('#stage').classList.add('canvas-open'); }
    refresh(true);
    BZ.emit('canvas:open');
  }

  function stream(p) {
    if (!p || !p.has) return;
    if (!S.draft) beginStream(S.type || 'doc');
    S.draft.title = p.title || S.draft.title;
    S.draft.lang = p.lang || S.draft.lang;
    S.draft.body = p.body;
    if (raf) return;
    raf = requestAnimationFrame(() => { raf = 0; if (S.draft) refresh(true); });
  }

  function endStream(p, commit) {
    cancelAnimationFrame(raf); raf = 0;
    const d = S.draft;
    S.draft = null; S.working = false;
    if (d && p && p.has) { d.title = p.title || d.title; d.lang = p.lang || d.lang; d.body = p.body; }
    if (commit !== false && d && d.body.trim()) {
      if (d.type !== S.type || !S.versions.length) { S.type = d.type; S.versions = []; }
      S.versions.push(d.body);
      if (S.versions.length > MAX_VERSIONS) S.versions.shift();
      S.idx = S.versions.length - 1;
      S.title = d.title || deriveTitle(d.body, d.type);
      S.lang = d.lang || '';
      S.tab = null; tabsSig = '';
      normTab();
      if (d.type === 'code' && isWeb(curLang())) S.tab = 'preview';
      if (hooks.onChange) hooks.onChange();
      BZ.sfx.win();
    }
    if (S.open) { tabsSig = ''; refresh(false); }
  }

  /* ---- Ekspor ---- */
  function fileInfo() {
    const t = text(), type = curType(), lang = curLang();
    const base = slug(S.title || deriveTitle(t, type));
    if (type === 'code') return { name: base + '.' + (EXT[lang] || 'txt'), data: t, mime: 'text/plain;charset=utf-8' };
    if (type === 'table') {
      const v = views.table;
      if (v && v.toCsv) return { name: base + '.csv', data: '﻿' + v.toCsv(t), mime: 'text/csv;charset=utf-8' };
    }
    if (type === 'quiz') return { name: base + '.json', data: t, mime: 'application/json' };
    return { name: base + '.md', data: t, mime: 'text/markdown;charset=utf-8' };
  }

  function init(h) {
    Object.assign(hooks, h || {});
    $('#cv-close').addEventListener('click', () => close());
    $('#cv-full').addEventListener('click', () => toggleFull());
    $('#cv-prev').addEventListener('click', () => setIdx(S.idx - 1));
    $('#cv-next').addEventListener('click', () => setIdx(S.idx + 1));
    $('#cv-copy').addEventListener('click', async () => { BZ.toast((await BZ.copyText(text())) ? 'Isi canvas disalin' : 'Gagal menyalin', 'ok'); });
    $('#cv-download').addEventListener('click', () => { const f = fileInfo(); BZ.download(f.name, f.data, f.mime); BZ.toast('Mengunduh ' + f.name); });
    $('#cv-title').addEventListener('input', (e) => { if (!S.draft) { S.title = e.target.value.slice(0, 80); persist(); } });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && S.full && !BZ.modals.stack.length) toggleFull(false); });
    chrome();
  }

  BZ.canvas = {
    init, open, close, toggle: () => (S.open ? close() : open()), isOpen: () => S.open, reset, restore, serialize, hasContent, newManual,
    getType: () => S.type, getText: () => (S.draft ? '' : S.versions[S.idx] || ''), getTitle: () => S.title,
    setType: (t) => { if (TYPES[t] && isEmpty()) { S.type = t; if (S.open) refresh(false); } },
    parseOutput, fallback, beginStream, stream, endStream, views, mountText, TYPES, state: S,
  };
})();
