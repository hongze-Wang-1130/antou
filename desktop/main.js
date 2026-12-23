'use strict';
/* 案头 桌面程序：全部在本机运行。窗口里的界面由程序内部的服务提供，只监听 127.0.0.1，别的电脑连不进来。 */
const { app, BrowserWindow, Tray, Menu, ipcMain, shell, dialog, globalShortcut, clipboard, Notification, nativeTheme, nativeImage, session } = require('electron');
const fs = require('node:fs'), path = require('node:path'), { pathToFileURL } = require('node:url');
const R = require('../ui/rules.js');
const { Server, Store } = require('../server/http.js');
const { foreground, groupOf, load: loadForeground } = require('./foreground.js');
const { whereIs, nearest, copyFiles } = require('./place.js');

const NAME = '案头', PORT = 47815, HOTKEY = 'Control+Alt+Q', ICON = path.join(__dirname, 'icon.ico');
const SETUP = pathToFileURL(path.join(__dirname, 'setup.html')).href;
// 能直接用默认程序打开的文件。别的（尤其是程序和脚本）只在文件夹里选中，不替用户运行
const OPENABLE = /\.(docx?|docm|dotx?|wps|wpt|rtf|txt|md|csv|xlsx?|xlsm|et|ett|pptx?|ppsx?|pptm|dps|dpt|pdf|caj|kdh|ofd|png|jpe?g|gif|bmp|webp|tiff?|svg|psd|ai|zip|rar|7z|dwg|dxf|rvt|skp|mp4|mov|avi|mp3|wav|vsdx?|xmind|drawio)$/i;

if (process.env.ANTOU_DATA) app.setPath('userData', path.resolve(process.env.ANTOU_DATA)); // 测试用：不碰正式配置
else app.setPath('userData', path.join(app.getPath('appData'), 'AnTou'));
app.setAppUserModelId('cn.antou.desk');
if (!app.requestSingleInstanceLock()) app.quit();
else start();

function start() {
  const file = (n) => path.join(app.getPath('userData'), n);
  const readJson = (n) => { try { return JSON.parse(fs.readFileSync(file(n), 'utf8')); } catch { return {}; } };
  const writeJson = (n, v) => { try { fs.mkdirSync(path.dirname(file(n)), { recursive: true }); fs.writeFileSync(file(n) + '.tmp', JSON.stringify(v, null, 1)); fs.renameSync(file(n) + '.tmp', file(n)); } catch (e) { log(e); } };
  const log = (m) => { try { const f = file('日志.txt'); if (fs.existsSync(f) && fs.statSync(f).size > 2e6) fs.renameSync(f, f + '.old'); fs.appendFileSync(f, `${new Date().toLocaleString('zh-CN')} ${m?.stack || m}\n`); } catch { /* 写不了日志也不影响使用 */ } };
  process.on('uncaughtException', log); process.on('unhandledRejection', log);

  let cfg = { root: '', name: '', autostart: false, hotkey: true, tray: true, ...readJson('config.json') };
  const save = (p) => { cfg = { ...cfg, ...p }; writeJson('config.json', cfg); };
  let win = null, tray = null, store = null, server = null, base = '', token = '', quitting = false, hotkeyOk = false, problem = '';

  // ---------- 归档目录 ----------
  const HAS_DATA = (root) => fs.existsSync(path.join(root, '_系统数据', 'orders.db'));
  /** 选的文件夹能不能用；返回 {root, kind, note, warn} 或 {error} */
  function check(dir) {
    if (!dir || !path.isAbsolute(dir)) return { error: '选一个文件夹' };
    let root = path.resolve(dir);
    const low = root.toLowerCase() + path.sep, under = (p) => p && low.startsWith(path.resolve(p).toLowerCase() + path.sep);
    if (['SystemRoot', 'ProgramFiles', 'ProgramFiles(x86)', 'ProgramData'].some((k) => under(process.env[k])) || under(path.dirname(app.getPath('exe'))) || under(app.getPath('userData'))) return { error: '这是系统或程序的文件夹，换一个位置' };
    const warn = /onedrive|坚果云|nutstore|百度|baidu|wps ?云|wpsdrive|icloud|dropbox|google drive/i.test(root) ? '这个位置在网盘同步文件夹里。网盘会反复占用数据文件，容易出错，建议放到普通文件夹，再定期备份。' : '';
    if (HAS_DATA(root)) return { root, kind: 'data', warn, note: '这里有之前的数据，会直接接着用。' };
    const drive = path.parse(root).root === root;
    let items = []; try { items = fs.readdirSync(root, { withFileTypes: true }).filter((d) => !/^[$.]|^desktop\.ini$|^System Volume Information$/i.test(d.name)); } catch (e) { if (e.code !== 'ENOENT') return { error: '打不开这个文件夹，换一个位置' }; }
    if (items.length || drive) {
      const n = drive ? 0 : Store.looksLikeOrders(root);
      if (n) return { root, kind: 'orders', warn, note: `认出 ${n} 个订单文件夹。进去后可以一键登记，文件都留在原处，不移动也不改名。` };
      root = path.join(root, '订单归档');
      if (HAS_DATA(root)) return { root, kind: 'data', warn, note: '这里有之前的数据，会直接接着用。' };
      return { root, kind: 'new', warn, note: drive ? '会在这个盘里新建「订单归档」。' : '所选文件夹里有别的东西，会在里面新建「订单归档」。' };
    }
    return { root, kind: 'new', warn, note: '这是新的空文件夹，以后订单和文件都放在这里。' };
  }
  const suggest = () => { const d = ['D:\\', 'E:\\'].find((x) => { try { fs.accessSync(x, fs.constants.W_OK); return true; } catch { return false; } }); return path.join(d || app.getPath('documents'), '订单归档'); };

  async function stopServer() { if (server) await server.close(); if (store) store.close(); server = store = null; base = token = ''; }
  async function startServer() {
    await stopServer();
    const s = new Store(cfg.root); s.on('problem', log);
    const h = new Server(s); let port;
    try { port = await h.listen(PORT, '127.0.0.1'); } catch { try { port = await h.listen(0, '127.0.0.1'); } catch (e) { s.close(); throw e; } }
    store = s; server = h; base = `http://127.0.0.1:${port}`; token = s.hostToken(cfg.name || '我');
    await session.defaultSession.cookies.set({ url: base, name: 'od_token', value: token, httpOnly: true, sameSite: 'strict' });
  }
  /** 打开界面；还没选归档目录、或者目录不见了，就先到选目录的页面 */
  async function open() {
    problem = '';
    if (cfg.root && !HAS_DATA(cfg.root)) problem = `找不到归档目录「${cfg.root}」。如果它在移动硬盘上，插好后重新打开；如果改过名字或换了位置，重新选一下。`;
    else if (cfg.root) { try { await startServer(); await win.loadURL(base + '/'); return; } catch (e) { log(e); await stopServer().catch(log); problem = '打不开归档目录里的数据：' + e.message; } }
    await win.loadURL(SETUP);
  }

  // ---------- 窗口 ----------
  const bar = (t) => ({ color: t.bg || '#f3f3f4', symbolColor: t.ink || '#26262b', height: 36 });
  function createWindow(hidden) {
    const b = cfg.bounds || {};
    win = new BrowserWindow({
      width: b.width || 1360, height: b.height || 860, x: b.x, y: b.y, minWidth: 880, minHeight: 520, show: false, title: NAME, icon: ICON,
      backgroundColor: cfg.look?.bg || '#f3f3f4', titleBarStyle: 'hidden', titleBarOverlay: bar(cfg.look || {}),
      webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false },
    });
    // 上次的位置可能在一台已经拔掉的显示器上
    const { screen } = require('electron'), area = screen.getDisplayMatching(win.getBounds()).workArea, w = win.getBounds();
    if (w.x > area.x + area.width - 80 || w.x + w.width < area.x + 80 || w.y < area.y - 10 || w.y > area.y + area.height - 60) win.center();
    if (b.max && !hidden) win.maximize();
    win.once('ready-to-show', () => { if (!hidden) win.show(); });
    win.on('close', (e) => {
      if (!win.isFullScreen()) save({ bounds: { ...win.getNormalBounds(), max: win.isMaximized() } });
      if (quitting || !cfg.tray || !server) return;
      e.preventDefault(); win.hide();
      if (!cfg.told) { save({ told: true }); notify({ title: '案头还在后台', body: '放进文件夹的文件会继续自动归档。点右下角图标打开，右键可以退出。' }); }
    });
    win.on('closed', () => { win = null; if (!quitting) app.quit(); });
    const wc = win.webContents, ours = (url) => url.startsWith(SETUP) || (base && url.startsWith(base + '/'));
    wc.on('will-navigate', (e, url) => { if (!ours(url)) e.preventDefault(); });
    wc.setWindowOpenHandler(() => ({ action: 'deny' }));
    wc.on('render-process-gone', (_e, d) => { log('界面进程退出：' + d.reason); if (!quitting && d.reason !== 'clean-exit') open().catch(log); });
    wc.on('before-input-event', (e, k) => {
      if (k.type !== 'keyDown' || !k.control || k.alt) return;
      const z = wc.getZoomLevel(), n = { '=': z + .5, '+': z + .5, '-': z - .5, 0: 0 }[k.key];
      if (n !== undefined) { e.preventDefault(); wc.setZoomLevel(Math.max(-3, Math.min(4, n))); }
    });
    // 输入框右键：剪切、复制、粘贴
    wc.on('context-menu', (_e, p) => {
      const t = []; if (p.isEditable) t.push({ role: 'undo', label: '撤销' }, { type: 'separator' }, { role: 'cut', label: '剪切', enabled: p.editFlags.canCut });
      if (p.isEditable || p.selectionText.trim()) t.push({ role: 'copy', label: '复制', enabled: p.editFlags.canCopy });
      if (p.isEditable) t.push({ role: 'paste', label: '粘贴' }, { role: 'selectAll', label: '全选' });
      if (t.length) Menu.buildFromTemplate(t).popup({ window: win });
    });
  }
  const show = () => { if (!win) return; if (win.isMinimized()) win.restore(); win.show(); win.focus(); };
  const send = (ch, v) => { if (win && server) win.webContents.send(ch, v); };
  function notify({ title, body }) {
    if (!Notification.isSupported()) return;
    const n = new Notification({ title: String(title).slice(0, 100), body: String(body || '').slice(0, 300), icon: nativeImage.createFromPath(ICON), silent: true });
    n.on('click', () => { show(); send('open-capture'); }); n.show();
  }
  function makeTray() {
    tray = new Tray(ICON); tray.setToolTip(NAME);
    tray.on('click', show);
    const draw = () => tray.setContextMenu(Menu.buildFromTemplate([
      { label: '打开案头', click: show }, { label: '贴聊天截图', enabled: !!server, click: () => { show(); send('open-capture'); } },
      { label: '打开归档目录', enabled: !!server, click: () => shell.openPath(cfg.root) }, { type: 'separator' }, { label: '退出', click: () => { quitting = true; app.quit(); } }]));
    draw(); tray.on('right-click', draw); tray.redraw = draw;
  }

  // ---------- 快捷键收下聊天 ----------
  // 微信、企微把群聊单独拖成窗口时，窗口标题就是群名
  function capture() {
    let group = ''; try { group = groupOf(foreground()); } catch (e) { log(e); }
    const text = clipboard.readText().slice(0, 200000), img = text.trim() ? null : clipboard.readImage();
    send('capture', { text, group, image: img && !img.isEmpty() ? img.toPNG() : null });
  }
  function bindHotkey() { globalShortcut.unregisterAll(); hotkeyOk = cfg.hotkey && !!cfg.root ? globalShortcut.register(HOTKEY, capture) : false; }
  function applyAutostart() { if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: !!cfg.autostart, args: ['--hidden'] }); }

  // ---------- 界面能调用的功能 ----------
  const from = (e) => { const u = e.senderFrame?.url || ''; return e.senderFrame === win?.webContents.mainFrame ? (u.startsWith(SETUP) ? 'setup' : base && u.startsWith(base + '/') ? 'app' : '') : ''; };
  const handle = (ch, who, fn) => ipcMain.handle(ch, async (e, ...a) => { if (!who.includes(from(e))) throw new Error('来源不对'); return fn(...a); });
  const fullPath = (id) => { const f = store.fileView(store.fileRow(id)), p = store.filePath(store.fileRow(id)); if (!fs.existsSync(p)) throw new Error('这个文件不在了，可以在文件的「更多」里恢复'); return { f, p }; };
  const tell = async (fn) => { try { return await fn(); } catch (e) { return e.message || '没有成功'; } };
  handle('file:open', ['app'], (id) => tell(async () => {
    const { p } = fullPath(id);
    if (!OPENABLE.test(p)) { shell.showItemInFolder(p); return '这类文件不直接打开，已经在文件夹里帮你选中'; }
    return (await shell.openPath(p)) || true;
  }));
  // 所有出现文件的地方共用：在文件夹里选中它；复制（一个或几个）
  handle('place:show', ['app'], (w) => tell(async () => {
    const p = whereIs(store, w); if (p && fs.existsSync(p)) { shell.showItemInFolder(p); return true; }
    await shell.openPath(nearest(store, p)); return '原来的位置上已经没有它了，先打开最近的文件夹';
  }));
  handle('place:copy', ['app'], (l) => tell(async () => {
    const want = [].concat(l || []).slice(0, 500), ps = [...new Set(want.map((w) => whereIs(store, w)))].filter((p) => p && fs.existsSync(p));
    if (!ps.length) return '文件已经不在了，复制不了';
    const h = win.getNativeWindowHandle(); await copyFiles(ps, h.length === 8 ? h.readBigInt64LE() : h.readInt32LE()); return ps.length < want.length ? `复制了 ${ps.length} 个，另外 ${want.length - ps.length} 个已经不在了` : true;
  }));
  // 打开订单里的某个子文件夹（分类，或里面的程序包）；还没有这个文件夹就打开订单的
  handle('dir:open', ['app'], (id, type, name) => tell(async () => { const base = store.abs(store.row(id).folder), sub = R.cleanSubdir([type, name].filter(Boolean).join('/')), p = path.join(base, sub); if (!fs.existsSync(base)) return '订单文件夹不在了，可以在订单里恢复'; return (await shell.openPath(fs.existsSync(p) ? p : base)) || true; }));
  handle('order:reveal', ['app'], (id) => tell(async () => { const p = store.abs(store.row(id).folder); if (!fs.existsSync(p)) return '订单文件夹不在了，可以在订单里恢复'; return (await shell.openPath(p)) || true; }));
  handle('root:open', ['app'], () => tell(async () => (await shell.openPath(cfg.root)) || true));
  const info = () => ({ root: cfg.root, name: cfg.name, autostart: !!cfg.autostart, hotkey: !!cfg.hotkey, hotkeyOk, tray: !!cfg.tray, version: app.getVersion() });
  handle('info', ['app'], info);
  handle('option', ['app'], (p) => {
    const n = {}; for (const k of ['autostart', 'hotkey', 'tray']) if (typeof p?.[k] === 'boolean') n[k] = p[k];
    save(n); if ('hotkey' in n) bindHotkey(); if ('autostart' in n) applyAutostart();
    return info();
  });
  handle('setup', ['app'], async () => { await win.loadURL(SETUP); });
  handle('setup:info', ['setup'], () => ({ root: problem ? '' : cfg.root || '', name: cfg.name, autostart: !!cfg.autostart, problem, back: !!server, suggest: check(cfg.root && !problem ? cfg.root : suggest()) }));
  handle('setup:pick', ['setup'], async () => { const r = await dialog.showOpenDialog(win, { title: '选择归档目录', properties: ['openDirectory', 'createDirectory'], defaultPath: cfg.root || undefined }); return r.canceled ? null : check(r.filePaths[0]); });
  handle('setup:back', ['setup'], () => server && win.loadURL(base + '/'));
  handle('setup:go', ['setup'], (p) => tell(async () => {
    const c = check(String(p?.root || '')); if (c.error) return c.error;
    const root = c.root;
    try { fs.mkdirSync(root, { recursive: true }); const t = path.join(root, `.写入测试${process.pid}`); fs.writeFileSync(t, ''); fs.rmSync(t); } catch { return '这个位置写不进去，换一个文件夹'; }
    const old = { root: cfg.root, name: cfg.name, autostart: cfg.autostart };
    save({ root, name: String(p.name || '').trim().slice(0, 20) || '我', autostart: !!p.autostart });
    try { await startServer(); } catch (e) { log(e); save(old); return '打不开这个归档目录：' + e.message; }
    applyAutostart(); bindHotkey(); tray?.redraw(); problem = '';
    await win.loadURL(base + '/'); return true;
  }));
  ipcMain.on('theme', (e, t) => {
    if (!from(e)) return; const hex = (v) => (/^#[0-9a-f]{6}$/i.test(v) ? v : undefined), look = { bg: hex(t?.bg), ink: hex(t?.ink) };
    nativeTheme.themeSource = ['light', 'dark'].includes(t?.mode) ? t.mode : 'system';
    if (look.bg && look.ink) { win.setTitleBarOverlay(bar(look)); win.setBackgroundColor(look.bg); if (look.bg !== cfg.look?.bg) save({ look }); }
  });
  ipcMain.on('notify', (e, n) => { if (from(e) === 'app' && n?.title) notify(n); });
  ipcMain.on('file:drag', (e, id) => { if (from(e) !== 'app') return; try { const { p } = fullPath(id); e.sender.startDrag({ file: p, icon: nativeImage.createFromPath(ICON).resize({ width: 32 }) }); } catch (x) { log(x); } });
  // 界面的个人习惯（列宽、视图、收件箱）存在浏览器存储里，跟端口绑定；这里留一份，换了端口也不丢
  ipcMain.on('prefs:get', (e) => { e.returnValue = from(e) === 'app' ? readJson('prefs.json') : {}; });
  ipcMain.on('prefs:set', (e, v) => { if (from(e) === 'app' && v && typeof v === 'object') writeJson('prefs.json', v); });

  app.on('second-instance', show);
  app.on('before-quit', () => { quitting = true; });
  app.on('will-quit', (e) => { globalShortcut.unregisterAll(); e.preventDefault(); session.defaultSession.flushStorageData(); const saved = new Promise((r) => setTimeout(r, 500)); stopServer().catch(log).then(() => saved).finally(() => app.exit(0)); }); // 先把数据库关好、界面设置写进硬盘再走
  app.whenReady().then(async () => {
    Menu.setApplicationMenu(null);
    const ok = (wc, perm) => wc === win?.webContents && ['fullscreen', 'clipboard-sanitized-write'].includes(perm);
    session.defaultSession.setPermissionRequestHandler((wc, perm, cb) => cb(ok(wc, perm)));
    session.defaultSession.setPermissionCheckHandler((wc, perm) => ok(wc, perm));
    createWindow(process.argv.includes('--hidden') && !!cfg.root);
    if (!loadForeground()) log(loadForeground.error || '取不到前台窗口'); // 认不出群名时可以自己填
    makeTray(); bindHotkey(); applyAutostart();
    await open(); tray.redraw();
  }).catch((e) => { log(e); dialog.showErrorBox('案头没能启动', e.message); app.quit(); });
}
