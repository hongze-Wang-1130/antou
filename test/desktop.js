'use strict';
/* 桌面程序冒烟测试：用临时目录真的启动一遍，走完首次设置、登记、打开界面、退出、再启动。用法：node test/desktop.js [程序路径] [截图目录] */
const { spawn } = require('node:child_process');
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const ROOT = path.join(__dirname, '..'), exe = process.argv[2] && process.argv[2] !== '-' ? process.argv[2] : path.join(ROOT, 'node_modules/electron/dist/electron.exe'), packed = process.argv[2] && process.argv[2] !== '-', shots = process.argv[3];
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'antou-')), data = path.join(base, 'cfg'), arc = path.join(base, '旧订单'), DBG = 9333;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, what, ms = 25000) => { const t = Date.now(); let e; while (Date.now() - t < ms) { try { const v = await fn(); if (v) return v; } catch (x) { e = x; } await sleep(150); } throw new Error('等待超时：' + what + (e ? ' ' + e.message : '')); };
async function launch() {
  const env = { ...process.env, ANTOU_DATA: data }; delete env.ELECTRON_RUN_AS_NODE;
  const p = spawn(exe, [...(packed ? [] : [ROOT]), '--remote-debugging-port=' + DBG], { env, stdio: ['ignore', 'pipe', 'pipe'] }); let out = ''; p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (out += d));
  const page = await until(async () => (await (await fetch(`http://127.0.0.1:${DBG}/json`)).json()).find((t) => t.type === 'page' && /^(file|http)/.test(t.url)), '窗口');
  const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let n = 0; const wait = new Map(), errors = []; ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id) { wait.get(d.id)?.(d); wait.delete(d.id); } else if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text); };
  const cmd = (method, params = {}) => new Promise((r, j) => { const id = ++n; wait.set(id, (d) => (d.error ? j(new Error(d.error.message)) : r(d.result))); ws.send(JSON.stringify({ id, method, params })); });
  await cmd('Runtime.enable'); await cmd('Page.enable');
  const js = async (code) => { const r = await cmd('Runtime.evaluate', { expression: `(async()=>{${code}})()`, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
  const shot = async (name) => { if (shots) { await sleep(400); fs.writeFileSync(path.join(shots, name + '.png'), Buffer.from((await cmd('Page.captureScreenshot', { format: 'png' })).data, 'base64')); } };
  // 关掉「留在托盘」，再关窗口，走真正的退出流程
  const quit = async () => { const gone = new Promise((r) => p.once('exit', r)); await js('if(window.desk?.setOption) await desk.setOption({tray:false})').catch(() => {}); js('window.close()').catch(() => {}); let killed = false; const t = setTimeout(() => { killed = true; p.kill(); }, 10000); const code = await gone; clearTimeout(t); assert.equal(killed, false, '没能正常退出'); assert.equal(code, 0); return code; };
  return { js, shot, quit, errors, out: () => out, cmd, p };
}
(async () => {
  // 原来就有的订单文件夹
  fs.mkdirSync(path.join(arc, '软件类', 'L260126B-基于Web的校园体育设施预约系统设计与实现', '论文'), { recursive: true });
  fs.mkdirSync(path.join(arc, '软件类', 'L260127A-横向并购对盈利能力的影响', '开题报告'), { recursive: true });
  let a = await launch();
  try {
    await until(() => a.js('return !!window.setup && !!document.getElementById("root").textContent'), '首次设置页'); await a.shot('1-首次启动');
    assert.equal(await a.js('return typeof require + typeof process'), 'undefinedundefined', '页面拿不到 Node');
    for (const bad of ['', 'C:\\Windows\\Temp', '相对路径']) assert.notEqual(await a.js(`return setup.go({root:${JSON.stringify(bad)}})`), true, bad);
    a.js(`setup.go({root:${JSON.stringify(arc)},name:'测试',autostart:false})`).catch(() => {});
    await until(() => a.js('return location.protocol==="http:" && !!document.querySelector(".side")'), '主界面'); await a.shot('2-工作台');
    assert.equal(await a.js('return fetch("/api/state").then(r=>r.json()).then(s=>s.settings.categories.map(c=>c.name).join())'), '软件类', '专业类型照着现有文件夹来');
    assert.equal(await a.js('return document.querySelector(".side").innerText.includes("成员")||document.body.innerText.includes("主机")'), false);
    const post = (u, b) => `fetch(${JSON.stringify(u)},{method:'POST',headers:{'x-orderdesk':'1'},body:JSON.stringify(${JSON.stringify(b)})}).then(r=>r.json())`;
    const scan = await a.js('return fetch("/api/scan").then(r=>r.json())'); assert.equal(scan.folders.length, 2);
    const r = await a.js('return ' + post('/api/scan', { folders: scan.folders.map((f) => f.folder) })); assert.equal(r.count, 2);
    // 直接往文件夹里放文件，自动归档
    fs.writeFileSync(path.join(arc, scan.folders[0].folder, '开题报告终稿.docx'), 'x');
    const f = await until(() => a.js('const s=await fetch("/api/state").then(r=>r.json());for(const o of s.orders){const l=(await fetch("/api/orders/"+o.id+"/files").then(r=>r.json())).files;if(l[0])return l[0]}'), '自动归档'); assert.match(f.name, /^\d{4}-开题报告-/);
    assert.match(await a.js('return desk.openFile(999999).then(String)'), /不存在|没有|不在/);
    const i = await a.js('return desk.info()'); assert.equal(i.root, arc); console.log('快捷键', i.hotkeyOk ? '可用' : '被占用');
    await a.js('localStorage.setItem("od.theme","dark");localStorage.setItem("od.test","保留");dispatchEvent(new Event("blur"))'); await sleep(400);
    assert.equal(JSON.parse(fs.readFileSync(path.join(data, 'prefs.json'), 'utf8'))['od.test'], '保留');
    assert.deepEqual(a.errors, []);
  } finally { console.log('退出码', await a.quit()); }
  a = await launch();
  try {
    await until(() => a.js('return !!document.querySelector(".side")'), '第二次启动直接进主界面'); await a.shot('3-再次启动');
    assert.equal(await a.js('return fetch("/api/state").then(r=>r.json()).then(s=>s.orders.length)'), 2);
    // 订单表里点项目小方块：像文件夹一样列出文件；需要的都做完了显示「全部完成」
    await a.js('document.querySelectorAll(".nav")[1].click()'); await until(() => a.js('return document.querySelectorAll(".gr.r").length===2'), '订单表');
    await a.js('document.querySelector(".gr.r .itn .num").closest("button").click()'); await until(() => a.js('return !!document.querySelector(".fold .fi")'), '文件夹弹窗'); await a.shot('5-点开项目'); await a.js('const C=await import("/core.js");C.closePop()');
    await a.js('const C=await import("/core.js");const o=C.S.orders[0];await C.patch([[o.id,{items:Object.fromEntries(Object.keys(o.items).map((t,i)=>[t,i?"none":"done"]))}]])'); await until(() => a.js('return !!document.querySelector(".gr.r.fin .alld")'), '全部完成');
    // 改了界面设置马上退出，下次还记得
    await a.js('const C=await import("/core.js");C.keep.set("test2","马上退出")'); await sleep(250); assert.deepEqual(a.errors, []);
  } finally { await a.quit(); }
  a = await launch();
  try { await until(() => a.js('return !!document.querySelector(".side")'), '第三次启动'); assert.equal(await a.js('return localStorage.getItem("od.test2")'), '"马上退出"'); } finally { await a.quit(); }
  // 归档目录不见了：不能悄悄建一个空的
  fs.renameSync(arc, arc + '挪走'); a = await launch();
  try { await until(() => a.js('return document.getElementById("problem")?.textContent.includes("找不到归档目录")'), '提示目录不见了'); await a.shot('4-目录不见'); assert.ok(!fs.existsSync(arc)); } finally { await a.quit(); }
  const lg = path.join(data, '日志.txt'); assert.equal(fs.existsSync(lg) ? fs.readFileSync(lg, 'utf8') : '', '', '运行日志里不该有报错');
  console.log('桌面程序测试通过');
})().catch((e) => { console.error(e); process.exitCode = 1; }).finally(async () => { await sleep(800); fs.rmSync(base, { recursive: true, force: true, maxRetries: 5 }); });
