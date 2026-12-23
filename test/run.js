'use strict';
/* 服务端和识别规则的自动测试。用法：npm test */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const R = require('../ui/rules.js');
const Rec = require('../ui/recognize.js');
const { Server, Store } = require('../server/http.js');

const tmp = (n) => fs.mkdtempSync(path.join(os.tmpdir(), 'od-' + n + '-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 12000) { const t = Date.now(); for (;;) { try { const v = await fn(); if (v) return v; } catch (e) { if (Date.now() - t > ms) throw e; } if (Date.now() - t > ms) throw new Error('等待超时：' + fn); await sleep(80); } }
const T = '2026-12-16'; // 周三
const S = R.DEFAULT_SETTINGS;

async function boot(opt = {}) {
  const root = opt.root || tmp('srv');
  const store = new Store(root, { watch: !!opt.watch });
  const problems = [];
  store.on('problem', (m) => problems.push(m));
  if (!store.members().length) store.saveMember(0, { name: '小王', password: 'test-password', admin: true });
  // 系统随机给的端口，偶尔正好是 fetch 不让连的（比如 6667），换一个
  let server, port; for (;;) { server = new Server(store); port = await server.listen(0, '127.0.0.1'); try { await fetch(`http://127.0.0.1:${port}/`); break; } catch { await server.close(); } }
  const base = `http://127.0.0.1:${port}`;
  const token = store.login('小王', 'test-password');
  const call = async (method, url, body, headers = {}) => {
    const raw = Buffer.isBuffer(body);
    const r = await fetch(base + url, { method, headers: { authorization: 'Bearer ' + token, 'x-orderdesk': '1', ...headers }, body: body === undefined ? undefined : raw ? body : JSON.stringify(body) });
    const ct = r.headers.get('content-type') || '';
    return { status: r.status, body: ct.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer()) };
  };
  const ok = async (...a) => { const r = await call(...a); assert.ok(r.status < 300, `${a[0]} ${a[1]} → ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`); return r.body; };
  return { root, store, server, base, token, call, ok, problems, stop: async () => { await server.close(); store.close(); } };
}
const up = (id, type, name, o = {}) => `/api/orders/${id}/files?` + new URLSearchParams({ type, name, rename: '1', done: '1', ...o });

test('编号、命名、日期', () => {
  assert.equal(R.folderName({ code: 'Q1117A', major: '财务会计', title: '基于杜邦分析法的青山矿业盈利能力分析' }, { major: true }), 'Q1117A-财务会计-基于杜邦分析法的青山矿业盈利能力分析');
  assert.equal(R.folderName({ code: 'L1A', major: '软工', title: 'a/b:c?' }, { major: false }), 'L1A-a／b：c？');
  assert.equal(R.archiveName('最终版 改3.docx', '开题报告', { title: '横向并购' }, '2026-11-18'), '1118-开题报告-横向并购.docx');
  assert.equal(R.archiveName('code.zip', '毕业设计', { title: 'x' }, T), 'code.zip');
  for (const bad of ['..', '../..', '.', 'con', 'a.', ' ']) assert.ok(!['..', '.', 'con', 'a.'].includes(R.cleanName(bad)), bad);
  assert.equal(R.cleanSubdir('../../etc/./x'), 'etc/x');
  assert.equal(R.looseDate('1月5日', T), '2027-01-05');
  assert.equal(R.looseDate('12.20', T), '2026-12-20');
  assert.equal(R.looseDate('13.40', T), '');
});

test('旧文件夹名反推', () => {
  assert.deepEqual(R.parseFolder('L260126B-基于Web的校园体育设施预约系统设计与实现', false, '2026-07-31'), { code: 'L260126B', major: '', title: '基于Web的校园体育设施预约系统设计与实现', note: '', intakeDate: '2026-01-26' });
  assert.deepEqual(R.parseFolder('J1113A-校园闲置物品交换平台的设计与实现（加钱150做ppt）', false, '2026-07-30'), { code: 'J1113A', major: '', title: '校园闲置物品交换平台的设计与实现', note: '加钱150做ppt', intakeDate: '2025-11-13' });
  const z = R.parseFolder('Q1117A-财务会计-基于杜邦分析法的青山矿业盈利能力分析', true, '2026-11-18');
  assert.equal(z.major, '财务会计'); assert.equal(z.intakeDate, '2026-11-17');
});

test('按文件名归类', () => {
  const t = S.categories[0].types;
  for (const [n, want] of [['张三开题报告.docx', '开题报告'], ['任务书.doc', '任务书'], ['任务书模板.doc', '下发文件'], ['关于毕业设计工作的通知.docx', '下发文件'], ['答辩.pptx', 'PPT'], ['1.pptx', 'PPT'], ['初稿v2.docx', '论文'], ['系统源码.zip', '毕业设计'], ['提纲.docx', '大纲']]) assert.equal(R.guessType(n, t), want, n);
  assert.equal(R.guessType('装配图.dwg', S.categories[2].types), '图纸');
});

test('日期说法', () => {
  const d = (s) => Rec.findDates(s, T).map((x) => x.date);
  for (const [s, want] of [['明天要', '2026-12-17'], ['大后天', '2026-12-19'], ['后天下午', '2026-12-18'], ['周五之前', '2026-12-18'], ['周一', '2026-12-21'], ['下周三', '2026-12-23'], ['12月20号交', '2026-12-20'],
    ['12.25要', '2026-12-25'], ['20号', '2026-12-20'], ['5号前', '2027-01-05'], ['三天内', '2026-12-19'], ['这周末', '2026-12-19'], ['月底', '2026-12-31'], ['2027年1月3日', '2027-01-03'], ['今晚', '2026-12-16'], ['一周之内', '2026-12-23']]) assert.deepEqual(d(s), [want], s);
  for (const s of ['1.5万字', '查重12.5%以下', '价格500', '第3版', '论文2.0版']) assert.deepEqual(d(s), [], s);
});

test('需求识别：东西和日期各自配对', () => {
  const t = S.categories[0].types;
  const a = (s) => Rec.findAsks(s, t, T).asks.map((x) => [x.type, x.when ? x.when.date : '', x.what]);
  assert.deepEqual(a('今天要开题，明天要ppt'), [['开题报告', '2026-12-16', ''], ['PPT', '2026-12-17', '']]);
  assert.deepEqual(a('今天要开题 明天要任务书'), [['开题报告', '2026-12-16', ''], ['任务书', '2026-12-17', '']]);
  assert.deepEqual(a('任务书和开题报告周五之前给我'), [['任务书', '2026-12-18', ''], ['开题报告', '2026-12-18', '']]);
  assert.deepEqual(a('老师说论文要改一下，20号之前'), [['论文', '2026-12-20', '修改']]);
  assert.deepEqual(a('ppt什么时候好'), [['PPT', '', '']]);
});

test('整条新单识别', () => {
  const r = Rec.read({ sender: '', text: '软件工程专业 本科 山东理工大学\n题目：基于SpringBoot的校园二手交易系统设计与实现\n要开题报告和论文，1.5万字，查重20%以下，12月25号要，价格800，定金200' }, S, [], T);
  assert.equal(r.info.title, '基于SpringBoot的校园二手交易系统设计与实现');
  assert.equal(r.info.major, '软件工程'); assert.equal(r.info.category, 'c1');
  assert.deepEqual(r.info.extra, { school: '山东理工大学', degree: '本科', words: '1.5万字', price: 800, paid: 200, dup: '查重20%以下' });
  assert.deepEqual(r.asks, [{ type: '开题报告', what: '', said: '12月25号', tag: '' }, { type: '论文', what: '', said: '12月25号', tag: '' }]);
  assert.equal(r.tag, '');
});

test('多条消息切分并匹配到已有订单', () => {
  const orders = [
    { id: 1, code: 'L261201A', client: '小李', title: '基于Web的校园课程评价系统的设计与实现', category: 'c1', items: { 开题报告: 'done' }, extra: {}, status: 'active' },
    { id: 2, code: 'L261201B', client: '阿强', title: '股权激励对企业盈利能力的影响研究', category: 'c4', items: {}, extra: { school: '青岛大学' }, status: 'active' },
  ];
  const blocks = Rec.split('小李 2026-12-16 10:20\n开题老师让改一下\n明天要\n\n阿强 10:25\n论文急用');
  assert.deepEqual(blocks.map((b) => b.sender), ['小李', '阿强']);
  const [a, b] = blocks.map((x) => Rec.read(x, S, orders, T));
  assert.equal(a.best.id, 1); assert.deepEqual(a.asks, [{ type: '开题报告', what: '修改', said: '明天（12月17日）', tag: 't1' }]); assert.equal(a.tag, 't1');
  assert.equal(b.best.id, 2); assert.equal(b.tag, 't1'); assert.deepEqual(b.asks, [{ type: '论文', what: '', said: '', tag: 't1' }]);
  assert.equal(Rec.split('阿强：明天要ppt')[0].sender, '阿强');
  assert.equal(Rec.split('题目：xx研究')[0].sender, '');
  assert.equal(Rec.read({ sender: '', text: '校园课程评价系统那个 ppt 后天要' }, S, orders, T).best.id, 1);
  assert.equal(Rec.read({ sender: '', text: '题目：基于Java的图书管理系统设计与实现，要论文' }, S, orders, T).best, null, '套话相同不算同一单');
});

test('群聊：一个群一单、群里的人、已经给过的、一次报几单', () => {
  const orders = [
    { id: 1, code: 'L261201A', client: '小李', title: '基于Web的校园课程评价系统的设计与实现', category: 'c1', items: {}, extra: { group: '小李课程评价对接群' }, status: 'active' },
    { id: 2, code: 'L261201B', client: '阿强', title: '股权激励对企业盈利能力的影响研究', category: 'c4', items: {}, extra: { people: '强哥、客服小王' }, status: 'active' },
    { id: 3, code: 'L261201C', client: '老K', title: '某六层框架结构教学楼设计', category: 'c5', items: {}, extra: { people: '客服小王' }, status: 'active' },
  ];
  const go = (t, o) => Rec.gather(t, { orders, settings: S, staff: ['客服小王'], ...o }).map((b) => Rec.read(b, S, orders, T));
  // 群名对得上：不管几个人说话都算这一单，自己人的话不算客户
  let r = go('客服小王 12/16 09:20:11\n任务书发你了\n小李 12/16 09:21:02\n[图片]\n开题老师又让改，后天要\n小李爸爸 12/16 09:25\nPPT不急', { group: '小李课程评价对接群(4)' });
  assert.equal(r.length, 1); assert.equal(r[0].best.id, 1); assert.deepEqual(r[0].given, ['任务书']); assert.equal(r[0].pics, 1);
  assert.deepEqual(r[0].asks.map((a) => [a.type, a.what, a.tag]), [['开题报告', '修改', 't2'], ['PPT', '', '']], '明说不急的不跟着前一句的日期走');
  assert.deepEqual(r[0].senders, ['小李', '小李爸爸']);
  // 主窗口复制没有群名：靠群里昵称认
  r = go('强哥:\n论文明天要交了\n\n客服小王:\n好的'); assert.equal(r.length, 1); assert.equal(r[0].best.id, 2); assert.equal(r[0].asks[0].tag, 't1');
  // 业务员一条消息报几单
  r = go('小赵 10:20\n小李 开题报告明天要\nL261201B 论文改一下，周五前'); assert.deepEqual(r.map((x) => [x.best.id, x.asks[0].type, x.asks[0].tag]), [[1, '开题报告', 't1'], [2, '论文', 't2']]);
  // 业务员一条里既有老单又有新单：新单单独拆出来，业务员不当成客户
  r = go('小赵 10:20\n小李 开题报告明天要，急\n新来一个：江城理工大学会计学专业，题目《数字化转型对制造业企业成本控制的影响研究》，任务书周五前要，600');
  assert.equal(r.length, 2); assert.equal(r[0].best.id, 1); assert.equal(r[0].asks.length, 1); assert.equal(r[1].best, null); assert.equal(r[1].info.title, '数字化转型对制造业企业成本控制的影响研究'); assert.equal(r[1].info.extra.price, 600); assert.ok(!r[1].info.client); assert.deepEqual(r[1].asks.map((a) => a.type), ['任务书']);
  // 改哪里写清楚的，照着记；「补数据」不是另外要一份数据
  const s2 = structuredClone(S); s2.categories.forEach((c) => c.types.push('数据'));
  const w = (t) => Rec.read({ text: t, sender: '', raw: t }, s2, [], T).asks.map((a) => [a.type, a.what]);
  assert.deepEqual(w('论文老师说第二章要补数据，后天要'), [['论文', '第二章要补数据']]);
  assert.deepEqual(w('论文要改，第三章格式不对，参考文献不够'), [['论文', '第三章格式不对，参考文献不够']]);
  assert.deepEqual(w('数据和论文明天要'), [['数据', ''], ['论文', '']]);
  // 每样东西各标各的
  r = go('小李：开题明天要，论文月底给就行'); assert.deepEqual(r[0].asks.map((a) => a.tag), ['t1', '']);
  // 昵称和时间各占一行；引用的旧消息不算
  r = go('小李\n12月16日 09:20\n「客服小王：开题报告明天给你」\n- - - - - - - - - -\n那论文月底给我'); assert.equal(r[0].best.id, 1); assert.deepEqual(r[0].asks.map((a) => a.type), ['论文']);
});

test('聊天截图：分清谁说的、引用的旧话、旁边的会话列表，昨天说的明天就是今天', () => {
  const shots = require('./shots.json'), { ME } = Rec, says = (k) => { const l = Rec.layout(shots[k]); return [l.group, Rec.parse(l.text, T).msgs.map((m) => [m.sender, m.raw])]; };
  let [g, m] = says('full-1'); assert.equal(g, '星榜-K261117A会计', '群名从窗口顶上认，去掉人数');
  assert.deepEqual(m, [['苏小棠', '老师在吗，导师今天回复了'], ['苏小棠', '开题报告-导师批注.docx'], ['苏小棠', '第三章的数据要换成2024年的\n参考文献格式也不对'], [ME, '好，什么时候要'], ['苏小棠', '明天中午之前，有点急']], '会话列表、引用、撤回提示、输入框都不算');
  [g, m] = says('one-1'); assert.equal(g, ''); assert.deepEqual(m.map((x) => x[0]), ['赵子墨', '赵子墨', ME, '赵子墨'], '一对一的聊天，名字在窗口顶上');
  [, m] = says('group-1'); assert.equal(m.length, 7); assert.ok(m[4][1].endsWith('格式对不对，学院盖章比较严'), '一条消息折成两行的接起来'); assert.equal(m[3][0], '王经理 (星榜)');
  [, m] = says('long-1'); assert.equal(m[0][1].split('\n').length, 6, '自己换的行还是分开的');
  assert.deepEqual([Rec.dayOf('昨天 18:32', T), Rec.dayOf('星期二 21:07', T), Rec.dayOf('12月10日 9:00', T), Rec.dayOf('12月30日 9:00', T), Rec.dayOf('09:15', T)], ['2026-12-15', '2026-12-15', '2026-12-10', '2025-12-30', T]);
  // 昨天说「后天」，今天看就是明天；别人说的周五不套到另一个人的事上
  const go = (k) => { const l = Rec.layout(shots[k]); return Rec.gather(l.text, { group: l.group, orders: [], settings: S, today: T }).map((b) => Rec.read(b, S, [], T)); }, a = Object.fromEntries(go('group-1').flatMap((r) => r.asks).map((x) => [x.type, x.said]));
  assert.equal(a['开题报告'], '12月17日'); assert.notEqual(a['任务书'], a['论文']);
  const one = go('long-1')[0]; assert.equal(one.info.extra.price, 1200); assert.deepEqual(one.asks.map((x) => [x.type, x.said]), [['任务书', ''], ['开题报告', '1月5日'], ['论文', '3月底'], ['PPT', '']]);
  assert.deepEqual(go('full-1')[0].asks.map((x) => x.type), ['开题报告'], '发来批注文件后说的第三章，是那份文件的第三章');
  // 昵称里夹着表情：认成怪字也还是同一个人，对得上客户名
  const em = Rec.layout({ w: 400, h: 200, page: [245, 245, 245], area: { x: 0, r: 399, y: 0, b: 199 }, lines: [['柚', 60, 10, 14], ['@微信', 92, 10, 40], ['论文第二章太少了，要补', 70, 34, 160, 1], ['柚必 @微信', 60, 80, 70], ['后天要', 70, 104, 50, 1], ['PPT下周三要', 70, 150, 90, 1]].map(([text, x, y, w, b]) => ({ text, score: 1, x, y, w, h: 16, ink: 200, bg: b ? [255, 255, 255] : [245, 245, 245], box: b ? { x: x - 10, r: x + w + 10, y: y - 8, b: y + 24 } : { x: 0, r: 399, y: 0, b: 199 } })) });
  assert.deepEqual(Rec.parse(em.text, T).senders, ['柚']);
  const r = Rec.read(Rec.gather(em.text, { orders: [], settings: S, today: T })[0], S, [{ id: 9, client: '柚.🌿', title: '', items: {}, extra: {}, category: 'c1', status: 'active' }], T); assert.equal(r.best.id, 9);
  assert.deepEqual(r.asks.map((x) => [x.type, x.what, x.said]), [['论文', '第二章太少了', '后天（12月18日）'], ['PPT', '', '下周三（12月23日）']]);
  // 往下翻着截两张：重复的只留一份，先贴哪张都一样
  const t = Rec.layout(shots['group-1']).text.split(/\n(?=\u2063)/), p = t.slice(0, 6).join('\n'), q = t.slice(3).join('\n');
  assert.equal(Rec.joinShots(p, q), t.join('\n')); assert.equal(Rec.joinShots(q, p), t.join('\n')); assert.equal(Rec.joinShots(p, Rec.layout(shots['long-1']).text), '');
});

test('新单：群名里的编号、约稿单，截一张图就填好', () => {
  const shots = require('./shots.json'), cat = (n) => S.categories.find((c) => c.name === n).id, go = (k, orders = []) => { const l = Rec.layout(shots[k]), b = Rec.gather(l.text, { group: l.group, orders, settings: S, today: '2026-12-17' }); assert.equal(b.length, 1); return Rec.read(b[0], S, orders, '2026-12-17'); };
  let r = go('new1-1'), i = r.info;
  assert.deepEqual([i.code, i.client, i.major, i.title, i.category], ['K261218B', '唐可欣', '护理学', undefined, cat('医学类')], '题目写「还没定」，就空着');
  assert.deepEqual([i.extra.school, i.extra.degree, i.extra.advisor, i.extra.dup, i.extra.group], ['江城护理职业学院', '本科', '郑雅琴', undefined, 'K261218B-护理'], '「不清楚」不填');
  assert.deepEqual([r.senders, r.auto], [['夜雨'], ['小橙学姐售后(小橙学姐售后)']], '发空表的、售后，不是客户'); assert.deepEqual(r.files, ['个案报告模板(学生填写版).docx'], '折成两行的文件名接起来');
  assert.deepEqual(r.asks.map((a) => [a.type, a.said]), [['实习手册', '12月18日'], ['个案报告手册', '12月18日']], '售后昨天答应的「后天」');
  r = go('new2-1.5'); i = r.info; assert.deepEqual([i.code, i.title, i.client, i.extra.words, i.extra.dup, i.note], ['M261218A', '基于杜邦分析法的青禾食品股份有限公司盈利能力分析与提升对策研究', '程语桐', '1.2万', '知网20%以下', '交稿：3月底；要用近三年的年报数据'], '折成三行的题目接起来');
  assert.deepEqual(r.asks.map((a) => [a.type, a.said]), [['开题报告', '下周三（12月23日）']]);
  // 已经有这个编号的，就是那一单；编号不一样的，哪怕同一个学校专业也不是
  const o = (id, code, x = {}) => ({ id, code, client: '', title: '', major: '护理学', items: {}, category: cat('医学类'), status: 'active', ...x, extra: { school: '江城护理职业学院', ...x.extra } });
  assert.equal(go('new1-1', [o(1, 'K261210A', { client: '唐可欣' }), o(2, 'k261218b许')]).best.id, 2); assert.equal(go('new1-1', [o(1, 'K261210A', { client: '唐可欣' })]).best, null);
  // 同一个销售的单子以前都是哪来的，先照着填；拿不准就不填
  const old = (n, p) => Array.from({ length: n }, (_, k) => o(10 + k, 'K26110' + (k + 1) + 'A', { extra: { school: '', platform: p, kind: '代理' } }));
  r = go('new1-1', old(5, '甲平台')); assert.deepEqual([r.info.extra.platform, r.info.extra.kind, r.guessed], ['甲平台', '代理', ['platform', 'kind']]);
  r = go('new1-1', [...old(3, '甲平台'), ...old(3, '乙平台')]); assert.deepEqual([r.info.extra.platform, r.guessed], [undefined, ['kind']]);
  // 交稿时间写了一串话：原话进备注，不从里面挑个日期；题目里认错的破折号、半个引号补好；已经过了的开题不算要做的
  const one = (form, more = '') => { const b = Rec.gather('\u2063小禾\n约稿单(辅导)\n学校名称(必填)：\n层次 (必填) (本科/专科)：本科\n姓名:\n' + form + '\n任务书：(需要的话请提供模板)' + more, { orders: [], settings: S, today: '2026-12-17' }); return Rec.read(b[0], S, [], '2026-12-17'); };
  r = one('论文题目(必填）：“双碳"目标对某公司的影响研究一一以甲公司为例\n专业全称(必填):财务管理\n交稿时间(暂时不知道可以不填):明年4月，每周汇报一次，下次汇报在12月26号', '\n\u2063小禾\n开题报告我已经过了，请按我的开题报告写正式论文，如果你们觉得开题报告还能修改，也麻烦你们修改一下\n\u2063小禾\n开题报告.docx');
  assert.deepEqual([r.info.title, r.info.client, r.info.deadline, r.info.note], ['“双碳”目标对某公司的影响研究——以甲公司为例', '小禾', undefined, '交稿：明年4月，每周汇报一次，下次汇报在12月26号']); assert.deepEqual([r.asks.map((a) => a.type), r.given], [['论文'], ['开题报告']]);
  assert.equal(one('论文题目：一国两制视角下的一一对应研究\n专业:法学').info.title, '一国两制视角下的一一对应研究', '正经的「一」不动');
  // 两处写得不一样，告诉人；只发来一句话的不当成题目
  const M = '\u2063', two = Rec.gather(M + '夜雨\n学校：甲大学\n专业：会计学\n姓名：唐可欣\n导师：郑雅琴\n' + M + '夜雨\n姓名：唐可欣\n学号：2023\n指导教师：周文净\n职称：讲师\n' + M + '夜雨\n题目你们可以帮我选不', { orders: [], settings: S, today: T });
  r = Rec.read(two[0], S, [], T); assert.deepEqual([r.info.extra.advisor, r.also, r.info.title], ['郑雅琴', { advisor: ['周文净'] }, undefined]);
});

test('快捷键收下聊天：只认聊天程序里单独拖出来的群窗口', () => {
  const { groupOf, foreground } = require('../desktop/foreground.js');
  assert.equal(groupOf({ app: 'WeChat.exe', title: '小李课程评价对接群(4)' }), '小李课程评价对接群'); assert.equal(groupOf({ app: 'WXWork.exe', title: '林同学论文对接群（12）' }), '林同学论文对接群'); assert.equal(groupOf({ app: 'Weixin.exe', title: '阿强' }), '阿强');
  for (const w of [{ app: 'Weixin.exe', title: '微信' }, { app: 'WXWork.exe', title: '企业微信' }, { app: 'WeChat.exe', title: '微信 (3)' }, { app: 'WeChat.exe', title: '图片查看' }, { app: 'chrome.exe', title: '论文对接群' }, { app: 'WINWORD.EXE', title: '1216-论文' }, { app: '', title: 'x' }, null]) assert.equal(groupOf(w), '');
  if (process.platform === 'win32') { const t = process.hrtime.bigint(), w = foreground(); assert.ok(w === null || typeof w.title === 'string' && /\.exe$|^$/i.test(w.app)); assert.ok(Number(process.hrtime.bigint() - t) / 1e6 < 500, '要快'); }
});

test('专业类型自己定：按历史和名字归类', () => {
  const s = structuredClone(S); s.categories = [{ id: 'x1', name: '经管类', types: ['论文'], major: true }, { id: 'x2', name: '别的', types: ['论文'], major: true }];
  assert.equal(Rec.guessCategory({ major: '会计学' }, s, []), 'x1'); assert.equal(Rec.guessCategory({ major: '会计学' }, s, [{ major: '会计学', category: 'x2' }]), 'x2', '以前怎么归就怎么归');
  assert.equal(Rec.guessCategory({ major: '航海技术' }, s, []), '');
  const r = Rec.read({ sender: '', text: '我是江城理工大学会计学专业本科' }, s, [], T); assert.equal(r.info.major, '会计学'); assert.equal(r.info.extra.school, '江城理工大学');
});

test('从表格粘贴', () => {
  const rows = R.parseTSV('论文编号\t专业\t论文名称\t完成项目\t层次\t学校\t付款\t接单平台\t备注\nZ1\t会计\t"某公司\n盈利分析"\t开题、任务书\t本科\t青岛大学\t300\t闲鱼\t急');
  const { header, map } = R.mapColumns(rows, S.fields);
  assert.ok(header);
  assert.deepEqual(map, ['code', 'major', 'title', 'doneItems', 'degree', 'school', 'paid', 'platform', 'note']);
  for (const [t, want] of [['开题', '开题报告'], ['答辩ppt', 'PPT'], ['ppt', 'PPT'], ['任务书', '任务书'], ['调研照片', '调研照片']]) assert.equal(R.itemName(t, ['任务书', '开题报告', '大纲', '论文', 'PPT']), want);
  const o = R.rowToOrder(rows[1], map, S, 'c4');
  assert.equal(o.extra.paid, 300); assert.equal(o.items['任务书'], 'done'); assert.equal(o.note, '急');
  assert.equal(R.mapColumns([['基于X的研究', '会计']], S.fields).header, false);
  // 前端备注、后端备注、目前进度，合成一列备注；「来源」对到订单类型
  const n = R.mapColumns([['编号', '前端备注', '后端备注', '目前进度', '来源', '题目']], S.fields).map; assert.deepEqual(n, ['code', 'note', 'note', 'note', 'kind', 'title']);
  assert.equal(R.rowToOrder(['Z1', '加急', '', '等学校通知', '代理', 'x'], n, S, 'c4').note, '加急；等学校通知');
});

test('升级：目前进度、后端备注并进备注，一个字不丢，只做一次', async () => {
  const root = tmp('note'); let s = new Store(root, { watch: false });
  const a = s.create({ category: 'c4', title: '甲', note: '小周推荐' }, '我'), b = s.create({ category: 'c4', title: '乙' }, '我'), c = s.create({ category: 'c4', title: '丙', note: '原样', extra: { kind: '自接' } }, '我');
  const ex = (id, x) => s.db.prepare('UPDATE orders SET extra=? WHERE id=?').run(JSON.stringify(x), id); ex(a.id, { progress: '等学校通知', backNote: '后端写的', school: '东湖学院' }); ex(b.id, { progress: '初稿写了一半' });
  // 还原成 1.0.5 的设置
  const old = JSON.parse(s.meta('settings')), F = (id, name, group) => ({ id, name, group, kind: 'text', on: true, table: true, builtin: true });
  old.fields.find((f) => f.id === 'note').name = '前端备注'; old.fields.find((f) => f.id === 'kind').options = ['自接', '一次性', '我加的']; old.fields.push(F('progress', '目前进度', 'status'), F('backNote', '后端备注', 'content'));
  s.meta('settings', JSON.stringify(old)); s.db.exec("DELETE FROM meta WHERE key='oneNote'"); s.close();
  s = new Store(root, { watch: false }); const at = (id) => s.list().find((o) => o.id === id), f = (id) => s.settings.fields.find((x) => x.id === id);
  assert.equal(at(a.id).note, '小周推荐；等学校通知；后端写的'); assert.deepEqual(at(a.id).extra, { school: '东湖学院' }); assert.equal(at(b.id).note, '初稿写了一半'); assert.equal(at(c.id).note, '原样'); assert.equal(at(c.id).extra.kind, '自接');
  assert.equal(f('note').name, '备注'); assert.ok(!f('progress') && !f('backNote')); for (const k of ['自接', '代理', '系统派单', '一次性', '我加的', '其他']) assert.ok(f('kind').options.includes(k), k);
  assert.ok(fs.existsSync(path.join(root, '_系统数据', '备份', '合并备注之前.db')));
  // 再开一次不会重来；用户自己改过的名字、选项不动
  const set = structuredClone(s.settings); set.fields.find((x) => x.id === 'note').name = '前端备注'; set.fields.find((x) => x.id === 'kind').options = ['自接']; s.saveSettings(set, '我'); s.close();
  s = new Store(root, { watch: false }); assert.equal(f('note').name, '前端备注'); assert.deepEqual(f('kind').options, ['自接']); assert.equal(at(a.id).note, '小周推荐；等学校通知；后端写的'); s.close();
});

test('标签建议只看登记时的原话，不急就不建议', () => {
  const tag = (t) => Rec.read({ sender: '', text: t }, S, [], T).tag;
  assert.equal(tag('老师突然说明天要开题'), 't1'); assert.equal(tag('ppt 急'), 't1'); assert.equal(tag('周日之前给论文'), 't2');
  assert.equal(tag('论文不急，老师还没说什么时候要'), ''); assert.equal(tag('下个月底交论文'), '');
  assert.equal(Rec.read({ sender: '', text: '这周要论文' }, S, [], T).asks[0].said, '这周');
});

test('登记 → 建文件夹 → 上传改名 → 勾掉需求 → 改题目搬文件夹', async () => {
  const h = await boot();
  try {
    const o = await h.ok('POST', '/api/orders', { order: { code: 'L261216A', category: 'c4', major: '会计学', title: '横向并购研究', intakeDate: T, extra: { price: '800', school: '青岛大学' }, tags: ['t1'], asks: [{ type: '开题报告', said: '明天' }] } });
    assert.equal(o.code, 'L261216A'); assert.equal(o.extra.price, 800);
    const dir = path.join(h.root, '文科类', 'L261216A-会计学-横向并购研究');
    assert.deepEqual(fs.readdirSync(dir).sort(), ['下发文件', '开题报告'].sort(), '只建要做的，加上下发文件'); assert.deepEqual(o.items, { 开题报告: 'todo' });
    const f = await h.ok('PUT', up(o.id, '开题报告', '最终版.docx'), Buffer.from('hello'));
    const md = R.ymd().slice(5).replace('-', '');
    assert.equal(f.name, `${md}-开题报告-横向并购研究.docx`);
    const f2 = await h.ok('PUT', up(o.id, '开题报告', '最终版2.docx'), Buffer.from('hello2'));
    assert.equal(f2.name, `${md}-开题报告-横向并购研究(2).docx`);
    let now = (await h.ok('GET', '/api/state')).orders[0];
    assert.equal(now.items['开题报告'], 'done'); assert.deepEqual(now.asks, []); assert.deepEqual(now.tags, [], '交完自动摘掉紧急'); assert.equal(now.checkedDate, R.ymd()); assert.equal(now.files['开题报告'], 2);
    // 又来要同一样：算返修
    now = await h.ok('POST', `/api/orders/${o.id}/asks`, { tags: ['t3'], asks: [{ type: '开题报告', what: '修改', said: '下周' }] });
    assert.equal(now.items['开题报告'], 'doing'); assert.equal(now.asks.length, 1);
    now = await h.ok('POST', `/api/orders/${o.id}/asks`, { asks: [{ type: '开题报告', said: '后天' }] });
    assert.equal(now.asks.length, 1); assert.equal(now.asks[0].said, '后天'); assert.equal(now.asks[0].what, '修改'); assert.deepEqual(now.tags, ['t3']);
    now = await h.ok('PATCH', `/api/asks/${now.asks[0].id}`, { done: true });
    assert.equal(now.items['开题报告'], 'done'); assert.deepEqual(now.tags, ['t3'], '「等回复」不自动摘');
    now = await h.ok('PATCH', `/api/orders/${o.id}`, { title: '并购盈利能力研究', category: 'c1' });
    assert.ok(fs.existsSync(path.join(h.root, '计算机类', 'L261216A-并购盈利能力研究', '开题报告', f.name)));
    assert.ok(!fs.existsSync(dir)); assert.deepEqual(Object.keys(now.items), ['开题报告'], '换类型不擅自加要做的');
    assert.equal((await h.ok('GET', `/api/files/${f.id}`)).toString(), 'hello');
    assert.equal((await h.call('PATCH', `/api/orders/${o.id}`, { extra: { price: 'abc' } })).status, 400);
    const o2 = await h.ok('POST', '/api/orders', { order: { code: 'L261216B', category: 'c4', intakeDate: T } });
    assert.equal(o2.code, 'L261216B'); assert.ok(o2.folder.endsWith('L261216B-未定题目'));
    assert.equal((await h.call('POST', '/api/orders', { order: { category: 'c4', code: 'l261216a' } })).status, 409);
    assert.ok((await h.ok('GET', `/api/orders/${o.id}/files`)).log.length > 5);
  } finally { await h.stop(); }
});

test('颜色挂在每样东西上；交掉一样，订单自动按剩下最急的排', async () => {
  const h = await boot();
  try {
    let o = await h.ok('POST', '/api/orders', { order: { category: 'c1', title: '测试题目', asks: [{ type: '开题报告', tag: 't1' }, { type: 'PPT', tag: 't2' }, { type: '论文', tag: '不存在' }], src: '群聊原文' } });
    const top = (x) => R.tagsOf(x, S.tags)[0]?.id, find = (x, t) => x.asks.find((a) => a.type === t);
    assert.equal(top(o), 't1'); assert.equal(find(o, '论文').tag, ''); assert.equal(o.asks[0].src, '群聊原文');
    o = await h.ok('PATCH', '/api/orders/' + o.id, { askTags: { [find(o, '论文').id]: 't3' } }); assert.equal(find(o, '论文').tag, 't3');
    o = await h.ok('PATCH', '/api/asks/' + find(o, '开题报告').id, { done: true }); assert.equal(top(o), 't2');
    o = await h.ok('POST', `/api/orders/${o.id}/asks`, { asks: [{ type: 'PPT', what: '改封面' }], link: { group: '测试群', people: ['小李', '小李'] } });
    assert.equal(find(o, 'PPT').tag, 't2', '又催一遍不会丢掉颜色'); assert.equal(o.extra.group, '测试群'); assert.equal(o.extra.people, '小李');
  } finally { await h.stop(); }
});

test('改新一版：旧版保留，新版用今天的日期，记下为什么改', async () => {
  const h = await boot();
  try {
    const o = await h.ok('POST', '/api/orders', { order: { category: 'c1', title: '测试题目' } }), day = (n) => new Date(Date.now() - n * 864e5), md = (n) => R.ymd(day(n)).slice(5).replace('-', '');
    const a = await h.ok('PUT', up(o.id, '开题报告', '初稿.docx') + '&mtime=' + +day(6), Buffer.from('v1'));
    assert.equal(a.name, `${md(6)}-开题报告-测试题目.docx`, '按改文件那天的日期');
    await h.ok('POST', `/api/orders/${o.id}/asks`, { asks: [{ type: '开题报告', what: '修改第二章', said: '后天' }] });
    const b = await h.ok('POST', `/api/files/${a.id}/next`, {});
    assert.equal(b.name, `${md(0)}-开题报告-测试题目.docx`); assert.equal(b.note, '修改第二章，后天');
    const fl = (await h.ok('GET', `/api/orders/${o.id}/files`)).files; assert.equal(fl.length, 2);
    assert.deepEqual([...R.versions(fl)], [[a.id, 1], [b.id, 2]]);
    await h.ok('POST', `/api/orders/${o.id}/asks`, { asks: [{ type: '论文', what: '修改', said: '周五' }], src: '小李：在吗\n小李：论文老师说第三章格式不对，改一下' });
    assert.equal((await h.ok('PUT', up(o.id, '论文', '改.docx'), Buffer.from('v'))).note, '论文老师说第三章格式不对，改一下');
    assert.equal((await h.ok('GET', '/api/state')).orders[0].items['开题报告'], 'doing');
    assert.equal((await h.ok('POST', `/api/files/${b.id}/next`, {})).name, `${md(0)}-开题报告-测试题目(2).docx`, '同一天再改一版');
  } finally { await h.stop(); }
});

test('改新一版：做完的先放回待做并说一声，新版删掉就退回已完成', async () => {
  const h = await boot();
  try {
    const o = await h.ok('POST', '/api/orders', { order: { category: 'c1', title: '测试题目' } }), st = async () => (await h.ok('GET', '/api/state')).orders[0].items['开题报告'], next = (id) => h.ok('POST', `/api/files/${id}/next`, {}), set = (v) => h.ok('PATCH', `/api/orders/${o.id}`, { items: { 开题报告: v } }), del = (id) => h.ok('DELETE', `/api/files/${id}`);
    const a = await h.ok('PUT', up(o.id, '开题报告', '初稿.docx'), Buffer.from('v1')); await set('done');
    const b = await next(a.id); assert.equal(b.redo, true); assert.equal(await st(), 'doing');
    const logs = async () => (await h.ok('GET', `/api/history?order=${o.id}`)).rows.map((l) => l.what); assert.ok((await logs())[0].includes('「开题报告」从已完成改回待做'));
    await del(b.id); assert.equal(await st(), 'done', '新版不要了，还是做完的'); assert.ok((await logs())[0].includes('退回已完成'));
    // 连着改了两版：都删掉才退回，先删哪个都一样
    const c = await next(a.id), d = await next(c.id); assert.equal(d.redo, false); await del(c.id); assert.equal(await st(), 'doing'); await del(d.id); assert.equal(await st(), 'done');
    // 自己又改过状态的、客户还等着改的，不去动它
    const e = await next(a.id); await set('todo'); await del(e.id); assert.equal(await st(), 'todo');
    await set('done'); const f = await next(a.id); await h.ok('POST', `/api/orders/${o.id}/asks`, { asks: [{ type: '开题报告', what: '改第二章' }] }); await del(f.id); assert.equal(await st(), 'doing');
  } finally { await h.stop(); }
});

test('手动排序：记住顺序，新单在最上面，批量新增保持原来的先后', async () => {
  const h = await boot();
  try {
    const mk = (title) => ({ category: 'c1', title }), titles = async () => (await h.ok('GET', '/api/state')).orders.map((x) => x.title).join('');
    for (const t of ['甲', '乙', '丙']) await h.ok('POST', '/api/orders', { order: mk(t) });
    assert.equal(await titles(), '丙乙甲');
    const l = (await h.ok('GET', '/api/state')).orders; await h.ok('POST', '/api/orders/reorder', { ids: [l[2].id, l[0].id, l[1].id] }); assert.equal(await titles(), '甲丙乙');
    await h.ok('POST', '/api/orders', { order: mk('丁') }); assert.equal(await titles(), '丁甲丙乙');
    await h.ok('POST', '/api/orders/batch', { orders: [mk('一'), mk('二')] }); assert.equal(await titles(), '一二丁甲丙乙');
  } finally { await h.stop(); }
});

test('删除进回收站、可恢复；移动分类', async () => {
  const h = await boot();
  try {
    const o = await h.ok('POST', '/api/orders', { order: { category: 'c1', title: 't' } });
    const f = await h.ok('PUT', up(o.id, '论文', 'a.docx'), Buffer.from('x'));
    const m = await h.ok('PATCH', `/api/files/${f.id}`, { type: '大纲' });
    assert.ok(fs.existsSync(path.join(h.root, o.folder, '大纲', m.name)));
    await h.ok('DELETE', `/api/files/${f.id}`);
    assert.ok(!fs.existsSync(path.join(h.root, o.folder, '大纲', m.name)));
    await h.ok('POST', `/api/files/${f.id}/restore`, {});
    assert.ok(fs.existsSync(path.join(h.root, o.folder, '大纲', m.name)));
    await h.ok('DELETE', `/api/orders/${o.id}`);
    assert.ok(!fs.existsSync(path.join(h.root, o.folder)));
    assert.equal((await h.ok('GET', '/api/state')).orders.length, 0);
    const back = await h.ok('POST', `/api/orders/${o.id}/restore`, {});
    assert.ok(fs.existsSync(path.join(h.root, back.folder, '大纲', m.name)));
  } finally { await h.stop(); }
});

test('安全：未登录、跨站、越界路径、密码错误', async () => {
  const h = await boot();
  try {
    assert.equal((await fetch(h.base + '/api/state')).status, 401);
    assert.equal((await fetch(h.base + '/api/orders', { method: 'POST', headers: { authorization: 'Bearer ' + h.token }, body: '{}' })).status, 403);
    for (const p of ['/../server/store.js', '/..%2fserver%2fstore.js', '/%2e%2e/package.json']) assert.equal((await fetch(h.base + p)).status, 404, p);
    const o = await h.ok('POST', '/api/orders', { order: { category: 'c1', title: '../../x' } });
    const f = await h.ok('PUT', up(o.id, '论文', '..\\..\\a.docx', { subdir: '../..' }), Buffer.from('x'));
    const full = h.store.filePath(h.store.fileRow(f.id));
    assert.ok(full.startsWith(path.join(h.root, o.folder) + path.sep), full);
    for (const t of ['_系统数据', '../../../evil', '..']) { const r = await h.call('PUT', up(o.id, t, 'a.docx'), Buffer.from('x')); assert.ok(r.status === 400 || h.store.filePath(h.store.fileRow(r.body.id)).startsWith(path.join(h.root, o.folder) + path.sep), t); }
    const login = (password) => fetch(h.base + '/api/login', { method: 'POST', headers: { 'x-orderdesk': '1' }, body: JSON.stringify({ password, name: '小王' }) });
    assert.equal((await login('test-password')).status, 200);
    for (let i = 0; i < 8; i++) assert.equal((await login('bad')).status, 401);
    assert.equal((await login('test-password')).status, 429);
    h.store.saveMember(h.store.members()[0].id, { password: 'another-pass' });
    assert.equal((await h.call('GET', '/api/state')).status, 401, '改密码后旧登录失效');
  } finally { await h.stop(); }
});

const treeOf = (h, id) => h.store.files(id).map((f) => [f.type, f.subdir, f.name].filter(Boolean).join('/')).sort();
test('文件夹规则（默认）：放入自动归类改名，改名跟着改，删除先提醒、可恢复', async () => {
  const h = await boot({ watch: true });
  try {
    const o = await h.ok('POST', '/api/orders', { order: { code: 'L261216A', category: 'c1', title: '题目', tags: ['t1'], items: { 大纲: 'todo' }, asks: [{ type: '论文' }] } });
    const dir = path.join(h.root, o.folder), md = R.ymd().slice(5).replace('-', '');
    fs.writeFileSync(path.join(dir, '论文', '张三初稿.docx'), 'abc');
    fs.writeFileSync(path.join(dir, '论文', '~$张三初稿.docx'), 'lock');
    fs.writeFileSync(path.join(dir, '开题.docx'), 'in-root');
    fs.writeFileSync(path.join(dir, '不知道.docx'), 'unsure');
    fs.mkdirSync(path.join(dir, '毕业设计', 'src', 'node_modules'), { recursive: true });
    fs.writeFileSync(path.join(dir, '毕业设计', 'src', 'main.js'), '1'); fs.writeFileSync(path.join(dir, '毕业设计', 'src', 'node_modules', 'x.js'), '1');
    const lun = `论文/${md}-论文-题目.docx`;
    await until(() => treeOf(h, o.id).length === 4);
    assert.deepEqual(treeOf(h, o.id), ['不知道.docx', '毕业设计/src/main.js', lun, `开题报告/${md}-开题报告-题目.docx`].sort());
    assert.ok(fs.existsSync(path.join(dir, lun)));
    const v = () => h.store.view(h.store.row(o.id));
    assert.deepEqual(v().asks, []); assert.deepEqual(v().tags, []); assert.equal(v().items['开题报告'], 'done');
    const f = h.store.files(o.id).find((x) => x.type === '论文');
    fs.renameSync(path.join(dir, lun), path.join(dir, '大纲', '改名.docx'));
    await until(() => treeOf(h, o.id).includes('大纲/改名.docx'));
    assert.equal(h.store.files(o.id).find((x) => x.name === '改名.docx').id, f.id, '识别为同一个文件');
    // 直接删除：记录还在，等确认；能恢复
    fs.rmSync(path.join(dir, '大纲', '改名.docx'));
    await until(() => h.store.issues().some((i) => i.kind === 'file' && i.fileId === f.id && i.canRestore));
    assert.equal(h.store.files(o.id).length, 4); assert.ok(!v().files['大纲']);
    await h.ok('POST', `/api/files/${f.id}/recover`, {});
    assert.equal(fs.readFileSync(path.join(dir, '大纲', '改名.docx'), 'utf8'), 'abc'); assert.equal(h.store.issues().length, 0);
    // 再删一次，这次确认删除：进回收站，仍可反悔
    fs.rmSync(path.join(dir, '大纲', '改名.docx')); await until(() => h.store.issues().length === 1);
    await h.ok('DELETE', `/api/files/${f.id}`); assert.equal(h.store.issues().length, 0);
    await h.ok('POST', `/api/files/${f.id}/restore`, {}); assert.equal(fs.readFileSync(path.join(dir, '大纲', '改名.docx'), 'utf8'), 'abc');
    // 直接改订单文件夹名：题目跟着改
    await sleep(2500);
    fs.renameSync(dir, path.join(h.root, '计算机类', `${o.code}-新的题目`));
    await until(() => v().title === '新的题目'); assert.equal(v().folder, `计算机类/${o.code}-新的题目`);
    // 整个文件夹删掉：提醒，可整体恢复
    await sleep(2500);
    fs.rmSync(path.join(h.root, v().folder), { recursive: true });
    await until(() => h.store.issues().some((i) => i.kind === 'folder' && i.canRestore === 4));
    await sleep(2500); assert.equal(treeOf(h, o.id).length, 4, '没有被当成全删');
    assert.deepEqual(await h.ok('POST', `/api/orders/${o.id}/recover`, {}), { restored: 4, lost: 0 });
    assert.equal(fs.readFileSync(path.join(h.root, v().folder, '大纲', '改名.docx'), 'utf8'), 'abc');
    fs.mkdirSync(path.join(h.root, '计算机类', 'L261201A-外面建的')); await until(() => h.store.issues().some((i) => i.kind === 'new' && i.count === 1));
    assert.deepEqual(h.problems, []);
  } finally { await h.stop(); }
});

test('文件夹规则（严格）：改名改回，删除自动恢复', async () => {
  const h = await boot({ watch: true });
  try {
    const s = structuredClone(h.store.settings); s.folderRules = { add: 'keep', rename: 'revert', remove: 'restore' };
    await h.ok('PUT', '/api/settings', s);
    const o = await h.ok('POST', '/api/orders', { order: { category: 'c1', title: '题目', items: { 论文: 'todo' } } });
    const dir = path.join(h.root, o.folder);
    fs.writeFileSync(path.join(dir, '论文', '原名.docx'), 'abc'); await until(() => treeOf(h, o.id).length === 1);
    assert.deepEqual(treeOf(h, o.id), ['论文/原名.docx']);
    fs.renameSync(path.join(dir, '论文', '原名.docx'), path.join(dir, '论文', '乱改.docx'));
    await until(() => fs.existsSync(path.join(dir, '论文', '原名.docx')) && !fs.existsSync(path.join(dir, '论文', '乱改.docx')));
    await sleep(2500);
    fs.rmSync(path.join(dir, '论文', '原名.docx')); await until(() => fs.existsSync(path.join(dir, '论文', '原名.docx')));
    await sleep(2500);
    fs.renameSync(dir, dir + '改'); await until(() => fs.existsSync(dir) && !fs.existsSync(dir + '改'));
    assert.equal(h.store.row(o.id).title, '题目'); assert.deepEqual(h.problems, []);
  } finally { await h.stop(); }
});

test('成员权限由主机强制检查', async () => {
  const h = await boot();
  try {
    await h.ok('POST', '/api/members', { name: '写手', password: 'writer-pass', perms: { edit: true } });
    await h.ok('POST', '/api/members', { name: '只读', password: 'reader-pass', perms: {} });
    const as = (n, p) => { const t = h.store.login(n, p); return (m, u, b) => h.call(m, u, b, { authorization: 'Bearer ' + t }); };
    const w = as('写手', 'writer-pass'), r = as('只读', 'reader-pass');
    const o = await h.ok('POST', '/api/orders', { order: { category: 'c1', title: 't', extra: { price: 900, school: '某大学' } } });
    await h.ok('PATCH', `/api/orders/${o.id}`, { extra: { price: 950 } });
    const seen = (await w('GET', '/api/state')).body;
    assert.equal(seen.orders[0].extra.price, undefined); assert.equal(seen.orders[0].extra.school, '某大学'); assert.equal(seen.me.perms.money, false);
    assert.ok(!JSON.stringify((await w('GET', `/api/orders/${o.id}/files`)).body.log).includes('950'));
    assert.equal((await w('PATCH', `/api/orders/${o.id}`, { major: 'x', extra: { price: 1 } })).status, 200);
    assert.equal(h.store.view(h.store.row(o.id)).extra.price, 950, '看不到金额的人改不了金额');
    assert.equal((await w('DELETE', `/api/orders/${o.id}`)).status, 403);
    assert.equal((await w('GET', '/api/members')).status, 403);
    assert.equal((await w('PUT', '/api/settings', {})).status, 403);
    assert.equal((await r('PATCH', `/api/orders/${o.id}`, { major: 'y' })).status, 403);
    assert.equal((await r('PUT', up(o.id, '论文', 'a.docx'), Buffer.from('x'))).status, 403);
    assert.equal((await r('GET', '/api/state')).status, 200);
    assert.equal((await w('POST', '/api/export', {})).status, 200);
  } finally { await h.stop(); }
});

test('第一次打开：专业类型照着现有的订单文件夹来', async () => {
  const root = tmp('first'), mk = (p) => fs.mkdirSync(path.join(root, p), { recursive: true });
  mk('计算机类/L260126B-基于Web的校园体育设施预约系统设计与实现/源码'); mk('经管类/Q1117A-财务会计-基于杜邦分析法的青山矿业盈利能力分析/论文'); mk('照片/旅游'); mk('_回收站/L260101A-旧的');
  assert.equal(Store.looksLikeOrders(root), 2);
  const h = await boot({ root });
  try {
    const c = h.store.settings.categories; assert.deepEqual(c.map((x) => x.name).sort(), ['经管类', '计算机类'].sort());
    const cs = c.find((x) => x.name === '计算机类'), jg = c.find((x) => x.name === '经管类');
    assert.ok(cs.types.includes('源码') && cs.types.includes('开题报告')); assert.equal(jg.major, true); assert.deepEqual(jg.types, ['论文']);
    assert.ok(!fs.existsSync(path.join(root, '艺术类')), '不硬塞默认类型');
  } finally { await h.stop(); }
  assert.equal(Store.looksLikeOrders(tmp('empty')), 0);
});

test('导入已有文件夹：只登记不挪动', async () => {
  const root = tmp('old');
  const mk = (p) => { fs.mkdirSync(path.dirname(path.join(root, p)), { recursive: true }); fs.writeFileSync(path.join(root, p), p); };
  mk('计算机类/L260126B-基于Web的校园体育设施预约系统设计与实现/论文/1.docx'); fs.mkdirSync(path.join(root, '计算机类/L260126B-基于Web的校园体育设施预约系统设计与实现/PPT'));
  mk('计算机类/_闲鱼上架素材/a.png'); mk('经管类/Q1117A-会计-某某分析/开题报告/1118-开题报告-某某.docx');
  const h = await boot({ root });
  try {
    const { folders } = await h.ok('GET', '/api/scan');
    assert.equal(folders.length, 2);
    assert.deepEqual(await h.ok('POST', '/api/scan', { folders: folders.map((f) => f.folder) }), { count: 2 });
    const { orders, settings } = await h.ok('GET', '/api/state');
    const a = orders.find((o) => o.code === 'L260126B'), b = orders.find((o) => o.code === 'Q1117A');
    assert.equal(a.items['论文'], 'done'); assert.equal(a.items['PPT'], 'todo'); assert.equal(a.files['论文'], 1);
    assert.equal(b.major, '会计'); assert.equal(settings.categories.find((c) => c.id === b.category).name, '经管类');
    assert.ok(fs.existsSync(path.join(root, '计算机类/L260126B-基于Web的校园体育设施预约系统设计与实现/论文/1.docx')));
    assert.equal((await h.ok('GET', '/api/scan')).folders.length, 0);
  } finally { await h.stop(); }
});

test('设置：类别改名搬目录、删类别拦截、自定义字段、并发冲突', async () => {
  const h = await boot();
  try {
    const o = await h.ok('POST', '/api/orders', { order: { category: 'c1', title: 't', items: { 论文: 'todo' } } });
    const s = structuredClone(h.store.settings);
    s.categories[0].name = '计科类'; s.fields.push({ id: 'new', name: '加急费', kind: 'money', group: 'money', on: true, table: true });
    s.fields.find((f) => f.id === 'school').on = false;
    const saved = await h.ok('PUT', '/api/settings', s);
    assert.ok(fs.existsSync(path.join(h.root, '计科类', path.basename(o.folder), '论文')));
    const x = saved.fields.find((f) => f.name === '加急费'); assert.match(x.id, /^x/);
    assert.equal((await h.ok('PATCH', `/api/orders/${o.id}`, { extra: { [x.id]: '50' } })).extra[x.id], 50);
    assert.equal((await h.call('PUT', '/api/settings', s)).status, 409);
    const d = structuredClone(saved); d.categories.shift();
    const r = await h.call('PUT', '/api/settings', d); assert.equal(r.status, 400); assert.match(r.body.error, /还有 1 个订单/);
  } finally { await h.stop(); }
});

test('导出 xlsx、备份、重启后数据还在', async () => {
  const h = await boot();
  await h.ok('POST', '/api/orders/batch', { orders: [{ category: 'c1', title: '<a&b>', extra: { price: 5 } }, { category: 'c4', title: 'y' }] });
  // 导出：有序号列；对齐和屏幕一致，默认居中，单列可以另设
  const part = (buf, name) => { let i = 0; while (buf.readUInt32LE(i) === 0x04034b50) { const n = buf.readUInt16LE(i + 26), size = buf.readUInt32LE(i + 18), at = i + 30 + n; if (buf.toString('utf8', i + 30, at) === name) return require('node:zlib').inflateRawSync(buf.subarray(at, at + size)).toString(); i = at + size; } };
  const alignOf = (buf, ref) => { const st = part(buf, 'xl/styles.xml'), sh = part(buf, 'xl/worksheets/sheet1.xml'), s = +new RegExp(`<c r="${ref}" s="(\\d+)"`).exec(sh)[1], xfs = /<cellXfs[^>]*>(.*)<\/cellXfs>/.exec(st)[1].match(/<xf .*?(?:\/xf>|\/>(?=<xf|$))/g); assert.equal(xfs.length, +/<cellXfs count="(\d+)"/.exec(st)[1]); return /horizontal="(\w+)"/.exec(xfs[s])[1]; };
  const y = await h.ok('POST', '/api/export', { align: { '*': 'c', code: 'l' } }); assert.match(part(y, 'xl/worksheets/sheet1.xml'), />序号</);
  assert.deepEqual(['A1', 'A2', 'B1', 'B2', 'C2'].map((r) => alignOf(y, r)), ['center', 'center', 'left', 'left', 'center']);
  const only = part(await h.ok('POST', '/api/export', { fields: ['school', 'title', '没有这列'] }), 'xl/worksheets/sheet1.xml'); assert.deepEqual([...only.matchAll(/<c r="[A-Z]+1"[^>]*>.*?<t[^>]*>(.*?)<\/t>/g)].map((m) => m[1]), ['序号', '学校', '论文题目']); assert.match(only, /xSplit="1"/);
  const x = await h.ok('POST', '/api/export', {});
  assert.equal(alignOf(x, 'B2'), 'center');
  assert.equal(x.subarray(0, 2).toString(), 'PK');
  fs.writeFileSync(path.join(os.tmpdir(), 'od-export.xlsx'), x);
  assert.equal(fs.readdirSync(path.join(h.root, '_系统数据', '备份')).length, 1);
  await h.stop();
  const again = await boot({ root: h.root });
  assert.equal((await again.ok('GET', '/api/state')).orders.length, 2);
  await again.stop();
});

test('没有编号的订单：不替用户编，文件夹、改名、撤销都照常', async () => {
  const h = await boot({ watch: true });
  try {
    const at = (o) => path.join(h.root, o.folder), one = (id) => h.store.view(h.store.row(id)), add = (x) => h.ok('POST', '/api/orders', { order: { category: 'c4', major: '会计学', intakeDate: T, ...x } });
    const a = await add({ title: '财务风险研究', items: { 论文: 'todo' } }), b = await add({ title: '财务风险研究' }), c = await add({});
    assert.deepEqual([a.code, b.code, c.code], ['', '', ''], '没写编号就空着，几单都没有也不算重复');
    assert.deepEqual([a.folder, b.folder, c.folder], ['文科类/会计学-财务风险研究', '文科类/会计学-财务风险研究(2)', '文科类/会计学-未定题目']);
    const many = await h.ok('POST', '/api/orders/batch', { orders: [{ category: 'c4', title: '甲' }, { category: 'c4', title: '乙', code: 'Z1216A' }] }); assert.deepEqual(many.orders.map((o) => o.code), ['', 'Z1216A']);
    // 清空编号，再撤销
    const z = many.orders[1]; await h.ok('PATCH', `/api/orders/${z.id}?b=c1`, { code: '' }); assert.equal(one(z.id).code, ''); assert.equal(one(z.id).folder, '文科类/乙'); assert.ok(fs.existsSync(at(one(z.id))));
    const un = await h.ok('POST', '/api/history/undo?b=c1u', { batch: 'c1' }); assert.equal(un.code, 'Z1216A'); assert.equal(one(z.id).folder, '文科类/Z1216A-乙'); assert.ok(fs.existsSync(at(one(z.id))));
    // 移动、删除、恢复，说的是题目，不是空白
    await h.ok('POST', '/api/orders/reorder', { ids: [c.id, a.id, b.id, z.id, many.orders[0].id], moved: [a.id] }); assert.match((await h.ok('GET', '/api/history?kind=move')).rows[0].what, /把 财务风险研究 移到/);
    await h.ok('DELETE', `/api/orders/${a.id}`); await h.ok('POST', `/api/orders/${a.id}/restore`, {}); assert.equal(one(a.id).folder, a.folder);
    // 在资源管理器里直接改名：靠里面的文件认出来；补了编号就记上
    fs.writeFileSync(path.join(at(a), '论文', '初稿.docx'), 'abc'); await until(() => h.store.files(a.id).length === 1); await sleep(2500);
    fs.renameSync(at(a), path.join(h.root, '文科类', '会计学-新题目')); await until(() => one(a.id).title === '新题目'); assert.equal(one(a.id).code, ''); await sleep(2500);
    fs.renameSync(at(one(a.id)), path.join(h.root, '文科类', 'S261204A-会计学-新题目')); await until(() => one(a.id).code === 'S261204A'); assert.equal(one(a.id).folder, '文科类/S261204A-会计学-新题目');
    assert.deepEqual(h.problems, []);
  } finally { await h.stop(); }
});

test('改错了能找回来：每种改动都能单独还原，还原也能反悔', async () => {
  const h = await boot();
  try {
    const u = (b) => `?b=${b}`, undo = (b, force) => h.ok('POST', '/api/history/undo', { batch: b, force }), list = async () => (await h.ok('GET', '/api/state')).orders, one = async (id) => (await list()).find((o) => o.id === id);
    const mk = (title, x = {}) => h.ok('POST', '/api/orders', { order: { category: h.store.settings.categories[0].id, title, intakeDate: T, ...x } });
    const a = await mk('甲', { asks: [{ type: '开题报告', what: '改格式' }, { type: 'PPT' }] }), b = await mk('乙'), c = await mk('丙'), d = await mk('丁');
    const core = (o) => { const { updatedAt, updatedBy, checkedDate, files, ...x } = o; return x; };

    // 改内容，连文件夹名一起还原；金额单独一条
    const a0 = await one(a.id);
    await h.ok('PATCH', `/api/orders/${a.id}${u('e1')}`, { title: '改错的题目', note: '改错的备注', extra: { price: 900 }, items: { PPT: 'done' } });
    assert.ok(fs.existsSync(path.join(h.root, (await one(a.id)).folder)));
    const rows = (await h.ok('GET', `/api/history?order=${a.id}`)).rows; assert.match(rows.map((r) => r.what).join('|'), /论文题目：甲 → 改错的题目/); assert.match(rows.map((r) => r.what).join('|'), /空 → 900/);
    const mark = (await h.ok('GET', '/api/history/marks'))[a.id]; assert.equal(mark.title.from, '甲'); assert.equal(mark.price.from, '空'); assert.ok(mark.todoItems);
    const r1 = await h.ok('POST', '/api/history/undo?b=e1u', { batch: 'e1' }); assert.deepEqual(r1.orders, [a.id]);
    const a1 = await one(a.id); assert.equal(a1.extra.price ?? null, null); assert.deepEqual({ ...core(a1), extra: {} }, { ...core(a0), extra: {} }); assert.ok(fs.existsSync(path.join(h.root, a0.folder)));
    assert.equal((await h.ok('GET', '/api/history/marks'))[a.id], undefined, '还原后不再标记');
    assert.equal((await h.call('POST', '/api/history/undo', { batch: 'e1' })).status, 409, '不能还原两次');
    const un = (await h.ok('GET', `/api/history?order=${a.id}`)).rows; assert.ok(!un.some((r) => /撤回/.test(r.what)), '撤回不另外占一行'); assert.ok(un.filter((r) => r.undone).every((r) => r.by));
    await undo('e1u'); assert.equal((await one(a.id)).title, '改错的题目'); assert.equal((await one(a.id)).extra.price, 900); // 重做
    await undo('e1'); assert.equal((await one(a.id)).title, '甲'); // 重做以后还能再撤

    // 后来又改过：先说明，确认了才覆盖
    await h.ok('PATCH', `/api/orders/${b.id}${u('k1')}`, { title: '第一次' }); await h.ok('PATCH', `/api/orders/${b.id}${u('k2')}`, { title: '第二次' });
    const w = await undo('k1'); assert.match(w.later[0], /第二次/); assert.equal((await one(b.id)).title, '第二次', '没确认之前什么都不动');
    await undo('k1', true); assert.equal((await one(b.id)).title, '乙');

    // 一次改很多单，一起撤
    for (const o of [b, c, d]) await h.ok('PATCH', `/api/orders/${o.id}${u('m1')}`, { note: '填错了' });
    assert.equal((await undo('m1')).orders.length, 3); assert.ok((await list()).every((o) => !o.note));

    // 需求：勾掉、取消、标颜色
    const tag = h.store.settings.tags[0].id, ask = (await one(a.id)).asks[0];
    await h.ok('PATCH', `/api/orders/${a.id}${u('t1')}`, { askTags: { [ask.id]: tag } }); await undo('t1'); assert.equal((await one(a.id)).asks[0].tag, '');
    await h.ok('PATCH', `/api/asks/${ask.id}${u('q1')}`, { remove: true }); assert.equal((await one(a.id)).asks.length, 1); await undo('q1'); assert.deepEqual((await one(a.id)).asks[0], ask);
    await h.ok('PATCH', `/api/asks/${ask.id}${u('q2')}`, { done: true }); await undo('q2'); assert.deepEqual((await one(a.id)).asks[0], ask); assert.deepEqual((await one(a.id)).items, a0.items);
    await h.ok('POST', `/api/orders/${b.id}/asks${u('q3')}`, { asks: [{ type: '论文' }] }); await undo('q3'); assert.equal((await one(b.id)).asks.length, 0);

    // 上下移动：只还原被拖的那一单，之后新增的不受影响
    const ids = async () => (await list()).map((o) => o.id), o0 = await ids(); assert.deepEqual(o0, [d.id, c.id, b.id, a.id]);
    await h.ok('POST', `/api/orders/reorder${u('v1')}`, { ids: [a.id, d.id, c.id, b.id], moved: [a.id] });
    assert.match((await h.ok('GET', '/api/history?kind=move')).rows[0].what, /移到最上面/);
    const e = await mk('戊'); await undo('v1'); assert.deepEqual(await ids(), [e.id, ...o0]);
    await h.ok('POST', `/api/orders/reorder${u('v2')}`, { ids: [a.id, b.id, c.id, d.id, e.id] }); await undo('v2'); assert.deepEqual(await ids(), [e.id, ...o0]);

    // 文件：上传错了、删错了、放错类、改错名
    const f = await h.ok('PUT', up(a.id, '开题报告', 'x.docx', { b: 'f1' }), Buffer.from('v1')); assert.equal((await one(a.id)).asks.length, 1);
    await undo('f1'); assert.deepEqual((await one(a.id)).asks[0], ask); assert.equal((await h.ok('GET', `/api/orders/${a.id}/files`)).files.length, 0);
    const bin = await h.ok('GET', '/api/trash'); assert.equal(bin.files[0].id, f.id); assert.ok(bin.files[0].ok);
    await h.ok('POST', `/api/files/${f.id}/restore`, {});
    await h.ok('PATCH', `/api/files/${f.id}${u('f2')}`, { type: 'PPT', subdir: '' }); await undo('f2');
    let g = (await h.ok('GET', `/api/orders/${a.id}/files`)).files[0]; assert.equal(g.type, '开题报告'); assert.equal(g.name, f.name);
    await h.ok('PATCH', `/api/files/${f.id}${u('f3')}`, { name: '乱起的名.docx' }); await undo('f3'); g = (await h.ok('GET', `/api/orders/${a.id}/files`)).files[0]; assert.equal(g.name, f.name);
    await h.ok('DELETE', `/api/files/${f.id}${u('f4')}`); await undo('f4'); assert.equal(fs.readFileSync(path.join(h.root, (await one(a.id)).folder, '开题报告', f.name), 'utf8'), 'v1');

    // 删订单：对账对得上，恢复后回到原来那一行，文件还在
    const t0 = (await h.ok('GET', '/api/history')).day; assert.deepEqual([t0.total, t0.start, t0.added], [5, 0, 5]);
    const before = await ids(); await h.ok('DELETE', `/api/orders/${a.id}${u('x1')}`); await h.ok('DELETE', `/api/orders/${c.id}${u('x1')}`);
    assert.equal((await h.ok('GET', '/api/trash')).orders.length, 2); assert.match((await h.call('POST', '/api/history/undo', { ids: [rows[0].id] })).body.error, /回收站|还原过/);
    await undo('x1'); assert.deepEqual(await ids(), before); assert.ok(fs.existsSync(path.join(h.root, (await one(a.id)).folder, '开题报告', f.name))); assert.equal((await h.ok('GET', '/api/trash')).orders.length, 0);

    // 删掉以后别的单又挪动过，恢复时还回到原来的邻居下面
    const p0 = await ids(), k = p0.indexOf(c.id), rest = p0.filter((x) => x !== c.id); await h.ok('DELETE', `/api/orders/${c.id}`);
    await h.ok('POST', '/api/orders/reorder', { ids: [rest.at(-1), ...rest.slice(0, -1)], moved: [rest.at(-1)] }); await h.ok('POST', `/api/orders/${c.id}/restore`, {});
    const p1 = await ids(); assert.equal(p1[p1.indexOf(c.id) - 1], p0[k - 1]); assert.equal(p1[p1.indexOf(c.id) + 1], p0[k + 1]);
    assert.equal((await h.ok('GET', '/api/history?kind=gone')).rows[0].moot, '已恢复');

    // 登记错了一批，整批撤回
    await h.ok('POST', `/api/orders/batch${u('n1')}`, { orders: [{ category: h.store.settings.categories[0].id, title: '错1' }, { category: h.store.settings.categories[0].id, title: '错2' }] });
    assert.equal((await list()).length, 7); await undo('n1'); assert.equal((await list()).length, 5); assert.equal((await h.ok('GET', '/api/trash')).orders.length, 2);

    // 设置
    const s0 = (await h.ok('GET', '/api/state')).settings; await h.ok('PUT', `/api/settings${u('s1')}`, { ...s0, tags: s0.tags.slice(1) }); assert.equal((await h.ok('GET', '/api/state')).settings.tags.length, s0.tags.length - 1);
    await undo('s1'); assert.deepEqual((await h.ok('GET', '/api/state')).settings.tags, s0.tags);

    // 没有相应权限的人不能还原，也看不到金额那条
    h.store.saveMember(0, { name: '小林', password: 'test-password-2', perms: { edit: true } });
    const tk = h.store.login('小林', 'test-password-2'), as = (m, p, x) => h.call(m, p, x, { authorization: 'Bearer ' + tk });
    assert.ok(!JSON.stringify((await as('GET', '/api/history?limit=500')).body.rows.map(({ ts, ...x }) => x)).includes('900')); // 时间戳里碰巧也会有 900
    await h.ok('DELETE', `/api/orders/${d.id}${u('x2')}`); assert.equal((await as('POST', '/api/history/undo', { batch: 'x2' })).status, 403);
    assert.deepEqual(h.problems, []);
  } finally { await h.stop(); }
});

test('改动记录：旧数据库能补上新列', async () => {
  const h = await boot(); await h.stop();
  const { DatabaseSync } = require('node:sqlite'), db = new DatabaseSync(path.join(h.root, '_系统数据', 'orders.db'));
  db.exec("DROP TABLE log; CREATE TABLE log (id INTEGER PRIMARY KEY AUTOINCREMENT, order_id INTEGER, ts TEXT NOT NULL, who TEXT NOT NULL, what TEXT NOT NULL, money INTEGER NOT NULL DEFAULT 0); INSERT INTO log(ts,who,what) VALUES('2026-12-01T00:00:00.000Z','小王','旧记录');"); db.close();
  const n = await boot({ root: h.root });
  try { const r = (await n.ok('GET', '/api/history')).rows; assert.equal(r[0].what, '旧记录'); assert.equal(r[0].can, false); } finally { await n.stop(); }
});

test('全部完成、写手空着是自己、取消了的内置列', async () => {
  const D = R.ALL_DONE, o = (items, asks = []) => R.allDone({ items, asks });
  assert.equal(o({ 开题报告: 'done', 论文: 'none' }), true); assert.equal(o({ 开题报告: 'done', 论文: 'todo' }), false); assert.equal(o({ 开题报告: 'done', 大纲: 'doing' }), false);
  assert.equal(o({ 论文: 'none' }), false); assert.equal(o({}), false); assert.equal(o({ 开题报告: 'done' }, [{ type: '论文' }]), false); assert.equal(D, '全部完成');
  const h = await boot();
  try {
    let s = (await h.ok('GET', '/api/state')).settings;
    s = await h.ok('PUT', '/api/settings', { ...s, fields: [...s.fields, { id: 'new1', name: '写手', group: 'status', kind: 'select', options: ['许'], on: true, table: true }, { id: 'files', name: '文件', group: 'status', kind: 'virtual', builtin: true, on: true, table: true }] });
    assert.ok(!s.fields.some((f) => f.name === '文件')); let w = s.fields.find((f) => f.name === '写手'); assert.equal(R.blankName(w), '自己');
    s = await h.ok('PUT', '/api/settings', { ...s, fields: s.fields.map((f) => (f === w ? { ...f, name: '分给谁' } : f)) }); assert.equal(R.blankName(s.fields.find((f) => f.name === '分给谁')), '自己', '改了列名也还是');
    const { Store } = require('../server/store.js'); assert.ok(!Store.dropOld({ fields: [{ id: 'files', builtin: true }, ...s.fields] }).fields.some((f) => f.id === 'files'));
    assert.deepEqual(h.problems, []);
  } finally { await h.stop(); }
});

test('从编号读出销售、日期、第几单，对接日期自动填', async () => {
  const p = (c, ref = '2026-12-16') => { const x = R.parseCode(c, ref); return [x.sales, x.date, x.no]; };
  assert.deepEqual(p('K261013B'), ['K', '2026-10-13', 2]); assert.deepEqual(p('h0713a'), ['H', '2026-07-13', 1]); assert.deepEqual(p('Qs0716a'), ['QS', '2026-07-16', 1]);
  assert.deepEqual(p('XY260908'), ['XY', '2026-09-08', 0]); assert.deepEqual(p('K260928A许'), ['K', '2026-09-28', 1]); assert.deepEqual(p('Z0105A', '2027-01-10'), ['Z', '2027-01-05', 1]); assert.deepEqual(p('Z1230A', '2027-01-10'), ['Z', '2026-12-30', 1]);
  assert.deepEqual(p('J'), ['J', '', 0]); assert.deepEqual(p('林小雨'), ['', '', 0]); assert.deepEqual(p('S261399A'), ['S', '', 1]); assert.deepEqual(p(''), ['', '', 0]);
  const h = await boot();
  try {
    const mk = (x) => h.ok('POST', '/api/orders', { order: { category: 'c1', title: '题', ...x } }), up = (o, x) => h.ok('PATCH', `/api/orders/${o.id}`, x);
    let a = await mk({ code: 's261013b' }); assert.equal(a.intakeDate, '2026-10-13'); assert.equal(R.valueOf(a, 'sales'), 'S');
    assert.equal((await mk({})).intakeDate, R.ymd()); assert.equal((await mk({ code: 'K261014A', intakeDate: '2026-10-20' })).intakeDate, '2026-10-20', '自己写了日期就用自己写的');
    a = await up(a, { code: 'S261015B' }); assert.equal(a.intakeDate, '2026-10-15'); a = await up(a, { intakeDate: '2026-10-18' }); a = await up(a, { code: 'S261015C' }); assert.equal(a.intakeDate, '2026-10-18', '只改第几单，不动日期');
    a = await up(a, { extra: { sales: '小周' } }); assert.equal(R.valueOf(a, 'sales'), '小周'); assert.deepEqual(h.problems, []);
  } finally { await h.stop(); }
});

test('下发文件：保留原名、不算项目；特别的文件随时能加；文件夹跟着系统走', async () => {
  const h = await boot({ watch: true });
  try {
    let o = await h.ok('POST', '/api/orders', { order: { code: 'K261216A', category: 'c4', major: '会计学', title: '题目', items: { 开题报告: 'todo' } } });
    const at = (...p) => path.join(h.root, o.folder, ...p), now = async () => (o = (await h.ok('GET', '/api/state')).orders.find((x) => x.id === o.id)), put = (type, name, x = '') => h.ok('PUT', `/api/orders/${o.id}/files?` + new URLSearchParams({ type, name, rename: '1', done: '1' }) + x, Buffer.from(name)), md = R.ymd().slice(5).replace('-', '');
    assert.equal(o.folder, '文科类/K261216A-会计学-题目'); assert.deepEqual(fs.readdirSync(at()).sort(), ['下发文件', '开题报告'].sort());
    // 上传：下发文件和数据保留原名，别的按日期命名
    assert.equal((await put('下发文件', '学校模板(1).docx')).name, '学校模板(1).docx'); assert.equal((await put('数据', '2023年年度报告.pdf')).name, '2023年年度报告.pdf'); assert.equal((await put('开题报告', '最终.docx')).name, `${md}-开题报告-题目.docx`);
    await now(); assert.deepEqual(o.items, { 开题报告: 'done', 数据: 'done' }); assert.equal(o.files['下发文件'], 1);
    // 直接放进文件夹也一样；放在外面的通知自己归进下发文件
    fs.writeFileSync(at('下发文件', '撰写规范.pdf'), 'a'); fs.writeFileSync(at('关于答辩工作的通知.docx'), 'bb'); await until(() => h.store.files(o.id).filter((f) => f.type === '下发文件').length === 3);
    assert.deepEqual(fs.readdirSync(at('下发文件')).sort(), ['关于答辩工作的通知.docx', '学校模板(1).docx', '撰写规范.pdf'].sort()); await now(); assert.deepEqual(Object.keys(o.items), ['开题报告', '数据']);
    // 学校特别要的：加上就有文件夹，不要了空文件夹跟着去掉
    await h.ok('PATCH', `/api/orders/${o.id}`, { items: { 实习鉴定表: 'todo' } }); assert.ok(fs.existsSync(at('实习鉴定表'))); assert.equal((await put('实习鉴定表', 'x.docx')).name, `${md}-实习鉴定表-题目.docx`);
    await h.ok('PATCH', `/api/orders/${o.id}`, { items: { 外文翻译: 'todo' } }); await h.ok('PATCH', `/api/orders/${o.id}`, { items: { 外文翻译: 'none' } }); assert.ok(!fs.existsSync(at('外文翻译')));
    // 程序包不管里面多少文件，只算一个
    for (const n of ['a.js', 'b.js', 'src/c.js']) await h.ok('PUT', `/api/orders/${o.id}/files?` + new URLSearchParams({ type: '毕业设计', name: path.basename(n), subdir: ['程序包', path.dirname(n)].filter((x) => x !== '.').join('/') }), Buffer.from(n));
    await put('毕业设计', '说明.docx'); await now(); assert.equal(o.files['毕业设计'], 2); assert.equal(h.store.files(o.id).filter((f) => f.type === '毕业设计').length, 4);
    // 改编号、题目、专业类型，整个文件夹跟着走
    const was = at(); await h.ok('PATCH', `/api/orders/${o.id}`, { code: 'S261215B', title: '新题目', category: 'c6' }); await now(); assert.equal(o.folder, '医学类/S261215B-会计学-新题目'); assert.equal(o.intakeDate, '2026-12-15'); assert.ok(!fs.existsSync(was)); assert.ok(fs.existsSync(at('实习鉴定表', `${md}-实习鉴定表-题目.docx`)));
    assert.deepEqual(h.problems, []);
  } finally { await h.stop(); }
});

test('程序包：整个算一个，不拆散、不改名；少了文件只提醒一条', async () => {
  assert.ok(R.isProgram(['x/package.json'])); assert.ok(!R.isProgram(['实习/证明.docx', '实习/照片.jpg']));
  const names = ['源码/论文模板.html', '源码/数据.sql', '源码/a.js']; assert.equal(R.guessPack('源码', names, ['开题报告', '毕业设计']), '毕业设计'); assert.equal(R.guessPack('学校下发', ['学校下发/表.docx'], ['开题报告']), '下发文件');
  const h = await boot({ watch: true });
  try {
    const o = await h.ok('POST', '/api/orders', { order: { code: 'K261216A', category: 'c1', title: '系统', items: { 开题报告: 'todo' } } }), at = (...p) => path.join(h.root, o.folder, ...p), now = async () => (await h.ok('GET', '/api/state')).orders.find((x) => x.id === o.id);
    // 直接把程序文件夹拖进订单文件夹
    fs.mkdirSync(at('my-app', 'src'), { recursive: true }); for (const [n, x] of [['package.json', '{}'], ['README.docx', 'r'], ['src/论文模板.html', 'm'], ['src/数据.sql', 's']]) fs.writeFileSync(at('my-app', n), x);
    await until(() => h.store.files(o.id).length === 4, 15000);
    assert.deepEqual(treeOf(h, o.id).sort(), ['毕业设计/my-app/README.docx', '毕业设计/my-app/package.json', '毕业设计/my-app/src/数据.sql', '毕业设计/my-app/src/论文模板.html'].sort());
    const a = await now(); assert.equal(a.files['毕业设计'], 1); assert.deepEqual(Object.keys(a.items).sort(), ['开题报告', '毕业设计'].sort()); assert.ok(!fs.existsSync(at('my-app')));
    // 不是程序的文件夹照旧：当成学校特别要的一类，按日期命名
    fs.mkdirSync(at('实习证明')); fs.writeFileSync(at('实习证明', '扫描.docx'), 'zz'); await until(() => h.store.files(o.id).length === 5); assert.ok(treeOf(h, o.id).some((x) => /^实习证明\/\d{4}-实习证明-系统\.docx$/.test(x)));
    // 包里删了两个：一条提醒，一次恢复；确实不要了也是一次
    const cut = async () => { for (const n of ['数据.sql', '论文模板.html']) fs.rmSync(at('毕业设计', 'my-app', 'src', n)); await until(() => h.store.issues().length === 1); const i = h.store.issues()[0]; assert.deepEqual([i.kind, i.name, i.files, i.canRestore], ['pack', 'my-app', 2, true]); };
    await sleep(2500); await cut(); assert.deepEqual(await h.ok('POST', `/api/orders/${o.id}/pack/recover`, { type: '毕业设计', name: 'my-app' }), { restored: 2, lost: 0 }); assert.ok(fs.existsSync(at('毕业设计', 'my-app', 'src', '数据.sql'))); assert.equal(h.store.issues().length, 0);
    await sleep(2500); await cut(); assert.equal((await h.ok('POST', `/api/orders/${o.id}/pack/drop`, { type: '毕业设计', name: 'my-app' })).dropped, 2); assert.equal(h.store.issues().length, 0); assert.equal((await now()).files['毕业设计'], 1);
    assert.deepEqual(h.problems, []);
  } finally { await h.stop(); }
});

test('文件在哪儿：每处都找得到，删掉的指到回收站，出不了归档目录', async () => {
  const { whereIs, nearest, dropList } = require('../desktop/place.js'), h = await boot();
  try {
    const o = await h.ok('POST', '/api/orders', { order: { code: 'K261216A', category: 'c1', title: '系统', items: { 开题报告: 'todo' } } });
    const f = await h.ok('PUT', up(o.id, '开题报告', '稿子.docx'), Buffer.from('a')), g = await h.ok('PUT', `/api/orders/${o.id}/files?` + new URLSearchParams({ type: '毕业设计', name: 'a.js', subdir: '程序包' }), Buffer.from('b'));
    const at = (...p) => path.join(h.root, o.folder, ...p), is = (w) => whereIs(h.store, w);
    assert.equal(is({ file: f.id }), at('开题报告', f.name)); assert.equal(is({ file: g.id }), at('毕业设计', '程序包', 'a.js')); assert.equal(is({ order: o.id, type: '毕业设计', name: '程序包' }), at('毕业设计', '程序包')); assert.equal(is({ order: o.id }), at());
    for (const w of [{ file: f.id }, { file: g.id }, { order: o.id }]) assert.ok(fs.existsSync(is(w)));
    // 改动记录和回收站里带着是哪个文件；删掉以后指到回收站里
    const log = async () => (await h.ok('GET', `/api/history?order=${o.id}`)).rows; assert.ok((await log()).some((l) => l.file === f.id && l.fileName === f.name)); assert.ok((await log()).filter((l) => l.kind === 'create').every((l) => !l.file));
    await h.ok('DELETE', '/api/files/' + f.id); assert.match(is({ file: f.id }), /_回收站/); assert.ok(fs.existsSync(is({ file: f.id })));
    fs.rmSync(at('毕业设计'), { recursive: true }); assert.equal(nearest(h.store, is({ file: g.id })), at());
    await h.ok('DELETE', '/api/orders/' + o.id); assert.match(is({ order: o.id }), /_回收站/); assert.ok(fs.existsSync(is({ order: o.id }))); assert.equal((await h.ok('GET', '/api/trash')).orders[0].here, true);
    // 指到别处去的一律不认
    assert.throws(() => is({ folder: '../../Windows' }), /不合法/); assert.throws(() => is({ folder: 'C:\\Windows' }), /不合法/); assert.throws(() => is({ file: 999 }), /不存在/); assert.ok(is({ order: o.id, type: '..', name: '..' }).startsWith(h.root)); assert.equal(is({}), ''); assert.equal(is(null), '');
    assert.equal(dropList(['C:\\a.txt', 'D:\\中文.docx']).subarray(20).toString('utf16le'), 'C:\\a.txt\0D:\\中文.docx\0\0');
  } finally { await h.stop(); }
});

test('升级：论文名称和论文题目合成一个，写过不一样的并进备注；粘贴表格也认得', async () => {
  const root = tmp('title'); let s = new Store(root, { watch: false });
  const mk = (title, note = '') => s.create({ category: 'c4', title, note }, '我').id, a = mk('甲', '急'), b = mk('乙'), c = mk(''), d = mk('丁');
  const put = (id, t) => s.db.prepare('UPDATE orders SET final_title=? WHERE id=?').run(t, id); put(a, '甲的定稿名'); put(b, '乙'); put(c, '只写了名称');
  // 还原成 1.0.8 的设置和记录
  const old = JSON.parse(s.meta('settings')); old.fields.find((f) => f.id === 'client').name = '客户'; old.fields.push({ id: 'people', name: '群里昵称', group: 'status', kind: 'text', on: true, table: false, builtin: true }, { id: 'finalTitle', name: '论文名称', group: 'content', kind: 'text', on: true, table: false, builtin: true }); s.meta('settings', JSON.stringify(old)); s.db.exec("DELETE FROM meta WHERE key='oneTitle'");
  s.db.prepare("INSERT INTO log(order_id,ts,who,what,kind,data) VALUES(?,?,?,?,'edit',?)").run(d, new Date().toISOString(), '我', '论文名称：空 → 丁', JSON.stringify({ b: { finalTitle: '' } })); s.close();
  s = new Store(root, { watch: false }); const at = (id) => s.list().find((o) => o.id === id);
  assert.equal(at(a).note, '急；论文名称：甲的定稿名'); assert.equal(at(b).note, ''); assert.equal(at(c).note, '论文名称：只写了名称'); assert.equal(at(d).note, ''); assert.ok(!('finalTitle' in at(a)));
  assert.ok(!s.settings.fields.some((f) => f.id === 'finalTitle')); assert.ok(fs.existsSync(path.join(root, '_系统数据', '备份', '去掉论文名称之前.db')));
  const l = s.history({ order: d }).rows.find((x) => x.what.startsWith('论文名称')); assert.equal(l.moot, '这一栏去掉了'); assert.ok(!s.marks()[d]?.finalTitle);
  // 「客户」改叫「客户昵称」；群里昵称不显示了，认人照旧
  const nameOf = (id) => s.settings.fields.find((f) => f.id === id)?.name; assert.equal(nameOf('client'), '客户昵称'); assert.equal(nameOf('people'), undefined);
  const n = s.create({ category: 'c4', title: '戊', client: '强哥', extra: { people: '强哥、客服小王' } }, '我'); assert.equal(n.extra.people, '强哥、客服小王'); s.addAsks(n.id, { asks: [{ type: '论文' }], link: { group: '群', people: ['小李'] } }, '我'); assert.equal(at(n.id).extra.people, '强哥、客服小王、小李');
  const set = structuredClone(s.settings); set.fields.find((x) => x.id === 'client').name = '客户'; s.saveSettings(set, '我');
  // 题目照样能改，文件夹跟着走；再开一次不会重来
  s.update(b, { title: '乙改了' }, '我'); assert.equal(at(b).title, '乙改了'); assert.match(at(b).folder, /乙改了/); s.close(); s = new Store(root, { watch: false }); assert.equal(at(a).note, '急；论文名称：甲的定稿名'); assert.equal(nameOf('client'), '客户', '自己改的名字不动'); s.close();
  const m = (h) => R.mapColumns([h], S.fields).map; assert.deepEqual(m(['编号', '论文名称', '专业']), ['code', 'title', 'major']); assert.deepEqual(m(['编号', '论文名称', '论文题目']), ['code', '', 'title']); assert.deepEqual(m(['定稿名称', '最终题目', '学校']), ['title', '', 'school']); assert.deepEqual(m(['微信名', '题目']), ['client', 'title']); assert.deepEqual(m(['客户', '题目']), ['client', 'title']);
});

test('升级：去掉交稿日期和对接群，填过的并进备注，聊天里有原话就用原话，认单子照旧', async () => {
  const root = tmp('nodl'); let s = new Store(root, { watch: false });
  const mk = (title, x = {}) => s.create({ category: 'c4', title, ...x }, '我').id, a = mk('甲', { note: '急' }), b = mk('乙', { extra: { group: 'K261216A-会计', people: '小禾' }, asks: [{ type: '论文' }], src: '小禾：约稿单\n交稿时间(暂时不知道可以不填):明年4月，下次汇报在12月26号\n特殊要求:' }), c = mk('丙');
  for (const id of [a, b]) s.db.prepare("UPDATE orders SET deadline='2026-12-22' WHERE id=?").run(id);
  const old = JSON.parse(s.meta('settings')); old.fields.push({ id: 'deadline', name: '交稿日期', group: 'status', kind: 'date', on: true, table: false, builtin: true }, { id: 'group', name: '对接群', group: 'status', kind: 'text', on: true, table: false, builtin: true });
  s.meta('settings', JSON.stringify(old)); s.db.prepare("DELETE FROM meta WHERE key='noDeadline'").run();
  s.db.prepare("INSERT INTO log(order_id,ts,who,what,kind,data,batch) VALUES(?,?,?,?,'edit',?,'old1')").run(c, new Date().toISOString(), '我', '交稿日期：空 → 12-22', JSON.stringify({ b: { deadline: '' }, a: { deadline: '2026-12-22' } })); s.close();
  s = new Store(root, { watch: false }); const at = (id) => s.list().find((o) => o.id === id), bak = () => fs.readdirSync(path.join(root, '_系统数据', '备份')).filter((n) => n.startsWith('去掉交稿日期之前')).length;
  assert.equal(at(a).note, '急；交稿：2026-12-22'); assert.equal(at(b).note, '交稿：明年4月，下次汇报在12月26号'); assert.equal(at(c).note, ''); assert.ok(!('deadline' in at(a))); assert.equal(bak(), 1);
  assert.ok(!s.settings.fields.some((f) => ['deadline', 'group'].includes(f.id))); assert.equal(at(b).extra.group, 'K261216A-会计', '程序自己还记着，用来认是哪一单');
  assert.equal(s.history({ order: c }).rows.find((x) => x.what.startsWith('交稿日期')).moot, '这一栏去掉了'); assert.ok(!s.marks()[c]?.deadline);
  s.saveSettings({ ...structuredClone(s.settings), fields: [...structuredClone(s.settings.fields), old.fields.at(-2)] }, '我'); assert.ok(!s.settings.fields.some((f) => f.id === 'deadline' && f.builtin), '撤回以前的设置也不会把它带回来');
  s.update(a, { title: '甲改了', note: '我改过' }, '我'); s.close(); s = new Store(root, { watch: false }); assert.equal(at(a).note, '我改过'); assert.equal(bak(), 1, '只做一次'); s.close();
  assert.deepEqual(R.mapColumns([['编号', '论文题目', '交稿日期', '客户']], S.fields).map, ['code', 'title', '', 'client']);
});

test('标签说清是哪一样：手动加的待做也能标，写什么时候要；做完收走，点错能回来', async () => {
  const h = await boot();
  try {
    const u = (b) => '?b=' + b, get = async (id) => (await h.ok('GET', '/api/state')).orders.find((o) => o.id === id), put = (id, b, body) => h.ok('PATCH', `/api/orders/${id}${u(b)}`, body), one = (o, t) => o.asks.find((a) => a.type === t);
    let o = await h.ok('POST', '/api/orders', { order: { category: 'c4', title: '甲', items: { 论文: 'todo', 开题报告: 'todo' }, tags: ['t2'] } }); const id = o.id, day = o.checkedDate;
    o = await put(id, 'n1', { needs: { 论文: { tag: 't1' } } }); assert.deepEqual([one(o, '论文').tag, o.tags, o.checkedDate], ['t1', ['t2'], day], '标一下不算检查过');
    o = await put(id, 'n2', { tags: [], needs: { 开题报告: { tag: 't2', said: ' 下周三  之前 ' } } }); assert.deepEqual([one(o, '开题报告').tag, one(o, '开题报告').said, o.tags], ['t2', '下周三 之前', []]);
    assert.match((await h.ok('GET', '/api/history?order=' + id)).rows[0].what, /开题报告 没标 → .+、开题报告 什么时候要：空 → 下周三 之前/);
    o = await put(id, 'n3', { needs: { 论文: { tag: '' } } }); assert.equal(one(o, '论文'), undefined, '什么都没写，去掉标签就不留空要求'); o = await put(id, 'n4', { needs: { 开题报告: { tag: '' } } }); assert.equal(one(o, '开题报告').said, '下周三 之前', '写了时间的留着');
    await h.ok('POST', '/api/history/undo?b=n4u', { batch: 'n4' }); await h.ok('POST', '/api/history/undo?b=n3u', { batch: 'n3' }); o = await get(id); assert.deepEqual([one(o, '论文').tag, one(o, '开题报告').tag], ['t1', 't2'], '都能撤');
    // 没在做的，标了就放进待做；撤销一起退回去
    o = await put(id, 'n5', { needs: { PPT: { tag: 't3' } } }); assert.equal(o.items.PPT, 'todo'); assert.ok(fs.existsSync(path.join(h.root, o.folder, 'PPT'))); await h.ok('POST', '/api/history/undo?b=n5u', { batch: 'n5' }); o = await get(id); assert.deepEqual([o.items.PPT || 'none', one(o, 'PPT')], ['none', undefined]);
    // 点圆圈做完：标签收走；点错了点回来还在，Ctrl+Z 也行
    o = await put(id, 'd1', { items: { 论文: 'done' } }); assert.equal(one(o, '论文'), undefined); assert.equal(one(o, '开题报告').tag, 't2'); o = await put(id, 'd2', { items: { 论文: 'todo' } }); assert.equal(one(o, '论文').tag, 't1');
    o = await put(id, 'd3', { items: { 论文: 'done' } }); await h.ok('POST', '/api/history/undo?b=d3u', { batch: 'd3' }); o = await get(id); assert.deepEqual([o.items['论文'], one(o, '论文').tag, o.asks.length], ['todo', 't1', 2]);
    // 整单标的「紧急」：还有要做的就留着，全做完才摘
    const b = await h.ok('POST', '/api/orders', { order: { category: 'c4', title: '乙', items: { 论文: 'todo', 开题报告: 'todo' }, tags: ['t1'] } }); let x = await put(b.id, 'w1', { items: { 论文: 'done' } }); assert.deepEqual(x.tags, ['t1']); x = await put(b.id, 'w2', { items: { 开题报告: 'done' } }); assert.deepEqual(x.tags, []);
    await h.ok('POST', '/api/history/undo?b=w2u', { batch: 'w2' }); assert.deepEqual((await get(b.id)).tags, ['t1']);
    const c = await h.ok('POST', '/api/orders', { order: { category: 'c4', title: '丙', tags: ['t1'] } }); await put(c.id, 'a1', { items: { 论文: 'todo' } }); await h.ok('POST', '/api/history/undo?b=a1u', { batch: 'a1' }); assert.deepEqual((await get(c.id)).tags, ['t1'], '撤掉加的项目，不动整单的标签');
  } finally { await h.stop(); }
});

test('第几版：带日期的才算；年报、查重、原文、参考 PDF 不算，按名字排', () => {
  let id = 0; const at = '2026-12-02T08:00:00Z', mk = (type, ...names) => names.map((name) => ({ id: ++id, type, subdir: '', name, mtime: +new Date(at), uploadedAt: at })), show = (l) => { const v = R.versions(l); return l.slice().sort(R.byVersion(v)).map((f) => `${v.get(f.id) || '-'} ${f.name}`); };
  assert.deepEqual(show(mk('数据', '甲公司：2025年年度报告.pdf', '甲公司：2021年年度报告.pdf', '甲公司：2023年年度报告.pdf', '1216-第四章数据分析.docx')).map((x) => x[0]), ['-', '-', '-', '-']);
  assert.deepEqual(show(mk('数据', '甲公司：2025年年度报告.pdf', '甲公司：2021年年度报告.pdf', '甲公司：2023年年度报告.pdf')), ['- 甲公司：2021年年度报告.pdf', '- 甲公司：2023年年度报告.pdf', '- 甲公司：2025年年度报告.pdf']);
  assert.equal(R.versions(mk('查重报告', '1-简洁报告.pdf', '2-原文对照.pdf')).size, 0); assert.equal(R.versions(mk('下发文件', '1101-通知.pdf')).size, 0);
  assert.deepEqual(show(mk('外文翻译', '1028-外文翻译-某题目.docx', '1028-外文翻译原文-879-896.pdf')), ['1 1028-外文翻译-某题目.docx', '- 1028-外文翻译原文-879-896.pdf']);
  assert.deepEqual(show(mk('病例', '37_2025-015.pdf', '1011-病例-新版.docx', '0909-病例-旧版.docx')), ['2 1011-病例-新版.docx', '1 0909-病例-旧版.docx', '- 37_2025-015.pdf']);
  // 题目里带「数据」「资料」的照样算；换过题目、改过叫法的还是同一份
  assert.equal(R.versions(mk('开题报告', '1101-开题报告-大数据平台研究.docx', '1105-开题报告-资料管理系统-修改稿.docx', '1109-毕业论文手册-资料管理系统.docx')).size, 3);
  assert.equal(R.versions(mk('论文', '论文.docx')).size, 1, '只有一份、没写日期的，还能「改新一版」'); assert.equal(R.versions(mk('论文', '参考一.pdf', '参考二.pdf')).size, 0);
});

test('外文翻译：原文和译文分开；名字写明天日期的排得对', async () => {
  const src = (n, t = '外文翻译') => R.isSource(t, n), o = { title: '某题目' };
  for (const n of ['879-896.pdf', '1028-外文翻译原文-879-896.pdf', '外文原文.docx', '英文文献.docx', 'Design of a Campus Card System.docx', '1028-外文文献-某某.pdf']) assert.ok(src(n), n);
  for (const n of ['1028-外文翻译-某题目.docx', '译文.pdf', '外文翻译.pdf', '外文原文及译文.docx', '1028-外文翻译-原文化传播研究.docx', '初稿.docx', '1.docx', '879-896.zip']) assert.ok(!src(n), n);
  assert.ok(!src('879-896.pdf', '论文'));
  assert.equal(R.archiveName('879-896.pdf', '外文翻译', o, '2026-12-17'), '1217-外文翻译原文-879-896.pdf'); assert.equal(R.archiveName('外文原文.pdf', '外文翻译', o, '2026-12-17'), '1217-外文翻译原文-某题目.pdf');
  assert.equal(R.archiveName('1028-外文翻译原文-879-896.pdf', '外文翻译', o, '2026-12-17'), '1217-外文翻译原文-879-896.pdf'); assert.equal(R.archiveName('翻译好的.docx', '外文翻译', o, '2026-12-17'), '1217-外文翻译-某题目.docx');
  assert.equal(R.guessType('外文文献.pdf', ['文献综述', '外文翻译', '论文'], true), '外文翻译'); assert.equal(R.guessType('综述.docx', ['文献综述', '外文翻译'], true), '');
  let id = 0; const f = (name, up, mt = up) => ({ id: ++id, type: '开题报告', subdir: '', name, mtime: +new Date(mt + 'T21:00:00'), uploadedAt: new Date(up + 'T21:00:00').toISOString() }), order = (l) => { const v = R.versions(l); return l.slice().sort((a, b) => v.get(a.id) - v.get(b.id)).map((x) => R.nameDay(x.name)).join(); };
  assert.equal(order([f('1216-开题报告-甲.docx', '2026-12-15'), f('1209-开题报告-甲.docx', '2026-12-09'), f('1215-开题报告-甲.docx', '2026-12-15')]), '1209,1215,1216', '头天晚上写好、名字写第二天');
  assert.equal(order([f('0101-开题报告-甲.docx', '2026-12-31'), f('1230-开题报告-甲.docx', '2026-12-30'), f('0103-开题报告-甲.docx', '2027-01-03')]), '1230,0101,0103', '跨年');
  assert.equal(order([f('1120-开题报告-甲.docx', '2026-11-20', '2027-01-05'), f('1225-开题报告-甲.docx', '2026-12-25'), f('1228-开题报告-甲.docx', '2026-03-01', '2025-12-28')]), '1228,1120,1225', '后来又改过的、去年的');
  const late = { ...f('1127-开题报告-甲-B版.docx', '2026-11-27'), uploadedAt: '2026-11-27T04:22:00Z' }, early = { ...f('1127-开题报告-甲.docx', '2026-11-27'), uploadedAt: '2026-11-27T01:27:00Z' }; assert.equal(R.versions([late, early]).get(late.id), 2, '同一天的按存进来的先后');
  const h = await boot();
  try {
    const { id: oid } = await h.ok('POST', '/api/orders', { order: { category: 'c1', title: '测试题目', asks: [{ type: '外文翻译', what: '翻译', said: '周五' }] } }), item = async () => (await h.ok('GET', '/api/state')).orders.find((x) => x.id === oid);
    const a = await h.ok('PUT', up(oid, '外文翻译', '879-896.pdf') + '&done=1', Buffer.from('en')); assert.match(a.name, /^\d{4}-外文翻译原文-879-896\.pdf$/); assert.equal(a.note, '');
    let s = await item(); assert.equal(s.items['外文翻译'], 'todo', '只有原文，翻译还没做'); assert.equal(s.asks.length, 1);
    const b = await h.ok('PUT', up(oid, '外文翻译', '翻译.docx') + '&done=1', Buffer.from('zh')); assert.match(b.name, /^\d{4}-外文翻译-测试题目\.docx$/);
    s = await item(); assert.equal(s.items['外文翻译'], 'done'); assert.equal(s.asks.length, 0);
    assert.deepEqual([...R.versions((await h.ok('GET', `/api/orders/${oid}/files`)).files)], [[b.id, 1]]);
    // 名字写的是明天：改新一版也写明天，新的那份才是最新
    const t = R.ymd(new Date(Date.now() + 864e5)).slice(5).replace('-', ''), c = await h.ok('PATCH', '/api/files/' + b.id, { name: `${t}-外文翻译-测试题目.docx` }), n = await h.ok('POST', `/api/files/${c.id}/next`, {});
    assert.equal(n.name, `${t}-外文翻译-测试题目(2).docx`); assert.equal(R.versions((await h.ok('GET', `/api/orders/${oid}/files`)).files).get(n.id), 2);
  } finally { await h.stop(); }
});

test('复制订单信息：默认专业-编号-论文题目，格式能在设置里改，空着的不写', async () => {
  const cats = [{ id: 'c4', name: '文科类' }], o = { major: '市场营销', code: 'Q1013A', title: '晨光乳业抖音营销策略研究', client: '小林', category: 'c4', extra: { school: '甲大学' } };
  assert.equal(R.copyLine(o), '市场营销-Q1013A-晨光乳业抖音营销策略研究');
  assert.equal(R.copyLine({ major: '康复治疗学', code: '', title: ' 一例老年髋关节置换\n术后康复 ' }), '康复治疗学-一例老年髋关节置换 术后康复');
  assert.equal(R.copyLine({ major: '财务管理', code: 'K261216A', title: '' }), '财务管理-K261216A'); assert.equal(R.copyLine({}), '');
  assert.equal(R.copyLine(o, { parts: ['code', 'major'], sep: '-' }), 'Q1013A-市场营销', '群名'); assert.equal(R.copyLine(o, { parts: ['school', 'category', 'client'], sep: ' ' }, cats), '甲大学 文科类 小林');
  assert.equal(R.copyName(R.COPY, R.DEFAULT_FIELDS), '专业-编号-题目'); assert.deepEqual(R.copiesOf({}), [R.COPY]);
  const h = await boot();
  try {
    const s = structuredClone(h.store.settings); assert.equal(s.copies, undefined);
    assert.deepEqual((await h.ok('PUT', '/api/settings', { ...s, copies: [{ parts: ['title'], sep: '' }] })).copies, [{ parts: ['title'], sep: '' }]);
    const log = h.store.db.prepare("SELECT id FROM log WHERE kind='settings' ORDER BY id DESC").get(); await h.ok('POST', '/api/history/undo', { ids: [log.id] }); assert.deepEqual(h.store.settings.copies, [R.COPY], '没设过就改了的，撤销回到默认');
    let r = await h.ok('PUT', '/api/settings', { ...h.store.settings, copies: [{ parts: ['code', 'major', '没有这项', 'code', 'price'], sep: '#' }, { parts: [] }] });
    assert.deepEqual(r.copies, [{ parts: ['code', 'major'], sep: '-' }]);
    r = await h.ok('PUT', '/api/settings', { ...r, copies: undefined, tags: r.tags.slice(0, 2) }); assert.deepEqual(r.copies, [{ parts: ['code', 'major'], sep: '-' }], '别的设置保存时不动它');
    r = await h.ok('PUT', '/api/settings', { ...r, copies: [] }); assert.deepEqual(r.copies, [R.COPY]);
  } finally { await h.stop(); }
});

test('分给别的写手的单子：写手填了名字才算', () => {
  const fields = [...R.DEFAULT_FIELDS, { id: 'xw', name: '写手', group: 'status', kind: 'select', on: true, table: true, blank: '自己', options: ['许', '岑'] }], o = (w) => ({ code: 'A1', extra: w === undefined ? {} : { xw: w } });
  assert.equal(R.byOther(o('许'), fields), true); assert.equal(R.byOther(o(''), fields), false); assert.equal(R.byOther(o(), fields), false); assert.equal(R.byOther(o('自己'), fields), false);
  assert.equal(R.byOther(o('许'), fields.map((f) => (f.id === 'xw' ? { ...f, on: false } : f))), false, '写手列关掉了就不分'); assert.equal(R.byOther(o('许'), R.DEFAULT_FIELDS), false);
});
