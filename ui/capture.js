/* 录入：贴聊天截图（自动识别）、手动新增、从表格整块粘贴 */
import { html, useState, useEffect, useMemo, useRef, S, R, Rec, api, run, toast, modal, closeModal, Modal, Check, icon, can, fieldsOn, putOrder, catOf, set, keep, orderOf, today, fieldPatch, pop, closePop, Seg, desk, TagBtn, load, blocked, newBatch, backBtn, flash } from './core.js';
import { FieldInput, doneAsk } from './detail.js';
import { hasFiles, readDrop, uploadNow, typesOf, hintsOf } from './upload.js';
import { CatSelect, addCats } from './cats.js';
import { readShot, warm } from './ocr.js';

const guardEdit = () => !blocked() && (can('edit') || (toast('你没有「登记和修改」的权限', { bad: true }), false));
/** first：一打开就收下的图（在别处按了 Ctrl+V） */
export const openCapture = (first) => guardEdit() && modal(() => html`<${Capture} first=${first} />`);
export const picsIn = (e) => (e.clipboardData && !e.clipboardData.getData('text/plain') ? [...e.clipboardData.files].filter((f) => /^image\/(?!svg)/.test(f.type)) : []);
export const openNew = (draft) => guardEdit() && modal(() => html`<${NewOrder} draft=${draft} />`);
export const openPaste = () => guardEdit() && modal(() => html`<${PasteTable} />`);

/** 编辑「要什么 + 原话」的几行 */
export function AskEditor({ asks, types, onChange }) {
  const up = (i, p) => onChange(asks.map((a, j) => (j === i ? { ...a, ...p } : a)));
  return html`${asks.map((a, i) => html`<div class="askline" key=${i}>
      <${TagBtn} id=${a.tag} onPick=${(t) => up(i, { tag: t })} />
      <select class="in s" aria-label="要什么" value=${a.type} onChange=${(e) => up(i, { type: e.target.value })}><option value="">其他</option>${[...new Set([...types, ...(a.type ? [a.type] : [])])].map((t) => html`<option value=${t}>${t}</option>`)}</select>
      <input class="in s" value=${a.what} placeholder=${a.type ? '补充，比如：改第二章' : '要什么'} onInput=${(e) => up(i, { what: e.target.value })} />
      <input class="in s" value=${a.said} placeholder="什么时候要（随便写）" onInput=${(e) => up(i, { said: e.target.value })} />
      <button class="ib" title="去掉" onClick=${() => onChange(asks.filter((_, j) => j !== i))}>${icon('x')}</button></div>`)}
    <button class="btn s ghost" style="justify-self:start" onClick=${() => onChange([...asks, { type: '', what: '', said: '', tag: '' }])}>${icon('plus')}再加一样</button>`;
}
const TagPick = ({ value, onPick }) => html`<div class="row wrap">${S.settings.tags.map((t) => html`<button class=${`tag k-${t.color}${value === t.id ? '' : ' off'}`} aria-pressed=${value === t.id} onClick=${() => onPick(value === t.id ? '' : t.id)}>${t.name}</button>`)}</div>`;

// ---------- 贴聊天截图 ----------
/*
 * 一张截图（或一次复制的文字）= 一段，来自同一个聊天；同一个聊天接着截的几张会接成一段。段先放进收件箱，可以一个群一个群地攒，最后一起核对登记。
 * 收件箱存在这台电脑上，关掉窗口也不会丢。
 */
const keepInbox = (l) => { set({ inbox: l }); keep.set('inbox', l); };
const staff = () => keep.get('staff', []);
/** 收进来一段。重复的不收，返回 null */
export function collect(text, group = '', isShot = false) {
  text = text.trim().slice(0, 20000);
  if (!text || S.inbox.some((c) => c.text === text && c.group === group)) return null;
  const c = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), text, group, mode: '', at: new Date().toISOString(), ...(isShot && { shot: 1 }) };
  keepInbox([...S.inbox, c]);
  return c;
}
// 截图本身只放在内存里，核对时能看；认出来的字才记进收件箱
const shots = new Map(), addShot = (id, file) => shots.set(id, [...(shots.get(id) || []), { file, url: URL.createObjectURL(file) }]);
/** 收进来一张截图。返回 {chunk} 或 {why} */
export async function collectShot(file, group = '') {
  const l = Rec.layout(await readShot(file)), g = group || l.group;
  if (!l.text.replace(/\u2063T?.*/g, '').trim()) return { why: '图里没认出字' };
  for (const c of S.inbox.filter((c) => c.shot && (!g || !c.group || c.group === g))) {
    const t = c.text === l.text ? c.text : Rec.joinShots(c.text, l.text) || (g && c.group === g ? c.text + '\n' + l.text : ''); if (!t) continue;
    if (t === c.text) { if (!shots.has(c.id)) { addShot(c.id, shot(file)); keepInbox([...S.inbox]); } return { why: '这张已经收过了' }; }
    const n = { ...c, text: t, group: c.group || g }; addShot(c.id, shot(file)); keepInbox(S.inbox.map((x) => (x.id === c.id ? n : x))); return { chunk: n };
  }
  const c = collect(l.text, g, true); addShot(c.id, shot(file)); return { chunk: c };
}
const readChunk = (c) => Rec.gather(c.text, { group: c.group, mode: c.mode, orders: S.orders, settings: S.settings, staff: staff(), today: today(), seen: R.ymd(new Date(c.at)) }).map((b) => {
  const r = Rec.read(b, S.settings, S.orders, today());
  return { ...r, to: r.best ? String(r.best.id) : r.info.title || r.info.major || r.info.code || r.form || !r.matches.length ? 'new' : '', category: r.info.category || S.settings.categories[0].id, on: true, add: [] };
});
/** 用一句话说明识别成了什么，给快捷键收下聊天时的系统通知用 */
export const brief = (c) => readChunk(c).map((r) => { const o = r.best; return `${o ? o.client || R.orderName(o) : '新单 ' + [r.info.code, r.info.client].filter(Boolean).join(' ')}：${r.asks.map((a) => [a.type || a.what, a.said].filter(Boolean).join(' ')).join('、') || (r.given.length ? r.given.join('、') + ' 已经给过' : '没认出要什么')}`; }).join('\n');

export const CaptureBtn = () => html`<button class="btn main" title="把企微、微信的聊天截图贴进来，自动登记（Ctrl+Shift+M）" onClick=${() => openCapture()}>${icon('msg')}贴聊天截图${S.inbox.length > 0 && html`<span class="cnt">${S.inbox.length}</span>`}</button>`;

function Capture({ first }) {
  const [got, setGot] = useState({}), [busy, setBusy] = useState(false), [reading, setReading] = useState(0), [own, setOwn] = useState(staff), [big, setBig] = useState(''), ref = useRef();
  useEffect(() => { warm(); if (first?.length) take(first); }, []);
  // 只重新识别有变化的段，已经手动改过的卡片不动
  useEffect(() => {
    const next = {};
    for (const c of S.inbox) { const sig = JSON.stringify([c.text, c.group, c.mode, own]); next[c.id] = got[c.id]?.sig === sig ? got[c.id] : { sig, cards: again(readChunk(c), got[c.id]?.cards) }; }
    setGot(next);
  }, [S.inbox, own]);
  const chunks = S.inbox.filter((c) => got[c.id]), setCard = (id, i, p) => setGot((g) => ({ ...g, [id]: { ...g[id], cards: g[id].cards.map((c, j) => (j === i ? { ...c, ...p } : c)) } }));
  const all = chunks.flatMap((c) => got[c.id].cards.map((r) => [c, r])), ready = all.filter(([, r]) => r.on), missing = ready.filter(([, r]) => !r.to).length;
  const drop = (id) => keepInbox(S.inbox.filter((c) => c.id !== id)), edit = (id, p) => keepInbox(S.inbox.map((c) => (c.id === id ? { ...c, ...p } : c)));
  const flip = (name) => { const l = own.includes(name) ? own.filter((x) => x !== name) : [...own, name]; keep.set('staff', l); setOwn(l); };
  const attach = (id, files) => { const k = got[id].cards.length - 1; setCard(id, k, { add: [...got[id].cards[k].add, ...files.filter((f) => !got[id].cards[k].add.includes(f))] }); };
  const isPic = (f) => /^image\/(?!svg)/.test(f.type);
  const take = async (files) => {
    const pics = files.filter(isPic), other = files.filter((f) => !isPic(f));
    if (other.length) chunks.length ? attach(chunks.at(-1).id, other) : toast('这里只认图片。文件直接拖到订单上就行');
    if (!pics.length) return; setReading((n) => n + pics.length);
    for (const f of pics) { const r = await run(() => collectShot(f)); if (r?.why) toast(r.why); setReading((n) => n - 1); }
  };
  ref.current = (e) => {
    const files = [...e.clipboardData.files], t = e.clipboardData.getData('text/plain');
    if (files.length && !t) { e.preventDefault(); take(files); } // 图：在哪个框里都收
    else if (t.trim() && !/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) { e.preventDefault(); if (!collect(t)) toast('这段已经收过了'); }
  };
  useEffect(() => { const f = (e) => ref.current(e); document.addEventListener('paste', f); return () => document.removeEventListener('paste', f); }, []);
  const over = { onDragOver: (e) => { if (hasFiles(e)) { e.preventDefault(); e.currentTarget.classList.add('drop-on'); } }, onDragLeave: (e) => { if (!e.currentTarget.contains(e.relatedTarget)) e.currentTarget.classList.remove('drop-on'); }, onDrop: (e) => { if (!hasFiles(e)) return; e.preventDefault(); e.currentTarget.classList.remove('drop-on'); take([...e.dataTransfer.files]); } };
  const save = async () => {
    setBusy(true);
    let fresh = 0, old = 0, last = null; const bad = new Set(), b = newBatch(), ids = [];
    for (const [chunk, c] of ready) {
      const asks = c.asks.filter((a) => a.type || a.what.trim()), src = c.raw;
      const r = await run(async () => {
        if (c.to !== 'new') return api('POST', `/orders/${c.to}/asks`, { asks, src, link: { group: chunk.group, people: c.senders } }, b);
        const { category, ...info } = c.info;
        return api('POST', '/orders', { order: { ...info, category: c.category, asks, src } }, b);
      });
      if (!r) { bad.add(chunk.id); continue; }
      putOrder(r); last = r; ids.push(r.id); c.to === 'new' ? fresh++ : old++;
      if (c.add.length) uploadNow(r.id, c.add.map((file) => ({ file, type: c.to !== 'new' && R.guessType(file.name, typesOf(r), true) || R.GIVEN, rename: false, done: false })));
    }
    setBusy(false);
    keepInbox(S.inbox.filter((c) => bad.has(c.id) || !got[c.id]));
    if (bad.size) return;
    closeModal();
    toast([fresh && `登记 ${fresh} 个新单，文件夹已建好`, old && `更新 ${old} 单`].filter(Boolean).join('；'), last && ready.length === 1 ? { label: '打开', run: () => set({ detail: last.id }) } : backBtn(b));
    flash(ids, { fresh: true });
  };
  return html`<${Modal} title="贴聊天截图" w=${980} foot=${html`<span class="dim small grow">${missing ? `还有 ${missing} 条没选是哪个订单` : chunks.length ? '关掉也不会丢，下次打开接着核对' : '只在这台电脑上识别，截图不会传到网上'}</span><button class="btn" onClick=${closeModal}>${chunks.length ? '先放着' : '关闭'}</button><button class="btn main" disabled=${busy || reading > 0 || !ready.length || missing} onClick=${save}>${busy ? '正在登记…' : ready.length > 1 ? `全部登记（${ready.length} 条）` : '登记'}</button>`}>
    <div class="caps">
      <div class=${'zone' + (chunks.length ? ' low' : '')} data-drop="松手识别" ...${over}>${reading > 0 ? html`<b class="busy">正在认图里的字${reading > 1 ? `，还有 ${reading} 张` : ''}…</b>` : html`<b>${chunks.length ? '还有别的群？截图，再按' : '截一张聊天的图，到这里按'} <kbd>Ctrl</kbd> <kbd>V</kbd></b>`}
        <label class="btn s">选图片<input type="file" accept="image/*" multiple hidden onChange=${(e) => { take([...e.target.files]); e.target.value = ''; }} /></label></div>
      ${!chunks.length && !reading && html`<${Example} />`}
      ${chunks.map((c) => { const cards = got[c.id].cards, names = Rec.parse(c.text).senders.filter((n) => n !== Rec.ME && n !== Rec.ANON && !cards[0]?.auto?.includes(n)), pics = cards[0]?.pics, files = cards[0]?.files || []; return html`<section class="chunk" key=${c.id}>
        <div class="row wrap"><span class="grp" title="从截图顶上认出来的群名">${icon('chat')}${c.group ? html`<b>${c.group}</b>` : html`<span class="dim small">没截到群名，编号要自己填</span>`}</span>
          ${names.length > 1 && names.map((n) => html`<button key=${n} class=${'chip' + (own.includes(n) ? ' none' : '')} title=${own.includes(n) ? '已标为自己人，点一下取消' : '点一下标成自己人（你自己、客服），以后不会当成学生'} onClick=${() => flip(n)}>${n}${own.includes(n) ? ' · 自己人' : ''}</button>`)}
          <span class="grow"></span>${names.filter((n) => !own.includes(n)).length > 1 && html`<${Seg} small value=${c.mode || (cards.length > 1 ? 'people' : 'one')} options=${[['one', '都是这一单的'], ['people', '一人一单']]} onPick=${(m) => edit(c.id, { mode: m })} />`}
          <button class="ib" title="不要这段了" onClick=${() => drop(c.id)}>${icon('x')}</button></div>
        ${shots.has(c.id) && html`<div class="shots">${shots.get(c.id).map((s) => html`<button key=${s.url} class=${big === s.url ? 'on' : ''} title="点一下放大，对着看" onClick=${() => setBig(big === s.url ? '' : s.url)}><img src=${s.url} alt="聊天截图" /></button>`)}</div>${shots.get(c.id).filter((s) => s.url === big).map((s) => html`<div class="shotbig"><div><img src=${s.url} alt="聊天截图" /></div><button class="btn s" onClick=${() => { attach(c.id, [s.file]); setBig(''); }}>把这张图也存进订单文件夹</button></div>`)}`}
        ${(pics > 0 || files.length > 0) && html`<p class="small sub">聊天里还有${[pics > 0 && ` ${pics} 张图片`, files.length > 0 && ` ${files.join('、')}`].filter(Boolean).join('和')}，从聊天里拖到下面的卡片上，登记时一起存好。</p>`}
        ${cards.map((r, i) => html`<${Card} key=${c.id + i} c=${r} up=${(p) => setCard(c.id, i, p)} many=${all.length > 1} />`)}</section>`; })}
    </div></${Modal}>`;
}
const merge = (a, b) => ({ ...a, ...b, extra: { ...a.extra, ...b.extra } });
/** 同一段又接上了新截图，重新认的时候，手动选过的订单、改过的内容和加过的附件留着 */
const again = (cards, old) => (old && old.length === cards.length ? cards.map((c, i) => ({ ...c, add: old[i].add, on: old[i].on, ...(old[i].picked && { to: old[i].to, picked: true }), ...(old[i].mine && { mine: old[i].mine, info: merge(c.info, old[i].mine) }) })) : cards);
/** 还没贴东西的时候，用一个例子说明贴进来会变成什么 */
function Example() {
  const week = S.settings.tags.find((t) => t.hint === 'urgent') || S.settings.tags[0];
  return html`<div class="exm"><div class="exb"><h3>截图里客户说</h3><div class="bub"><i>小李</i><p>老师说开题报告第二章要改</p></div><div class="bub"><i>小李</i><p>明天就要</p></div></div>
      <span class="exa">${icon('next')}</span>
      <div class="exb"><h3>自动填好</h3>${[['哪一单', '小李 · 校园二手交易平台'], ['要什么', '开题报告，改第二章'], ['什么时候', '明天'], ['急不急', week && html`<span class=${'tag k-' + week.color}>${week.name}</span>`]].map(([k, v]) => html`<div class="exr"><i>${k}</i><span>${v}</span></div>`)}</div></div>
    <p class="sub small exn">看一眼没错，点「登记」，表里那一单就更新了。<br />新单也这样截：把<b>群名</b>和填好的<b>约稿单</b>截进来，编号、学校、专业这些自动填好。${desk && html`<br />几个群一起处理：每截一张按一下 <kbd>Ctrl</kbd> <kbd>Alt</kbd> <kbd>Q</kbd>，最后回这里一起登记。`}</p>`;
}
/** 剪贴板里的截图都叫 image.png，换个看得懂的名字 */
const shot = (f) => (/^image\.\w+$/.test(f.name) ? new File([f], `群聊截图-${new Date().toTimeString().slice(0, 8).replace(/:/g, '')}.${f.name.split('.').pop()}`, { type: f.type, lastModified: Date.now() }) : f);
/** 新单要填的：常用的几栏总是露出来，别的认出来了才有 */
const BASIC = ['client', 'major', 'degree', 'school', 'advisor', 'kind', 'platform'];
function NewInfo({ c, up }) {
  const save = (p) => p && up({ info: merge(c.info, p), mine: merge(c.mine || {}, p), guessed: c.guessed.filter((k) => !p.extra || !(k in p.extra)), also: Object.fromEntries(Object.entries(c.also).filter(([k]) => !(k in p) && !(p.extra && k in p.extra))) });
  const on = fieldsOn().filter((f) => f.kind !== 'virtual' && !['title', 'code', 'intakeDate', 'checkedDate'].includes(f.id)), by = (id) => S.settings.fields.find((f) => f.id === id), value = (f) => R.valueOf(c.info, f.id);
  const list = [...BASIC.map((id) => on.find((f) => f.id === id)).filter(Boolean), ...on.filter((f) => !BASIC.includes(f.id) && f.id !== 'sales' && value(f)).sort((a, b) => (a.kind === 'long') - (b.kind === 'long'))], read = R.parseCode(c.info.code), also = (id) => c.also[id]?.map((v) => html`<button key=${v} type="button" class="lnk small" title="点一下换成这个" onClick=${() => save(fieldPatch(by(id), v))}>聊天里也写过「${v}」</button>`);
  const same = c.info.code && S.orders.find((o) => o.code && o.code.toUpperCase() === c.info.code.toUpperCase());
  return html`<div class="ncard">
    <div class="wide"><${FieldInput} o=${c.info} f=${{ ...by('title'), ph: '还没定可以先空着' }} onSave=${save} />${also('title')}</div>
    <div><${FieldInput} o=${c.info} f=${{ ...by('code'), ph: '销售给的，没有就空着' }} onSave=${save} />${same ? html`<span class="danger small">已经有这个编号了</span>` : read.date && html`<span class="dim small">${read.date.slice(5)} 对接${read.no ? `，当天第 ${read.no} 单` : ''}</span>`}</div>
    <div><label class="field"><span>专业类型</span><${CatSelect} value=${c.category} onPick=${(v) => up({ category: v })} /></label></div>
    ${list.map((f) => html`<div key=${f.id} class=${f.kind === 'long' ? 'wide' : ''}><${FieldInput} o=${c.info} f=${f} onSave=${save} />${also(f.id)}${c.guessed.includes(f.id) && html`<span class="dim small">照以前 ${read.sales} 开头的单子填的</span>`}</div>`)}</div>`;
}
function Card({ c, up, many }) {
  const isNew = c.to === 'new', o = !isNew && c.to ? orderOf(+c.to) : null, tag = S.settings.tags.find((t) => c.asks.some((a) => a.tag === t.id));
  const types = o ? typesOf(o) : (S.settings.categories.find((x) => x.id === c.category) || S.settings.categories[0]).types;
  const [full, setFull] = useState(false);
  const opt = (x) => [x.client, x.title || '未定题目'].filter(Boolean).join(' · ');
  const choose = (e) => { const near = c.matches.map((m) => m.order).filter((x) => orderOf(x.id)); pop(e.currentTarget, () => html`<${PickOrder} near=${near} onPick=${(to) => { closePop(); up({ to, picked: true }); }} />`, { w: 440 }); };
  const give = [...new Set(c.given)].filter((t) => o && o.asks.some((a) => a.type === t));
  return html`<div class=${'msg k-' + (tag ? tag.color : 'none')} style=${c.on ? '' : 'opacity:.45'} data-drop="松手：和这条一起归档" onDragOver=${(e) => { if (hasFiles(e)) { e.preventDefault(); e.stopPropagation(); e.currentTarget.classList.add('drop-on'); } }} onDragLeave=${(e) => { if (!e.currentTarget.contains(e.relatedTarget)) e.currentTarget.classList.remove('drop-on'); }}
      onDrop=${async (e) => { if (!hasFiles(e)) return; e.preventDefault(); e.stopPropagation(); e.currentTarget.classList.remove('drop-on'); const r = await run(() => readDrop(e.dataTransfer)); if (r) up({ add: [...c.add, ...r.list.map((x) => x.file)] }); }}>
    <div class="row">${many && html`<${Check} on=${c.on} onPick=${(v) => up({ on: v })}></${Check}>`}
      <button class="pickbtn grow" onClick=${choose}>${isNew ? html`<b>新订单</b><span class="clip sub">不是新的？点这里选是哪一单</span>` : o ? html`${o.code && html`<b class="num">${o.code}</b>`}<span class="clip">${opt(o)}</span>` : html`<b class="danger">选一下是哪个订单</b>`}<span class="grow"></span>${icon('down')}</button></div>
    <button class=${'raw' + (full ? ' full' : '')} title="点一下看原文" onClick=${() => setFull(!full)}>${full ? c.raw : c.form ? '看原文' : c.raw.replace(/\s+/g, ' ')}</button>
    ${isNew && html`<${NewInfo} c=${c} up=${up} />`}
    ${o && html`<p class="dim small">目前：已完成 ${R.itemsIn(o, ['done']).join('、') || '无'}${o.note ? `；${o.note}` : ''}</p>`}
    ${give.length > 0 && html`<div class="row small"><span class="sub">聊天里说已经给了：</span>${give.map((t) => html`<button class="chip" onClick=${() => doneAsk(o, o.asks.find((a) => a.type === t))}>${icon('check')}勾掉「${t}」</button>`)}</div>`}
    <${AskEditor} asks=${c.asks} types=${types} onChange=${(asks) => up({ asks })} />
    ${c.add.length > 0 && html`<div class="got">${c.add.map((f, k) => html`<span><i>附件</i>${f.name}<button style="margin-left:6px" title="去掉" onClick=${() => up({ add: c.add.filter((_, n) => n !== k) })}>✕</button></span>`)}</div>`}
    ${c.asks.length > 1 && html`<div class="row wrap small"><span class="sub">全部标成</span><${TagPick} value=${c.asks.every((a) => a.tag === c.asks[0].tag) ? c.asks[0].tag : ''} onPick=${(t) => up({ asks: c.asks.map((a) => ({ ...a, tag: t })) })} /></div>`}</div>`;
}
function PickOrder({ near, onPick }) {
  const [q, setQ] = useState(''), low = q.trim().toLowerCase();
  const list = low ? S.orders.filter((x) => [x.code, x.client, x.title, x.extra.school, x.extra.group, x.major].some((v) => v && String(v).toLowerCase().includes(low))).slice(0, 12) : [...new Map([...near, ...S.orders.filter((o) => o.status !== 'done').slice(0, 8)].map((x) => [x.id, x])).values()].slice(0, 10);
  return html`<input class="in s" placeholder="搜昵称、编号、题目、群名" value=${q} onInput=${(e) => setQ(e.target.value)} onKeyDown=${(e) => { if (e.key === 'Enter' && list[0]) onPick(String(list[0].id)); }} ref=${(i) => i && !i.dataset.f && (i.dataset.f = 1, i.focus())} />
    <button class="mi" onClick=${() => onPick('new')}>${icon('plus')}登记为新订单</button><hr />${list.map((x) => html`<button class="mi" key=${x.id} onClick=${() => onPick(String(x.id))}>${x.code && html`<span class="num dim" style="flex:none">${x.code}</span>`}<span class="clip">${x.client ? x.client + ' · ' : ''}${x.title || '未定题目'}</span></button>`)}${!list.length && html`<p class="dim small" style="padding:8px 10px">没有找到</p>`}`;
}

// ---------- 手动新增 ----------
function NewOrder({ draft }) {
  const [o, setO] = useState(() => { const c = S.settings.categories.find((x) => x.id === keep.get('lastCat', '')) || S.settings.categories[0]; return { category: c.id, title: '', code: '', extra: {}, items: {}, ...draft }; });
  const up = (p) => setO((x) => ({ ...x, ...p, extra: { ...x.extra, ...p.extra } }));
  // 有企微截图就不用一栏栏填：在这个窗口里贴图，直接转过去
  useEffect(() => { const f = (e) => { const l = picsIn(e); if (!l.length) return; e.preventDefault(); if (!o.title && !o.code && !o.client) closeModal(); openCapture(l); }; document.addEventListener('paste', f); return () => document.removeEventListener('paste', f); }, [o]);
  const cat = S.settings.categories.find((c) => c.id === o.category);
  const save = async (again) => {
    const r = await run(() => api('POST', '/orders', { order: o }));
    if (!r) return;
    putOrder(r); keep.set('lastCat', o.category); closeModal();
    toast(`已登记${r.code ? ' ' + r.code : ''}，文件夹已建好`, { label: '打开', run: () => set({ detail: r.id }) }); flash([r.id], { fresh: true });
    if (again) openNew();
  };
  // 一开始只露出表格里显示的那几样，其余点「更多」再填
  const list = fieldsOn().filter((f) => f.kind !== 'virtual' && !['title', 'code', 'checkedDate', 'intakeDate'].includes(f.id)), [more, setMore] = useState(false), rare = list.filter((f) => !f.table || f.kind === 'long'), read = R.parseCode(o.code), known = [...new Set([...cat.types, ...Object.keys(o.items)])].filter((t) => !R.isRef(t)), kinds = [...known, ...hintsOf(o, known)];
  return html`<${Modal} title="新增订单" w=${780} foot=${html`<span class="dim small grow clip">文件夹：${cat.name} / ${R.folderName(o, cat)}</span><button class="btn" onClick=${() => save(true)}>保存并再记一单</button><button class="btn main" onClick=${() => save()}>保存</button>`}>
    <div style="display:grid;gap:16px"><p class="hintbar">${icon('msg')}有企微截图？在这里按 <kbd>Ctrl</kbd> <kbd>V</kbd>，自动填好</p><label class="field"><span>论文题目</span><textarea class="in" rows="2" value=${o.title} onInput=${(e) => up({ title: e.target.value })} ref=${(i) => i && !i.dataset.f && (i.dataset.f = 1, i.focus())} placeholder="还没定可以先空着"></textarea></label>
      <div class="fgrid"><label class="field"><span>专业类型</span><${CatSelect} value=${o.category} onPick=${(v) => { const c = S.settings.categories.find((x) => x.id === v); up({ category: c.id }); }} /></label>
        <label class="field"><span>编号</span><input class="in num" placeholder="销售给的，没有就空着" value=${o.code} onInput=${(e) => up({ code: e.target.value })} />${read.date && html`<span class="dim small">${read.date.slice(5)} 对接，销售 ${read.sales}${read.no ? `，当天第 ${read.no} 单` : ''}</span>`}</label></div>
      <div class="field"><span>要做什么</span><div class="row wrap">${kinds.map((t) => { const on = o.items[t] !== 'none' && o.items[t]; return html`<button class=${'chip ' + (on ? 'doing' : 'none')} style="height:28px;padding:0 11px" aria-pressed=${!!on} onClick=${() => up({ items: { ...o.items, [t]: on ? 'none' : 'todo' } })}>${on && icon('check')}${t}</button>`; })}<input class="in s" style="width:130px" placeholder="＋ 别的，回车" onKeyDown=${(e) => { if (e.key !== 'Enter') return; e.preventDefault(); const l = e.target.value.split(/[、,，\s]+/).map((x) => R.cleanName(x, 20)).filter(Boolean); e.target.value = ''; if (l.length) up({ items: { ...o.items, ...Object.fromEntries(l.map((t) => [t, 'todo'])) } }); }} /></div></div>
      ${R.GROUPS.map(([g, name]) => { const l = list.filter((f) => f.group === g && (more || !rare.includes(f))); return l.length > 0 && html`<section class="fsec" key=${g}><h3>${name}</h3><div class="fgrid">${l.map((f) => html`<${FieldInput} key=${f.id} o=${o} f=${f} onSave=${(p) => p && up(p)} />`)}</div></section>`; })}
      ${rare.length > 0 && html`<button type="button" class="btn s ghost" style="justify-self:start" onClick=${() => setMore(!more)}>${more ? '收起' : `更多（${rare.length}）`}</button>`}</div></${Modal}>`;
}

// ---------- 从表格粘贴 ----------
function PasteTable() {
  const [text, setText] = useState(''), [cat, setCat] = useState(S.settings.categories[0].id), [over, setOver] = useState({}), [done, setDone] = useState(false), [busy, setBusy] = useState(false);
  const rows = useMemo(() => R.parseTSV(text), [text]);
  const fields = fieldsOn().filter((f) => !['tags', 'settle'].includes(f.id));
  const auto = useMemo(() => R.mapColumns(rows, fields), [rows]);
  const map = auto.map.map((v, i) => over[i] ?? v), body = auto.header ? rows.slice(1) : rows;
  const orders = body.map((r) => { const o = R.rowToOrder(r, map, S.settings, ''); return o.category ? o : R.rowToOrder(r, map, S.settings, Rec.guessCategory(o, S.settings, S.orders) || cat); });
  const ci = map.indexOf('category'), missing = ci < 0 ? [] : [...new Set(body.map((r) => (r[ci] || '').trim()).filter((v) => v && v.length <= 20 && !R.rowToOrder([v], ['category'], S.settings, '').category))].slice(0, 20);
  const go = async () => {
    setBusy(true);
    const b = newBatch(), r = await run(() => api('POST', '/orders/batch', { orders: orders.map((o) => ({ ...o, status: done ? 'done' : 'active' })) }, b));
    setBusy(false);
    if (r) { await load(); closeModal(); toast(`已登记 ${r.orders.length} 单，文件夹都建好了`, backBtn(b)); set({ page: 'table' }); flash(r.orders.map((x) => x.id ?? x), { fresh: true }); }
  };
  return html`<${Modal} title="从表格粘贴" w=${1040} foot=${html`<${Check} on=${done} onPick=${setDone}>这些是旧单，直接标为已完结</${Check}><span class="grow"></span><button class="btn" onClick=${closeModal}>取消</button><button class="btn main" disabled=${busy || !orders.length || !map.some(Boolean)} onClick=${go}>${busy ? '正在登记…' : `登记 ${orders.length || ''} 单`}</button>`}>
    <div style="display:grid;gap:14px"><p class="sub">从 WPS、Excel、飞书复制（带表头），粘贴到下面</p>
      <textarea class="in" rows=${rows.length ? 3 : 8} value=${text} onInput=${(e) => { setText(e.target.value); setOver({}); }} placeholder="在这里按 Ctrl+V" ref=${(i) => i && !i.dataset.f && (i.dataset.f = 1, i.focus())}></textarea>
      ${rows.length > 0 && html`<label class="row"><span class="sub">认不出类型的，算作</span><${CatSelect} cls="in s" style="width:150px" value=${cat} onPick=${setCat} /><span class="dim small">${auto.header ? '第一行识别为表头' : '没找到表头，按列顺序猜的'}</span></label>
      ${missing.length > 0 && html`<div class="note" style="margin:0">${icon('warn')}<span class="grow">表格里有 ${missing.length} 个还没建的专业类型：${missing.join('、')}</span>${can('settings') && html`<button class="btn s" onClick=${() => addCats(missing)}>全部加上</button>`}</div>`}
      <div class="scroll" style="max-height:340px"><table class="tbl"><thead><tr>${map.map((v, i) => html`<th key=${i}><select class="in s" style="min-width:104px" value=${v} onChange=${(e) => setOver({ ...over, [i]: e.target.value })}><option value="">不导入</option>${fields.map((f) => html`<option value=${f.id}>${f.name}</option>`)}</select>${auto.header && html`<div class="dim">${rows[0][i]}</div>`}</th>`)}</tr></thead>
        <tbody>${body.slice(0, 30).map((r) => html`<tr>${map.map((v, i) => html`<td class="clip" style=${`max-width:240px;${v ? '' : 'opacity:.4'}`}>${r[i]}</td>`)}</tr>`)}</tbody></table></div>${body.length > 30 && html`<p class="dim small">只预览前 30 行，共 ${body.length} 行。</p>`}`}</div></${Modal}>`;
}
