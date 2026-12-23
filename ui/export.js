/* 导出表格：哪些订单、哪些列，自己选。上次选的列会记住 */
import { html, useState, S, R, api, run, toast, modal, closeModal, Modal, Seg, Check, fieldsOn, keep, today } from './core.js';

const MORE = [['_asks', '学生要的'], ['_status', '状态'], ['_folder', '文件夹位置']];
/** seen 表里现在看到的订单；part 选中的订单；partCols 框选的那几列；cols 表里显示的列；align 对齐 */
export const openExport = (p) => modal(() => html`<${Export} ...${p} />`);
function Export({ seen, part, partCols, cols, align }) {
  const all = [...fieldsOn().map((f) => [f.id, f.name]), ...MORE], order = [...cols, ...all.map(([id]) => id).filter((id) => !cols.includes(id))];
  const [scope, setScope] = useState(part ? 'part' : 'seen'), [pick, setPick] = useState(() => new Set(partCols || keep.get('xcols', null) || cols)), [busy, setBusy] = useState(false);
  const ids = { part, seen, all: S.orders.map((o) => o.id) }[scope], on = order.filter((id) => pick.has(id) && all.some(([x]) => x === id)), name = Object.fromEntries(all);
  const same = on.length === cols.length && cols.every((id) => pick.has(id));
  const go = async () => {
    setBusy(true); const b = await run(() => api('POST', '/export', { ids, fields: on, align })); setBusy(false); if (!b) return;
    if (!partCols) keep.set('xcols', same ? null : on); // 和表格一样的就不记，以后表格换了列，导出也跟着换
    const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = `订单 ${today()}.xlsx`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    closeModal(); toast(`导出了 ${ids.length} 单、${on.length} 列`);
  };
  return html`<${Modal} title="导出表格" w=${560} foot=${html`<button class="btn" onClick=${closeModal}>取消</button><button class="btn main" disabled=${busy || !ids.length || !on.length} onClick=${go}>导出 ${ids.length} 单、${on.length} 列</button>`}>
    <div style="display:grid;gap:18px"><div class="field"><span>哪些订单</span><div><${Seg} value=${scope} options=${[...(part ? [['part', `选中的 ${part.length} 单`]] : []), ['seen', `表里现在的 ${seen.length} 单`], ['all', `全部 ${S.orders.length} 单`]]} onPick=${setScope} /></div>${!part && html`<span class="dim small">先在表里勾选或框选，就能只导那几单</span>`}</div>
      <div class="field"><div class="row"><span class="grow">哪些列</span><button class="btn s ghost" disabled=${same} onClick=${() => setPick(new Set(cols))}>和表格一样</button><button class="btn s ghost" onClick=${() => setPick(new Set(order))}>全选</button><button class="btn s ghost" onClick=${() => setPick(new Set())}>全不选</button></div>
        <div class="xcols">${order.filter((id) => name[id]).map((id) => html`<${Check} key=${id} on=${pick.has(id)} onPick=${(x) => { setPick((old) => { const n = new Set(old); if (x) n.add(id); else n.delete(id); return n; }); }}>${name[id]}</${Check}>`)}</div></div></div></${Modal}>`;
}
