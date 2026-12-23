'use strict';
/* 看一眼最前面的窗口：只取标题和所属程序名，用来在收群消息时认出是哪个群。只支持 Windows，失败就当不知道。 */
const path = require('node:path');
// 聊天程序。只有这些程序的窗口标题才可能是群名
const CHAT = /^(wechat|weixin|wechatappex|wxwork|qq|tim|dingtalk|feishu|lark)(\.exe)?$/i;
// 主窗口的标题是程序名，不是群名
const GENERIC = /^(微信|企业微信|WeChat|Weixin|WeCom|WXWork|QQ|TIM|钉钉|DingTalk|飞书|Feishu|Lark)(\s*[（(]\d+[)）])?$|^(朋友圈|图片查看|图片和视频|文件|聊天记录|设置|微信发送给|选择联系人)/i;
let api;
function load() {
  if (api !== undefined) return api;
  try {
    const koffi = require('koffi'), u = koffi.load('user32.dll'), k = koffi.load('kernel32.dll');
    api = {
      fg: u.func('void* __stdcall GetForegroundWindow()'), text: u.func('int __stdcall GetWindowTextW(void* h, _Out_ uint16_t* s, int n)'),
      pid: u.func('uint32_t __stdcall GetWindowThreadProcessId(void* h, _Out_ uint32_t* pid)'), open: k.func('void* __stdcall OpenProcess(uint32_t a, bool i, uint32_t pid)'),
      image: k.func('bool __stdcall QueryFullProcessImageNameW(void* h, uint32_t f, _Out_ uint16_t* s, _Inout_ uint32_t* n)'), close: k.func('bool __stdcall CloseHandle(void* h)'),
    };
  } catch (e) { api = null; load.error = e; }
  return api;
}
/** {title, app}，拿不到是 null */
function foreground() {
  const a = load(); if (!a) return null;
  const h = a.fg(); if (!h) return null;
  const s = Buffer.alloc(1024), n = a.text(h, s, 512), pid = [0]; a.pid(h, pid);
  const p = a.open(0x1000, false, pid[0]); let app = ''; // 只要「查询基本信息」这一项最低权限
  if (p) { const b = Buffer.alloc(2048), len = [1024]; if (a.image(p, 0, b, len)) app = path.win32.basename(b.toString('utf16le', 0, len[0] * 2)); a.close(p); }
  return { title: s.toString('utf16le', 0, n * 2), app };
}
/** 从窗口信息里认群名；不是单独拖出来的聊天窗口就返回空 */
function groupOf(w) {
  const t = (w?.title || '').trim();
  return w && CHAT.test(w.app) && t && t.length <= 60 && !GENERIC.test(t) ? t.replace(/\s*[（(]\d+[)）]$/, '') : '';
}
module.exports = { foreground, groupOf, load };
