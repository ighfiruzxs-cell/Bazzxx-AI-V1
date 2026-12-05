/* ==========================================================================
   BAZZXX AI — api.js : klien backend (REST + streaming SSE)
   ========================================================================== */
(function () {
  'use strict';
  const BZ = (window.BZ = window.BZ || {});

  class ApiError extends Error {
    constructor(message, status) { super(message); this.name = 'ApiError'; this.status = status || 0; }
  }
  const OFFLINE_MSG = 'Tidak bisa terhubung ke backend. Pastikan server menyala: jalankan "node server.js" lalu muat ulang halaman.';

  const api = {
    token: BZ.store.get('token', null),

    setToken(t) {
      this.token = t || null;
      if (t) BZ.store.set('token', t); else BZ.store.del('token');
    },

    headers(json) {
      const h = {};
      if (json) h['Content-Type'] = 'application/json';
      if (this.token) h.Authorization = 'Bearer ' + this.token;
      return h;
    },

    async request(method, path, body, opt) {
      opt = opt || {};
      let res;
      try {
        res = await fetch(path, { method, headers: this.headers(body !== undefined), body: body !== undefined ? JSON.stringify(body) : undefined, signal: opt.signal });
      } catch (e) {
        if (e && e.name === 'AbortError') throw e;
        throw new ApiError(OFFLINE_MSG, 0);
      }
      let data = null;
      try { data = await res.json(); } catch (_) { /* tanpa isi */ }
      if (!res.ok) {
        if (res.status === 401 && this.token && !opt.quiet401) BZ.emit('auth:expired');
        throw new ApiError((data && data.error) || 'Server error (' + res.status + ')', res.status);
      }
      return data;
    },

    health: () => api.request('GET', '/api/health'),
    login: (username, password) => api.request('POST', '/api/auth/login', { username, password }, { quiet401: true }),
    logout: () => api.request('POST', '/api/auth/logout', {}, { quiet401: true }).catch(() => null),
    me: () => api.request('GET', '/api/me'),
    saveSettings: (s) => api.request('PUT', '/api/settings', s),
    listChats: () => api.request('GET', '/api/chats'),
    getChat: (id) => api.request('GET', '/api/chats/' + encodeURIComponent(id)),
    putChat: (id, chat) => api.request('PUT', '/api/chats/' + encodeURIComponent(id), chat),
    deleteChat: (id) => api.request('DELETE', '/api/chats/' + encodeURIComponent(id)),
    deleteAllChats: () => api.request('DELETE', '/api/chats'),
    image: (payload, signal) => api.request('POST', '/api/image', payload, { signal }),

    /* Chat streaming: handlers = { meta, status, sources, engine, reasoning, delta, done, error } */
    async chatStream(payload, handlers, signal) {
      let res;
      try {
        res = await fetch('/api/chat', { method: 'POST', headers: this.headers(true), body: JSON.stringify(payload), signal });
      } catch (e) {
        if (e && e.name === 'AbortError') throw e;
        throw new ApiError(OFFLINE_MSG, 0);
      }
      if (!res.ok) {
        let d = null;
        try { d = await res.json(); } catch (_) { /* abaikan */ }
        if (res.status === 401 && this.token) BZ.emit('auth:expired');
        throw new ApiError((d && d.error) || 'Server error (' + res.status + ')', res.status);
      }
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true }).replace(/\r/g, '');
        let idx;
        while ((idx = buf.indexOf('\n\n')) >= 0) {
          const frame = buf.slice(0, idx);
          buf = buf.slice(idx + 2);
          let ev = 'message', data = '';
          for (const line of frame.split('\n')) {
            if (line.startsWith('event:')) ev = line.slice(6).trim();
            else if (line.startsWith('data:')) data += line.slice(5).trim();
          }
          if (!data || !handlers[ev]) continue;
          try { handlers[ev](JSON.parse(data)); } catch (e) { console.error('handler SSE', ev, e); }
        }
      }
    },
  };

  BZ.api = api;
  BZ.ApiError = ApiError;
})();
