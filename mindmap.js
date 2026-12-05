/* ==========================================================================
   BAZZXX AI — mindmap.js : Mind Map interaktif (SVG) untuk Canvas
   Pan, zoom (scroll / cubit), lipat cabang, ubah nama, tambah/hapus, ekspor PNG.
   ========================================================================== */
(function () {
  'use strict';
  const BZ = (window.BZ = window.BZ || {});
  const { el, clamp } = BZ;
  const NS = 'http://www.w3.org/2000/svg';
  const ROW = 50, GAP = 70, NODE_H = 34, MAX_W = 250, FONT = '600 13px "Space Grotesk", system-ui, sans-serif';

  /* ------------------------------ Parse / serialize ------------------------------ */
  const clean = (s) => String(s).replace(/\*\*|__|`/g, '').trim();

  function parse(src) {
    let root = null, stack = [];
    const ensureRoot = (t) => { root = { text: t, children: [] }; stack = [root]; };
    String(src || '').split('\n').forEach((ln) => {
      if (!ln.trim()) return;
      let m = ln.match(/^(\s*)(?:[-*+]|\d+[.)])\s+(.*)$/);
      let level, text;
      if (m) { level = Math.floor(m[1].replace(/\t/g, '  ').length / 2) + 1; text = clean(m[2]); }
      else if ((m = ln.match(/^\s*(#{1,6})\s+(.*)$/))) {
        if (!root) { ensureRoot(clean(m[2]) || 'Mind Map'); return; }
        level = m[1].length - 1 || 1; text = clean(m[2]);
      } else { level = 1; text = clean(ln); }
      if (!text) return;
      if (!root) ensureRoot('Mind Map');
      const pi = Math.min(level - 1, stack.length - 1);
      stack.length = pi + 1;
      const n = { text, children: [] };
      stack[pi].children.push(n);
      stack.push(n);
    });
    return root;
  }

  function serialize(root) {
    if (!root) return '';
    const out = ['# ' + root.text];
    (function rec(list, d) { list.forEach((n) => { out.push('  '.repeat(d) + '- ' + n.text); rec(n.children, d + 1); }); })(root.children, 0);
    return out.join('\n') + '\n';
  }

  /* ------------------------------ Layout ------------------------------ */
  const measureCtx = document.createElement('canvas').getContext('2d');
  function textWidth(t) { measureCtx.font = FONT; return measureCtx.measureText(t).width; }
  function fitText(t) {
    if (textWidth(t) <= MAX_W - 34) return t;
    let s = t;
    while (s.length > 1 && textWidth(s + '…') > MAX_W - 34) s = s.slice(0, -1);
    return s + '…';
  }

  function layout(root, collapsed) {
    const cols = [];
    let leaf = 0;
    const nodes = [], edges = [];
    (function walk(n, d, path, branch) {
      n.path = path; n.d = d; n.branch = branch; n.label = fitText(n.text);
      n.w = Math.max(84, Math.min(MAX_W, textWidth(n.label) + 34 + (n.children.length ? 14 : 0)));
      cols[d] = Math.max(cols[d] || 0, n.w);
      n.kids = collapsed.has(path) ? [] : n.children;
      nodes.push(n);
      if (!n.kids.length) { n.row = leaf++; }
      else {
        n.kids.forEach((k, i) => { walk(k, d + 1, path + '.' + i, d === 0 ? i : branch); edges.push([n, k]); });
        n.row = (n.kids[0].row + n.kids[n.kids.length - 1].row) / 2;
      }
    })(root, 0, '0', -1);
    const xs = [0];
    for (let d = 1; d < cols.length; d++) xs[d] = xs[d - 1] + cols[d - 1] + GAP;
    nodes.forEach((n) => { n.x = xs[n.d]; n.y = n.row * ROW; });
    return { nodes, edges, width: xs[xs.length - 1] + cols[cols.length - 1], height: Math.max(1, leaf) * ROW };
  }

  function findNode(root, path) {
    const idx = String(path).split('.').slice(1).map(Number);
    let n = root, parent = null;
    for (const i of idx) { if (!n || !n.children[i]) return null; parent = n; n = n.children[i]; }
    return n ? { node: n, parent, index: idx.length ? idx[idx.length - 1] : -1 } : null;
  }

  const branchColor = (b) => (b < 0 ? null : 'hsl(' + ((b * 67 + 262) % 360) + ',68%,56%)');

  /* ------------------------------ Tampilan ------------------------------ */
  BZ.canvas.views.mindmap = {
    defaultTab: 'map',
    tabs: () => [{ id: 'map', label: 'Peta' }, { id: 'outline', label: 'Outline' }],

    mount(host, ctx) {
      if (ctx.tab === 'outline') return BZ.canvas.mountText(host, ctx, 'mm-outline', '# Topik Utama\n- Cabang\n  - Anak');
      host.innerHTML = '';
      const cs = getComputedStyle(document.documentElement);
      const primary = cs.getPropertyValue('--primary').trim() || '#7c3aed';
      const text = cs.getPropertyValue('--text').trim() || '#fff';

      let root = parse(ctx.text), streaming = !!ctx.streaming, selected = '0', lastText = ctx.text;
      const collapsed = new Set();
      const view = { x: 0, y: 0, k: 1 };
      let lay = null;

      const wrap = el('div', { class: 'mm-wrap', tabindex: '0', 'aria-label': 'Mind map' });
      const svg = document.createElementNS(NS, 'svg');
      svg.setAttribute('class', 'mm-svg');
      const vp = document.createElementNS(NS, 'g');
      svg.append(vp);
      const bar = el('div', { class: 'mm-bar' });
      const hint = el('div', { class: 'mm-hint', text: 'Geser · scroll/cubit untuk zoom · klik dua kali untuk ubah' });
      wrap.append(svg, bar, hint);
      host.append(wrap);

      const S = (tag, attrs, parent) => {
        const n = document.createElementNS(NS, tag);
        for (const k of Object.keys(attrs || {})) n.setAttribute(k, attrs[k]);
        if (parent) parent.append(n);
        return n;
      };
      const applyView = () => vp.setAttribute('transform', 'translate(' + view.x + ' ' + view.y + ') scale(' + view.k + ')');

      function fit() {
        if (!lay) return;
        const W = wrap.clientWidth || 600, H = wrap.clientHeight || 400;
        const pad = 50;
        const k = clamp(Math.min((W - pad * 2) / lay.width, (H - pad * 2) / (lay.height + NODE_H)), 0.25, 1.3);
        view.k = k;
        view.x = (W - lay.width * k) / 2;
        view.y = (H - (lay.height - ROW + NODE_H) * k) / 2;
        applyView();
      }

      function zoomAt(f, cx, cy) {
        const k = clamp(view.k * f, 0.2, 3);
        const r = k / view.k;
        view.x = cx - (cx - view.x) * r;
        view.y = cy - (cy - view.y) * r;
        view.k = k;
        applyView();
      }

      function draw() {
        if (!root) { vp.innerHTML = ''; return; }
        lay = layout(root, collapsed);
        vp.innerHTML = '';
        const eg = S('g', {}, vp), ng = S('g', {}, vp);
        lay.edges.forEach(([a, b]) => {
          const x1 = a.x + a.w, y1 = a.y + NODE_H / 2, x2 = b.x, y2 = b.y + NODE_H / 2, mx = (x1 + x2) / 2;
          S('path', { class: 'mm-edge', d: 'M' + x1 + ' ' + y1 + ' C' + mx + ' ' + y1 + ' ' + mx + ' ' + y2 + ' ' + x2 + ' ' + y2, stroke: branchColor(b.branch), fill: 'none', 'stroke-width': 2.4, 'stroke-linecap': 'round', opacity: 0.75 }, eg);
        });
        lay.nodes.forEach((n) => {
          const g = S('g', { class: 'mm-node' + (n.path === selected ? ' sel' : ''), 'data-path': n.path, transform: 'translate(' + n.x + ' ' + n.y + ')' }, ng);
          const fill = n.d === 0 ? primary : branchColor(n.branch);
          S('rect', { width: n.w, height: NODE_H, rx: 12, fill, stroke: n.path === selected ? '#fff' : 'rgba(255,255,255,.35)', 'stroke-width': n.path === selected ? 3 : 1.4 }, g);
          const t = S('text', { x: 17, y: NODE_H / 2 + 4.5, fill: '#fff', 'font-size': 13, 'font-weight': 600, 'font-family': 'Space Grotesk, system-ui, sans-serif' }, g);
          t.textContent = n.label;
          if (n.label !== n.text) { const ti = S('title', {}, g); ti.textContent = n.text; }
          if (n.children.length) {
            const f = S('g', { class: 'mm-foldbtn', 'data-fold': n.path, transform: 'translate(' + (n.w - 14) + ' ' + NODE_H / 2 + ')' }, g);
            S('circle', { r: 8, fill: 'rgba(0,0,0,.28)' }, f);
            const ft = S('text', { class: 'mm-fold', y: 4, 'text-anchor': 'middle', fill: '#fff', 'font-size': 12, 'font-weight': 700 }, f);
            ft.textContent = collapsed.has(n.path) ? '+' + n.children.length : '−';
          }
        });
        vp.append(); applyView();
        updateBar();
      }

      function markSel() {
        svg.querySelectorAll('.mm-node').forEach((g) => {
          const on = g.getAttribute('data-path') === selected;
          g.classList.toggle('sel', on);
          const r = g.querySelector('rect');
          r.setAttribute('stroke', on ? '#fff' : 'rgba(255,255,255,.35)');
          r.setAttribute('stroke-width', on ? 3 : 1.4);
        });
      }

      function commit() { lastText = serialize(root); ctx.edit(lastText); draw(); }

      /* ---- Operasi ---- */
      function rename(path) {
        const f = findNode(root, path);
        const g = svg.querySelector('[data-path="' + path + '"]');
        if (!f || !g || streaming) return;
        const r = g.getBoundingClientRect(), wr = wrap.getBoundingClientRect();
        const inp = el('input', { class: 'mm-edit', value: f.node.text, maxlength: '80', 'aria-label': 'Ubah teks node',
          style: 'left:' + (r.left - wr.left) + 'px;top:' + (r.top - wr.top) + 'px;min-width:' + Math.max(110, r.width) + 'px;height:' + r.height + 'px' });
        wrap.append(inp);
        inp.focus(); inp.select();
        let closed = false;
        const end = (save) => {
          if (closed) return; closed = true;
          const v = inp.value.trim();
          inp.remove();
          if (save && v && v !== f.node.text) { f.node.text = v; commit(); }
          wrap.focus();
        };
        inp.addEventListener('blur', () => end(true));
        inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') end(true); else if (e.key === 'Escape') end(false); e.stopPropagation(); });
      }

      function addChild() {
        const f = findNode(root, selected);
        if (!f || streaming) return;
        collapsed.delete(selected);
        f.node.children.push({ text: 'Ide baru', children: [] });
        selected = selected + '.' + (f.node.children.length - 1);
        commit(); BZ.sfx.pop();
        rename(selected);
      }
      function addSibling() {
        const f = findNode(root, selected);
        if (!f || streaming) return;
        if (!f.parent) { addChild(); return; }
        f.parent.children.splice(f.index + 1, 0, { text: 'Ide baru', children: [] });
        selected = selected.replace(/\.\d+$/, '.' + (f.index + 1));
        commit(); BZ.sfx.pop();
        rename(selected);
      }
      function remove() {
        const f = findNode(root, selected);
        if (!f || streaming) return;
        if (!f.parent) { BZ.toast('Node utama tidak bisa dihapus'); return; }
        f.parent.children.splice(f.index, 1);
        selected = selected.replace(/\.\d+$/, '');
        commit(); BZ.sfx.pop();
      }

      function exportPng() {
        if (!lay) return;
        const pad = 40, W = Math.ceil(lay.width + pad * 2), H = Math.ceil(lay.height + NODE_H + pad * 2);
        const clone = svg.cloneNode(true);
        clone.setAttribute('xmlns', NS);
        clone.setAttribute('width', W); clone.setAttribute('height', H);
        clone.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
        clone.firstChild.setAttribute('transform', 'translate(' + pad + ' ' + pad + ')');
        clone.querySelectorAll('.sel rect').forEach((r) => { r.setAttribute('stroke', 'rgba(255,255,255,.35)'); r.setAttribute('stroke-width', '1.4'); });
        const bg = document.createElementNS(NS, 'rect');
        bg.setAttribute('width', W); bg.setAttribute('height', H); bg.setAttribute('fill', '#14102b');
        clone.insertBefore(bg, clone.firstChild);
        const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(clone)], { type: 'image/svg+xml;charset=utf-8' }));
        const img = new Image();
        img.onload = () => {
          const c = document.createElement('canvas');
          c.width = W * 2; c.height = H * 2;
          const g = c.getContext('2d');
          g.scale(2, 2); g.drawImage(img, 0, 0, W, H);
          URL.revokeObjectURL(url);
          c.toBlob((b) => { if (b) { BZ.download('mind-map-bazzxx.png', b); BZ.toast('Mind map diunduh sebagai PNG', 'ok'); } }, 'image/png');
        };
        img.onerror = () => { URL.revokeObjectURL(url); BZ.toast('Gagal mengekspor PNG', 'error'); };
        img.src = url;
      }

      /* ---- Toolbar ---- */
      const buttons = {};
      const add = (id, label, title, fn) => {
        buttons[id] = el('button', { type: 'button', title, 'aria-label': title, html: label, on: { click: (e) => { e.stopPropagation(); fn(); } } });
        bar.append(buttons[id]);
      };
      add('child', '+ Anak', 'Tambah anak (Tab)', addChild);
      add('sib', '+ Saudara', 'Tambah saudara (Enter)', addSibling);
      add('ren', 'Ubah', 'Ubah teks (F2)', () => rename(selected));
      add('del', 'Hapus', 'Hapus node (Delete)', remove);
      add('fit', '⤢', 'Pas ke layar', () => { fit(); BZ.sfx.click(); });
      add('zo', '−', 'Perkecil', () => zoomAt(0.8, wrap.clientWidth / 2, wrap.clientHeight / 2));
      add('zi', '+', 'Perbesar', () => zoomAt(1.25, wrap.clientWidth / 2, wrap.clientHeight / 2));
      add('png', 'PNG', 'Unduh sebagai gambar PNG', exportPng);
      function updateBar() { ['child', 'sib', 'ren', 'del'].forEach((k) => { buttons[k].disabled = streaming; }); }

      /* ---- Interaksi ---- */
      const pts = new Map();
      let moved = 0, pinch = 0;
      wrap.addEventListener('pointerdown', (e) => {
        if (e.target.closest('.mm-bar,.mm-edit')) return;
        pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
        moved = 0;
        wrap.classList.add('panning');
        if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = Math.hypot(a.x - b.x, a.y - b.y); }
      });
      wrap.addEventListener('pointermove', (e) => {
        const p = pts.get(e.pointerId);
        if (!p) return;
        const dx = e.clientX - p.x, dy = e.clientY - p.y;
        p.x = e.clientX; p.y = e.clientY;
        if (pts.size === 1) {
          view.x += dx; view.y += dy; moved += Math.abs(dx) + Math.abs(dy); applyView();
          // Tangkap pointer hanya saat benar-benar menggeser, agar klik pada node tetap sampai ke node.
          if (moved > 6 && !wrap.hasPointerCapture(e.pointerId)) { try { wrap.setPointerCapture(e.pointerId); } catch (_) { /* abaikan */ } }
        }
        else if (pts.size === 2) {
          const [a, b] = [...pts.values()];
          const d = Math.hypot(a.x - b.x, a.y - b.y);
          const r = wrap.getBoundingClientRect();
          if (pinch) zoomAt(d / pinch, (a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top);
          pinch = d; moved += 10;
        }
      });
      const up = (e) => { pts.delete(e.pointerId); pinch = 0; if (!pts.size) wrap.classList.remove('panning'); };
      wrap.addEventListener('pointerup', up);
      wrap.addEventListener('pointercancel', up);
      wrap.addEventListener('wheel', (e) => {
        e.preventDefault();
        const r = wrap.getBoundingClientRect();
        zoomAt(e.deltaY < 0 ? 1.12 : 0.89, e.clientX - r.left, e.clientY - r.top);
      }, { passive: false });

      svg.addEventListener('click', (e) => {
        if (moved > 6) return;
        const fold = e.target.closest('[data-fold]');
        if (fold) {
          const p = fold.getAttribute('data-fold');
          if (collapsed.has(p)) collapsed.delete(p); else collapsed.add(p);
          BZ.sfx.click(); draw();
          return;
        }
        const g = e.target.closest('.mm-node');
        if (g) { selected = g.getAttribute('data-path'); markSel(); BZ.sfx.click(); }
      });
      svg.addEventListener('dblclick', (e) => {
        const g = e.target.closest('.mm-node');
        if (g && !e.target.closest('[data-fold]')) { selected = g.getAttribute('data-path'); markSel(); rename(selected); }
      });
      wrap.addEventListener('keydown', (e) => {
        if (e.target.tagName === 'INPUT') return;
        if (e.key === 'Tab') { e.preventDefault(); addChild(); }
        else if (e.key === 'Enter') { e.preventDefault(); addSibling(); }
        else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); remove(); }
        else if (e.key === 'F2') { e.preventDefault(); rename(selected); }
      });
      const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => { if (!pts.size) fit(); }) : null;
      let firstFit = true;
      if (ro) ro.observe(wrap);

      if (!root) wrap.append(el('p', { class: 'tbl-empty', text: streaming ? 'AI sedang menyusun mind map…' : 'Belum ada mind map. Minta AI membuatnya, atau tulis outline di tab Outline.' }));
      draw();
      requestAnimationFrame(() => { fit(); firstFit = false; });
      void firstFit;

      return {
        update(t, o) {
          streaming = !!(o && o.streaming);
          if (t === lastText && !streaming) return;
          lastText = t;
          root = parse(t);
          if (!findNode(root || { children: [] }, selected)) selected = '0';
          const hole = wrap.querySelector('.tbl-empty');
          if (hole && root) hole.remove();
          draw();
          fit();
        },
        destroy() { if (ro) ro.disconnect(); },
      };
    },
  };
})();
