/* 改动记录：每一步改了什么、从什么改成什么，都能单独还原；删掉的在回收站。页面顶上有当天对账，一眼看出单子少没少 */
import { html, useState, useEffect, useRef, S, R, api, run, set, undo, can, blocked, confirm, icon, Seg, size, shortDate, today, desk, orderOf, load, toast, Locs } from './core.js';

const ICON = { edit: 'pen', move: 'sort', create: 'plus', import: 'plus', restore: 'undo', remove: 'trash', fileAdd: 'up', fileRemove: 'trash', fileRestore: 'undo', fileMove: 'doc', fileNote: 'doc', settings: 'gear' };
const KINDS = [['', '全部'], ['edit', '改内容'], ['move', '上下移动'], ['new', '新增'], ['gone', '删除'], ['file', '文件'], ['folder', '文件夹里改的']];
const hm = (ts) => new Date(ts).toTimeString().slice(0, 5), dayOf = (ts) => R.ymd(new Date(ts));
const dayName = (d) => { const n = R.dayDiff(d, today()); return n === 0 ? '今天' : n === 1 ? '昨天' : `${shortDate(d)} 周${'日一二三四五六'[new Date(d + 'T00:00').getDay()]}`; };
/** 「旧 → 新」里的箭头淡一点，两头看得清楚 */
export const What = ({ t }) => html`${t.split(' → ').map((x, i) => html`${i > 0 && html`<i class="arr">→</i>`}${x}`)}`;
const perm = (l) => (l.kind === 'settings' ? 'settings' : /^(create|remove|restore|fileAdd|fileRemove|fileRestore)$/.test(l.kind) ? 'remove' : 'edit');

/** 一条（或同一次操作的几条）的还原按钮 */
export function Back({ rows, done }) {
  const open = rows.filter((l) => l.can && !l.undone && !l.moot), by = rows.filter((l) => l.undone && l.by).map((l) => l.by);
  if (!open.length) return by.length && !rows.some((l) => l.moot) ? html`<button class="btn s ghost" title="这一步已经撤回了，点一下重新改成当时的样子" disabled=${!S.locked && !can('edit')} onClick=${async () => { if (blocked()) return; await undo({ ids: by }, '已改回'); done?.(); }}>再改回去</button>` : html`<span class="dim small">${rows.find((l) => l.moot)?.moot || (rows.some((l) => l.undone) ? '已撤回' : '')}</span>`;
  const made = open.every((l) => l.kind === 'create'), off = !S.locked && open.some((l) => !can(perm(l)));
  const go = async () => {
    if (blocked()) return;
    if (made && !await confirm('撤回登记', `${open.length > 1 ? `这 ${open.length} 单` : `「${open[0].title || R.orderName(open[0])}」`}连同文件夹一起放进回收站，之后还能恢复。`, '放进回收站', true)) return;
    await undo({ ids: open.map((l) => l.id) }); done?.();
  };
  return html`<button class="btn s" disabled=${off} onClick=${go}>${made || open[0].kind === 'fileAdd' ? '撤回' : open[0].kind === 'remove' || open[0].kind === 'fileRemove' ? '恢复' : '还原'}</button>`;
}

export function History() {
  const [tab, setTab] = useState('log'), [q, setQ] = useState(''), [kind, setKind] = useState(''), [d, setD] = useState(null), [bin, setBin] = useState(null), want = useRef(0);
  const pull = async (more) => {
    const n = ++want.current, p = new URLSearchParams({ q, kind, limit: '200', ...(more && { before: d.rows.at(-1).id }) }), r = await run(() => api('GET', '/history?' + p));
    if (r && n === want.current) setD(more ? { ...r, rows: [...d.rows, ...r.rows] } : r);
  };
  const pullBin = async () => { const r = await run(() => api('GET', '/trash')); if (r) setBin(r); };
  const again = () => { pull(); pullBin(); }, n = bin ? bin.orders.length + bin.files.length : 0;
  useEffect(() => { const t = setTimeout(again, 120); return () => clearTimeout(t); }, [q, kind, S.last]);
  return html`<div class="top"><h1>改动记录</h1><${Seg} value=${tab} options=${[['log', '改了什么'], ['bin', `回收站${n ? ' ' + n : ''}`]]} onPick=${setTab} /></div>
    <div class="page">${d && html`<${Day} d=${d.day} />`}
    ${tab === 'bin' ? html`<${Bin} bin=${bin} done=${again} />` : html`<div class="tools"><div class="find">${icon('search')}<input class="in" placeholder="搜编号、题目、昵称、改的内容…" value=${q} onInput=${(e) => setQ(e.target.value)} /></div><${Seg} value=${kind} options=${KINDS} onPick=${setKind} /></div>
      ${d && html`<${List} rows=${d.rows} done=${again} />`}
      ${d && !d.rows.length && html`<div class="empty"><h2>${q || kind ? '没有符合的记录' : '还没有改动'}</h2><p>${q || kind ? '换个词试试' : '改动都会记在这里'}</p></div>`}
      ${d?.more && html`<div class="row" style="justify-content:center;padding:14px"><button class="btn" onClick=${() => pull(true)}>看更早的</button></div>`}`}</div>`;
}
/** 对账：今天开始时的单数 + 新增 − 删除 = 现在 */
function Day({ d }) {
  const part = (n, name, sign, cls = '') => html`${sign && html`<i>${sign}</i>`}<div class=${cls}><b>${n}</b><span>${name}</span></div>`;
  return html`<section class="dayeq" aria-label="今天的单数对账">${part(d.start, '今天开始时')}${part(d.added, '今天新增', '+')}${d.back > 0 && part(d.back, '从回收站恢复', '+')}${part(d.gone, '今天删除', '−', d.gone ? 'danger' : '')}${part(d.total, '现在的订单', '=')}
    <p class="sub small">今天改了 ${d.edits} 处，移动 ${d.moves} 次，归档 ${d.files} 个文件。<br />改错了点「还原」</p></section>`;
}
/** 同一次操作的几条并成一组；对同一单连着几次上下移动也并成一组 */
function group(rows) {
  const out = [];
  for (const l of rows) {
    const g = out.at(-1), p = g?.at(-1);
    const run = p && l.kind === 'move' && p.kind === 'move' && l.orderId && l.orderId === p.orderId && !l.undone === !p.undone && !l.back && !p.back && new Date(p.ts) - new Date(l.ts) < 60000;
    if (p && dayOf(p.ts) === dayOf(l.ts) && ((l.batch && l.batch === p.batch) || run)) g.push(l); else out.push([l]);
  }
  return out;
}
function List({ rows, done }) {
  let day = '';
  return html`<div class="hist">${group(rows).map((g) => { const d = dayOf(g[0].ts), head = d !== day; day = d; return html`${head && html`<h3 key=${d}>${dayName(d)}</h3>`}<${Group} key=${g.at(-1).id} g=${g} done=${done} />`; })}</div>`;
}
function Group({ g, done }) {
  const [open, setOpen] = useState(false), l = g[0], ids = new Set(g.map((x) => x.orderId)), moves = g.length > 1 && g.every((x) => x.kind === 'move'), one = ids.size === 1;
  const texts = [...new Set(g.map((x) => x.what))], text = moves ? `连着移动了 ${g.length} 次，${l.what}` : g.length === 1 ? l.what : one ? texts.slice().reverse().join('；') : texts.length === 1 ? texts[0] : `${g.at(-1).what} 等`;
  return html`<div class=${'hr' + (g.every((x) => x.undone) ? ' off' : '')}><time class="num">${hm(l.ts)}</time><span class="ic">${icon(ICON[l.kind] || 'folder')}</span>
      ${one ? html`<${Who} l=${l} />` : html`<button class="who lnk" onClick=${() => setOpen(!open)}><b>${ids.size} 单</b><span class="dim small">${open ? '收起' : '逐单看'}</span></button>`}
      <div class="wt">${l.who && l.who !== S.me.name && html`<span class="dim">${l.who}：</span>`}<${What} t=${text} />${one && html`<${FileLocs} rows=${g} />`}</div><${Back} rows=${g} done=${done} /></div>
    ${open && g.map((x) => html`<div class=${'hr subl' + (x.undone ? ' off' : '')} key=${x.id}><span></span><span></span><${Who} l=${x} /><div class="wt"><${What} t=${x.what} /><${FileLocs} rows=${[x]} /></div><${Back} rows=${[x]} done=${done} /></div>`)}`;
}
const FileLocs = ({ rows }) => { const m = new Map(rows.filter((x) => x.file).map((x) => [x.file, x.fileName])), l = [...m.keys()].map((file) => ({ file })); return l.length > 0 && html`<${Locs} w=${l.length > 1 ? l : l[0]} name=${m.get(l[0].file)} />`; };
const Who = ({ l }) => (!l.orderId ? html`<span class="who dim">${l.kind === 'settings' ? '设置' : l.kind === 'move' ? '订单表' : ''}</span>`
  : html`<button class="who lnk" disabled=${l.gone} title=${l.gone ? '这一单在回收站里' : '打开这一单'} onClick=${() => orderOf(l.orderId) && set({ detail: l.orderId })}>${l.code && html`<b class="num">${l.code}</b>`}<span class="clip dim">${l.gone ? '在回收站' : [l.client, l.title || '未定题目'].filter(Boolean).join(' · ')}</span></button>`);

function Bin({ bin, done }) {
  if (!bin) return null;
  const back = async (url, name) => { if (blocked()) return; const r = await run(() => api('POST', url, {})); if (r) { await load(); toast(`已恢复 ${name}`); done(); } };
  const when = (x) => `${dayName(dayOf(x.at))} ${hm(x.at)} 删除`, off = !S.locked && !can('remove');
  if (!bin.orders.length && !bin.files.length) return html`<div class="empty"><h2>回收站是空的</h2><p>删掉的先放这里，随时能恢复</p></div>`;
  return html`<p class="sub small" style="margin:2px 0 12px">删掉的东西一直留着，不会自动清空。想腾地方，就去归档目录的「_回收站」文件夹里自己删。${desk && html` <button class="lnk2" onClick=${() => desk.openRoot()}>打开归档目录</button>`}</p>
    ${bin.orders.length > 0 && html`<div class="hist"><h3>订单</h3>${bin.orders.map((o) => html`<div class="hr bin" key=${o.id}><span class="ic">${icon('table')}</span><div class="who">${o.code && html`<b class="num">${o.code}</b>`}<span class="clip">${[o.client, o.title || '未定题目'].filter(Boolean).join(' · ')}</span></div><div class="wt dim">${o.category}，${o.files} 个文件，${when(o)}${!o.ok && '（文件夹已清走）'}${o.here && html`<${Locs} w=${{ order: o.id }} name=${R.orderName(o)} />`}</div><button class="btn s" disabled=${off} onClick=${() => back(`/orders/${o.id}/restore`, R.orderName(o))}>恢复</button></div>`)}</div>`}
    ${bin.files.length > 0 && html`<div class="hist"><h3>文件</h3>${bin.files.map((f) => html`<div class="hr bin" key=${f.id}><span class="ic">${icon('doc')}</span><div class="who"><span class="clip" title=${f.name}>${f.name}</span></div><div class="wt dim">${R.orderName(f)}${f.type && ` / ${f.type}`}，${size(f.size)}，${when(f)}${f.ok && html`<${Locs} w=${{ file: f.id }} name=${f.name} />`}</div>${f.ok ? html`<button class="btn s" disabled=${off} onClick=${() => back(`/files/${f.id}/restore`, f.name)}>恢复</button>` : html`<span class="dim small">已被清走</span>`}</div>`)}</div>`}`;
}
