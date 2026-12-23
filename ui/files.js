/* 点一个项目，像打开文件夹一样看它下面的文件：有哪些、多大、哪天的。双击用电脑上的程序打开 */
import { html, useState, useEffect, S, R, desk, api, run, pop, closePop, icon, can, orderOf, toast, patch, size, shortDate, Seg, Locs, copyIt } from './core.js';
import { dropProps, pickFiles, typesOf, hintsOf } from './upload.js';
import { openFile, fileMenu } from './detail.js';

/** 子文件夹（比如程序包）收成一行，不把里面的文件一个个摊开 */
export function packsOf(list) {
  const m = new Map();
  for (const f of list) if (f.subdir) { const n = f.subdir.split('/')[0], x = m.get(n) || { name: n, n: 0, size: 0, at: 0 }; x.n++; x.size += f.size; x.at = Math.max(x.at, f.mtime || 0); m.set(n, x); }
  return { packs: [...m.values()], files: list.filter((f) => !f.subdir) };
}
export const openDir = async (id, type, name) => { const r = await desk?.openDir(id, type, name); if (r !== undefined && r !== true) toast(r, { bad: true }); };
export const Pack = ({ o, type, p }) => html`<div class="fi" role="button" tabindex="0" title=${`${p.n} 个文件`} onDblClick=${() => openDir(o.id, type, p.name)} onKeyDown=${(e) => { if (e.key === 'Enter') { e.preventDefault(); openDir(o.id, type, p.name); } }}><i class="ft k-amber">${icon('folder')}</i><span class="clip">${p.name}</span><small class="num">${shortDate(R.ymd(new Date(p.at)))}</small><small class="num">${size(p.size)}</small><${Locs} w=${{ order: o.id, type, name: p.name }} name=${p.name} /></div>`;
export const filesOf = (o) => Object.values(o.files || {}).reduce((a, b) => a + b, 0);
const back = () => document.querySelector('.sheet')?.focus({ preventScroll: true });
/** at：点的那个小方块（或鼠标位置）；不给 type 就从第一个有文件的开始 */
const rectOf = (at) => (at.getBoundingClientRect ? at.getBoundingClientRect() : at); // 点的东西可能随后就不在了，先记住位置
export const openFolder = (at, id, type) => pop(at = rectOf(at), () => html`<${Folder} id=${id} type=${type} at=${at} />`, { w: 520, onClose: back });

const KIND = [[/\.(docx?|docm|wps|rtf)$/i, 'W', 'blue'], [/\.pdf$/i, 'PDF', 'red'], [/\.(pptx?|ppsx?|dps)$/i, 'P', 'orange'], [/\.(xlsx?|et|csv)$/i, 'X', 'green'], [/\.(png|jpe?g|gif|bmp|webp|tiff?|svg)$/i, '图', 'violet'], [/\.(zip|rar|7z)$/i, '压', 'amber']];
const kindOf = (n) => KIND.find(([re]) => re.test(n)) || [0, '文', 'gray'];
/** 一个项目只有三种情况。以前的「进行中」也算待做 */
export const ItemState = ({ o, t }) => html`<${Seg} small value=${{ todo: 'todo', doing: 'todo', done: 'done' }[o.items[t]] || 'none'} options=${[['none', '不需要'], ['todo', '待做'], ['done', '已完成']]} onPick=${(v) => can('edit') && patch([[o.id, { items: { [t]: v } }]])} />`;

/** 这一单要做什么：每样点一下就行，没有的自己加 */
export const openNeeds = (at, id) => pop(at = rectOf(at), () => html`<${Needs} id=${id} at=${at} />`, { w: 360, onClose: back });
function Needs({ id, at }) {
  const o = orderOf(id), [more, setMore] = useState('');
  if (!o) return null;
  const list = typesOf(o), hints = hintsOf(o, list), need = (l) => patch([[o.id, { items: Object.fromEntries(l.map((t) => [t, 'todo'])) }]]);
  const add = () => { const l = more.split(/[、,，\s]+/).map((x) => R.cleanName(x, 20)).filter(Boolean); if (l.length) need(l); setMore(''); };
  return html`<div class="needs"><header><b>要做什么</b>${R.allDone(o) && html`<span class="alld">${icon('check')}${R.ALL_DONE}</span>`}</header>
    ${list.map((t) => html`<div class="alrow" key=${t}><button class="nm grow" title="看文件" onClick=${() => openFolder(at, id, t)}>${icon('folder')}<span class="clip">${t}</span>${o.files[t] > 0 && html`<span class="num">${o.files[t]}</span>`}</button><${ItemState} o=${o} t=${t} /></div>`)}
    ${hints.length > 0 && html`<div class="row wrap pad hint"><span class="dim small">同校同专业</span>${hints.map((t) => html`<button class="chip none" key=${t} onClick=${() => need([t])}>${icon('plus')}${t}</button>`)}</div>`}
    <div class="pad"><input class="in s" placeholder="＋ 别的，回车加上" value=${more} onInput=${(e) => setMore(e.target.value)} onKeyDown=${(e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); add(); } }} /></div></div>`;
}

function Folder({ id, type, at }) {
  const o = orderOf(id), [files, setFiles] = useState(null), [cur, setCur] = useState(type), [on, setOn] = useState(0), [all, setAll] = useState(false);
  const pull = async () => { const r = await run(() => api('GET', `/orders/${id}/files`)); if (r) setFiles(r.files); };
  useEffect(() => { if (o) pull(); else closePop(); }, [o]);
  if (!o) return null;
  const has = Object.keys(o.files || {}).filter((t) => o.files[t]), t = cur ?? has[0] ?? R.GIVEN, edit = can('edit') && !S.locked;
  const { packs, files: list } = packsOf((files || []).filter((f) => f.type === t)), vs = R.versions(list), rest = [...has, ...(has.includes(R.GIVEN) ? [] : [R.GIVEN])].filter((x) => x !== t);
  list.sort(R.byVersion(vs));
  const show = all ? list : list.slice(0, 60), go = (x) => { setCur(x); setOn(0); setAll(false); };
  return html`<div class="fold" ...${edit && t ? dropProps(o, `松手：放进「${t}」`, t) : {}}>
    <header>${icon('folder')}<b class="clip">${t || (has.length ? '还没归类' : '这一单')}</b><span class="num dim">${list.length + packs.length || ''}</span><span class="grow"></span>
      <button class="btn s" disabled=${!edit} onClick=${() => { if (t) pickFiles(o, t); else { closePop(); pickFiles(o); } }}>${icon('up')}上传</button>${desk && html`<button class="btn s" title="在电脑里打开这个文件夹" onClick=${() => openDir(o.id, t)}>${icon('open')}打开文件夹</button>`}</header>
    ${t && !R.isRef(t) && html`<div class="fst"><${ItemState} o=${o} t=${t} /></div>`}
    <div class="fls">${packs.map((p) => html`<${Pack} key=${'p' + p.name} o=${o} type=${t} p=${p} />`)}${show.map((f) => { const [, k, c] = kindOf(f.name); return html`<div role="button" tabindex="0" key=${f.id} class=${'fi' + (f.id === on ? ' on' : '')} title=${f.name} draggable=${!!desk} onDragStart=${(e) => { e.preventDefault(); e.stopPropagation(); desk.dragFile(f.id); }}
        onClick=${() => setOn(f.id)} onDblClick=${() => openFile(f)} onKeyDown=${(e) => { if (e.key === 'Enter') { e.preventDefault(); openFile(f); } else if (desk && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') { e.preventDefault(); e.stopPropagation(); copyIt({ file: f.id }, f.name); } }} onContextMenu=${(e) => { e.preventDefault(); e.stopPropagation(); setOn(f.id); fileMenu({ left: e.clientX, right: e.clientX, top: e.clientY, bottom: e.clientY - 4 }, o, f, vs.get(f.id), () => openFolder(at, id, t)); }}>
        <i class=${'ft k-' + c}>${k}</i><span class="clip">${f.name}</span><small class="num">${shortDate(R.ymd(new Date(f.mtime || f.uploadedAt)))}</small><small class="num">${size(f.size)}</small><${Locs} w=${{ file: f.id }} name=${f.name} /></div>`; })}
      ${list.length > show.length && html`<button class="mi dim" onClick=${() => setAll(true)}>还有 ${list.length - show.length} 个，全部显示</button>`}
      ${files && !list.length && !packs.length && html`<p class="dim small">没有文件，拖进来就行</p>`}</div>
    ${rest.length > 0 && html`<hr /><div class="frest"><span class="dim small">其他文件</span>${rest.map((x) => html`<button class="mi" onClick=${() => go(x)}>${icon('folder')}<span class="grow clip">${x || '还没归类'}</span><span class="num dim">${o.files[x] || 0}</span></button>`)}</div>`}
    <div class="row ftip"><span class="dim small grow">${list.length > 0 ? '双击打开，右键更多' : ''}</span><button class="lnk2 small" onClick=${() => openNeeds(at, id)}>要做什么</button></div></div>`;
}
