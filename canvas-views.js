/* ==========================================================================
   BAZZXX AI — canvas-views.js : tampilan Tabel, Checklist, dan Kuis untuk Canvas
   ========================================================================== */
(function () {
  'use strict';
  const BZ = (window.BZ = window.BZ || {});
  const { el, icon, clamp } = BZ;
  const V = BZ.canvas.views;

  /* ======================================================================
     TABEL
     ====================================================================== */
  function splitRow(line) {
    let s = line.trim();
    if (s.startsWith('|')) s = s.slice(1);
    if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
    const cells = [];
    let cur = '';
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (c === '\\' && s[i + 1] === '|') { cur += '|'; i++; }
      else if (c === '|') { cells.push(cur.trim()); cur = ''; }
      else cur += c;
    }
    cells.push(cur.trim());
    return cells;
  }

  function parseTable(md) {
    const lines = String(md || '').split('\n').filter((l) => l.trim().startsWith('|'));
    const rows = [];
    for (const l of lines) {
      if (/^\s*\|?[\s:|-]+\|?\s*$/.test(l) && /-/.test(l)) continue; // baris pemisah |---|---|
      rows.push(splitRow(l));
    }
    if (!rows.length) return { head: [], rows: [] };
    const head = rows.shift();
    const n = head.length;
    rows.forEach((r) => { while (r.length < n) r.push(''); if (r.length > n) r.length = n; });
    return { head, rows };
  }

  const mdCell = (v) => String(v == null ? '' : v).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
  function tableToMd(t) {
    if (!t.head.length) return '';
    return '| ' + t.head.map(mdCell).join(' | ') + ' |\n|' + t.head.map(() => '---').join('|') + '|\n' +
      t.rows.map((r) => '| ' + r.map(mdCell).join(' | ') + ' |').join('\n') + (t.rows.length ? '\n' : '');
  }
  function tableToCsv(md) {
    const t = parseTable(md);
    const q = (v) => '"' + String(v).replace(/"/g, '""') + '"';
    return [t.head].concat(t.rows).map((r) => r.map(q).join(',')).join('\r\n');
  }

  V.table = {
    defaultTab: 'table',
    tabs: () => [{ id: 'table', label: 'Tabel' }, { id: 'md', label: 'Markdown' }],
    toCsv: tableToCsv,
    mount(host, ctx) {
      if (ctx.tab === 'md') return BZ.canvas.mountText(host, ctx, 'mm-outline', '| Kolom A | Kolom B |\n|---|---|\n| isi | isi |');
      host.innerHTML = '';
      let model = parseTable(ctx.text), streaming = !!ctx.streaming, sortCol = -1, sortDir = 1, filter = '';
      const tools = el('div', { class: 'tbl-tools' });
      const wrap = el('div', { class: 'tbl-wrap' });
      host.append(tools, wrap);
      const commit = () => ctx.edit(tableToMd(model));

      const search = el('input', { class: 'tbl-search', type: 'search', placeholder: 'Cari di tabel…', 'aria-label': 'Cari di tabel' });
      search.addEventListener('input', () => { filter = search.value.trim().toLowerCase(); applyFilter(); });
      const btn = (label, fn, cls) => el('button', { type: 'button', class: 'btn-ghost sm' + (cls ? ' ' + cls : ''), html: label, on: { click: fn } });
      tools.append(
        btn('+ Baris', () => { if (!model.head.length) return; model.rows.push(model.head.map(() => '')); commit(); build(); BZ.sfx.pop(); }),
        btn('+ Kolom', () => { if (!model.head.length) return; model.head.push('Kolom ' + (model.head.length + 1)); model.rows.forEach((r) => r.push('')); commit(); build(); BZ.sfx.pop(); }),
        btn(icon('copy', 'sm') + ' Salin Markdown', async () => { BZ.toast((await BZ.copyText(tableToMd(model))) ? 'Tabel disalin sebagai Markdown' : 'Gagal menyalin', 'ok'); }),
        search
      );

      function applyFilter() {
        wrap.querySelectorAll('tbody tr').forEach((tr) => {
          const t = tr.textContent + Array.from(tr.querySelectorAll('input')).map((i) => i.value).join(' ');
          tr.style.display = !filter || t.toLowerCase().includes(filter) ? '' : 'none';
        });
      }

      function sortBy(c) {
        sortDir = sortCol === c ? -sortDir : 1;
        sortCol = c;
        const num = (v) => { const n = parseFloat(String(v).replace(/[^\d.,-]/g, '').replace(',', '.')); return Number.isNaN(n) ? null : n; };
        model.rows.sort((a, b) => {
          const x = num(a[c]), y = num(b[c]);
          const r = x !== null && y !== null ? x - y : String(a[c]).localeCompare(String(b[c]), 'id', { numeric: true, sensitivity: 'base' });
          return r * sortDir;
        });
        commit(); build(); BZ.sfx.click();
      }

      function renameHead(th, c) {
        const inp = el('input', { value: model.head[c], 'aria-label': 'Nama kolom' });
        th.textContent = '';
        th.append(inp);
        inp.focus(); inp.select();
        const done = () => { model.head[c] = inp.value.trim() || model.head[c]; commit(); build(); };
        inp.addEventListener('blur', done);
        inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') inp.blur(); if (e.key === 'Escape') { inp.value = model.head[c]; inp.blur(); } });
      }

      function build() {
        wrap.innerHTML = '';
        if (!model.head.length) {
          wrap.append(el('p', { class: 'tbl-empty', text: streaming ? 'AI sedang menyusun tabel…' : 'Belum ada tabel. Minta AI membuatnya, atau tulis di tab Markdown.' }));
          return;
        }
        const thead = el('thead', null, el('tr', null, model.head.map((h, c) => {
          const th = el('th', { title: 'Klik untuk mengurutkan · klik dua kali untuk mengganti nama', text: h + (sortCol === c ? (sortDir > 0 ? ' ▲' : ' ▼') : '') });
          th.addEventListener('click', () => { if (!streaming) sortBy(c); });
          th.addEventListener('dblclick', () => { if (!streaming) renameHead(th, c); });
          return th;
        }).concat([el('th', { class: 'tbl-x', 'aria-label': 'Aksi' })])));
        const tbody = el('tbody');
        model.rows.forEach((row, r) => {
          const tr = el('tr', null, row.map((v, c) => {
            const inp = el('input', { value: v, 'aria-label': model.head[c] + ', baris ' + (r + 1) });
            if (streaming) inp.readOnly = true;
            inp.addEventListener('input', () => { model.rows[r][c] = inp.value; commit(); });
            return el('td', null, inp);
          }));
          tr.append(el('td', { class: 'tbl-x' }, el('button', { type: 'button', class: 'tbl-del', title: 'Hapus baris', 'aria-label': 'Hapus baris', text: '×', on: { click: () => { model.rows.splice(r, 1); commit(); build(); BZ.sfx.pop(); } } })));
          tbody.append(tr);
        });
        wrap.append(el('table', null, thead, tbody));
        applyFilter();
      }
      build();
      return {
        update(t, o) { streaming = !!(o && o.streaming); model = parseTable(t); build(); if (streaming) host.scrollTop = host.scrollHeight; },
        destroy() { /* tidak ada */ },
      };
    },
  };

  /* ======================================================================
     CHECKLIST
     ====================================================================== */
  function parseChecklist(md) {
    const blocks = [], items = [];
    String(md || '').split('\n').forEach((ln, i) => {
      let m;
      if ((m = ln.match(/^\s*#\s+(.*)$/))) blocks.push({ t: 'h1', text: m[1] });
      else if ((m = ln.match(/^\s*#{2,4}\s+(.*)$/))) blocks.push({ t: 'h2', text: m[1] });
      else if ((m = ln.match(/^\s*[-*+]\s+\[([ xX])\]\s+(.*)$/))) { const it = { t: 'item', line: i, done: m[1] !== ' ', text: m[2] }; blocks.push(it); items.push(it); }
      else if (ln.trim()) blocks.push({ t: 'p', text: ln.trim().replace(/^[-*+]\s+/, '') });
    });
    return { blocks, items };
  }

  V.checklist = {
    defaultTab: 'list',
    tabs: () => [{ id: 'list', label: 'Daftar' }, { id: 'md', label: 'Markdown' }],
    mount(host, ctx) {
      if (ctx.tab === 'md') return BZ.canvas.mountText(host, ctx, 'mm-outline', '# Judul\n\n## Bagian\n- [ ] tugas');
      host.innerHTML = '';
      let text = ctx.text, streaming = !!ctx.streaming, celebrated = false;
      const wrap = el('div', { class: 'ck-wrap' });
      host.append(wrap);

      const write = (lines) => { text = lines.join('\n'); ctx.edit(text); };

      function build() {
        const { blocks, items } = parseChecklist(text);
        wrap.innerHTML = '';
        if (!blocks.length) {
          wrap.append(el('p', { class: 'tbl-empty', text: streaming ? 'AI sedang menyusun daftar…' : 'Belum ada tugas. Tambahkan di bawah atau minta AI membuatnya.' }));
        }
        const done = items.filter((i) => i.done).length;
        const bar = el('div', { class: 'ck-progress' }, el('i'));
        const count = el('div', { class: 'ck-count' });
        const upd = () => {
          const d = items.filter((i) => i.done).length;
          bar.firstChild.style.width = (items.length ? (d / items.length) * 100 : 0) + '%';
          count.textContent = d + ' dari ' + items.length + ' selesai' + (items.length && d === items.length ? ' 🎉' : '');
        };
        let placedBar = false;
        const putBar = () => { if (!placedBar) { wrap.append(bar, count); placedBar = true; } };
        blocks.forEach((b) => {
          if (b.t === 'h1') { wrap.append(el('h2', { html: BZ.md.inline(b.text) })); putBar(); }
          else if (b.t === 'h2') { putBar(); wrap.append(el('h3', { html: BZ.md.inline(b.text) })); }
          else if (b.t === 'p') { putBar(); wrap.append(el('p', { class: 'ck-note', html: BZ.md.inline(b.text) })); }
          else {
            putBar();
            const row = el('div', { class: 'ck-item' + (b.done ? ' done' : ''), role: 'checkbox', 'aria-checked': String(b.done), tabindex: '0' },
              el('i', { class: 'ck-box' }), el('span', { html: BZ.md.inline(b.text) }),
              el('button', { type: 'button', class: 'tbl-del', title: 'Hapus tugas', 'aria-label': 'Hapus tugas', text: '×' }));
            const toggle = () => {
              if (streaming) return;
              const lines = text.split('\n');
              b.done = !b.done;
              lines[b.line] = lines[b.line].replace(/\[( |x|X)\]/, b.done ? '[x]' : '[ ]');
              write(lines);
              row.classList.toggle('done', b.done);
              row.setAttribute('aria-checked', String(b.done));
              upd();
              BZ.sfx.pop();
              const all = items.length && items.every((i) => i.done);
              if (all && !celebrated) { celebrated = true; BZ.sfx.win(); const r = row.getBoundingClientRect(); BZ.fx.confetti(r.left + r.width / 2, r.top); }
              if (!all) celebrated = false;
            };
            row.addEventListener('click', (e) => {
              if (e.target.closest('.tbl-del')) {
                if (streaming) return;
                const lines = text.split('\n');
                lines.splice(b.line, 1);
                write(lines); build(); BZ.sfx.pop();
              } else toggle();
            });
            row.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); toggle(); } });
            wrap.append(row);
          }
        });
        putBar();
        upd();
        if (done === items.length && items.length) celebrated = true;

        const add = el('form', { class: 'ck-add' });
        const inp = el('input', { type: 'text', placeholder: 'Tambah tugas baru…', maxlength: '160', 'aria-label': 'Tugas baru' });
        add.append(inp, el('button', { type: 'submit', class: 'btn-primary sm', text: 'Tambah' }));
        add.addEventListener('submit', (e) => {
          e.preventDefault();
          const v = inp.value.trim();
          if (!v || streaming) return;
          const lines = text.replace(/\s+$/, '').split('\n');
          let at = -1;
          lines.forEach((l, i) => { if (/^\s*[-*+]\s+\[[ xX]\]/.test(l)) at = i; });
          lines.splice(at < 0 ? lines.length : at + 1, 0, '- [ ] ' + v);
          write(lines.concat(['']));
          build(); BZ.sfx.pop();
          const again = wrap.querySelector('.ck-add input');
          if (again) again.focus();
        });
        wrap.append(add);
      }
      build();
      return {
        update(t, o) { streaming = !!(o && o.streaming); text = t; build(); if (streaming) host.scrollTop = host.scrollHeight; },
        destroy() { /* tidak ada */ },
      };
    },
  };

  /* ======================================================================
     KUIS
     ====================================================================== */
  function parseQuiz(src) {
    let s = String(src || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
    const a = s.indexOf('['), b = s.lastIndexOf(']');
    if (a < 0 || b <= a) return null;
    s = s.slice(a, b + 1).replace(/,\s*([\]}])/g, '$1');
    try {
      const arr = JSON.parse(s);
      if (!Array.isArray(arr)) return null;
      const out = arr.filter((x) => x && typeof x.q === 'string' && Array.isArray(x.options) && x.options.length >= 2)
        .map((x) => ({ q: x.q, options: x.options.slice(0, 6).map(String), answer: clamp(parseInt(x.answer, 10) || 0, 0, Math.min(5, x.options.length - 1)), explain: typeof x.explain === 'string' ? x.explain : '' }));
      return out.length ? out : null;
    } catch (_) { return null; }
  }

  V.quiz = {
    defaultTab: 'play',
    tabs: () => [{ id: 'play', label: 'Main' }, { id: 'json', label: 'JSON' }],
    mount(host, ctx) {
      if (ctx.tab === 'json') return BZ.canvas.mountText(host, ctx, 'mm-outline', '[{"q":"…","options":["A","B"],"answer":0,"explain":"…"}]');
      host.innerHTML = '';
      let questions = parseQuiz(ctx.text), streaming = !!ctx.streaming, sig = ctx.text.length + ':' + ctx.text.slice(0, 40);
      let st = { i: 0, score: 0, picked: -1, done: false };
      const box = el('div', { class: 'qz-wrap' });
      host.append(box);
      const letters = 'ABCDEF';

      function pick(n) {
        const q = questions[st.i];
        if (st.picked >= 0 || !q || n >= q.options.length) return;
        st.picked = n;
        if (n === q.answer) { st.score++; BZ.sfx.win(); } else BZ.sfx.error();
        draw();
      }

      function draw() {
        box.innerHTML = '';
        if (!questions) {
          const n = (String(ctx.text).match(/"q"\s*:/g) || []).length;
          box.append(el('div', { class: 'qz-result' }, el('p', { text: streaming ? 'AI sedang menyusun soal… (' + n + ' soal tertulis)' : 'Isi kuis belum valid. Periksa tab JSON, atau minta AI membuat ulang.' })));
          return;
        }
        if (streaming) {
          box.append(el('div', { class: 'qz-result' }, el('p', { text: 'AI sedang menyusun ' + questions.length + '+ soal…' })));
          return;
        }
        if (st.done) {
          const pct = Math.round((st.score / questions.length) * 100);
          box.append(el('div', { class: 'qz-result' },
            el('div', { class: 'qz-top' }, el('span', { text: 'HASIL' })),
            el('div', { class: 'qz-score', text: st.score + '/' + questions.length }),
            el('p', { text: pct >= 80 ? 'Luar biasa! Kamu menguasainya. 🚀' : pct >= 50 ? 'Lumayan! Coba lagi untuk skor lebih tinggi.' : 'Jangan menyerah — ulangi dan kamu pasti membaik. 💪' }),
            el('div', { class: 'chips', style: 'justify-content:center;margin-top:14px' },
              el('button', { type: 'button', class: 'btn-primary', text: 'Ulangi kuis', on: { click: () => { st = { i: 0, score: 0, picked: -1, done: false }; draw(); } } }),
              el('button', { type: 'button', class: 'btn-ghost', text: 'Acak soal', on: { click: () => { questions = questions.slice().sort(() => Math.random() - 0.5); st = { i: 0, score: 0, picked: -1, done: false }; draw(); } } }))));
          if (pct >= 80) { const r = box.getBoundingClientRect(); BZ.fx.confetti(r.left + r.width / 2, r.top + 60); }
          return;
        }
        const q = questions[st.i];
        box.append(
          el('div', { class: 'qz-top' }, el('span', { text: 'SOAL ' + (st.i + 1) + '/' + questions.length }), el('span', { text: 'SKOR ' + st.score })),
          el('h3', { class: 'qz-q', text: q.q })
        );
        q.options.forEach((o, n) => {
          const b = el('button', { type: 'button', class: 'qz-opt', html: '<b>' + letters[n] + '</b><span></span>' });
          b.lastChild.textContent = o;
          if (st.picked >= 0) {
            b.disabled = true;
            if (n === q.answer) b.classList.add('ok');
            else if (n === st.picked) b.classList.add('no');
          }
          b.addEventListener('click', () => pick(n));
          box.append(b);
        });
        if (st.picked >= 0) {
          const ok = st.picked === q.answer;
          box.append(
            el('div', { class: 'qz-explain' }, el('b', { text: ok ? '✓ Benar! ' : '✗ Kurang tepat. Jawaban: ' + letters[q.answer] + '. ' }), q.explain || ''),
            el('button', { type: 'button', class: 'btn-primary', text: st.i + 1 >= questions.length ? 'Lihat hasil' : 'Soal berikutnya →', on: { click: () => { if (st.i + 1 >= questions.length) st.done = true; else { st.i++; st.picked = -1; } BZ.sfx.click(); draw(); } } })
          );
        }
      }

      const onKey = (e) => {
        if (!BZ.canvas.isOpen() || e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test((e.target || {}).tagName || '')) return;
        const n = letters.indexOf(String(e.key).toUpperCase());
        if (String(e.key).length === 1 && n >= 0 && !st.done && !streaming) pick(n);
        else if (/^[1-6]$/.test(e.key) && !st.done && !streaming) pick(Number(e.key) - 1);
      };
      document.addEventListener('keydown', onKey);
      draw();
      return {
        update(t, o) {
          streaming = !!(o && o.streaming);
          ctx.text = t;
          const ns = t.length + ':' + t.slice(0, 40);
          questions = parseQuiz(t);
          if (ns !== sig && !streaming) { st = { i: 0, score: 0, picked: -1, done: false }; }
          sig = ns;
          draw();
        },
        destroy() { document.removeEventListener('keydown', onKey); },
      };
    },
  };

  /* CSS kecil yang hanya dipakai file ini */
  BZ.canvasViewsReady = true;
  void icon;
})();
