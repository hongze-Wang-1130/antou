/* 专业类型：自己增删改。侧栏、设置页、各处下拉框都用这里的对话框 */
import { html, useState, S, api, run, toast, set, modal, closeModal, confirm, Modal, Check, icon, can, pop, closePop, patch, newBatch } from './core.js';

const save = async (categories, b) => { const r = await run(() => api('PUT', '/settings', { ...S.settings, categories }, b)); if (r) set({ settings: r }); return r; };
/** 一次加几个（从表格粘贴时，表里出现了还没有的类型） */
export const addCats = (names) => save([...S.settings.categories, ...names.map((name, i) => ({ id: 'new' + i, name, major: true, types: ['任务书', '开题报告', '论文', 'PPT'] }))]);
const COMMON = ['任务书', '开题报告', '大纲', '毕业设计', '论文', 'PPT', '图纸', '数据'];

/** 新增（c 为空）或修改一个专业类型。onDone(id) 在保存后调用 */
export const openCat = (c, onDone) => modal(() => html`<${CatForm} c=${c} onDone=${onDone} />`);
function CatForm({ c, onDone }) {
  const [name, setName] = useState(c?.name || ''), [types, setTypes] = useState(c ? c.types : ['任务书', '开题报告', '论文', 'PPT']), [major, setMajor] = useState(c ? c.major : true), [more, setMore] = useState(''), [busy, setBusy] = useState(false);
  const all = [...new Set([...types, ...COMMON, ...S.settings.categories.flatMap((x) => x.types)])];
  const flip = (t) => setTypes(types.includes(t) ? types.filter((x) => x !== t) : [...types, t]);
  const add = () => { const l = more.split(/[、,，\s]+/).map((x) => x.trim()).filter((x) => x && !types.includes(x)); if (l.length) setTypes([...types, ...new Set(l)]); setMore(''); return l; };
  const go = async (e) => {
    e?.preventDefault(); const n = name.trim(); if (!n || busy) return;
    const l = more.trim() ? [...types, ...new Set(add())] : types, next = { id: c?.id || 'new', name: n, major, types: l };
    setBusy(true); const r = await save(c ? S.settings.categories.map((x) => (x.id === c.id ? next : x)) : [...S.settings.categories, next]); setBusy(false);
    if (r) { closeModal(); toast(c ? `「${n}」已保存` : `加好了「${n}」，归档目录里也建了同名文件夹`); onDone?.(r.categories.find((x) => (c ? x.id === c.id : x.name === n))?.id || r.categories.at(-1).id); }
  };
  return html`<${Modal} title=${c ? '修改专业类型' : '新的专业类型'} w=${520} foot=${html`<button class="btn" onClick=${closeModal}>取消</button><button class="btn main" disabled=${!name.trim() || busy} onClick=${go}>保存</button>`}>
    <form style="display:grid;gap:18px" onSubmit=${go}><label class="field"><span>名称</span><input class="in" maxlength="20" placeholder="比如 经管类、法学类、外语类" value=${name} onInput=${(e) => setName(e.target.value)} ref=${(i) => i && !i.dataset.f && (i.dataset.f = 1, i.focus())} /></label>
      <div class="field"><span>常用文件，每单里还能再改</span><div class="row wrap">${all.map((t) => { const on = types.includes(t); return html`<button type="button" key=${t} class=${'chip ' + (on ? 'doing' : 'none')} style="height:28px;padding:0 11px" aria-pressed=${on} onClick=${() => flip(t)}>${on && icon('check')}${t}</button>`; })}</div>
        <div class="row"><input class="in s" style="width:220px" placeholder="没有的在这里写，回车加上" value=${more} onInput=${(e) => setMore(e.target.value)} onKeyDown=${(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }} /><button type="button" class="btn s" disabled=${!more.trim()} onClick=${add}>加上</button></div></div>
      <${Check} on=${major} onPick=${setMajor}>文件夹名里带专业</${Check}><button type="submit" hidden></button></form></${Modal}>`;
}

/** 删除专业类型。里面还有订单时，先选一个类型接收它们 */
export async function removeCat(c) {
  const list = S.orders.filter((o) => o.category === c.id), rest = S.settings.categories.filter((x) => x.id !== c.id);
  if (!rest.length) return toast('至少保留一个专业类型', { bad: true });
  if (!list.length) { if (await confirm('删除专业类型', `「${c.name}」里没有订单。只是从列表里去掉，归档目录里的同名文件夹会留着。`, '删除', true)) await save(rest); return; }
  modal(() => html`<${MoveOut} c=${c} list=${list} rest=${rest} />`);
}
function MoveOut({ c, list, rest }) {
  const [to, setTo] = useState(rest[0].id), [busy, setBusy] = useState(false);
  const go = async () => { setBusy(true); const b = newBatch(), ok = await patch(list.map((o) => [o.id, { category: to }]), { quiet: true, b }); if (ok && await save(S.settings.categories.filter((x) => x.id !== c.id), b)) { closeModal(); toast(`已把 ${list.length} 单移过去，并删除了「${c.name}」`); } setBusy(false); };
  return html`<${Modal} title=${`删除「${c.name}」`} w=${460} foot=${html`<button class="btn" onClick=${closeModal}>取消</button><button class="btn bad" disabled=${busy} onClick=${go}>${busy ? '正在移动…' : '移动并删除'}</button>`}><p class="sub">里面的 ${list.length} 单移到：</p><select class="in" style="margin-top:12px" aria-label="移到哪个类型" value=${to} onChange=${(e) => setTo(e.target.value)}>${rest.map((x) => html`<option value=${x.id}>${x.name}</option>`)}</select></${Modal}>`;
}

/** 侧栏里右键（或点「更多」）某个类型 */
export function catMenu(at, c) {
  const l = S.settings.categories, i = l.findIndex((x) => x.id === c.id), move = (d) => { closePop(); const n = l.slice(); n.splice(i + d, 0, n.splice(i, 1)[0]); save(n); };
  pop(at, () => html`<button class="mi" onClick=${() => { closePop(); openCat(c); }}>改名、改文件分类</button><button class="mi" disabled=${i === 0} onClick=${() => move(-1)}>往上移</button><button class="mi" disabled=${i === l.length - 1} onClick=${() => move(1)}>往下移</button><hr /><button class="mi danger" onClick=${() => { closePop(); removeCat(c); }}>删除</button>`);
}

/** 选专业类型的下拉框，最后一项可以直接新建 */
export function CatSelect({ value, onPick, cls = 'in', style = '', disabled }) {
  return html`<select class=${cls} style=${style} aria-label="专业类型" disabled=${disabled} value=${value} onChange=${(e) => { const v = e.target.value; if (v !== '+') return onPick(v); e.target.value = value; openCat(null, onPick); }}>${S.settings.categories.map((c) => html`<option value=${c.id}>${c.name}</option>`)}${can('settings') && html`<option value="+">＋ 新的专业类型…</option>`}</select>`;
}
