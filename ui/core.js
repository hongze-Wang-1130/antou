/* 全局状态、接口调用、实时推送、浮层和小组件 */
import { html, render, Component, useState, useEffect, useLayoutEffect, useRef, useMemo, useCallback } from './vendor/preact.js';
export { html, render, Component, useState, useEffect, useLayoutEffect, useRef, useMemo, useCallback };
export const R = window.Rules, Rec = window.Recognize;
/** 桌面程序提供的能力（打开本地文件等）；用浏览器访问时为 null */
export const desk = window.desk || null;

// ---------- 状态 ----------
export const S = { ready: false, me: null, settings: null, orders: [], issues: [], online: true, page: 'board', tab: '', detail: null, modals: [], pop: null, toasts: [], uploads: [], sync: null, inbox: [], locked: false, last: null, marks: {}, flash: null };
const subs = new Set();
export function set(patch) { Object.assign(S, patch); for (const f of [...subs]) f(); }
export function useS() {
  const [, tick] = useState(0);
  // 用 useLayoutEffect 同步订阅，免得数据比订阅先到时漏掉
  useLayoutEffect(() => { const f = () => tick((n) => n + 1); subs.add(f); return () => subs.delete(f); }, []);
  return S;
}
export const keep = {
  get(k, d) { try { const v = localStorage.getItem('od.' + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('od.' + k, JSON.stringify(v)); window.desk?.remember?.(); } catch { /* 存不了就只在本次有效 */ } },
};
S.inbox = keep.get('inbox', []); S.locked = keep.get('locked', false);
/** 锁定后除了看，什么都不能做 */
export const can = (p) => !!(S.me && S.me.perms[p]) && !(S.locked && p !== 'money');
export const lock = (v) => { keep.set('locked', v); set({ locked: v }); toast(v ? '已锁定。现在只能看，怎么点都不会改到' : '已解锁，可以修改了'); };
/** 锁着时想改东西：提醒一声。返回是否锁着 */
export const blocked = () => { if (S.locked && !S.toasts.some((t) => t.lock)) toast('现在锁着，只能看不能改', { lock: true, label: '解锁', run: () => lock(false) }); return S.locked; };
export const orderOf = (id) => S.orders.find((o) => o.id === id);
export const catOf = (o) => S.settings.categories.find((c) => c.id === o.category);
export const tagOf = (o) => R.tagsOf(o, S.settings.tags)[0] || null;
export const colorOf = (o) => 'k-' + (tagOf(o)?.color || (R.allDone(o) ? 'green' : 'none'));
export const moneyIds = () => S.settings.fields.filter((f) => f.kind === 'money' || f.id === 'settle').map((f) => f.id);
export const fieldsOn = () => S.settings.fields.filter((f) => f.on && (can('money') || !moneyIds().includes(f.id)));
export const today = () => R.ymd();
/** 检查一轮时记成哪一天：平时就是今天，补记的时候可以选别的日子，第二天自动回到今天 */
let ck = null;
export const checkDay = () => (ck?.on === today() ? ck.day : today());
export const setCheckDay = (day) => { ck = day && day !== today() ? { on: today(), day } : null; set({}); };
export const isChecked = (o) => (o.checkedDate || '') >= checkDay();
export const dayWord = (d) => (d === today() ? '今天' : d === R.ymd(new Date(Date.now() - 864e5)) ? '昨天' : shortDate(d));
export const yuan = (n) => (n || 0).toLocaleString('zh-CN', { maximumFractionDigits: 2 });
export const shortDate = (s) => { if (!s) return ''; const t = today(); return s.slice(0, 4) === t.slice(0, 4) ? s.slice(5) : s.slice(2); };
export function ago(date) {
  if (!date) return '没检查过';
  const n = R.dayDiff(date.length > 10 ? R.ymd(new Date(date)) : date, today());
  return n <= 0 ? '今天' : n === 1 ? '昨天' : n < 30 ? n + ' 天前' : shortDate(date.length > 10 ? R.ymd(new Date(date)) : date);
}
export const size = (n) => (n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(0) + ' KB' : n < 1073741824 ? (n / 1048576).toFixed(1) + ' MB' : (n / 1073741824).toFixed(2) + ' GB');

// ---------- 接口 ----------
const TRACK = /^\/(orders|asks|files|settings)(\/|$)/;
/** 一次操作的编号。一次操作要发好几个请求时，给它们同一个号，撤销时一起撤 */
export const newBatch = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
export async function api(method, url, body, b) {
  const track = method !== 'GET' && TRACK.test(url);
  if (track) { b ||= newBatch(); url += (url.includes('?') ? '&' : '?') + 'b=' + b; }
  let r;
  try { r = await fetch('/api' + url, { method, headers: { 'x-orderdesk': '1', ...(body !== undefined && { 'content-type': 'application/json' }) }, body: body === undefined ? undefined : JSON.stringify(body) }); }
  catch { throw new Error('程序没有响应，稍等一下再试'); }
  const data = (r.headers.get('content-type') || '').includes('json') ? await r.json() : await r.blob();
  if (!r.ok) {
    if (r.status === 401 && url !== '/login') set({ me: null });
    throw new Error(data.error || '出错了');
  }
  if (track) noteStep(b);
  return data;
}
/** 执行一个操作，失败时弹出原因。返回结果，失败返回 undefined */
export async function run(fn) { try { return await fn(); } catch (e) { toast(e.message, { bad: true }); return undefined; } }

/** 让人看见是哪几单：跳过去闪一下。闪完就清掉，来回滚动、切页面不会再闪。fresh 是刚登记的，多闪几下 */
export function flash(ids, opt) { const f = { ids, t: Date.now(), ...opt }; set({ flash: f }); setTimeout(() => { if (S.flash === f) set({ flash: null }); }, 3200); }
export function putOrder(o) {
  const i = S.orders.findIndex((x) => x.id === o.id);
  if (o.deleted) { if (i >= 0) set({ orders: S.orders.filter((x) => x.id !== o.id), detail: S.detail === o.id ? null : S.detail }); return; }
  const list = S.orders.slice();
  if (i >= 0) list[i] = o; else list.unshift(o);
  set({ orders: list });
}
// ---------- 撤销：改动内容都记在服务端，这里只记操作的编号 ----------
const undoStack = [], redoStack = [];
export function noteStep(b) { if (undoStack.at(-1) !== b) undoStack.push(b); if (undoStack.length > 200) undoStack.shift(); redoStack.length = 0; }
/** 还原 {batch} 或 {ids}。后来又改过的先问一句。返回 {b: 这次还原自己的编号}，没做成返回 null */
export async function undo(q, word = '已还原') {
  const b = newBatch(), go = (x) => api('POST', '/history/undo?b=' + b, x);
  let r = await run(() => go(q)); if (!r) return null;
  if (r.later) {
    const line = (t) => html`<span style="display:block">${t}</span>`;
    if (!await confirm('这里后来又改过', html`${r.later.map(line)}${r.n > r.later.length && line(`等 ${r.n} 处`)}<span style="display:block;margin-top:10px">继续的话，会换回更早的内容。</span>`, '继续还原')) return null;
    r = await run(() => go({ ...q, force: true })); if (!r) return null;
  }
  await load(); flash(r.orders);
  if (r.bad.length) toast(`有几处没能还原：${r.bad[0]}`, { bad: true });
  // 只改了一处的，直接说现在是什么
  const s = r.what.length > 60 ? r.what.slice(0, 60) + '…' : r.what, m = /^([^：；]{1,16})：([^；]*) → ([^；]*)$/.exec(r.what), redo = word === '已重做' || word === '已改回';
  const names = r.what.split('；').map((x) => /^([^：；]{1,16})：.* → /.exec(x)?.[1]), many = names.length > 1 && names.every(Boolean);
  toast(r.orders.length > 1 ? `${word} ${r.orders.length} 单` : many ? `${r.code} ${redo ? '又改成后来的' : '改回原样了'}：${names.join('、')}` : m ? `${r.code} ${m[1]}：${redo ? '又改成' : '已改回'}「${redo ? m[3] : m[2]}」` : `${word}：${r.code && !r.what.includes(r.code) ? r.code + ' ' : ''}${s}`);
  return { b };
}
let busy = false;
const once = async (fn) => { if (busy || blocked()) return; busy = true; try { await fn(); } finally { busy = false; } };
/** 撤销指定的一步，用在提示条和底栏的「撤销」上 */
export const undoStep = (b) => once(async () => { const r = await undo({ batch: b }, '已撤销'); if (r) { const i = undoStack.lastIndexOf(b); if (i >= 0) undoStack.splice(i, 1); redoStack.push([b, r.b]); } });
export const undoLast = () => once(async () => {
  while (undoStack.length) {
    const b = undoStack.at(-1), s = await run(() => api('GET', '/history/batch?id=' + b)); if (!s) return;
    if (!s.open) { undoStack.pop(); continue; } // 那一步没有实际改动，或者已经在记录里还原过
    const r = await undo({ batch: b }, '已撤销'); if (r) { undoStack.pop(); redoStack.push([b, r.b]); } return;
  }
  toast('没有可以撤销的了。更早的改动在「改动记录」里', { label: '去看看', run: () => set({ page: 'history', detail: null }) });
});
export const redoLast = () => once(async () => { const u = redoStack.pop(); if (u && await undo({ batch: u[1] }, '已重做')) undoStack.push(u[0]); });
export const backBtn = (b) => ({ label: '撤销', run: () => undoStep(b) });

/** 修改订单。list: [[id, patch]]。先改界面再发请求，失败就退回；算一步，可撤销 */
export async function patch(list, { quiet = false, b = newBatch() } = {}) {
  list = list.filter(([id, p]) => orderOf(id) && Object.keys(p).length);
  if (!list.length) return true;
  if (blocked()) return false;
  const before = list.map(([id]) => orderOf(id)), map = new Map(list);
  set({ orders: S.orders.map((o) => { const p = map.get(o.id); if (!p) return o; const { askTags: at, needs: nd, ...q } = p; let asks = at ? o.asks.map((a) => (a.id in at ? { ...a, tag: at[a.id] } : a)) : o.asks;
    for (const [t, x] of Object.entries(nd || {})) asks = asks.some((a) => a.type === t) ? asks.map((a) => (a.type === t ? { ...a, ...x } : a)) : [...asks, { id: -1, type: t, what: '', said: '', tag: '', src: '', at: new Date().toISOString(), ...x }];
    return { ...o, ...q, extra: { ...o.extra, ...p.extra }, items: { ...o.items, ...p.items }, asks }; }) });
  let bad = '';
  const todo = list.slice();
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (todo.length) {
      const [id, p] = todo.shift();
      try { putOrder(await api('PATCH', '/orders/' + id, p, b)); }
      catch (e) { bad = e.message; const old = before.find((o) => o.id === id); if (old) putOrder(old); }
    }
  }));
  if (bad) toast(bad, { bad: true });
  else if (!quiet && list.length > 1) toast(`改了 ${list.length} 单`, backBtn(b));
  return !bad;
}

// ---------- 手动排序：S.orders 从上到下就是手动排的顺序 ----------
async function reorder(ids, moved) {
  const at = new Map(ids.map((id, i) => [id, i]));
  set({ orders: S.orders.slice().sort((a, b) => (at.get(a.id) ?? -1) - (at.get(b.id) ?? -1)) }); flash(moved, { stay: true });
  if (!await run(() => api('POST', '/orders/reorder', { ids, moved }))) load();
}
/**
 * 把 ids 这几单挪到 before 前面（before 为空：放到 shown 的最后）。shown 是屏幕上从上到下的顺序。
 * 屏幕上正按别的条件排着（fix）时，先把看到的顺序固定下来，再挪；没显示出来的订单原位不动。
 */
export function placeOrders(ids, before, shown, fix) {
  if (blocked()) return;
  const mv = new Set(ids); let base = S.orders.map((o) => o.id);
  if (fix) { const s = new Set(shown), q = [...shown]; base = base.map((id) => (s.has(id) ? q.shift() : id)); }
  const rest = base.filter((id) => !mv.has(id)), last = shown.filter((id) => !mv.has(id)).at(-1);
  const i = before ? rest.indexOf(before) : last === undefined ? 0 : rest.indexOf(last) + 1;
  rest.splice(i, 0, ...shown.filter((id) => mv.has(id)), ...ids.filter((id) => !shown.includes(id)));
  if (rest.some((id, k) => id !== S.orders[k].id)) return reorder(rest, ids);
}

export async function load() {
  try {
    const d = await api('GET', '/state');
    set({ ready: true, me: d.me, settings: d.settings, orders: d.orders, issues: d.issues, online: true });
    loadMarks();
    return true;
  } catch (e) { set({ ready: true, online: !/连不上/.test(e.message) }); return false; }
}
/** 今天改过的格子。没变的订单沿用原来的对象，免得整张表重画 */
let markTimer = 0;
export function loadMarks() {
  clearTimeout(markTimer);
  markTimer = setTimeout(async () => { try { const m = await api('GET', '/history/marks'); for (const k of Object.keys(m)) if (JSON.stringify(m[k]) === JSON.stringify(S.marks[k])) m[k] = S.marks[k]; set({ marks: m }); } catch { /* 标记取不到不影响使用 */ } }, 150);
}
let es = null;
export function listen() {
  if (es) es.close();
  es = new EventSource('/api/events');
  let first = true;
  es.onopen = () => { if (!first || !S.online) load(); first = false; set({ online: true }); };
  es.onerror = () => set({ online: false });
  es.addEventListener('order', (e) => putOrder(JSON.parse(e.data)));
  es.addEventListener('settings', (e) => set({ settings: JSON.parse(e.data) }));
  es.addEventListener('issues', (e) => set({ issues: JSON.parse(e.data) }));
  es.addEventListener('log', (e) => { const l = JSON.parse(e.data), p = S.last; if (!l) return; set({ last: { ...l, ids: p && l.batch && p.batch === l.batch ? [...new Set([...p.ids, l.orderId])] : [l.orderId] } }); loadMarks(); });
  es.addEventListener('reload', load);
}

// ---------- 浮层 ----------
let tid = 0;
export function toast(text, opt = {}) {
  const t = { id: ++tid, text, ...opt };
  set({ toasts: [...S.toasts.slice(-2), t] });
  setTimeout(() => set({ toasts: S.toasts.filter((x) => x.id !== t.id) }), opt.bad ? 6000 : opt.run || opt.more ? 7000 : 3000);
}

/** 按设置里的格式复制（默认「专业-编号-论文题目」），选了几单就一单一行 */
export function copyInfo(orders, c = R.copiesOf(S.settings)[0]) {
  const t = orders.map((o) => R.copyLine(o, c, S.settings.categories)).filter(Boolean).join('\n');
  if (!t) return toast(`这一单的${R.copyName(c, S.settings.fields)}都还空着`, { bad: true });
  navigator.clipboard.writeText(t).then(() => toast(orders.length > 1 ? `已复制 ${orders.length} 单，一单一行` : `已复制：${t}`), () => toast('没复制上，再点一次', { bad: true }));
}
// ---------- 文件在哪儿、复制走：所有出现文件的地方都用这两个 ----------
/** w：{file} 一个文件，{order, type, name} 一单里的文件夹，{folder} 还没登记的文件夹 */
export const findIt = async (w) => { const r = await desk.find(w); if (r !== true) toast(r, { bad: true }); };
export const copyIt = async (w, name) => { const r = await desk.copy(w), n = Array.isArray(w) ? w.length : 1; toast(r === true ? `已复制${n > 1 ? ` ${n} 个文件` : `：${name}`}，去粘贴就行` : r, { bad: r !== true }); };
/** 上传、改新一版之后的提示里带上「找到它」 */
export const findBtn = (id) => (desk ? { more: { label: '找到它', run: () => findIt({ file: id }) } } : {});
export const Locs = ({ w, name, only }) => desk && html`<span class="locs" onClick=${(e) => e.stopPropagation()} onDblClick=${(e) => e.stopPropagation()} onKeyDown=${(e) => e.stopPropagation()}>${only !== 'find' && html`<button class="loc" title="复制，去微信或文件夹里粘贴" aria-label="复制" onClick=${() => copyIt(w, name)}>${icon('copy')}</button>`}<button class="loc" title="在文件夹里找到它" aria-label="在文件夹里找到它" onClick=${() => findIt(Array.isArray(w) ? w[0] : w)}>${icon('folder')}</button></span>`;
/** 弹出菜单或小窗口。at 可以是元素或 {left, top, bottom, right}。opt.over：叠在现在这个上面（窗口里的右键菜单），关掉后回到下面那个 */
export function pop(at, view, { over, ...opt } = {}) { const rect = at.getBoundingClientRect ? at.getBoundingClientRect() : at; set({ pop: { rect, view, ...opt, below: over ? S.pop : null } }); }
export const closePop = () => { if (S.pop) { const { onClose, below } = S.pop; set({ pop: below || null }); if (!below) onClose?.(); } };
export const closePops = () => { while (S.pop) closePop(); };
const layersOf = (p) => (p ? [...layersOf(p.below), p] : []);
export const modal = (view) => set({ modals: [...S.modals, view] });
export const closeModal = () => set({ modals: S.modals.slice(0, -1) });
export const confirm = (title, text, label, bad) => new Promise((ok) => {
  const end = (v) => { closeModal(); ok(v); };
  modal(() => html`<${Modal} title=${title} w=${420} onClose=${() => end(false)} foot=${html`<button class="btn" onClick=${() => end(false)}>取消</button><button class=${'btn ' + (bad ? 'bad' : 'main')} onClick=${() => end(true)} ref=${(b) => b && b.focus()}>${label}</button>`}><p class="sub">${text}</p></${Modal}>`);
});

function Pop({ p, under }) {
  const ref = useRef();
  const place = () => {
    const el = ref.current; if (!el) return; const { rect } = p, w = el.offsetWidth, h = el.offsetHeight, vw = innerWidth, vh = innerHeight;
    const below = rect.bottom + 4 + h <= vh - 8 || rect.top < h;
    el.style.left = Math.max(8, Math.min(rect.left, vw - w - 8)) + 'px';
    el.style.top = Math.max(8, below ? Math.min(rect.bottom + 4, vh - h - 8) : rect.top - h - 4) + 'px';
  };
  useLayoutEffect(place);
  useEffect(() => { const o = new ResizeObserver(place); o.observe(ref.current); return () => o.disconnect(); }, [p]); // 内容后加载出来变高了，重新摆，别伸出窗口
  useEffect(() => {
    if (under) return; // 上面还叠着菜单，由菜单管
    const keepText = () => { const a = document.activeElement; if (a && ref.current?.contains(a)) a.blur(); }; // 正在打的字先存下来，再关
    const down = (e) => { if (ref.current?.contains(e.target)) return; keepText(); closePop(); if (!e.target.closest?.('.pop')) closePops(); };
    const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); keepText(); closePop(); } };
    document.addEventListener('mousedown', down, true); document.addEventListener('keydown', key, true);
    return () => { document.removeEventListener('mousedown', down, true); document.removeEventListener('keydown', key, true); };
  }, [p, under]);
  return html`<div class="pop" ref=${ref} style=${p.w ? `width:${p.w}px` : ''}>${p.view()}</div>`;
}
export function Modal({ title, w, onClose = closeModal, foot, children }) {
  const veil = useRef();
  useEffect(() => {
    // 叠了几层时，Esc 只关最上面一层
    const key = (e) => { if (e.key === 'Escape' && !S.pop && [...document.querySelectorAll('.veil')].at(-1) === veil.current) { e.stopPropagation(); onClose(); } };
    document.addEventListener('keydown', key); return () => document.removeEventListener('keydown', key);
  });
  return html`<div class="veil" ref=${veil}><div class="modal" role="dialog" aria-modal="true" aria-label=${title} style=${`--w:${w || 560}px`}>
    <header><h2>${title}</h2><button class="ib" title="关闭" onClick=${onClose}>${icon('x')}</button></header>
    <div class="body">${children}</div>${foot && html`<footer>${foot}</footer>`}</div></div>`;
}
export function Layers() {
  const s = useS();
  return html`${s.modals.map((v, i) => html`<div key=${i}>${v()}</div>`)}${layersOf(s.pop).map((p, i, l) => html`<${Pop} key=${i} p=${p} under=${i < l.length - 1} />`)}
    ${s.uploads.length > 0 && html`<div class="ups">${s.uploads.slice(0, 4).map((u) => html`<div key=${u.id}><div class="row"><span class="grow clip">${u.name}</span><span class="num dim">${u.pct}%</span></div><div class="bar"><i style=${`width:${u.pct}%`}></i></div></div>`)}${s.uploads.length > 4 && html`<span class="dim small">还有 ${s.uploads.length - 4} 个在排队</span>`}</div>`}
    <div class="toasts" role="status">${s.toasts.map((t) => html`<div key=${t.id} class=${'toast' + (t.bad ? ' bad' : '')}><span>${t.text}</span>${t.more && html`<button onClick=${t.more.run}>${t.more.label}</button>`}${t.run && html`<button onClick=${() => { set({ toasts: S.toasts.filter((x) => x !== t) }); t.run(); }}>${t.label}</button>`}</div>`)}</div>`;
}

// ---------- 图标与小组件 ----------
const P = {
  x: 'M6 6l12 12M18 6L6 18', plus: 'M12 5v14M5 12h14', search: 'M11 4a7 7 0 1 0 0 14a7 7 0 0 0 0-14zM20 20l-4-4', board: 'M4 5h4v14H4zM10 5h4v9h-4zM16 5h4v11h-4z', table: 'M4 5h16v14H4zM4 10h16M4 15h16M10 5v14', data: 'M5 20V11M12 20V4M19 20v-6', gear: 'M12 9a3 3 0 1 0 0 6a3 3 0 0 0 0-6zM12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.2 2.2M16.2 16.2l2.2 2.2M5.6 18.4l2.2-2.2M16.2 7.8l2.2-2.2',
  msg: 'M4 5h16v11H9l-5 4z', chat: 'M3 5h12v8H8l-5 4zM18 9h3v11l-4-3h-6v-1', paste: 'M9 4h6v3H9zM15 5h3v15H6V5h3M9 12h6M9 16h4', check: 'M5 12.5l4.5 4.5L19 7.5', down: 'M6 9l6 6 6-6', open: 'M14 4h6v6M20 4l-8 8M10 5H4v15h15v-6', copy: 'M9 9h11v11H9zM5 15H4V4h11v1', save: 'M12 4v11M7.5 11l4.5 4.5 4.5-4.5M4.5 20h15', folder: 'M3 7h7l2 2h9v10H3z', file: 'M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6', up: 'M12 16V5M7 10l5-5 5 5M5 20h14', more: 'M5 12h.01M12 12h.01M19 12h.01', trash: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13', filter: 'M4 5h16l-6 8v6l-4-2v-4z', warn: 'M12 4l9 16H3zM12 10v4M12 17h.01', wide: 'M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5', grip: 'M9 6h.01M9 12h.01M9 18h.01M15 6h.01M15 12h.01M15 18h.01', tag: 'M4 4h8l8 8-8 8-8-8zM8 8h.01', xls: 'M6 3h9l4 4v14H6zM9 12l5 6M14 12l-5 6', group: 'M4 6h16M8 12h12M8 18h12', cols: 'M4 5h16v14H4zM9 5v14M15 5v14', undo: 'M8 5L4 9l4 4M4 9h10a5 5 0 0 1 0 10h-4',
};
P.all = 'M4 6h16M4 12h10M4 18h13'; P.alc = 'M4 6h16M7 12h10M5.5 18h13'; P.alr = 'M4 6h16M10 12h10M7 18h13'; P.minus = 'M5 12h14'; P.fit = 'M4 5v14M20 5v14M8 12h8M10.5 9L7.5 12l3 3M13.5 9l3 3-3 3';
P.clock = 'M12 4a8 8 0 1 0 0 16a8 8 0 0 0 0-16zM12 8v4.5l3 2'; P.lock = 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3'; P.unlock = 'M6 11h12v9H6zM8.5 11V7.5a3.5 3.5 0 0 1 6.8-1.2'; P.pen = 'M5 19l1-4L16 5l3 3L9 18zM14 7l3 3'; P.doc = 'M6 3h8l4 4v14H6zM14 3v4h4';
P.next = 'M5 12h14M13 6l6 6-6 6'; P.asc = 'M12 19V5M6 11l6-6 6 6'; P.desc = 'M12 5v14M6 13l6 6 6-6';
P.sort = 'M8 5v14M4.5 15.5L8 19l3.5-3.5M16 19V5M12.5 8.5L16 5l3.5 3.5';
export const icon = (n) => html`<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d=${P[n]} style=${n === 'more' || n === 'grip' ? 'stroke-width:2.6' : ''} /></svg>`;
export const Tag = ({ t }) => html`<span class=${'tag k-' + t.color}>${t.name}</span>`;
export const Seg = ({ value, options, onPick, small }) => html`<div class=${'seg' + (small ? ' s' : '')} role="group">${options.map(([v, l]) => html`<button key=${v} class=${v === value ? 'on' : ''} aria-pressed=${v === value} onClick=${() => onPick(v)}>${l}</button>`)}</div>`;
export const Check = ({ on, onPick, children, disabled }) => html`<label class="tick"><input type="checkbox" checked=${on} disabled=${disabled} onChange=${(e) => onPick(e.target.checked)} /><span>${children}</span></label>`;

/** 选标签的菜单（单选，再点一次取消） */
export function tagMenu(at, current, onPick, onClose) {
  pop(at, () => html`${S.settings.tags.map((t, i) => html`<button class=${'mi' + (current === t.id ? ' on' : '')} onClick=${() => { closePop(); onPick(current === t.id ? '' : t.id); }}><${Tag} t=${t} /><span class="r num">${i + 1}</span></button>`)}<hr /><button class="mi" onClick=${() => { closePop(); onPick(''); }}>不标</button>`, { onClose });
}
/** 整单一起标：要的每样都标上；只剩一样要做，就是它；不然标在订单上 */
export const tagPatch = (o, tag) => (!o.asks.length && needsOf(o).length === 1 ? { tags: [], needs: { [needsOf(o)[0].type]: { tag: tag || '' } } } : o.asks.length ? { tags: [], askTags: Object.fromEntries(o.asks.map((a) => [a.id, tag || ''])) } : { tags: tag ? [tag] : [] });
export const setTag = (ids, tag) => patch(ids.map(orderOf).filter(Boolean).map((o) => [o.id, tagPatch(o, tag)]));
export const setAskTag = (o, a, tag) => patch([[o.id, { askTags: { [a.id]: tag || '' } }]]);
export const tagById = (id) => S.settings.tags.find((t) => t.id === id) || null;
export const askColor = (a) => 'k-' + (tagById(a.tag)?.color || 'none');
/** 最急的排前面 */
export const asksOf = (o) => { const i = (a) => { const n = S.settings.tags.findIndex((t) => t.id === a.tag); return n < 0 ? 99 : n; }; return o.asks.slice().sort((a, b) => i(a) - i(b) || a.id - b.id); };
/** 一样东西的颜色按钮。mini 只显示色块 */
export const TagBtn = ({ id, onPick, disabled, mini }) => { const t = tagById(id); return html`<button class=${(mini ? 'dot ' : 'tag ') + (t ? 'k-' + t.color : 'k-none off')} disabled=${disabled} title=${t ? `${t.name}，点一下改颜色` : '标颜色：这样东西急不急'} onClick=${(e) => { e.stopPropagation(); tagMenu(e.currentTarget, id, onPick); }}>${mini ? '' : t ? t.name : '标颜色'}</button>`; };
/** 这一单还要做的每一样：{type, name, a 记过的要求}。没写类型的要求排最后 */
export const needsOf = (o) => [...new Set([...R.itemsIn(o, ['todo', 'doing']), ...o.asks.map((a) => a.type).filter(Boolean)])].map((t) => ({ type: t, name: t, a: o.asks.find((a) => a.type === t) })).concat(o.asks.filter((a) => !a.type).map((a) => ({ type: '', name: a.what, a })));
/** 标签具体说的是哪几样。整单标的，只剩一样要做就是它 */
export const tagWhat = (o, t) => { const l = needsOf(o), on = l.filter((n) => n.a?.tag === t.id); return on.length || !(o.tags || []).includes(t.id) || l.length !== 1 ? on : l; };
export const shortSaid = (s) => /（(\d+月\d+日)）/.exec(s || '')?.[1] || s || '';
/** 打标签：一行一样，点一下说它多急，旁边写什么时候要 */
export const orderTagMenu = (at, id, onClose) => pop(at, () => html`<${TagTable} id=${id} />`, { onClose });
function TagTable({ id }) {
  const o = orderOf(id), [more, setMore] = useState(''); if (!o) return null;
  const tags = S.settings.tags, rows = needsOf(o), lone = rows.length === 1, whole = o.tags[0] || '', edit = can('edit') && !S.locked;
  const cur = (n) => n.a?.tag || (lone && whole) || '';
  const put = (n, t) => { const tag = cur(n) === t ? '' : t; patch([[id, { ...(o.tags.length && { tags: lone ? [] : o.tags.filter((x) => x !== tag) }), ...(n.type ? { needs: { [n.type]: { tag } } } : { askTags: { [n.a.id]: tag } }) }]]); };
  const when = async (n, said) => { if (n.type) return patch([[id, { needs: { [n.type]: { said } } }]]); const r = await run(() => api('PATCH', '/asks/' + n.a.id, { said })); if (r) putOrder(r); };
  const add = () => { const l = more.split(/[、,，\s]+/).map((x) => R.cleanName(x, 20)).filter(Boolean); if (l.length) patch([[id, { items: Object.fromEntries(l.map((t) => [t, 'todo'])) }]]); setMore(''); };
  const dots = (name, on, pick) => tags.map((t) => html`<button class=${`pk k-${t.color}${on === t.id ? ' on' : ''}`} disabled=${!edit} title=${`${name}：${t.name}`} aria-pressed=${on === t.id} onClick=${() => pick(t.id)}><i>${on === t.id && icon('check')}</i></button>`);
  return html`<div class="tgrid" style=${`--n:${tags.length}`}>
    <span></span>${tags.map((t) => html`<span class=${'th k-' + t.color}>${t.name}</span>`)}<span class="th">什么时候要</span>
    ${rows.map((n) => html`<b class="clip" title=${n.name} key=${n.type + n.name}>${n.name}</b>${dots(n.name, cur(n), (t) => put(n, t))}<${Live} cls="in s" disabled=${!edit} value=${n.a?.said || ''} placeholder="随便写" onSave=${(v) => when(n, v)} />`)}
    ${!lone && html`<span class="sub">整单</span>${dots('整单', whole, (t) => patch([[id, { tags: whole === t ? [] : [t] }]]))}<span></span>`}
    <input class="in s more" disabled=${!edit} placeholder="＋ 还要做别的，回车加上" value=${more} onInput=${(e) => setMore(e.target.value)} onKeyDown=${(e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); add(); } }} /></div>`;
}

/** 只在输入完成（失焦或回车）时提交的输入框 */
export function Live({ value, onSave, kind = 'text', blank, options, cls = 'in', placeholder, disabled, rows, list }) {
  const ref = useRef();
  useEffect(() => { if (ref.current && document.activeElement !== ref.current) ref.current.value = value ?? ''; }, [value]);
  const save = () => { if (!ref.current) return; const v = ref.current.value.trim(); if (v !== String(value ?? '')) onSave(v); };
  const p = { ref, class: cls, placeholder, disabled, list, onBlur: save };
  if (kind === 'long') return html`<textarea ...${p} rows=${rows || 2} defaultValue=${value ?? ''}></textarea>`;
  if (kind === 'select') return html`<select class=${cls} disabled=${disabled} value=${value ?? ''} onChange=${(e) => onSave(e.target.value)}><option value="">${blank || '未填'}</option>${[...new Set([...(options || []), ...(value ? [value] : [])])].map((o) => html`<option value=${o}>${o}</option>`)}</select>`;
  return html`<input ...${p} type=${kind === 'date' ? 'date' : 'text'} inputmode=${kind === 'money' || kind === 'number' ? 'decimal' : undefined} defaultValue=${value ?? ''} onKeyDown=${(e) => { if (e.key === 'Enter') e.target.blur(); if (e.key === 'Escape') { e.target.value = value ?? ''; e.target.blur(); } }} onChange=${kind === 'date' ? save : undefined} />`;
}
/** 保存某个字段的补丁 */
export function fieldPatch(f, v) {
  if (f.kind === 'money' || f.kind === 'number') v = v === '' || v === null ? null : Number(String(v).replace(/[,，￥¥元\s]/g, ''));
  if (Number.isNaN(v)) { toast(`${f.name}要填数字`, { bad: true }); return null; }
  return R.COLUMN_FIELDS.includes(f.id) ? { [f.id]: v ?? '' } : { extra: { [f.id]: v === '' ? null : v } };
}
