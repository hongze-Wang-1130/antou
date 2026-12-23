/* 工作台：按颜色排好的待办；检查一轮：逐单过一遍，数字键打标签 */
import { html, useState, useEffect, useMemo, useRef, S, R, api, run, patch, set, icon, Live, Tag, can, tagOf, colorOf, catOf, setTag, setAskTag, tagById, tagPatch, asksOf, askColor, TagBtn, pop, closePop, keep, placeOrders, ago, checkDay, isChecked, orderOf, today, toast, Seg, confirm, Locs } from './core.js';
import { openCapture, CaptureBtn } from './capture.js';
import { openDetail, doneAsk, askLabel, revealOrder } from './detail.js';
import { dropProps, hasFiles } from './upload.js';
import { openScan } from './settings.js';

const DRAG = 'application/x-orderdesk';

export function Issues() {
  const [open, setOpen] = useState(false), list = S.issues;
  if (!list.length) return null;
  const fresh = list.find((i) => i.kind === 'new'), gone = list.filter((i) => i.kind !== 'new');
  const name = (i) => [orderOf(i.orderId)?.client || i.code, i.title || '未定题目'].filter(Boolean).join(' · ');
  return html`${gone.length > 0 && html`<div class="note" style="flex-wrap:wrap">${icon('warn')}<span class="grow"><b>有人直接在文件夹里删了东西</b>，共 ${gone.length} 处。记录都还在，等你确认。</span><button class="btn s" onClick=${() => setOpen(!open)}>${open ? '收起' : '看看'}</button>
      ${open && html`<div style="flex-basis:100%;display:grid;gap:6px">${gone.map((i) => html`<div class="row" key=${i.kind + (i.fileId || i.orderId) + (i.name || '')}><span class="grow clip">${i.kind !== 'folder' ? `${i.type ? i.type + ' / ' : ''}${i.name}${i.kind === 'pack' ? `（少了 ${i.files} 个文件）` : ''}` : `整个订单文件夹（${i.files} 个文件）`}<span class="dim">　${name(i)}</span></span>${i.kind !== 'folder' && html`<${Locs} only="find" w=${i.kind === 'file' ? { file: i.fileId } : { order: i.orderId, type: i.type, name: i.name }} />`}
        ${(i.kind === 'folder' || i.canRestore) && html`<button class="btn s" disabled=${!can('edit')} onClick=${async () => { const r = await run(() => (i.kind === 'pack' ? api('POST', `/orders/${i.orderId}/pack/recover`, { type: i.type, name: i.name }) : api('POST', i.kind === 'file' ? `/files/${i.fileId}/recover` : `/orders/${i.orderId}/recover`, {}))); if (r) toast(r.lost ? `恢复了 ${r.restored} 个，${r.lost} 个没有保护副本，去 Windows 回收站找找` : '已恢复'); }}>恢复</button>`}
        <button class="btn s bad" disabled=${!can('remove')} onClick=${async () => { if (i.kind === 'folder' && !await confirm('删除订单', `文件夹已经没了，把「${name(i)}」这一单也从系统里删掉？`, '删除', true)) return; await run(() => (i.kind === 'pack' ? api('POST', `/orders/${i.orderId}/pack/drop`, { type: i.type, name: i.name }) : api('DELETE', i.kind === 'file' ? `/files/${i.fileId}` : `/orders/${i.orderId}`))); }}>确实不要了</button></div>`)}</div>`}</div>`}
    ${fresh && html`<div class="note" style="background:var(--s-blue)">${icon('folder')}<span class="grow">${fresh.count} 个文件夹还没登记</span><button class="btn s" onClick=${openScan}>导入</button></div>`}`;
}

export function Board() {
  const tags = S.settings.tags, active = S.orders.filter((o) => o.status !== 'done');
  const [by, setBy] = useState(() => keep.get('boardBy', 'tag')), rank = (o) => { const i = tags.findIndex((t) => t.id === tagOf(o)?.id); return i < 0 ? 99 : i; };
  const cols = [...tags.map((t) => [t, active.filter((o) => tagOf(o)?.id === t.id)]), [null, active.filter((o) => !tagOf(o) && o.asks.length)]];
  // 按「要什么」看：同一种东西排在一起，方便一口气做完
  const kinds = by === 'what' ? [...new Set(active.flatMap((o) => o.asks.map((a) => a.type || '其他')))].map((k) => [k, active.filter((o) => o.asks.some((a) => (a.type || '其他') === k))]).sort((a, b) => b[1].length - a[1].length) : [];
  const [own, setOwn] = useState(() => keep.get('boardOwn', false)), setOrder = (v) => { setOwn(v); keep.set('boardOwn', v); };
  const left = active.filter((o) => o.checkedDate !== today()).length;
  const since = (o) => o.asks[0]?.at || o.checkedDate || o.intakeDate;
  return html`<div class="top"><h1>工作台</h1><span class="sub small">${active.length} 单进行中，${left ? `${left} 单今天还没检查` : '今天都检查过了'}</span><span class="grow"></span>
      <${Seg} value=${by} options=${[['tag', '按急不急'], ['what', '按要什么']]} onPick=${(v) => { setBy(v); keep.set('boardBy', v); }} />
      ${by === 'tag' && html`<button class="btn ghost" onClick=${(e) => pop(e.currentTarget, () => html`${[[false, '等得最久的在前'], [true, '我自己排的顺序']].map(([k, n]) => html`<button class=${'mi' + (own === k ? ' on' : '')} onClick=${() => { closePop(); setOrder(k); }}>${n}</button>`)}`)}>${icon('sort')}${own ? '我自己排的' : '等得最久在前'}</button>`}
      <button class="btn" disabled=${!active.length || !can('edit')} onClick=${() => set({ page: 'check' })}>${icon('check')}检查一轮</button><${CaptureBtn} /></div>
    <div class="page" style="display:flex;flex-direction:column;overflow:hidden;padding-bottom:14px"><${Issues} />
    ${!S.orders.length ? html`<div class="empty"><h2>还没有订单</h2><p>贴一张聊天截图，自动登记、建文件夹</p><div class="row wrap"><button class="btn main" onClick=${() => openCapture()}>粘贴聊天记录</button><button class="btn" onClick=${openScan}>导入已有文件夹</button></div></div>`
    : by === 'what' ? html`<div class="board">${kinds.map(([k, list]) => { const f = (o) => { const i = tags.findIndex((t) => o.asks.some((a) => (a.type || '其他') === k && a.tag === t.id)); return i < 0 ? 99 : i; }; return html`<${Column} key=${'w' + k} what=${k} list=${list.sort((a, b) => f(a) - f(b) || rank(a) - rank(b))} />`; })}${!kinds.length && html`<div class="empty"><h2>现在没有要交的东西</h2><p>收到消息后在这里分列</p></div>`}</div>`
    : html`<div class="board">${cols.map(([t, list]) => html`<${Column} key=${t ? t.id : '-'} t=${t} list=${own ? list : list.sort((a, b) => (since(a) < since(b) ? -1 : 1))} own=${own} setOwn=${() => setOrder(true)} />`)}</div>`}</div>`;
}
function Column({ t, list, what, own, setOwn }) {
  const ref = useRef(), [n, setN] = useState(40);
  const mine = (e) => !what && [...e.dataTransfer.types].includes(DRAG);
  /** 鼠标落点下面的那张卡片；落在卡片下半截就算下一张 */
  const below = (e) => { const c = [...ref.current.querySelectorAll('.card')]; return c.find((x) => { const b = x.getBoundingClientRect(); return e.clientY < b.top + b.height / 2; }) || null; };
  const mark = (e) => { ref.current.querySelectorAll('.above,.endm').forEach((x) => x.classList.remove('above', 'endm')); if (!e) return; const c = below(e); if (c) c.classList.add('above'); else ref.current.querySelector('.card:last-of-type')?.classList.add('endm'); };
  const put = (e) => {
    const o = orderOf(+e.dataTransfer.getData(DRAG)), id = t ? t.id : ''; if (!o) return;
    if (list.includes(o)) { const c = below(e), n = c && +c.dataset.id; if (n !== o.id) { placeOrders([o.id], n, list.map((x) => x.id), !own); setOwn(); } return; } // 同一列里上下挪
    if (o.asks.length < 2) return setTag([o.id], id);
    // 要的不止一样：问一句是哪样急
    pop({ left: e.clientX - 60, right: e.clientX, top: e.clientY, bottom: e.clientY }, () => html`<p class="dim small" style="padding:4px 10px 6px">${t ? `哪样标成「${t.name}」？` : '去掉哪样的颜色？'}</p>${asksOf(o).map((a) => html`<button class="mi" onClick=${() => { closePop(); setAskTag(o, a, id); }}><i class=${'dot ' + askColor(a)}></i>${askLabel(a)}</button>`)}<hr /><button class="mi" onClick=${() => { closePop(); setTag([o.id], id); }}>全部</button>`);
  };
  return html`<section ref=${ref} class=${'col k-' + (t ? t.color : 'none')} onDragOver=${(e) => { if (mine(e)) { e.preventDefault(); ref.current.classList.add('over'); mark(e); } }} onDragLeave=${(e) => { if (!ref.current.contains(e.relatedTarget)) { ref.current.classList.remove('over'); mark(); } }}
    onDrop=${(e) => { ref.current.classList.remove('over'); mark(); if (mine(e)) { e.preventDefault(); put(e); } }}>
    <header><b>${what || (t ? t.name : '要了东西，还没标')}</b><span class="num">${list.length}</span></header>
    <div class="list">${list.slice(0, n).map((o) => html`<${OrderCard} key=${o.id} o=${o} what=${what} />`)}${list.length > n && html`<button class="btn s" onClick=${() => setN(n + 100)}>还有 ${list.length - n} 单</button>`}${!list.length && html`<p class="dim small" style="padding:6px 4px">${t ? '拖到这里标「' + t.name + '」' : '都标好了'}</p>`}</div></section>`;
}
function OrderCard({ o, what }) {
  const done = R.itemsIn(o, ['done']).length, all = done + R.itemsIn(o, ['todo', 'doing']).length;
  const one = o.asks.length === 1 && o.asks[0].type ? o.asks[0].type : '', nw = !!S.flash?.fresh && S.flash.ids.includes(o.id), el = useRef(), wait = useRef();
  // 编号、昵称、题目、备注可以划选复制（去企微搜群）：按在字上是选字，按在空白处才是拖卡片；单击字还是打开详情，正在选字就不打开
  const picking = () => { const s = getSelection(); return !!s && !s.isCollapsed && !!el.current?.contains(s.anchorNode); };
  const click = (e) => { clearTimeout(wait.current); if (picking()) return; if (!e.target.closest('.sel')) return openDetail(o.id); wait.current = setTimeout(() => !picking() && openDetail(o.id), 260); };
  useEffect(() => { if (nw) el.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [nw]);
  return html`<article ref=${el} data-id=${o.id} class=${'card ' + colorOf(o) + (nw ? ' nw' : '')} tabindex="0" draggable=${can('edit')} onMouseDown=${(e) => { e.currentTarget.draggable = can('edit') && !e.target.closest('.sel'); }} onClick=${click} onKeyDown=${(e) => e.key === 'Enter' && e.target === e.currentTarget && openDetail(o.id)}
    onDragStart=${(e) => { e.dataTransfer.setData(DRAG, String(o.id)); e.dataTransfer.effectAllowed = 'move'; e.currentTarget.classList.add('lift'); }} onDragEnd=${(e) => e.currentTarget.classList.remove('lift')} ...${dropProps(o, one ? `松手：归到「${one}」并勾掉` : '松手归档', one)}>
    <div class="who"><b class="clip sel">${o.client || o.code || html`<span class="dim">没有编号</span>`}</b>${o.client && o.code && html`<span class="num dim sel">${o.code}</span>`}<span class="grow"></span><span>${o.asks.length ? ago(o.asks[0].at) : '检查 ' + ago(o.checkedDate)}</span></div>
    <div class="tt"><span class="sel">${o.title || html`<span class="dim">未定题目</span>`}</span></div>
    ${asksOf(o).map((a) => html`<div class=${`ask ${askColor(a)}${what && what !== (a.type || '其他') ? ' weak' : ''}`} key=${a.id} title=${a.src || ''}><${TagBtn} mini id=${a.tag} disabled=${!can('edit')} onPick=${(x) => setAskTag(o, a, x)} /><span class="clip"><b>${askLabel(a)}</b>${a.said && html`<span class="said">　${a.said}</span>`}</span>${can('edit') && html`<button class="ok" title="已经给了，勾掉" onClick=${(e) => { e.stopPropagation(); doneAsk(o, a); }}>${icon('check')}</button>`}</div>`)}
    <div class="row small sub"><span class=${'clip grow' + (o.note ? ' sel' : '')} title=${o.note}>${o.note || (all ? `已完成 ${done}/${all}` : '')}</span>${can('money') && o.extra.price > (o.extra.paid || 0) && html`<span class="num dim">未收 ${o.extra.price - (o.extra.paid || 0)}</span>`}</div></article>`;
}

// ---------- 检查一轮 ----------
export function CheckRound() {
  const t0 = checkDay();
  // 开始时定好顺序：最久没检查的排前面；中途有变化也不重排，免得跳来跳去
  const ids = useMemo(() => S.orders.filter((o) => o.status !== 'done').sort((a, b) => ((a.checkedDate || a.intakeDate) < (b.checkedDate || b.intakeDate) ? -1 : 1)).map((o) => o.id), []);
  const list = ids.map(orderOf).filter(Boolean), ok = isChecked;
  const [at, setAt] = useState(() => list.find((o) => !ok(o))?.id ?? list[0]?.id);
  const o = orderOf(at), done = list.filter(ok).length, q = useRef();
  const step = (d) => { const i = list.findIndex((x) => x.id === at); const n = list[i + d]; if (n) setAt(n.id); };
  const next = () => { const i = list.findIndex((x) => x.id === at); const n = [...list.slice(i + 1), ...list.slice(0, i)].find((x) => !ok(x)); if (n) setAt(n.id); else { toast('这一轮检查完了，从红色开始处理吧'); set({ page: 'board' }); } };
  const mark = async (tag) => { next(); await patch([[o.id, { checkedDate: t0, ...(tag !== undefined && tagPatch(o, tag)) }]]); };
  const tags = S.settings.tags;
  useEffect(() => {
    const key = (e) => {
      if (S.modals.length || S.pop || S.detail || e.ctrlKey || e.altKey || e.metaKey || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || !o) return;
      if (/^[0-9]$/.test(e.key)) { const n = +e.key; if (n === 0) mark(''); else if (tags[n - 1]) mark(tags[n - 1].id); else return; }
      else if (e.key === 'Enter' && e.target.tagName !== 'BUTTON') mark(); else if (e.key === 'ArrowDown' || e.key === 'ArrowRight') step(1); else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') step(-1); else if (e.key === 'Escape') set({ page: 'board' }); else return;
      e.preventDefault();
    };
    document.addEventListener('keydown', key); return () => document.removeEventListener('keydown', key);
  });
  useEffect(() => { q.current?.querySelector('.on')?.scrollIntoView({ block: 'nearest' }); }, [at]);
  const cur = o && tagOf(o);
  return html`<div class="top"><h1>检查一轮</h1><span class="num sub">${done} / ${list.length}</span><div class="bar" style="width:180px"><i style=${`width:${list.length ? done / list.length * 100 : 0}%`}></i></div><span class="grow"></span><button class="btn" onClick=${() => set({ page: 'board' })}>先到这里</button></div>
    <div class="page" style="overflow:hidden;padding-bottom:16px">${!o ? html`<div class="empty"><h2>没有进行中的订单</h2></div>` : html`<div class="check">
      <div class="queue" ref=${q}>${list.map((x) => html`<button key=${x.id} class=${`qi ${colorOf(x)}${x.id === at ? ' on' : ''}${ok(x) ? ' ok' : ''}`} onClick=${() => setAt(x.id)}><i></i><span style="min-width:0"><span class="row"><b class="clip grow">${x.client || x.code || html`<span class="dim">没有编号</span>`}</b><span class="dim small">${ok(x) ? '已检查' : ago(x.checkedDate)}</span></span><span class="clip sub small" style="display:block">${x.title || '未定题目'}</span></span></button>`)}</div>
      <div class="now" key=${o.id}>
        <div style="display:grid;gap:6px"><div class="row sub"><b style="color:var(--ink);font-size:16px">${o.client || '没填昵称'}</b>${o.code && html`<span class="num">${o.code}</span>`}<span>${[catOf(o)?.name, o.major, o.extra.school, o.extra.degree].filter(Boolean).join(' · ')}</span><span class="grow"></span><button class="btn s ghost" onClick=${() => openDetail(o.id)}>${icon('open')}打开详情</button></div><h1 style="font-size:22px">${o.title || '未定题目'}</h1></div>
        <div class="field"><span>学生现在要什么</span>${asksOf(o).map((a) => html`<div class=${'ask ' + askColor(a)} key=${a.id} title=${a.src || ''}><${TagBtn} id=${a.tag} onPick=${(x) => setAskTag(o, a, x)} /><b>${askLabel(a)}</b><span class="said">${a.said ? a.said + ' · ' : ''}${ago(a.at)}记的</span><button class="ok" title="已经给了，勾掉" onClick=${() => doneAsk(o, a)}>${icon('check')}</button></div>`)}
          <${QuickAsk} o=${o} /></div>
        <div class="field"><span>项目</span><div class="row wrap">${Object.entries(o.items).filter(([, s]) => s !== 'none').map(([t, s]) => html`<button class=${'chip ' + s} style="height:28px;padding:0 11px" title="点一下：做完了；再点一下：还没做完" onClick=${() => patch([[o.id, { items: { [t]: s === 'done' ? 'todo' : 'done' } }]])}>${s === 'done' && icon('check')}${t}</button>`)}</div></div>
        <label class="field"><span>备注</span><${Live} value=${o.note} placeholder="比如：开题已过，等老师给论文意见" onSave=${(v) => patch([[o.id, { note: v }]])} /></label>
        <div class="field"><span>急不急？按数字键</span><div class="tagpick">${tags.map((t, i) => html`<button class=${`k-${t.color}${cur?.id === t.id ? ' on' : ''}`} onClick=${() => mark(t.id)}>${t.name}<kbd>${i + 1}</kbd></button>`)}<button class=${'k-gray' + (cur ? '' : ' on')} onClick=${() => mark('')}>不标<kbd>0</kbd></button></div></div>
        <div class="row"><button class="btn" onClick=${() => mark()}>没变化，下一单<kbd>Enter</kbd></button><span class="dim small">上次检查：${ago(o.checkedDate)}</span></div>
      </div></div>`}</div>`;
}
/** 一句话记需求：「明天要开题」回车即可 */
function QuickAsk({ o }) {
  const [v, setV] = useState('');
  const go = async () => {
    if (!v.trim()) return;
    const r = window.Recognize.read({ sender: '', text: v }, S.settings, [], today()), types = [...new Set([...Object.keys(o.items), ...catOf(o).types])];
    const asks = r.asks.length ? r.asks.map((a) => (a.type && !types.includes(a.type) ? { ...a, type: '', what: [a.type, a.what].filter(Boolean).join(' ') } : a)) : [{ type: '', what: v.trim(), said: '' }];
    const b = await run(() => api('POST', `/orders/${o.id}/asks`, { asks }));
    if (b) { setV(''); set({ orders: S.orders.map((x) => (x.id === b.id ? { ...b, checkedDate: o.checkedDate } : x)) }); }
  };
  return html`<input class="in" value=${v} placeholder="加一条：比如「老师明天要开题」，按回车" onInput=${(e) => setV(e.target.value)} onKeyDown=${(e) => { if (e.key === 'Enter') { e.stopPropagation(); e.preventDefault(); go(); } if (e.key === 'Escape') e.target.blur(); }} />`;
}
