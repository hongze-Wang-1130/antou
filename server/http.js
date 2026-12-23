'use strict';
/* 网络服务：给客户端和浏览器提供接口、实时推送和界面文件。只用 Node 自带模块。 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { pipeline } = require('node:stream/promises');
const { AsyncLocalStorage } = require('node:async_hooks');
const R = require('../ui/rules.js');
const { Store, UserError } = require('./store.js');
const { ordersToXlsx } = require('./xlsx.js');

const UI = path.join(__dirname, '..', 'ui');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.wasm': 'application/wasm', '.onnx': 'application/octet-stream', '.txt': 'text/plain; charset=utf-8' };
const CSP = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";

class Server {
  constructor(store) {
    this.store = store;
    this.streams = new Set();
    this.fails = new Map(); // ip → {n, until}
    this.http = http.createServer((req, res) => this.handle(req, res));
    this.http.requestTimeout = 0; // 大文件上传可能很久
    this.http.headersTimeout = 30000;
    store.on('order', (o) => this.broadcast('order', (me) => (o.deleted ? o : store.mask(o, me.perms))));
    store.on('settings', (x) => this.broadcast('settings', () => x));
    store.on('log', (l) => this.broadcast('log', (me) => (l.money && !me.perms.money ? null : l)));
    store.batch = () => this.batch.getStore() || ''; // 同一次操作发来的几个请求带同一个号，撤销时一起撤
    store.on('reload', () => this.broadcast('reload', () => null));
    store.on('issues', (x) => this.broadcast('issues', () => x));
    store.on('members', () => { for (const s of this.streams) s.end(); }); // 权限变了：断开重连，重新取数据
    this.batch = new AsyncLocalStorage();
    this.beat = setInterval(() => { for (const s of this.streams) s.write(': \n\n'); }, 20000);
    this.beat.unref();
    this.routes = this.buildRoutes();
  }

  listen(port, host) {
    return new Promise((ok, no) => {
      const fail = (e) => no(e.code === 'EADDRINUSE' ? new UserError(`端口 ${port} 被别的程序占用了，换一个试试`) : e);
      this.http.once('error', fail);
      this.http.listen(port, host, () => { this.http.off('error', fail); ok(this.http.address().port); });
    });
  }
  async close() {
    clearInterval(this.beat);
    for (const s of this.streams) s.end();
    this.http.closeAllConnections();
    await new Promise((r) => this.http.close(r));
  }
  broadcast(event, make) {
    for (const s of this.streams) s.write(`event: ${event}\ndata: ${JSON.stringify(make(s.me) ?? null)}\n\n`);
  }

  token(req) {
    const a = req.headers.authorization;
    if (a && a.startsWith('Bearer ')) return a.slice(7);
    const m = /(?:^|;\s*)od_token=([0-9a-f]{64})/.exec(req.headers.cookie || '');
    return m ? m[1] : '';
  }

  async handle(req, res) {
    const url = new URL(req.url, 'http://x');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    try {
      if (!url.pathname.startsWith('/api/')) return this.static(url.pathname, req, res);
      if (req.method !== 'GET') {
        // 只接受自己界面发来的写操作：自定义请求头让别的网站无法跨站伪造
        if (!req.headers['x-orderdesk']) throw new UserError('请求来源不对', 403);
      }
      if (url.pathname === '/api/ping') return this.json(res, { app: 'orderdesk', version: 1 });
      if (url.pathname === '/api/login' && req.method === 'POST') return await this.login(req, res);
      const token = this.token(req);
      const me = this.store.whoIs(token);
      if (!me) throw new UserError('请先登录', 401);
      for (const [method, re, fn, need] of this.routes) {
        if (method !== req.method) continue;
        const m = re.exec(url.pathname);
        if (!m) continue;
        if (need && !(need === 'admin' ? me.admin : me.perms[need])) throw new UserError(need === 'admin' ? '只有管理员能做这个操作' : `你没有「${R.PERMS[need]}」的权限，找管理员开一下`, 403);
        const out = await this.batch.run(url.searchParams.get('b') || '', () => fn({ req, res, url, me, who: me.name, token, id: m[1], q: url.searchParams }));
        if (out !== undefined) this.json(res, out);
        return;
      }
      throw new UserError('没有这个接口', 404);
    } catch (e) {
      const status = e instanceof UserError ? e.status : 500;
      if (status === 500) this.store.emit('problem', `${req.method} ${url.pathname}：${e.stack || e}`);
      if (res.headersSent) { res.destroy(); return; }
      // 上传被拒时请求体可能还没收完，直接断开，免得继续白传
      if (req.method === 'PUT') res.setHeader('Connection', 'close');
      this.json(res, { error: status === 500 ? '出错了：' + e.message : e.message }, status);
    }
  }
  json(res, data, status = 200) {
    const body = Buffer.from(JSON.stringify(data));
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': body.length, 'Cache-Control': 'no-store' });
    res.end(body);
  }
  static(p, req, res) {
    const rel = p === '/' ? 'index.html' : decodeURIComponent(p).replace(/^\/+/, '');
    const full = path.join(UI, rel);
    const type = MIME[path.extname(full)];
    if (!full.startsWith(UI + path.sep) || !type || !fs.existsSync(full)) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('没有这个页面'); }
    res.writeHead(200, { 'Content-Type': type, 'Content-Security-Policy': CSP, 'X-Frame-Options': 'DENY', 'Cache-Control': 'no-cache', 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp', 'Cross-Origin-Resource-Policy': 'same-origin' });
    res.end(req.method === 'HEAD' ? undefined : fs.readFileSync(full));
  }
  async body(req, limit = 4 * 1024 * 1024) {
    const parts = []; let n = 0;
    for await (const c of req) { n += c.length; if (n > limit) throw new UserError('内容太大了', 413); parts.push(c); }
    try { return JSON.parse(Buffer.concat(parts).toString('utf8') || '{}'); } catch { throw new UserError('请求格式不对'); }
  }

  async login(req, res) {
    const ip = req.socket.remoteAddress;
    const f = this.fails.get(ip);
    if (f && f.n >= 8 && f.until > Date.now()) throw new UserError('密码错太多次了，10 分钟后再试', 429);
    const { password, name } = await this.body(req);
    if (!this.store.members().length) throw new UserError('主机还没有添加成员账号', 403);
    const token = this.store.login(name, password);
    if (!token) {
      this.fails.set(ip, { n: f && f.until > Date.now() ? f.n + 1 : 1, until: Date.now() + 600000 });
      throw new UserError('名字或密码不对', 401);
    }
    this.fails.delete(ip);
    res.setHeader('Set-Cookie', `od_token=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=31536000`);
    this.json(res, { token, name: this.store.whoIs(token).name });
  }

  /** 把上传的内容先收进临时文件，收完整了再交给 done */
  async receive(req, done) {
    const tmp = this.store.tmpFile();
    try {
      await pipeline(req, fs.createWriteStream(tmp));
      const want = req.headers['content-length'];
      if (want !== undefined && fs.statSync(tmp).size !== Number(want)) throw new UserError('文件没有传完整，请重试');
      return done(tmp);
    } finally { fs.rmSync(tmp, { force: true }); }
  }
  sendFile(req, res, f, inline) {
    const full = this.store.filePath(f);
    let st;
    try { st = fs.statSync(full); } catch { throw new UserError('文件不在原来的位置了，可能被移走', 404); }
    const ext = path.extname(f.name).toLowerCase();
    const safe = { '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.txt': 'text/plain; charset=utf-8' };
    const show = inline && safe[ext];
    const stream = fs.createReadStream(full, { end: Math.max(0, st.size - 1) });
    stream.once('error', () => { if (!res.headersSent) this.json(res, { error: '文件正被占用，稍后再试' }, 423); else res.destroy(); });
    stream.once('open', () => {
      res.writeHead(200, {
        'Content-Type': show || 'application/octet-stream', 'Content-Length': st.size, 'Cache-Control': 'no-store', 'X-Rev': f.rev, 'X-Mtime': f.mtime,
        'Content-Disposition': `${show ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.name).replace(/['()*]/g, (c) => '%' + c.charCodeAt(0).toString(16))}`,
      });
      if (st.size === 0) { stream.destroy(); res.end(); } else stream.pipe(res);
    });
    res.once('close', () => stream.destroy());
  }

  buildRoutes() {
    const s = this.store;
    const flag = (q, k) => q.get(k) === '1';
    const mtime = (q) => Number(q.get('mtime')) || 0;
    // 看不到金额的人也不能改金额
    const guard = (o, me) => {
      if (me.perms.money || !o || !o.extra) return o || {};
      const extra = { ...o.extra };
      for (const id of s.moneyFields()) delete extra[id];
      return { ...o, extra };
    };
    // [方法, 路径, 处理, 需要的权限]
    return [
      ['GET', /^\/api\/state$/, ({ me }) => ({ me, today: R.ymd(), seq: s.seq, settings: s.settings, orders: s.list().map((o) => s.mask(o, me.perms)), issues: s.issues() })],
      ['GET', /^\/api\/events$/, ({ req, res, me }) => {
        res.me = me;
        res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
        res.write('retry: 2000\n\n');
        this.streams.add(res);
        req.on('close', () => this.streams.delete(res));
      }],
      ['GET', /^\/api\/changes$/, async ({ req, q }) => {
        const since = Number(q.get('since')) || 0;
        if (since >= s.seq && flag(q, 'wait')) {
          await new Promise((ok) => {
            const end = () => { clearTimeout(t); s.off('seq', end); ok(); };
            const t = setTimeout(end, 25000);
            s.on('seq', end);
            req.on('close', end);
          });
        }
        return s.changes(since);
      }],
      ['POST', /^\/api\/logout$/, ({ res, token }) => { s.dropToken(token); res.setHeader('Set-Cookie', 'od_token=; Path=/; Max-Age=0'); return { ok: true }; }],

      ['POST', /^\/api\/orders$/, async ({ req, who, me }) => { const b = await this.body(req); return s.mask(s.create(guard(b.order, me), who), me.perms); }, 'edit'],
      ['POST', /^\/api\/orders\/batch$/, async ({ req, who, me }) => {
        const b = await this.body(req);
        const list = (Array.isArray(b.orders) ? b.orders : []).map((o) => guard(o, me));
        return { orders: s.createMany(list, who).map((o) => s.mask(o, me.perms)) };
      }, 'edit'],
      ['POST', /^\/api\/orders\/reorder$/, async ({ req, who }) => { const b = await this.body(req); return s.reorder(b.ids, who, { moved: b.moved }); }, 'edit'],
      ['GET', /^\/api\/history$/, ({ q, me }) => ({ ...s.history(Object.fromEntries(q), me.perms), day: s.daily() })],
      ['GET', /^\/api\/history\/batch$/, ({ q }) => ({ open: s.batchOpen(q.get('id')) })],
      ['GET', /^\/api\/history\/marks$/, ({ me }) => s.marks(me.perms)],
      ['POST', /^\/api\/history\/undo$/, async ({ req, who, me }) => { const b = await this.body(req); return s.undo(b, who, me.perms); }],
      ['GET', /^\/api\/trash$/, () => s.trash()],
      ['PATCH', /^\/api\/orders\/(\d+)$/, async ({ req, id, who, me }) => s.mask(s.update(id, guard(await this.body(req), me), who), me.perms), 'edit'],
      ['DELETE', /^\/api\/orders\/(\d+)$/, ({ id, who }) => { s.remove(id, who); s.noteIssues(); return { ok: true }; }, 'remove'],
      ['POST', /^\/api\/orders\/(\d+)\/restore$/, ({ id, who }) => s.restore(id, who), 'remove'],
      ['POST', /^\/api\/orders\/(\d+)\/pack\/recover$/, async ({ req, id, who }) => s.recoverPack(id, await this.body(req), who), 'edit'],
      ['POST', /^\/api\/orders\/(\d+)\/pack\/drop$/, async ({ req, id, who }) => s.dropPack(id, await this.body(req), who), 'remove'],
      ['POST', /^\/api\/orders\/(\d+)\/recover$/, ({ id, who }) => s.recoverOrder(id, who), 'edit'],
      ['GET', /^\/api\/orders\/(\d+)\/files$/, ({ id, me }) => ({ files: s.files(id), log: s.logs(id, me.perms) })],
      ['POST', /^\/api\/orders\/(\d+)\/asks$/, async ({ req, id, who, me }) => s.mask(s.addAsks(id, await this.body(req), who), me.perms), 'edit'],
      ['PATCH', /^\/api\/asks\/(\d+)$/, async ({ req, id, who, me }) => s.mask(s.updateAsk(id, await this.body(req), who), me.perms), 'edit'],

      ['PUT', /^\/api\/orders\/(\d+)\/files$/, async ({ req, id, q, who }) => {
        s.row(id);
        return this.receive(req, (tmp) => s.addFile(id, tmp, {
          type: q.get('type'), name: q.get('name'), subdir: q.get('subdir'), rename: flag(q, 'rename'), done: flag(q, 'done'), exact: flag(q, 'exact'), tidy: flag(q, 'tidy'), mtime: mtime(q),
        }, who));
      }, 'edit'],
      ['GET', /^\/api\/files\/(\d+)$/, ({ req, res, id, q }) => { this.sendFile(req, res, s.fileRow(id), flag(q, 'inline')); }],
      ['PUT', /^\/api\/files\/(\d+)$/, async ({ req, id, q, who }) => { s.fileRow(id); return this.receive(req, (tmp) => s.replaceFile(id, tmp, q.get('baseRev'), mtime(q), who)); }, 'edit'],
      ['PATCH', /^\/api\/files\/(\d+)$/, async ({ req, id, who }) => s.moveFile(id, await this.body(req), who), 'edit'],
      ['DELETE', /^\/api\/files\/(\d+)$/, ({ id, who }) => { s.removeFile(id, who); s.noteIssues(); return { ok: true }; }, 'remove'],
      ['POST', /^\/api\/files\/(\d+)\/next$/, ({ id, who }) => s.nextVersion(id, who), 'edit'],
      ['POST', /^\/api\/files\/(\d+)\/restore$/, ({ id, who }) => s.restoreFile(id, who), 'remove'],
      ['POST', /^\/api\/files\/(\d+)\/recover$/, ({ id, who }) => s.recoverFile(id, who), 'edit'],

      ['PUT', /^\/api\/settings$/, async ({ req, who }) => s.saveSettings(await this.body(req), who), 'settings'],
      ['GET', /^\/api\/members$/, () => ({ members: s.members() }), 'admin'],
      ['POST', /^\/api\/members$/, async ({ req }) => ({ members: s.saveMember(0, await this.body(req)) }), 'admin'],
      ['PATCH', /^\/api\/members\/(\d+)$/, async ({ req, id }) => ({ members: s.saveMember(id, await this.body(req)) }), 'admin'],
      ['DELETE', /^\/api\/members\/(\d+)$/, ({ id }) => ({ members: s.removeMember(id) }), 'admin'],
      ['GET', /^\/api\/scan$/, () => ({ folders: s.unregistered() })],
      ['POST', /^\/api\/scan$/, async ({ req, who }) => { const b = await this.body(req); return s.importFolders(b.folders || [], { done: !!b.done }, who); }, 'edit'],
      ['POST', /^\/api\/export$/, async ({ req, res, me }) => {
        const { ids, align, fields } = await this.body(req);
        const all = s.list().map((o) => s.mask(o, me.perms));
        const pick = Array.isArray(ids) ? ids.map((i) => all.find((o) => o.id === i)).filter(Boolean) : all;
        const buf = ordersToXlsx(pick, me.perms.money ? s.settings : { ...s.settings, fields: s.settings.fields.filter((f) => !s.moneyFields().includes(f.id)) }, align, fields);
        res.writeHead(200, { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Length': buf.length, 'Cache-Control': 'no-store' });
        res.end(buf);
      }],
    ];
  }
}

module.exports = { Server, Store, UserError };
