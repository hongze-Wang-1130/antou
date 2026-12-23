'use strict';
/* 界面和桌面程序之间的桥：只开放下面这些功能，页面拿不到 Node 和文件系统 */
const { contextBridge, ipcRenderer: ipc } = require('electron');
const on = (ch) => (fn) => { ipc.on(ch, (_e, v) => fn(v)); };

if (location.protocol === 'file:') {
  contextBridge.exposeInMainWorld('setup', { info: () => ipc.invoke('setup:info'), pick: () => ipc.invoke('setup:pick'), go: (p) => ipc.invoke('setup:go', p), back: () => ipc.invoke('setup:back') });
  contextBridge.exposeInMainWorld('desk', { theme: (t) => ipc.send('theme', t) });
} else {
  // 个人习惯另存一份：换了端口（浏览器存储会变空）时自动补回来
  const snap = () => { const o = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.startsWith('od.')) o[k] = localStorage.getItem(k); } return o; };
  let last = '';
  try { if (!Object.keys(snap()).length) for (const [k, v] of Object.entries(ipc.sendSync('prefs:get') || {})) if (k.startsWith('od.') && typeof v === 'string') localStorage.setItem(k, v); last = JSON.stringify(snap()); } catch { /* 没有就从默认开始 */ }
  const keep = () => { const o = snap(), s = JSON.stringify(o); if (s !== last) { last = s; ipc.send('prefs:set', o); } };
  let soon = 0; // 界面上一改就存，不等定时：改完马上退出也记得住
  setInterval(keep, 3000); addEventListener('pagehide', keep); addEventListener('blur', keep);

  contextBridge.exposeInMainWorld('desk', {
    remember: () => { clearTimeout(soon); soon = setTimeout(keep, 120); },
    openFile: (id) => ipc.invoke('file:open', id), find: (w) => ipc.invoke('place:show', w), copy: (w) => ipc.invoke('place:copy', w), revealOrder: (id) => ipc.invoke('order:reveal', id), openDir: (id, type, name) => ipc.invoke('dir:open', id, type, name), openRoot: () => ipc.invoke('root:open'),
    dragFile: (id) => ipc.send('file:drag', id), info: () => ipc.invoke('info'), setOption: (p) => ipc.invoke('option', p), setup: () => ipc.invoke('setup'),
    theme: (t) => ipc.send('theme', t), notify: (n) => ipc.send('notify', { title: String(n.title), body: String(n.body || '') }),
    onCapture: on('capture'), onOpenCapture: on('open-capture'),
  });
}
