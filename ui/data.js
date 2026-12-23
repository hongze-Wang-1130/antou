/* 数据：按任意维度统计单量和金额；大屏模式全屏展示，数据实时更新 */
import { html, useState, useEffect, useMemo, useRef, S, R, keep, icon, Seg, can, fieldsOn, tagOf, yuan, today, set } from './core.js';
import { textOf, showOnly } from './grid.js';

const RANGES = [['all', '全部时间'], ['month', '本月'], ['last', '上月'], ['year', '今年'], ['custom', '自选']];
function rangeOf(k, c) {
  const t = today(), y = +t.slice(0, 4), m = +t.slice(5, 7);
  if (k === 'month') return [t.slice(0, 8) + '01', ''];
  if (k === 'last') return [R.ymd(new Date(y, m - 2, 1)), R.ymd(new Date(y, m - 1, 0))];
  if (k === 'year') return [y + '-01-01', ''];
  return k === 'custom' ? [c.from || '', c.to || ''] : ['', ''];
}
const sum = (l, id) => l.reduce((s, o) => s + (o.extra[id] || 0), 0);
const owed = (l) => l.reduce((s, o) => s + Math.max(0, (o.extra.price || 0) - (o.extra.paid || 0)), 0);
const wan = (n) => (n >= 100000 ? (n / 10000).toFixed(1) + ' 万' : yuan(Math.round(n)));

/** 可以用来分组统计的字段 */
const dimsOf = () => { const on = fieldsOn(), first = ['school', 'platform', 'category', 'major', 'degree', 'sales', 'tags', 'settle']; return [...first.map((id) => on.find((f) => f.id === id)).filter(Boolean), ...on.filter((f) => !first.includes(f.id) && (f.kind === 'select' || f.kind === 'check' || (!f.builtin && f.kind === 'text')))]; };
function groupBy(list, f) {
  const m = new Map();
  for (const o of list) { const k = textOf(o, f); if (!m.has(k)) m.set(k, []); m.get(k).push(o); }
  return [...m].map(([k, l]) => ({ k, name: k || R.blankName(f) || '没填', l, n: l.length, price: sum(l, 'price'), paid: sum(l, 'paid'), owed: owed(l), avg: (() => { const p = l.filter((o) => o.extra.price); return p.length ? sum(p, 'price') / p.length : 0; })() }));
}

export function Data({ wall }) {
  const [range, setRange] = useState(keep.get('range', 'all')), [c, setC] = useState({}), [status, setStatus] = useState('all'), [metric, setMetric] = useState('n');
  const money = can('money'), [from, to] = rangeOf(range, c), m = money ? metric : 'n';
  const list = useMemo(() => S.orders.filter((o) => (status === 'all' || o.status === status) && (!from || o.intakeDate >= from) && (!to || o.intakeDate <= to)), [S.orders, status, from, to]);
  const noPrice = list.filter((o) => !o.extra.price).length, priced = list.length - noPrice, price = sum(list, 'price');
  const jump = (f, k) => { if (wall) return; showOnly({ status, filters: { [f.id]: { in: [k] }, ...((from || to) && f.id !== 'intakeDate' && { intakeDate: { from, to } }) } }); };
  const dims = dimsOf(), dim = (id) => dims.find((f) => f.id === id);
  const body = html`<div class="kpis">${[['订单', list.length, '单', `进行中 ${list.filter((o) => o.status !== 'done').length}，已完结 ${list.filter((o) => o.status === 'done').length}`], ...(money ? [['接单价合计', wan(price), '元', noPrice ? `有 ${noPrice} 单没填价格，没算进来` : '每单都填了价格'], ['已收', wan(sum(list, 'paid')), '元', price ? `占 ${Math.round(sum(list, 'paid') / price * 100)}%` : ''], ['未收', wan(owed(list)), '元', `${list.filter((o) => ['none', 'part'].includes(R.settle(o).key)).length} 单还没结清`], ['平均每单', priced ? yuan(Math.round(price / priced)) : '–', '元', `按填了价格的 ${priced} 单算`]] : []), ['学校', new Set(list.map((o) => o.extra.school).filter(Boolean)).size, '所', '']].map(([l, v, u, x]) => html`<div class="kpi"><div class="l">${l}</div><div class="v">${v} <span class="l">${u}</span></div><div class="x">${x || ' '}</div></div>`)}</div>
    <div class="panels">
      <div class="panel w8"><header><h2>每月${m === 'n' ? '接单量' : '接单价合计'}</h2><span class="grow"></span>${money && html`<${Seg} small value=${metric} options=${[['n', '单量'], ['price', '金额']]} onPick=${setMetric} />`}</header><${Months} list=${list} m=${m} money=${money} h=${wall ? 280 : 216} onPick=${wall ? null : (k) => showOnly({ status, filters: { intakeDate: { from: k + '-01', to: R.ymd(new Date(+k.slice(0, 4), +k.slice(5), 0)) } } })} /></div>
      <${Bars} cls="w4" title="现在的轻重缓急" rows=${[...S.settings.tags.map((t) => ({ name: t.name, n: S.orders.filter((o) => o.status !== 'done' && tagOf(o)?.id === t.id).length, color: t.color, k: t.name })), { name: '没标', n: S.orders.filter((o) => o.status !== 'done' && !tagOf(o)).length, color: 'gray', k: '' }]} note="只看进行中的，不受时间筛选影响" onPick=${wall ? null : (r) => showOnly({ filters: { tags: { in: [r.k] } } })} />
      ${!wall && html`<${Rank} list=${list} dims=${dims} money=${money} jump=${jump} />`}
      ${['school', 'platform', 'category', 'degree', 'sales'].map(dim).filter(Boolean).filter((f) => wall || f.id !== 'school').map((f) => html`<${Dim} key=${f.id} f=${f} list=${list} m=${m} top=${wall ? 8 : 6} cls="w4" jump=${wall ? null : jump} />`)}
      <${Items} list=${list} cls="w4" /></div>`;
  if (wall) return html`<div class="wall"><div class="row" style="margin-bottom:16px"><h1 style="font-size:26px">订单数据</h1><span class="sub">${RANGES.find(([k]) => k === range)[1]}</span><span class="grow"></span><${Clock} /><button class="btn" onClick=${() => { document.exitFullscreen?.().catch(() => {}); set({ wall: false }); }}>退出大屏</button></div>${body}</div>`;
  return html`<div class="top"><h1>数据</h1><${Seg} value=${range} options=${RANGES} onPick=${(k) => { setRange(k); keep.set('range', k === 'custom' ? 'all' : k); }} />${range === 'custom' && html`<input class="in s" style="width:140px" type="date" aria-label="从" value=${c.from || ''} onChange=${(e) => setC({ ...c, from: e.target.value })} /><input class="in s" style="width:140px" type="date" aria-label="到" value=${c.to || ''} onChange=${(e) => setC({ ...c, to: e.target.value })} />`}<${Seg} value=${status} options=${[['all', '全部'], ['active', '进行中'], ['done', '已完结']]} onPick=${setStatus} /><span class="grow"></span><button class="btn" onClick=${() => { set({ wall: true }); document.documentElement.requestFullscreen?.().catch(() => {}); }}>${icon('wide')}大屏展示</button></div>
    <div class="page">${body}</div>`;
}
function Clock() { const [t, setT] = useState(new Date()); useEffect(() => { const i = setInterval(() => setT(new Date()), 1000); return () => clearInterval(i); }, []); return html`<span class="num" style="font-size:22px">${R.ymd(t)} ${t.toTimeString().slice(0, 5)}</span>`; }

/** 横条排行：同一组数据只用一个颜色，长度就是大小 */
function Bars({ title, rows, cls, note, onPick, fmt = (n) => n, extra }) {
  const max = Math.max(1, ...rows.map((r) => r.n));
  return html`<div class=${'panel ' + cls}><header><h2>${title}</h2>${extra}</header>${rows.length ? html`<div>${rows.map((r) => { const inner = html`<span class="clip" title=${r.name}>${r.name}</span><span class="trk"><i class=${r.color ? 'k-' + r.color : ''} style=${`width:${r.n ? Math.max(1, r.n / max * 100) : 0}%;${r.n ? '' : 'min-width:0;'}${r.color ? 'background:var(--c)' : ''}`}></i></span><span class="v">${fmt(r.n)}</span>`; return onPick && r.k !== undefined ? html`<button class="hb" title=${r.tip || `看「${r.name}」的订单`} onClick=${() => onPick(r)}>${inner}</button>` : html`<div class="hb" title=${r.tip || ''}>${inner}</div>`; })}</div>` : html`<p class="dim small">还没有数据</p>`}${note && html`<p class="dim small">${note}</p>`}</div>`;
}
function Dim({ f, list, m, top, cls, jump }) {
  const g = groupBy(list, f).sort((a, b) => (a.k === '') - (b.k === '') || b[m] - a[m]), filled = g.filter((x) => x.k), rest = filled.slice(top), blank = g.find((x) => !x.k);
  const rows = filled.slice(0, top).map((x) => ({ name: x.name, k: x.k, n: x[m], tip: `${x.n} 单${can('money') ? `，接单价 ${yuan(x.price)}，未收 ${yuan(x.owed)}` : ''}` }));
  if (rest.length) rows.push({ name: `其他 ${rest.length} 个`, n: rest.reduce((s, x) => s + x[m], 0) });
  return html`<${Bars} cls=${cls} title=${`按${f.name}`} rows=${rows} fmt=${m === 'n' ? (n) => n : wan} note=${blank ? `另有 ${blank.n} 单没填${f.name}` : ''} onPick=${jump && ((r) => jump(f, r.k))} />`;
}
function Items({ list, cls }) {
  const m = new Map();
  for (const o of list) for (const [t, s] of Object.entries(o.items)) if (s !== 'none') { const x = m.get(t) || { d: 0, n: 0 }; x.n++; if (s === 'done') x.d++; m.set(t, x); }
  const rows = [...m].sort((a, b) => b[1].n - a[1].n).slice(0, 9);
  return html`<div class=${'panel ' + cls}><header><h2>各项目完成情况</h2></header>${rows.length ? html`<div>${rows.map(([t, x]) => html`<div class="hb" title=${`${x.n} 单需要，${x.d} 单已完成`}><span class="clip">${t}</span><span class="trk full"><i style=${`width:${x.d / x.n * 100}%;${x.d ? '' : 'min-width:0'}`}></i></span><span class="v">${x.d}/${x.n}</span></div>`)}</div>` : html`<p class="dim small">还没有数据</p>`}</div>`;
}

/** 每月柱状图 */
function Months({ list, m, money, h, onPick }) {
  const ref = useRef(), [w, setW] = useState(640), [tip, setTip] = useState(null);
  useEffect(() => { const ob = new ResizeObserver(([e]) => setW(Math.max(260, e.contentRect.width))); ob.observe(ref.current); return () => ob.disconnect(); }, []);
  const by = new Map(); for (const o of list) if (o.intakeDate) { const k = o.intakeDate.slice(0, 7); if (!by.has(k)) by.set(k, []); by.get(k).push(o); }
  const ks = [...by.keys()].sort(); if (!ks.length) return html`<div ref=${ref} class="empty"><p>这段时间没有订单</p></div>`;
  const months = []; let [y, mo] = ks[0].split('-').map(Number); const end = ks.at(-1);
  for (;;) { const k = `${y}-${String(mo).padStart(2, '0')}`; months.push(k); if (k >= end) break; if (++mo > 12) { mo = 1; y++; } }
  const data = months.slice(-24).map((k) => { const l = by.get(k) || []; return { k, n: l.length, price: sum(l, 'price') }; });
  const max = Math.max(1, ...data.map((d) => d[m])), raw = max / 4, p10 = 10 ** Math.floor(Math.log10(raw)), tick = Math.max(m === 'n' ? 1 : 10, [1, 2, 5, 10].map((x) => x * p10).find((x) => x >= raw)), top = Math.ceil(max / tick) * tick;
  const L = 48, B = 24, T = 20, ph = h - B - T, band = (w - L - 6) / data.length, bw = Math.min(24, Math.max(4, band * .6)), Y = (v) => T + ph - v / top * ph, every = Math.ceil(44 / band);
  const best = data.reduce((a, b) => (b[m] > a[m] ? b : a));
  return html`<div class="chart" ref=${ref}><svg viewBox=${`0 0 ${w} ${h}`} height=${h} role="img" aria-label="每月统计柱状图">
    ${Array.from({ length: Math.round(top / tick) + 1 }, (_, i) => i * tick).map((t) => html`<line class="gl" x1=${L} x2=${w} y1=${Y(t)} y2=${Y(t)} /><text x=${L - 8} y=${Y(t) + 4} text-anchor="end">${t >= 10000 ? t / 10000 + '万' : t.toLocaleString()}</text>`)}
    ${data.map((d, i) => { const x = L + band * i + (band - bw) / 2, yy = Y(d[m]), hh = T + ph - yy, r = Math.min(4, hh, bw / 2); return html`<g class="m" style=${onPick ? 'cursor:pointer' : ''} onMouseEnter=${() => setTip({ d, x: x + bw / 2, y: yy })} onMouseLeave=${() => setTip(null)} onClick=${() => onPick && d.n && onPick(d.k)}><rect x=${L + band * i} y=${T} width=${band} height=${ph + B} fill="transparent" />
      ${d[m] > 0 && html`<path class="b" d=${`M${x} ${T + ph}V${yy + r}Q${x} ${yy} ${x + r} ${yy}H${x + bw - r}Q${x + bw} ${yy} ${x + bw} ${yy + r}V${T + ph}Z`} />`}${d[m] > 0 && (d === best || i === data.length - 1) && html`<text class="v" x=${x + bw / 2} y=${yy - 6} text-anchor="middle">${m === 'n' ? d.n : wan(d.price)}</text>`}
      ${(data.length - 1 - i) % every === 0 && html`<text x=${L + band * (i + .5)} y=${h - 6} text-anchor="middle">${d.k.endsWith('-01') || i === 0 ? d.k.slice(2).replace('-', '.') : +d.k.slice(5) + '月'}</text>`}</g>`; })}</svg>
    ${tip && html`<div class="tip" style=${`left:${Math.min(w - 80, Math.max(80, tip.x))}px;top:${tip.y - 8}px`}>${tip.d.k.replace('-', ' 年 ')} 月　${tip.d.n} 单${money ? `　${yuan(tip.d.price)} 元` : ''}</div>`}</div>`;
}

/** 统计表：选一个维度，所有指标一次看全，点表头换排序，点行看订单 */
function Rank({ list, dims, money, jump }) {
  const [id, setId] = useState(keep.get('dim', 'school')), [by, setBy] = useState('n'), [all, setAll] = useState(false);
  const f = dims.find((x) => x.id === id) || dims[0]; if (!f) return null;
  const rows = groupBy(list, f).sort((a, b) => b[by] - a[by] || b.n - a.n), max = Math.max(1, ...rows.map((r) => r[by])), show = all ? rows : rows.slice(0, 12);
  const H = [['n', '单量'], ...(money ? [['price', '接单价合计'], ['paid', '已收'], ['owed', '未收'], ['avg', '平均每单']] : [])];
  return html`<div class="panel w12"><header><h2>分类统计</h2><${Seg} small value=${f.id} options=${dims.map((d) => [d.id, d.name])} onPick=${(x) => { setId(x); setAll(false); keep.set('dim', x); }} /></header>
    <div class="scroll"><table class="tbl"><thead><tr><th style="width:24%">${f.name}</th><th style="width:26%">${H.find(([k]) => k === by)[1]}</th>${H.map(([k, n]) => html`<th class="r"><button onClick=${() => setBy(k)}>${n}${by === k ? ' ▼' : ''}</button></th>`)}<th class="r">占比</th></tr></thead>
      <tbody>${show.map((r) => html`<tr class="go" key=${r.k} title="看这些订单" onClick=${() => jump(f, r.k)}><td class="clip" style="max-width:260px">${r.k || R.blankName(f) ? r.name : html`<span class="dim">没填</span>`}</td><td><div class="hb" style="display:block;padding:0"><div class="trk"><i style=${`width:${r[by] / max * 100}%;${r[by] ? '' : 'min-width:0'}`}></i></div></div></td>${H.map(([k]) => html`<td class="r">${k === 'n' ? r.n : yuan(Math.round(r[k]))}</td>`)}<td class="r sub">${list.length ? Math.round(r.n / list.length * 100) : 0}%</td></tr>`)}
      ${rows.length > 1 && html`<tr><td><b>合计</b></td><td></td><td class="r"><b>${list.length}</b></td>${money && html`<td class="r"><b>${yuan(sum(list, 'price'))}</b></td><td class="r"><b>${yuan(sum(list, 'paid'))}</b></td><td class="r"><b>${yuan(owed(list))}</b></td><td></td>`}<td></td></tr>`}</tbody></table></div>
    ${rows.length > 12 && html`<button class="btn s ghost" style="justify-self:start" onClick=${() => setAll(!all)}>${all ? '只看前 12 个' : `全部 ${rows.length} 个`}</button>`}</div>`;
}
