'use strict';
/*
 * 数据与文件夹。所有订单数据在 SQLite 里，所有文件就是归档目录里的普通文件：
 *   归档目录/计算机类/L261216A-题目/开题报告/1216-开题报告-题目.docx
 * 以下划线开头的目录归系统使用：_系统数据（数据库、备份）、_回收站（删掉的东西都先到这里）。
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { EventEmitter } = require('node:events');
const { DatabaseSync } = require('node:sqlite');
const R = require('../ui/rules.js');

const SYS = '_系统数据';
const TRASH = '_回收站';

class UserError extends Error {
  constructor(message, status = 400, extra) { super(message); this.status = status; this.extra = extra; }
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL, category TEXT NOT NULL, major TEXT NOT NULL DEFAULT '', title TEXT NOT NULL DEFAULT '',
  final_title TEXT NOT NULL DEFAULT '', client TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '',
  intake_date TEXT NOT NULL DEFAULT '', deadline TEXT NOT NULL DEFAULT '', checked_date TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active', tags TEXT NOT NULL DEFAULT '[]', items TEXT NOT NULL DEFAULT '{}', extra TEXT NOT NULL DEFAULT '{}',
  folder TEXT NOT NULL, trash TEXT NOT NULL DEFAULT '', deleted INTEGER NOT NULL DEFAULT 0, seq INTEGER NOT NULL, pos REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL, created_by TEXT NOT NULL, updated_at TEXT NOT NULL, updated_by TEXT NOT NULL, done_date TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS files (
  id INTEGER PRIMARY KEY AUTOINCREMENT, order_id INTEGER NOT NULL REFERENCES orders(id),
  type TEXT NOT NULL, subdir TEXT NOT NULL DEFAULT '', name TEXT NOT NULL, original TEXT NOT NULL DEFAULT '',
  size INTEGER NOT NULL, mtime INTEGER NOT NULL, rev INTEGER NOT NULL DEFAULT 1,
  note TEXT NOT NULL DEFAULT '', trash TEXT NOT NULL DEFAULT '', missing INTEGER NOT NULL DEFAULT 0, deleted INTEGER NOT NULL DEFAULT 0, seq INTEGER NOT NULL,
  uploaded_at TEXT NOT NULL, uploaded_by TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS files_order ON files(order_id, deleted);
CREATE INDEX IF NOT EXISTS files_seq ON files(seq);
CREATE INDEX IF NOT EXISTS orders_seq ON orders(seq);
CREATE TABLE IF NOT EXISTS asks (
  id INTEGER PRIMARY KEY AUTOINCREMENT, order_id INTEGER NOT NULL REFERENCES orders(id),
  type TEXT NOT NULL DEFAULT '', what TEXT NOT NULL DEFAULT '', said TEXT NOT NULL DEFAULT '', src TEXT NOT NULL DEFAULT '', tag TEXT NOT NULL DEFAULT '',
  done_at TEXT NOT NULL DEFAULT '', done_by TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, created_by TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS asks_open ON asks(order_id, done_at);
CREATE TABLE IF NOT EXISTS log (id INTEGER PRIMARY KEY AUTOINCREMENT, order_id INTEGER, ts TEXT NOT NULL, who TEXT NOT NULL, what TEXT NOT NULL, money INTEGER NOT NULL DEFAULT 0,
  kind TEXT NOT NULL DEFAULT '', data TEXT NOT NULL DEFAULT '', batch TEXT NOT NULL DEFAULT '', undone TEXT NOT NULL DEFAULT '', undoes INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS log_order ON log(order_id, id);
CREATE INDEX IF NOT EXISTS log_ts ON log(ts);
CREATE TABLE IF NOT EXISTS members (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, password TEXT NOT NULL, perms TEXT NOT NULL, admin INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS tokens (hash TEXT PRIMARY KEY, name TEXT NOT NULL, member INTEGER, created_at TEXT NOT NULL);
`;

/** 数文件只数最外面一层：程序包这种文件夹，里面再多也算一个 */
const TOPS = "COUNT(DISTINCT CASE WHEN subdir='' THEN 'f' || id ELSE 'd' || lower(substr(subdir, 1, instr(subdir || '/', '/') - 1)) END)";
const FIELDS = {
  code: 'code', category: 'category', major: 'major', title: 'title', client: 'client', note: 'note',
  intakeDate: 'intake_date', checkedDate: 'checked_date', status: 'status', tags: 'tags', items: 'items', extra: 'extra',
};
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const now = () => new Date().toISOString();
const lower = (s) => s.toLowerCase();

class Store extends EventEmitter {
  constructor(root, { watch = true } = {}) {
    super();
    this.setMaxListeners(0);
    this.root = path.resolve(root);
    this.sys = path.join(this.root, SYS);
    this.tmp = path.join(this.sys, 'tmp');
    this.safe = path.join(this.sys, '保护');
    fs.mkdirSync(this.safe, { recursive: true });
    fs.mkdirSync(this.root, { recursive: true });
    fs.rmSync(this.tmp, { recursive: true, force: true }); // 上次没传完的残留
    fs.mkdirSync(this.tmp, { recursive: true });
    this.db = new DatabaseSync(path.join(this.sys, 'orders.db'));
    this.db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=3000;');
    this.db.exec(SCHEMA);
    this.upgrade();
    this.q = new Map();
    this.seq = Number(this.meta('seq') || 0);
    const saved = this.meta('settings');
    this.settings = saved ? Store.dropOld(JSON.parse(saved)) : Store.firstSettings(this.root);
    if (!saved) { this.meta('settings', JSON.stringify(this.settings)); this.meta('oneNote', '1'); } else if (!this.meta('oneNote')) this.oneNote();
    if (!this.meta('oneTitle')) this.oneTitle();
    if (!this.meta('noDeadline')) this.noDeadline();
    for (const c of this.settings.categories) fs.mkdirSync(path.join(this.root, c.name), { recursive: true });
    this.backup();
    this.backupTimer = setInterval(() => this.backup(), 6 * 3600 * 1000);
    this.backupTimer.unref();
    this.dirty = new Set();
    if (watch) { this.scanAll(); this.startWatch(); }
  }

  /** 一层层看：专业类型文件夹 → 里面带编号的订单文件夹 */
  static existing(root) {
    const dirs = (p) => { try { return fs.readdirSync(p, { withFileTypes: true }).filter((d) => d.isDirectory() && !/^[_.$]/.test(d.name)).map((d) => d.name); } catch { return []; } };
    return dirs(root).map((name) => { const orders = dirs(path.join(root, name)).map((n) => ({ n, ...R.parseFolder(n, true, R.ymd()) })).filter((o) => o.code); return { name, orders, types: [...new Set(orders.slice(-60).flatMap((o) => dirs(path.join(root, name, o.n))))].filter((t) => !R.IGNORE_DIR.test(t)) }; }).filter((c) => c.orders.length);
  }
  static looksLikeOrders(root) { return Store.existing(root).reduce((n, c) => n + c.orders.length, 0); }
  /** 第一次打开：文件夹里已经有订单的，专业类型直接照着现有的来，不硬塞默认的几种 */
  static firstSettings(root) {
    const s = structuredClone(R.DEFAULT_SETTINGS), found = Store.existing(root);
    if (found.length) s.categories = found.map((c) => {
      const old = s.categories.find((x) => x.name === c.name);
      return old ? { ...old, types: [...new Set([...old.types, ...c.types])].slice(0, 20) } : { id: 'c' + crypto.randomBytes(4).toString('hex'), name: c.name, major: c.orders.filter((o) => o.major).length * 2 >= c.orders.length, types: c.types.length ? c.types.slice(0, 20) : ['任务书', '开题报告', '大纲', '论文', 'PPT'] };
    });
    return s;
  }

  close() {
    clearInterval(this.backupTimer);
    clearTimeout(this.scanTimer);
    clearTimeout(this.watchRetry);
    this.closed = true;
    if (this.watcher) this.watcher.close();
    this.db.close();
  }

  // ---------- 小工具 ----------
  sql(text) {
    let s = this.q.get(text);
    if (!s) { s = this.db.prepare(text); this.q.set(text, s); }
    return s;
  }
  meta(key, value) {
    if (value === undefined) { const r = this.sql('SELECT value FROM meta WHERE key=?').get(key); return r ? r.value : null; }
    this.sql('INSERT INTO meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, value);
    return value;
  }
  tx(fn) {
    if (this.inTx) return fn();
    this.inTx = true;
    this.db.exec('BEGIN IMMEDIATE');
    try { const r = fn(); this.db.exec('COMMIT'); return r; }
    catch (e) { this.db.exec('ROLLBACK'); this.seq = Number(this.meta('seq') || 0); throw e; }
    finally { this.inTx = false; }
  }
  /** 旧版本的数据库补上新加的列 */
  upgrade() {
    const add = (t, c, type) => { if (!this.db.prepare(`PRAGMA table_info(${t})`).all().some((x) => x.name === c)) this.db.exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${type}`); };
    for (const c of ['kind', 'data', 'batch', 'undone']) add('log', c, "TEXT NOT NULL DEFAULT ''");
    add('log', 'undoes', 'INTEGER NOT NULL DEFAULT 0');
    this.db.exec('CREATE INDEX IF NOT EXISTS log_batch ON log(batch); CREATE INDEX IF NOT EXISTS log_undoes ON log(undoes)');
  }
  /** 1.0.6：「目前进度」「后端备注」并进「备注」，写过的字接在备注后面，一个不丢；订单类型补上常见的来源。只做一次 */
  oneNote() {
    const s = this.settings, note = s.fields.find((f) => f.id === 'note'), kind = s.fields.find((f) => f.id === 'kind');
    const list = this.sql('SELECT id,note,extra FROM orders').all().map((r) => ({ id: r.id, note: r.note, extra: JSON.parse(r.extra) })).filter((r) => r.extra.progress || r.extra.backNote);
    if (list.length) fs.mkdirSync(path.join(this.sys, '备份'), { recursive: true });
    if (list.length) this.db.exec(`VACUUM INTO '${this.abs(this.freePath(SYS + '/备份', '合并备注之前.db')).replace(/'/g, "''")}'`);
    if (note && note.name === '前端备注' && !s.fields.some((f) => f !== note && f.name === '备注')) note.name = '备注';
    if (kind) { kind.options = [...new Set([...R.SOURCES.slice(0, -2), ...(kind.options || []), '其他'])]; const rest = s.fields.filter((f) => f !== kind), at = rest.findIndex((f) => f.id === 'platform'); if (at >= 0) s.fields = [...rest.slice(0, at), kind, ...rest.slice(at)]; }
    s.rev += 1;
    this.tx(() => {
      for (const r of list) {
        const { progress, backNote, ...extra } = r.extra, all = [r.note, progress, backNote].filter(Boolean).join('；');
        this.sql('UPDATE orders SET note=?,extra=?,seq=? WHERE id=?').run(all, JSON.stringify(extra), this.bump(), r.id);
        this.log(r.id, '案头', `「目前进度」并进「备注」：${all}`);
      }
      this.meta('settings', JSON.stringify(s)); this.meta('oneNote', '1');
    });
  }
  /** 1.0.9：「客户」改叫「客户昵称」，微信名、企微名、真名都能填。自己改过名字的不动 */
  nickname() { const f = this.settings.fields.find((x) => x.id === 'client'); if (f?.name === '客户' && !this.settings.fields.some((x) => x.name === '客户昵称')) f.name = '客户昵称'; }
  /** 1.0.9：「论文名称」和「论文题目」是一回事，只留题目。写过、又和题目不一样的，接在备注后面。只做一次 */
  oneTitle() {
    const list = this.sql("SELECT id,title,note,final_title FROM orders WHERE final_title<>''").all();
    if (list.length) { fs.mkdirSync(path.join(this.sys, '备份'), { recursive: true }); this.db.exec(`VACUUM INTO '${this.abs(this.freePath(SYS + '/备份', '去掉论文名称之前.db')).replace(/'/g, "''")}'`); }
    this.nickname();
    this.tx(() => {
      for (const r of list) {
        const other = r.final_title.trim() !== r.title.trim(), note = other ? [r.note, `论文名称：${r.final_title}`].filter(Boolean).join('；') : r.note;
        this.sql("UPDATE orders SET note=?,final_title='',seq=? WHERE id=?").run(note, this.bump(), r.id);
        if (other) this.log(r.id, '案头', `「论文名称」并进「备注」：${note}`);
      }
      this.meta('settings', JSON.stringify(this.settings)); this.meta('oneTitle', '1');
    });
  }
  /** 1.0.10：不设「交稿日期」了，多半没有准日子，也说不清交的是哪一样；时间跟着每样东西走。填过的接在备注后面，聊天里有原话就用原话。只做一次 */
  noDeadline() {
    const list = this.sql("SELECT id,note,deadline FROM orders WHERE deadline<>''").all();
    if (list.length) { fs.mkdirSync(path.join(this.sys, '备份'), { recursive: true }); this.db.exec(`VACUUM INTO '${this.abs(this.freePath(SYS + '/备份', '去掉交稿日期之前.db')).replace(/'/g, "''")}'`); }
    this.tx(() => {
      for (const r of list) {
        const src = this.sql("SELECT src FROM asks WHERE order_id=? AND src<>'' ORDER BY id").all(r.id).map((a) => a.src).join('\n'), said = /交稿时间[^:：\n]*[:：][ \t]*([^\n]+)/.exec(src)?.[1].trim();
        const note = [r.note, '交稿：' + (said || r.deadline)].filter(Boolean).join('；');
        this.sql("UPDATE orders SET note=?,deadline='',seq=? WHERE id=?").run(note, this.bump(), r.id); this.log(r.id, '案头', `「交稿日期」（${r.deadline}）并进「备注」：${note}`);
      }
      this.meta('settings', JSON.stringify(this.settings)); this.meta('noDeadline', '1');
    });
  }
  bump() { this.seq += 1; this.meta('seq', String(this.seq)); return this.seq; }
  label(key) { return this.settings.fields.find((f) => f.id === key)?.name || { people: '群里昵称', group: '对接群', deadline: '交稿日期' }[key] || key; }
  cat(id) { return this.settings.categories.find((c) => c.id === id); }
  abs(...p) {
    const full = path.resolve(this.root, ...p);
    if (full !== this.root && !full.startsWith(this.root + path.sep)) throw new UserError('路径不合法');
    return full;
  }
  backup() {
    try {
      const dir = path.join(this.sys, '备份');
      fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, `orders-${R.ymd()}.db`);
      if (!fs.existsSync(file)) this.db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
      const all = fs.readdirSync(dir).filter((f) => /^orders-\d{4}-\d\d-\d\d\.db$/.test(f)).sort();
      for (const f of all.slice(0, -14)) fs.rmSync(path.join(dir, f), { force: true });
    } catch (e) { this.emit('problem', '自动备份失败：' + e.message); }
  }
  /** 改名/移动文件夹；Windows 上有文件被 Word 打开时会失败，换成人话 */
  move(from, to) {
    fs.mkdirSync(path.dirname(to), { recursive: true });
    try { fs.renameSync(from, to); } catch (e) {
      if (['EBUSY', 'EPERM', 'EACCES'].includes(e.code)) throw new UserError('有文件正在被打开（比如 Word），请先关掉再试', 423);
      throw e;
    }
  }
  toTrash(full) {
    if (!fs.existsSync(full)) return '';
    const stamp = R.ymd() + ' ' + new Date().toTimeString().slice(0, 8).replace(/:/g, '');
    const rel = this.freePath(TRASH, stamp + ' ' + path.basename(full));
    this.move(full, this.abs(rel));
    return rel;
  }
  // 保护副本：同一块硬盘上的硬链接，不额外占空间。原文件被直接删掉时靠它恢复
  safePath(id) { return path.join(this.safe, String(id)); }
  protect(id, full) {
    const p = this.safePath(id);
    fs.rmSync(p, { force: true });
    try { fs.linkSync(full, p); } catch {
      try { if (fs.statSync(full).size <= 50 * 1024 * 1024) fs.copyFileSync(full, p); } catch { /* 保护副本做不了不影响正常使用 */ }
    }
  }
  /** 用保护副本把文件放回原位；放回去了返回 true */
  putBack(f, full) {
    const p = this.safePath(f.id);
    if (!fs.existsSync(p)) return false;
    fs.mkdirSync(path.dirname(full), { recursive: true });
    if (fs.existsSync(full)) return true;
    fs.copyFileSync(p, full);
    fs.utimesSync(full, new Date(), new Date(f.mtime));
    this.protect(f.id, full);
    return true;
  }
  /** dir 下不重名的相对路径；重名加 (2)(3)… */
  freePath(dir, name) {
    const [base, ext] = R.splitExt(name);
    for (let i = 1; ; i++) {
      const rel = dir + '/' + (i === 1 ? name : `${base}(${i})${ext}`);
      if (!fs.existsSync(this.abs(rel))) return rel;
    }
  }

  // ---------- 成员与登录 ----------
  hashPassword(pw) {
    const t = String(pw || '');
    if (t.length < 6) throw new UserError('密码至少 6 位');
    const salt = crypto.randomBytes(16).toString('hex');
    return salt + ':' + crypto.scryptSync(t, salt, 32).toString('hex');
  }
  cleanPerms(p) { return Object.fromEntries(Object.keys(R.PERMS).map((k) => [k, !!(p && p[k])])); }
  members() { return this.sql('SELECT id,name,perms,admin FROM members ORDER BY id').all().map((m) => ({ id: m.id, name: m.name, admin: !!m.admin, perms: JSON.parse(m.perms) })); }
  saveMember(id, input) {
    const old = id ? this.sql('SELECT * FROM members WHERE id=?').get(Number(id)) : null;
    if (id && !old) throw new UserError('这个成员不存在', 404);
    const name = R.cleanName(input.name === undefined ? old && old.name : input.name, 20);
    if (!name) throw new UserError('写一下成员名字');
    if (this.sql('SELECT 1 FROM members WHERE lower(name)=lower(?) AND id<>?').get(name, old ? old.id : 0)) throw new UserError(`已经有叫「${name}」的成员了`, 409);
    const perms = JSON.stringify(input.perms ? this.cleanPerms(input.perms) : old ? JSON.parse(old.perms) : this.cleanPerms({ edit: true }));
    const admin = input.admin === undefined ? (old ? old.admin : 0) : input.admin ? 1 : 0;
    const password = input.password || !old ? this.hashPassword(input.password) : old.password;
    if (old) {
      this.sql('UPDATE members SET name=?,password=?,perms=?,admin=? WHERE id=?').run(name, password, perms, admin, old.id);
      this.sql('UPDATE tokens SET name=? WHERE member=?').run(name, old.id);
      if (input.password) this.sql('DELETE FROM tokens WHERE member=?').run(old.id); // 改了密码要重新登录
    } else this.sql('INSERT INTO members(name,password,perms,admin) VALUES(?,?,?,?)').run(name, password, perms, admin);
    this.emit('members');
    return this.members();
  }
  removeMember(id) {
    this.sql('DELETE FROM tokens WHERE member=?').run(Number(id));
    this.sql('DELETE FROM members WHERE id=?').run(Number(id));
    this.emit('members');
    return this.members();
  }
  login(name, pw) {
    const m = this.sql('SELECT * FROM members WHERE lower(name)=lower(?)').get(String(name || '').trim());
    const [salt, hash] = (m ? m.password : '00:' + '0'.repeat(64)).split(':');
    const same = crypto.timingSafeEqual(crypto.scryptSync(String(pw || ''), salt, 32), Buffer.from(hash, 'hex'));
    return m && same ? this.issueToken(m.name, m.id) : null;
  }
  issueToken(name, member) {
    const token = crypto.randomBytes(32).toString('hex');
    this.sql('INSERT INTO tokens(hash,name,member,created_at) VALUES(?,?,?,?)').run(sha(token), name, member ?? null, now());
    return token;
  }
  /** 主机本机用的登录凭证：拥有全部权限。旧的作废 */
  hostToken(name) {
    this.sql('DELETE FROM tokens WHERE member IS NULL').run();
    return this.issueToken(R.cleanName(name, 20) || '主机', null);
  }
  whoIs(token) {
    const t = token && this.sql('SELECT * FROM tokens WHERE hash=?').get(sha(token));
    if (!t) return null;
    const all = Object.fromEntries(Object.keys(R.PERMS).map((k) => [k, true]));
    if (t.member === null) return { name: t.name, admin: true, perms: all };
    const m = this.sql('SELECT * FROM members WHERE id=?').get(t.member);
    return m ? { name: m.name, admin: !!m.admin, perms: m.admin ? all : JSON.parse(m.perms) } : null;
  }
  dropToken(token) { this.sql('DELETE FROM tokens WHERE hash=?').run(sha(token)); }
  moneyFields() { return this.settings.fields.filter((f) => f.kind === 'money' || f.id === 'settle').map((f) => f.id); }
  /** 没有「查看金额」权限的人，拿到的数据里就不带金额 */
  mask(order, perms) {
    if (perms.money || !order.extra) return order;
    const extra = { ...order.extra };
    for (const id of this.moneyFields()) delete extra[id];
    // 聊天原文里可能提到价格
    return { ...order, extra, ...(order.asks && { asks: order.asks.map(({ src, ...a }) => a) }) };
  }

  // ---------- 订单 ----------
  row(id, includeDeleted) {
    const r = this.sql('SELECT * FROM orders WHERE id=?').get(Number(id));
    if (!r || (r.deleted && !includeDeleted)) throw new UserError('这个订单不存在，可能已被删除', 404);
    return r;
  }
  view(r, counts, asks) {
    asks ||= this.sql("SELECT id,type,what,said,tag,src,created_at AS at FROM asks WHERE order_id=? AND done_at='' ORDER BY id").all(r.id).map((a) => ({ ...a }));
    if (!counts) {
      counts = {};
      for (const f of this.sql(`SELECT type, ${TOPS} n FROM files WHERE order_id=? AND deleted=0 AND missing=0 GROUP BY type`).all(r.id)) counts[f.type] = f.n;
    }
    return {
      id: r.id, code: r.code, category: r.category, major: r.major, title: r.title, client: r.client, note: r.note,
      intakeDate: r.intake_date, checkedDate: r.checked_date, status: r.status, doneDate: r.done_date,
      tags: JSON.parse(r.tags), items: JSON.parse(r.items), extra: JSON.parse(r.extra), folder: r.folder, files: counts, asks,
      updatedAt: r.updated_at, updatedBy: r.updated_by, createdAt: r.created_at,
    };
  }
  list() {
    const counts = {};
    for (const f of this.sql(`SELECT order_id, type, ${TOPS} n FROM files WHERE deleted=0 AND missing=0 GROUP BY order_id, type`).all()) (counts[f.order_id] ||= {})[f.type] = f.n;
    const asks = {};
    for (const { order_id: oid, ...a } of this.sql("SELECT id,order_id,type,what,said,tag,src,created_at AS at FROM asks WHERE done_at='' ORDER BY id").all()) (asks[oid] ||= []).push(a);
    return this.sql('SELECT * FROM orders WHERE deleted=0 ORDER BY pos, id DESC').all().map((r) => this.view(r, counts[r.id] || {}, asks[r.id] || []));
  }
  /** 手动排的顺序：ids 是从上到下的完整排列。没提到的（刚新增的）留在最上面。moved 是被拖动的那几单，用来写记录 */
  reorder(ids, who = '', { moved, more } = {}) {
    if (!Array.isArray(ids) || ids.length > 100000 || !ids.every(Number.isInteger)) throw new UserError('顺序不对');
    ids = [...new Set(ids)];
    const was = this.order();
    this.tx(() => {
      const put = this.sql('UPDATE orders SET pos=? WHERE id=? AND pos<>?'), all = new Set(ids); let top = 0, above = null;
      const bin = [], skip = new Set(Array.isArray(moved) ? moved : []); for (const r of this.sql('SELECT id,deleted FROM orders ORDER BY pos, id DESC').all()) if (r.deleted) bin.push([r.id, above]); else if (!skip.has(r.id)) above = r.id; // 回收站里的记住自己原来在谁下面
      ids.forEach((id, i) => put.run(i + 1, id, i + 1));
      for (const { id } of this.sql('SELECT id FROM orders WHERE deleted=0 ORDER BY pos DESC, id').all()) if (!all.has(id)) put.run(--top, id, top);
      const posOf = this.sql('SELECT pos FROM orders WHERE id=?'), least = this.sql('SELECT MIN(pos) m FROM orders WHERE deleted=0').get().m || 0;
      for (const [id, up] of bin) { const p = up === null ? least - .5 : posOf.get(up).pos + .5; put.run(p, id, p); }
      const cur = this.order(); if (String(was) === String(cur)) return;
      const mv = new Set((Array.isArray(moved) ? moved : []).filter((id) => cur.includes(id))), rest = (l) => String(l.filter((id) => !mv.has(id)));
      const full = !mv.size || rest(was) !== rest(cur); // 除了拖动的，别的顺序也变了：先按排序固定过一次
      const name = (id) => { return R.orderName(this.row(id, true)); }, list = cur.filter((id) => mv.has(id)), up = cur[cur.indexOf(list[0]) - 1];
      const text = !mv.size ? '调整了上下顺序' : `${full ? '按当时的排序固定了顺序，并' : ''}把 ${list.length > 2 ? `${name(list[0])} 等 ${list.length} 单` : list.map(name).join('、')} 移到${up === undefined ? '最上面' : ` ${name(up)} 下面`}`;
      this.log(list.length === 1 ? list[0] : null, who, more?.text || text, false, 'move', { was, moved: list, ...(full && { full }), ...(more?.undoes && { undoes: more.undoes }) });
    });
    this.emit('reload');
    return { ok: true };
  }
  /** 新来的放最上面，几个一起来时保持它们之间的顺序 */
  onTop(ids) {
    const top = this.sql('SELECT MIN(pos) m FROM orders').get().m || 0;
    ids.forEach((id, i) => this.sql('UPDATE orders SET pos=? WHERE id=?').run(top - ids.length + i, id));
  }
  changed(id) {
    const r = this.sql('SELECT * FROM orders WHERE id=?').get(id);
    this.emit('order', r.deleted ? { id, deleted: true } : this.view(r));
    this.emit('seq', this.seq);
  }
  codeTaken(code, exceptId) {
    return !!code && !!this.sql('SELECT 1 FROM orders WHERE deleted=0 AND lower(code)=lower(?) AND id<>?').get(code, exceptId || 0);
  }

  /** 校验并规整一组字段 */
  normalize(input) {
    const o = {};
    for (const k of Object.keys(FIELDS)) {
      if (input[k] === undefined) continue;
      const v = input[k];
      if (k.endsWith('Date')) {
        if (v && !R.isDate(v)) throw new UserError(`${this.label(k)}格式不对`);
        o[k] = v || '';
      } else if (k === 'tags') {
        o[k] = [...new Set(Array.isArray(v) ? v.map(String) : [])].filter((t) => this.settings.tags.some((x) => x.id === t));
      } else if (k === 'items') {
        o[k] = {};
        for (const [t, s] of Object.entries(v || {})) {
          const name = R.cleanName(t, 20);
          if (name && !name.startsWith('_') && R.STATES[s]) o[k][name] = s;
        }
      } else if (k === 'extra') {
        o[k] = {};
        for (const [id, raw] of Object.entries(v || {})) {
          const f = this.settings.fields.find((x) => x.id === id);
          if (f && f.kind !== 'virtual' && !R.COLUMN_FIELDS.includes(id)) o[k][id] = this.fieldValue(f, raw);
          else if ((id === 'people' || id === 'group') && !f) o[k][id] = String(raw || '').slice(0, 800) || null; // 哪个群、群里说过话的人：程序自己记着认单子用，界面上不显示
        }
      } else if (k === 'status') {
        if (v !== 'active' && v !== 'done') throw new UserError('状态不对');
        o[k] = v;
      } else if (k === 'category') {
        if (!this.cat(v)) throw new UserError('请选择专业类型');
        o[k] = v;
      } else if (k === 'code') o[k] = R.cleanName(v, 30);
      else o[k] = String(v ?? '').replace(/\r/g, '').trim().slice(0, k === 'note' ? 2000 : 300);
    }
    if (o.title !== undefined) o.title = o.title.replace(/\s*\n\s*/g, '');
    return o;
  }
  /** 自定义字段按类型规整；空值统一存 null */
  fieldValue(f, v) {
    if (v === null || v === undefined || v === '') return null;
    if (f.kind === 'number' || f.kind === 'money') {
      const n = Number(v);
      if (!Number.isFinite(n)) throw new UserError(`${f.name}要填数字`);
      return f.kind === 'money' ? Math.round(n * 100) / 100 : n;
    }
    if (f.kind === 'date') { if (!R.isDate(v)) throw new UserError(`${f.name}格式不对`); return v; }
    if (f.kind === 'check') return v === true ? true : null;
    return String(v).replace(/\r/g, '').trim().slice(0, f.kind === 'long' ? 2000 : 300) || null;
  }
  freeFolder(categoryName, name, exceptId) {
    for (let i = 1; ; i++) {
      const rel = categoryName + '/' + (i === 1 ? name : `${name}(${i})`);
      const taken = this.sql('SELECT 1 FROM orders WHERE deleted=0 AND lower(folder)=lower(?) AND id<>?').get(rel, exceptId || 0);
      if (!taken && !fs.existsSync(this.abs(rel))) return rel;
    }
  }
  makeTypeDirs(folder, items) {
    fs.mkdirSync(this.abs(folder), { recursive: true });
    for (const [t, s] of Object.entries(items)) if (s !== 'none') fs.mkdirSync(this.abs(folder, t), { recursive: true });
  }

  create(input, who) {
    const o = this.normalize(input);
    const c = this.cat(o.category);
    if (!c) throw new UserError('请选择专业类型');
    if (!o.intakeDate) o.intakeDate = R.parseCode(o.code).date || R.ymd();
    const id = this.tx(() => {
      o.code ||= ''; // 没给编号就空着，不替用户编
      if (this.codeTaken(o.code)) throw new UserError(`编号 ${o.code} 已经有了`, 409);
      const items = { ...o.items }; // 要做什么由人来点，不按类型预设；学生开口要的算上
      for (const a of Array.isArray(input.asks) ? input.asks : []) { const k = this.checkType(a?.type); if (k && !R.isRef(k) && (!items[k] || items[k] === 'none')) items[k] = 'todo'; }
      const folder = this.freeFolder(c.name, R.folderName(o, c));
      const t = now();
      const r = this.sql(`INSERT INTO orders(code,category,major,title,client,note,intake_date,checked_date,status,done_date,tags,items,extra,folder,seq,created_at,created_by,updated_at,updated_by)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(o.code, o.category, o.major || '', o.title || '', o.client || '', o.note || '',
        o.intakeDate, o.checkedDate || '', o.status || 'active', o.status === 'done' ? R.ymd() : '', JSON.stringify(o.tags || []), JSON.stringify(items), JSON.stringify(o.extra || {}), folder, this.bump(), t, who, t, who);
      const newId = Number(r.lastInsertRowid);
      this.onTop([newId]);
      this.log(newId, who, `登记了订单${o.title ? `：${o.title}` : ''}`, false, 'create', {});
      this.insertAsks(newId, input.asks, who, input.src);
      this.makeTypeDirs(folder, { [R.GIVEN]: 'todo', ...items });
      return newId;
    });
    this.changed(id);
    return this.view(this.row(id));
  }
  createMany(list, who) {
    if (!Array.isArray(list) || !list.length) throw new UserError('没有可登记的订单');
    if (list.length > 300) throw new UserError('一次最多登记 300 单');
    list.forEach((o, i) => { try { if (!this.cat(o.category)) throw new UserError('请选择专业类型'); this.normalize(o); } catch (e) { throw new UserError(`第 ${i + 1} 行：${e.message}`); } });
    const made = list.map((o) => this.create(o, who));
    this.onTop(made.map((o) => o.id)); // 保持表格里原来的上下顺序
    return made;
  }

  update(id, input, who) { return this.record(this.row(id).id, who, 'edit', () => this.doUpdate(id, input, who)); }
  doUpdate(id, input, who) {
    const r = this.row(id);
    const before = this.view(r);
    const { askTags, needs, ...rest } = input || {}, p = this.normalize(rest);
    // 待做的某一样多急、什么时候要：{类型: {tag, said}}。没记过的就记上，顺便放进待做
    const wants = Object.entries(needs || {}).map(([t, x]) => [this.checkType(t), x || {}]).filter(([t]) => t), busy = (s) => s === 'todo' || s === 'doing';
    for (const [t, x] of wants) if ((x.tag || x.said) && !busy((p.items || {})[t] || before.items[t])) p.items = { ...p.items, [t]: 'todo' };
    // 给「要的某样东西」单独标颜色：{需求编号: 标签}
    const marks = Object.entries(askTags || {}).map(([i, t]) => [before.asks.find((a) => a.id === Number(i)), this.tagId(t)]).filter(([a, t]) => a && a.tag !== t);
    // 编号里的日期变了，对接日期跟着变；自己单独改过日期的不动它
    if (p.code !== undefined && p.intakeDate === undefined) { const d = R.parseCode(p.code).date; if (d && d !== R.parseCode(before.code).date) p.intakeDate = d; }
    // items 按单项合并：两个人同时改不同项目时互不覆盖
    if (p.items) p.items = { ...before.items, ...p.items };
    if (p.extra) p.extra = { ...before.extra, ...p.extra };
    // 点圆圈做完了、改成不需要了：这样东西的标签跟着收走；全做完了，「交完自动摘掉」的标签也摘掉。当天点错又点回来，标签还在
    const shut = p.items ? Object.keys(p.items).filter((t) => !busy(p.items[t]) && busy(before.items[t])) : [], back = p.items ? Object.keys(p.items).filter((t) => busy(p.items[t]) && before.items[t] === 'done') : [];
    if (shut.some((t) => p.items[t] === 'done') && !p.tags && !Object.values(p.items).some(busy) && !before.asks.some((a) => !shut.includes(a.type))) p.tags = before.tags.filter((id) => !this.settings.tags.find((t) => t.id === id)?.clear);
    const diff = Object.keys(p).filter((k) => JSON.stringify(p[k]) !== JSON.stringify(before[k]));
    if (!diff.length && !marks.length && !wants.length) return before;
    if (diff.includes('code') && this.codeTaken(p.code, r.id)) throw new UserError(`编号 ${p.code} 已经有了`, 409);
    const next = { ...before, ...p };
    const c = this.cat(next.category);
    let folder = r.folder;
    const naming = ['code', 'title', 'category'].some((k) => diff.includes(k)) || (diff.includes('major') && c.major);
    if (naming) {
      const want = c.name + '/' + R.folderName(next, c);
      if (want !== r.folder) folder = lower(want) === lower(r.folder) ? want : this.freeFolder(c.name, R.folderName(next, c), r.id);
    }
    const from = this.abs(r.folder), to = this.abs(folder);
    const moved = folder !== r.folder && fs.existsSync(from);
    if (moved) this.move(from, to);
    try {
      this.tx(() => {
        const doneDate = next.status === 'done' ? (before.status === 'done' ? before.doneDate : R.ymd()) : '';
        this.sql(`UPDATE orders SET code=?,category=?,major=?,title=?,client=?,note=?,intake_date=?,checked_date=?,status=?,tags=?,items=?,extra=?,folder=?,done_date=?,seq=?,updated_at=?,updated_by=? WHERE id=?`)
          .run(next.code, next.category, next.major, next.title, next.client, next.note, next.intakeDate, next.checkedDate,
            next.status, JSON.stringify(next.tags), JSON.stringify(next.items), JSON.stringify(next.extra), folder, doneDate, this.bump(), now(), who, r.id);
        for (const [a, t] of marks) this.sql('UPDATE asks SET tag=? WHERE id=?').run(t, a.id);
        for (const t of shut) this.sql("UPDATE asks SET done_at=?,done_by=? WHERE order_id=? AND type=? AND done_at=''").run(now(), who, r.id, t);
        for (const t of back) { const a = this.sql("SELECT id,done_at FROM asks WHERE order_id=? AND type=? AND done_at<>'' ORDER BY done_at DESC,id DESC").get(r.id, t); if (a && R.ymd(new Date(a.done_at)) === R.ymd() && !this.sql("SELECT 1 FROM asks WHERE order_id=? AND type=? AND done_at=''").get(r.id, t)) this.sql("UPDATE asks SET done_at='',done_by='' WHERE id=?").run(a.id); }
        const said = [];
        for (const [t, x] of wants) {
          const a = this.sql("SELECT * FROM asks WHERE order_id=? AND type=? AND done_at='' ORDER BY id").get(r.id, t), tag = x.tag === undefined ? a?.tag || '' : this.tagId(x.tag), when = x.said === undefined ? a?.said || '' : String(x.said || '').replace(/\s+/g, ' ').trim().slice(0, 60);
          if (tag === (a?.tag || '') && when === (a?.said || '')) continue;
          if (a && !tag && !when && !a.what && !a.src) this.sql('DELETE FROM asks WHERE id=?').run(a.id);
          else if (a) this.sql('UPDATE asks SET tag=?,said=? WHERE id=?').run(tag, when, a.id);
          else this.sql('INSERT INTO asks(order_id,type,what,said,tag,src,created_at,created_by) VALUES(?,?,?,?,?,?,?,?)').run(r.id, t, '', when, tag, '', now(), who);
          if (tag !== (a?.tag || '')) said.push(`${t} ${this.tagName(a?.tag || '')} → ${this.tagName(tag)}`); if (when !== (a?.said || '')) said.push(`${t} 什么时候要：${a?.said || '空'} → ${when || '空'}`);
        }
        if (said.length) this.log(r.id, who, '标签：' + said.join('、'));
        if (marks.length) this.log(r.id, who, '标颜色：' + marks.map(([a, t]) => `${a.type || a.what} ${this.tagName(a.tag)} → ${this.tagName(t)}`).join('、'));
        const money = new Set(this.moneyFields());
        this.log(r.id, who, this.describe(diff, before, next, (id) => !money.has(id)));
        if (diff.includes('extra')) this.log(r.id, who, this.describe(['extra'], before, next, (id) => money.has(id)), true);
      });
    } catch (e) { if (moved) fs.renameSync(to, from); throw e; }
    for (const [t] of Object.entries(before.items)) if (!next.items[t] || next.items[t] === 'none') { try { fs.rmdirSync(this.abs(folder, t)); } catch { /* 非空就留着 */ } }
    this.makeTypeDirs(folder, next.items);
    this.changed(r.id);
    return this.view(this.row(r.id));
  }
  describe(diff, a, b, pick) {
    return diff.map((k) => {
      if (k === 'status') return b.status === 'done' ? '标记为已完结' : '重新打开订单';
      if (k === 'tags') return `标签：${this.say(k, a.tags)} → ${this.say(k, b.tags)}`;
      if (k === 'items') return Object.keys(b.items).filter((t) => a.items[t] !== b.items[t]).map((t) => `${t}：${R.STATES[a.items[t] || 'none']} → ${R.STATES[b.items[t]]}`).join('，') || '调整了项目';
      if (k === 'category') return `专业类型：${this.say(k, a.category)} → ${this.say(k, b.category)}`;
      if (k === 'checkedDate' && b.checkedDate) return `检查过（${b.checkedDate}）`;
      if (k === 'extra') return Object.keys(b.extra).filter((id) => pick(id) && (a.extra[id] ?? null) !== (b.extra[id] ?? null)).map((id) => `${this.label(id)}：${this.say(id, a.extra[id])} → ${this.say(id, b.extra[id])}`).join('；');
      return `${this.label(k)}：${this.say(k, a[k])} → ${this.say(k, b[k])}`;
    }).filter(Boolean).join('；');
  }
  remove(id, who, more) { return this.record(this.row(id).id, who, 'remove', () => this.doRemove(id, who), more); }
  doRemove(id, who) {
    const r = this.row(id);
    const trash = this.toTrash(this.abs(r.folder));
    try {
      this.tx(() => {
        this.sql('UPDATE orders SET deleted=1,trash=?,seq=?,updated_at=?,updated_by=? WHERE id=?').run(trash, this.bump(), now(), who, r.id);
        this.log(r.id, who, `删除了订单${r.title ? `：${r.title}` : ''}`);
      });
    } catch (e) { if (trash) this.move(this.abs(trash), this.abs(r.folder)); throw e; }
    this.changed(r.id);
  }
  restore(id, who, more) {
    const r = this.row(id, true);
    return r.deleted ? this.record(r.id, who, 'restore', () => this.doRestore(id, who), more) : this.view(r);
  }
  doRestore(id, who) {
    const r = this.row(id, true);
    if (this.codeTaken(r.code, r.id)) throw new UserError(`编号 ${r.code} 现在被另一单用着，先改掉那一单的编号再恢复`, 409);
    const c = this.cat(r.category) || this.settings.categories[0];
    const folder = this.freeFolder(c.name, path.basename(r.folder), r.id);
    const back = r.trash && fs.existsSync(this.abs(r.trash));
    if (back) this.move(this.abs(r.trash), this.abs(folder));
    this.tx(() => {
      this.sql("UPDATE orders SET deleted=0,trash='',category=?,folder=?,seq=?,updated_at=?,updated_by=? WHERE id=?").run(c.id, folder, this.bump(), now(), who, r.id);
      this.sql('UPDATE files SET seq=? WHERE order_id=? AND deleted=0').run(this.bump(), r.id);
      this.log(r.id, who, '从回收站恢复了订单');
    });
    this.makeTypeDirs(folder, JSON.parse(r.items));
    this.changed(r.id);
    this.emit('reload'); // 回到原来那一行
    return this.view(this.row(r.id));
  }

  // ---------- 学生提的需求：要什么 + 原话（什么时候要只当备注，不做倒计时） ----------
  /** src 是聊天原文，留着核对 */
  insertAsks(orderId, list, who, src) {
    const out = [];
    src = typeof src === 'string' ? src.trim().slice(0, 2000) : '';
    for (const a of Array.isArray(list) ? list.slice(0, 30) : []) {
      const text = (v, n) => String(v || '').replace(/\s+/g, ' ').trim().slice(0, n);
      const type = this.checkType(a.type), what = text(a.what, 200), said = text(a.said, 60), tag = this.tagId(a.tag);
      if (!type && !what) continue;
      // 同一样东西又催了一遍：更新说明，不重复记
      const same = type && this.sql("SELECT * FROM asks WHERE order_id=? AND type=? AND done_at=''").get(orderId, type);
      if (same) this.sql('UPDATE asks SET said=?,what=?,tag=?,src=?,created_at=? WHERE id=?').run(said || same.said, what || same.what, tag || same.tag, src || same.src, now(), same.id);
      else this.sql('INSERT INTO asks(order_id,type,what,said,tag,src,created_at,created_by) VALUES(?,?,?,?,?,?,?,?)').run(orderId, type, what, said, tag, src, now(), who);
      out.push(`${type || what}${type && what ? `（${what}）` : ''}${said ? ' ' + said : ''}${tag ? `［${this.tagName(tag)}］` : ''}`);
    }
    return out;
  }
  /** 要的东西都交了：把「交完自动摘掉」的标签拿掉 */
  clearTags(orderId) {
    if (this.sql("SELECT 1 FROM asks WHERE order_id=? AND done_at=''").get(orderId)) return;
    const tags = JSON.parse(this.sql('SELECT tags FROM orders WHERE id=?').get(orderId).tags);
    const keep = tags.filter((id) => !this.settings.tags.find((t) => t.id === id)?.clear);
    if (keep.length !== tags.length) this.sql('UPDATE orders SET tags=? WHERE id=?').run(JSON.stringify(keep), orderId);
  }
  /** 需求有变化：顺带更新检查日期和项目进度 */
  touchAsks(r, who, what, items) {
    this.sql('UPDATE orders SET checked_date=?,items=?,seq=?,updated_at=?,updated_by=? WHERE id=?').run(R.ymd(), JSON.stringify(items || JSON.parse(r.items)), this.bump(), now(), who, r.id);
    if (what) this.log(r.id, who, what);
  }
  /** link：这段话来自哪个群、群里有谁，记到订单上，下次就能自动认出来 */
  addAsks(orderId, { asks: list, tags, src, link } = {}, who) {
    list = Array.isArray(list) ? list : [];
    const r = this.row(orderId);
    this.record(r.id, who, 'edit', () => this.tx(() => {
      const added = this.insertAsks(r.id, list, who, src);
      if (!added.length && !link) throw new UserError('写一下学生要什么');
      if (link) {
        const extra = JSON.parse(r.extra), s = (v) => String(v || '').replace(/\s+/g, ' ').trim().slice(0, 60);
        if (s(link.group)) extra.group = s(link.group);
        const people = [...new Set([...String(extra.people || '').split(/[、,，]/), ...(Array.isArray(link.people) ? link.people : [])].map(s).filter(Boolean))].slice(0, 12);
        if (people.length) extra.people = people.join('、');
        this.sql('UPDATE orders SET extra=? WHERE id=?').run(JSON.stringify(extra), r.id);
      }
      const items = JSON.parse(r.items);
      // 已经交过又来要，多半是返修：退回进行中
      for (const a of list) { const t = this.checkType(a.type); if (t) items[t] = items[t] === 'done' ? 'doing' : !items[t] || items[t] === 'none' ? 'todo' : items[t]; }
      if (r.status === 'done') this.sql("UPDATE orders SET status='active',done_date='' WHERE id=?").run(r.id);
      if (Array.isArray(tags)) this.sql('UPDATE orders SET tags=? WHERE id=?').run(JSON.stringify(this.normalize({ tags }).tags), r.id);
      this.touchAsks(r, who, added.length ? '学生要：' + added.join('、') : '看了消息，没有新的要求', items);
    }));
    this.makeTypeDirs(r.folder, JSON.parse(this.row(r.id).items));
    this.changed(r.id);
    return this.view(this.row(r.id));
  }
  tagId(id) { return this.settings.tags.some((t) => t.id === id) ? id : ''; }
  tagName(id) { return this.settings.tags.find((t) => t.id === id)?.name || '没标'; }
  askRow(id) {
    const a = this.sql('SELECT * FROM asks WHERE id=?').get(Number(id));
    if (!a) throw new UserError('这条需求已经不在了', 404);
    return a;
  }
  updateAsk(id, input, who) {
    const a = this.askRow(id), r = this.row(a.order_id);
    const name = a.type || a.what;
    this.record(r.id, who, 'edit', () => this.tx(() => {
      const items = JSON.parse(r.items);
      if (input.remove) { this.sql('DELETE FROM asks WHERE id=?').run(a.id); this.touchAsks(r, who, `取消了需求：${name}`); this.clearTags(r.id); return; }
      if (input.done !== undefined) {
        this.sql('UPDATE asks SET done_at=?,done_by=? WHERE id=?').run(input.done ? now() : '', input.done ? who : '', a.id);
        if (a.type) items[a.type] = input.done ? 'done' : 'doing';
        this.touchAsks(r, who, input.done ? `完成了需求：${name}` : `需求改回未完成：${name}`, items);
        if (input.done) this.clearTags(r.id);
        return;
      }
      const what = input.what === undefined ? a.what : String(input.what).trim().slice(0, 200);
      const said = input.said === undefined ? a.said : String(input.said).trim().slice(0, 60);
      if (!a.type && !what) throw new UserError('写一下学生要什么');
      this.sql('UPDATE asks SET what=?,said=? WHERE id=?').run(what, said, a.id);
      this.touchAsks(r, who, `改了需求：${[a.type, what, said].filter(Boolean).join(' ')}`);
    }));
    this.changed(r.id);
    return this.view(this.row(r.id));
  }

  // ---------- 文件 ----------
  fileRow(id, includeDeleted) {
    const f = this.sql('SELECT * FROM files WHERE id=?').get(Number(id));
    if (!f || (f.deleted && !includeDeleted)) throw new UserError('文件不存在，可能已被删除', 404);
    return f;
  }
  fileView(f) {
    return { id: f.id, orderId: f.order_id, type: f.type, subdir: f.subdir, name: f.name, original: f.original, size: f.size, mtime: f.mtime, rev: f.rev, note: f.note, uploadedAt: f.uploaded_at, uploadedBy: f.uploaded_by };
  }
  files(orderId) { this.row(orderId); return this.sql('SELECT * FROM files WHERE order_id=? AND deleted=0 ORDER BY id DESC').all(Number(orderId)).map((f) => this.fileView(f)); }
  filePath(f) { return this.abs(this.row(f.order_id, true).folder, f.type, f.subdir, f.name); }
  tmpFile() { return path.join(this.tmp, crypto.randomUUID()); }
  checkType(type) {
    const t = R.cleanName(type, 20);
    if (t.startsWith('_') || t.startsWith('.')) throw new UserError('文件分类名不合法');
    return t;
  }

  typesOf(r) { return [...new Set([...Object.keys(JSON.parse(r.items)), ...(this.cat(r.category)?.types || [])])]; }
  /** 把已收完的临时文件放进订单文件夹。opt: {type, subdir, name, rename, done, exact} */
  addFile(orderId, tmp, opt, who) { return this.record(this.row(orderId).id, who, 'fileAdd', () => this.doAddFile(orderId, tmp, opt, who), (f) => ({ file: f.id })); }
  doAddFile(orderId, tmp, opt, who) {
    const r = this.row(orderId);
    let type = this.checkType(opt.type);
    if (opt.tidy) { // 从别的电脑的文件夹里直接放进来的：按「直接放入文件」的规则处理
      opt.rename = this.settings.folderRules.add === 'tidy' && !/^\d{4}-/.test(opt.name || '');
      if (!type && !opt.subdir && this.settings.folderRules.add === 'tidy') type = R.guessType(String(opt.name), this.typesOf(r), true);
      opt.done = !!type;
    }
    if (R.isRef(type)) opt.rename = opt.done = false;
    const source = R.isSource(type, String(opt.name || '')); if (source) opt.done = false; // 只来了外文原文，翻译还没做
    const subdir = R.cleanSubdir(opt.subdir);
    const original = String(opt.name || '').slice(0, 200);
    const name = opt.rename && !subdir ? R.archiveName(original, type, r, opt.day || R.fileDay(opt.mtime)) : R.cleanFileName(original);
    const dir = [r.folder, type, subdir].filter(Boolean).join('/');
    if (opt.exact && fs.existsSync(this.abs(dir, name))) throw new UserError('主机上已经有同名文件', 409);
    const rel = this.freePath(dir, name);
    const full = this.abs(rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.renameSync(tmp, full);
    if (opt.mtime) { try { fs.utimesSync(full, new Date(), new Date(opt.mtime)); } catch { /* 时间戳保留不了不影响使用 */ } }
    const st = fs.statSync(full);
    const id = this.tx(() => {
      const res = this.sql('INSERT INTO files(order_id,type,subdir,name,original,size,mtime,note,seq,uploaded_at,uploaded_by) VALUES(?,?,?,?,?,?,?,?,?,?,?)')
        .run(r.id, type, subdir, path.basename(rel), original, st.size, Math.round(st.mtimeMs), source ? '' : this.reason(r.id, type), this.bump(), now(), who);
      this.afterFile(r, type, opt.done, who, opt.log ? `${opt.log}${path.basename(rel)}${opt.tail || ''}` : `上传了 ${type ? type + '：' : ''}${subdir ? subdir + '/' : ''}${path.basename(rel)}`);
      return Number(res.lastInsertRowid);
    });
    this.protect(id, full);
    this.changed(r.id);
    return this.fileView(this.fileRow(id));
  }
  /** 这一版为什么改：取客户当时对这样东西的要求，跟着文件一起留着 */
  reason(orderId, type) {
    if (!type) return '';
    return this.sql("SELECT what,said,src FROM asks WHERE order_id=? AND type=? AND done_at=''").all(orderId, type).map((a) => {
      if (a.what && a.what !== '修改') return [a.what, a.said].filter(Boolean).join('，');
      // 只写了「修改」：去原话里找讲怎么改的那一句，比「修改」两个字有用
      const line = a.src.split('\n').map((l) => l.replace(/^[^：:]{1,12}[：:]\s*/, '').trim()).find((l) => /改|意见|批注|格式|补|删|加上|换成/.test(l));
      return line || a.what;
    }).filter(Boolean).join('；').slice(0, 200);
  }
  /** 改新一版：把这个文件复制成今天的日期，旧版原样留着 */
  nextVersion(id, who) { return this.record(this.fileRow(id).order_id, who, 'fileAdd', () => this.doNextVersion(id, who), (f) => ({ file: f.id })); }
  doNextVersion(id, who) {
    const f = this.fileRow(id), r = this.row(f.order_id), from = this.filePath(f), tmp = this.tmpFile();
    if (!fs.existsSync(from)) throw new UserError('原来的文件不在了，先恢复它');
    fs.copyFileSync(from, tmp);
    const ahead = R.dayOf(this.fileView(f)), day = ahead > R.ymd() ? ahead : ''; // 旧版名字写的是明天的日期：新版跟着写明天，不然会排到它前面
    const redo = !!f.type && JSON.parse(r.items)[f.type] === 'done'; // 本来算做完的，又要改了：放回「准备完成」，并且说一声
    const out = this.addFile(r.id, tmp, { type: f.type, subdir: f.subdir, name: f.name, rename: true, done: false, day, mtime: Date.now(), log: '开始改新一版：', tail: redo ? `（「${f.type}」从已完成改回待做）` : '' }, who);
    const items = JSON.parse(this.row(r.id).items);
    if (f.type && items[f.type] !== 'doing') { items[f.type] = 'doing'; this.sql('UPDATE orders SET items=?,seq=? WHERE id=?').run(JSON.stringify(items), this.bump(), r.id); this.changed(r.id); }
    return { ...out, redo };
  }
  /** 做完的项目因为「改新一版」才变回待做，现在这些新版都删了，就该退回已完成；客户还等着改的不退 */
  wasDone(f) {
    if (!f.type || JSON.parse(this.row(f.order_id).items)[f.type] !== 'doing' || this.sql("SELECT 1 x FROM asks WHERE order_id=? AND type=? AND done_at=''").get(f.order_id, f.type)) return false;
    const made = this.sql("SELECT data FROM log WHERE order_id=? AND kind='fileAdd' AND what LIKE '开始改新一版%' AND data<>'' ORDER BY id").all(f.order_id).map((l) => JSON.parse(l.data)), from = made.findLastIndex((d) => d.b?.items?.[f.type] === 'done');
    const ids = from < 0 ? [] : made.slice(from).map((d) => d.file);
    return ids.includes(f.id) && !ids.some((x) => x !== f.id && this.sql('SELECT 1 x FROM files WHERE id=? AND type=? AND deleted=0').get(x, f.type));
  }
  noteFile(id, note, who) { const f = this.fileRow(id); return this.record(f.order_id, who, 'fileNote', () => this.doNoteFile(id, note, who), { file: f.id, was: f.note }); }
  doNoteFile(id, note, who) {
    const f = this.fileRow(id);
    this.tx(() => { this.sql('UPDATE files SET note=?,seq=? WHERE id=?').run(String(note || '').trim().slice(0, 200), this.bump(), f.id); this.afterFile(this.row(f.order_id), '', false, who, `${f.name} 的说明：${this.say('', f.note)} → ${this.say('', String(note || '').trim())}`); });
    this.changed(f.order_id);
    return this.fileView(this.fileRow(f.id));
  }
  /** 文件变化后更新订单：补项目、可选标为已完成、记日志 */
  afterFile(r, type, done, who, what) {
    const items = JSON.parse(this.sql('SELECT items FROM orders WHERE id=?').get(r.id).items);
    if (R.isRef(type)) type = ''; // 资料不算要做的项目
    if (type && (done || !items[type] || items[type] === 'none')) items[type] = done ? 'done' : 'doing';
    if (type && done) { // 交了文件，对应的需求自动勾掉，检查日期记今天
      const n = this.sql("UPDATE asks SET done_at=?,done_by=? WHERE order_id=? AND type=? AND done_at=''").run(now(), who, r.id, type).changes;
      if (n) { this.sql('UPDATE orders SET checked_date=? WHERE id=?').run(R.ymd(), r.id); this.clearTags(r.id); what = (what ? what + '；' : '') + `${type} 的需求已完成`; }
    }
    this.sql('UPDATE orders SET items=?,seq=?,updated_at=?,updated_by=? WHERE id=?').run(JSON.stringify(items), this.bump(), now(), who, r.id);
    if (what) this.log(r.id, who, what);
  }
  /** 覆盖已有文件内容（客户端本地改完自动回传）；baseRev 不是最新说明别人先改了 */
  replaceFile(id, tmp, baseRev, mtime, who) {
    const f = this.fileRow(id);
    if (Number(baseRev) !== f.rev) throw new UserError('这个文件别人刚改过', 409);
    const full = this.filePath(f);
    this.move(tmp, full);
    if (mtime) { try { fs.utimesSync(full, new Date(), new Date(mtime)); } catch { /* 同上 */ } }
    const st = fs.statSync(full);
    this.tx(() => {
      this.sql('UPDATE files SET size=?,mtime=?,missing=0,rev=rev+1,seq=?,uploaded_at=?,uploaded_by=? WHERE id=?').run(st.size, Math.round(st.mtimeMs), this.bump(), now(), who, f.id);
      this.afterFile(this.row(f.order_id), '', false, who, `更新了 ${f.name}`);
    });
    this.protect(f.id, full);
    this.changed(f.order_id);
    return this.fileView(this.fileRow(f.id));
  }
  moveFile(id, input, who) {
    if (input.note !== undefined) return this.noteFile(id, input.note, who);
    const f = this.fileRow(id);
    return this.record(f.order_id, who, 'fileMove', () => this.doMoveFile(id, input, who), { file: f.id, was: { type: f.type, subdir: f.subdir, name: f.name } });
  }
  doMoveFile(id, input, who) {
    const f = this.fileRow(id);
    const r = this.row(f.order_id);
    const type = input.type === undefined ? f.type : this.checkType(input.type);
    const subdir = input.subdir === undefined ? f.subdir : R.cleanSubdir(input.subdir);
    const name = input.name === undefined ? f.name : R.cleanFileName(input.name);
    if (type === f.type && subdir === f.subdir && name === f.name) return this.fileView(f);
    const from = this.filePath(f);
    const dir = [r.folder, type, subdir].filter(Boolean).join('/');
    const same = type === f.type && subdir === f.subdir && lower(name) === lower(f.name);
    const rel = same ? dir + '/' + name : this.freePath(dir, name);
    this.move(from, this.abs(rel));
    this.tx(() => {
      this.sql('UPDATE files SET type=?,subdir=?,name=?,seq=? WHERE id=?').run(type, subdir, path.basename(rel), this.bump(), f.id);
      this.afterFile(r, type, false, who, type !== f.type ? `${f.name} 从「${f.type || '未分类'}」移到「${type}」` : `${f.name} 改名为 ${path.basename(rel)}`);
    });
    this.changed(r.id);
    return this.fileView(this.fileRow(f.id));
  }
  removeFile(id, who) { const f = this.fileRow(id); return this.record(f.order_id, who, 'fileRemove', () => this.doRemoveFile(id, who), { file: f.id }); }
  doRemoveFile(id, who) {
    const f = this.fileRow(id);
    const full = this.filePath(f);
    if (!fs.existsSync(full)) this.putBack(f, full); // 已被直接删掉的，用保护副本放进回收站，仍可反悔
    const trash = this.toTrash(full);
    fs.rmSync(this.safePath(f.id), { force: true });
    const back = this.wasDone(f);
    this.tx(() => {
      this.sql('UPDATE files SET deleted=1,missing=0,trash=?,seq=? WHERE id=?').run(trash, this.bump(), f.id);
      this.afterFile(this.row(f.order_id), back ? f.type : '', back, who, `删除了 ${f.name}${back ? `（「${f.type}」退回已完成）` : ''}`);
    });
    this.changed(f.order_id);
  }
  restoreFile(id, who) {
    const f = this.fileRow(id, true);
    const r = this.row(f.order_id);
    if (!f.deleted) return this.fileView(f);
    return this.record(r.id, who, 'fileRestore', () => this.doRestoreFile(f, r, who), { file: f.id });
  }
  doRestoreFile(f, r, who) {
    if (!f.trash || !fs.existsSync(this.abs(f.trash))) throw new UserError('回收站里已经找不到这个文件了', 410);
    const rel = this.freePath([r.folder, f.type, f.subdir].filter(Boolean).join('/'), f.name);
    this.move(this.abs(f.trash), this.abs(rel));
    this.tx(() => {
      this.sql("UPDATE files SET deleted=0,trash='',name=?,seq=? WHERE id=?").run(path.basename(rel), this.bump(), f.id);
      this.afterFile(r, '', false, who, `恢复了 ${f.name}`);
    });
    this.protect(f.id, this.abs(rel));
    this.changed(r.id);
    return this.fileView(this.fileRow(f.id));
  }

  /** 被直接删掉的文件：从保护副本恢复到原位 */
  recoverFile(id, who) {
    const f = this.fileRow(id);
    if (!this.putBack(f, this.filePath(f))) throw new UserError('没有可用的保护副本，去 Windows 回收站里找找', 410);
    this.tx(() => {
      this.sql('UPDATE files SET missing=0,seq=? WHERE id=?').run(this.bump(), f.id);
      this.afterFile(this.row(f.order_id), '', false, who, `恢复了 ${f.name}`);
    });
    this.changed(f.order_id); this.noteIssues();
    return this.fileView(this.fileRow(f.id));
  }
  /** 程序包里被直接删掉的文件：一起恢复，或者一起不要 */
  lostInPack(id, b) { return this.sql('SELECT * FROM files WHERE order_id=? AND type=? AND deleted=0 AND missing=1').all(id, String(b.type || '')).filter((f) => lower(f.subdir.split('/')[0]) === lower(String(b.name || ''))); }
  recoverPack(id, b, who) {
    const r = this.row(id), back = []; let lost = 0;
    for (const f of this.lostInPack(id, b)) { if (this.putBack(f, this.filePath(f))) back.push(f.id); else lost++; }
    this.tx(() => {
      for (const fid of back) this.sql('UPDATE files SET missing=0,seq=? WHERE id=?').run(this.bump(), fid);
      this.afterFile(r, '', false, who, `恢复了 ${b.name}（${back.length} 个文件）`);
    });
    this.changed(r.id); this.noteIssues();
    return { restored: back.length, lost };
  }
  dropPack(id, b, who) {
    const r = this.row(id), l = this.lostInPack(id, b);
    this.tx(() => {
      for (const f of l) this.sql('UPDATE files SET deleted=1,missing=0,seq=? WHERE id=?').run(this.bump(), f.id);
      this.afterFile(r, '', false, who, `确认不要 ${b.name} 里的 ${l.length} 个文件`);
    });
    for (const f of l) fs.rmSync(this.safePath(f.id), { force: true });
    this.changed(r.id); this.noteIssues();
    return { dropped: l.length };
  }
  recoverOrder(id, who) {
    const r = this.row(id);
    this.makeTypeDirs(r.folder, JSON.parse(r.items));
    let n = 0, lost = 0;
    const back = [];
    for (const f of this.sql('SELECT * FROM files WHERE order_id=? AND deleted=0').all(r.id)) { if (this.putBack(f, this.filePath(f))) { n++; back.push(f.id); } else lost++; }
    this.tx(() => {
      for (const fid of back) this.sql('UPDATE files SET missing=0,seq=? WHERE id=?').run(this.bump(), fid);
      this.afterFile(r, '', false, who, `恢复了文件夹（${n} 个文件）`);
    });
    this.scanOrder(this.row(r.id), { who });
    this.changed(r.id); this.noteIssues();
    return { restored: n, lost };
  }
  /** 给客户端同步用：since 之后变动过的订单和文件 */
  changes(since) {
    const s = Number(since) || 0;
    return {
      seq: this.seq, rules: this.settings.folderRules,
      orders: this.sql('SELECT id,folder,items,deleted FROM orders WHERE seq>?').all(s)
        .map((r) => ({ id: r.id, folder: r.folder, deleted: !!r.deleted, types: Object.entries(JSON.parse(r.items)).filter(([, v]) => v !== 'none').map(([t]) => t) })),
      files: this.sql('SELECT id,order_id,type,subdir,name,size,mtime,rev,deleted FROM files WHERE seq>? AND missing=0').all(s)
        .map((f) => ({ id: f.id, orderId: f.order_id, type: f.type, subdir: f.subdir, name: f.name, size: f.size, mtime: f.mtime, rev: f.rev, deleted: !!f.deleted })),
    };
  }

  // ---------- 设置 ----------
  cleanFields(input) {
    const base = new Map(R.DEFAULT_FIELDS.map((f) => [f.id, f]));
    const out = [], seen = new Set(), names = new Set();
    for (const f of Array.isArray(input) ? input : this.settings.fields) {
      const b = base.get(f.id);
      if (!b && f.builtin) continue;
      const id = b ? f.id : /^x\w+$/.test(f.id) ? f.id : 'x' + crypto.randomBytes(4).toString('hex');
      const name = R.cleanName(f.name, 16);
      if (!name) throw new UserError('字段名不能为空');
      if (names.has(lower(name))) throw new UserError(`字段「${name}」重复了`);
      if (seen.has(id)) continue;
      seen.add(id); names.add(lower(name));
      const kind = b ? b.kind : R.KINDS[f.kind] ? f.kind : 'text';
      const group = b ? b.group : R.GROUPS.some(([g]) => g === f.group) ? f.group : 'content';
      const on = b && b.core ? true : !!f.on;
      const x = { id, name, group, kind, on, table: b && b.core ? true : !!f.table };
      if (b) x.builtin = true;
      if (b && b.core) x.core = true;
      const blank = R.blankName(this.settings?.fields.find((y) => y.id === id)); if (!b && kind === 'select' && blank) x.blank = blank; // 写手列改了名字，空着仍然是「自己」
      if (kind === 'select') x.options = [...new Set((f.options || []).map((o) => R.cleanName(o, 20)).filter(Boolean))].slice(0, 50);
      out.push(x);
    }
    for (const [id, f] of base) if (!seen.has(id)) out.push(structuredClone(f));
    return out;
  }
  /** 去掉已经取消的内置列（1.0.4 有过单独的「文件」列），免得留个空列在表里 */
  static dropOld(s) { return { ...s, fields: s.fields.filter((f) => !f.builtin || R.DEFAULT_FIELDS.some((x) => x.id === f.id)) }; }
  saveSettings(input, who, more) {
    const was = this.settings;
    if (Number(input.rev) !== this.settings.rev) throw new UserError('设置刚被别人改过，请重新打开设置页', 409);
    const uniq = (list, what) => { const s = new Set(); for (const x of list) { if (s.has(lower(x))) throw new UserError(`${what}「${x}」重复了`); s.add(lower(x)); } };
    const newId = (p) => p + crypto.randomBytes(4).toString('hex');
    const categories = (input.categories || []).map((c) => {
      const name = R.cleanName(c.name, 20).replace(/^[_.]+/, '');
      if (!name) throw new UserError('专业类型的名称不能为空');
      const types = (c.types || []).map((t) => R.cleanName(t, 20).replace(/^[_.]+/, '')).filter(Boolean);
      uniq(types, `${name} 的文件分类`);
      return { id: /^c\w+$/.test(c.id) ? c.id : newId('c'), name, major: !!c.major, types };
    });
    if (!categories.length) throw new UserError('至少保留一个专业类型');
    uniq(categories.map((c) => c.name), '专业类型'); uniq(categories.map((c) => c.id), '专业类型编号');
    const tags = (input.tags || []).map((t) => {
      const name = R.cleanName(t.name, 12);
      if (!name) throw new UserError('标签名不能为空');
      return { id: /^t\w+$/.test(t.id) ? t.id : newId('t'), name, color: R.COLORS.includes(t.color) ? t.color : 'gray', hint: R.TAG_HINTS[t.hint] ? t.hint : '', clear: !!t.clear };
    });
    uniq(tags.map((t) => t.name), '标签');
    const fields = this.cleanFields(input.fields);
    // 一键复制的格式：没传就照旧；只留能拼的栏目，空的格式不要
    const can = new Set(R.copyFields(fields).map((f) => f.id)), copies = input.copies === undefined ? this.settings.copies : (Array.isArray(input.copies) ? input.copies : []).map((c) => ({ parts: [...new Set((c?.parts || []).filter((id) => can.has(id)))].slice(0, 8), sep: Object.hasOwn(R.SEPS, c?.sep) ? c.sep : '-' })).filter((c) => c.parts.length).slice(0, 6);
    const folderRules = {};
    for (const [k, v] of Object.entries(R.FOLDER_RULES)) folderRules[k] = v[input.folderRules?.[k]] ? input.folderRules[k] : this.settings.folderRules[k];
    for (const old of this.settings.categories) {
      if (categories.some((c) => c.id === old.id)) continue;
      const n = this.sql('SELECT COUNT(*) n FROM orders WHERE deleted=0 AND category=?').get(old.id).n;
      if (n) throw new UserError(`「${old.name}」里还有 ${n} 个订单，先把它们改到别的专业类型再删`);
    }
    // 类别改名：磁盘上的文件夹跟着改
    const renames = [];
    for (const c of categories) {
      const old = this.cat(c.id);
      if (old && old.name !== c.name) renames.push([old.name, c.name, c.id]);
    }
    for (const [a, b] of renames) if (lower(a) !== lower(b) && fs.existsSync(this.abs(b))) throw new UserError(`归档目录里已经有「${b}」文件夹了`);
    const done = [];
    try {
      for (const [a, b] of renames) if (fs.existsSync(this.abs(a))) { this.move(this.abs(a), this.abs(b)); done.push([a, b]); }
      this.tx(() => {
        for (const [a, b, id] of renames) {
          for (const r of this.sql('SELECT id,folder FROM orders WHERE category=? AND deleted=0').all(id)) {
            if (r.folder.startsWith(a + '/')) this.sql('UPDATE orders SET folder=?,seq=? WHERE id=?').run(b + r.folder.slice(a.length), this.bump(), r.id);
          }
        }
        this.settings = { rev: this.settings.rev + 1, categories, tags, fields, folderRules, ...(copies && { copies: copies.length ? copies : [structuredClone(R.COPY)] }) };
        this.meta('settings', JSON.stringify(this.settings));
        const part = [['categories', '专业类型'], ['tags', '标签'], ['fields', '字段'], ['folderRules', '文件夹规则'], ['copies', '一键复制']].filter(([k]) => JSON.stringify(was[k]) !== JSON.stringify(this.settings[k])).map(([, n]) => n);
        if (part.length) this.log(null, who, more?.text || `修改了设置：${part.join('、')}`, false, 'settings', { was, now: this.settings, ...(more?.undoes && { undoes: more.undoes }) });
      });
    } catch (e) {
      for (const [a, b] of done.reverse()) fs.renameSync(this.abs(b), this.abs(a));
      this.settings = Store.dropOld(JSON.parse(this.meta('settings')));
      throw e;
    }
    for (const c of categories) fs.mkdirSync(this.abs(c.name), { recursive: true });
    this.emit('settings', this.settings);
    if (renames.length) { this.emit('reload'); this.emit('seq', this.seq); }
    return this.settings;
  }

  // ---------- 扫描：直接在资源管理器里放进来的文件也能认出来 ----------
  walk(base) {
    const out = [];
    const go = (dir, rel, depth) => {
      let list;
      try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
      for (const e of list) {
        const p = rel ? rel + '/' + e.name : e.name;
        if (e.isDirectory()) { if (!R.IGNORE_DIR.test(e.name) && depth < 12) go(path.join(dir, e.name), p, depth + 1); }
        else if (e.isFile() && !R.IGNORE_FILE.test(e.name)) {
          try { const st = fs.statSync(path.join(dir, e.name)); out.push({ rel: p, size: st.size, mtime: Math.round(st.mtimeMs), born: st.birthtimeMs }); } catch { /* 刚被删 */ }
        }
      }
    };
    go(base, '', 0);
    return out.map((f) => {
      const parts = f.rel.split('/');
      const name = parts.pop();
      return { ...f, type: parts.shift() || '', subdir: parts.join('/'), name };
    });
  }
  /** 直接放进订单文件夹的程序包：整个挪进「毕业设计」，里面一个文件都不改。还在复制就先等等。挪了返回 true */
  tuckPrograms(r, base, seen) {
    const types = this.typesOf(r), had = new Set(this.sql('SELECT DISTINCT type FROM files WHERE order_id=? AND deleted=0').all(r.id).map((x) => x.type)), tops = new Map();
    for (const f of seen) if (f.type && !types.includes(f.type) && !R.isRef(f.type) && !had.has(f.type)) (tops.get(f.type) || tops.set(f.type, []).get(f.type)).push(f);
    let moved = false;
    for (const [name, l] of tops) {
      if (!R.isProgram(l.map((f) => f.rel))) continue;
      const to = R.guessType('源码', types, true) || '毕业设计', hold = (ms) => { for (const f of l) f.wait = true; this.dirty.add(lower(r.folder)); clearTimeout(this.scanTimer); this.scanTimer = setTimeout(() => this.scanDirty(), ms); };
      if (Date.now() - Math.max(...l.map((f) => f.born)) < 4000) { hold(4500); continue; }
      try { this.move(path.join(base, name), this.abs(this.freePath(r.folder + '/' + to, name))); moved = true; } catch { hold(15000); /* 里面有文件开着，过会儿再挪 */ }
    }
    return moved;
  }
  /**
   * 有人直接动了订单文件夹：让系统和磁盘重新一致，按设置里的「文件夹规则」处理。
   * 整个订单文件夹不见了时不在这里处理（见 findLost），免得把「盘没插」当成全删了。
   */
  scanOrder(r, { who = '文件夹', quiet = false, tidy = true } = {}) {
    const base = this.abs(r.folder);
    if (!fs.existsSync(base)) return false;
    const rules = this.settings.folderRules;
    const key = (f) => lower([f.type, f.subdir, f.name].filter(Boolean).join('/'));
    const known = new Map(this.sql('SELECT * FROM files WHERE order_id=? AND deleted=0').all(r.id).map((f) => [key(f), f]));
    const fresh = [], updated = [], seen = this.walk(base);
    if (tidy && !quiet && rules.add === 'tidy' && this.tuckPrograms(r, base, seen)) return this.scanOrder(r, { who, quiet, tidy });
    for (const f of seen) {
      if (f.wait) continue;
      const k = key(f), old = known.get(k);
      if (!old) { fresh.push(f); continue; }
      known.delete(k);
      if (old.size !== f.size || old.mtime !== f.mtime || old.missing) updated.push([old, f]);
    }
    const gone = [...known.values()];
    if (!fresh.length && !updated.length && !gone.some((g) => !g.missing)) return false;
    const guard = []; // 需要更新保护副本的 [id, 完整路径]
    const full = (f) => this.abs(r.folder, f.type, f.subdir, f.name);
    this.tx(() => {
      const notes = [];
      for (const [old, f] of updated) {
        const same = old.size === f.size && old.mtime === f.mtime;
        this.sql('UPDATE files SET size=?,mtime=?,missing=0,rev=rev+?,seq=? WHERE id=?').run(f.size, f.mtime, same ? 0 : 1, this.bump(), old.id);
        if (!same) guard.push([old.id, full(f)]);
        notes.push(same ? `${f.name} 又放回来了` : `更新了 ${f.name}`);
      }
      for (const f of fresh) {
        const i = gone.findIndex((m) => m.size === f.size && m.mtime === f.mtime && f.size > 0);
        if (i >= 0) { // 大小和时间都一样：是挪了位置或改了名
          const m = gone.splice(i, 1)[0];
          if (rules.rename === 'revert' && !m.missing) {
            try { this.move(full(f), full(m)); notes.push(`${m.name} 被直接改成 ${f.rel}，已改回`); continue; } catch { /* 正被打开，改不回就先跟着走 */ }
          }
          this.sql('UPDATE files SET type=?,subdir=?,name=?,missing=0,seq=? WHERE id=?').run(f.type, f.subdir, f.name, this.bump(), m.id);
          notes.push(`${m.name} 改到 ${f.rel}`);
          continue;
        }
        const from = f.rel;
        if (tidy && rules.add === 'tidy' && !f.subdir) {
          const type = f.type || R.guessType(f.name, this.typesOf(r), true);
          const name = type && !R.isRef(type) && !/^\d{4}-/.test(f.name) ? R.archiveName(f.name, type, r, R.fileDay(f.mtime)) : f.name;
          if (type && (type !== f.type || name !== f.name)) {
            try {
              const rel = this.freePath(r.folder + '/' + type, name);
              this.move(full(f), this.abs(rel));
              f.type = type; f.name = path.basename(rel);
            } catch { /* 正被打开：先按原样登记 */ }
          }
        }
        const res = this.sql('INSERT INTO files(order_id,type,subdir,name,original,size,mtime,note,seq,uploaded_at,uploaded_by) VALUES(?,?,?,?,?,?,?,?,?,?,?)')
          .run(r.id, f.type, f.subdir, f.name, path.posix.basename(from), f.size, f.mtime, quiet || R.isSource(f.type, f.name) ? '' : this.reason(r.id, f.type), this.bump(), quiet ? new Date(f.mtime).toISOString() : now(), who);
        guard.push([Number(res.lastInsertRowid), full(f)]);
        notes.push(`放入了 ${from}`);
        if (f.type) this.afterFile(r, f.type, !R.isSource(f.type, f.name), who, '');
      }
      for (const m of gone) {
        if (m.missing && rules.remove === 'ask') continue;
        if (rules.remove === 'restore' && this.putBack(m, full(m))) {
          this.sql('UPDATE files SET missing=0,seq=? WHERE id=?').run(this.bump(), m.id);
          notes.push(`${m.name} 被直接删除，已自动恢复`);
        } else if (rules.remove === 'follow') {
          const keep = this.putBack(m, full(m)) ? this.toTrash(full(m)) : '';
          fs.rmSync(this.safePath(m.id), { force: true });
          this.sql('UPDATE files SET deleted=1,missing=0,trash=?,seq=? WHERE id=?').run(keep, this.bump(), m.id);
          notes.push(`${m.name} 被直接删除，系统已跟着删除`);
        } else if (!m.missing) {
          this.sql('UPDATE files SET missing=1 WHERE id=?').run(m.id);
          notes.push(`${m.name} 被直接从文件夹移走，等待确认`);
        }
      }
      this.sql('UPDATE orders SET seq=?,updated_at=?,updated_by=? WHERE id=?').run(this.bump(), now(), who, r.id);
      if (!quiet && notes.length) this.log(r.id, who, notes.slice(0, 5).join('；') + (notes.length > 5 ? ` 等 ${notes.length} 处` : ''));
    });
    for (const [id, p] of guard) this.protect(id, p);
    this.changed(r.id);
    return true;
  }
  /** 订单文件夹不在原位：多半是被直接改名或挪到别的类别下了，按编号或里面的文件认回来 */
  findLost() {
    const lost = this.sql('SELECT * FROM orders WHERE deleted=0').all().filter((r) => !fs.existsSync(this.abs(r.folder)) && fs.existsSync(this.abs(r.folder.split('/')[0])));
    if (!lost.length) return;
    const free = this.unregistered();
    for (const r of lost) {
      const files = this.sql('SELECT type,subdir,name,size FROM files WHERE order_id=? AND deleted=0 AND missing=0').all(r.id);
      const hit = free.find((u) => u.code && lower(u.code) === lower(r.code))
        || (!r.code && r.title && free.find((u) => !u.code && u.title === r.title))
        || free.find((u) => files.some((f) => { try { return f.size > 0 && fs.statSync(this.abs(u.folder, f.type, f.subdir, f.name)).size === f.size; } catch { return false; } }));
      const c = hit && this.settings.categories.find((x) => lower(x.name) === lower(hit.category));
      if (hit && c) {
        free.splice(free.indexOf(hit), 1);
        if (this.settings.folderRules.rename === 'revert') {
          try { this.move(this.abs(hit.folder), this.abs(r.folder)); this.log(r.id, '文件夹', `订单文件夹被直接改名为「${path.basename(hit.folder)}」，已改回`); this.changed(r.id); continue; } catch { /* 正被打开，先跟着走 */ }
        }
        const title = hit.title && hit.title !== '未定题目' ? hit.title : r.title;
        const code = r.code || (this.codeTaken(hit.code, r.id) ? '' : hit.code); // 本来没编号，在文件夹名上补了编号的，跟着记上
        this.tx(() => {
          this.sql('UPDATE orders SET code=?,folder=?,title=?,major=?,category=?,seq=?,updated_at=?,updated_by=? WHERE id=?')
            .run(code, hit.folder, title, hit.major || r.major, c.id, this.bump(), now(), '文件夹', r.id);
          this.log(r.id, '文件夹', `订单文件夹被直接改名为「${path.basename(hit.folder)}」，系统已跟着改`);
        });
        this.changed(r.id);
      } else if (this.settings.folderRules.remove === 'restore') this.recoverOrder(r.id, '文件夹');
    }
  }
  /** 需要人确认的事：文件被直接删了、整个文件夹不见了、有没登记的文件夹 */
  issues() {
    const out = [];
    for (const r of this.sql('SELECT * FROM orders WHERE deleted=0').all()) {
      if (fs.existsSync(this.abs(r.folder))) continue;
      const ids = this.sql('SELECT id FROM files WHERE order_id=? AND deleted=0').all(r.id);
      out.push({ kind: 'folder', orderId: r.id, code: r.code, title: r.title, folder: r.folder, files: ids.length, canRestore: ids.filter((f) => fs.existsSync(this.safePath(f.id))).length });
    }
    const lost = new Set(out.map((x) => x.orderId)), packs = new Map(); // 程序包少了多少文件都只提醒一条
    for (const f of this.sql('SELECT f.*, o.code, o.title FROM files f JOIN orders o ON o.id=f.order_id WHERE f.missing=1 AND f.deleted=0 AND o.deleted=0').all()) {
      if (lost.has(f.order_id)) continue;
      if (f.subdir) {
        const name = f.subdir.split('/')[0], k = [f.order_id, f.type, lower(name)].join('/'), p = packs.get(k) || { kind: 'pack', orderId: f.order_id, code: f.code, title: f.title, type: f.type, name, files: 0, canRestore: false };
        if (!packs.has(k)) { packs.set(k, p); out.push(p); }
        p.files++; p.canRestore ||= fs.existsSync(this.safePath(f.id));
      } else out.push({ kind: 'file', orderId: f.order_id, code: f.code, title: f.title, fileId: f.id, type: f.type, name: f.name, canRestore: fs.existsSync(this.safePath(f.id)) });
    }
    const n = this.unregistered().length;
    if (n) out.push({ kind: 'new', count: n });
    return out;
  }
  noteIssues() { try { this.emit('issues', this.issues()); } catch (e) { this.emit('problem', '检查文件夹失败：' + e.message); } }
  scanAll() { try { this.findLost(); } catch (e) { this.emit('problem', '检查文件夹失败：' + e.message); } for (const r of this.sql('SELECT * FROM orders WHERE deleted=0').all()) { try { this.scanOrder(r); } catch (e) { this.emit('problem', `${R.orderName(r)} 扫描失败：${e.message}`); } } }
  startWatch() {
    if (this.closed) return;
    try {
      this.watcher = fs.watch(this.root, { recursive: true }, (_ev, file) => {
        if (!file) return;
        const p = String(file).split(/[\\/]/);
        if (p[0].startsWith('_') || p[0].startsWith('.')) return;
        if (p.length > 1) this.dirty.add(lower(p[0] + '/' + p[1]));
        clearTimeout(this.scanTimer);
        this.scanTimer = setTimeout(() => this.scanDirty(), 2000);
      });
      this.watcher.on('error', () => { this.watcher.close(); this.watchRetry = setTimeout(() => this.startWatch(), 10000); });
    } catch (e) { this.emit('problem', '无法监视归档目录：' + e.message); }
  }
  scanDirty() {
    const set = this.dirty; this.dirty = new Set();
    try { this.findLost(); } catch (e) { this.emit('problem', '检查文件夹失败：' + e.message); }
    for (const r of this.sql('SELECT * FROM orders WHERE deleted=0').all()) {
      if (!set.has(lower(r.folder))) continue;
      try { this.scanOrder(r); } catch (e) { this.emit('problem', `${R.orderName(r)} 扫描失败：${e.message}`); }
    }
    this.noteIssues();
  }

  /** 归档目录里还没登记的订单文件夹 */
  unregistered() {
    const have = new Set(this.sql('SELECT folder FROM orders WHERE deleted=0').all().map((r) => lower(r.folder)));
    const out = [];
    for (const d of fs.readdirSync(this.root, { withFileTypes: true })) {
      if (!d.isDirectory() || /^[_.$]/.test(d.name) || /^(System Volume Information)$/i.test(d.name)) continue;
      const c = this.settings.categories.find((x) => lower(x.name) === lower(d.name));
      for (const e of fs.readdirSync(path.join(this.root, d.name), { withFileTypes: true })) {
        if (!e.isDirectory() || /^[_.]/.test(e.name)) continue;
        const folder = d.name + '/' + e.name;
        if (have.has(lower(folder))) continue;
        const st = fs.statSync(this.abs(folder));
        const ref = R.ymd(new Date(Math.min(st.birthtimeMs || Infinity, st.mtimeMs)));
        const types = fs.readdirSync(this.abs(folder), { withFileTypes: true }).filter((x) => x.isDirectory() && !R.IGNORE_DIR.test(x.name)).map((x) => x.name);
        out.push({ folder, category: d.name, isNewCategory: !c, types, ...R.parseFolder(e.name, c ? c.major : true, ref) });
      }
    }
    return out;
  }
  /** 把选中的旧文件夹登记成订单。只登记，不移动、不改名 */
  importFolders(folders, { done } = {}, who) {
    const pick = new Set(folders);
    const list = this.unregistered().filter((u) => pick.has(u.folder));
    const ids = [];
    for (const u of list) {
      let c = this.settings.categories.find((x) => lower(x.name) === lower(u.category));
      if (!c) {
        c = { id: 'c' + crypto.randomBytes(4).toString('hex'), name: u.category, major: true, types: u.types.length ? u.types.slice(0, 12) : ['论文'] };
        this.settings = { ...this.settings, rev: this.settings.rev + 1, categories: [...this.settings.categories, c] };
        this.meta('settings', JSON.stringify(this.settings));
        this.emit('settings', this.settings);
      }
      const id = this.tx(() => {
        const intake = u.intakeDate || R.ymd(fs.statSync(this.abs(u.folder)).mtime);
        const items = Object.fromEntries([...new Set([...c.types, ...u.types])].map((t) => [t, 'none']));
        const t = now();
        const res = this.sql(`INSERT INTO orders(code,category,major,title,note,intake_date,status,done_date,items,folder,seq,created_at,created_by,updated_at,updated_by) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
          .run(u.code, c.id, u.major, u.title, u.note, intake, done ? 'done' : 'active', done ? R.ymd() : '', JSON.stringify(items), u.folder, this.bump(), t, who, t, who);
        const newId = Number(res.lastInsertRowid);
        this.log(newId, who, '从已有文件夹导入', false, 'import');
        return newId;
      });
      this.scanOrder(this.row(id), { who: '导入', quiet: true, tidy: false });
      // 有文件的项目算已完成；空着的文件夹算待做（已完结的旧单除外）
      const o = this.view(this.row(id));
      if (!done) for (const t of u.types) if (!R.isRef(t) && o.items[t] === 'none') o.items[t] = 'todo';
      this.sql('UPDATE orders SET items=?,seq=? WHERE id=?').run(JSON.stringify(o.items), this.bump(), id);
      this.changed(id);
      ids.push(id);
    }
    this.noteIssues();
    return { count: ids.length };
  }
}

Object.assign(Store.prototype, require('./history.js')({ UserError, FIELDS }));

module.exports = { Store, UserError, SYS, TRASH };
