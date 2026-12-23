/* 设置：字段、类别、标签、文件夹规则、成员权限、本机；以及导入已有文件夹 */
import { removeCat } from './cats.js';
import { html, useState, useEffect, S, R, desk, set, api, run, toast, icon, Check, Seg, can, modal, closeModal, Modal, confirm, keep, load, Locs } from './core.js';

const TABS = [['fields', '表格字段', 'settings'], ['cats', '专业类型', 'settings'], ['tags', '颜色标签', 'settings'], ['rules', '文件夹规则', 'settings'], ['copy', '一键复制', 'settings'], ['members', '成员与权限', 'admin'], ['look', '外观配色', ''], ['local', '这台电脑', 'desk']];
export function Settings() {
  const tabs = TABS.filter(([, , p]) => !p || (p === 'admin' ? S.me.admin && !desk : p === 'desk' ? desk : can(p)));
  const tab = tabs.some(([k]) => k === S.tab) ? S.tab : tabs[0][0], setTab = (k) => set({ tab: k });
  const [draft, setDraft] = useState(() => structuredClone(S.settings)), [dirty, setDirty] = useState(false);
  useEffect(() => { if (!dirty) setDraft(structuredClone(S.settings)); }, [S.settings]);
  const up = (p) => { setDraft({ ...draft, ...p }); setDirty(true); };
  const save = async () => { const r = await run(() => api('PUT', '/settings', draft)); if (r) { set({ settings: r }); setDraft(structuredClone(r)); setDirty(false); toast('设置已保存'); } };
  const V = { fields: Fields, cats: Cats, tags: Tags, rules: Rules, copy: Copies, members: Members, look: Look, local: Local }[tab];
  return html`<div class="top"><h1>设置</h1></div><div class="page"><div class="set"><nav>${tabs.map(([k, n]) => html`<button class=${tab === k ? 'on' : ''} onClick=${() => setTab(k)}>${n}</button>`)}</nav>
    <div><div class="box"><${V} d=${draft} up=${up} dirty=${dirty} /></div>${dirty && html`<div class="savebar"><span class="sub small">有修改还没保存</span><button class="btn" onClick=${() => { setDraft(structuredClone(S.settings)); setDirty(false); }}>放弃</button><button class="btn main" onClick=${save}>保存设置</button></div>`}</div></div></div>`;
}
/** 可拖动排序的一行 */
function Line({ i, list, put, children, kind }) {
  return html`<div class="ln" draggable="true" onDragStart=${(e) => { if (/INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName) && e.target !== e.currentTarget) return; e.dataTransfer.setData('od/' + kind, String(i)); e.stopPropagation(); }} onDragOver=${(e) => { if ([...e.dataTransfer.types].includes('od/' + kind)) { e.preventDefault(); e.currentTarget.classList.add('ov'); } }} onDragLeave=${(e) => e.currentTarget.classList.remove('ov')}
    onDrop=${(e) => { e.currentTarget.classList.remove('ov'); const v = e.dataTransfer.getData('od/' + kind); if (v === '') return; e.preventDefault(); const l = list.slice(), [x] = l.splice(+v, 1); l.splice(i, 0, x); put(l); }}><span class="grip" title="拖动调整顺序">${icon('grip')}</span>${children}</div>`;
}

function Fields({ d, up }) {
  const put = (l) => up({ fields: l }), edit = (f, p) => put(d.fields.map((x) => (x === f ? { ...x, ...p } : x)));
  return html`<div><h2>表格字段</h2><p class="sub">关掉不会丢数据，拖左边的点换顺序</p></div>
    ${R.GROUPS.map(([g, name]) => { const list = d.fields.filter((f) => f.group === g), whole = (l) => put(R.GROUPS.flatMap(([x]) => (x === g ? l : d.fields.filter((f) => f.group === x)))); return html`<div key=${g}><h3>${name}</h3>${list.map((f, i) => html`<${Line} key=${f.id} i=${i} list=${list} put=${whole} kind=${'f' + g}>
      <input class="in s" style="width:150px" aria-label="字段名" value=${f.name} onInput=${(e) => edit(f, { name: e.target.value })} />
      ${f.builtin ? html`<span class="dim small" style="width:92px">${f.kind === 'virtual' ? '自动' : R.KINDS[f.kind]}</span>` : html`<select class="in s" style="width:92px" value=${f.kind} onChange=${(e) => edit(f, { kind: e.target.value, ...(e.target.value === 'select' && { options: f.options || [] }) })}>${Object.entries(R.KINDS).map(([k, n]) => html`<option value=${k}>${n}</option>`)}</select>`}
      ${f.kind === 'select' ? html`<input class="in s grow" placeholder="选项，用顿号隔开" value=${(f.options || []).join('、')} onChange=${(e) => edit(f, { options: e.target.value.split(/[、,，]/).map((x) => x.trim()).filter(Boolean) })} />` : html`<span class="grow"></span>`}
      ${f.core ? html`<span class="dim small">必备</span>` : html`<${Check} on=${f.on} onPick=${(v) => edit(f, { on: v })}>启用</${Check}><${Check} on=${f.on && f.table} disabled=${!f.on} onPick=${(v) => edit(f, { table: v })}>默认显示在表格</${Check}>`}
      ${!f.builtin && html`<button class="ib" title="删除字段" onClick=${() => put(d.fields.filter((x) => x !== f))}>${icon('trash')}</button>`}</${Line}>`)}
      <button class="btn s ghost" style="margin-top:6px" onClick=${() => put([...d.fields, { id: 'new' + Date.now(), name: '新字段', group: g, kind: 'text', on: true, table: true }])}>${icon('plus')}加一个字段</button></div>`; })}`;
}
function Cats({ d, up, dirty }) {
  const drop = (c) => { if (c.id.startsWith('new')) return put(d.categories.filter((x) => x !== c)); if (dirty) return toast('先保存或放弃现在的修改，再删除', { bad: true }); removeCat(c); };
  const put = (l) => up({ categories: l }), edit = (c, p) => put(d.categories.map((x) => (x === c ? { ...x, ...p } : x)));
  return html`<div><h2>专业类型</h2><p class="sub">一类一个文件夹，改名时一起改</p></div>
    <div>${d.categories.map((c, i) => html`<${Line} key=${c.id} i=${i} list=${d.categories} put=${put} kind="cat"><input class="in s" style="width:120px" aria-label="专业类型名称" value=${c.name} onInput=${(e) => edit(c, { name: e.target.value })} />
      <input class="in s grow" aria-label="文件分类" value=${c.types.join('、')} title="文件分类，用顿号隔开" onChange=${(e) => edit(c, { types: e.target.value.split(/[、,，]/).map((x) => x.trim()).filter(Boolean) })} />
      <${Check} on=${c.major} onPick=${(v) => edit(c, { major: v })}>文件夹名带专业</${Check}><button class="ib" title="删除" onClick=${() => drop(c)}>${icon('trash')}</button></${Line}>`)}</div>
    <button class="btn s" style="justify-self:start" onClick=${() => put([...d.categories, { id: 'new' + Date.now(), name: '', major: true, types: ['任务书', '开题报告', '论文', 'PPT'] }])}>${icon('plus')}加一个专业类型</button>`;
}
function Tags({ d, up }) {
  const put = (l) => up({ tags: l }), edit = (t, p) => put(d.tags.map((x) => (x === t ? { ...x, ...p } : x)));
  return html`<div><h2>颜色标签</h2><p class="sub">越靠上越急，对应数字键 1、2、3</p></div>
    <div>${d.tags.map((t, i) => html`<${Line} key=${t.id} i=${i} list=${d.tags} put=${put} kind="tag"><span class="num dim">${i + 1}</span><input class="in s" style="width:120px" aria-label="标签名" value=${t.name} onInput=${(e) => edit(t, { name: e.target.value })} />
      <div class="row" style="gap:5px">${R.COLORS.map((c) => html`<button class=${'k-' + c} aria-label=${c} aria-pressed=${t.color === c} style=${`width:20px;height:20px;border-radius:6px;background:var(--c);${t.color === c ? 'outline:2px solid var(--ink);outline-offset:2px' : ''}`} onClick=${() => edit(t, { color: c })}></button>`)}</div><span class="grow"></span>
      <label class="row small"><span class="sub">聊天里提到</span><select class="in s" style="width:150px" value=${t.hint} onChange=${(e) => edit(t, { hint: e.target.value })}>${Object.entries(R.TAG_HINTS).map(([k, n]) => html`<option value=${k}>${n}</option>`)}</select></label>
      <${Check} on=${t.clear} onPick=${(v) => edit(t, { clear: v })}>交完自动摘掉</${Check}><button class="ib" title="删除标签" onClick=${() => put(d.tags.filter((x) => x !== t))}>${icon('trash')}</button></${Line}>`)}</div>
    <button class="btn s" style="justify-self:start" onClick=${() => put([...d.tags, { id: 'new' + Date.now(), name: '新标签', color: 'gray', hint: '', clear: false }])}>${icon('plus')}加一个标签</button>`;
}
function Rules({ d, up }) {
  const Q = { add: ['直接往文件夹里放文件', '归类看文件名和所在子文件夹；拿不准的先登记成「还没归类」，不乱放。'], rename: ['直接改文件名、换位置，或改订单文件夹的名字', '改订单文件夹名，等于改论文题目。'], remove: ['直接删文件', '系统给每个文件留了保护副本（同一块硬盘上不额外占空间），直接删掉也能恢复。整个订单文件夹被删时，任何设置下都不会自动删订单。'] };
  return html`<div><h2>文件夹规则</h2><p class="sub">直接在文件夹里动文件时怎么办</p></div>
    ${Object.entries(R.FOLDER_RULES).map(([k, opts]) => html`<div style="display:grid;gap:7px" key=${k}><b>${Q[k][0]}</b>${Object.entries(opts).map(([v, n]) => html`<label class="tick"><input type="radio" name=${k} checked=${d.folderRules[k] === v} onChange=${() => up({ folderRules: { ...d.folderRules, [k]: v } })} />${n}</label>`)}<span class="dim small">${Q[k][1]}</span></div>`)}
    <div class="small sub" style="display:grid;gap:4px;border-top:1px solid var(--line-soft);padding-top:14px"><b>固定不变的规则</b><span>删除的先进 _回收站</span><span>改新一版，旧版留着</span><span>每天自动备份，留 14 天</span><span>Word 开着的文件改不了名，会提示</span></div>`;
}
/** 一键复制的格式：每个位置选一项，选到已经用过的就两边换位置；底下用真实订单拼给你看 */
function Copies({ d, up }) {
  const list = R.copiesOf(d), put = (l) => up({ copies: l }), edit = (i, p) => put(list.map((c, k) => (k === i ? { ...c, ...p } : c))), opts = R.copyFields(d.fields);
  const pick = (c, j, id) => { const l = c.parts.slice(), k = l.indexOf(id); if (!id) l.splice(j, 1); else { if (k >= 0) l[k] = l[j]; l[j] = id; } return l; };
  const full = (o) => opts.filter((f) => R.copyLine(o, { parts: [f.id], sep: '' }, d.categories)).length, eg = S.orders.filter((o) => o.status !== 'done').sort((a, b) => full(b) - full(a))[0] || S.orders[0];
  return html`<div><h2>一键复制</h2><p class="sub">订单上右键能选用哪一种；第一种也用在 Ctrl+Shift+C 和详情顶上的复制按钮</p></div>
    <div>${list.map((c, i) => html`<div key=${i}><${Line} i=${i} list=${list} put=${put} kind="copy"><span class="num dim">${i + 1}</span>
      ${c.parts.map((id, j) => html`${j > 0 && html`<span class="dim">${c.sep === ' ' ? '空格' : c.sep}</span>`}<select class="in s" style="width:auto" aria-label=${'第 ' + (j + 1) + ' 项'} value=${id} onChange=${(e) => edit(i, { parts: pick(c, j, e.target.value) })}>${opts.map((f) => html`<option value=${f.id}>${R.partName(f.id, d.fields)}</option>`)}<option value="">（去掉这项）</option></select>`)}
      ${c.parts.length < 8 && html`<button class="ib" title="再加一项" onClick=${() => { const f = opts.find((x) => !c.parts.includes(x.id)); if (f) edit(i, { parts: [...c.parts, f.id] }); }}>${icon('plus')}</button>`}<span class="grow"></span>
      <label class="row small"><span class="sub">中间用</span><select class="in s" style="width:84px" value=${c.sep} onChange=${(e) => edit(i, { sep: e.target.value })}>${Object.entries(R.SEPS).map(([k, n]) => html`<option value=${k}>${n}</option>`)}</select></label>
      <button class="ib" title="删除这种格式" disabled=${list.length < 2} onClick=${() => put(list.filter((x) => x !== c))}>${icon('trash')}</button></${Line}>
      ${eg && html`<p class="dim small" style="margin:0 0 10px 34px">例：${R.copyLine(eg, c, d.categories) || '这一单这几项都空着'}</p>`}</div>`)}</div>
    <button class="btn s" style="justify-self:start" disabled=${list.length >= 6} onClick=${() => put([...list, { parts: ['code', 'major'], sep: '-' }])}>${icon('plus')}加一种格式</button>`;
}
function Members() {
  const [list, setList] = useState([]), [n, setN] = useState({ name: '', password: '' });
  const call = async (...a) => { const r = await run(() => api(...a)); if (r) setList(r.members); return r; };
  useEffect(() => { call('GET', '/members'); }, []);
  const add = async () => { if (await call('POST', '/members', { ...n, perms: { edit: true } })) { toast(`已添加 ${n.name}`); setN({ name: '', password: '' }); } };
  return html`<div><h2>成员与权限</h2><p class="sub">每人一个账号，没勾「查看金额」就看不到金额</p></div>
    <div>${list.map((m) => html`<div class="ln" key=${m.id} style="flex-wrap:wrap"><b style="min-width:90px">${m.name}</b>${m.admin ? html`<span class="dim small">管理员，全部权限</span>` : Object.entries(R.PERMS).map(([k, t]) => html`<${Check} on=${m.perms[k]} onPick=${(v) => call('PATCH', '/members/' + m.id, { perms: { ...m.perms, [k]: v } })}>${t}</${Check}>`)}<span class="grow"></span>
      <button class="btn s" onClick=${() => modal(() => html`<${NewPass} m=${m} onSave=${async (p) => { if (await call('PATCH', '/members/' + m.id, { password: p })) { closeModal(); toast('密码已改，需要重新登录'); } }} />`)}>改密码</button>
      ${!m.admin && html`<button class="ib" title="移除成员" onClick=${async () => { if (await confirm('移除成员', `移除后「${m.name}」马上无法连接，之前登记的内容都保留。`, '移除', true)) call('DELETE', '/members/' + m.id); }}>${icon('trash')}</button>`}</div>`)}${!list.length && html`<p class="dim">还没有成员</p>`}</div>
    <div class="row"><input class="in s" placeholder="名字" value=${n.name} onInput=${(e) => setN({ ...n, name: e.target.value })} /><input class="in s" type="password" autocomplete="new-password" placeholder="密码，至少 6 位" value=${n.password} onInput=${(e) => setN({ ...n, password: e.target.value })} /><button class="btn s main" disabled=${!n.name.trim() || n.password.length < 6} onClick=${add}>添加成员</button></div>`;
}
function NewPass({ m, onSave }) { const [p, setP] = useState(''); return html`<${Modal} title=${`改「${m.name}」的密码`} w=${400} foot=${html`<button class="btn" onClick=${closeModal}>取消</button><button class="btn main" disabled=${p.length < 6} onClick=${() => onSave(p)}>保存</button>`}><input class="in" type="password" autocomplete="new-password" placeholder="新密码，至少 6 位" value=${p} onInput=${(e) => setP(e.target.value)} /></${Modal}>`; }

function Look() {
  const T = window.Theme, [, tick] = useState(0), pick = (k, v) => { T.set(k, v); tick((n) => n + 1); };
  return html`<div><h2>外观配色</h2><p class="sub">只影响这台电脑</p></div>
    <div class="pals">${T.PALETTES.map(([id, name, main, side]) => html`<button key=${id} class=${'pal' + (T.now.palette === id ? ' on' : '')} aria-pressed=${T.now.palette === id} onClick=${() => pick('palette', id)}><span class="pv"><i style=${`background:${side}`}></i><i><u></u><u></u><b style=${`background:${main}`}></b></i></span>${name}</button>`)}</div>
    <label class="row"><span style="width:70px" class="sub">明暗</span><${Seg} value=${T.now.mode} options=${[['', '跟随系统'], ['light', '浅色'], ['dark', '深色']]} onPick=${(v) => pick('mode', v)} /></label>`;
}
function Local() {
  const [info, setInfo] = useState(null);
  useEffect(() => { desk?.info().then(setInfo); }, []);
  const opt = async (p) => setInfo(await desk.setOption(p));
  return html`<h2>这台电脑</h2>
    ${info && html`<div class="row"><span style="width:110px" class="sub">归档目录</span><span class="grow clip" style="user-select:text" title=${info.root}>${info.root}</span><button class="btn s" onClick=${() => desk.openRoot()}>${icon('folder')}打开</button><button class="btn s" onClick=${async () => { if (await confirm('换一个归档目录', '现在的目录和里面的数据都原样留着，随时可以再选回来。', '继续')) desk.setup(); }}>更改</button></div>
      <p class="dim small">换电脑时，把这个文件夹拷过去就行</p>
      <div class="row"><span style="width:110px" class="sub">启动</span><${Check} on=${info.autostart} onPick=${(v) => opt({ autostart: v })}>开机自动在后台启动</${Check}></div>
      <div class="row"><span style="width:110px" class="sub">关闭窗口</span><${Check} on=${info.tray} onPick=${(v) => opt({ tray: v })}>关闭后留在右下角继续归档</${Check}></div>
      <div class="row"><span style="width:110px" class="sub">快捷键</span><${Check} on=${info.hotkey} onPick=${(v) => opt({ hotkey: v })}>截图后，按 <kbd>Ctrl</kbd> <kbd>Alt</kbd> <kbd>Q</kbd> 直接收进来</${Check}></div>
      ${info.hotkey && !info.hotkeyOk && html`<p class="small" style="color:var(--c-amber)">快捷键被占用</p>`}
      <p class="dim small">案头 ${info.version}</p>`}`;
}

// ---------- 导入已有文件夹 ----------
export const openScan = () => modal(() => html`<${Scan} />`);
function Scan() {
  const [list, setList] = useState(null), [on, setOn] = useState(new Set()), [done, setDone] = useState(false), [busy, setBusy] = useState(false);
  useEffect(() => { run(() => api('GET', '/scan')).then((r) => { setList(r ? r.folders : []); if (r) setOn(new Set(r.folders.filter((f) => f.code).map((f) => f.folder))); }); }, []);
  const go = async () => { setBusy(true); const r = await run(() => api('POST', '/scan', { folders: [...on], done })); setBusy(false); if (r) { closeModal(); await load(); toast(`已登记 ${r.count} 单，文件都留在原处`); } };
  const flip = (f) => { const s = new Set(on); s.has(f) ? s.delete(f) : s.add(f); setOn(s); };
  return html`<${Modal} title="导入已有文件夹" w=${920} foot=${html`<${Check} on=${done} onPick=${setDone}>这些是旧单，直接标为已完结</${Check}><span class="grow"></span><button class="btn" onClick=${closeModal}>取消</button><button class="btn main" disabled=${busy || !on.size} onClick=${go}>${busy ? '正在登记…' : `登记 ${on.size} 单`}</button>`}>
    ${!list ? html`<p class="dim">正在查找…</p>` : !list.length ? html`<div class="empty"><h2>没有找到还没登记的文件夹</h2><p>把旧订单文件夹放进归档目录，再回到这里</p></div>`
    : html`<p class="sub" style="margin-bottom:10px">只登记，不移动、不改名</p><div class="scroll" style="max-height:52vh"><table class="tbl"><thead><tr><th><input type="checkbox" aria-label="全选" checked=${on.size === list.length} onChange=${(e) => setOn(new Set(e.target.checked ? list.map((f) => f.folder) : []))} /></th><th>专业类型</th><th>编号</th><th>专业</th><th>题目</th><th>对接日期</th><th>备注</th></tr></thead>
      <tbody>${list.map((f) => html`<tr key=${f.folder} class="go" onClick=${() => flip(f.folder)}><td><input type="checkbox" aria-label=${f.title} checked=${on.has(f.folder)} onClick=${(e) => { e.stopPropagation(); flip(f.folder); }} /></td><td>${f.category}${f.isNewCategory && html`<span class="dim small">（新）</span>`}</td><td class="num">${f.code}</td><td>${f.major}</td><td>${f.title}</td><td class="num">${f.intakeDate}</td><td class="sub">${f.note}<${Locs} only="find" w=${{ folder: f.folder }} /></td></tr>`)}</tbody></table></div>`}</${Modal}>`;
}
