/* 入口：登录、侧栏、页面切换 */
import { html, render, useState, useEffect, S, R, desk, useS, set, api, load, listen, Layers, icon, keep, can, lock, undoLast, redoLast } from './core.js';
import { Board, CheckRound } from './board.js';
import { Grid, getView, setView } from './grid.js';
import { Data } from './data.js';
import { History } from './history.js';
import { Settings } from './settings.js';
import { Drawer } from './detail.js';
import { openCapture, collect, collectShot, brief, picsIn } from './capture.js';
import { openCat, catMenu } from './cats.js';

function Login() {
  const [f, setF] = useState({ name: keep.get('name', ''), password: '' }), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const go = async (e) => { e.preventDefault(); setBusy(true); setErr(''); try { await api('POST', '/login', f); keep.set('name', f.name); if (await load()) listen(); } catch (x) { setErr(x.message); } setBusy(false); };
  return html`<div class="login"><form onSubmit=${go}><div class="brand"><img src="icon.svg" alt="" />案头</div>
    <label class="field"><span>名字</span><input class="in" autocomplete="username" value=${f.name} onInput=${(e) => setF({ ...f, name: e.target.value })} /></label><label class="field"><span>密码</span><input class="in" type="password" autocomplete="current-password" value=${f.password} onInput=${(e) => setF({ ...f, password: e.target.value })} /></label>
    ${err && html`<p class="danger small" role="alert">${err}</p>`}<button class="btn main" disabled=${busy || !f.name || !f.password}>登录</button></form></div>`;
}
function Side() {
  const s = S, v = getView(), active = s.orders.filter((o) => o.status !== 'done'), first = s.settings.tags[0], hot = first ? active.filter((o) => R.tagsOf(o, [first]).length).length : 0;
  const go = (page) => set({ page, detail: null });
  const N = [['board', '工作台', 'board', hot], ['table', '订单表', 'table', active.length], ['data', '数据', 'data'], ['history', '改动记录', 'clock'], ['settings', '设置', 'gear']];
  const on = (k) => s.page === k || (k === 'board' && s.page === 'check');
  return html`<aside class="side"><div class="brand"><img src="icon.svg" alt="" /><b>案头</b><small>订单与文件</small></div>
    ${N.map(([k, n, i, c]) => html`<button class=${'nav' + (on(k) ? ' on' : '')} onClick=${() => { if (k === 'table') setView({ cat: '' }); go(k); }}>${icon(i)}<span>${n}</span>${c > 0 && html`<span class=${'n' + (k === 'board' ? ' hot' : '')}>${c}</span>`}</button>`)}
    <h3><span class="grow">专业类型</span>${can('settings') && html`<button class="ib" title="新增专业类型" onClick=${() => openCat()}>${icon('plus')}</button>`}</h3><div class="cats">${s.settings.categories.map((c) => { const n = active.filter((o) => o.category === c.id).length; return html`<button key=${c.id} class=${'nav' + (s.page === 'table' && v.cat === c.id ? ' on' : '')} onClick=${() => { setView({ cat: c.id }); go('table'); }} title=${can('settings') ? '右键可以改名、排序、删除' : ''} onContextMenu=${(e) => { e.preventDefault(); if (can('settings')) catMenu({ left: e.clientX, right: e.clientX, top: e.clientY, bottom: e.clientY - 4 }, c); }}><span class="clip">${c.name}</span>${n > 0 && html`<span class="n">${n}</span>`}</button>`; })}</div>
    ${s.locked && html`<button class="lockd" onClick=${() => lock(false)}>${icon('lock')}<span class="grow">已锁定，只能看</span><b>解锁</b></button>`}<div class="foot"><span class=${'live' + (!s.online ? ' off' : '')}>${!s.online ? '断开了，正在重连' : desk ? '文件夹自动归档中' : '已连接'}</span>
      ${desk && html`<button onClick=${() => desk.openRoot()}>打开归档目录</button>`}<span>${!desk ? html`${s.me.name} · <button onClick=${async () => { await api('POST', '/logout', {}); set({ me: null }); }}>退出</button>` : ''}</span></div></aside>`;
}
const PAGES = { board: Board, check: CheckRound, table: Grid, data: Data, history: History, settings: Settings };
function App() {
  const s = useS();
  if (!s.ready) return null;
  if (!s.me) return s.online ? html`<${Login} /><${Layers} />` : html`<div class="login"><form onSubmit=${(e) => { e.preventDefault(); location.reload(); }}><h2>${desk ? '程序没有响应' : '连不上'}</h2><p class="sub">${desk ? '点重试，或退出后重新打开' : '检查网络和主机'}</p><button class="btn main">重试</button></form></div>`;
  const P = PAGES[s.page];
  return html`<div class="shell"><${Side} /><main class="view"><${P} key=${s.page} /></main></div>${s.detail && html`<${Drawer} />`}${s.wall && html`<${Data} wall />`}<${Layers} />`;
}
if (desk) {
  document.documentElement.classList.add('desk');
  // 快捷键收下聊天：先攒进收件箱，用系统通知说一声识别成了什么，不打断手上的聊天
  desk.onCapture(async ({ text, group, image }) => {
    if (!S.me) return;
    let c = null, why = '';
    if (image) { try { const r = await collectShot(new File([image], 'image.png', { type: 'image/png' }), group); c = r.chunk; why = r.why; group = c?.group || group; } catch (e) { why = '没能识别：' + e.message; } } else c = collect(text, group);
    desk.notify(c ? { title: `已收下${group ? `「${group}」` : ''}，共 ${S.inbox.length} 段待核对`, body: brief(c) } : { title: why || (text.trim() ? '这段已经收过了' : '剪贴板里没有图'), body: why || text.trim() ? '' : '先给聊天截一张图，再按快捷键' });
  });
  desk.onOpenCapture(() => { if (S.me && !S.modals.length) openCapture(); });
}
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && S.wall) set({ wall: false }); });
// 拖偏了也不要让浏览器把文件打开、把页面顶掉
for (const t of ['dragover', 'drop']) addEventListener(t, (e) => e.preventDefault());
// 在哪一页都能 Ctrl+Z 撤销、Ctrl+Y 重做；正在打字时还是撤销打的字
addEventListener('keydown', (e) => {
  if (!S.me || e.defaultPrevented || !(e.ctrlKey || e.metaKey) || e.altKey || S.modals.length || S.pop || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
  const k = e.key.toLowerCase();
  if (k === 'z' && !e.shiftKey) { e.preventDefault(); undoLast(); } else if (k === 'y' || k === 'z') { e.preventDefault(); redoLast(); }
});
// 编辑之外按 Ctrl+Shift+M 贴聊天截图
addEventListener('keydown', (e) => { if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'm' && S.me && !S.modals.length) { e.preventDefault(); openCapture(); } });
// 截了图，在表里直接 Ctrl+V 也行，不用先点按钮
addEventListener('paste', (e) => { if (!S.me || S.modals.length || S.pop || S.detail || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return; const l = picsIn(e); if (l.length) { e.preventDefault(); openCapture(l); } });
render(html`<${App} />`, document.getElementById('app'));
load().then((ok) => ok && listen());
