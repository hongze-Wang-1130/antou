/* 订单表：像 WPS 一样选格子、直接输入、复制粘贴、筛选、多级排序、查找替换、分组、撤销 */
import { html, Component, useS, useState, useEffect, useLayoutEffect, useRef, useMemo, S, R, desk, keep, set, api, run, patch, undoLast, redoLast, undo, undoStep, lock, blocked, newBatch, backBtn, pop, setCheckDay, closePop, modal, closeModal, Modal, confirm, toast, copyInfo, icon, Tag, Seg, Check, tagMenu, orderTagMenu, tagPatch, tagById, setTag, tagOf, tagWhat, needsOf, flash, shortSaid, colorOf, placeOrders, checkDay, isChecked, dayWord, can, fieldsOn, fieldPatch, orderOf, shortDate, yuan, today } from './core.js';
import { openDetail, removeOrder, revealOrder } from './detail.js';
import { CaptureBtn, openNew, openPaste } from './capture.js';
import { openScan } from './settings.js';
import { dropProps, typesOf, pickFiles } from './upload.js';
import { openFolder, openNeeds, filesOf } from './files.js';
import { openExport } from './export.js';
import { openCat } from './cats.js';
import { Issues } from './board.js';

// ---------- 视图（筛选、排序、分组），记在本机 ----------
const EMPTY = { status: 'active', cat: '', q: '', filters: {}, sorts: [], group: '', left: false };
let view = { ...EMPTY, ...keep.get('view', {}), q: '', left: false };
export const getView = () => view;
export const setView = (p) => { view = { ...view, ...p }; keep.set('view', view); set({}); };
export const showOnly = (p) => { setView({ ...EMPTY, ...p }); set({ page: 'table' }); };
let widths = keep.get('widths', {}), shown = keep.get('cols', {}), tab = keep.get('tab', 'status'); // tab：编号和题目后面现在看哪一项，all 是全部列
if (!keep.get('w5', false)) { const { doneItems, todoItems, progress, ...rest } = widths; widths = rest; keep.set('widths', rest); keep.set('w5', true); } // 这两列换了画法，旧宽度不合适，重排一次
// 对齐：'*' 是整张表的，某一列单独设过的优先。默认全部居中
let aligns = { '*': 'c', ...keep.get('align', {}) };
const ALIGN = [['l', '左对齐'], ['c', '居中'], ['r', '右对齐']], alOf = (f) => aligns[f.id] || aligns['*'];
const setAlign = (id, v) => { aligns = id === '*' ? { '*': v } : { ...aligns, [id]: v }; keep.set('align', aligns); set({}); };
const AlignPick = ({ id }) => { useS(); return html`<${Seg} small value=${id === '*' ? aligns['*'] : aligns[id] || aligns['*']} options=${ALIGN.map(([k, n]) => [k, html`<span class="alb" title=${n} aria-label=${n}>${icon('al' + k)}</span>`])} onPick=${(v) => setAlign(id, v)} />`; };

const MULTI = ['doneItems', 'todoItems', 'tags'], POPS = ['doneItems', 'todoItems'];
export function textOf(o, f) {
  switch (f.id) {
    case 'tags': return R.tagsOf(o, S.settings.tags).map((t) => t.name).join('、') || (R.allDone(o) ? R.ALL_DONE : '');
    case 'doneItems': return R.itemsIn(o, ['done']).join('、');
    case 'todoItems': return R.itemsIn(o, ['todo', 'doing']).join('、');
    case 'category': return S.settings.categories.find((c) => c.id === o.category)?.name || '';
    case 'settle': return R.settle(o).name;
    default: { const v = R.valueOf(o, f.id); return v === true ? '是' : v === null || v === undefined ? '' : String(v); }
  }
}
const valsOf = (o, f) => { const t = textOf(o, f); return MULTI.includes(f.id) ? (t ? t.split('、') : ['']) : [t]; };
/** 不是表格列、但也能拿来排序的 */
const SORT_MORE = [{ id: '_created', name: '登记时间', kind: 'date' }, { id: '_updated', name: '最近改动', kind: 'date' }, { id: '_asked', name: '提要求的时间', kind: 'date' }, { id: '_files', name: '文件数量', kind: 'number' }];
function keyOf(o, f) {
  if (f.id === '_created') return o.createdAt; if (f.id === '_updated') return o.updatedAt; if (f.id === '_asked') return o.asks[0]?.at || null;
  if (f.id === '_files') return filesOf(o);
  if (f.id === 'tags') { const i = S.settings.tags.findIndex((t) => t.id === tagOf(o)?.id); return i < 0 ? (R.allDone(o) ? null : S.settings.tags.length) : i; } // 全部完成的排最后
  if (f.id === 'checkedDate') return o.checkedDate || ''; // 从没检查过的，比谁都久
  if (f.id === 'category') return S.settings.categories.findIndex((c) => c.id === o.category);
  if (f.id === 'settle') return { none: 0, part: 1, paid: 2 }[R.settle(o).key] ?? null;
  if (f.id === 'doneItems' || f.id === 'todoItems') return R.itemsIn(o, f.id === 'doneItems' ? ['done'] : ['todo', 'doing']).length; // 比有几样，不比名字
  if (f.id === 'degree') { const t = textOf(o, f), i = (f.options || []).indexOf(t); return t ? (i < 0 ? 99 : i) : null; } // 专科、本科、硕士……照设置里的先后
  if (f.kind === 'money' || f.kind === 'number') return R.valueOf(o, f.id) ?? null;
  return textOf(o, f) || null;
}
/** 学校里常见的多音字，按对的读音排：长江、长春、长沙排在 C，重庆排在 C，厦门排在 X */
const py = (s) => s.replace(/长(?=[江春沙安治])/g, '常').replace(/重庆/g, '崇庆').replace(/厦门/g, '下门');
const isNum = (f) => f.kind === 'money' || f.kind === 'number';
export function applyView(orders, v, fields) {
  const by = new Map([...fields, ...SORT_MORE].map((f) => [f.id, f]));
  const tests = Object.entries(v.filters).map(([id, x]) => [by.get(id), x]).filter(([f]) => f).map(([f, x]) => {
    const inn = x.in && new Set(x.in), has = x.has?.toLowerCase();
    return (o) => {
      if (inn && !valsOf(o, f).some((t) => inn.has(t))) return false;
      if (has && !textOf(o, f).toLowerCase().includes(has)) return false;
      if (x.from || x.to || x.min !== undefined || x.max !== undefined) {
        const k = keyOf(o, f); if (k === null) return false;
        if (x.from && k < x.from || x.to && k > x.to || x.min !== undefined && k < x.min || x.max !== undefined && k > x.max) return false;
      }
      return true;
    };
  });
  const q = v.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const list = orders.filter((o) => (v.status === 'all' || o.status === v.status) && (!v.cat || o.category === v.cat) && (!v.left || !isChecked(o)) && tests.every((t) => t(o))
    && (!q.length || (() => { const all = fields.map((f) => textOf(o, f)).join('\n').toLowerCase(); return q.every((w) => all.includes(w)); })()));
  const sorts = v.sorts.map((s) => [by.get(s.id), s.dir]).filter(([f]) => f); if (!sorts.length) return list;
  const cmp = (a, b) => {
    for (const [f, dir] of sorts) {
      const x = keyOf(a, f), y = keyOf(b, f);
      if (x === y) continue; if (x === null) return 1; if (y === null) return -1; // 空的永远在最后
      const d = typeof x === 'number' ? x - y : py(x).localeCompare(py(y), 'zh-CN', { numeric: true });
      if (d) return d * dir;
    }
    return 0; // 一样的，保持手动排的先后
  };
  const key = JSON.stringify(v.sorts);
  if (fixed.key !== key || S.orders.some((o) => !fixed.at.has(o.id))) fixed = { key, at: new Map(S.orders.slice().sort(cmp).map((o, i) => [o.id, i])) };
  list.sort((a, b) => fixed.at.get(a.id) - fixed.at.get(b.id));
  fixed.stale = list.some((o, i) => i && cmp(list[i - 1], o) > 0);
  return list;
}
/** 排好就定住，和 WPS 一样：改了格子、点了检查，那一行不会自己跳走。想按新内容重排，点「重排」 */
let fixed = { key: '', at: new Map(), stale: false };
const resort = () => { fixed = { key: '', at: new Map(), stale: false }; setView({}); };

// ---------- 单元格文本 → 修改 ----------
function parseCell(o, f, text) {
  const t = text.trim();
  if (f.id === 'settle') return null;
  if (f.id === 'tags') { const ids = S.settings.tags.filter((x) => t.split(/[、,，\s]+/).includes(x.name)).map((x) => x.id); return t && !ids.length ? null : tagPatch(o, ids[0]); }
  if (f.id === 'category') { const c = S.settings.categories.find((x) => x.name === t || x.name.replace(/类$/, '') === t); return c ? { category: c.id } : null; }
  if (f.id === 'doneItems' || f.id === 'todoItems') {
    const names = t.split(/[、,，;；\s]+/).filter(Boolean), done = f.id === 'doneItems', items = {};
    for (const [k, s] of Object.entries(o.items)) if (done ? s === 'done' : s === 'todo' || s === 'doing') items[k] = done ? 'todo' : 'none';
    for (const t of names) { const n = R.itemName(t, typesOf(o)); items[n] = done ? 'done' : o.items[n] === 'doing' ? 'doing' : 'todo'; }
    return { items };
  }
  if (f.kind === 'date') { const d = R.looseDate(t); return t && !d ? null : fieldPatch(f, d); }
  if (f.kind === 'check') return fieldPatch(f, /^(是|有|✓|√|true|1|yes)$/i.test(t) || null);
  return fieldPatch(f, t);
}

const WIDTH = { code: 112, title: 300, tags: 226, doneItems: 260, todoItems: 230, note: 210, school: 130, category: 104, settle: 104, degree: 76 };
const wOf = (f) => widths[f.id] || WIDTH[f.id] || (f.kind === 'date' ? 108 : isNum(f) ? 96 : 116);
const IDX = 74;
const MIN = { tags: 98, doneItems: 134, todoItems: 122, note: 90, checkedDate: 99, client: 68, school: 110 };
let slim = 0; // 窗口窄的时候，题目让出来一点
/** 让各列正好铺满窗口，不用往右翻。前 keepN 列宽度不动，后面的按比例伸缩；窄到最小就不再缩 */
function spread(cols, avail, keepN, pin) {
  const ws = cols.map(wOf), min = (i) => MIN[cols[i].id] || (cols[i].name.length < 3 ? 60 : 84), t = cols.findIndex((f) => f.id === 'title');
  let open = cols.map((_, i) => i).filter((i) => i >= keepN), room = avail - IDX - 5 - ws.slice(0, keepN).reduce((a, b) => a + b, 0);
  if (t >= 0 && t < keepN) {
    if (keepN <= pin) { const lack = open.reduce((a, i) => a + min(i), 0) - room; slim = lack > 0 ? Math.max(Math.min(160, ws[t]), ws[t] - Math.ceil(lack)) : 0; }
    if (slim && slim < ws[t]) { room += ws[t] - slim; ws[t] = slim; }
  }
  while (open.length) {
    const k = room / open.reduce((a, i) => a + ws[i], 0), low = open.filter((i) => ws[i] * k < min(i));
    if (!low.length) { for (const i of open) ws[i] = Math.floor(ws[i] * k); break; }
    for (const i of low) { ws[i] = min(i); room -= ws[i]; }
    open = open.filter((i) => !low.includes(i));
  }
  return ws;
}

/** 记成检查过。点错了再点一下，退回原来的日期 */
const was = new Map();
const tick = (list) => { const l = list.filter((o) => !isChecked(o)), d = checkDay(); for (const o of l) was.set(o.id, o.checkedDate || ''); if (l.length) patch(l.map((o) => [o.id, { checkedDate: d }])); };
const untick = (o) => { if (!was.has(o.id)) return toast('已经检查过了。要改成别的日期，双击日期旁边的空白'); patch([[o.id, { checkedDate: was.get(o.id) }]]); was.delete(o.id); };

/** 一格里的项目：圆圈是还没做，点一下就算做完；点名字看文件。放不下的收成 +N，不把字切断 */
const wide = (s) => [...s].reduce((n, c) => n + (c.charCodeAt(0) > 255 ? 13 : 7.4), 0);
const firstOf = (o) => { const l = R.itemsIn(o, ['done']); return l.find((t) => o.files[t]) || l[0]; };
function Items({ o, done, w }) {
  const l = R.itemsIn(o, done ? ['done'] : ['doing', 'todo']), nf = (t) => o.files[t] || 0, total = filesOf(o), edit = can('edit');
  let room = w - 22, k = 0;
  for (; k < l.length; k++) { const need = wide(l[k]) + 30 + (nf(l[k]) ? 4 + 7 * String(nf(l[k])).length : 0); if (need > room - (k < l.length - 1 ? 30 : 0)) break; room -= need; }
  if (l.length && !k) k = 1;
  const rest = l.slice(k);
  // 一样都没做完，但是有文件（下发文件、数据这些）：写清楚是什么，不要只给一个数
  const side = done && !l.length ? Object.keys(o.files || {}).filter((t) => o.files[t] && !['doing', 'todo'].includes(o.items[t])) : []; let sn = 0;
  for (let left = w - 22; sn < side.length; sn++) { const need = wide(side[sn] || '还没归类') + 34 + 7 * String(o.files[side[sn]]).length; if (sn && need > left - (sn < side.length - 1 ? 30 : 0)) break; left -= need; }
  return html`${l.slice(0, k).map((t) => html`<span class=${'it' + (done ? ' ok' : '')} key=${t}>${done ? icon('check') : html`<button class="ring" disabled=${!edit} title="做完了" onClick=${() => patch([[o.id, { items: { [t]: 'done' } }]])}></button>`}<button class="itn" title=${nf(t) ? `${nf(t)} 个文件` : '没有文件'} onClick=${(e) => openFolder(e.currentTarget, o.id, t)}>${t}${nf(t) ? html`<span class="num">${nf(t)}</span>` : ''}</button></span>`)}
    ${rest.length > 0 && html`<button class="itm num" title=${rest.join('、')} onClick=${(e) => (done ? openFolder(e.currentTarget, o.id, rest[0]) : openNeeds(e.currentTarget, o.id))}>+${rest.length}</button>`}
    ${done ? !l.length && (total ? html`${side.slice(0, sn).map((t) => html`<button class="upb" key=${t} title="看文件" onClick=${(e) => openFolder(e.currentTarget, o.id, t)}>${icon('folder')}${t || '还没归类'}<span class="num">${o.files[t]}</span></button>`)}${side.length > sn && html`<button class="itm num" title=${side.slice(sn).join('、')} onClick=${(e) => openFolder(e.currentTarget, o.id, side[sn])}>+${side.length - sn}</button>`}` : edit && html`<button class="upb" onClick=${() => pickFiles(o)}>${icon('up')}上传</button>`) : html`<button class="addi" title="要做什么" onClick=${(e) => openNeeds(e.currentTarget, o.id)}>${icon('plus')}</button>`}`;
}

/** 标签：多急、是哪一样、什么时候要。放不下的收成 +N，停上去看全的。点一下就能改 */
function TagCell({ o, w }) {
  const l = R.tagsOf(o, S.settings.tags), t = l[0], edit = can('edit'), open = (e) => orderTagMenu(e.currentTarget, o.id);
  // 只写了时间没标颜色的，也要看得见
  const rest = needsOf(o).filter((n) => n.a?.said && !l.some((x) => x.id === n.a.tag));
  if (!t && !rest.length) return R.allDone(o) ? html`<span class="alld" title="需要的都做完了。还有别的要做，在「准备完成项目」里加上">${icon('check')}${R.ALL_DONE}</span>` : edit && html`<button class="addi" title="标一下哪样急、什么时候要" onClick=${open}>${icon('plus')}</button>`;
  const parts = [...l.flatMap((x, i) => { const on = tagWhat(o, x); return on.length ? on.map((n, j) => ({ x, n, dot: i > 0 && !j })) : i ? [{ x, dot: true }] : []; }), ...rest.map((n) => ({ n }))];
  const say = (p, full) => (p.n ? [p.n.name, full ? p.n.a?.said : shortSaid(p.n.a?.said)].filter(Boolean).join(' ') : p.x.name);
  let room = w - 24 - (t ? wide(t.name) + 30 : 0), k = 0;
  for (; k < parts.length; k++) { const need = wide(say(parts[k])) + (parts[k].dot ? 21 : k ? 8 : 0); if (need > room - (k < parts.length - 1 ? 32 : 0)) break; room -= need; }
  const tight = !k && parts.length > 0; if (tight) k = 1; // 连第一样都放不下：时间先不写，停上去看
  const tip = [...l.map((x) => [x.name, parts.filter((p) => p.x === x && p.n).map((p) => say(p, true)).join('、')].filter(Boolean).join('：')), ...rest.map((n) => say({ n }, true))].join('\n');
  return html`<button class="tgb" disabled=${!edit} title=${tip} onClick=${open}>${t && html`<${Tag} t=${t} />`}${parts.slice(0, k).map((p) => html`<span class="tgp">${p.dot && html`<i class=${'tdot k-' + p.x.color}></i>`}${tight && p.n ? p.n.name : say(p)}</span>`)}${parts.length > k && html`<span class="itm num">+${parts.length - k}</span>`}</button>`;
}

function Cell({ o, f, w }) {
  switch (f.id) {
    case 'checkedDate': { const on = isChecked(o); return html`<button class=${'ckd' + (on ? ' on' : '')} disabled=${!can('edit')} title=${on ? '检查过了，再点一下取消' : `点一下，记成${dayWord(checkDay())}检查过`} onClick=${() => (on ? untick(o) : tick([o]))}><i>${on && icon('check')}</i><span class="num">${o.checkedDate ? dayWord(o.checkedDate) : '没查过'}</span></button>`; }
    case 'code': return html`<button class="lnk num" onClick=${() => openDetail(o.id)} title="打开详情">${o.code || html`<span class="dim">—</span>`}</button>`;
    case 'tags': return html`<${TagCell} o=${o} w=${w} />`;
    case 'doneItems': case 'todoItems': return html`<${Items} o=${o} done=${f.id === 'doneItems'} w=${w} />`;

    case 'settle': { const s = R.settle(o); return s.key && html`<span class=${s.key === 'none' ? 'danger' : s.key === 'part' ? 'sub' : 'dim'}>${s.name}</span>`; }
    default: {
      const v = textOf(o, f);
      const blank = R.blankName(f); if (blank) return v ? html`<span class="whom">${v}</span>` : html`<span class="dim">${blank}</span>`;
      if (f.kind === 'date') return html`<span class="num">${shortDate(v)}</span>`;
      if (f.kind === 'money') return v && yuan(+v);
      return html`<span class="t">${v || (f.id === 'title' ? html`<span class="dim">未定题目</span>` : '')}</span>`;
    }
  }
}
class Row extends Component {
  shouldComponentUpdate(n) { const p = this.props; return ['o', 'y', 'no', 'tmpl', 'al', 'cols', 'sel', 'hits', 'on', 'h', 'set', 'mk', 'fl', 'ck'].some((k) => p[k] !== n[k]); }
  render({ o, r, y, no, tmpl, ws, cols, lefts, sel, hits, on, h, onCheck, mk, fl }) {
    const [a, b, cur] = sel ? sel.split(',').map(Number) : [1, 0, -1], hs = hits ? hits.split(',') : [];
    return html`<div class=${'gr r' + (on ? ' pick' : '') + (R.allDone(o) && !tagOf(o) ? ' fin' : R.byOther(o, S.settings.fields) ? ' oth' : '') + (fl ? (this.props.nw ? ' nw' : ' fl' + fl % 2) : '')} style=${`top:${y}px;height:${h}px;grid-template-columns:${tmpl}`} data-r=${r} ...${dropProps(o, '松手归档到这一单')}>
      <div class=${`c idx pin ${colorOf(o)}`} style="left:0" title="按住上下拖动，调整顺序">${icon('grip')}<input type="checkbox" aria-label="选中这一单" checked=${on} onMouseDown=${(e) => e.stopPropagation()} onClick=${(e) => { e.stopPropagation(); onCheck(o.id, e.shiftKey); }} /><span class="no">${no}</span><button class="ib" title="打开详情" onMouseDown=${(e) => e.stopPropagation()} onClick=${() => openDetail(o.id)}>${icon('open')}</button><span class="rh" title="上下拖，调整行高"></span></div>
      ${cols.map((f, c) => html`<div key=${f.id} data-c=${c} class=${'c' + (lefts[c] !== undefined ? ' pin' + (lefts[c + 1] === undefined ? ' last' : '') : '') + (isNum(f) ? ' r0' : '') + ' al-' + alOf(f) + (c >= a && c <= b ? ' sel' : '') + (c === cur ? ' cur' : '') + (hs.includes(String(c)) ? ' hit' : hs.includes('*' + c) ? ' hit now' : '') + (mk?.[f.id] ? ' ch' : '')} style=${lefts[c] !== undefined ? `left:${lefts[c]}px` : ''} title=${mk?.[f.id] ? `今天 ${new Date(mk[f.id].at).toTimeString().slice(0, 5)} 改过，原来是：${mk[f.id].from}` : f.kind === 'long' || f.id === 'title' ? textOf(o, f) : undefined}><${Cell} o=${o} f=${f} w=${ws[c]} /></div>`)}</div>`;
  }
}

export function Grid() {
  const all = fieldsOn(), v = view;
  const every = useMemo(() => {
    const vis = all.filter((f) => f.core || (shown[f.id] ?? f.table)), pinned = ['code', 'title'].map((id) => vis.find((f) => f.id === id)).filter(Boolean);
    return [...pinned, ...R.GROUPS.flatMap(([g]) => vis.filter((f) => f.group === g && !pinned.includes(f)))];
  }, [S.settings, S.me, shown]);
  const PIN = every[1]?.id === 'title' ? 2 : 1, tabs = R.GROUPS.filter(([g]) => every.some((f, i) => i >= PIN && f.group === g)), at0 = tab === 'all' || tabs.some(([g]) => g === tab) ? tab : tabs[0]?.[0] || 'all';
  const cols = useMemo(() => (at0 === 'all' ? every : every.filter((f, i) => i < PIN || f.group === at0)), [every, at0]), HEAD = at0 === 'all' ? 58 : 34;
  const held = useRef(0);
  const setTab = (t) => { tab = t; keep.set('tab', t); setEdit(null); setSel({ r: sel.r, c: 0, r2: sel.r, c2: 0 }); ref.current.scrollLeft = 0; };
  const [dense, setDense] = useState(keep.get('dense', 38)), [sel, setSel] = useState({ r: 0, c: 0, r2: 0, c2: 0 }), [edit, setEdit] = useState(null), [box, setBox] = useState({ top: 0, h: 800 }), [picked, setPicked] = useState(() => new Set()), [find, setFind] = useState(null), [, force] = useState(0);
  const [z, setZ] = useState(keep.get('zoom', 1)), anchor = useRef(null);
  const ref = useRef(), drag = useRef(false), lastPick = useRef(null), full = can('edit');
  const list = useMemo(() => applyView(S.orders, v, all), [S.orders, S.settings, v, S.me, checkDay()]);
  const rows = useMemo(() => {
    const f = v.group && all.find((x) => x.id === v.group);
    if (!f) return list.map((o) => ({ o }));
    const m = new Map();
    for (const o of list) for (const k of MULTI.includes(f.id) ? valsOf(o, f).slice(0, 1) : [textOf(o, f)]) { if (!m.has(k)) m.set(k, []); m.get(k).push(o); }
    const key = (k) => keyOf(m.get(k)[0], f);
    const ks = [...m.keys()].sort((a, b) => (a === '' ? 1 : b === '' ? -1 : typeof key(a) === 'number' || typeof key(b) === 'number' ? (key(a) ?? 1e12) - (key(b) ?? 1e12) : a.localeCompare(b, 'zh-CN', { numeric: true })));
    return ks.flatMap((k) => [{ g: k || R.blankName(f) || `没填${f.name}`, n: m.get(k).length, sum: m.get(k).reduce((s, o) => s + (o.extra.price || 0), 0) }, ...m.get(k).map((o) => ({ o }))]);
  }, [list, v.group]);
  const ws = at0 === 'all' || !box.w ? cols.map(wOf) : spread(cols, box.w, Math.max(PIN, held.current), PIN), tmpl = `${IDX}px ${ws.map((w) => w + 'px').join(' ')} minmax(${at0 === 'all' ? 40 : 0}px,1fr)`;
  const lefts = [IDX, cols[1]?.id === 'title' ? IDX + ws[0] : undefined], pinW = IDX + ws[0] + (lefts[1] !== undefined ? ws[1] : 0);
  const maxR = rows.length - 1, maxC = cols.length - 1;
  const A = { r: Math.min(sel.r, sel.r2), r2: Math.max(sel.r, sel.r2), c: Math.min(sel.c, sel.c2), c2: Math.max(sel.c, sel.c2) };
  const inSel = () => rows.slice(A.r, A.r2 + 1).filter((x) => x.o).map((x) => x.o);

  useLayoutEffect(() => { const el = ref.current, f = () => setBox({ top: el.scrollTop, h: el.clientHeight, w: el.clientWidth }); f(); const ob = new ResizeObserver(f); ob.observe(el); return () => ob.disconnect(); }, []);
  // ---------- 缩放：表格里面的尺寸都按 100% 算，整张表用 zoom 放大缩小；鼠标坐标要除以 z ----------
  const zoomTo = (n, at) => {
    n = Math.round(Math.max(.4, Math.min(2.5, n)) * 100) / 100; const el = ref.current; if (n === z) return;
    const b = el.getBoundingClientRect(), x = at ? at.clientX - b.left : 0, y = at ? at.clientY - b.top : HEAD * z;
    anchor.current = { x, y, left: el.scrollLeft + x / z, top: el.scrollTop + y / z }; setZ(n); keep.set('zoom', n);
  };
  // 缩放后，鼠标指着的那一格还在鼠标下面
  useLayoutEffect(() => { const a = anchor.current, el = ref.current; anchor.current = null; if (a) { el.scrollLeft = a.left - a.x / z; el.scrollTop = a.top - a.y / z; } setBox({ top: el.scrollTop, h: el.clientHeight, w: el.clientWidth }); }, [z]);
  useEffect(() => {
    const el = ref.current, f = (e) => { if (!e.ctrlKey) return; e.preventDefault(); zoomTo(Math.abs(e.deltaY) >= 50 ? (Math.round(z * 10) + (e.deltaY < 0 ? 1 : -1)) / 10 : z * Math.exp(-e.deltaY * .01), e); };
    el.addEventListener('wheel', f, { passive: false }); return () => el.removeEventListener('wheel', f);
  });
  const fitWidth = () => { const el = ref.current, n = Math.floor((el.clientWidth * z) / (IDX + ws.reduce((a, b) => a + b, 0) + 2) * 100) / 100; zoomTo(Math.min(n, 1.5)); el.scrollLeft = 0; if (n < .4) toast('列太多，缩到最小也放不下。在「显示列」里关掉几列再试'); };
  /** 拖行号下边缘：调行高，所有行一起变 */
  const rowHeight = (e) => {
    e.preventDefault(); const y0 = e.clientY, d0 = dense; let h = d0;
    const mv = (m) => { h = Math.round(Math.max(26, Math.min(140, d0 + (m.clientY - y0) / z))); setDense(h); }, up = () => { keep.set('dense', h); removeEventListener('mousemove', mv); removeEventListener('mouseup', up); };
    addEventListener('mousemove', mv); addEventListener('mouseup', up);
  };
  useEffect(() => { if (sel.r > maxR || sel.r2 > maxR) setSel({ ...sel, r: Math.max(0, Math.min(sel.r, maxR)), r2: Math.max(0, Math.min(sel.r2, maxR)) }); }, [maxR]);

  // ---------- 查找 ----------
  const hits = useMemo(() => { if (!find?.q) return []; const q = find.q.toLowerCase(), out = []; rows.forEach((x, r) => x.o && cols.forEach((f, c) => { if (textOf(x.o, f).toLowerCase().includes(q)) out.push([r, c]); })); return out; }, [find?.q, rows, cols]);
  const at = hits.length ? ((find.i % hits.length) + hits.length) % hits.length : 0;
  const hitBy = useMemo(() => { const m = {}; hits.forEach(([r, c], i) => { (m[r] ||= []).push((i === at ? '*' : '') + c); }); return m; }, [hits, at]);
  useEffect(() => { if (hits[at]) show(...hits[at]); }, [find?.i, find?.q, at0]);
  function show(r, c) {
    const el = ref.current, y = r * dense, x = IDX + ws.slice(0, c).reduce((a, b) => a + b, 0);
    if (y < el.scrollTop) el.scrollTop = y; else if (y + dense + HEAD + 14 > el.scrollTop + el.clientHeight) el.scrollTop = y + dense + HEAD + 14 - el.clientHeight;
    if (lefts[c] === undefined) { if (x - pinW < el.scrollLeft) el.scrollLeft = x - pinW; else if (x + ws[c] > el.scrollLeft + el.clientWidth) el.scrollLeft = x + ws[c] - el.clientWidth; }
  }
  const go = (r, c, ext) => { r = Math.max(0, Math.min(maxR, r)); c = Math.max(0, Math.min(maxC, c)); setSel(ext ? { ...sel, r2: r, c2: c } : { r, c, r2: r, c2: c }); show(r, c); };
  const step = (dr, dc, ext) => { let r = (ext ? sel.r2 : sel.r) + dr; while (rows[r]?.g && rows[r + (dr || 1)]) r += dr || 1; go(r, (ext ? sel.c2 : sel.c) + dc, ext); };

  // ---------- 编辑 ----------
  const write = (pairs) => patch(pairs.map(([o, p]) => p && [o.id, p]).filter(Boolean));
  /** 选中整列以后一按就改几十单，先问一句 */
  const sure = async (what, go) => { const n = inSel().length, l = cols.slice(A.c, A.c2 + 1).map((f) => f.name); if (n <= 10 || await confirm(`${what} ${n} 单`, `${l.length > 3 ? `${l.slice(0, 3).join('、')} 等 ${l.length} 列` : l.join('、')}，${n} 单一起改。改错了能撤销。`, what)) go(); ref.current?.focus({ preventScroll: true }); };
  const begin = (r, c, init) => {
    const o = rows[r]?.o, f = cols[c];
    if (!o || blocked() || !full) return;
    show(r, c);
    const el = () => ref.current.querySelector(`[data-r="${r}"] [data-c="${c}"]`), save = (p) => p && patch([[o.id, p]]), back = () => ref.current?.focus();
    setTimeout(() => {
      const cell = el(); if (!cell) return;
      if (f.id === 'tags') { const ids = inSelOr(o); return ids.length === 1 ? orderTagMenu(cell, ids[0], back) : tagMenu(cell, tagOf(o)?.id, (t) => { setTag(ids, t); back(); }, back); }
      if (f.id === 'settle') { if (can('money')) pop(cell, () => html`<button class="mi" onClick=${() => { closePop(); save({ extra: { paid: orderOf(o.id).extra.price ?? null } }); }}>${icon('check')}全部结清</button><button class="mi" onClick=${() => { closePop(); save({ extra: { paid: null } }); }}>改为未结算</button>`, { onClose: back }); return; }
      if (f.id === 'category' || f.kind === 'select') {
        const blank = R.blankName(f), cur = textOf(o, f), opts = f.id === 'category' ? S.settings.categories.map((x) => [x.name, { category: x.id }]) : [...(blank ? [[blank, fieldPatch(f, '')]] : []), ...(f.options || []).map((x) => [x, fieldPatch(f, x)]), ...(blank ? [] : [['（清空）', fieldPatch(f, '')]])];
        return pop(cell, () => html`${inSelOr(o).length > 1 && html`<p class="dim small mh">${inSelOr(o).length} 单一起改</p>`}${opts.map(([n, p]) => html`<button class=${'mi' + ((cur || blank) === n ? ' on' : '')} onClick=${() => { closePop(); write(inSelOr(o).map((id) => [orderOf(id), p])); back(); }}>${n}</button>`)}${f.id !== 'category' && can('settings') && html`<hr /><button class="mi" onClick=${() => { const ids = inSelOr(o); closePop(); modal(() => html`<${NewOption} f=${f} onDone=${(n) => write(ids.map((x) => [orderOf(x), fieldPatch(f, n)]))} />`); }}>${icon('plus')}${blank ? `加一个${f.name}…` : '加一个选项…'}</button>`}${f.id === 'category' && can('settings') && html`<hr /><button class="mi" onClick=${() => { const ids = inSelOr(o); closePop(); openCat(null, (id) => write(ids.map((x) => [orderOf(x), { category: id }]))); }}>${icon('plus')}新的专业类型…</button>`}`, { onClose: back });
      }
      if (f.id === 'doneItems') return openFolder(cell, o.id, firstOf(o)); if (f.id === 'todoItems') return openNeeds(cell, o.id);
      if (f.kind === 'check') return save(fieldPatch(f, !R.valueOf(o, f.id) || null));
      const s = ref.current.getBoundingClientRect(), b = cell.getBoundingClientRect();
      setEdit({ o, f, r, c, init, x: (b.left - s.left) / z + ref.current.scrollLeft - 1, y: (b.top - s.top) / z + ref.current.scrollTop - 1, w: Math.max(b.width / z, f.kind === 'date' ? 150 : 120) + 1, h: b.height / z + 1 });
    }, 0);
  };
  const inSelOr = (o) => { const x = inSel(); return x.includes(o) && x.length > 1 ? x.map((y) => y.id) : [o.id]; };
  const commit = (value, dr, dc) => { const { o, f } = edit; setEdit(null); if (value !== null && value !== textOf(o, f)) write([[o, parseCell(o, f, value)]]); ref.current.focus(); if (dr || dc) step(dr, dc); };
  const fill = (text) => write(inSel().map((o) => [o, Object.assign({}, ...merge(cols.slice(A.c, A.c2 + 1).map((f) => parseCell(o, f, text))))]));
  const merge = (ps) => { const extra = {}, items = {}, rest = []; for (const p of ps) { if (!p) continue; Object.assign(extra, p.extra); Object.assign(items, p.items); const { extra: _e, items: _i, ...x } = p; rest.push(x); } if (Object.keys(extra).length) rest.push({ extra }); if (Object.keys(items).length) rest.push({ items }); return rest; };

  const onKey = (e) => {
    if (e.target !== ref.current) return;
    const k = e.key, ctrl = e.ctrlKey || e.metaKey;
    if (S.locked && ((e.altKey && /^Arrow(Up|Down)$/.test(k)) || k === 'Delete' || k === 'Backspace' || (ctrl && k.toLowerCase() === 'd') || (!ctrl && !e.altKey && k.length === 1 && k !== ' '))) { e.preventDefault(); return blocked(); }
    if (ctrl && e.shiftKey && k.toLowerCase() === 'c') { e.preventDefault(); return copyInfo(inSel()); }
    if (e.altKey && (k === 'ArrowUp' || k === 'ArrowDown') && full) { e.preventDefault(); return shift(inSel().map((o) => o.id), k === 'ArrowUp' ? -1 : 1); }
    if (ctrl) {
      const low = k.toLowerCase();
      if (low === 'z') undoLast(); else if (low === 'y') redoLast(); else if (low === 'f' || low === 'h') setFind({ q: '', i: 0, rep: '', replace: low === 'h' });
      else if (low === 'a') setSel({ r: 0, c: 0, r2: maxR, c2: maxC }); else if (low === 'd' && full) { const s = inSel(); if (s.length > 1) write(s.slice(1).map((o) => [o, Object.assign({}, ...merge(cols.slice(A.c, A.c2 + 1).map((f) => parseCell(o, f, textOf(s[0], f)))))])); }
      else if (k === 'Home') go(0, 0); else if (k === 'End') go(maxR, maxC); else if (k === 'ArrowDown') go(maxR, sel.c, e.shiftKey); else if (k === 'ArrowUp') go(0, sel.c, e.shiftKey); else return;
      return e.preventDefault();
    }
    const pg = Math.max(1, Math.floor((box.h - HEAD) / dense) - 1);
    const mv = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1], PageUp: [-pg, 0], PageDown: [pg, 0] }[k];
    if (mv) step(...mv, e.shiftKey); else if (k === 'Tab') step(0, e.shiftKey ? -1 : 1); else if (k === 'Home') go(sel.r, 0, e.shiftKey); else if (k === 'End') go(sel.r, maxC, e.shiftKey);
    else if (k === 'Enter' && cols[sel.c]?.id === 'checkedDate' && full) { const l = inSel(), go1 = !v.left || l.every(isChecked); tick(l); if (go1) step(A.r2 - sel.r + 1, 0); } // 最近检查这一列：一路按回车往下查
    else if (k === 'Enter' || k === 'F2') begin(sel.r, sel.c); else if (k === ' ') { const o = rows[sel.r]?.o; if (o) openDetail(o.id); }
    else if ((k === 'Delete' || k === 'Backspace') && full) sure('清空', () => write(inSel().map((o) => [o, Object.assign({}, ...merge(cols.slice(A.c, A.c2 + 1).filter((f) => !['category', 'doneItems', 'todoItems'].includes(f.id)).map((f) => parseCell(o, f, ''))))])));
    else if (k === 'Escape') setPicked(new Set());
    else if (k.length === 1 && full && cols[sel.c]?.kind !== 'virtual') begin(sel.r, sel.c, k); else return;
    e.preventDefault();
  };
  const onCopy = (e) => {
    if (e.target !== ref.current && !ref.current.contains(e.target) || edit) return;
    const q = (t) => (/[\t\n"]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t);
    e.clipboardData.setData('text/plain', inSel().map((o) => cols.slice(A.c, A.c2 + 1).map((f) => q(textOf(o, f))).join('\t')).join('\n')); e.preventDefault();
  };
  const onPaste = (e) => {
    if (e.target !== ref.current || blocked() || !full) return;
    e.preventDefault();
    const src = R.parseTSV(e.clipboardData.getData('text/plain')); if (!src.length) return;
    if (src.length === 1 && src[0].length === 1) return sure('粘贴到', () => fill(src[0][0]));
    const to = rows.slice(A.r).filter((x) => x.o).map((x) => x.o);
    write(src.slice(0, to.length).map((line, i) => [to[i], Object.assign({}, ...merge(line.map((t, j) => cols[A.c + j] && parseCell(to[i], cols[A.c + j], t))))]));
    if (src.length > to.length) toast(`多出来的 ${src.length - to.length} 行没有贴。要新增订单，用「录入」里的「从表格粘贴」`);
  };
  // ---------- 手动上下移动 ----------
  const [mv, setMv] = useState(null), ids0 = () => rows.filter((x) => x.o).map((x) => x.o.id);
  const place = (ids, before) => { const fix = v.sorts.length > 0 || !!v.group; placeOrders(ids, before, ids0(), fix); if (v.sorts.length) { setView({ sorts: [] }); toast('已经按刚才看到的顺序固定下来，接着可以随意拖动'); } };
  /** 选中的行整体挪 d 行；d 为 ±Infinity 时挪到最上、最下 */
  const shift = (ids, d) => {
    const l = ids0(), s = new Set(ids), at = l.map((id, i) => (s.has(id) ? i : -1)).filter((i) => i >= 0), rest = l.filter((id) => !s.has(id)); if (!at.length || !rest.length) return;
    const to = Math.max(0, Math.min(rest.length, d < 0 ? (d === -Infinity ? 0 : at[0] + d) : d === Infinity ? rest.length : at[0] + d));
    if (at.every((i, k) => i === to + k)) return;
    place(ids, rest[to]); if (!v.group) { setSel({ ...sel, r: to, r2: to + ids.length - 1 }); setTimeout(() => show(d > 0 ? to + ids.length - 1 : to, sel.c), 0); }
  };
  const grab = (e) => {
    const r = +e.target.closest('[data-r]').dataset.r, o = rows[r]?.o; if (!o || !full) return; e.preventDefault(); ref.current.focus();
    const inRange = r >= A.r && r <= A.r2 && A.r2 > A.r, ids = picked.has(o.id) ? ids0().filter((id) => picked.has(id)) : inRange ? inSel().map((x) => x.id) : [o.id];
    if (!inRange) setSel({ r, c: 0, r2: r, c2: maxC }); // 点行号 = 选中整行
    const y0 = e.clientY; let to = null, y = y0, timer = 0;
    const calc = () => { const el = ref.current, box = el.getBoundingClientRect(); to = Math.max(0, Math.min(rows.length, Math.round(((y - box.top) / z - HEAD + el.scrollTop) / dense))); setMv({ to, n: ids.length, y: (y - box.top) / z + el.scrollTop, title: ids.length > 1 ? `${ids.length} 单` : o.title || R.orderName(o) }); };
    const move = (m) => { y = m.clientY; if (to === null && Math.abs(y - y0) < 5) return; calc(); if (!timer) timer = setInterval(() => { const el = ref.current, b = el.getBoundingClientRect(), d = y < b.top + HEAD * z + 24 ? -14 : y > b.bottom - 30 ? 14 : 0; if (d) { el.scrollTop += d; calc(); } }, 16); };
    const end = (ok) => { clearInterval(timer); removeEventListener('mousemove', move); removeEventListener('mouseup', up); removeEventListener('keydown', esc, true); setMv(null); if (!ok || to === null) return; const s = new Set(ids); let k = to; while (rows[k] && (rows[k].g || s.has(rows[k].o.id))) k++; const at = rows.slice(0, k).filter((x) => x.o && !s.has(x.o.id)).length; place(ids, rows[k]?.o.id); if (!v.group) setSel({ r: at, r2: at + ids.length - 1, c: 0, c2: maxC }); };
    const up = () => end(true), esc = (k) => { if (k.key === 'Escape') { k.stopPropagation(); end(false); } };
    addEventListener('mousemove', move); addEventListener('mouseup', up); addEventListener('keydown', esc, true);
  };
  const where = (e) => { const c = e.target.closest?.('[data-c]'), r = e.target.closest?.('[data-r]'); return c && r ? [+r.dataset.r, +c.dataset.c] : null; };
  const onDown = (e) => {
    if (e.button !== 0 || e.target.closest('.ed')) return;
    if (e.target.closest('.rh')) return rowHeight(e);
    if (e.target.closest('.c.idx') && !edit) return grab(e);
    const p = where(e); if (!p) return;
    if (edit) return;
    const same = sel.r === p[0] && sel.c === p[1] && sel.r2 === p[0] && sel.c2 === p[1];
    if (e.shiftKey) setSel({ ...sel, r2: p[0], c2: p[1] }); else { setSel({ r: p[0], c: p[1], r2: p[0], c2: p[1] }); drag.current = true; }
    if (same && !e.target.closest('button') && !POPS.includes(cols[p[1]]?.id) && document.activeElement === ref.current) { e.preventDefault(); begin(...p); } // 再点一下已选中的格子就开始改
  };
  /** 两列项目：点格子里哪儿都行。已完成的看文件，没做完的看还要做什么 */
  const onClick = (e) => { const p = where(e); if (!p || e.shiftKey || edit || e.target.closest('button,input,.ed') || A.r !== A.r2 || A.c !== A.c2 || A.r !== p[0] || A.c !== p[1]) return; const o = rows[p[0]]?.o, id = cols[p[1]]?.id, cell = e.target.closest('[data-c]'); if (!o || !POPS.includes(id)) return; id === 'doneItems' ? openFolder(cell, o.id, firstOf(o)) : openNeeds(cell, o.id); };
  useEffect(() => { const up = () => { drag.current = false; }; document.addEventListener('mouseup', up); return () => document.removeEventListener('mouseup', up); }, []);
  const onCheck = (id, shift) => {
    const s = new Set(picked), ids = rows.filter((x) => x.o).map((x) => x.o.id);
    if (shift && lastPick.current) { const [a, b] = [ids.indexOf(lastPick.current), ids.indexOf(id)].sort((x, y) => x - y); ids.slice(a, b + 1).forEach((x) => s.add(x)); } else s.has(id) ? s.delete(id) : s.add(id);
    lastPick.current = id; setPicked(s);
  };
  const ctx = (e) => {
    const p = where(e); if (!p || !rows[p[0]]?.o) return; e.preventDefault();
    const o = rows[p[0]].o, mvItem = (n, d, key) => html`<button class="mi" disabled=${!full} onClick=${() => { closePop(); shift(ids, d); }}>${n}${key && html`<span class="r">${key}</span>`}</button>`, many = p[0] >= A.r && p[0] <= A.r2 ? inSel() : [o], ids = many.map((x) => x.id);
    if (many.length === 1) setSel({ r: p[0], c: p[1], r2: p[0], c2: p[1] });
    pop({ left: e.clientX, right: e.clientX, top: e.clientY, bottom: e.clientY - 4 }, () => html`${R.copiesOf(S.settings).map((c, i) => html`<button class="mi" onClick=${() => { closePop(); copyInfo(many, c); }}>${icon('copy')}复制 ${R.copyName(c, S.settings.fields)}${many.length > 1 ? `（${many.length} 单）` : ''}${i === 0 && html`<span class="r">Ctrl+Shift+C</span>`}</button>`)}<hr />${many.length === 1 && html`<button class="mi" onClick=${() => { closePop(); openDetail(o.id); }}>${icon('open')}打开详情<span class="r">空格</span></button><button class="mi" disabled=${!full} onClick=${() => { closePop(); pickFiles(o); }}>${icon('up')}上传文件…</button><button class="mi" disabled=${!full} onClick=${() => { closePop(); pickFiles(o, R.GIVEN); }}>${icon('folder')}存下发文件…</button>${desk && html`<button class="mi" onClick=${() => { closePop(); revealOrder(o.id); }}>${icon('open')}在电脑里打开文件夹</button>`}<hr />`}
      ${S.settings.tags.map((t) => html`<button class="mi" disabled=${!full} onClick=${() => { closePop(); setTag(ids, t.id); }}><${Tag} t=${t} /></button>`)}<button class="mi" disabled=${!full} onClick=${() => { closePop(); setTag(ids, ''); }}>去掉标签</button><hr />
      ${mvItem('上移一行', -1, 'Alt+↑')}${mvItem('下移一行', 1, 'Alt+↓')}${mvItem('移到最上面', -Infinity)}${mvItem('移到最下面', Infinity)}<hr />
      <button class="mi" disabled=${!full} onClick=${() => { closePop(); tick(ids.map(orderOf)); }}>${icon('check')}${dayWord(checkDay())}检查过</button><button class="mi" disabled=${!full} onClick=${() => { closePop(); patch(ids.map((id) => [id, { status: o.status === 'done' ? 'active' : 'done' }])); }}>${o.status === 'done' ? '重新打开' : '标为已完结'}</button>
      ${many.length === 1 && html`<hr /><button class="mi danger" disabled=${!can('remove')} onClick=${() => { closePop(); removeOrder(o); }}>${icon('trash')}删除</button>`}`);
  };

  // ---------- 表头：排序、筛选、列宽 ----------
  const freeze = (l) => { if (at0 !== 'all') widths = { ...widths, ...Object.fromEntries(cols.map((f, i) => [f.id, f.id === 'title' ? wOf(f) : l[i]])) }; };
  const release = () => { if (at0 !== 'all') freeze(spread(cols, box.w, Math.max(PIN, held.current), PIN)); held.current = 0; keep.set('widths', widths); force((n) => n + 1); };
  const resize = (e, f) => {
    e.preventDefault(); e.stopPropagation(); const x0 = e.clientX, i = cols.indexOf(f), w0 = ws[i], el = e.currentTarget; el.classList.add('on'); freeze(ws); held.current = i + 1; // 拖的时候左边不动，右边的列让位
    const mv = (m) => { widths = { ...widths, [f.id]: Math.max(48, Math.min(900, w0 + (m.clientX - x0) / z)) }; force((n) => n + 1); };
    const up = () => { sized.current = true; setTimeout(() => { sized.current = false; }, 0); el.classList.remove('on'); release(); removeEventListener('mousemove', mv); removeEventListener('mouseup', up); }; addEventListener('mousemove', mv); addEventListener('mouseup', up);
  };
  const fit = (f) => { freeze(ws); const x = document.createElement('canvas').getContext('2d'); x.font = '13px "Microsoft YaHei UI"'; const pad = ['doneItems', 'todoItems'].includes(f.id) ? 70 : 34; widths = { ...widths, [f.id]: Math.min(640, Math.max(x.measureText(f.name).width + 48, ...list.slice(0, 300).map((o) => x.measureText(textOf(o, f)).width + pad))) }; held.current = cols.indexOf(f) + 1; release(); };
  /** 点列名：选中整列（和 WPS 一样），不动顺序。排序、筛选都在右边的箭头里 */
  const sized = useRef(false), pickCol = (i, e) => { if (sized.current || maxR < 0) return; setEdit(null); setSel(e.shiftKey ? { ...sel, r: 0, r2: maxR, c2: i } : { r: 0, c: i, r2: maxR, c2: i }); ref.current.focus({ preventScroll: true }); };
  const whole = A.r === 0 && A.r2 === maxR && maxR > 0;
  // 换了排序：回到最上面，从第一行看起
  const sortKey = JSON.stringify(v.sorts), sorted = useRef(sortKey);
  useEffect(() => { if (sorted.current === sortKey) return; sorted.current = sortKey; if (!v.sorts.length) return; ref.current.scrollTop = 0; setSel({ r: 0, c: sel.c, r2: 0, c2: sel.c }); }, [sortKey]);
  const bands = R.GROUPS.map(([g, n]) => [n, cols.filter((f, i) => lefts[i] === undefined && f.group === g).length]).filter(([, n]) => n);

  // ---------- 汇总 ----------
  const stat = useMemo(() => { const s = inSel(); if (s.length * (A.c2 - A.c + 1) < 2) return null; let n = 0, sum = 0, nums = 0; for (const o of s) for (const f of cols.slice(A.c, A.c2 + 1)) { const t = textOf(o, f); if (t) n++; if (isNum(f) && t) { sum += +t; nums++; } } return { n, sum, nums }; }, [sel, rows, cols]);
  const total = (id) => list.reduce((s, o) => s + (o.extra[id] || 0), 0), onCount = Object.keys(v.filters).length;
  // 底下一行：分给写手几单（紫色那些）、全部完成几单（绿色那些），跟着现在看到的这些单子算
  const wf = all.find((f) => (f.core || f.on) && R.blankName(f) === '自己'), fin = (o) => o.status === 'done' || R.allDone(o), theirs = wf ? list.filter((o) => R.byOther(o, S.settings.fields)) : [];
  const who = Object.entries(theirs.reduce((m, o) => { const n = String(R.valueOf(o, wf.id)).trim(); m[n] = (m[n] || 0) + 1; return m; }, {})).sort((a, b) => b[1] - a[1]).map(([n, k]) => `${n} ${k}`).join('　');
  const r0 = Math.max(0, Math.floor(box.top / dense) - 6), r1 = Math.min(rows.length, Math.ceil((box.top + box.h) / dense) + 6);
  const headMenu = (at, f) => pop(at, () => html`<${HeadMenu} f=${f} orders=${S.orders.filter((o) => v.status === 'all' || o.status === v.status)} onHide=${() => toggleCol(f)} />`, { w: 264 });
  const groupMenu = () => html`${all.filter((f) => ['select', 'virtual'].includes(f.kind) && !['doneItems', 'todoItems'].includes(f.id) || ['school', 'major', 'sales', 'client', 'intakeDate'].includes(f.id)).map((f) => html`<button class=${'mi' + (v.group === f.id ? ' on' : '')} onClick=${() => { closePop(); setView({ group: v.group === f.id ? '' : f.id }); }}>${f.name}</button>`)}<hr /><button class="mi" onClick=${() => { closePop(); setView({ group: '' }); }}>不分组</button>`;
  const toggleCol = (f) => { shown = { ...shown, [f.id]: !(shown[f.id] ?? f.table) }; keep.set('cols', shown); force((n) => n + 1); };
  /** 勾了行就导勾的；框选了一片就导那一片；都没有就导现在看到的 */
  const exportX = () => { const ranged = !picked.size && (A.r2 > A.r || A.c2 > A.c); openExport({ seen: list.map((o) => o.id), part: picked.size ? list.filter((o) => picked.has(o.id)).map((o) => o.id) : ranged ? inSel().map((o) => o.id) : null, partCols: ranged && A.c2 - A.c + 1 < cols.length ? cols.slice(A.c, A.c2 + 1).map((f) => f.id) : null, cols: every.map((f) => f.id), align: aligns }); };
  const marks = keep.get('marks', true) ? S.marks : {};
  // 撤销、还原以后，跳到那一行让人看见
  const seen = useRef(S.flash);
  useEffect(() => { const f = S.flash; if (!f || f === seen.current) return; seen.current = f; const r = f.stay ? -1 : rows.findIndex((x) => x.o && f.ids.includes(x.o.id)); if (r >= 0) show(r, sel.c); else if (f.fresh) toast('刚登记的这一单，被现在的搜索或筛选挡住了', { label: '显示全部', run: () => { showOnly({}); flash(f.ids, { fresh: true }); } }); }, [S.flash, rows]);
  let no = 0; const nos = rows.map((x) => (x.o ? ++no : 0));

  return html`<div class="top"><h1>${v.cat ? S.settings.categories.find((c) => c.id === v.cat)?.name : '订单表'}</h1><${Seg} value=${v.status} options=${[['active', '进行中'], ['done', '已完结'], ['all', '全部']]} onPick=${(x) => setView({ status: x })} /><span class="grow"></span>
      <button class="btn" onClick=${exportX}>${icon('xls')}导出表格…</button>
      <button class="btn" disabled=${!full} onClick=${(e) => pop(e.currentTarget, () => html`<button class="mi" onClick=${() => { closePop(); openNew(); }}>${icon('plus')}手动新增一单</button><button class="mi" onClick=${() => { closePop(); openPaste(); }}>${icon('paste')}从表格粘贴（整块）</button><button class="mi" onClick=${() => { closePop(); openScan(); }}>${icon('folder')}导入已有文件夹</button>`)}>${icon('plus')}录入${icon('down')}</button>
      <${CaptureBtn} /></div>
    <div class="gridpage"><${Issues} />
      <div class="tools"><${Seg} value=${at0} options=${[...tabs, ['all', '全部列']]} onPick=${setTab} /><div class="find">${icon('search')}<input class="in" placeholder="搜题目、昵称、学校、编号…" value=${v.q} onInput=${(e) => setView({ q: e.target.value })} /></div>
        <button class="btn ghost" title="检查一轮" onClick=${(e) => pop(e.currentTarget, () => html`<${CheckMenu} />`, { w: 336 })}>${icon('check')}检查<span class="num dim">${roundOf().filter(isChecked).length}/${roundOf().length}</span></button>
        <button class="btn ghost" onClick=${(e) => pop(e.currentTarget, () => html`<${ColMenu} groups=${at0 === 'all' ? R.GROUPS : R.GROUPS.filter(([x]) => x === at0)} all=${all} pinned=${every.slice(0, PIN)} cols=${cols} toggle=${toggleCol} dense=${dense} setDense=${setDense} />`, { w: 318 })}>${icon('cols')}列设置</button>
        <button class="btn ghost" onClick=${(e) => pop(e.currentTarget, () => html`<${SortMenu} fields=${all} />`, { w: 330 })}>${icon('sort')}排序</button>
        <button class="btn ghost" title="Ctrl+Z 撤销，Ctrl+Y 重做" onClick=${undoLast}>${icon('undo')}撤销</button>
        ${S.locked && html`<button class="btn ghost lockb" title="现在只能看，点一下解锁" onClick=${() => lock(false)}>${icon('lock')}已锁定</button>`}
        <button class="btn ghost" onClick=${(e) => { const at = e.currentTarget; pop(at, () => html`<button class="mi" onClick=${() => pop(at, groupMenu)}>${icon('group')}分组<span class="r">›</span></button><button class="mi" onClick=${() => pop(at, () => html`<${Views} />`)}>${icon('table')}常用视图<span class="r">›</span></button>
          <button class="mi" onClick=${() => { closePop(); setFind({ q: '', i: 0, rep: '', replace: false }); }}>${icon('search')}查找替换<span class="r">Ctrl+F</span></button><button class="mi" onClick=${() => { closePop(); lock(!S.locked); }}>${icon(S.locked ? 'unlock' : 'lock')}${S.locked ? '解锁' : '锁定，只看不改'}</button>`); }}>更多${icon('down')}</button>
        ${v.left && html`<span class="pillf">只看还没检查的<button class="ib" title="看全部" onClick=${() => setView({ left: false })}>${icon('x')}</button></span>`}
        ${v.group && html`<span class="pillf">按${all.find((f) => f.id === v.group)?.name}分组<button class="ib" title="不分组" onClick=${() => setView({ group: '' })}>${icon('x')}</button></span>`}
        ${v.sorts.map((s, i) => html`<span class="pillf">${v.sorts.length > 1 ? i + 1 + '. ' : ''}${[...all, ...SORT_MORE].find((f) => f.id === s.id)?.name}：${dirName(s.id, s.dir, all)}<button class="ib" title="取消，回到原来的顺序" onClick=${() => setView({ sorts: v.sorts.filter((x) => x !== s) })}>${icon('x')}</button></span>`)}
        ${v.sorts.length > 0 && fixed.stale && html`<button class="btn s ghost" title="内容改过了，按现在的内容再排一次" onClick=${resort}>重排</button>`}
        ${Object.entries(v.filters).map(([id, x]) => { const f = all.find((y) => y.id === id); return f && html`<span class="pillf"><span class="clip">${f.name}：${describe(x, f)}</span><button class="ib" title="取消筛选" onClick=${() => { const n = { ...v.filters }; delete n[id]; setView({ filters: n }); }}>${icon('x')}</button></span>`; })}
        ${(onCount || v.sorts.length > 0 || v.q) ? html`<button class="btn s ghost" onClick=${() => setView({ filters: {}, sorts: [], q: '', left: false })}>全部清除</button>` : ''}</div>
      ${find && html`<${FindBar} find=${find} setFind=${(f) => { setFind(f); if (!f) ref.current.focus(); }} n=${hits.length} at=${at} full=${full} other=${find.q && !hits.length && at0 !== 'all' ? tabs.filter(([g]) => g !== at0).map(([g, n]) => [n, rows.filter((x) => x.o && every.some((f, i) => i >= PIN && f.group === g && textOf(x.o, f).toLowerCase().includes(find.q.toLowerCase()))).length, () => setTab(g)]).filter(([, n]) => n) : []} doReplace=${(every) => { const re = new RegExp(find.q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), todo = (every ? hits : [hits[at]]).filter((h) => h && cols[h[1]].kind !== 'virtual'), by = new Map(); for (const [r, c] of todo) { const o = rows[r].o; by.set(o, [...(by.get(o) || []), parseCell(o, cols[c], textOf(o, cols[c]).replace(re, () => find.rep))]); } write([...by].map(([o, ps]) => [o, Object.assign({}, ...merge(ps))])); if (!todo.length) toast('这一处是标签或项目，不能直接替换'); }} />`}
      <div class=${'sheet' + (full ? ' full' : '') + (dense >= 46 ? ' tall' : '')} style=${`zoom:${z};--lines:${Math.max(1, Math.floor((dense - 6) / 19))}`} ref=${ref} tabindex="0" role="grid" aria-label="订单表" onScroll=${(e) => { const t = e.currentTarget.scrollTop, h = e.currentTarget.clientHeight; if (Math.abs(t - box.top) > dense * 2 || h !== box.h) setBox({ ...box, top: t, h }); }} onKeyDown=${onKey} onCopy=${onCopy} onPaste=${onPaste} onMouseDown=${onDown} onClick=${onClick} onMouseOver=${(e) => { if (drag.current) { const p = where(e); if (p && (p[0] !== sel.r2 || p[1] !== sel.c2)) setSel({ ...sel, r2: p[0], c2: p[1] }); } }} onContextMenu=${ctx}>
        <div class="gh">${at0 === 'all' && html`<div class="gr band" style=${`grid-template-columns:${tmpl}`}><div class="pin last" style=${`left:0;grid-column:span ${1 + lefts.filter((x) => x !== undefined).length}`}></div>${bands.map(([n, k]) => html`<div style=${`grid-column:span ${k}`}><span style=${`left:${pinW + 10}px`}>${n}</span></div>`)}</div>`}
          <div class="gr heads" style=${`grid-template-columns:${tmpl}`}><div class="h pin" style="left:0;cursor:default"><input type="checkbox" aria-label="全选" checked=${picked.size > 0 && picked.size >= list.length} onChange=${(e) => setPicked(new Set(e.target.checked ? list.map((o) => o.id) : []))} /></div>
            ${cols.map((f, i) => { const s = v.sorts.findIndex((x) => x.id === f.id); return html`<div key=${f.id} class=${'h al-' + alOf(f) + (lefts[i] !== undefined ? ' pin' + (lefts[i + 1] === undefined ? ' last' : '') : '') + (whole && i >= A.c && i <= A.c2 ? ' on' : '')} style=${lefts[i] !== undefined ? `left:${lefts[i]}px` : ''} onClick=${(e) => pickCol(i, e)} onContextMenu=${(e) => { e.preventDefault(); e.stopPropagation(); headMenu(e.currentTarget, f); }}><span class="clip">${f.name}</span>
              <button class=${'ib' + (v.filters[f.id] || s >= 0 ? ' on' : '')} title="排序、筛选" onClick=${(e) => { e.stopPropagation(); headMenu(e.currentTarget, f); }}>${v.filters[f.id] && icon('filter')}${s >= 0 && icon(v.sorts[s].dir > 0 ? 'asc' : 'desc')}${!v.filters[f.id] && s < 0 && icon('down')}</button>
              <span class="rz" onMouseDown=${(e) => resize(e, f)} onClick=${(e) => e.stopPropagation()} onDblClick=${(e) => { e.stopPropagation(); fit(f); }}></span></div>`; })}</div></div>
        <div style=${`position:relative;height:${rows.length * dense}px;min-width:100%;width:max-content`}>${rows.slice(r0, r1).map((x, k) => { const r = r0 + k; return x.o
          ? html`<${Row} key=${x.o.id} o=${x.o} r=${r} y=${r * dense} no=${nos[r]} h=${dense} tmpl=${tmpl} ws=${ws} cols=${cols} lefts=${lefts} al=${aligns} set=${S.settings} sel=${r >= A.r && r <= A.r2 ? `${A.c},${A.c2},${r === sel.r ? sel.c : -1}` : ''} hits=${(hitBy[r] || []).join(',')} on=${picked.has(x.o.id)} mk=${marks[x.o.id]} fl=${S.flash?.ids.includes(x.o.id) ? S.flash.t : 0} nw=${!!S.flash?.fresh} ck=${checkDay()} onCheck=${onCheck} />`
          : html`<div key=${'g' + x.g} class="gr g" style=${`top:${r * dense}px;height:${dense}px;width:100%`}><div><span>${x.g}</span><span class="num sub">${x.n} 单</span>${can('money') && x.sum > 0 && html`<span class="num sub">接单价 ${yuan(x.sum)}</span>`}</div></div>`; })}</div>
        ${mv && html`<div class="mvline" style=${`top:${HEAD + mv.to * dense - 1}px`}></div><div class="mvtip" style=${`top:${mv.y + 14}px`}>${mv.title}</div>`}
        ${edit && html`<${Editor} key=${edit.r + '-' + edit.c} e=${edit} commit=${commit} />`}
        ${!rows.length && html`<div class="empty" style="position:sticky;left:0;width:min(100%,900px)"><h2>${v.left && S.orders.length ? '这一轮都检查完了' : S.orders.length ? '没有符合条件的订单' : '还没有订单'}</h2><p>${v.left && S.orders.length ? html`<button class="btn" onClick=${() => setView({ left: false })}>看全部订单</button>` : S.orders.length ? '换个条件，或点「全部清除」' : '点「录入」新增，或点「粘贴聊天记录」'}</p></div>`}</div>
      <div class="sum"><span>共 <b>${list.length}</b> 单</span>${wf && html`<span title=${theirs.length ? `${who}\n其中全部完成 ${theirs.filter(fin).length} 单` : '还没有分给别人的单子'}><i class="sw k-violet"></i>分给写手 <b>${theirs.length}</b></span>`}<span title="要做的都做完了，或者已完结"><i class="sw k-green"></i>全部完成 <b>${list.filter(fin).length}</b></span>${can('money') && html`<span>接单价合计 <b>${yuan(total('price'))}</b></span><span>已结算 <b>${yuan(total('paid'))}</b></span><span>未收 <b>${yuan(list.reduce((s, o) => s + Math.max(0, (o.extra.price || 0) - (o.extra.paid || 0)), 0))}</b></span>`}
        <span class="r"><span class="zm">${at0 === 'all' && html`<button class="ib" title="按表格宽度缩放，所有列都看得到" onClick=${fitWidth}>${icon('fit')}</button>`}<button class="ib" title="缩小（Ctrl+滚轮）" onClick=${() => zoomTo((Math.ceil(z * 10 - .01) - 1) / 10)}>${icon('minus')}</button><input type="range" min="40" max="250" step="5" aria-label="表格缩放" value=${Math.round(z * 100)} onInput=${(e) => zoomTo(+e.target.value / 100)} /><button class="ib" title="放大（Ctrl+滚轮）" onClick=${() => zoomTo((Math.floor(z * 10 + .01) + 1) / 10)}>${icon('plus')}</button><button class="pct num" title="回到 100%" onClick=${() => zoomTo(1)}>${Math.round(z * 100)}%</button></span></span>${!stat && html`<${Last} />`}<span class="st">${stat && html`<span>选中计数 <b>${stat.n}</b></span>${stat.nums > 0 && html`<span>求和 <b>${yuan(stat.sum)}</b></span><span>平均 <b>${yuan(Math.round(stat.sum / stat.nums * 100) / 100)}</b></span>`}`}</span></div>
      ${picked.size > 0 && html`<${Bulk} ids=${[...picked].filter((id) => orderOf(id))} clear=${() => setPicked(new Set())} exportX=${exportX} full=${full} />`}</div>`;
}
/** 底栏：刚才那一步改了什么，随手能撤 */
function Last() {
  const l = S.last;
  if (!l) return html`<span class="lastc">${icon('check')}<span class="clip">自动保存</span></span>`;
  const n = l.ids.length, text = `${n > 1 ? `${n} 单，` : l.code && !l.what.includes(l.code) ? l.code + ' ' : ''}${l.what}`;
  return html`<span class="lastc" role="status">${icon('check')}<span>已保存</span><button class="clip" title=${text} onClick=${() => set({ page: 'history', detail: null })}>${text}</button>${l.can && !l.back && !S.locked && html`<button class="lnk2" onClick=${() => (l.batch ? undoStep(l.batch) : undo({ ids: [l.id] }))}>撤销</button>`}</span>`;
}
const describe = (x, f) => [x.in && (x.in.length > 2 ? `${x.in[0] || R.blankName(f) || '空白'} 等 ${x.in.length} 项` : x.in.map((t) => t || R.blankName(f) || '空白').join('、')), x.has && `含「${x.has}」`, (x.from || x.to) && `${x.from ? shortDate(x.from) : ''} 至 ${x.to ? shortDate(x.to) : '今'}`, (x.min !== undefined || x.max !== undefined) && `${x.min ?? ''} ~ ${x.max ?? ''}`].filter(Boolean).join('，');

function Editor({ e, commit }) {
  const ref = useRef(), done = useRef(false), { f, o } = e;
  useEffect(() => { const i = ref.current; i.focus(); if (f.kind !== 'date') { if (e.init) i.setSelectionRange(i.value.length, i.value.length); else i.select(); } }, []);
  const end = (v, dr, dc) => { if (done.current) return; done.current = true; commit(v, dr || 0, dc || 0); };
  const key = (k) => { k.stopPropagation(); if (k.isComposing) return; if (k.key === 'Enter' && !k.altKey) { k.preventDefault(); end(ref.current.value, k.shiftKey ? -1 : 1); } else if (k.key === 'Tab') { k.preventDefault(); end(ref.current.value, 0, k.shiftKey ? -1 : 1); } else if (k.key === 'Escape') end(null); };
  const p = { ref, class: 'in', onKeyDown: key, onBlur: () => end(ref.current.value), defaultValue: e.init ?? textOf(o, f), style: `text-align:${{ l: 'left', c: 'center', r: 'right' }[alOf(f)]}` }, long = f.kind === 'long' || f.id === 'title';
  return html`<div class="ed" style=${`left:${e.x}px;top:${e.y}px;width:${long ? Math.max(e.w, 300) : e.w}px;height:${long ? Math.max(e.h, 84) : e.h}px`}>${long ? html`<textarea ...${p}></textarea>` : html`<input ...${p} type=${f.kind === 'date' ? 'date' : 'text'} />`}</div>`;
}
function FindBar({ find, setFind, n, at, full, doReplace, other }) {
  const ref = useRef(); useEffect(() => ref.current.focus(), []);
  const key = (e) => { if (e.key === 'Enter') { e.preventDefault(); setFind({ ...find, i: at + (e.shiftKey ? -1 : 1) }); } if (e.key === 'Escape') { e.stopPropagation(); setFind(null); } };
  return html`<div class="findbar" onKeyDown=${key}><div class="row"><input class="in s" ref=${ref} placeholder="查找" value=${find.q} onInput=${(e) => setFind({ ...find, q: e.target.value, i: 0 })} /><span class="num small dim" style="min-width:48px">${find.q ? (n ? `${at + 1}/${n}` : '没有') : ''}</span><button class="ib" style="transform:rotate(180deg)" title="上一个" onClick=${() => setFind({ ...find, i: at - 1 })}>${icon('down')}</button><button class="ib" title="下一个" onClick=${() => setFind({ ...find, i: at + 1 })}>${icon('down')}</button><button class="ib" title="关闭" onClick=${() => setFind(null)}>${icon('x')}</button></div>${other.length > 0 && html`<div class="row wrap small">${other.map(([g, k, go]) => html`<button class="btn s" onClick=${go}>「${g}」里有 ${k} 单</button>`)}</div>`}
    ${full && html`<div class="row"><input class="in s" placeholder="替换为" value=${find.rep} onInput=${(e) => setFind({ ...find, rep: e.target.value })} /><button class="btn s" disabled=${!n} onClick=${() => doReplace(false)}>替换</button><button class="btn s" disabled=${!n} onClick=${() => doReplace(true)}>全部替换</button></div>`}</div>`;
}
function HeadMenu({ f, orders, onHide }) {
  const cur = view.filters[f.id] || {}, [q, setQ] = useState('');
  const vals = useMemo(() => { const m = new Map(); for (const o of orders) for (const t of valsOf(o, f)) m.set(t, (m.get(t) || 0) + 1); return [...m].sort((a, b) => (a[0] === '' ? 1 : b[0] === '' ? -1 : isNum(f) ? a[0] - b[0] : b[1] - a[1] || a[0].localeCompare(b[0], 'zh-CN', { numeric: true }))); }, []);
  const put = (p) => { const x = { ...view.filters[f.id], ...p }; for (const k of Object.keys(x)) if (x[k] === undefined || x[k] === '' || Number.isNaN(x[k])) delete x[k]; const n = { ...view.filters }; if (Object.keys(x).length) n[f.id] = x; else delete n[f.id]; setView({ filters: n }); };
  const sort = (dir, add) => { closePop(); fixed.key = ''; setView({ sorts: [...(add ? view.sorts.filter((s) => s.id !== f.id) : []), { id: f.id, dir }] }); }, now = view.sorts.find((s) => s.id === f.id)?.dir, first = view.sorts.find((s) => s.id !== f.id), nameOf = (id) => [...S.settings.fields, ...SORT_MORE].find((x) => x.id === id)?.name;
  const list = vals.filter(([t]) => !q || t.toLowerCase().includes(q.toLowerCase())), on = (t) => !cur.in || cur.in.includes(t);
  const flip = (t) => { const all = vals.map(([x]) => x), now = cur.in || all, n = now.includes(t) ? now.filter((x) => x !== t) : [...now, t]; put({ in: n.length === all.length ? undefined : n }); };
  return html`<div class="srt">${[[1, 'asc'], [-1, 'desc']].map(([d, ic]) => html`<button class=${now === d ? 'on' : ''} aria-pressed=${now === d} onClick=${() => sort(d)}>${icon(ic)}${dirName(f.id, d, [f])}</button>`)}</div>
    ${first && !now && html`<button class="mi" onClick=${() => sort(1, true)}>先按${nameOf(first.id)}，再按这一列</button>`}${view.sorts.length > 0 && html`<button class="mi" onClick=${() => { closePop(); setView({ sorts: [] }); }}>${icon('undo')}取消排序，回到原来的顺序</button>`}<hr /><div class="row" style="padding:4px 10px"><span class="grow">这一列</span><${AlignPick} id=${f.id} /></div><hr />
    <div class="pad">${f.kind === 'date' && html`<div class="row"><input class="in s" type="date" aria-label="从" value=${cur.from || ''} onChange=${(e) => put({ from: e.target.value })} /><input class="in s" type="date" aria-label="到" value=${cur.to || ''} onChange=${(e) => put({ to: e.target.value })} /></div>`}
      ${isNum(f) && html`<div class="row"><input class="in s" placeholder="最小" value=${cur.min ?? ''} onChange=${(e) => put({ min: e.target.value === '' ? undefined : +e.target.value })} /><input class="in s" placeholder="最大" value=${cur.max ?? ''} onChange=${(e) => put({ max: e.target.value === '' ? undefined : +e.target.value })} /></div>`}
      ${f.kind !== 'date' && !isNum(f) && html`<input class="in s" placeholder="包含文字" value=${cur.has || ''} onInput=${(e) => put({ has: e.target.value })} />`}
      ${vals.length > 8 && html`<input class="in s" placeholder="在下面的选项里找" value=${q} onInput=${(e) => setQ(e.target.value)} />`}
      <div class="row small"><button class="btn s ghost" onClick=${() => put({ in: undefined })}>全选</button><button class="btn s ghost" onClick=${() => put({ in: [] })}>全不选</button>${q && html`<button class="btn s ghost" onClick=${() => put({ in: list.map(([t]) => t) })}>只看搜到的</button>`}</div></div>
    <div class="vals">${list.slice(0, 300).map(([t, n]) => html`<div class="mi" key=${t}><${Check} on=${on(t)} onPick=${() => flip(t)}><span class="clip" style="max-width:150px;display:inline-block;vertical-align:bottom">${t || R.blankName(f) || '空白'}</span></${Check}><button class="r num" title="只看这一项" onClick=${() => put({ in: [t] })}>${n}</button></div>`)}</div>
    ${!f.core && html`<hr /><button class="mi" onClick=${() => { closePop(); onHide(); }}>隐藏这一列</button>`}`;
}
/** 给单选列加一个选项，加完直接填上（比如多了一个写手） */
function NewOption({ f, onDone }) {
  const [v, setV] = useState(''), name = v.trim();
  const go = async () => { if (!name) return; if (!(f.options || []).includes(name)) { const r = await run(() => api('PUT', '/settings', { ...S.settings, fields: S.settings.fields.map((x) => (x.id === f.id ? { ...x, options: [...(x.options || []), name] } : x)) })); if (!r) return; set({ settings: r }); } closeModal(); onDone(name); };
  return html`<${Modal} title=${`加一个${R.blankName(f) ? f.name : f.name + '选项'}`} w=${380} foot=${html`<button class="btn" onClick=${closeModal}>取消</button><button class="btn main" disabled=${!name} onClick=${go}>加上</button>`}><input class="in" maxlength="20" placeholder=${R.blankName(f) ? '名字或代号，比如 李' : '选项名称'} value=${v} onInput=${(e) => setV(e.target.value)} onKeyDown=${(e) => e.key === 'Enter' && go()} ref=${(i) => i && !i.dataset.f && (i.dataset.f = 1, i.focus())} /></${Modal}>`;
}
const WORDS = { tags: ['急的在前', '急的在后'], checkedDate: ['最久没查的在前', '刚查过的在前'], settle: ['没结的在前', '结清的在前'], doneItems: ['做完少的在前', '做完多的在前'], todoItems: ['剩得少的在前', '剩得多的在前'], category: ['顺着排', '倒着排'], degree: ['顺着排', '倒着排'] };
const dirName = (id, dir, all) => { const f = [...all, ...SORT_MORE].find((x) => x.id === id); return (WORDS[id] || (f?.kind === 'date' ? ['早的在前', '晚的在前'] : f && isNum(f) ? ['从小到大', '从大到小'] : ['A → Z', 'Z → A']))[dir > 0 ? 0 : 1]; };
/** 排序面板：任意字段，几级都行，上面的先比 */
function SortMenu({ fields }) {
  useS();
  const all = [...fields, ...SORT_MORE], l = view.sorts, put = (n) => setView({ sorts: n }), free = all.filter((f) => !l.some((s) => s.id === f.id));
  const QUICK = [['最急的在前', 'tags', 1], ['最久没检查的在前', 'checkedDate', 1], ['新对接的在前', 'intakeDate', -1], ['等得最久的在前', '_asked', 1], ['接单价从高到低', 'price', -1], ['最近改动的在前', '_updated', -1]].filter(([, id]) => all.some((f) => f.id === id));
  return html`<div class="pad">${l.map((s, i) => html`<div class="row" key=${s.id}><span class="num dim" style="width:12px">${i + 1}</span><select class="in s" aria-label="按什么排" value=${s.id} onChange=${(e) => put(l.map((x, j) => (j === i ? { ...x, id: e.target.value } : x)))}>${all.filter((f) => f.id === s.id || free.includes(f)).map((f) => html`<option value=${f.id}>${f.name}</option>`)}</select>
      <button class="btn s" style="min-width:88px" title="点一下反过来" onClick=${() => put(l.map((x, j) => (j === i ? { ...x, dir: -x.dir } : x)))}>${dirName(s.id, s.dir, fields)}</button><button class="ib" title="去掉" onClick=${() => put(l.filter((x) => x !== s))}>${icon('x')}</button></div>`)}
      ${!l.length && html`<p class="dim small">手动顺序，拖行号调整</p>`}
      <button class="btn s ghost" style="justify-self:start" onClick=${() => put([...l, { id: free[0].id, dir: 1 }])}>${icon('plus')}${l.length ? '再加一个条件' : '选字段排序'}</button></div><hr />
    ${QUICK.map(([n, id, dir]) => html`<button class=${'mi' + (l.length === 1 && l[0].id === id && l[0].dir === dir ? ' on' : '')} onClick=${() => put([{ id, dir }])}>${n}</button>`)}<hr />
    <button class="mi" disabled=${!l.length} onClick=${() => put([])}>回到手动顺序</button>`;
}
/** 列设置：显示哪些列、靠左还是居中、行高 */
function ColMenu({ groups, all, pinned, cols, toggle, dense, setDense }) {
  useS(); const [, up] = useState(0), [h, setH] = useState(dense);
  const row = (f) => { const on = f.core || (shown[f.id] ?? f.table); return html`<div key=${f.id} class="alrow"><span class="grow clip"><${Check} on=${on} disabled=${f.core} onPick=${() => { toggle(f); up((n) => n + 1); }}>${f.name}</${Check}></span>${on && html`<${AlignPick} id=${f.id} />`}</div>`; };
  return html`<div class="alrow"><span class="grow">行高</span><${Seg} small value=${h} options=${[[32, '紧'], [38, '中'], [50, '松']]} onPick=${(x) => { setH(x); setDense(x); keep.set('dense', x); }} /></div>
    <div class="alrow all"><span class="grow">全部对齐</span><${AlignPick} id="*" /></div><hr />${pinned.map(row)}
    ${groups.map(([g, n]) => html`${groups.length > 1 ? html`<p class="dim small mh">${n}</p>` : ''}${all.filter((f) => f.group === g && !pinned.includes(f)).map(row)}`)}<hr />
    <div class="mi"><${Check} on=${keep.get('marks', true)} onPick=${(x) => { keep.set('marks', x); set({}); }}>标出今天改过的</${Check}></div>`;
}
/** 这一轮要检查的：正在看的类型里，所有进行中的订单 */
const roundOf = () => S.orders.filter((o) => o.status !== 'done' && (!view.cat || o.category === view.cat));
function CheckMenu() {
  useS();
  const l = roundOf(), left = l.filter((o) => !isChecked(o)), day = checkDay(), yest = R.ymd(new Date(Date.now() - 864e5)), n = l.length - left.length;
  const rest = async () => { if (await confirm('剩下的都记成检查过', `还没检查的 ${left.length} 单，「最近检查」都会改成${dayWord(day)}。改错了能撤销。`, '都记上')) tick(left); };
  return html`<div class="pad"><div class="row"><b class="grow">检查一轮</b><span class="num sub">已检查 ${n} / ${l.length}</span></div><div class="bar"><i style=${`width:${l.length ? n / l.length * 100 : 0}%`}></i></div>
      <div class="row"><span>记成</span><${Seg} small value=${day} options=${[[today(), '今天'], [yest, '昨天']]} onPick=${setCheckDay} /><input class="in s" type="date" aria-label="选别的日期" max=${today()} value=${day} onChange=${(e) => setCheckDay(e.target.value > today() ? '' : e.target.value)} /></div>
</div><hr />
    <div class="mi"><${Check} on=${view.left} onPick=${(x) => setView({ left: x, status: 'active' })}>只看还没检查的</${Check}></div>
    <button class="mi" disabled=${!left.length || !can('edit')} onClick=${() => { closePop(); rest(); }}>剩下 ${left.length} 单全记上…</button>
    <button class="mi" disabled=${!l.length || !can('edit')} onClick=${() => { closePop(); set({ page: 'check' }); }}>一单一单看</button>`;
}
function Views() {
  const [list, setList] = useState(keep.get('views', [])), [name, setName] = useState(''), save = (l) => { keep.set('views', l); setList(l); };
  const PRE = [['红色先处理', { sorts: [{ id: 'tags', dir: 1 }] }], ['最久没检查', { sorts: [{ id: 'checkedDate', dir: 1 }] }], ['还没结清', { status: 'all', filters: { settle: { in: ['未结算', '部分结算'] } } }], ['按学校看', { status: 'all', group: 'school' }]].filter(([n]) => n !== '还没结清' || can('money'));
  return html`${[...PRE.map(([n, v]) => ({ n, v })), ...list.map((x) => ({ ...x, mine: true }))].map((x) => html`<div class="row"><button class="mi grow" onClick=${() => { closePop(); setView({ ...EMPTY, ...x.v }); }}>${x.n}</button>${x.mine && html`<button class="ib" title="删除这个视图" onClick=${() => save(list.filter((y) => y.n !== x.n))}>${icon('x')}</button>`}</div>`)}<hr />
    <div class="pad"><span class="dim small">把现在的筛选、排序、分组存起来</span><div class="row"><input class="in s" placeholder="起个名字" value=${name} onInput=${(e) => setName(e.target.value)} /><button class="btn s" disabled=${!name.trim()} onClick=${() => { save([...list.filter((x) => x.n !== name.trim()), { n: name.trim(), v: { ...view, q: '' } }]); setName(''); }}>保存</button></div></div>`;
}
function Bulk({ ids, clear, exportX, full }) {
  const del = async () => {
    if (!await confirm('删除订单', `选中的 ${ids.length} 单连同文件夹一起放进回收站，随时能在「改动记录」里恢复。`, `删除 ${ids.length} 单`, true)) return;
    const b = newBatch(); for (const id of ids) await run(() => api('DELETE', '/orders/' + id, undefined, b));
    clear(); toast(`已把 ${ids.length} 单放进回收站`, backBtn(b));
  };
  return html`<div class="bulk"><span>选中 ${ids.length} 单</span><button class="btn s" disabled=${!full} onClick=${(e) => tagMenu(e.currentTarget, '', (t) => setTag(ids, t))}>${icon('tag')}打标签</button><button class="btn s" disabled=${!full} onClick=${() => tick(ids.map(orderOf))}>${dayWord(checkDay())}检查过</button><button class="btn s" disabled=${!full} onClick=${() => { patch(ids.map((id) => [id, { status: 'done' }])); clear(); }}>完结</button><button class="btn s" onClick=${exportX}>导出…</button><button class="btn s" disabled=${!can('remove')} onClick=${del}>删除</button><button class="ib" style="color:#fff" title="取消选择" onClick=${clear}>${icon('x')}</button></div>`;
}
