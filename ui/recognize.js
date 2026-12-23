/*
 * 消息识别：把学生发来的话变成「订单信息 + 要什么 + 原话里的时间」。
 * 时间只作备注，并在登记的那一刻用来建议标签颜色，之后不参与任何计算。
 * 全部是本地规则，不联网，消息内容不会发到任何地方。
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory(require('./rules.js'));
  else root.Recognize = factory(root.Rules);
})(typeof self !== 'undefined' ? self : this, function (R) {
  'use strict';

  // 程序自己加在聊天里的记号行：换人说话了、提到的文件名、昵称、时间。认字的时候不当成内容
  const MARK = '\u2063', plain = (t) => t.replace(/\u2063[^\n]*(?:\n|$)/g, '');
  const CN = { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
  const num = (s) => (/^\d+$/.test(s) ? +s : s === '半' ? 0.5 : s.length === 2 && s[0] === '十' ? 10 + CN[s[1]] : CN[s] || 0);
  const addDays = (today, n) => { const [y, m, d] = today.split('-').map(Number); return R.ymd(new Date(y, m - 1, d + n)); };
  const weekday = (today) => (new Date(today + 'T00:00').getDay() + 6) % 7; // 周一 = 0

  /** 找出一句话里的日期。返回 [{date, index, text}] */
  function findDates(s, today) {
    const out = [];
    let left = s;
    const take = (re, fn) => {
      left = left.replace(re, (...a) => {
        const text = a[0], index = a.find((x, i) => i > 0 && typeof x === 'number');
        const date = fn(...a);
        if (!date || !R.isDate(date)) return text;
        out.push({ date, index, text });
        return '\u0001'.repeat(text.length); // 占位，避免同一段被后面的规则再认一次
      });
    };
    take(/(20\d\d)\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})\s*[日号]?/g, (t) => R.looseDate(t.replace(/号$/, '日'), today));
    take(/(?<!\d)(1[0-2]|0?[1-9])\s*月\s*(3[01]|[12]\d|0?[1-9])\s*[日号]?/g, (_t, m, d) => R.looseDate(`${m}月${d}日`, today));
    take(/(?<![\d.])(1[0-2]|0?[1-9])[./-](3[01]|[12]\d|0?[1-9])(?![\d.]|\s*(?:w|万|k|千|字|元|块|%|％|折|版|个|天))/gi, (_t, m, d) => R.looseDate(`${m}.${d}`, today));
    take(/大后天/g, () => addDays(today, 3));
    take(/后天/g, () => addDays(today, 2));
    take(/明[天日早晚]|明儿/g, () => addDays(today, 1));
    take(/今[天日晚]|今儿/g, () => today);
    take(/(这|本|下下|下)?(?:个)?(?:周|星期|礼拜)([一二三四五六日天])/g, (_t, pre, w) => {
      const idx = '一二三四五六日'.indexOf(w === '天' ? '日' : w), cur = weekday(today);
      if (pre === '下') return addDays(today, 7 - cur + idx);
      if (pre === '下下') return addDays(today, 14 - cur + idx);
      return addDays(today, idx >= cur ? idx - cur : pre ? idx - cur : idx - cur + 7);
    });
    take(/(这|本)?周末/g, () => addDays(today, Math.max(0, 5 - weekday(today))));
    take(/下(?:个)?(?:周|星期|礼拜)/g, () => addDays(today, 7 - weekday(today) + 4));
    take(/(?:这|本)(?:个)?(?:周|星期|礼拜)(?:内|之内)?/g, () => addDays(today, 6 - weekday(today)));
    take(/(\d{1,2}|[一二两三四五六七八九十]{1,2})\s*(?:天|日)(?:之?[内后]|左右)/g, (_t, n) => addDays(today, num(n)));
    take(/(一|两|二|三|\d)\s*(?:个)?(?:周|星期|礼拜)(?:之?[内后]|左右)/g, (_t, n) => addDays(today, num(n) * 7));
    take(/(?<!\d)(1[0-2]|[1-9])月底/g, (_t, m) => { const y = +today.slice(0, 4); return R.ymd(new Date(+m < +today.slice(5, 7) ? y + 1 : y, +m, 0)); });
    take(/(下个?月|这个?月|本月)?月?底/g, (t, p) => (/月|^底$/.test(t) && t !== '底' ? R.ymd(new Date(+today.slice(0, 4), +today.slice(5, 7) + (p && p.startsWith('下') ? 1 : 0), 0)) : ''));
    take(/(?<![\d.])(3[01]|[12]\d|[1-9])\s*[号日](?!线|楼)/g, (_t, d) => {
      const y = +today.slice(0, 4), m = +today.slice(5, 7), day = String(d).padStart(2, '0');
      const a = `${y}-${String(m).padStart(2, '0')}-${day}`;
      if (R.isDate(a) && a >= today) return a;
      return R.ymd(new Date(y, m, +d));
    });
    return out.sort((a, b) => a.index - b.index);
  }

  // 学生口中的说法 → 文件分类（取该类别里有的第一个）
  const THINGS = [
    [/护理个案(?:报告)?(?:手册)?|个案(?:护理)?(?:报告(?:手册)?|手册)/, ['个案报告手册', '护理个案', '个案报告']],
    [/(?:实习|见习|实践|调研|调查)(?:手册|报告|日志|周记|日记|总结)|指导记录表?/, null],
    [/任务书/, ['任务书']], [/开题(?:报告|答辩)?/, ['开题报告']], [/中期(?:检查|报告)?/, ['中期检查']], [/大纲|提纲|框架/, ['大纲']],
    [/查重报告|检测报告/, ['查重报告']], [/文献综述|综述/, ['文献综述']], [/外文翻译|翻译|译文/, ['外文翻译']],
    [/ppt|答辩稿|幻灯片|演示文稿/i, ['PPT', '答辩PPT']], [/计算书/, ['计算书']], [/图纸|cad|装配图|零件图|施工图/i, ['图纸']],
    [/问卷|数据|spss/i, ['数据', '问卷数据']], [/设计作品|作品|海报|效果图/, ['设计作品', '毕业设计']],
    [/毕业设计|毕设|程序|代码|源码|软件|小程序/, ['毕业设计', '设计作品']],
    [/论文|初稿|二稿|三稿|终稿|定稿|正文|全文/, ['论文']],
  ];
  function findThings(s, types) {
    const out = [];
    let left = s;
    for (const [re, wants] of THINGS) {
      const m = re.exec(left);
      if (!m) continue;
      const hit = wants ? wants.map((w) => types.find((t) => t.toLowerCase() === w.toLowerCase())).find(Boolean) || wants[0] : m[0]; // null：学校特别要的，叫什么就是什么
      if (!out.some((x) => x.type === hit)) out.push({ type: hit, index: m.index });
      left = left.replace(new RegExp(re.source, re.flags.replace('g', '') + 'g'), (t) => '\u0001'.repeat(t.length));
    }
    for (const t of types) if (t.length >= 2 && left.includes(t) && !out.some((x) => x.type === t)) out.push({ type: t, index: left.indexOf(t) });
    return out.sort((a, b) => a.index - b.index).map((x) => x.type);
  }

  const REVISE = /修改|改一?下|改改|返修|返工|重新|批注|意见|要改|改好|没过|退回|调整|补(?:充|上|全|一|点|数据|图|表|内容|参考)|加[上个一点]|[再多]加|加\s*\d|太[少多短长简乱]|要补|不合格|删[掉除]|不对|不够|降重|换成|(?:又|再|还|让|叫|得|需|想|帮忙?|给我|继续)改/;
  // 说清了改哪里的：「论文老师说第二章要补数据」→ 第二章要补数据
  const WHERE = /第[一二三四五六七八九十\d]{1,3}[章节]|摘要|目录|格式|文献|数据|图|表|字数|重复率|结论|绪论|引言|致谢|封面|页码|页眉|排版|批注|标题|公式|降重|界面|功能/;
  function detail(p) {
    if (!REVISE.test(p)) return '';
    let s = p.trim(); for (const [re] of THINGS) if (!/数据/.test(re.source)) s = s.replace(re, ' ');
    if (!WHERE.test(s)) return '修改';
    s = s.replace(/^(?:\s|老师|导师|学校|他|她|我们?|让|叫|说|又|要求|的|把|那个|还|再|是|请|帮忙?|麻烦|你|需要|给我|就是|那边)+/, '').replace(/\s+/g, '').trim();
    for (const d of findDates(s, R.ymd()).reverse()) s = s.replace(d.text, '').replace(/(?:之?前|要|给|交)+$/, '');
    return s.length >= 3 && s.length <= 40 ? s : '修改';
  }
  // 「开题发你了」「任务书已经交了」是给过了；「开题明天要交了」「任务书发了吗」不是
  const GIVEN = /(?<![要得该快])(?:发|给|交|传)(?:过|好|完|给|你|您|他|老师|群里?|过来|过去|出去|上去)*了|已经?(?:发|给|交|传|完成|搞定|提交)|收到|(?:通?过|定稿)了\s*$|不用(?:了|改)|没问题|可以了/;
  const BASE = /(?:根据|按照?|参照|参考|照着?|依据|结合)(?:你们?|您|我们?|他|她|老师|学校|客户|这个|那个|这份|之前|上面|发的|的)*(?:任务书|开题(?:报告)?|大纲|提纲|模板|中期(?:报告)?)/g;
  const RUSH = /(?<!不|别|不着|不太|不算)(?:着?急|尽快|马上|立刻|赶紧|加急|催)/;
  // 明说不急的，不沿用前一句的日期
  const CALM = /不(?:太|着|算|是很|怎么|用)?急|不赶|慢慢来|有空再|不用催/;
  const ASKING = /[吗么没嘛呢]\s*$|有没有|能不能|什么时候|没有?(?:发|给|交|收到)|还没/;

  /** 聊天内容里的需求：逐个分句看「什么东西」和「哪天」，各自配对。given 是聊天里说已经给过的 */
  function findAsks(text, types, today) {
    const asks = new Map(), given = new Set();
    const put = (type, when, revise, rush) => {
      given.delete(type);
      const old = asks.get(type);
      if (!old) asks.set(type, { type, what: revise || '', when: when || null, rush: !!rush });
      else { if (when) old.when = when; if (revise && revise !== '修改' && !old.what.includes(revise)) old.what = old.what && old.what !== '修改' ? `${old.what}，${revise}`.slice(0, 80) : revise; else if (revise && !old.what) old.what = revise; if (rush) old.rush = true; }
    };
    let open = [], last = null, prev = '', near = [], early = false;
    let seen = null;
    const cs = text.split(/[,，。;；!！?？\n]+/);
    for (const [i, c] of cs.entries()) {
      if (!c.trim()) continue;
      // 换了个人说话：前一个人说的日期不套到他说的事上；提到一份文件：接下来说的多半是它
      if (c[0] === MARK) { if (c[1] === 'F') prev = findThings(c.slice(2), types)[0] || prev;
        else { let next = ''; for (let k = i + 1; k < cs.length && cs[k][0] !== MARK; k++) next += cs[k] + '\n'; if (c[1] !== '.' || findDates(next, today).length) { seen = last || seen; last = null; early = false; } } // 同一个人的下一条消息自己带了日期，也不用前一条的
        continue; }
      const dates = findDates(c, today);
      // 一个分句里有几个日期（「今天要开题 明天要ppt」），按日期位置切开
      const parts = dates.length > 1 ? dates.map((d, k) => c.slice(k === 0 ? 0 : d.index, dates[k + 1]?.index)) : [c];
      parts.forEach((p, k) => {
        let things = findThings(p.replace(BASE, (t) => '\u0001'.repeat(t.length)), types); if (/^\s*(?:如果|要是|假如)/.test(p)) things = things.filter((t) => !given.has(t)); const when = dates[k] || null, revise = detail(p),  rush = RUSH.test(p), calm = CALM.test(p);
        // 「第二章要补数据」的数据是论文里的内容，不是另外要的一样东西
        if (revise && revise !== '修改' && things.some((t) => /数据/.test(t))) { const rest = things.filter((t) => !/数据/.test(t)); things = rest.length ? rest : prev ? [prev] : /第.{1,3}[章节]|文献|格式/.test(p) && types.includes('论文') ? ['论文'] : things; }
        if (things.length && !revise && GIVEN.test(p) && !ASKING.test(p) && (!when || when.date <= today)) {
          for (const t of things) { asks.delete(t); given.add(t); }
          open = open.filter((t) => !things.includes(t)); prev = things.at(-1);
          return;
        }
        if (things.length) {
          const own = things.some((t) => open.includes(t)); // 先列了一串，再一样样说日子：各是各的
          for (const t of things) put(t, when, revise, rush || early);
          near = things; early = false;
          if (when) { if (!own) for (const t of open) if (asks.has(t) && !asks.get(t).when) put(t, when); open = own ? open.filter((t) => !things.includes(t)) : []; last = when; }
          else if (calm) { /* 不急，就不配日期 */ }
          else if (last && !open.length) for (const t of things) put(t, last);
          else open.push(...things);
          prev = things.at(-1);
        } else if (revise && prev && !asks.has(prev)) {
          // 「论文发你了，老师让再改一下」：没重复说是什么，就是刚提到的那样
          put(prev, when, revise, rush); near = [prev]; if (when) last = when; else open.push(prev);
        } else if (revise && revise !== '修改' && prev) {
          put(prev, when, revise, rush); // 「论文要改，第三章格式不对」：接着说的是同一样
          if (when) last = when;
        } else if (when) {
          for (const t of open) if (asks.has(t) && !asks.get(t).when) put(t, when);
          open = []; last = when;
        }
        // 「论文和PPT，很急」说的是刚提到的那几样；「急急急，开题报告」说的是后面这样
        if (rush && !things.length) { if (near.some((t) => asks.has(t))) for (const t of near) { if (asks.has(t)) asks.get(t).rush = true; } else early = true; }
      });
    }
    return { asks: [...asks.values()], when: last || seen, given: [...given] };
  }
  /** 「明天」过一天就看不懂了，补上具体是几号；原话本来就有数字或是「这周」这种大概的说法则照抄 */
  function saidText(when) {
    if (!when) return '';
    const t = when.text.trim();
    return /\d/.test(t) && !/天|周/.test(t) ? t : /^(这|本|下)(个)?(周|星期|礼拜)(内|之内)?$/.test(t) ? t : `${t}（${+when.date.slice(5, 7)}月${+when.date.slice(8)}日）`;
  }

  const pick = (re, s) => { const m = re.exec(s); return m ? (m[1] || '').trim() : ''; };
  const label = (names, s) => pick(new RegExp(`(?:^|[\\n，,；;。\\s])(?:${names})\\s*[:：]\\s*([^\\n，,；;。]+)`), s);

  // ---------- 约稿单：一行一项的「名称：内容」，客服发空的，学生填好发回来 ----------
  const FORM = [
    ['code', /^(?:稿件|订单)?编号$/], ['school', /^(?:学校|院校)(?:名称|全称)?$/], ['degree', /^(?:层次|学历)(?:层次)?$/], ['client', /^(?:学生|客户|作者)?(?:姓名|名字)$/],
    ['advisor', /^(?:指导)?(?:导师|老师|教师)(?:姓名|名称|名字)?$/], ['title', /^(?:毕业)?(?:论文|毕设|设计)?(?:题目|标题|选题)(?:名称)?$|^论文名称$/], ['major', /^(?:所学)?专业(?:全称|名称)?$/],
    ['words', /^字数(?:要求)?$/], ['dup', /^(?:重复率|查重率?)(?:要求)?$/], ['aigc', /^(?:aigc|ai)(?:率|检测)?(?:要求)?$/i], ['deadline', /^(?:交稿|截稿|截止|交付)(?:时间|日期)$/], ['note', /^(?:特殊|其他|其它)要求$|^备注$/],
    ['数据', /数据(?:支持)?类型$/], ['-', /^(?:是否.{2,8}|学号|职称|年级|班级|电话|手机号?|联系方式|微信号?|QQ号?)$/i],
  ];
  const HINT = /（[^（）]*）/g, NOT_YET = /^(?:(?:我|目前|现在|暂时?)?(?:还|暂)?(?:没有?|未)(?:选|定|想|写|填|确定|决定|出来?|通知|要求)?(?:好|题)?(?:呢|了|的)?|待定|暂无|无|不(?:太|是很)?(?:清楚|知道|确定|晓得|懂)|[-—/\\?？.。…]+|空)$/;
  /** 一条消息是不是约稿单。是就返回 {got 填了什么, items 要什么, keys 有哪些栏, rest 表以外的话}，不是返回 null */
  function readForm(raw) {
    const got = {}, items = [], keys = [], rest = [], ls = []; let hold = '', n = 0;
    const known = (name) => { const s = name.replace(HINT, '').replace(/^[\s\d.、*＊①-⑳]+|\s+/g, ''); return s && s.length <= 12 && (FORM.find(([, re]) => re.test(s)) || (s.length <= 8 && THINGS.find(([re]) => re.test(s)) && [s])); };
    for (const l0 of String(raw).split('\n')) { // 括号里的说明折成两行的，接回一行
      const l = l0.trim().replace(/\(/g, '（').replace(/\)/g, '）').replace(/\s*([（）])\s*/g, '$1').replace(/（+/g, '（').replace(/）+/g, '）'), next = /^(.{2,8}?)(?:（|[:：])/.exec(l); if (hold && next && known(next[1])) { ls.push(hold); hold = ''; n = 0; }
      const s = hold + l, open = (s.match(/（/g) || []).length - (s.match(/）/g) || []).length;
      if (open > 0 && n < 2) { hold = s; n++; } else { ls.push(s); hold = ''; n = 0; }
    }
    if (hold) ls.push(hold);
    for (const l of ls) {
      let at = -1; for (let i = 0, d = 0; i < l.length; i++) { if (/[（(]/.test(l[i])) d++; else if (/[）)]/.test(l[i])) d = Math.max(0, d - 1); else if (/[:：]/.test(l[i]) && !d) { at = i; break; } }
      if (at < 0) { const m = /^[^（]{2,8}(?:（[^（）]*）)+/.exec(l); if (m) at = m[0].length - 1; } // 冒号没认出来
      const k = at > 0 && known(l.slice(0, at + 1).replace(/[:：]$/, '')), name = k && l.slice(0, at + 1).replace(HINT, '').replace(/[\s:：]+/g, ''), f = k && k.length > 1 && k;
      if (!k) { if (l && !/^.{0,8}(?:约稿|下单|接单|登记|信息)(?:单|表).{0,8}$/.test(l)) rest.push(l); continue; }
      let v = l.slice(at + 1).replace(/^[\s:：]+/, '').trim(); if (/^（[^（）]*）?$/.test(v) || NOT_YET.test(v.replace(HINT, '').trim())) v = '';
      keys.push(f ? f[0] : name); if (!v) continue;
      if (!f) { if (!/^(?:不|无|没)/.test(v)) items.push([name, /^(?:需?要|是|有|对)的?$/.test(v) ? '' : v]); } else if (f[0] !== '-' && !got[f[0]]) got[f[0]] = v;
    }
    return new Set(keys).size >= 3 || keys.length >= 4 ? { got, items, keys, rest: rest.join('\n') } : null;
  }
  const LEVEL = [[/博士/, '博士'], [/硕士|研究生/, '硕士'], [/国开|开放大学/, '国开'], [/成本|成教|成人|函授/, '成教'], [/专升本|本科/, '本科'], [/专科|大专|高职/, '专科']];
  /** 几张填过的表合成一张：以填得最全的为准，别处写得不一样的记在 also 里给人看 */
  function mergeForms(forms) {
    const out = { got: {}, items: [], keys: [], also: {} };
    for (const f of [...forms].sort((a, b) => Object.keys(b.got).length - Object.keys(a.got).length)) {
      for (const [k, v] of Object.entries(f.got)) if (!out.got[k]) out.got[k] = v; else if (out.got[k] !== v) (out.also[k] ||= []).push(v);
      out.items.push(...f.items.filter(([t]) => !out.items.some(([x]) => x === t))); out.keys.push(...f.keys);
    }
    return out;
  }
  /** 题目里的破折号常认成两个「一」，引号常认成半个：补成一对 */
  function tidyTitle(t) {
    t = t.replace(/(?:一一|[-—–－]{1,3}一|一[-—–－]{1,3}|[-—–－]{2,})(?=以|基于|来自|兼)/g, '——');
    return /[“”]/.test(t) && (t.match(/[“”"＂]/g) || []).length % 2 === 0 ? t.replace(/[“”"＂]/g, (() => { let n = 0; return () => (n++ % 2 ? '”' : '“'); })()) : t;
  }
  /** 表里填的 → 订单信息 */
  function formInfo(f, settings) {
    const g = f.got, o = { extra: {} }, opts = settings.fields.find((x) => x.id === 'degree')?.options || [], note = [];
    if (g.title) o.title = tidyTitle(g.title); if (g.client) o.client = g.client; if (g.code && R.parseCode(g.code).date) o.code = g.code; if (g.major) o.major = g.major.replace(/(.)专业$/, '$1');
    for (const k of ['school', 'advisor', 'words', 'dup', 'aigc']) if (g[k]) o.extra[k] = g[k];
    if (o.extra.advisor) o.extra.advisor = o.extra.advisor.replace(/(.)(?:老师|教授|导师)$/, '$1');
    if (g.degree) o.extra.degree = opts.find((x) => x === g.degree) || LEVEL.find(([re, v]) => re.test(g.degree) && opts.includes(v))?.[1] || g.degree.slice(0, 20);
    // 交稿时间多半没有准日子，也说不清交的是哪一样：原话记进备注，不从里面挑日期
    if (g.deadline) note.push('交稿：' + g.deadline);
    if (g['数据']) note.push('数据：' + g['数据']); if (g.note) note.push(g.note); if (note.length) o.note = note.join('；');
    return o;
  }
  // 群名一般就是「编号-专业」：K261216A-护理
  const CODE = /(?<![A-Za-z\d])([A-Za-z]{1,5}(?:\d{6}[A-Za-z]{0,2}|\d{4}[A-Za-z]))(?![A-Za-z\d])/;
  function codeOf(s) { const m = CODE.exec(s || ''); if (!m || !R.parseCode(m[1]).date) return null; return { code: m[1], tail: s.slice(m.index + m[1].length).replace(/^[\s\-—_－·]+/, '').replace(/(?:论文|毕设|毕业设计)?(?:专业)?(?:对接|交流|服务)?群?(?:[（(]\d+[）)])?$/, '').trim() }; }

  /** 识别订单信息。strict：只认写明了的，不去猜哪一句像题目 */
  function findInfo(text, settings, strict) {
    const o = { extra: {} };
    const flat = plain(text).replace(/[ \t]+/g, ' ');
    o.title = label('论文题目|论文名称|毕设题目|毕业设计题目|题目|标题|选题|课题', flat) || pick(/[《「“"]([^》」”"\n]{6,80})[》」”"]/, flat);
    if (!o.title) {
      const m = /(?:题目|选题|课题)(?:又|已经?|现在|重新|最后|最终)*(?:换|改|定)?(?:成|为|是|叫|了|好|下来)*\s*[:：]?\s*([^\n，,；;。]{6,80})/.exec(flat);
      if (m && !/^(?:你|我|他|她|咱|老师|可以|能|要|还|怎|什么|啥|哪|有|没|不|先|随便)|帮[我忙选想]|[吗么没嘛呢吧不]$/.test(m[1].trim())) o.title = m[1].trim();
    }
    if (!o.title && !strict) {
      // 没写「题目」两个字：找最像论文题目的一句
      const like = flat.split(/[\n，,；;。!！?？]+/).map((x) => x.trim()).filter((x) => x.length >= 8 && x.length <= 80
        && (/^(基于|关于|论(?!文)|浅析|浅谈|试论|面向|新时代|新媒体|乡村|数字)/.test(x) || /(研究|分析|设计与实现|的设计|系统设计|探析|探究|对策|策略|应用|实现|影响|系统|平台|小程序)$/.test(x))
        && !/[吗呢吧呀]$|老师|麻烦|帮我|能不能|可以/.test(x));
      o.title = like.sort((a, b) => b.length - a.length)[0] || '';
    }
    o.title = o.title.replace(/^(是|为|叫|[:：])\s*/, '').replace(/[》」”"]$/, '').trim();
    const rest = o.title ? flat.replace(o.title, '\n') : flat; o.title = tidyTitle(o.title);

    const ex = o.extra;
    ex.school = label('学校|院校', rest) || pick(/((?:(?!我是|我在|我们|学校|专业|本科|[的是在读叫])[一-龥]){2,12}(?:大学|学院|职业技术学院|师范|党校))/, rest);
    // 「江城理工大学会计学专业」：先把学校拿掉，再找专业
    const noSchool = ex.school ? rest.split(ex.school).join('\n') : rest;
    o.major = label('专业名称|专业', noSchool) || pick(/(?:我是|学的?是?|读|^|[\s，,。；;\n（(]|大学|学院|本科|专科|硕士|研究生)([一-龥]{2,12}?)专业/, noSchool);
    o.major = o.major.replace(/专业$/, '').replace(/^(我是|我们|学的是|是|的|学|读|本科|专科)/, '');
    if (/^(什么|哪个|这个|我的|我们|相关|本)$/.test(o.major)) o.major = '';
    ex.degree = /博士/.test(rest) ? '博士' : /硕士|研究生|研[一二三]/.test(rest) ? '硕士' : /专升本|本科|学士|大四/.test(rest) ? '本科' : /专科|大专|高职|大三/.test(rest) ? '专科' : '';
    ex.advisor = label('导师|指导老师|指导教师', rest) || pick(/(?:导师|指导老师|指导教师)(?:是|叫)?\s*(?!名称|姓名)([一-龥]{2,4})(?:老师|教授)?(?=[\s，,。；;\n]|$)/, rest);
    const w = /(\d+(?:\.\d+)?|[一二两三四五六七八九十])\s*(w|万|k|千)?\s*字(?:左右|以上|以内)?/i.exec(rest);
    if (w && (w[2] || +w[1] >= 500)) ex.words = w[0].replace(/\s/g, '').replace(/w/i, '万').replace(/k/i, '千');
    const money = /(?:价格|报价|总价|费用|全款|一共|共|收|价)\s*[:：是]?\s*(\d{2,6}(?:\.\d{1,2})?)(?!\s*(?:字|w|万|%|％|天|号|月|[-/.]\d))/i.exec(rest) || /(?<![\d.])(\d{2,6}(?:\.\d{1,2})?)\s*(?:元|块|rmb|￥)/i.exec(rest) || /[￥¥]\s*(\d{2,6}(?:\.\d{1,2})?)/.exec(rest);
    if (money) ex.price = Number(money[1]);
    // 报单时常在最后只写一个数：「……周五前要，600」。年份和电话不算
    else if (o.title) { const m = /[，,、\s]([1-9]\d{2,4})\s*[。.]?\s*$/m.exec(rest); if (m && !/^(?:19|20)\d\d$/.test(m[1])) ex.price = Number(m[1]); }
    const paid = /(?:定金|订金|已付|先付|付了|首付)\s*[:：]?\s*(\d{2,6}(?:\.\d{1,2})?)/.exec(rest);
    if (paid) { ex.paid = Number(paid[1]); if (ex.price === ex.paid && !/(?:价格|报价|总价|一共)/.test(rest)) delete ex.price; }
    ex.dup = pick(/((?:查重|重复率|知网|维普|万方)(?!出来|结果|报告)[^\n，,；;。]{0,14}?\d{1,2}\s*[%％](?:以[下内])?)/, rest);
    ex.aigc = pick(/((?:aigc|ai率|ai检测)[^\n，,；;。]{0,14}?\d{1,2}\s*[%％](?:以[下内])?)/i, rest);
    ex.platform = /闲鱼/.test(rest) ? '闲鱼' : '';
    o.client = label('客户|姓名|名字|学生|微信名|昵称|称呼', rest) || pick(/我叫([一-龥]{2,4})(?=[\s，,。；;\n]|$)/, rest);

    for (const k of Object.keys(ex)) if (ex[k] === '' || ex[k] === undefined) delete ex[k];
    for (const k of ['title', 'major', 'client']) if (!o[k]) delete o[k];
    const cat = guessCategory({ text: flat, major: o.major, title: o.title }, settings);
    if (cat) o.category = cat;
    return o;
  }

  /** 属于哪个专业类型：写了类型名就用；其次看这个专业以前归在哪；再按关键词推。类型是用户自己定的，同一个专业可能叫法不同，所以每组给几个候选名 */
  function guessCategory({ text = '', major = '', title = '' }, settings, orders = []) {
    const cats = settings.categories, bare = (s) => s.replace(/[类科]$/, '');
    const named = cats.find((x) => text.includes(x.name)); if (named) return named.id;
    if (major) {
      const n = new Map();
      for (const o of orders) if (o.major === major && cats.some((c) => c.id === o.category)) n.set(o.category, (n.get(o.category) || 0) + 1);
      if (n.size) return [...n].sort((a, b) => b[1] - a[1])[0][0];
    }
    const hint = major + ' ' + title;
    const KEY = [
      [/计算机|软件|网络工程|物联网|信息管理|人工智能|大数据|spring|vue|java|python|小程序|管理系统|网站|app/i, '计算机', '信息', '理工', '工科'],
      [/机械|机电|车辆|模具|数控|自动化|夹具|减速器|液压|机器人/, '机械', '理工', '工科'], [/土木|建筑工程|工程造价|道路|桥梁|结构设计|施工|给排水|框架结构/, '土木', '建筑', '理工', '工科'],
      [/护理|医学|临床|药学|中医|康复|检验|患者|口腔/, '医学', '护理', '医药'], [/艺术|视觉传达|环境设计|产品设计|动画|服装|美术|音乐|舞蹈|包装设计|海报|品牌/, '艺术', '设计', '美术'],
      [/法学|法律|知识产权/, '法学', '法律', '文科'], [/英语|日语|翻译|外国语/, '外语', '英语', '文科'], [/学前|教育|师范/, '教育', '师范', '文科'],
      [/会计|财务|金融|经济|市场营销|人力|工商|电商|电子商务|盈利|企业|物流|审计/, '经管', '财经', '商科', '经济', '管理', '文科'], [/汉语言|新闻|思政|旅游|管理|历史|社会/, '文科', '人文'],
    ];
    for (const [re, ...names] of KEY) if (re.test(hint)) for (const n of names) { const c = cats.find((x) => bare(x.name) === n); if (c) return c.id; }
    // 自己建的类型，名字和专业对得上也算，比如「会计类」对「会计学」
    return cats.find((x) => bare(x.name).length >= 2 && hint.includes(bare(x.name)))?.id || '';
  }

  // ---------- 这条消息是哪个订单的 ----------
  // 「基于…系统的设计与实现」这类套话谁都有，比对时去掉，只看有区分度的部分
  const STOCK = /基于|设计与实现|设计|实现|研究|分析|系统|平台|管理|及其|对策|影响|的|与|和|以|为例/g;
  const grams = (s) => { const t = String(s || '').replace(STOCK, ' ').replace(/[^一-龥a-zA-Z0-9]/g, '').toLowerCase(); const g = new Set(); for (let i = 0; i < t.length - 1; i++) g.add(t.slice(i, i + 2)); return g; };
  const same = (a, b) => norm(a) === norm(b), norm = (s) => String(s || '').replace(/[（(]\d+[)）]\s*$/, '').replace(/\s+/g, '').toLowerCase();
  // 昵称里的表情、符号截图认不出来，比名字时不看它们
  const bare = (s) => String(s || '').replace(/[^\p{Script=Han}a-zA-Z0-9]/gu, '').toLowerCase();
  const peopleOf = (o) => String((o.extra || {}).people || '').split(/[、,，]/).map((x) => x.trim()).filter(Boolean);
  function score(text, ctx, order, info) {
    const { senders, group, crowd } = ctx, low = (group + '\n' + text).toLowerCase(), ex = order.extra || {};
    let s = 0;
    const client = (order.client || '').trim(), cb = bare(client), named = cb && senders.some((x) => { const b = bare(x); return b === cb || (cb.length >= 2 && b.length >= 2 && (b.includes(cb) || cb.includes(b))); });
    if (group && ex.group && same(group, ex.group)) s += 30;
    if (order.code && order.code.length >= 4 && low.includes(order.code.toLowerCase())) s += 20;
    if (named) s += 14; else if (client.length >= 2 && low.includes(client.toLowerCase())) s += 10;
    // 群里的人：只在一两个单子里出现过的，多半就是这个学生；到处都有的（客服、自己）不算数
    const p = peopleOf(order).map(bare), n = Math.min(99, ...senders.map(bare).filter((x) => x && p.includes(x)).map((x) => crowd.get(x)));
    s += n === 1 ? 12 : n <= 3 ? 5 : 0;
    const a = grams(order.title);
    if (a.size >= 3) {
      const b = grams((info && info.title ? info.title : text) + ' ' + group);
      let k = 0; for (const g of a) if (b.has(g)) k++;
      const r = k / a.size;
      if (r >= 0.35) s += r * 14;
    }
    if (ex.school && ex.school.length >= 3 && low.includes(ex.school.toLowerCase())) s += 3;
    if (order.major && order.major.length >= 2 && text.includes(order.major)) s += 2;
    return s && order.status === 'done' ? s - 3 : s; // 同一个人的老单和新单，先认进行中的
  }
  function matchOrders(text, who, orders, info, group = '') {
    const senders = [].concat(who || []).filter(Boolean), crowd = new Map();
    for (const o of orders) for (const x of new Set(peopleOf(o).map(bare))) crowd.set(x, (crowd.get(x) || 0) + 1);
    return orders.map((o) => ({ order: o, score: score(text, { senders, group, crowd }, o, info) })).filter((x) => x.score >= 4)
      .sort((a, b) => b.score - a.score).slice(0, 5);
  }
  const bestOf = ([m1, m2]) => (m1 && m1.score >= 7 && (!m2 || m2.score < m1.score) ? m1.order : null);

  // ---------- 从微信、企业微信里复制出来的聊天记录 ----------
  const TIME = '(?:(?:20\\d\\d[-/年.])?\\d{1,2}[-/月.]\\d{1,2}日?\\s*)?(?:(?:昨天|今天|前天|星期.|周.)\\s*)?(?:上午|下午|晚上|凌晨|中午)?\\s*\\d{1,2}:\\d{2}(?::\\d{2})?';
  const HEAD = new RegExp('^\\s*([^\\n:：]{1,30}?)\\s*(?:[:：]\\s*$|\\s+' + TIME + '\\s*$)'), ONLY_TIME = new RegExp('^\\s*' + TIME + '\\s*$');
  const LABEL = /题目|名称|专业|学校|学历|字数|导师|价格|要求|时间|日期|备注|姓名|客户|类型|标题|选题|平台|查重|今天|明天|后天|^周.$/;
  const FILES = /[^\s，,。；;：:[\]【】]+\.(?:docx?|pdf|pptx?|xlsx?|wps|zip|rar|7z|dwg|dxf|caj|txt)(?![a-z])/gi;
  const PICS = /\[(?:图片|照片|视频|Photo|Image)\]/gi;
  /** 去掉不是需求的部分：引用的旧消息、@谁、表情、文件名 */
  const clean = (t) => t.replace(/^[「“"][^\n]{0,30}[:：][\s\S]*?[」”"]\s*\n\s*(?:[-—]\s?){5,}\s*\n?/gm, '').replace(/[@＠][^\s @＠，,。]{1,20}[ \s]?/g, ' ')
    .replace(PICS, ' ').replace(/\[[一-龥A-Za-z]{1,6}\]/g, ' ').replace(FILES, (f) => `\n${MARK}F${f}\n`);

  // ---------- 聊天截图 ----------
  // 截图认出来的字，排成「谁：说了什么」。MARK 开头的行是程序自己加的：昵称，或者（后面跟 T）时间
  const ANON = '对方', ME = '我';
  // 字太小时常认错、错了又不成词的几个，换回来
  const SLIP = [[/个家(?=报告|护理|手册|分析)/g, '个案'], [/里复率/g, '重复率'], [/查里(?=率|系统|报告)/g, '查重'], [/不[洁请情]楚/g, '不清楚'], [/交[称搞槁]时/g, '交稿时'], [/时问(?=[（(:：]|$)/g, '时间'], [/指导[救数]师/g, '指导教师'], [/约[搞槁称]单/g, '约稿单']];
  // 客服、同事，不是客户
  const HELPER = /售后|客服|助理|派单|接单员/;
  /**
   * 把一行行字还原成聊天。shot: {w, h, page 背景色, area 聊天那一块的范围, lines:[{text, score, x, y, w, h, bg 底色, box 气泡范围, ink 字有多深}]}
   * 返回 {text, group}：text 交给 parse，group 是窗口顶上的群名（截到了才有）
   */
  function layout({ w: W, h: H, page, area, lines }) {
    const near = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) < 14, chroma = (c) => Math.max(...c) - Math.min(...c), mid = (l) => l.y + l.h / 2;
    const all = lines.filter((l) => l.text && !((l.y <= 1 || l.y + l.h >= H - 1) && l.score < .85)).map((l) => ({ ...l, t: SLIP.reduce((t, [re, v]) => t.replace(re, v), l.text.replace(/\s*([，。！？；：、（）])\s*/g, '$1').replace(/\s+(?=\.(?:docx?|pdf|pptx?|xlsx?|zip|rar|7z)$)/i, '')), bw: l.box.r - l.box.x, bh: l.box.b - l.box.y }));
    if (!all.length) return { text: '', group: '' };
    const lh = all.map((l) => l.h).sort((a, b) => a - b)[all.length >> 1];
    // 连着旁边的会话列表、下面的输入框一起截进来的，只看中间聊天那一块
    const { x: L, r: Rt, y: T, b: B } = area || { x: 0, r: W - 1, y: 0, b: H - 1 }, chat = all.filter((l) => l.x >= L - 2 && l.x < Rt && mid(l) < B + 2);
    const isB = (l) => mid(l) > T && !near(l.bg, page) && !(l.box.x <= L + 3 && l.box.r >= Rt - 4) && l.bh >= l.h * .8;
    // 昵称中间夹着表情，会断成两截，接起来
    const row = (ls) => ls.sort((a, b) => a.x - b.x).reduce((o, l) => { const p = o.find((p) => Math.abs(mid(p) - mid(l)) < lh * .5 && l.x - (p.x + p.w) < lh * 1.8 && l.x >= p.x + p.w - 4); if (p) { p.t += ' ' + l.t; p.w = l.x + l.w - p.x; p.h = Math.max(p.h, l.h); } else o.push({ ...l }); return o; }, []);
    const bubs = [], rest = row(chat.filter((l) => !isB(l))), inside = (l, b) => mid(l) > b.y - 2 && mid(l) < b.b + 2 && l.x < b.r && l.x + l.w > b.x;
    for (const l of chat.filter(isB).sort((p, q) => q.bw * q.bh - p.bw * p.bh)) { // 先大后小，气泡里的小块归到大的里
      const b = bubs.find((b) => inside(l, b));
      if (!b) bubs.push({ ...l.box, bg: l.bg, ls: [l] }); else if (near(b.bg, l.bg)) b.ls.push(l);
    }
    // 头像上的字：旁边紧挨着气泡的小方块
    const size = (b) => Math.max(b.r - b.x, b.b - b.y), tiny = (b) => size(b) < lh * 3.4 && b.ls.length < 3;
    const face = (b) => tiny(b) && (bubs.some((o) => o !== b && o.y < b.b && o.b > b.y && (o.x >= b.r ? o.x - b.r : o.r <= b.x ? b.x - o.r : 99) < lh * 1.8) || (chroma(b.bg) >= 18 && (b.x - L < lh * 1.6 || Rt - b.r < lh * 1.6) && Math.abs((b.r - b.x) - (b.b - b.y)) < lh * .4));
    // 彩色头像先挑出来；白底的小气泡（比如只回一个「急」）旁边是头像，它自己不是
    const real = bubs.filter((b) => !(face(b) && (chroma(b.bg) >= 18 || bubs.some((o) => o !== b && !tiny(o) && o.y < b.b && o.b > b.y && Math.abs(o.x >= b.r ? o.x - b.r : b.x - o.r) < lh * 1.8))));
    if (!real.length) return { text: rest.sort((a, b) => mid(a) - mid(b) || a.x - b.x).map((l) => l.t).join('\n'), group: '' };
    const mine = (b) => { const g = b.x - L, r = Rt - b.r; return chroma(b.bg) >= 18 ? !(g < r / 3 && b.bg[0] > b.bg[2]) : r < g / 2 && r < lh * 6; };
    const top = Math.min(...real.map((b) => b.y)), out = [], used = new Set(), name = (l) => l.t.replace(/[@＠].*$/, '').replace(/[:：]/g, ' ').trim().replace(/(\S)\s+\S$/, '$1').replace(/(\S)[·•;；\-—]+$/, '$1');
    for (const b of real.sort((a, b) => a.y - b.y)) {
      // 一条消息折成几行的接起来；没写满就换行的，是他自己换的行
      const ls = inRows(b.ls), dark = Math.max(...ls.map((l) => l.ink ?? 255)), edge = Math.max(...ls.map((l) => l.x + l.w)); let s = '', prev = null;
      for (const l of ls) {
        if ((l.ink ?? 255) < dark * .72) continue; // 引用的别人的旧话，字是灰的
        if (prev && Math.abs(mid(prev) - mid(l)) < l.h * .5) s += ' ' + l.t; else if (prev && /^[^，。,\n]+\.(?:docx?|pdf|pptx?|xlsx?|zip|rar|7z)$/i.test(l.t) && !s.includes('\n') && !/[，。！？,!?~]|\.\w{2,4}$/.test(s)) s += l.t; else if (prev && b.r - b.x > (Rt - L) * .5 && prev.x + prev.w > edge - l.h * .75 && !/^(?:[^：:\s]{2,8}[：:]|\d{1,2}[.、)）])/.test(l.t)) s += (/[a-z0-9]$/i.test(s) && /^[a-z0-9]/i.test(l.t) ? ' ' : '') + l.t; else s += (s ? '\n' : '') + l.t;
        prev = l;
      }
      if (!s || /^(?:发送|关闭)(?:\(.\))?$/.test(s) || (tiny(b) && /^(?:[WXPZ]|PDF|PPT|DOC|ZIP|RAR|TXT)$/.test(s))) continue; // 输入框的按钮、文件图标
      const me = mine(b), head = !me && rest.filter((l) => !used.has(l) && l.y + l.h <= b.y + l.h * .6 && b.y - (l.y + l.h) < lh * 1.1 && Math.abs(l.x - b.x) < lh * 1.6 && !ONLY_TIME.test(l.t)).at(-1);
      if (head) used.add(head);
      out.push({ y: b.y, who: me ? ME : head ? name(head) : '', s });
    }
    // 昵称末尾的表情有时认成一个怪字：「柚」和「柚必」是同一个人
    const all1 = [...new Set(out.map((o) => o.who))].filter((x) => x && x !== ME); for (const o of out) { const s = all1.find((x) => x !== o.who && o.who.length === x.length + 1 && o.who.startsWith(x)); if (s) o.who = s; }
    unify(out);
    // 中间的小灰字：时间留着算日子，「某某加入了群聊」这类不要
    for (const l of rest) if (!used.has(l) && ONLY_TIME.test(l.t)) { out.push({ y: l.y, time: l.t }); used.add(l); }
    const title = rest.filter((l) => !used.has(l) && l.y + l.h <= top && l.y < Math.max(H * .12, lh * 3) && l.x - L < (Rt - L) * .4 && l.score > .7 && l.t.length >= 2 && l.t.length <= 40).sort((a, b) => b.h - a.h)[0];
    const head = title ? name(title).replace(/\s*[（(]\d+[)）]?\s*$/, '').replace(/\s*外部$/, '').trim() : '', named = out.some((o) => o.who && o.who !== ME);
    // 一对一的聊天没有昵称，顶上写的就是对方的名字
    const other = named || !head ? ANON : head; let last = '';
    return { group: named ? head : '', text: out.sort((a, b) => a.y - b.y).map((o) => { if (o.time) return MARK + 'T' + o.time; if (o.who !== ME) last = o.who || last || other; return `${MARK}${o.who === ME ? ME : o.who || last}\n${o.s}`; }).join('\n') };
  }
  /** 排成一行一行，同一行里从左到右 */
  function inRows(ls) {
    const mid = (l) => l.y + l.h / 2, rows = [];
    for (const l of [...ls].sort((p, q) => mid(p) - mid(q))) { const r = rows.at(-1); if (r && Math.abs(mid(r[0]) - mid(l)) < Math.max(r[0].h, l.h) * .5) r.push(l); else rows.push([l]); }
    return rows.flatMap((r) => r.sort((p, q) => p.x - q.x));
  }
  /** 长一点的昵称，每次认出来差一两个字，算同一个人，用出现最多的那个写法 */
  function unify(out) {
    const n = new Map(); for (const o of out) if (o.who && o.who !== ME) n.set(o.who, (n.get(o.who) || 0) + 1);
    const far = (a, b) => { if (Math.abs(a.length - b.length) > 2) return 9; let p = [...Array(b.length + 1).keys()]; for (let i = 1; i <= a.length; i++) { const q = [i]; for (let j = 1; j <= b.length; j++) q[j] = Math.min(p[j] + 1, q[j - 1] + 1, p[j - 1] + (a[i - 1] !== b[j - 1])); p = q; } return p[b.length]; };
    const names = [...n].sort((a, b) => b[1] - a[1]).map((x) => x[0]), to = new Map(), digits = (s) => s.replace(/[^\da-zA-Z]/g, '');
    for (const x of names) { const y = [...to.values()].find((y) => Math.min(x.length, y.length) >= 6 && digits(x) === digits(y) && far(x, y) <= (Math.min(x.length, y.length) >= 10 ? 2 : 1)); to.set(x, y || x); }
    for (const o of out) if (to.has(o.who)) o.who = to.get(o.who);
  }
  /** 同一个聊天往下翻着截的几张：接成一段，重复的只留一份。接不上返回 '' */
  function joinShots(a, b) {
    const cut = (t) => t.split(/\n(?=\u2063)/), key = (x) => x.replace(/[^一-龥a-zA-Z0-9]/g, ''), A = cut(a), B = cut(b), ka = A.map(key), kb = B.map(key);
    const meet = (p, q) => { for (let j = 0; j < Math.min(3, q.length); j++) if (q[j].length >= 5) { const i = p.lastIndexOf(q[j]); if (i >= 0) return [i, j]; } return null; };
    const m = meet(ka, kb); if (m) return [...A.slice(0, m[0]), ...(kb.length - m[1] >= ka.length - m[0] ? B.slice(m[1]) : A.slice(m[0]))].join('\n');
    const n = meet(kb, ka); return n ? [...B.slice(0, n[0]), ...(ka.length - n[1] >= kb.length - n[0] ? A.slice(n[1]) : B.slice(n[0]))].join('\n') : '';
  }
  /** 聊天里的时间是哪一天：「昨天 18:32」「星期二 21:07」「12月10日 9:00」，只有钟点就是今天 */
  function dayOf(s, today) {
    if (/昨天/.test(s)) return addDays(today, -1); if (/前天/.test(s)) return addDays(today, -2);
    const w = /(?:星期|周)([一二三四五六日天])/.exec(s); if (w) { const n = (weekday(today) - '一二三四五六日'.indexOf(w[1] === '天' ? '日' : w[1]) + 7) % 7; return addDays(today, -(n || 7)); }
    const m = /(?:(20\d\d)[-/年.])?(\d{1,2})[-/月.](\d{1,2})/.exec(s); if (!m) return today;
    const p = (y) => `${y}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`, y = +today.slice(0, 4), d = p(m[1] || y); return !R.isDate(d) ? today : d > today && !m[1] ? p(y - 1) : d > today ? today : d;
  }
  /** 昨天说的「明天」就是今天：不是当天说的话，先换成几月几号再认 */
  function pin(text, day, today) {
    if (!day || day === today) return text;
    return text.split('\n').map((l) => { for (const d of findDates(l, day).reverse()) if (!/\d\s*[月./-]\s*\d/.test(d.text)) l = l.slice(0, d.index) + `${+d.date.slice(5, 7)}月${+d.date.slice(8)}日` + l.slice(d.index + d.text.length); return l; }).join('\n');
  }

  /** 拆成一句句。返回 {msgs:[{sender,text}], senders, pics 图片数, files 提到的文件名} */
  function parse(text, today = R.ymd(), seen = today) {
    const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n'), msgs = [], known = lines.some((l) => l[0] === MARK && l[1] !== 'T');
    let cur = { sender: '', ls: [] }, day = '';
    const start = (name) => { msgs.push(cur); cur = { sender: name.trim().replace(/[@＠].*$/, '').trim() || name.trim(), ls: [], day }; };
    lines.forEach((l) => {
      if (l[0] === MARK) { if (l[1] === 'T' && ONLY_TIME.test(l.slice(2))) { const d = dayOf(l, seen); if (!day) for (const x of [...msgs, cur]) x.day = d; day = d; } else start(l.slice(1)); return; }
      if (known) return cur.ls.push(l);
      if (ONLY_TIME.test(l)) {
        // 昵称一行、时间单独一行的格式
        const name = cur.ls.at(-1), before = cur.ls.at(-2);
        if (name && name.trim().length <= 20 && !before?.trim() && !LABEL.test(name)) { cur.ls.pop(); start(name); }
        return;
      }
      const m = HEAD.exec(l);
      if (m && !LABEL.test(m[1])) return start(m[1]);
      cur.ls.push(l);
    });
    msgs.push(cur);
    const raw = msgs.map((x) => ({ sender: x.sender, day: x.day, raw: x.ls.join('\n').trim() })).filter((x) => x.raw), all = raw.map((x) => x.raw).join('\n');
    return { msgs: raw.map((x) => ({ sender: x.sender, day: x.day || seen, raw: x.raw, text: pin(clean(x.raw).trim(), x.day || seen, today) })), senders: [...new Set(raw.map((x) => x.sender).filter(Boolean))], pics: (all.match(PICS) || []).length, files: [...new Set(all.match(FILES) || [])] };
  }
  const block = (ms, staff) => {
    const senders = [...new Set([...ms.filter((m) => m.form), ...ms].map((m) => m.sender).filter((x) => x && x !== ANON && !staff.includes(x)))], forms = ms.filter((m) => m.form).map((m) => m.form);
    return { sender: senders[0] || '', senders, ...(forms.length && { form: mergeForms(forms) }), text: ms.filter((m) => m.text).map((m, i, l) => (i ? MARK + (m.sender === l[i - 1].sender ? '.' : '') + '\n' : '') + m.text).join('\n'), raw: ms.map((m) => (m.sender ? m.sender + '：' : '') + m.raw).join('\n') };
  };
  const inline = (t) => { const m = /^([一-龥A-Za-z0-9_]{2,12})\s*[:：]\s*(?=\S)/.exec(t); return m && !LABEL.test(m[1]) ? { sender: m[1], raw: t.slice(m[0].length) } : { sender: '', raw: t }; };
  const paragraphs = (t) => t.split(/\n\s*\n+/).map((x) => x.trim()).filter(Boolean).map(inline).map((x) => ({ ...x, text: clean(x.raw).trim() }));

  /** 按人切开 */
  function split(text) {
    const { msgs, senders } = parse(text);
    if (!senders.length) return msgs.flatMap((m) => paragraphs(m.raw)).map((m) => block([m], []));
    return [...new Set(msgs.map((m) => m.sender))].map((s) => block(msgs.filter((m) => m.sender === s), [])).filter((b) => b.text);
  }

  /**
   * 一次复制 → 几个单子。一次复制只可能来自一个聊天，所以多人说话时，先看是不是在聊同一单。
   * opt: {group 群名, orders, settings, today, seen 哪天收进来的, staff 自己人的昵称, mode: '' 自动 | 'one' 合成一单 | 'people' 按人分}
   */
  function gather(text, { group = '', orders = [], settings, staff = [], mode = '', today, seen }) {
    const { msgs, senders, pics, files } = parse(text, today, seen), forms = [], auto = new Set(senders.filter((s) => HELPER.test(s)));
    if (!msgs.length) return [];
    for (const m of msgs) { const f = readForm(m.raw); if (!f) continue; m.text = f.rest && pin(clean(f.rest).trim(), m.day, today); if (Object.keys(f.got).length || f.items.length) { m.form = f; forms.push(f); } else if (m.sender) auto.add(m.sender); } // 发空表的是客服
    for (const m of msgs) if (m.form) auto.delete(m.sender);
    if (senders.every((s) => s === ME || auto.has(s))) auto.clear();
    staff = [...staff, ME, ...auto];
    const others = senders.filter((s) => !staff.includes(s)), wrap = (list) => list.filter((b) => plain(b.text) || b.raw).map((b, i) => ({ ...b, group, auto: [...auto], pics: i ? 0 : pics, files: i ? [] : files }));
    const one = () => wrap([block(msgs, staff)]);
    const people = () => (others.length ? wrap(others.map((s) => block(msgs.filter((m) => m.sender === s), staff))) : wrap(msgs.flatMap((m) => paragraphs(m.raw)).map((m) => block([m], staff))));
    if (mode) return mode === 'one' ? one() : people();
    // 一个群里报了好几单：「小李 要开题」「阿强 论文急用」各占一行
    if (forms.length) return others.length > 1 && new Set(msgs.filter((m) => m.form?.got.client).map((m) => m.form.got.client)).size > 1 && new Set(msgs.filter((m) => m.form).map((m) => m.sender)).size > 1 ? people() : one();
    const live = orders.filter((o) => o.status !== 'done'), listed = new Map(); let ref = null, fresh = 0;
    for (const m of msgs) for (const l of m.text.split('\n')) {
      if (l[0] === MARK) continue;
      const t = l.trim(), hit = live.find((o) => (o.code?.length >= 4 && t.toLowerCase().includes(o.code.toLowerCase())) || (o.title?.length >= 8 && t.includes(o.title)))
        || live.find((o) => o.client?.length >= 2 && t.startsWith(o.client) && /^[\s:：,，、的]|^$|^(?:要|论文|开题|ppt|任务书)/i.test(t.slice(o.client.length)));
      const own = hit ? null : findInfo(t, settings), isNew = !hit && (/^(?:又|再)?(?:新来|新接|新单|新增|来了?(?:一|个|新)|还有(?:一|个)?新)/.test(t) || (own.title && (own.major || own.extra.school)));
      if (hit) ref = hit.id; else if (isNew) ref = 'n' + ++fresh;
      if (ref !== null && t) listed.set(ref, [...(listed.get(ref) || []), t]);
    }
    if (listed.size >= 2) return wrap([...listed].map(([id, ls]) => ({ sender: live.find((o) => o.id === id)?.client || '', senders: [], text: ls.join('\n'), raw: ls.join('\n'), order: typeof id === 'number' ? id : 0 })));
    if (!senders.length) { const list = people(); return list.length > 1 && bestOf(matchOrders('', [], orders, null, group)) ? one() : list; }
    if (others.length <= 1 || (group && bestOf(matchOrders('', [], orders, null, group)))) return one();
    const each = others.map((s) => block(msgs.filter((m) => m.sender === s), staff));
    const known = new Set(each.map((b) => bestOf(matchOrders(b.text, b.senders, orders, null))?.id).filter(Boolean));
    if (known.size >= 2) return people();
    if (known.size === 1) return one();
    const types = settings.categories[0].types, titled = each.filter((b) => findInfo(b.text, settings).title).length, asking = each.filter((b) => findAsks(b.text, types, R.ymd()).asks.length).length;
    return titled >= 2 || (!group && asking >= 2) ? people() : one();
  }

  /** 识别一段（split 或 gather 切好的）。返回 {info, asks, given, tag, matches, best, …原样带上 block} */
  function read(block, settings, orders, today) {
    const now = today || R.ymd();
    const { sender, group = '', senders = sender ? [sender] : [] } = block, text = plain(block.text);
    let info = findInfo(text, settings, !!block.form); const from = codeOf(group) || (!block.form && text.length < 400 ? codeOf(text) : null);
    if (block.form) { const f = formInfo(block.form, settings); info = { ...info, ...f, extra: { ...info.extra, ...f.extra } }; }
    if (from) { info.code ||= from.code; if (!info.major && /^[一-龥]{2,10}$/.test(from.tail) && guessCategory({ major: from.tail }, settings, orders)) info.major = from.tail; }
    const cat = guessCategory({ text: block.form ? '' : text, major: info.major, title: info.title }, settings, orders);
    if (cat) info.category = cat; else if (block.form) delete info.category;
    if (sender && !info.client) info.client = sender;
    if (group) info.extra.group = group;
    if (senders.length) info.extra.people = senders.slice(0, 8).join('、');
    const matches = matchOrders(text, senders, orders, info, group);
    let best = (block.order && orders.find((o) => o.id === block.order)) || bestOf(matches);
    // 群名里的编号最准：有这个编号的单就是它；编号对不上的不算
    if (from && !block.order) { const up = (s) => String(s || '').toUpperCase(), hit = orders.find((o) => o.code && (up(o.code) === up(from.code) || (up(o.code).startsWith(up(from.code)) && /^[一-龥]+$/.test(o.code.slice(from.code.length))))); best = hit || (best && best.code && !(group && best.extra?.group && same(group, best.extra.group)) ? null : best); }
    const guessed = best ? [] : sourceOf(info, orders, settings);
    const catId = best ? best.category : info.category;
    const c = settings.categories.find((x) => x.id === catId) || settings.categories[0];
    const used = orders.filter((o) => c && o.category === c.id).flatMap((o) => Object.keys(o.items || {})).filter((t) => t.length >= 3 && !R.isRef(t)); // 这类专业以前要过的特别的东西，也认得
    const types = [...new Set([...(c ? c.types : []), ...(best ? Object.keys(best.items) : []), ...used])];
    // 题目里的「系统」「设计」和「论文题目」这类字样不能当成要的东西
    let body = block.text;
    for (const v of [info.title, info.major, info.extra.school]) if (v) body = body.split(v).join(' ');
    body = body.replace(/(?:毕业)?论文(?:的)?(?:题目|名称|标题|选题)|毕业设计(?:的)?题目|(?:查重|重复率|aigc|ai率)[^\n，,；;。]*/gi, ' ');
    const found = findAsks(body, types, now);
    // 只在登记这一刻给个建议，由人确认；之后不会随日期变
    const suggest = (when, rush) => { const n = when ? R.dayDiff(now, when.date) : Infinity, hint = rush || n <= 1 ? 'urgent' : n <= 7 ? 'week' : ''; return (hint && settings.tags.find((t) => t.hint === hint)?.id) || ''; };
    const asks = found.asks.map((a) => ({ type: a.type, what: a.what, said: saidText(a.when), tag: suggest(a.when, a.rush) }));
    for (const [name, what] of block.form?.items || []) { const t = findThings(name, types)[0] || name, d = findDates(what, now)[0]; if (!asks.some((a) => a.type === t)) asks.push({ type: t, what: d ? '' : what.slice(0, 60), said: saidText(d), tag: suggest(d) }); }
    const rush = RUSH.test(text);
    if (!asks.length && !found.given.length && (found.when || rush || best)) {
      // 没说清要什么：把提到时间、催得急的那一句原样记下来
      const ls = text.split('\n').filter((l) => l.trim()), l = (found.when && ls.find((x) => x.includes(found.when.text))) || (rush && ls.find((x) => RUSH.test(x))) || ls.at(-1) || '';
      if (l.trim()) asks.push({ type: '', what: l.replace(/\s+/g, ' ').trim().slice(0, 60), said: saidText(found.when), tag: suggest(found.when, rush) });
    }
    const tag = settings.tags.find((t) => asks.some((a) => a.tag === t.id))?.id || '';
    return { ...block, sender, senders, info, asks, given: found.given, tag, matches, best, guessed, also: block.form?.also || {} };
  }
  /** 同一个销售开头的单子，以前几乎都是同一个平台、同一种来源，就先照着填上。返回填了哪几栏，界面上说明是照以前填的 */
  function sourceOf(info, orders, settings) {
    const who = R.parseCode(info.code).sales; if (!who) return [];
    const old = orders.filter((o) => R.parseCode(o.code).sales === who), out = [];
    for (const k of ['platform', 'kind']) {
      if (info.extra[k] || !settings.fields.some((f) => f.id === k)) continue;
      const n = new Map(); let all = 0; for (const o of old) { const v = o.extra?.[k]; if (v) { n.set(v, (n.get(v) || 0) + 1); all++; } }
      const [v, c] = [...n].sort((a, b) => b[1] - a[1])[0] || []; if (c >= 3 && c / all >= .8) { info.extra[k] = v; out.push(k); }
    }
    return out;
  }

  return { ME, ANON, layout, joinShots, dayOf, findDates, findThings, findAsks, findInfo, guessCategory, parse, split, gather, read, matchOrders };
});
