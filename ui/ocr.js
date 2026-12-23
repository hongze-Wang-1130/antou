/* 认截图里的字：活都在 ocr/worker.js 里干，不卡界面；几分钟不用就关掉，省内存 */
let w = null, n = 0, idle = 0; const wait = new Map();
const stop = () => { w?.terminate(); w = null; };
function ask(blob) {
  if (!w) {
    w = new Worker('/ocr/worker.js', { type: 'module' });
    w.onmessage = ({ data }) => { const p = wait.get(data.id); wait.delete(data.id); data.error ? p?.[1](new Error(data.error)) : p?.[0](data); if (!wait.size) { clearTimeout(idle); idle = setTimeout(stop, 240000); } };
    w.onerror = (e) => { stop(); for (const p of wait.values()) p[1](new Error(e.message || '识别组件没能启动')); wait.clear(); };
  }
  clearTimeout(idle);
  return new Promise((ok, no) => { wait.set(++n, [ok, no]); w.postMessage({ id: n, blob }); });
}
export const warm = () => ask(null).catch(() => {});
export const readShot = (blob) => ask(blob);
