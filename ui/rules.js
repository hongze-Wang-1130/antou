/*
 * 前后端共用的业务规则：命名、编号、标签、文件归类。
 * 服务端用 require 加载，界面用 <script> 加载（window.Rules）。
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Rules = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------- 日期（一律用本地时区的 YYYY-MM-DD 字符串） ----------
  const pad = (n) => String(n).padStart(2, '0');
  function ymd(d) {
    const x = d instanceof Date ? d : d === undefined ? new Date() : new Date(d);
    return x.getFullYear() + '-' + pad(x.getMonth() + 1) + '-' + pad(x.getDate());
  }
  function isDate(s) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
    if (!m) return false;
    const d = new Date(+m[1], +m[2] - 1, +m[3]);
    return d.getFullYear() === +m[1] && d.getMonth() === +m[2] - 1 && d.getDate() === +m[3];
  }
  /** b - a，单位：天 */
  function dayDiff(a, b) {
    const p = (s) => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); };
    return Math.round((p(b) - p(a)) / 86400000);
  }
  /** 识别随手写的日期：2026-12-20 / 2026/12/20 / 12.20 / 12月20日 / 261220。识别不了返回 '' */
  function looseDate(s, today) {
    const t = String(s || '').trim();
    const now = today || ymd();
    let m = /^(\d{4})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})\s*日?$/.exec(t);
    let out = '';
    if (m) out = m[1] + '-' + pad(m[2]) + '-' + pad(m[3]);
    else if ((m = /^(\d{1,2})\s*[-/.月]\s*(\d{1,2})\s*[日号]?$/.exec(t))) {
      out = now.slice(0, 4) + '-' + pad(m[1]) + '-' + pad(m[2]);
      // 12 月登记「1月5日」，指的是明年
      if (isDate(out) && dayDiff(now, out) < -180) out = (+now.slice(0, 4) + 1) + out.slice(4);
    } else if ((m = /^(\d{2})(\d{2})(\d{2})$/.exec(t))) out = '20' + m[1] + '-' + m[2] + '-' + m[3];
    return isDate(out) ? out : '';
  }

  // ---------- 文件名 ----------
  const WIDE = { '<': '＜', '>': '＞', ':': '：', '"': '＂', '/': '／', '\\': '＼', '|': '｜', '?': '？', '*': '＊' };
  function cleanName(s, max) {
    let t = String(s === undefined || s === null ? '' : s)
      .replace(/[<>:"/\\|?*]/g, (c) => WIDE[c])
      .replace(/[\u0000-\u001f\u007f​-‏‪-‮﻿]/g, ' ')
      .replace(/\s+/g, ' ').trim();
    t = Array.from(t).slice(0, max || 80).join('').replace(/[. ]+$/, '');
    if (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(t)) t = '_' + t;
    return t;
  }
  function splitExt(name) {
    const i = name.lastIndexOf('.');
    if (i <= 0 || name.length - i > 12) return [name, ''];
    return [name.slice(0, i), name.slice(i)];
  }
  function cleanFileName(name) {
    const [base, ext] = splitExt(String(name || '').trim());
    const e = ext ? '.' + cleanName(ext.slice(1), 11) : '';
    const b = cleanName(base, 100) || '未命名';
    return cleanName(b + (e === '.' ? '' : e), 120);
  }
  function cleanSubdir(p) {
    return String(p || '').split(/[\\/]+/).map((x) => cleanName(x, 80)).filter(Boolean).join('/');
  }

  /** 提示和记录里怎么称呼一单。不是每单都有编号：没有就叫客户名，再没有就叫题目 */
  function orderName(o) {
    const t = String(o.title || '').trim();
    return o.code || o.client || (t.length > 18 ? t.slice(0, 18) + '…' : t) || '未定题目的一单';
  }
  /** 订单文件夹名：编号-专业-题目（没有编号就不写，是否带专业由类别决定） */
  function folderName(order, category) {
    const parts = [cleanName(order.code, 30)];
    if (category && category.major && order.major) parts.push(cleanName(order.major, 20));
    parts.push(cleanName(order.title, 60) || '未定题目');
    return cleanName(parts.filter(Boolean).join('-'), 110);
  }
  const DOC_EXT = /\.(docx?|wps|pdf|pptx?|dps|xlsx?|et|rtf|txt)$/i;
  /** 归档文件名：1118-开题报告-题目.docx。压缩包、源码等非文档文件保留原名 */
  function archiveName(original, type, order, date) {
    const name = cleanFileName(original);
    if (!DOC_EXT.test(name) || !type || keepName(type)) return name;
    const ext = splitExt(name)[1];
    const d = (date || ymd()).slice(5).replace('-', '');
    if (isSource(type, name)) { // 外文原文留着自己的名字（期刊页码、英文题目），不然和译文分不清
      const own = splitExt(name)[0].replace(MMDD, '').replace(/^(外文|英文)?(翻译|文献|资料|论文)?(原文)?[-_－—\s]*/, '');
      return cleanFileName([d, cleanName(type, 20).replace(/译文$/, '') + '原文', cleanName(own || order.title, 60)].filter(Boolean).join('-') + ext);
    }
    const base = [d, cleanName(type, 20), cleanName(order.title, 60)].filter(Boolean).join('-');
    return cleanFileName(base + ext);
  }

  /** 文件名里的日期按「改文件那天」算。时间戳太旧或不对，就用今天 */
  function fileDay(mtime, today) {
    const t = today || ymd(), d = mtime ? ymd(new Date(Number(mtime))) : t, n = dayDiff(d, t);
    return n >= 0 && n <= 60 ? d : t;
  }
  /** 文件名开头的 MMDD，没有就是空 */
  const nameDay = (name) => { const m = /^(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])(?=[-_－—.\s])/.exec(name); return m ? m[1] + m[2] : ''; };
  const MMDD = /^(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])[-_－—.\s]+/, AHEAD = 10;
  /** 文件名上那天是哪年哪月哪日。名字只有月日，年份按文件自己的时间推；头天晚上写好、名字写第二天日期的，不能当成去年的 */
  function dayOf(f) {
    const d = nameDay(f.name), day = ymd(new Date(f.mtime)), up = ymd(new Date(f.uploadedAt));
    if (!d) return day;
    const y = Number(day.slice(0, 4)), at = (n) => `${n}-${d.slice(0, 2)}-${d.slice(2)}`, soon = (from, n) => dayDiff(from, at(n)) <= AHEAD;
    return at(soon(day, y + 1) && soon(up, y + 1) ? y + 1 : soon(up, y) ? y : y - 1);
  }
  /** 外文翻译里的原文：和译文是两样东西，不是前后两版。写明「原文」的，没写是译文的 PDF，整篇英文名字的 */
  function isSource(type, name) {
    if (!/翻译|译文|外文/.test(type || '') || !DOC_EXT.test(name)) return false;
    const stem = splitExt(name)[0], head = nameDay(name) ? stem.replace(MMDD, '').split(/[-_－—]/)[0] : stem;
    if (/原文/.test(head)) return !/译文|译稿/.test(head); // 「原文及译文」合在一份里的，是要交的那份
    if (/译/.test(stem)) return false;
    return /\.pdf$/i.test(name) || /(外文|英文)(文献|资料|论文)/.test(head) || (!/[\u4e00-\u9fa5]/.test(stem) && /[a-z]{3,}([\s_,-]+[a-z]{2,}){2,}/i.test(stem));
  }
  /** 同一份东西的先后版本，返回 Map(文件编号 → 第几版)。只数直接放在分类文件夹里、名字开头带日期的文档（1118-开题报告-题目）。
   *  年报、查重报告、外文原文、参考的 PDF 是不同的资料，不是第几版。一个带日期的都没有、又只有一份的，就是它自己 */
  function versions(files) {
    const docs = files.filter((f) => f.type && !keepName(f.type) && !f.subdir && DOC_EXT.test(f.name) && !isSource(f.type, f.name)), part = (f) => f.name.replace(MMDD, '').split(/[-_－—]/)[0];
    const dated = docs.filter((f) => nameDay(f.name) && !/原文(?!.*译文)|数据|查重|素材|资料/.test(part(f))), list = dated.length || docs.length !== 1 ? dated : docs;
    return new Map(list.sort((a, b) => dayOf(a).localeCompare(dayOf(b)) || new Date(a.uploadedAt) - new Date(b.uploadedAt) || a.id - b.id).map((f, i) => [f.id, i + 1]));
  }

  /** 一类里的文件怎么排：有版本的最新在前；不是版本的资料按名字排（2021、2022…）；下发文件新来的在前 */
  const byVersion = (vs) => (a, b) => (vs.get(b.id) || 0) - (vs.get(a.id) || 0) || (isRef(a.type) || !a.type ? b.id - a.id : a.name.localeCompare(b.name, 'zh-CN', { numeric: true }) || a.id - b.id);

  // ---------- 编号：销售的字母 + 日期 + 当天第几单（A、B … Z、AA）。编号是销售编好给来的，程序只读不编 ----------
  const unletters = (s) => { let n = 0; for (const c of s.toUpperCase()) n = n * 26 + c.charCodeAt(0) - 64; return n - 1; };
  /** 读懂编号：开头字母是开单的销售，中间是日期（有的带年，有的只有月日），最后的字母是当天第几单，A 是第一单；大小写都行。
   *  例：K261013B → 销售 K，2026-10-13，第 2 单。读不出来的部分留空 */
  function parseCode(code, refDate) {
    const m = /^([A-Za-z]{1,8})(?:(\d{6}|\d{4})([A-Za-z]{0,2}))?(?![A-Za-z\d])/.exec(String(code || '').trim()), out = { sales: '', date: '', no: 0 };
    if (!m) return out;
    out.sales = m[1].toUpperCase(); if (m[3]) out.no = unletters(m[3]) + 1;
    if (m[2]?.length === 6) out.date = looseDate(m[2]);
    else if (m[2]) {
      // 只有月日：取离现在最近、又不在将来的那一年（留 3 天余量）
      const ref = refDate || ymd(), y = +ref.slice(0, 4), md = '-' + m[2].slice(0, 2) + '-' + m[2].slice(2);
      out.date = [y, y - 1].map((v) => v + md).find((v) => isDate(v) && dayDiff(v, ref) >= -3) || '';
    }
    return out;
  }

  /** 从旧文件夹名反推订单信息，例：Q1117A-财务会计-基于杜邦分析法的…（加钱100做ppt） */
  function parseFolder(name, hasMajor, refDate) {
    const out = { code: '', major: '', title: name, note: '', intakeDate: '' };
    const m = /^([A-Za-z]{1,8}(\d{6}|\d{4})[A-Za-z]{0,2})\s*[-－—_]\s*(.+)$/.exec(name);
    let rest = name;
    if (m) { out.code = m[1]; rest = m[3]; }
    const n = /^(.*?)\s*[（(]([^（）()]*(?:加|钱|ppt|备注|元|急)[^（）()]*)[）)]\s*$/i.exec(rest);
    if (n && n[1]) { rest = n[1]; out.note = n[2]; }
    if (hasMajor) {
      const k = /^([^-－—]{2,16})[-－—](.+)$/.exec(rest);
      if (k) { out.major = k[1].trim(); rest = k[2]; }
    }
    out.title = rest.trim();
    if (m) out.intakeDate = parseCode(m[1], refDate).date;
    return out;
  }

  // ---------- 按文件名猜应该放进哪个文件夹 ----------
  const GUESS = [
    [/任务书/, ['任务书']],
    [/开题/, ['开题报告']],
    [/中期/, ['中期检查', '开题报告']],
    [/大纲|提纲|目录/, ['大纲']],
    [/查重|重复率|检测报告|aigc/i, ['查重报告', '论文']],
    [/文献综述/, ['文献综述', '论文']],
    [/外文|翻译|译文/, ['外文翻译', '文献综述', '论文']],
    [/问卷|访谈|数据|统计|spss/i, ['数据', '问卷数据', '毕业设计']],
    [/计算书|说明书/, ['计算书', '说明书', '论文']],
    [/答辩|ppt|演示|汇报/i, ['PPT', '答辩PPT']],
    [/\.(pptx?|dps|key)$/i, ['PPT', '答辩PPT']],
    [/图纸|装配图|零件图|施工图|\.(dwg|dxf|sldprt|sldasm|slddrw|step|stp|igs|rvt|prt|catpart)$/i, ['图纸', '毕业设计']],
    [/\.(psd|ai|cdr|max|blend|c4d|skp|jpe?g|png|tiff?)$/i, ['设计作品', '毕业设计', '图纸']],
    [/\.(zip|rar|7z|tar|gz|sql|jar|war|apk|exe|java|py|vue|js|html)$/i, ['毕业设计', '图纸', '数据']],
    [/\.(sav|dta|csv|xlsx?|et)$/i, ['数据', '毕业设计']],
    [/论文|初稿|终稿|定稿|二稿|三稿|正文/, ['论文']],
    [/\.(docx?|wps|pdf)$/i, ['论文']],
  ];
  /** 学校、客户发来的模板和通知放「下发文件」：保留原来的名字，也不算要做的项目 */
  const GIVEN = '下发文件', REF = [GIVEN, '参考资料'], isRef = (t) => REF.includes(t);
  /** 原来的名字本身就有用的，不改名：年报、查重报告这些，改成「日期-数据-题目」反而认不出 */
  const keepName = (t) => isRef(t) || /数据|查重|素材|资料/.test(t);
  const GIVEN_RE = /下发|模板|模版|样板|范本|范例|样例|通知|管理办法|(撰写|写作|格式)(要求|规范|说明)|工作手册|指导手册|评分标准/;
  /** 一个文件夹是不是程序包：有工程文件，或者有好几个代码文件。是的话整个放在一起，不拆、不改名 */
  const PROJECT = /(^|\/)(package\.json|pom\.xml|build\.gradle|requirements\.txt|manage\.py|composer\.json|app\.json|[^/]+\.(sln|csproj|vcxproj|uproject|ino|uvprojx?|pro))$/i, CODE = /\.(jsx?|tsx?|vue|py|java|php|cs|cpp|cc|c|h|go|rb|class|jar|sql|css|html?|jsp|wxml|wxss|kt|swift|ipynb)$/i;
  const isProgram = (paths) => paths.some((p) => PROJECT.test(p)) || paths.filter((p) => CODE.test(p)).length >= 3;
  /** 拖进来的整个文件夹放到哪一类：里面的文件一起走 */
  const guessPack = (name, paths, types) => (isProgram(paths) ? guessType('源码', types, true) || '毕业设计' : guessType(name, types, true) || guessType((paths[0] || '').split('/').pop(), types, true));
  /** strict：只在文件名里有明确线索时才给结果，拿不准返回 '' */
  function guessType(fileName, types, strict) {
    if (GIVEN_RE.test(fileName)) return GIVEN;
    const find = (want) => types.find((t) => t.toLowerCase() === want.toLowerCase());
    for (const t of types) if (t.length >= 2 && fileName.toLowerCase().includes(t.toLowerCase())) return t;
    for (const [re, wants] of strict ? GUESS.slice(0, -1) : GUESS) {
      if (!re.test(fileName)) continue;
      for (const w of wants) { const hit = find(w); if (hit) return hit; }
    }
    if (strict) return '';
    return types.includes('毕业设计') ? '毕业设计' : types[0] || '';
  }

  // ---------- 标签 ----------
  // 颜色由人来定，不随日期自动变化。hint：登记消息时识别到这类字眼就建议这个标签；clear：要的东西都交了自动摘掉
  const TAG_HINTS = { '': '不建议', urgent: '急、今天、明天要', week: '最近几天、这周要' };
  // 标签挂在「要的每样东西」上，订单按其中最靠前（最急）的那个排；没有具体要什么时，整单也能标（order.tags）
  const tagsOf = (order, tags) => tags.filter((t) => (order.tags || []).includes(t.id) || (order.asks || []).some((a) => a.tag === t.id));

  // ---------- 字段：内置字段可以改名、开关、排序，不能删；自定义字段随便加 ----------
  // kind: text 文本 | long 多行 | number 数字 | money 金额 | date 日期 | select 单选 | check 是否；virtual 为系统自动算出来的列
  // on 启用；table 显示在表格里；core 必备，不能关
  const GROUPS = [['status', '论文状态'], ['content', '论文内容'], ['money', '结算']];
  const F = (id, name, group, kind, o) => ({ id, name, group, kind, on: true, table: true, builtin: true, ...o });
  /** 订单从哪儿来的。只是开头给的几种，用的时候随手加 */
  const SOURCES = ['自接', '代理', '系统派单', '朋友推荐', '老客户', '同行转单', '一次性', '其他'];
  const DEFAULT_FIELDS = [
    F('code', '稿件编号', 'status', 'text', { core: true }),
    F('title', '论文题目', 'content', 'text', { core: true }),
    F('tags', '标签', 'status', 'virtual', { core: true }),
    F('intakeDate', '对接日期', 'status', 'date'),
    F('checkedDate', '最近检查', 'status', 'date'),
    F('doneItems', '已完成项目', 'status', 'virtual'),
    F('todoItems', '准备完成项目', 'status', 'virtual'),
    F('client', '客户昵称', 'status', 'text'),
    F('note', '备注', 'status', 'long'),
    F('category', '专业类型', 'content', 'virtual', { core: true }),
    F('major', '专业', 'content', 'text'),
    F('degree', '学历', 'content', 'select', { options: ['专科', '本科', '硕士', '博士', '成教', '其他'] }),
    F('school', '学校', 'content', 'text'),
    F('words', '字数要求', 'content', 'text'),
    F('advisor', '导师', 'content', 'text', { table: false }),
    F('dup', '查重要求', 'content', 'text', { table: false }),
    F('aigc', 'AIGC 要求', 'content', 'text', { table: false }),
    F('kind', '订单类型', 'money', 'select', { options: SOURCES }),
    F('platform', '接单平台', 'money', 'select', { options: ['闲鱼', '微信', '朋友介绍', '其他'] }),
    F('sales', '业务员', 'money', 'text'),
    F('price', '接单价', 'money', 'money'),
    F('paid', '已结算', 'money', 'money'),
    F('settle', '结算状态', 'money', 'virtual'),
  ];
  const FOLDER_RULES = {
    add: { tidy: '登记，并自动归类、改名', keep: '只登记，不动文件' },
    rename: { follow: '系统跟着改', revert: '自动改回系统里的名字' },
    remove: { ask: '保留记录，提醒我确认', restore: '自动恢复', follow: '系统跟着删（进回收站）' },
  };
  const PERMS = { edit: '登记和修改', remove: '删除', money: '查看金额', settings: '修改设置' };
  const KINDS = { text: '文本', long: '多行文本', number: '数字', money: '金额', date: '日期', select: '单选', check: '是否' };
  /** 直接存在订单表里的字段，其余都放在 order.extra 里 */
  const COLUMN_FIELDS = ['code', 'title', 'category', 'major', 'client', 'note', 'intakeDate', 'checkedDate'];
  const valueOf = (o, id) => (COLUMN_FIELDS.includes(id) ? o[id] : (o.extra || {})[id] || (id === 'sales' ? parseCode(o.code).sales : (o.extra || {})[id])); // 业务员没填，就看编号开头的字母

  // ---------- 一键复制：拼成一行发给别人、去企微搜群。格式在设置里自己排，空着的那项不写 ----------
  const COPY = { parts: ['major', 'code', 'title'], sep: '-' }, SEPS = { '-': '-', ' ': '空格', _: '_', '/': '/', '': '不隔开' }, SHORT = { code: '编号', title: '题目', client: '昵称' };
  const copiesOf = (s) => (s && Array.isArray(s.copies) && s.copies.length ? s.copies : [COPY]);
  /** 能拼进去的：文字、选项、日期，加上专业类型 */
  const copyFields = (fields) => fields.filter((f) => (f.core || f.on) && (['text', 'select', 'date', 'long'].includes(f.kind) || f.id === 'category'));
  const partName = (id, fields) => SHORT[id] || (fields || []).find((f) => f.id === id)?.name || id;
  const copyName = (c, fields) => c.parts.map((id) => partName(id, fields)).join(c.sep || '·');
  function copyLine(o, c = COPY, cats = []) {
    return c.parts.map((id) => (id === 'category' ? cats.find((x) => x.id === o.category)?.name : valueOf(o, id))).map((x) => String(x ?? '').replace(/\s+/g, ' ').trim()).filter(Boolean).join(c.sep ?? '-');
  }

  /** 结算状态：按接单价和已结算自动算 */
  function settle(order) {
    const p = Number((order.extra || {}).price) || 0, d = Number((order.extra || {}).paid) || 0;
    if (!p) return d ? { key: 'paid', name: '已收 ' + d } : { key: '', name: '' };
    if (d >= p) return { key: 'paid', name: '已结清' };
    return d > 0 ? { key: 'part', name: '部分结算' } : { key: 'none', name: '未结算' };
  }
  /** 需要的都做完了：至少有一样已完成，没有剩下要做的，也没有学生新提的要求 */
  const allDone = (o) => { const v = Object.values(o.items || {}); return v.includes('done') && !v.includes('todo') && !v.includes('doing') && !(o.asks || []).length; };
  const ALL_DONE = '全部完成';
  /** 有的列空着也有意思：写手空着就是自己写 */
  const blankName = (f) => (f && (f.blank || (f.name === '写手' && f.kind === 'select' ? '自己' : ''))) || '';
  /** 分给别的写手的单子：写手那一列填了名字（不是「自己」） */
  const byOther = (o, fields) => { const f = (fields || []).find((x) => (x.core || x.on) && blankName(x) === '自己'), v = f ? String(valueOf(o, f.id) ?? '').trim() : ''; return !!v && v !== '自己'; };
  const itemsIn = (order, states) => Object.keys(order.items || {}).filter((t) => states.includes(order.items[t]));

  // ---------- 从现有表格整块粘贴 ----------
  const ALIAS = {
    code: ['稿件编号', '论文编号', '编号', '订单编号', '单号'], title: ['论文题目', '题目', '论文标题', '标题', '选题'],
    category: ['专业类型', '专业类别', '类别', '类型', '分类'], major: ['专业', '专业名称'], client: ['客户昵称', '客户', '客户名称', '昵称', '微信名', '企微名', '学生', '姓名', '微信', '联系方式'],
    note: ['备注', '前端备注', '后端备注', '目前进度', '进度', '当前进度', '说明', '要求'], intakeDate: ['对接日期', '接单日期', '日期', '下单日期', '登记日期'],
    checkedDate: ['最近检查', '最新检查日期', '最新检查', '检查日期', '最近检查日期'],
    todoItems: ['包含项目', '准备完成项目', '准备完成的项目', '待完成项目', '项目'], doneItems: ['完成项目', '已完成项目', '已经完成的项目', '已完成'],
    degree: ['学历', '层次', '学历层次'], school: ['学校', '院校'], words: ['字数要求', '字数'], advisor: ['导师', '指导老师'],
    dup: ['查重要求', '降重', '查重'], aigc: ['aigc要求', '降重降aigc', '降重降ai', '降aigc', '降ai'], platform: ['接单平台', '平台'], sales: ['业务员', '销售', '客服', '对接人'], kind: ['订单类型', '单子类型', '订单来源', '来源', '渠道'],
    price: ['接单价', '价格', '金额', '总价', '报价'], paid: ['已结算', '付款', '已付', '已收', '定金'],
  };
  /** 解析从 Excel / WPS / 腾讯文档复制出来的内容（制表符分隔，支持带引号的多行单元格） */
  function parseTSV(text) {
    const rows = []; let row = [], cell = '', quoted = false;
    const s = String(text || '').replace(/\r\n?/g, '\n');
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (quoted) { if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += c; }
      else if (c === '"' && cell === '' && (i === 0 || /[\t\n]/.test(s[i - 1]))) quoted = true;
      else if (c === '\t') { row.push(cell.trim()); cell = ''; }
      else if (c === '\n') { row.push(cell.trim()); rows.push(row); row = []; cell = ''; }
      else cell += c;
    }
    row.push(cell.trim()); rows.push(row);
    return rows.filter((r) => r.some(Boolean));
  }
  const ALSO_TITLE = ['论文名称', '定稿名称', '最终题目'];
  const norm = (t) => String(t || '').replace(/[\s（）()：:]/g, '').toLowerCase();
  /** 猜每一列对应哪个字段。返回 {header: 首行是不是表头, map: [字段 id 或 '']} */
  function mapColumns(rows, fields) {
    if (!rows.length) return { header: false, map: [] };
    const used = new Set();
    const hit = rows[0].map((h) => {
      const n = norm(h);
      if (!n) return '';
      if (ALSO_TITLE.includes(n) && !fields.some((x) => x.on && norm(x.name) === n)) return '?';
      if (ALIAS.note.some((a) => norm(a) === n) && used.has('note') && !fields.some((x) => x.on && x.id !== 'note' && norm(x.name) === n)) return 'note'; // 分成好几列的备注，合成一列
      const f = fields.find((x) => x.on && !used.has(x.id) && norm(x.name) === n) || fields.find((x) => x.on && !used.has(x.id) && (ALIAS[x.id] || []).some((a) => norm(a) === n));
      if (f && f.id !== 'tags' && f.id !== 'settle') { used.add(f.id); return f.id; }
      return '';
    });
    // 「论文名称」也是题目。表里已经有「论文题目」就不重复收，由人自己选要不要
    const at = hit.includes('title') ? -1 : hit.indexOf('?'); hit.forEach((x, i) => { if (x === '?') hit[i] = i === at ? 'title' : ''; });
    const n = hit.filter(Boolean).length;
    if (n >= 2 || (n === 1 && rows[0].length === 1)) {
      return { header: true, map: hit };
    }
    const width = Math.max(...rows.map((r) => r.length));
    return { header: false, map: Array.from({ length: width }, (_, i) => ['title', 'major', '', 'client'][i] || '') };
  }
  /** 表格里写的项目名对到这个类别的项目：「开题」→「开题报告」，「答辩ppt」→「PPT」。对不上就照原样 */
  function itemName(t, types) {
    return types.find((x) => norm(x) === norm(t) || norm('答辩' + x) === norm(t)) || (t.length >= 2 && types.find((x) => norm(x).startsWith(norm(t)))) || guessType(t, types, true) || t;
  }
  /** 把一行单元格变成订单输入 */
  function rowToOrder(cells, map, settings, defaultCategory) {
    const o = { category: defaultCategory, extra: {} }; let todo = null, done = null;
    const split = (v) => v.split(/[、,，;；/\n+＋]+|\s{1,}/).map((x) => x.trim()).filter(Boolean);
    map.forEach((id, i) => {
      const v = (cells[i] || '').trim();
      if (!id || !v) return;
      const f = settings.fields.find((x) => x.id === id);
      if (id === 'category') { const c = settings.categories.find((x) => x.name === v || norm(x.name) === norm(v) || x.name.replace(/类$/, '') === v.replace(/类$/, '')); if (c) o.category = c.id; }
      else if (id === 'todoItems') todo = split(v);
      else if (id === 'doneItems') done = split(v);
      else if (f.kind === 'date') { const d = looseDate(v); if (d) o[COLUMN_FIELDS.includes(id) ? id : '_'] = d; if (d && !COLUMN_FIELDS.includes(id)) o.extra[id] = d; delete o._; }
      else if (f.kind === 'money' || f.kind === 'number') { const m = /-?\d+(\.\d+)?/.exec(v.replace(/,/g, '')); if (m) o.extra[id] = Number(m[0]); }
      else if (id === 'note') o.note = o.note ? o.note + '；' + v : v;
      else if (COLUMN_FIELDS.includes(id)) o[id] = v;
      else o.extra[id] = f.kind === 'check' ? /^(是|有|✓|√|true|1|yes)$/i.test(v) : v;
    });
    if (todo || done) {
      const c = settings.categories.find((x) => x.id === o.category);
      const name = (t) => itemName(t, c ? c.types : []);
      o.items = {};
      for (const t of todo || []) o.items[name(t)] = 'todo';
      for (const t of done || []) o.items[name(t)] = 'done';
    }
    return o;
  }

  // ---------- 默认设置：照着现有文件夹的分法 ----------
  const BASE = ['任务书', '开题报告', '大纲', '论文', 'PPT'];
  const DEFAULT_SETTINGS = {
    rev: 1,
    fields: DEFAULT_FIELDS,
    // 有人直接在文件夹里动文件时怎么办
    folderRules: { add: 'tidy', rename: 'follow', remove: 'ask' },
    categories: [
      { id: 'c1', name: '计算机类', major: false, types: ['任务书', '开题报告', '大纲', '毕业设计', '论文', 'PPT'] },
      { id: 'c2', name: '艺术类', major: true, types: [...BASE, '设计作品'] },
      { id: 'c3', name: '机械类', major: true, types: [...BASE, '图纸', '毕业设计'] },
      { id: 'c4', name: '文科类', major: true, types: [...BASE, '数据'] },
      { id: 'c5', name: '土木类', major: true, types: [...BASE, '图纸', '计算书'] },
      { id: 'c6', name: '医学类', major: true, types: [...BASE, '数据'] },
    ],
    tags: [
      { id: 't1', name: '紧急', color: 'red', hint: 'urgent', clear: true },
      { id: 't2', name: '最近一周', color: 'blue', hint: 'week', clear: true },
      { id: 't3', name: '等回复', color: 'amber', hint: '', clear: false },
      { id: 't4', name: '可以交付', color: 'green', hint: '', clear: false },
    ],
  };
  const COLORS = ['red', 'orange', 'amber', 'green', 'teal', 'blue', 'violet', 'pink', 'gray'];
  const STATES = { none: '不需要', todo: '待做', doing: '进行中', done: '已完成' };

  // 扫描与上传文件夹时忽略的内容
  const IGNORE_FILE = /^(~\$.*|\.~.*|~.*\.tmp|.*\.tmp|.*\.crdownload|.*\.part|thumbs\.db|desktop\.ini|\.ds_store)$/i;
  const IGNORE_DIR = /^(node_modules|\.git|\.svn|__pycache__|\.venv)$/i;

  return {
    ymd, isDate, dayDiff, looseDate, cleanName, cleanFileName, cleanSubdir, splitExt, orderName, COPY, SEPS, copiesOf, copyFields, partName, copyName, copyLine, folderName, archiveName, fileDay, nameDay, dayOf, isSource, versions, byVersion, DOC_EXT,
    parseCode, parseFolder, guessType, GIVEN, isRef, keepName, isProgram, guessPack, tagsOf, settle, itemsIn, allDone, ALL_DONE, blankName, byOther, valueOf, parseTSV, mapColumns, rowToOrder, itemName,
    GROUPS, KINDS, SOURCES, FOLDER_RULES, PERMS, TAG_HINTS, COLUMN_FIELDS, DEFAULT_FIELDS, DEFAULT_SETTINGS, COLORS, STATES, IGNORE_FILE, IGNORE_DIR,
  };
});
