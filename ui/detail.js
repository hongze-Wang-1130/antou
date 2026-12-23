/* 订单详情：右侧抽屉。所有信息、需求、文件、记录都在这里 */
import { html, useState, useEffect, S, R, desk, set, api, run, toast, copyInfo, patch, pop, closePop, closePops, modal, closeModal, confirm, Modal, Live, Seg, Check, icon, Tag, TagBtn, orderTagMenu, setAskTag, asksOf, askColor, tagOf, colorOf, can, fieldsOn, fieldPatch, orderOf, ago, checkDay, isChecked, dayWord, shortDate, size, yuan, keep, putOrder, today, lock, newBatch, backBtn, Locs, findIt, copyIt, findBtn } from './core.js';
import { Back, What } from './history.js';
import { dropProps, pickFiles, typesOf, placesOf } from './upload.js';
import { AskEditor } from './capture.js';
import { CatSelect } from './cats.js';
import { ItemState, openDir, openNeeds, packsOf, Pack } from './files.js';

export const openDetail = (id) => set({ detail: id });

export async function openFile(f) {
  if (desk) { const r = await desk.openFile(f.id); if (r !== true) toast(r, { bad: true }); return; }
  const inline = /\.(pdf|png|jpe?g|txt)$/i.test(f.name), a = document.createElement('a');
  a.href = `/api/files/${f.id}${inline ? '?inline=1' : ''}`;
  if (inline) a.target = '_blank'; else a.download = f.name;
  a.click();
}
export async function revealOrder(id) { const r = await desk.revealOrder(id); if (r !== true) toast(r, { bad: true }); }

export const doneAsk = async (o, a) => {
  const b = newBatch(), r = await run(() => api('PATCH', '/asks/' + a.id, { done: true }, b));
  if (r) { putOrder(r); toast(`完成：${a.type || a.what}`, backBtn(b)); }
};
export const askLabel = (a) => [a.type, a.what].filter(Boolean).join(' · ');

export async function removeOrder(o) {
  if (!await confirm('删除订单', `「${o.client ? o.client + ' · ' : ''}${o.title || R.orderName(o)}」连同文件夹一起放进回收站，随时能在「改动记录」里恢复。`, '删除', true)) return;
  const b = newBatch(), ok = await run(() => api('DELETE', '/orders/' + o.id, undefined, b));
  if (ok) { putOrder({ id: o.id, deleted: true }); toast(`已把 ${R.orderName(o)} 放进回收站`, backBtn(b)); }
}

let mod = 'files'; // 详情现在看哪一块，换一单也不变
export function Drawer() {
  const o = orderOf(S.detail);
  const [d, setD] = useState({ files: [], log: [] }), [add, setAdd] = useState(false), [, flip] = useState(0);
  const pull = async () => { if (!o) return; const r = await run(() => api('GET', `/orders/${o.id}/files`)); if (r) setD(r); };
  useEffect(() => { setAdd(false); setD({ files: [], log: [] }); }, [S.detail]);
  useEffect(() => { pull(); }, [S.detail, o]);
  useEffect(() => {
    const key = (e) => { if (e.key === 'Escape' && !S.pop && !S.modals.length && e.target.closest?.('.drawer') && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return e.target.blur(); // 先存下正在打的字，再按一次就收起来
      if (e.key === 'Escape' && !S.pop && !S.modals.length && !e.defaultPrevented && !/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) set({ detail: null }); };
    // 点抽屉外面就收回去。正在打的字先存下来；弹出菜单、提示条不算外面
    const away = (e) => { if (S.pop || S.modals.length || e.target.closest?.('.drawer,.pop,.veil,.toasts,.ups')) return; const a = document.activeElement; if (a?.closest?.('.drawer')) a.blur(); set({ detail: null }); };
    document.addEventListener('keydown', key); document.addEventListener('mousedown', away, true);
    return () => { document.removeEventListener('keydown', key); document.removeEventListener('mousedown', away, true); };
  }, []);
  if (!o) return null;
  const edit = can('edit'), save = (p) => p && patch([[o.id, p]]), tag = tagOf(o);
  const groups = R.GROUPS.map(([g, name]) => [g, name, fieldsOn().filter((f) => f.group === g && f.kind !== 'virtual' && !['title', 'category', 'code', 'client'].includes(f.id))]).filter(([, , l]) => l.length), refs = Object.keys(o.files || {}).filter((t) => R.isRef(t) && t !== R.GIVEN);
  const need = typesOf(o).filter((t) => (o.items[t] && o.items[t] !== 'none') || o.files[t]);
  const loose = d.files.filter((f) => !f.type), settle = R.settle(o);
  return html`<aside class=${'drawer ' + colorOf(o)} aria-label="订单详情">
    <header>
      <div class="row">${['code', 'client'].map((k) => { const f = fieldsOn().find((x) => x.id === k); return f && html`<span title=${f.name + (k === 'client' ? '：微信名、企微名、真名都行' : '') + (edit ? '，点一下就能改' : '')}><${Live} key=${k + o.id} cls=${'in hd h-' + k} value=${o[k]} disabled=${!edit} placeholder=${f.name} onSave=${(v) => save({ [k]: v })} /></span>`; })}${o.extra.group && html`<button class="ib" title=${`复制群名「${o.extra.group}」，到微信或企业微信里搜一下就能打开`} onClick=${() => { navigator.clipboard?.writeText(o.extra.group); toast('群名已复制，到微信里搜索就能打开这个群'); }}>${icon('chat')}</button>`}<span class="grow"></span>
        <button class=${tag ? 'tag k-' + tag.color : 'tag k-none off'} disabled=${!edit} onClick=${(e) => orderTagMenu(e.currentTarget, o.id)}>${tag ? tag.name : '打标签'}</button>${!tag && R.allDone(o) && html`<span class="alld">${icon('check')}${R.ALL_DONE}</span>`}
        <button class="ib" title=${'复制：' + (R.copyLine(o, R.copiesOf(S.settings)[0], S.settings.categories) || R.copyName(R.copiesOf(S.settings)[0], S.settings.fields))} onClick=${() => copyInfo([o])}>${icon('copy')}</button>
        ${desk && html`<button class="ib" title="打开文件夹" onClick=${() => revealOrder(o.id)}>${icon('folder')}</button>`}
        <button class="ib" title="更多" onClick=${(e) => pop(e.currentTarget, () => html`
          <button class="mi" disabled=${!edit} onClick=${() => { closePop(); patch([[o.id, { status: o.status === 'done' ? 'active' : 'done' }]]); }}>${icon('check')}${o.status === 'done' ? '重新打开订单' : '标为已完结'}</button>
          ${R.copiesOf(S.settings).map((c) => html`<button class="mi" onClick=${() => { closePop(); copyInfo([o], c); }}>${icon('copy')}复制 ${R.copyName(c, S.settings.fields)}</button>`)}
          <button class="mi" onClick=${() => { closePop(); navigator.clipboard?.writeText(o.folder.split('/').pop()); toast('已复制文件夹名'); }}>${icon('paste')}复制文件夹名</button><hr />
          <button class="mi danger" disabled=${!can('remove')} onClick=${() => { closePop(); removeOrder(o); }}>${icon('trash')}删除订单</button>`)}>${icon('more')}</button>
        <button class="ib" title="关闭（Esc）" onClick=${() => set({ detail: null })}>${icon('x')}</button></div>
      <${Live} key=${'t' + o.id} kind="long" rows=${2} value=${o.title} disabled=${!edit} placeholder="论文题目" onSave=${(v) => save({ title: v })} />
      <${Seg} value=${mod} options=${[['files', '文件'], ...groups.map(([g, n]) => [g, n]), ['log', '记录']]} onPick=${(x) => { mod = x; flip((n) => n + 1); }} />
    </header>
    <div class="body">${S.locked && html`<button class="lockn" onClick=${() => lock(false)}>${icon('lock')}<span class="grow">锁着，只能看不能改</span><b>解锁</b></button>`}
      ${mod === 'files' && html`<section><div class="row"><h2>学生要的</h2><span class="dim small">${isChecked(o) ? dayWord(checkDay()) + '检查过' : o.checkedDate ? ago(o.checkedDate) + '检查' : '没检查过'}</span><span class="grow"></span>
        ${edit && html`${!isChecked(o) && html`<button class="btn s ghost" onClick=${() => patch([[o.id, { checkedDate: checkDay() }]])}>${icon('check')}${dayWord(checkDay())}检查过</button>`}<button class="btn s" onClick=${() => setAdd(!add)}>${icon('plus')}记一条</button>`}</div>
        ${asksOf(o).map((a) => html`<${AskRow} key=${a.id} o=${o} a=${a} files=${d.files.filter((f) => a.type && f.type === a.type)} refresh=${pull} />`)}
        ${!o.asks.length && !add && html`<p class="dim small">没有要交的</p>`}
        ${add && html`<${AskAdd} o=${o} onDone=${() => setAdd(false)} />`}
      </section>
      <section><div class="row"><h2>文件</h2><span class="grow"></span>${edit && html`<button class="btn s" onClick=${(e) => openNeeds(e.currentTarget, o.id)}>${icon('plus')}要做什么</button>`}</div>
        ${loose.length > 0 && html`<${Slot} o=${o} type="" files=${loose} refresh=${pull} />`}
        ${need.map((t) => html`<${Slot} key=${t} o=${o} type=${t} files=${d.files.filter((f) => f.type === t)} refresh=${pull} />`)}
        ${[R.GIVEN, ...refs].map((t) => html`<${Slot} key=${t} o=${o} type=${t} files=${d.files.filter((f) => f.type === t)} refresh=${pull} />`)}
      </section>`}
      ${groups.filter(([g]) => g === mod).map(([, name, list]) => html`<section key=${name}><div class="row">${name === '结算' && settle.key && html`<span class=${'tag k-' + { paid: 'green', part: 'amber', none: 'gray' }[settle.key]}>${settle.name}</span>${settle.key !== 'paid' && edit && html`<button class="btn s ghost" onClick=${() => patch([[o.id, { extra: { paid: o.extra.price } }]])}>已结清</button>`}`}</div>
        <div class="fgrid">${name === '论文内容' && html`<label class="field"><span>专业类型</span><${CatSelect} value=${o.category} disabled=${!edit} onPick=${(v) => save({ category: v })} /></label>`}
        ${list.map((f) => html`<${FieldInput} key=${o.id + f.id} o=${o} f=${f} disabled=${!edit} />`)}</div></section>`)}
      ${mod === 'log' && html`<section><div class="log">${d.log.slice(0, 60).map((l) => html`<div key=${l.id} class=${l.undone ? 'off' : ''}><time>${shortDate(R.ymd(new Date(l.ts)))} ${new Date(l.ts).toTimeString().slice(0, 5)}</time><span>${l.who && l.who !== S.me.name && html`<b>${l.who}</b> `}<${What} t=${l.what} />${l.file && html`<${Locs} w=${{ file: l.file }} name=${l.fileName} />`}</span>${l.kind !== 'create' && html`<${Back} rows=${[l]} done=${pull} />`}</div>`)}</div></section>`}
    </div></aside>`;
}
export function FieldInput({ o, f, disabled, onSave }) {
  const v = R.valueOf(o, f.id), save = onSave || ((p) => p && patch([[o.id, p]]));
  if (f.kind === 'check') return html`<label class="field"><span>${f.name}</span><${Check} on=${!!v} disabled=${disabled} onPick=${(x) => save(fieldPatch(f, x || null))}>是</${Check}></label>`;
  return html`<label class=${'field' + (f.kind === 'long' ? ' wide' : '')}><span>${f.name}</span><${Live} kind=${f.kind} blank=${R.blankName(f)} options=${f.options} value=${v} disabled=${disabled} placeholder=${f.ph || (f.id === 'client' ? '微信名、企微名、真名' : undefined)} onSave=${(x) => save(fieldPatch(f, x))} /></label>`;
}
function AskRow({ o, a, files, refresh }) {
  const last = newest(files, R.versions(files));
  const edit = can('edit'), [full, setFull] = useState(false);
  return html`<div class=${'ask ' + askColor(a)} style="position:relative;flex-wrap:wrap" ...${a.type ? dropProps(o, `松手：归到「${a.type}」并勾掉`, a.type) : {}}><${TagBtn} id=${a.tag} disabled=${!edit} onPick=${(t) => setAskTag(o, a, t)} /><b>${askLabel(a)}</b><span class="said">${a.said ? a.said + ' · ' : ''}${ago(a.at)}记的</span>${a.src && html`<button class="said lnk" onClick=${() => setFull(!full)}>${full ? '收起原文' : '看原文'}</button>`}
    ${edit && html`<span class="grow"></span>${last && html`<button class="btn s" title="把最新一版复制成今天的日期，打开来改" onClick=${() => nextVersion(last, refresh)}>${icon('plus')}改新一版</button>`}${a.type && html`<button class="btn s ghost" onClick=${() => pickFiles(o, a.type)}>${icon('up')}交文件</button>`}<button class="ok" title="已经给了，勾掉" onClick=${() => doneAsk(o, a)}>${icon('check')}</button>
    <button class="ok" style="margin:0" title="取消这条" onClick=${async () => { const b = newBatch(), r = await run(() => api('PATCH', '/asks/' + a.id, { remove: true }, b)); if (r) { putOrder(r); toast(`取消了：${a.type || a.what}`, backBtn(b)); } }}>${icon('x')}</button>`}${full && html`<div class="src">${a.src}</div>`}</div>`;
}
function AskAdd({ o, onDone }) {
  const [asks, setAsks] = useState([{ type: '', what: '', said: '', tag: '' }]);
  const go = async () => { const r = await run(() => api('POST', `/orders/${o.id}/asks`, { asks })); if (r) { putOrder(r); onDone(); } };
  return html`<div class="msg k-none"><${AskEditor} asks=${asks} types=${typesOf(o)} onChange=${setAsks} />
    <div class="row wrap"><span class="grow"></span><button class="btn s" onClick=${onDone}>取消</button><button class="btn s main" onClick=${go}>记下</button></div></div>`;
}

/** 改新一版：旧版留着，新版按今天的日期命名，直接打开来改 */
export async function nextVersion(f, refresh) {
  const n = await run(() => api('POST', `/files/${f.id}/next`, {}));
  if (!n) return;
  refresh(); toast(n.redo ? `新的一版：${n.name}。「${n.type}」先放回「准备完成」，改好了点一下圆圈` : `新的一版：${n.name}。改完直接保存，旧版还在`, findBtn(n.id));
  if (desk) openFile(n);
}
const newest = (files, vs) => files.filter((f) => vs.has(f.id)).sort((a, b) => vs.get(b.id) - vs.get(a.id))[0];

function Slot({ o, type, files, refresh }) {
  const edit = can('edit'), [all, setAll] = useState(false), ref = R.isRef(type);
  const { packs, files: flat } = packsOf(files); files = flat;
  const vs = type && !ref ? R.versions(files) : new Map(), last = newest(files, vs);
  files = files.slice().sort(R.byVersion(vs)); const more = files.length - vs.size, src = files.filter((f) => R.isSource(type, f.name)).length;
  const show = all ? files : files.slice(0, 4);
  return html`<div class="slot" ...${edit && type ? dropProps(o, `松手：归到「${type}」`, type) : {}}>
    <header><b class="clip">${type || '还没归类'}</b>${vs.size > 0 ? html`<span class="dim small">共 ${vs.size} 版${more > 0 ? `，${src === more ? '原文' : '另有'} ${more} 个` : ''}</span>` : files.length > 0 && html`<span class="num dim">${files.length}</span>`}<span class="grow"></span>
      ${edit && last && !ref && html`<button class="btn s" title="把最新一版复制成今天的日期，打开来改，旧版留着" onClick=${() => nextVersion(last, refresh)}>${icon('plus')}改新一版</button>`}
      ${type && !ref && html`<${ItemState} o=${o} t=${type} />`}
      ${desk && type && html`<button class="ib" title="打开这个文件夹" onClick=${() => openDir(o.id, type)}>${icon('folder')}</button>`}${edit && type && html`<button class="ib" title="选择文件上传" onClick=${() => pickFiles(o, type)}>${icon('up')}</button>`}</header>
    ${packs.map((p) => html`<${Pack} key=${'p' + p.name} o=${o} type=${type} p=${p} />`)}${show.map((f) => html`<${FileRow} key=${f.id} o=${o} f=${f} refresh=${refresh} v=${vs.get(f.id)} last=${f === last} />`)}
    ${files.length > 4 && html`<button class="mi dim" onClick=${() => setAll(!all)}>${all ? '收起' : `还有${more ? '' : '更早的'} ${files.length - 4} 个`}</button>`}</div>`;
}
/** 一个文件能做的事：详情和表格里的文件夹共用 */
export function fileMenu(at, o, f, v, refresh) {
  const edit = can('edit');
  const move = async (b) => { closePop(); const r = await run(() => api('PATCH', '/files/' + f.id, b)); if (r) refresh(); };
  const del = async () => { closePop(); const b = newBatch(); if (await run(() => api('DELETE', '/files/' + f.id, undefined, b))) { refresh(); toast(`已把 ${f.name} 放进回收站`, backBtn(b)); } };
  pop(at, () => html`
    <button class="mi" onClick=${() => { closePop(); openFile(f); }}>${icon('open')}打开</button>
    ${desk && html`<button class="mi" onClick=${() => { closePop(); copyIt({ file: f.id }, f.name); }}>${icon('copy')}复制<span class="r">Ctrl+C</span></button><button class="mi" onClick=${() => { closePop(); findIt({ file: f.id }); }}>${icon('folder')}在文件夹里找到它</button>`}
    ${(v || (f.type && !R.isRef(f.type) && /\.(docx?|wps|xlsx?|et|pptx?|dps)$/i.test(f.name))) && html`<button class="mi" disabled=${!edit} onClick=${() => { closePop(); nextVersion(f, refresh); }}>${icon('plus')}${v ? '从这一版改新的' : '复制一份来改'}</button>`}
    <button class="mi" disabled=${!edit} onClick=${() => { closePops(); modal(() => html`<${Note} f=${f} onDone=${(n) => { closeModal(); if (n !== undefined) move({ note: n }); }} />`); }}>${icon('msg')}${f.note ? '改说明' : '写说明'}</button>
    <a class="mi" style="color:inherit;text-decoration:none" href=${'/api/files/' + f.id} download=${f.name} onClick=${closePop}>${icon('save')}另存一份</a>
    <button class="mi" disabled=${!edit} onClick=${() => { closePops(); modal(() => html`<${Rename} f=${f} onDone=${(n) => { closeModal(); if (n) move({ name: n }); }} />`); }}>${icon('paste')}改名</button>
    <hr /><div class="pad dim small" style="padding-bottom:0">移到</div>${placesOf(o).filter((t) => t !== f.type).map((t) => html`<button class="mi" disabled=${!edit} onClick=${() => move({ type: t, subdir: '' })}>${t}</button>`)}
    <hr /><button class="mi danger" disabled=${!can('remove')} onClick=${del}>${icon('trash')}删除</button>`, { over: true });
}
function FileRow({ o, f, refresh, v, last }) {
  const gone = S.issues.find((i) => i.kind === 'file' && i.fileId === f.id), edit = can('edit');
  const move = async (b) => { const r = await run(() => api('PATCH', '/files/' + f.id, b)); if (r) refresh(); };
  // 直接改了旧日期的文件：提醒一下，一键把文件名日期改成修改那天
  const day = R.ymd(new Date(f.mtime)), md = day.slice(5).replace('-', ''), stale = v && R.nameDay(f.name) && R.dayDiff(R.dayOf(f), day) > 0 && R.dayDiff(R.ymd(new Date(f.uploadedAt)), day) > 0;
  const guess = !f.type && R.guessType(f.name, typesOf(o));
  return html`<div class=${'f' + (gone ? ' gone' : '') + (v && !last ? ' older' : '')} draggable=${!!desk && !gone} title=${desk ? '可以直接拖到微信、企业微信里发出去' : ''} onDragStart=${(e) => { e.preventDefault(); e.stopPropagation(); desk.dragFile(f.id); }}>
    <div class="nm">${v && html`<span class=${'ver' + (last ? ' on' : '')}>第 ${v} 版</span>`}${!v && R.isSource(f.type, f.name) && html`<span class="ver">原文</span>`}<button class="clip" title=${f.original && f.original !== f.name ? `原名：${f.original}` : f.name} onClick=${() => openFile(f)}>${f.subdir ? f.subdir + '/' : ''}${f.name}</button></div>
    ${gone ? html`<span class="row"><span class="danger small">被直接从文件夹删了</span>${gone.canRestore && html`<button class="btn s" onClick=${async () => { await run(() => api('POST', `/files/${f.id}/recover`, {})); refresh(); }}>恢复</button>`}</span>`
    : guess ? html`<button class="btn s" onClick=${() => move({ type: guess })}>归到「${guess}」</button>`
    : html`<span class="dim small num">${size(f.size)}　${shortDate(R.ymd(new Date(f.uploadedAt)))}　${f.uploadedBy}</span>`}
    ${!gone && html`<${Locs} w=${{ file: f.id }} name=${f.name} />`}<button class="ib" title="更多" onClick=${(e) => fileMenu(e.currentTarget, o, f, v, refresh)}>${icon('more')}</button>
    ${(f.note || stale) && html`<div class="nt">${f.note && html`<span class="clip" title=${f.note}>改动：${f.note}</span>`}${stale && html`<span>${shortDate(day)} 又改过</span>${edit && html`<button class="lnk" onClick=${() => move({ name: md + f.name.slice(4) })}>文件名改成 ${md}</button>`}`}</div>`}</div>`;
}
function Note({ f, onDone }) {
  const [v, setV] = useState(f.note);
  return html`<${Modal} title="这一版改了什么" w=${520} onClose=${() => onDone()} foot=${html`<button class="btn" onClick=${() => onDone()}>取消</button><button class="btn main" onClick=${() => onDone(v.trim())}>保存</button>`}><textarea class="in" rows="3" value=${v} placeholder="比如：按老师意见改了第二章，补了参考文献" onInput=${(e) => setV(e.target.value)} ref=${(i) => i && !i.dataset.f && (i.dataset.f = 1, i.focus())}></textarea></${Modal}>`;
}
function Rename({ f, onDone }) {
  const [base, ext] = R.splitExt(f.name), [v, setV] = useState(base);
  return html`<${Modal} title="改文件名" w=${520} onClose=${() => onDone()} foot=${html`<button class="btn" onClick=${() => onDone()}>取消</button><button class="btn main" onClick=${() => onDone(v.trim() + ext)}>改名</button>`}>
    <div class="row"><input class="in" value=${v} onInput=${(e) => setV(e.target.value)} onKeyDown=${(e) => e.key === 'Enter' && onDone(v.trim() + ext)} ref=${(i) => i && !i.dataset.f && (i.dataset.f = 1, i.focus(), i.select())} /><span class="dim">${ext}</span></div></${Modal}>`;
}
