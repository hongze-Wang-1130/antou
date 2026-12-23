'use strict';
/* 用虚构数据开一个演示服务，方便看界面。每次启动都是全新的临时目录 */
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const R = require('../ui/rules.js');
const { Server, Store } = require('../server/http.js');
const root = path.join(os.tmpdir(), 'orderdesk-demo');
fs.rmSync(root, { recursive: true, force: true });
const s = new Store(root, { watch: false });
s.on('problem', (m) => console.error(m));
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, pick = (a) => a[Math.floor(rnd() * a.length)], chance = (p) => rnd() < p;
const day = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return R.ymd(d); };
const T = {
  c1: [['软件工程', '基于Spring Boot的校园二手交易平台设计与实现'], ['计算机科学', '基于Web的校园课程评价系统的设计与实现'], ['物联网工程', '基于微信小程序的生鲜零售平台设计与实现'], ['软件工程', '基于人脸识别的智能考勤管理网站设计与实现'], ['网络工程', '基于Vue的实验室设备管理系统设计与实现'], ['软件工程', '基于协同过滤的图书推荐系统设计与实现'], ['大数据', '面向学术资源整合的定向爬虫系统研究']],
  c2: [['视觉传达', '非遗元素在城市文创包装设计中的应用'], ['环境设计', '适老化社区公共空间设计研究']], c3: [['机械设计', '小型果园采摘机器人末端执行器设计'], ['车辆工程', '电动叉车驱动桥结构设计与分析']],
  c4: [['会计学', '基于杜邦分析法的某黄金企业盈利能力分析'], ['市场营销', '短视频平台对大学生消费行为的影响研究'], ['人力资源', '中小企业新生代员工流失问题及对策研究'], ['学前教育', '绘本教学对幼儿社会性发展的影响研究']],
  c5: [['土木工程', '某六层框架结构教学楼设计'], ['工程造价', 'BIM技术在住宅项目造价管理中的应用']], c6: [['护理学', '延续性护理对糖尿病患者自我管理的影响']],
};
const names = ['小李', '阿强', '林同学', '小雨', '周周', '大刘', '可可', '陈同学', '小鹿', '阿泽', '夏天', '老K', '南南', '石头', '小满', '阿宁'], schools = ['江城理工大学', '东湖学院', '海滨师范大学', '青山职业技术学院', '云岭大学', '北原科技大学', '南浦财经大学', '星河学院'];
const says = [['开题报告', '', '明天（12月17日）'], ['论文', '修改', '老师催了'], ['PPT', '', '下周答辩'], ['任务书', '', '这周'], ['大纲', '', ''], ['论文', '初稿', '月底']];
for (let i = 0; i < 132; i++) {
  const c = pick(['c1', 'c1', 'c1', 'c1', 'c2', 'c3', 'c4', 'c4', 'c5', 'c6']), [major, title] = pick(T[c]), back = Math.floor(rnd() * rnd() * 330), old = back > 120 && chance(.8), types = s.cat(c).types;
  const stage = old ? types.length : Math.floor(rnd() * types.length), price = chance(.9) ? pick([300, 500, 600, 800, 900, 1200, 1500]) : null;
  const o = s.create({ category: c, major, title, client: pick(names) + (chance(.3) ? Math.floor(rnd() * 90 + 10) : ''), intakeDate: day(-back), checkedDate: chance(.8) ? day(-Math.floor(rnd() * 12)) : '', status: old ? 'done' : 'active',
    items: Object.fromEntries(types.map((t, k) => [t, k < stage ? 'done' : k === stage ? 'doing' : 'todo'])), note: chance(.2) ? pick(['加钱150做PPT', '老师要求用学校模板', '晚上八点后联系']) : '', deadline: chance(.2) ? day(Math.floor(rnd() * 60)) : '',
    extra: { school: chance(.92) ? pick(schools) : null, degree: pick(['本科', '本科', '本科', '专科', '硕士']), platform: pick(['闲鱼', '闲鱼', '微信', '朋友介绍']), sales: pick(['小王', '小赵']), price, paid: price ? (old ? price : pick([0, price / 2, price])) : null, words: pick(['1万字', '1.5万字', '8000字']), kind: pick(['自接', '代理', '代理', '系统派单', '朋友推荐']) } }, '小王', pick(['L', 'L', 'L', 'Z', 'J']));
  if (!old && chance(.35)) { const a = pick(says); if (types.includes(a[0])) { const b = pick(says), tag = () => (chance(.85) ? pick(['t1', 't1', 't2', 't2', 't3', 't4']) : ''); s.addAsks(o.id, { asks: [a, ...(b[0] !== a[0] && chance(.35) ? [b] : [])].map((x) => ({ type: x[0], what: x[1], said: x[2], tag: tag() })), src: '小李：' + a[2] + a[0] + pick(['', '，老师说第二章要补数据，改一下', '，按批注改格式', '']), link: { group: chance(.5) ? o.client + '论文对接群' : '', people: [o.client] } }, '小王'); } }
  for (const t of types.slice(0, stage)) if (chance(.5)) { const f = s.tmpFile(); fs.writeFileSync(f, 'demo '.repeat(Math.floor(rnd() * 9000) + 50)); s.addFile(o.id, f, { type: t, name: t === 'PPT' ? '答辩.pptx' : t === '毕业设计' ? '源码.zip' : '稿.docx', rename: true, mtime: Date.now() - Math.floor(rnd() * 20 + 3) * 864e5 }, '小王'); }
}
for (const o of s.list().filter((x) => x.asks.some((a) => x.files[a.type])).slice(0, 12)) { const t = o.asks.find((a) => o.files[a.type]).type; for (const back of [2, 0]) { const g = s.tmpFile(); fs.writeFileSync(g, 'demo '.repeat(3000 + back)); s.addFile(o.id, g, { type: t, name: '修改稿.docx', rename: true, mtime: Date.now() - back * 864e5 }, '小王'); } }
// 上面这些都当成以前登记的，今天的改动记录从零开始
s.db.exec("UPDATE orders SET created_at=MIN(created_at,intake_date||'T02:00:00.000Z'); UPDATE log SET ts=strftime('%Y-%m-%dT%H:%M:%S.000Z',ts,'-1 day')");
s.saveMember(0, { name: 'demo', password: 'demo-only', admin: true });
fs.mkdirSync(path.join(root, '计算机类', 'L251113A-校园闲置物品交换平台的设计与实现（加钱150做ppt）', '论文'), { recursive: true });
new Server(s).listen(8799, '127.0.0.1').then(() => console.log('demo http://localhost:8799  名字 demo  密码 demo-only'));
