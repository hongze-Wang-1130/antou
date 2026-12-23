'use strict';
/* 改动记录：每次改动前后各拍一份快照，记下「从什么改成什么」，任何一步都能单独还原。还有回收站和当天对账。
   这里的方法会装到 Store 上（见 store.js 末尾）。 */
const fs = require('node:fs');
const R = require('../ui/rules.js');

const now = () => new Date().toISOString();
const dayStart = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.toISOString(); };
const same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);
// 哪种改动能还原、还原要什么权限
const CAN = { edit: 'edit', move: 'edit', create: 'remove', remove: 'remove', restore: 'remove', fileAdd: 'remove', fileRemove: 'remove', fileRestore: 'remove', fileMove: 'edit', fileNote: 'edit', settings: 'settings' };
const GROUP = { edit: ['edit', 'fileNote', 'settings'], move: ['move'], new: ['create', 'import', 'restore'], gone: ['remove', 'fileRemove'], file: ['fileAdd', 'fileRemove', 'fileRestore', 'fileMove', 'fileNote'] };
const GONE = ['finalTitle', 'deadline']; // 去掉了的栏，旧记录里还有
const ASK = ['id', 'order_id', 'type', 'what', 'said', 'src', 'tag', 'done_at', 'done_by', 'created_at', 'created_by'];
const brief = (s, n = 60) => (s.length > n ? s.slice(0, n) + '…' : s);

module.exports = ({ UserError, FIELDS }) => ({
  // ---------- 记 ----------
  /** 所有改动都从这里记。正在 record 里时先攒着，结束时和快照的差别一起写成一条 */
  log(orderId, who, what, money, kind = 'info', data) {
    if (!what) return;
    if (this.rec) { this.rec.texts.push({ what, money: !!money }); return; }
    const id = this.sql('INSERT INTO log(order_id,ts,who,what,money,kind,data,batch,undoes) VALUES(?,?,?,?,?,?,?,?,?)')
      .run(orderId, now(), who, what, money ? 1 : 0, kind, data ? JSON.stringify(data) : '', String(this.batch?.() || '').slice(0, 40), data?.undoes || 0).lastInsertRowid;
    this.emit('log', this.logView(this.sql('SELECT * FROM log WHERE id=?').get(id)));
  },
  snap(id) {
    const r = this.row(id, true), v = this.view(r, {}, []);
    return { v: Object.fromEntries(Object.keys(FIELDS).map((k) => [k, v[k]])), asks: new Map(this.sql('SELECT * FROM asks WHERE order_id=?').all(r.id).map((a) => [a.id, { ...a }])) };
  },
  /** 执行一次改动并记录。more 是额外要留的信息，可以是函数（拿到执行结果再算）；more.text 会代替自动生成的说明 */
  record(orderId, who, kind, fn, more) {
    if (this.rec) return fn();
    const a = this.snap(orderId), rec = { texts: [] };
    this.rec = rec;
    let out;
    try { out = fn(); } finally { this.rec = null; }
    const b = this.snap(orderId), money = new Set(this.moneyFields()), pub = { b: {}, a: {} }, priv = { b: {}, a: {} };
    for (const k of Object.keys(FIELDS)) {
      if (same(a.v[k], b.v[k])) continue;
      if (k !== 'items' && k !== 'extra') { pub.b[k] = a.v[k]; pub.a[k] = b.v[k]; continue; }
      const none = k === 'items' ? 'none' : null;
      for (const i of new Set([...Object.keys(a.v[k]), ...Object.keys(b.v[k])])) {
        const x = a.v[k][i] ?? none, y = b.v[k][i] ?? none, d = k === 'extra' && money.has(i) ? priv : pub;
        if (x !== y) { (d.b[k] ||= {})[i] = x; (d.a[k] ||= {})[i] = y; }
      }
    }
    const asks = [...new Set([...a.asks.keys(), ...b.asks.keys()])].filter((i) => !same(a.asks.get(i), b.asks.get(i))).map((id) => ({ id, was: a.asks.get(id) || null, now: b.asks.get(id) || null }));
    if (asks.length) pub.asks = asks;
    const { text, ...extra } = (typeof more === 'function' ? more(out) : more) || {}, say = (m) => rec.texts.filter((t) => t.money === m).map((t) => t.what).join('；');
    this.tx(() => {
      const hasPriv = Object.keys(priv.b).length > 0, hasPub = say(false) || Object.keys(pub.b).length > 0 || asks.length > 0;
      if (hasPub) this.log(orderId, who, text || say(false) || '改了订单', false, kind, { ...pub, ...extra });
      if (hasPriv) this.log(orderId, who, text && !hasPub ? text : say(true) || '改了金额', true, kind === 'edit' ? 'edit' : 'info', { ...priv, ...(hasPub ? {} : extra) });
    });
    return out;
  },
  /** 一个值显示成人能看懂的字 */
  say(k, v) {
    if (v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length)) return k === 'tags' ? '没标' : '空';
    if (k === 'category') return this.cat(v)?.name || '已删掉的类型';
    if (k === 'tags') return v.map((t) => this.tagName(t)).join('、');
    if (k === 'status') return v === 'done' ? '已完结' : '进行中';
    return v === true ? '是' : brief(String(v));
  },

  // ---------- 看 ----------
  logView(l) {
    const o = l.order_id && this.sql('SELECT code,title,client,deleted FROM orders WHERE id=?').get(l.order_id);
    // 现在还原它已经没有意义的：说一句现在是什么情况，代替按钮
    let moot = '';
    if (l.kind === 'edit' && l.data && Object.keys(JSON.parse(l.data).b || {}).every((k) => GONE.includes(k)) && Object.keys(JSON.parse(l.data).b || {}).length) moot = '这一栏去掉了'; else if (l.kind === 'remove') moot = o && !o.deleted ? '已恢复' : ''; else if (o?.deleted) moot = '在回收站';
    else if (l.kind === 'fileRemove' || l.kind === 'fileAdd') { const f = l.data && this.sql('SELECT deleted FROM files WHERE id=?').get(JSON.parse(l.data).file || 0); if (f && !!f.deleted !== (l.kind === 'fileRemove')) moot = f.deleted ? '在回收站' : '已恢复'; }
    const file = /^file/.test(l.kind) && l.data ? this.sql('SELECT id,name FROM files WHERE id=?').get(JSON.parse(l.data).file || 0) : null; // 说的是哪个文件，界面上好直接找到它
    return { ...(file && { file: file.id, fileName: file.name }), id: l.id, ts: l.ts, who: l.who, kind: l.kind, what: l.what, money: l.money, batch: l.batch, undone: l.undone, can: !!CAN[l.kind] && !!l.data, moot, back: l.undoes > 0, ...(l.undone && { by: this.sql("SELECT id FROM log WHERE undoes=? AND undone='' ORDER BY id DESC").get(l.id)?.id }), orderId: l.order_id, ...(o && { code: o.code, title: o.title, client: o.client, gone: !!o.deleted }) };
  },
  history({ order, before, limit = 200, q, kind } = {}, perms) {
    const on = ['l.money<=?', 'l.undoes=0'], p = [!perms || perms.money ? 1 : 0];
    if (order) { on.push('l.order_id=?'); p.push(Number(order)); }
    if (before) { on.push('l.id<?'); p.push(Number(before)); }
    if (kind === 'folder') on.push("l.who='文件夹'"); else if (GROUP[kind]) on.push(`l.kind IN (${GROUP[kind].map((k) => `'${k}'`).join(',')})`);
    for (const w of String(q || '').trim().slice(0, 60).split(/\s+/).filter(Boolean)) { on.push("(l.what||' '||ifnull(o.code,'')||' '||ifnull(o.title,'')||' '||ifnull(o.client,'')) LIKE ? ESCAPE '\\'"); p.push('%' + w.replace(/[\\%_]/g, '\\$&') + '%'); }
    const n = Math.max(1, Math.min(500, Number(limit) || 200));
    const rows = this.db.prepare(`SELECT l.* FROM log l LEFT JOIN orders o ON o.id=l.order_id WHERE ${on.join(' AND ')} ORDER BY l.id DESC LIMIT ${n + 1}`).all(...p);
    return { rows: rows.slice(0, n).map((l) => this.logView(l)), more: rows.length > n };
  },
  logs(id, perms) { return this.history({ order: id, limit: 100 }, perms).rows; },
  /** 今天改过、而且现在和今天一开始不一样的格子：{订单: {字段: {from, at}}} */
  marks(perms) {
    const out = {}, first = {};
    for (const l of this.sql("SELECT * FROM log WHERE ts>=? AND undone='' AND undoes=0 AND data<>'' AND order_id IS NOT NULL AND kind<>'create' ORDER BY id").all(dayStart())) {
      if (l.money && perms && !perms.money) continue;
      const d = JSON.parse(l.data);
      const put = (f, from, raw) => { const m = (out[l.order_id] ||= {}); if (!m[f]) { m[f] = { from }; if (raw) (first[l.order_id] ||= {})[f] = raw; } m[f].at = l.ts; };
      for (const [k, v] of Object.entries(d.b || {})) {
        if (k === 'checkedDate' || k === 'status' || GONE.includes(k)) continue;
        if (k === 'extra') for (const [i, x] of Object.entries(v)) put(i, this.say(i, x), { in: 'extra', v: x });
        else if (k === 'items') { const t = Object.entries(v).map(([i, s]) => `${i} ${R.STATES[s]}`).join('、'); for (const f of ['doneItems', 'todoItems']) put(f, t); }
        else put(k, this.say(k, v), { v });
      }
      const tags = (d.asks || []).filter((a) => a.was && a.now && a.was.tag !== a.now.tag);
      if (tags.length) put('tags', tags.map((a) => `${a.was.type || a.was.what} ${this.tagName(a.was.tag)}`).join('、'));
    }
    for (const [id, m] of Object.entries(out)) {
      const o = this.sql('SELECT * FROM orders WHERE id=? AND deleted=0').get(Number(id)); if (!o) { delete out[id]; continue; }
      const v = this.view(o, {}, []);
      for (const [f, raw] of Object.entries(first[id] || {})) if (same(raw.in ? v.extra[f] ?? null : v[f], raw.v)) delete m[f]; // 又改回原样了
      if (!Object.keys(m).length) delete out[id];
    }
    return out;
  },
  /** 当天对账：今天开始时几单、加了几单、删了几单、现在几单 */
  daily() {
    const d0 = dayStart(), one = (t, ...p) => this.sql(t).get(...p).n;
    const total = one('SELECT COUNT(*) n FROM orders WHERE deleted=0'), added = one('SELECT COUNT(*) n FROM orders WHERE deleted=0 AND created_at>=?', d0);
    let gone = 0, back = 0; const seen = new Set();
    for (const l of this.sql("SELECT l.order_id id,l.kind,o.deleted FROM log l JOIN orders o ON o.id=l.order_id WHERE l.ts>=? AND l.kind IN ('remove','restore') AND o.created_at<? ORDER BY l.id").all(d0, d0)) {
      if (seen.has(l.id)) continue; seen.add(l.id); // 当天第一次动它之前在不在，就是今天开始时在不在
      if (l.kind === 'remove' && l.deleted) gone++; else if (l.kind === 'restore' && !l.deleted) back++;
    }
    const n = {}; for (const r of this.sql("SELECT kind, COUNT(*) n FROM log WHERE ts>=? AND undone='' AND undoes=0 GROUP BY kind").all(d0)) n[r.kind] = r.n;
    return { total, added, gone, back, start: total - added - back + gone, edits: n.edit || 0, moves: n.move || 0, files: n.fileAdd || 0, trash: one('SELECT COUNT(*) n FROM orders WHERE deleted=1') + one('SELECT COUNT(*) n FROM files f JOIN orders o ON o.id=f.order_id WHERE f.deleted=1 AND o.deleted=0') };
  },
  trash() {
    const at = (r) => { const m = /(\d{4}-\d\d-\d\d) (\d\d)(\d\d)(\d\d) /.exec(r.trash); return m ? new Date(`${m[1]}T${m[2]}:${m[3]}:${m[4]}`).toISOString() : r.updated_at || ''; };
    const here = (r) => !!r.trash && fs.existsSync(this.abs(r.trash)), late = (a, b) => (a.at < b.at ? 1 : -1);
    return {
      orders: this.sql('SELECT o.*,(SELECT COUNT(*) FROM files f WHERE f.order_id=o.id AND f.deleted=0) n FROM orders o WHERE deleted=1').all().map((r) => ({ id: r.id, code: r.code, title: r.title, client: r.client, category: this.cat(r.category)?.name || '', files: r.n, at: at(r), who: r.updated_by, here: here(r), ok: here(r) || !r.n })).sort(late),
      files: this.sql('SELECT f.*,o.code,o.title,o.client FROM files f JOIN orders o ON o.id=f.order_id WHERE f.deleted=1 AND o.deleted=0').all().map((f) => ({ id: f.id, name: f.name, type: f.type, size: f.size, orderId: f.order_id, code: f.code, title: f.title, client: f.client, at: at(f), ok: here(f) })).sort(late),
    };
  },

  // ---------- 还原 ----------
  /** 这次操作还有没有能还原的 */
  batchOpen(b) { return this.sql("SELECT kind,data FROM log WHERE batch=? AND batch<>'' AND undone=''").all(String(b)).some((l) => CAN[l.kind] && l.data); },
  /** 还原几条记录，或者一次操作（batch）里的全部。之后又改过的先告诉人（later），force 才覆盖 */
  undo({ ids, batch, force } = {}, who, perms) {
    const get = (id) => this.sql('SELECT * FROM log WHERE id=?').get(Number(id));
    let list = batch ? this.sql("SELECT * FROM log WHERE batch=? AND batch<>'' ORDER BY id DESC").all(String(batch)) : (Array.isArray(ids) ? ids.slice(0, 1000) : []).map(get).filter(Boolean).sort((a, b) => b.id - a.id);
    list = list.filter((l) => CAN[l.kind] && l.data);
    const open = list.filter((l) => !l.undone);
    if (!open.length) throw new UserError(list.length ? '这一步已经还原过了' : '这一步没有可以还原的内容', 409);
    if (perms) for (const l of open) if (!perms[CAN[l.kind]] || (l.money && !perms.money)) throw new UserError('你没有还原这一步的权限', 403);
    if (!force) { const seen = new Set(), later = open.flatMap((l) => this.later(l, seen)); if (later.length) return { later: [...new Set(later)].slice(0, 6), n: later.length }; }
    const done = [], bad = [];
    for (const l of open) { try { this.undoOne(l, who); done.push(l); } catch (e) { if (!(e instanceof UserError)) throw e; bad.push(e.message); } }
    if (!done.length) throw new UserError(bad[0], 409);
    return { count: done.length, orders: [...new Set(done.map((l) => l.order_id).filter(Boolean))], what: this.plain(done.at(-1)), code: done[0].order_id && new Set(done.map((l) => l.order_id)).size === 1 ? R.orderName(this.row(done[0].order_id, true)) : '', bad: [...new Set(bad)] };
  },
  /** 这一步改过的内容，后来又变成别的了：列出来。seen 用来跳过同一次操作里更晚的那条 */
  later(l, seen) {
    const d = JSON.parse(l.data), out = [];
    if (l.kind === 'settings') return same({ ...this.settings, rev: 0 }, { ...d.now, rev: 0 }) ? [] : ['设置后来又改过'];
    const o = l.order_id && this.sql('SELECT * FROM orders WHERE id=? AND deleted=0').get(l.order_id); if (!o || !d.a) return out;
    const v = this.view(o, {}, []), chk = (key, name, cur, was, k) => { if (seen.has(o.id + key)) return; seen.add(o.id + key); if (!same(cur, was)) out.push(`${R.orderName(o)} 的「${name}」现在是「${k === 'items' ? R.STATES[cur] : this.say(k, cur)}」`); };
    for (const [k, x] of Object.entries(d.a)) {
      if (k === 'checkedDate' || GONE.includes(k)) continue;
      if (k === 'extra') for (const [i, y] of Object.entries(x)) chk('x' + i, this.label(i), v.extra[i] ?? null, y, i);
      else if (k === 'items') for (const [i, y] of Object.entries(x)) chk('i' + i, i, v.items[i] || 'none', y, 'items');
      else chk(k, k === 'status' ? '状态' : this.label(k), v[k], x, k);
    }
    for (const a of d.asks || []) {
      if (seen.has('a' + a.id)) continue; seen.add('a' + a.id);
      const cur = this.sql('SELECT * FROM asks WHERE id=?').get(a.id);
      if (!same(cur ? { ...cur } : null, a.now)) { const x = a.now || a.was; out.push(`${R.orderName(o)} 的要求「${x.type || x.what}」后来又改过`); }
    }
    return out;
  },
  /** 「撤回」那条记录，说的其实是原来那一步 */
  plain(l) { for (let n = 0; l.undoes && n < 50; n++) l = this.sql('SELECT * FROM log WHERE id=?').get(l.undoes) || { what: l.what }; return l.what; },
  undoOne(l, who) {
    const d = JSON.parse(l.data), id = l.order_id, src = l.undoes && this.plain(l);
    const more = { undoes: l.id, text: src ? `再次改成：${src}` : `撤回：${l.what}` }, f = d.file;
    const K = {
      remove: () => this.restore(id, who, more), restore: () => this.remove(id, who, more), create: () => this.remove(id, who, more),
      move: () => this.reorder(this.placeBack(d), who, { moved: d.moved, more }),
      settings: () => this.saveSettings({ copies: [], ...d.was, rev: this.settings.rev }, who, more), // 改之前没设过复制格式的，撤销就回到默认
      edit: () => this.record(id, who, 'edit', () => this.applyBack(id, d, who), more),
      fileAdd: () => this.record(id, who, 'fileRemove', () => { this.removeFile(f, who); this.applyBack(id, d, who); }, { ...more, file: f }),
      fileRemove: () => this.record(id, who, 'fileRestore', () => { this.restoreFile(f, who); this.applyBack(id, d, who); }, { ...more, file: f }),
      fileMove: () => { const x = this.fileRow(f), was = { type: x.type, subdir: x.subdir, name: x.name }; this.record(id, who, 'fileMove', () => { this.moveFile(f, d.was, who); this.applyBack(id, d, who); }, { ...more, file: f, was }); },
      fileNote: () => { const was = this.fileRow(f).note; this.record(id, who, 'fileNote', () => this.noteFile(f, d.was, who), { ...more, file: f, was }); },
    };
    K.fileRestore = K.fileAdd;
    if (id && l.kind !== 'remove') { const r = this.row(id, true); if (r.deleted) throw new UserError(`${R.orderName(r)} 在回收站里，先把它恢复`, 409); }
    K[l.kind]();
    this.sql('UPDATE log SET undone=? WHERE id=?').run(now(), l.id);
    if (l.undoes) this.sql("UPDATE log SET undone='' WHERE id=?").run(l.undoes); // 撤回了「撤回」，原来那步又算数了
  },
  applyBack(id, d, who) {
    if (d.b && Object.keys(d.b).length) this.update(id, d.b, who);
    if (!d.asks?.length) return;
    this.tx(() => {
      for (const a of d.asks) {
        if (a.was) this.sql(`INSERT OR REPLACE INTO asks(${ASK.join(',')}) VALUES(${ASK.map(() => '?').join(',')})`).run(...ASK.map((k) => a.was[k]));
        else this.sql('DELETE FROM asks WHERE id=?').run(a.id);
      }
      this.sql('UPDATE orders SET seq=?,updated_at=?,updated_by=? WHERE id=?').run(this.bump(), now(), who, id);
    });
    this.changed(id);
  },
  order() { return this.sql('SELECT id FROM orders WHERE deleted=0 ORDER BY pos, id DESC').all().map((r) => r.id); },
  /** 把挪动过的放回原来的邻居旁边；之后新增的、又挪过的别的订单都不受影响 */
  placeBack(d) {
    const cur = this.order(), alive = new Set(cur);
    if (d.full) return d.was.filter((id) => alive.has(id));
    const mv = new Set(d.moved), out = cur.filter((id) => !mv.has(id));
    d.was.forEach((id, i) => {
      if (!mv.has(id) || !alive.has(id)) return;
      for (let k = i - 1; k >= 0; k--) { const at = out.indexOf(d.was[k]); if (at >= 0) { out.splice(at + 1, 0, id); return; } }
      const next = d.was.slice(i + 1).find((x) => out.includes(x)); out.splice(next ? out.indexOf(next) : 0, 0, id);
    });
    return out;
  },
});
