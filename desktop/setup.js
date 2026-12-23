'use strict';
const $ = (id) => document.getElementById(id), text = (id, t) => { $(id).textContent = t || ''; $(id).hidden = !t; };
let root = '';
const use = (c) => { if (!c) return; if (c.error) { text('err', c.error); return; } root = c.root; $('root').textContent = root; $('root').title = root; text('note', c.note); text('warn', c.warn); text('err', ''); };
setup.info().then((i) => { text('problem', i.problem); $('name').value = i.name || ''; $('auto').checked = i.autostart; $('back').hidden = !i.back; use(i.suggest); });
$('pick').onclick = async () => use(await setup.pick());
$('back').onclick = () => setup.back();
$('f').onsubmit = async (e) => { e.preventDefault(); $('go').disabled = true; text('err', ''); const r = await setup.go({ root, name: $('name').value, autostart: $('auto').checked }); if (r !== true) { text('err', r); $('go').disabled = false; } };
