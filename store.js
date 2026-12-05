'use strict';
/* ==========================================================================
   BAZZXX AI — lib/store.js
   Penyimpanan data berbasis file JSON (tanpa database, tanpa dependency):
   akun pengguna, sesi login, kuota harian, riwayat chat, dan file media.
   ========================================================================== */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ensureDir = (d) => fs.mkdirSync(d, { recursive: true });

function readJSON(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { return fallback; }
}

/* Tulis atomik: tulis ke file sementara lalu rename, supaya tidak korup saat crash. */
function writeAtomic(file, text) {
  const tmp = file + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, file);
}

/* Dokumen JSON dengan penyimpanan tertunda (debounce) agar disk tidak ditulis terus-menerus. */
class JsonDoc {
  constructor(file, fallback) {
    this.file = file;
    this.data = readJSON(file, fallback);
    this.timer = null;
  }
  save() {
    if (this.timer) return;
    this.timer = setTimeout(() => { this.timer = null; this.flush(); }, 300);
  }
  flush() {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    try { writeAtomic(this.file, JSON.stringify(this.data)); }
    catch (e) { console.error('[store] gagal menyimpan ' + this.file + ': ' + e.message); }
  }
}

module.exports = function createStore(cfg) {
  const dir = cfg.dataDir;
  ensureDir(dir);
  ensureDir(path.join(dir, 'chats'));
  ensureDir(path.join(dir, 'media'));

  const users = new JsonDoc(path.join(dir, 'users.json'), { users: {}, byName: {} });
  const sessions = new JsonDoc(path.join(dir, 'sessions.json'), {});
  const hashToken = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');

  /* ---------------------------- Password ---------------------------- */
  const scrypt = (pw, salt) => new Promise((resolve, reject) => {
    crypto.scrypt(pw, salt, 64, (err, key) => (err ? reject(err) : resolve(key)));
  });

  async function hashPassword(pw) {
    const salt = crypto.randomBytes(16);
    const key = await scrypt(pw, salt);
    return salt.toString('hex') + ':' + key.toString('hex');
  }

  async function checkPassword(pw, stored) {
    const parts = String(stored || '').split(':');
    if (parts.length !== 2) return false;
    const key = await scrypt(pw, Buffer.from(parts[0], 'hex'));
    const expected = Buffer.from(parts[1], 'hex');
    return expected.length === key.length && crypto.timingSafeEqual(expected, key);
  }

  /* ----------------------------- Pengguna ---------------------------- */
  const findByName = (name) => {
    const id = users.data.byName[String(name).toLowerCase()];
    return id ? users.data.users[id] || null : null;
  };
  const findById = (id) => users.data.users[id] || null;
  const countUsers = () => Object.keys(users.data.users).length;

  async function createUser(username, password) {
    const id = crypto.randomBytes(8).toString('hex');
    const user = {
      id, username,
      pass: await hashPassword(password),
      created: Date.now(), lastSeen: Date.now(),
      settings: {}, quota: null, chatIndex: {},
    };
    users.data.users[id] = user;
    users.data.byName[username.toLowerCase()] = id;
    users.save();
    return user;
  }

  const touch = (user) => { user.lastSeen = Date.now(); users.save(); };

  /* ------------------------------- Sesi ------------------------------ */
  function createSession(uid) {
    const token = crypto.randomBytes(32).toString('hex');
    sessions.data[hashToken(token)] = {
      uid, created: Date.now(), exp: Date.now() + cfg.sessionDays * 86400000,
    };
    sessions.save();
    return token;
  }

  function userByToken(token) {
    if (!token) return null;
    const key = hashToken(token);
    const s = sessions.data[key];
    if (!s) return null;
    if (s.exp < Date.now()) { delete sessions.data[key]; sessions.save(); return null; }
    return findById(s.uid);
  }

  function destroySession(token) {
    delete sessions.data[hashToken(token)];
    sessions.save();
  }

  function cleanupSessions() {
    const now = Date.now();
    let n = 0;
    for (const k of Object.keys(sessions.data)) {
      if (sessions.data[k].exp < now) { delete sessions.data[k]; n++; }
    }
    if (n) sessions.save();
    return n;
  }

  /* ------------------------------- Kuota ----------------------------- */
  const dayKey = () => new Date().toLocaleDateString('en-CA', { timeZone: cfg.timezone });

  function secondsToReset() {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: cfg.timezone, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
    }).formatToParts(new Date());
    const g = (t) => Number(parts.find((p) => p.type === t).value);
    return 86400 - (g('hour') * 3600 + g('minute') * 60 + g('second'));
  }

  function quotaOf(user) {
    const today = dayKey();
    if (!user.quota || user.quota.date !== today) user.quota = { date: today, used: 0 };
    const limit = cfg.dailyLimit;
    const used = user.quota.used;
    return {
      unlimited: limit <= 0,
      limit,
      used,
      remaining: limit <= 0 ? null : Math.max(0, limit - used),
      resetIn: secondsToReset(),
    };
  }

  function consumeQuota(user) {
    const q = quotaOf(user);
    if (!q.unlimited && q.remaining <= 0) return false;
    user.quota.used++;
    users.save();
    return true;
  }

  function refundQuota(user) {
    quotaOf(user);
    if (user.quota.used > 0) { user.quota.used--; users.save(); }
  }

  /* ------------------------------ Riwayat ---------------------------- */
  const CHAT_ID = /^[a-z0-9][a-z0-9_-]{5,47}$/;
  const isChatId = (id) => CHAT_ID.test(String(id));
  const userChatDir = (uid) => { const d = path.join(dir, 'chats', uid); ensureDir(d); return d; };

  const listChats = (user) => Object.values(user.chatIndex || {}).sort((a, b) => b.updated - a.updated);

  function getChat(user, id) {
    if (!isChatId(id)) return null;
    return readJSON(path.join(userChatDir(user.id), id + '.json'), null);
  }

  function saveChat(user, id, chat) {
    if (!isChatId(id)) throw new Error('ID chat tidak valid');
    writeAtomic(path.join(userChatDir(user.id), id + '.json'), JSON.stringify(chat));
    user.chatIndex = user.chatIndex || {};
    user.chatIndex[id] = {
      id, title: chat.title, updated: chat.updated, created: chat.created,
      count: chat.messages.length, mode: chat.mode || 'chat',
    };
    // Batasi 200 chat per pengguna: hapus yang paling lama.
    const all = listChats(user);
    for (const old of all.slice(200)) deleteChat(user, old.id);
    users.save();
  }

  function deleteChat(user, id) {
    if (!isChatId(id)) return false;
    try { fs.unlinkSync(path.join(userChatDir(user.id), id + '.json')); } catch (_) { /* sudah hilang */ }
    const had = !!(user.chatIndex && user.chatIndex[id]);
    if (had) delete user.chatIndex[id];
    users.save();
    return had;
  }

  function deleteAllChats(user) {
    for (const id of Object.keys(user.chatIndex || {})) deleteChat(user, id);
    user.chatIndex = {};
    users.save();
  }

  /* ------------------------------- Media ----------------------------- */
  const mediaDir = path.join(dir, 'media');

  function saveMedia(buffer, ext) {
    const name = crypto.randomBytes(9).toString('hex') + '.' + String(ext).replace(/[^a-z0-9]/gi, '').slice(0, 5);
    fs.writeFileSync(path.join(mediaDir, name), buffer);
    return name;
  }

  /* Hapus media lebih dari 30 hari supaya folder tidak membengkak. */
  function cleanupMedia(days = 30) {
    let n = 0;
    try {
      for (const f of fs.readdirSync(mediaDir)) {
        const p = path.join(mediaDir, f);
        if (Date.now() - fs.statSync(p).mtimeMs > days * 86400000) { fs.unlinkSync(p); n++; }
      }
    } catch (_) { /* abaikan */ }
    return n;
  }

  function flushAll() { users.flush(); sessions.flush(); }

  return {
    dir, mediaDir, hashPassword, checkPassword,
    findByName, findById, countUsers, createUser, touch,
    createSession, userByToken, destroySession, cleanupSessions,
    quotaOf, consumeQuota, refundQuota, dayKey,
    isChatId, listChats, getChat, saveChat, deleteChat, deleteAllChats,
    saveMedia, cleanupMedia, flushAll, saveUsers: () => users.save(),
  };
};
