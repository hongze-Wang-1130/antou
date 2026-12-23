/* 上传：拖进来 → 猜分类、拟好文件名 → 确认 → 传给主机归档 */
import { html, useState, S, R, set, api, run, toast, modal, closeModal, Modal, icon, Check, catOf, orderOf, putOrder, can, blocked, newBatch, noteStep, backBtn, findBtn } from './core.js';

export const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');

/** 读出拖进来的文件，文件夹会展开。返回 [{file, path}]，path 是相对路径 */
export async function readDrop(dt) {
  const entries = [...dt.items].map((i) => i.webkitGetAsEntry?.()).filter(Boolean);
  if (!entries.some((e) => e.isDirectory)) return { list: [...dt.files].map((file) => ({ file, path: file.name })), skipped: 0 };
  const list = []; let skipped = 0;
  const go = async (e, base) => {
    const p = base + e.name;
    if (e.isFile) { if (R.IGNORE_FILE.test(e.name)) return; list.push({ file: await new Promise((ok, no) => e.file(ok, no)), path: p }); return; }
    if (R.IGNORE_DIR.test(e.name)) { skipped++; return; }
    const rd = e.createReader();
    for (;;) { const part = await new Promise((ok, no) => rd.readEntries(ok, no)); if (!part.length) break; for (const x of part) await go(x, p + '/'); }
  };
  for (const e of entries) await go(e, '');
  return { list, skipped };
}

let uid = 0, chain = Promise.resolve();
function send(orderId, item, b) {
  const u = { id: ++uid, name: item.file.name, pct: 0 };
  set({ uploads: [...S.uploads, u] });
  const job = chain.then(() => new Promise((ok, no) => {
    const x = new XMLHttpRequest();
    x.open('PUT', `/api/orders/${orderId}/files?` + new URLSearchParams({ type: item.type, name: item.file.name, subdir: item.subdir || '', rename: item.rename ? '1' : '', done: item.done ? '1' : '', mtime: String(item.file.lastModified || ''), b }));
    x.setRequestHeader('x-orderdesk', '1');
    x.upload.onprogress = (e) => { if (e.lengthComputable) { u.pct = Math.floor(e.loaded / e.total * 100); set({}); } };
    x.onload = () => { let d = {}; try { d = JSON.parse(x.responseText); } catch { /* 空响应 */ } x.status < 300 ? (noteStep(b), ok(d)) : no(new Error(d.error || '上传失败')); };
    x.onerror = () => no(new Error(`${item.file.name} 上传失败，检查网络或文件是否被占用`));
    x.send(item.file);
  })).finally(() => set({ uploads: S.uploads.filter((v) => v !== u) }));
  chain = job.catch(() => {});
  return job;
}

/** 已知分类、且不用再确认时直接上传 */
export async function uploadNow(orderId, items) {
  if (blocked()) return;
  if (!can('edit')) return toast('你没有「登记和修改」的权限', { bad: true });
  const done = [], bad = [], b = newBatch();
  await Promise.all(items.map((i) => send(orderId, i, b).then((f) => done.push(f), (e) => bad.push(e.message))));
  if (bad.length) toast(bad[0] + (bad.length > 1 ? `（共 ${bad.length} 个没传成）` : ''), { bad: true });
  if (done.length) toast(done.length === 1 ? `已归档：${done[0].type} / ${done[0].name}` : `已归档 ${new Set(items.map((i) => i.pack || i)).size} 项`, { ...backBtn(b), ...findBtn(done[0].id) });
  return done;
}

/** 接收一次拖放。给了 type 就直接归到那一类，否则弹窗确认分类 */
export async function dropTo(order, dt, type) {
  if (blocked()) return;
  if (!can('edit')) return toast('你没有「登记和修改」的权限', { bad: true });
  const r = await run(() => readDrop(dt));
  if (r) start(order, r.list, r.skipped, type);
}
export function pickFiles(order, type) {
  const i = document.createElement('input');
  i.type = 'file'; i.multiple = true;
  i.onchange = () => start(order, [...i.files].map((file) => ({ file, path: file.name })), 0, type);
  i.click();
}
function start(order, list, skipped, type) {
  if (!list.length) return toast('没有可上传的文件');
  if (skipped) toast('已跳过 node_modules、.git 这类不用归档的文件夹');
  const types = typesOf(order);
  const packs = {};
  for (const { path } of list) if (path.includes('/')) (packs[path.split('/')[0]] ||= []).push(path);
  for (const n in packs) packs[n] = R.guessPack(n, packs[n], types);
  const items = list.map(({ file, path }) => {
    const parts = path.split('/'); parts.pop();
    return { file, pack: parts[0] || '', subdir: parts.join('/'), type: type || (parts.length ? packs[parts[0]] : R.guessType(path, types, true)), rename: !parts.length, done: true };
  });
  if (type && items.length <= 20) return uploadNow(order.id, items);
  modal(() => html`<${Confirm} order=${order} items=${items} types=${placesOf(order)} />`);
}
/** 这一单能做的项目：类型里常用的、这一单自己加的、文件夹里已经有的 */
export const typesOf = (o) => [...new Set([...(catOf(o)?.types || []), ...Object.keys(o.items || {}).filter((t) => o.items[t] !== 'none'), ...Object.keys(o.files || {})])].filter((t) => t && !R.isRef(t));
/** 能放文件的地方：项目，加上下发文件、参考资料 */
export const placesOf = (o) => [...typesOf(o), R.GIVEN, ...Object.keys(o.files || {}).filter((t) => R.isRef(t) && t !== R.GIVEN)];
/** 同一个学校、同一个专业的其他单子要过，这一单还没有的 */
export function hintsOf(o, has) {
  const m = new Map();
  for (const x of S.orders) {
    const w = x.id === o.id ? 0 : (o.extra?.school && x.extra.school === o.extra.school ? 2 : 0) + (o.major && x.major === o.major ? 1 : 0);
    if (w) for (const [t, s] of Object.entries(x.items)) if (s !== 'none' && !has.includes(t)) m.set(t, (m.get(t) || 0) + w);
  }
  return [...m].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([t]) => t);
}
/** 选分类，没有合适的当场写一个 */
function TypePick({ value, types, onPick }) {
  const [own, setOwn] = useState(false);
  if (own) return html`<input class="in s" maxlength="20" placeholder="新分类的名字" value=${value} onInput=${(e) => onPick(R.cleanName(e.target.value, 20))} ref=${(i) => i && !i.dataset.f && (i.dataset.f = 1, i.focus())} />`;
  return html`<select class=${'in s' + (value ? '' : ' ask')} value=${value} onChange=${(e) => { if (e.target.value === '+') { setOwn(true); onPick(''); } else onPick(e.target.value); }}>${!value && html`<option value="">选一类…</option>`}${types.map((t) => html`<option value=${t}>${t}</option>`)}<option value="+">＋ 新分类…</option></select>`;
}

function Confirm({ order, items, types }) {
  const [list, setList] = useState(items), [rename, setRename] = useState(true), [done, setDone] = useState(true);
  const total = list.reduce((n, i) => n + i.file.size, 0), rows = [...new Map(list.map((i) => [i.pack || i, i])).values()]; // 文件夹收成一行
  const inPack = (p) => list.filter((x) => x.pack === p).length, put = (i, t) => setList(list.map((x) => (x === i || (i.pack && x.pack === i.pack) ? { ...x, type: t } : x)));
  const go = () => { closeModal(); uploadNow(order.id, list.map((i) => ({ ...i, rename: rename && i.rename, done }))); };
  return html`<${Modal} title=${`归档到「${order.client || R.orderName(order)}」`} w=${720} foot=${html`<span class="dim small grow">${rows.length} 项，${(total / 1048576).toFixed(1)} MB</span><button class="btn" onClick=${closeModal}>取消</button><button class="btn main" disabled=${list.some((i) => !i.type)} onClick=${go}>上传</button>`}>
    <p class="sub clip" style="margin-bottom:10px">${order.folder.replace(/\//g, ' / ')}</p>
    ${html`<table class="tbl"><thead><tr><th>文件</th><th style="width:150px">放进</th><th>存成</th></tr></thead><tbody>${rows.map((i, k) => html`<tr key=${k}><td class="clip" style="max-width:200px" title=${i.pack || i.file.name}>${i.pack ? html`${icon('folder')} ${i.pack}` : i.file.name}</td>
      <td><${TypePick} value=${i.type} types=${types} onPick=${(t) => put(i, t)} /></td>
      <td class="sub">${i.pack ? `原样放进去，${inPack(i.pack)} 个文件` : rename && i.rename && i.type ? R.archiveName(i.file.name, i.type, order, R.fileDay(i.file.lastModified)) : i.file.name}</td></tr>`)}</tbody></table>`}
    <div class="row wrap" style="gap:20px;margin-top:14px"><${Check} on=${rename} onPick=${setRename}>自动改名</${Check}><${Check} on=${done} onPick=${setDone}>标为已完成</${Check}></div>
  </${Modal}>`;
}

/** 让任意元素能接文件：展开到属性上。label 是拖到上面时显示的字 */
export function dropProps(order, label, type) {
  const off = (e) => e.currentTarget.classList.remove('drop-on');
  return {
    'data-drop': label,
    onDragOver: (e) => { if (hasFiles(e)) { e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = 'copy'; e.currentTarget.classList.add('drop-on'); } },
    onDragLeave: (e) => { if (!e.currentTarget.contains(e.relatedTarget)) off(e); },
    onDrop: (e) => { if (hasFiles(e)) { e.preventDefault(); e.stopPropagation(); off(e); dropTo(order, e.dataTransfer, type); } },
  };
}
export async function restoreFile(id, orderId) { await run(() => api('POST', `/files/${id}/restore`, {})); const o = orderOf(orderId); if (o) putOrder({ ...o }); }
