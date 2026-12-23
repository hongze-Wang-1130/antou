'use strict';
/* 文件在哪儿、怎么复制走。界面只说「哪个文件 / 哪一单的哪个文件夹」，路径一律在这里查，页面指定不了任意位置。
   复制用的是 Windows 剪贴板里真正的「文件」格式，和在文件夹里按 Ctrl+C 一样，微信、企业微信、文件夹里都能粘贴。 */
const fs = require('node:fs'), path = require('node:path');
const R = require('../ui/rules.js');

/** w：{file} 一个文件 ｜ {order, type, name} 一单的文件夹或里面的分类、程序包 ｜ {folder} 归档目录里还没登记的文件夹。删掉的给回收站里的位置 */
function whereIs(store, w) {
  const inOrder = (o, ...p) => store.abs(o.deleted && o.trash ? o.trash : o.folder, ...p);
  if (w?.file) { const f = store.fileRow(w.file, true); return f.deleted ? (f.trash ? store.abs(f.trash) : '') : inOrder(store.row(f.order_id, true), f.type, f.subdir, f.name); }
  if (w?.order) return inOrder(store.row(w.order, true), R.cleanSubdir([w.type, w.name].filter(Boolean).join('/')));
  if (w?.folder) return store.abs(String(w.folder));
  return '';
}
/** 原来的位置不在了：往上找最近的、还在的文件夹（不超出归档目录） */
function nearest(store, p) {
  const root = store.abs(); let d = p ? path.dirname(p) : root;
  while (d.length > root.length && !fs.existsSync(d)) d = path.dirname(d);
  return d;
}

let api;
function load() {
  if (api !== undefined) return api;
  try {
    const koffi = require('koffi'), u = koffi.load('user32.dll'), k = koffi.load('kernel32.dll');
    api = {
      open: u.func('bool __stdcall OpenClipboard(intptr_t h)'), empty: u.func('bool __stdcall EmptyClipboard()'), close: u.func('bool __stdcall CloseClipboard()'),
      put: u.func('void* __stdcall SetClipboardData(uint32_t f, void* h)'), name: u.func('uint32_t __stdcall RegisterClipboardFormatW(str16 s)'),
      alloc: k.func('void* __stdcall GlobalAlloc(uint32_t f, size_t n)'), lock: k.func('void* __stdcall GlobalLock(void* h)'), unlock: k.func('bool __stdcall GlobalUnlock(void* h)'), free: k.func('void* __stdcall GlobalFree(void* h)'),
      write: k.func('void __stdcall RtlMoveMemory(void* to, const uint8_t* from, size_t n)'),
    };
  } catch (e) { api = null; load.error = e; }
  return api;
}
/** 「文件」格式的内容：固定的 20 字节开头，后面是一个个路径 */
function dropList(paths) { const head = Buffer.alloc(20); head.writeUInt32LE(20, 0); head.writeUInt32LE(1, 16); return Buffer.concat([head, Buffer.from(paths.join('\0') + '\0\0', 'utf16le')]); }
/** 把文件放进剪贴板。hwnd：自己窗口的句柄（Windows 要求写剪贴板的得是一个窗口） */
async function copyFiles(paths, hwnd) {
  const a = load(); if (!a) throw new Error('这台电脑上复制不了，点旁边的「找到它」到文件夹里复制');
  // 别的程序可能正好在用剪贴板，等一下再试
  let ok = false; for (let i = 0; i < 12 && !(ok = a.open(hwnd)); i++) await new Promise((r) => setTimeout(r, 40));
  if (!ok) throw new Error('剪贴板正被别的程序占用，再点一次');
  const put = (fmt, buf) => { const h = a.alloc(0x42, buf.length); if (!h) return false; const p = a.lock(h); if (!p) { a.free(h); return false; } a.write(p, buf, buf.length); a.unlock(h); if (a.put(fmt, h)) return true; a.free(h); return false; };
  try {
    a.empty();
    if (!put(15, dropList(paths))) throw new Error('没有复制成，再点一次');
    const copy = Buffer.alloc(4); copy.writeUInt32LE(1); put(a.name('Preferred DropEffect'), copy); // 说明是复制，不是剪切
  } finally { a.close(); }
}
module.exports = { whereIs, nearest, dropList, copyFiles, load };
