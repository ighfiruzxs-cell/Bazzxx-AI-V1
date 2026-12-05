/* ==========================================================================
   BAZZXX AI — markdown.js : renderer Markdown aman + penyorot sintaks
   Semua teks di-escape lebih dulu, jadi tidak ada celah XSS dari keluaran AI.
   ========================================================================== */
(function () {
  'use strict';
  const BZ = (window.BZ = window.BZ || {});
  const esc = BZ.esc;

  /* ---------------------------- Penyorot sintaks ---------------------------- */
  const KW = {
    js: 'break case catch class const continue debugger default delete do else export extends finally for from function if import in instanceof let new of return static super switch this throw try typeof var void while with yield async await null true false undefined',
    py: 'and as assert async await break class continue def del elif else except finally for from global if import in is lambda None nonlocal not or pass raise return try while with yield True False self print',
    java: 'abstract boolean break byte case catch char class const continue default do double else enum extends final finally float for func fn if implements import instanceof int interface let long mut new null package private protected public return short static struct super switch this throw throws try void volatile while true false var val',
    c: 'auto break case char const continue default do double else enum extern float for goto if inline int long register return short signed sizeof static struct switch typedef union unsigned void volatile while include define',
    css: 'important none auto inherit',
    sh: 'if then else elif fi for in do done while case esac function echo cd ls export sudo npm node git',
    sql: 'select from where insert into values update set delete create table join left right inner on group by order having limit and or not null as distinct SELECT FROM WHERE INSERT INTO VALUES UPDATE SET DELETE CREATE TABLE JOIN',
  };
  const FAMILY = {
    javascript: 'js', js: 'js', jsx: 'js', ts: 'js', typescript: 'js', tsx: 'js', node: 'js', json: 'js', php: 'js',
    python: 'py', py: 'py', java: 'java', kotlin: 'java', cs: 'java', csharp: 'java', go: 'java', rust: 'java', swift: 'java', dart: 'java',
    c: 'c', cpp: 'c', 'c++': 'c', h: 'c', bash: 'sh', shell: 'sh', sh: 'sh', zsh: 'sh', sql: 'sql', css: 'css', scss: 'css',
  };
  const STR = '("""[\\s\\S]*?"""|"(?:\\\\.|[^"\\\\\\n])*"|\'(?:\\\\.|[^\'\\\\\\n])*\'|`(?:\\\\.|[^`\\\\])*`)';
  const TAIL = '|(\\b\\d+(?:\\.\\d+)?\\b)|([A-Za-z_$][\\w$]*)';
  const RE_SLASH = new RegExp('(\\/\\/[^\\n]*|\\/\\*[\\s\\S]*?\\*\\/)|' + STR + TAIL, 'g');
  const RE_HASH = new RegExp('(#[^\\n]*)|' + STR + TAIL, 'g');
  const KWSET = {};
  Object.keys(KW).forEach((k) => { KWSET[k] = new Set(KW[k].split(' ')); });

  function hlHtml(code) {
    return esc(code).replace(/(&lt;!--[\s\S]*?--&gt;)|(&lt;\/?[a-zA-Z][\s\S]*?&gt;)/g, (m, c, tag) => {
      if (c) return '<span class="tk-c">' + c + '</span>';
      // Satu kali lintasan agar span yang sudah dibuat tidak diproses ulang.
      return tag.replace(/^(&lt;\/?)([\w:-]+)|(&quot;[\s\S]*?&quot;|&#39;[\s\S]*?&#39;)|([\w:@.-]+)(?==)/g,
        (x, open, name, str, attr) => (name ? open + '<span class="tk-t">' + name + '</span>'
          : str ? '<span class="tk-s">' + str + '</span>' : '<span class="tk-a">' + attr + '</span>'));
    });
  }

  function highlight(code, lang) {
    lang = String(lang || '').toLowerCase();
    if (/^(html|xml|svg|vue|htm)$/.test(lang)) return hlHtml(code);
    const fam = FAMILY[lang] || 'js';
    const re = fam === 'py' || fam === 'sh' ? RE_HASH : RE_SLASH;
    const kws = KWSET[fam];
    let out = '', last = 0, m;
    re.lastIndex = 0;
    while ((m = re.exec(code))) {
      out += esc(code.slice(last, m.index));
      last = re.lastIndex;
      if (m[1]) out += '<span class="tk-c">' + esc(m[1]) + '</span>';
      else if (m[2]) out += '<span class="tk-s">' + esc(m[2]) + '</span>';
      else if (m[3]) out += '<span class="tk-n">' + esc(m[3]) + '</span>';
      else if (m[4]) {
        const w = m[4];
        if (kws.has(w)) out += '<span class="tk-k">' + w + '</span>';
        else if (code[last] === '(') out += '<span class="tk-f">' + esc(w) + '</span>';
        else out += esc(w);
      }
      if (m[0].length === 0) re.lastIndex++;
    }
    return out + esc(code.slice(last));
  }

  /* -------------------------------- Inline -------------------------------- */
  function inline(src, opt) {
    const codes = [];
    let s = String(src).replace(/`([^`\n]+)`/g, (_, c) => { codes.push(c); return '\u0000' + (codes.length - 1) + '\u0000'; });
    s = esc(s);
    s = s.replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+|\/[^\s)]*)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
    s = s.replace(/(^|[\s(])(https?:\/\/[^\s<)]+[^\s<).,;:!?])/g, '$1<a href="$2" target="_blank" rel="noopener noreferrer">$2</a>');
    s = s.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>').replace(/__([^_\n]+)__/g, '<strong>$1</strong>');
    s = s.replace(/(^|[^*\w])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>').replace(/(^|[^_\w])_([^_\n]+)_(?![_\w])/g, '$1<em>$2</em>');
    s = s.replace(/~~([^~\n]+)~~/g, '<del>$1</del>');
    if (opt && opt.sources && opt.sources.length) {
      s = s.replace(/\[(\d{1,2})\](?!\()/g, (m, n) => {
        const src2 = opt.sources[Number(n) - 1];
        return src2 && /^https?:\/\//.test(src2.url)
          ? '<a class="cite" href="' + esc(src2.url) + '" target="_blank" rel="noopener noreferrer" title="' + esc(src2.title) + '">[' + n + ']</a>' : m;
      });
    }
    return s.replace(/\u0000(\d+)\u0000/g, (_, i) => '<code>' + esc(codes[Number(i)]) + '</code>');
  }

  /* ---------------------------------- Blok ---------------------------------- */
  const LIST_RE = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
  const isSep = (l) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l) && l.includes('-');
  const splitRow = (l) => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());

  function codeBlock(lang, code) {
    const label = lang || 'teks';
    return '<div class="codeblock"><div class="code-head"><span>' + esc(label) + '</span><button type="button" data-copy-code>' + BZ.icon('copy', 'sm') + ' Salin</button></div><pre><code>' + highlight(code, lang) + '</code></pre></div>';
  }

  function parseList(lines, i, opt) {
    const first = LIST_RE.exec(lines[i]);
    const base = first[1].replace(/\t/g, '  ').length;
    const ordered = /\d/.test(first[2]);
    const items = [];
    while (i < lines.length) {
      if (!lines[i].trim()) {
        let j = i;
        while (j < lines.length && !lines[j].trim()) j++;
        const nx = j < lines.length && LIST_RE.exec(lines[j]);
        if (nx && nx[1].replace(/\t/g, '  ').length >= base) { i = j; continue; }
        break;
      }
      const m = LIST_RE.exec(lines[i]);
      if (!m) break;
      const ind = m[1].replace(/\t/g, '  ').length;
      if (ind < base) break;
      if (ind > base && items.length) {
        const sub = parseList(lines, i, opt);
        items[items.length - 1].sub += sub.html;
        i = sub.next;
        continue;
      }
      let text = m[3], task = null;
      const t = /^\[( |x|X)\]\s+(.*)$/.exec(text);
      if (t) { task = t[1] !== ' '; text = t[2]; }
      items.push({ text, task, sub: '' });
      i++;
      while (i < lines.length && lines[i].trim() && !LIST_RE.test(lines[i]) && /^\s{2,}\S/.test(lines[i])) { items[items.length - 1].text += ' ' + lines[i].trim(); i++; }
    }
    const tag = ordered ? 'ol' : 'ul';
    const html = '<' + tag + '>' + items.map((it) =>
      '<li' + (it.task !== null ? ' class="task"' : '') + '>' +
      (it.task !== null ? '<input type="checkbox" disabled' + (it.task ? ' checked' : '') + '> ' : '') + inline(it.text, opt) + it.sub + '</li>').join('') + '</' + tag + '>';
    return { html, next: i };
  }

  function render(src, opt) {
    const lines = String(src == null ? '' : src).replace(/\r\n?/g, '\n').split('\n');
    const out = [];
    let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      let m = /^\s*(```|~~~)\s*([\w+#.-]*)\s*$/.exec(line);
      if (m) {
        const buf = [];
        i++;
        while (i < lines.length && !/^\s*(```|~~~)\s*$/.test(lines[i])) buf.push(lines[i++]);
        i++;
        out.push(codeBlock(m[2], buf.join('\n')));
        continue;
      }
      if (!line.trim()) { i++; continue; }
      m = /^(#{1,4})\s+(.*?)\s*#*\s*$/.exec(line);
      if (m) { out.push('<h' + m[1].length + '>' + inline(m[2], opt) + '</h' + m[1].length + '>'); i++; continue; }
      if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { out.push('<hr>'); i++; continue; }
      if (/^\s*>/.test(line)) {
        const buf = [];
        while (i < lines.length && /^\s*>/.test(lines[i])) buf.push(lines[i++].replace(/^\s*>\s?/, ''));
        out.push('<blockquote>' + render(buf.join('\n'), opt) + '</blockquote>');
        continue;
      }
      if (line.includes('|') && i + 1 < lines.length && isSep(lines[i + 1])) {
        const head = splitRow(line);
        i += 2;
        const rows = [];
        while (i < lines.length && lines[i].includes('|') && lines[i].trim()) rows.push(splitRow(lines[i++]));
        out.push('<div class="table-wrap"><table><thead><tr>' + head.map((c) => '<th>' + inline(c, opt) + '</th>').join('') + '</tr></thead><tbody>' +
          rows.map((r) => '<tr>' + head.map((_, k) => '<td>' + inline(r[k] || '', opt) + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>');
        continue;
      }
      if (LIST_RE.test(line)) { const r = parseList(lines, i, opt); out.push(r.html); i = r.next; continue; }
      const buf = [line];
      i++;
      while (i < lines.length && lines[i].trim() && !/^\s*(```|~~~|#{1,4}\s|>)/.test(lines[i]) && !LIST_RE.test(lines[i]) &&
        !(lines[i].includes('|') && i + 1 < lines.length && isSep(lines[i + 1]))) buf.push(lines[i++]);
      out.push('<p>' + buf.map((l) => inline(l, opt)).join('<br>') + '</p>');
    }
    return out.join('\n');
  }

  /* Hapus pagar kode yang membungkus seluruh isi (untuk keluaran canvas). */
  function stripFence(t) {
    const m = /^\s*```([\w+#.-]*)[ \t]*\n([\s\S]*?)\n?```\s*$/.exec(t);
    return m ? { text: m[2], lang: m[1] } : { text: t, lang: '' };
  }

  /* Teks polos dari Markdown (untuk dibacakan / disalin). */
  function toPlain(src) {
    return String(src).replace(/```[\s\S]*?```/g, ' (blok kode) ').replace(/`([^`]+)`/g, '$1').replace(/[*_~#>]+/g, '')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/\s+/g, ' ').trim();
  }

  BZ.md = { render, inline, highlight, stripFence, toPlain };
})();
