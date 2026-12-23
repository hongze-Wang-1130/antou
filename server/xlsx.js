'use strict';
/* 导出真正的 .xlsx（WPS / Excel 直接打开），不依赖第三方库。 */
const zlib = require('node:zlib');
const R = require('../ui/rules.js');

const esc = (s) => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const FILL = { red: 'FFF8D3D0', orange: 'FFFBDFC6', amber: 'FFFBEBC0', green: 'FFD3EBD6', teal: 'FFCDEBE7', blue: 'FFD2E3F8', violet: 'FFE3DAF6', pink: 'FFF8D6E5', gray: 'FFE6E8EB' };

function zip(files) {
  const parts = [], central = []; let offset = 0;
  for (const [name, text] of files) {
    const raw = Buffer.from(text, 'utf8'), data = zlib.deflateRawSync(raw), n = Buffer.from(name), crc = zlib.crc32(raw);
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x0800, 6); h.writeUInt16LE(8, 8); h.writeUInt16LE(0x21, 12);
    h.writeUInt32LE(crc, 14); h.writeUInt32LE(data.length, 18); h.writeUInt32LE(raw.length, 22); h.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); h.copy(c, 6, 4, 30); c.writeUInt32LE(offset, 42);
    parts.push(h, n, data); central.push(c, n); offset += 30 + n.length + data.length;
  }
  const dir = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, dir, end]);
}
const colName = (i) => { let s = ''; for (i += 1; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + (i - 1) % 26) + s; return s; };

function cellOf(o, f, settings) {
  switch (f.id) {
    case 'tags': return R.tagsOf(o, settings.tags).map((t) => t.name).join('、') || (R.allDone(o) ? R.ALL_DONE : '');
    case 'doneItems': return R.itemsIn(o, ['done']).join('、');
    case 'todoItems': return R.itemsIn(o, ['todo', 'doing']).join('、');
    case 'category': return settings.categories.find((c) => c.id === o.category)?.name || '';
    case 'settle': return R.settle(o).name;
    default: { const v = R.valueOf(o, f.id); return v === true ? '是' : v ?? ''; }
  }
}

/** align：{'*': 整张表, 字段 id: 单独设的}，值为 l 左、c 中、r 右；和屏幕上看到的一致，默认居中 */
function ordersToXlsx(orders, settings, align, want) {
  const fields = settings.fields.filter((f) => f.on);
  const body = [...fields, { id: '_asks', name: '学生要的', kind: 'text' }, { id: '_status', name: '状态', kind: 'text' }, { id: '_folder', name: '文件夹', kind: 'text' }];
  // want：只要这几列，按给的顺序排
  const cols = [{ id: '_no', name: '序号', kind: 'number' }, ...(Array.isArray(want) ? want.map((id) => body.find((f) => f.id === id)).filter(Boolean) : body)];
  // 往右翻时，序号、编号、题目钉在左边
  let pin = 1; while (cols[pin] && ['code', 'title'].includes(cols[pin].id)) pin++; if (pin >= cols.length) pin = 0;
  const colors = Object.keys(FILL), N = 2 + colors.length, AL = ['left', 'center', 'right'];
  const al = (f) => { const i = 'lcr'.indexOf(align?.[f.id] || align?.['*'] || 'c'); return i < 0 ? 1 : i; };
  const width = (f) => ({ title: 46, note: 26, _folder: 60, _asks: 30, _no: 6, doneItems: 24, todoItems: 24 }[f.id] || (f.kind === 'date' ? 12 : 14));
  const cell = (r, c, v, style) => {
    const ref = colName(c) + r;
    if (typeof v === 'number') return `<c r="${ref}" s="${style}"><v>${v}</v></c>`;
    return v === '' || v === null ? `<c r="${ref}" s="${style}"/>` : `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
  };
  const rows = [`<row r="1" ht="24" customHeight="1">${cols.map((f, i) => cell(1, i, f.name, 1 + al(f) * N)).join('')}</row>`];
  orders.forEach((o, n) => {
    const r = n + 2, tag = R.tagsOf(o, settings.tags)[0];
    rows.push(`<row r="${r}">${cols.map((f, i) => {
      let v;
      if (f.id === '_no') v = n + 1;
      else if (f.id === '_asks') v = o.asks.map((a) => [a.type, a.what && `（${a.what}）`, a.said && ' ' + a.said, a.tag && `［${settings.tags.find((t) => t.id === a.tag)?.name || ''}］`].filter(Boolean).join('')).join('；');
      else if (f.id === '_status') v = o.status === 'done' ? '已完结' : '进行中';
      else if (f.id === '_folder') v = o.folder.replace(/\//g, '\\');
      else v = cellOf(o, f, settings);
      return cell(r, i, v, (f.id === 'tags' && tag ? 3 + colors.indexOf(tag.color) : 2) + al(f) * N);
    }).join('')}</row>`);
  });
  const last = colName(cols.length - 1) + (orders.length + 1);
  const border = '<border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"><color rgb="FFE1E4E8"/></left><right style="thin"><color rgb="FFE1E4E8"/></right><top style="thin"><color rgb="FFE1E4E8"/></top><bottom style="thin"><color rgb="FFE1E4E8"/></bottom><diagonal/></border>';
  const xf = (font, fill, h) => `<xf numFmtId="0" fontId="${font}" fillId="${fill}" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="${h}" vertical="center" wrapText="${font ? 0 : 1}"/></xf>`;
  const ns = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  return zip([
    ['[Content_Types].xml', head + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>'],
    ['_rels/.rels', head + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
    ['xl/workbook.xml', head + `<workbook ${ns} xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="订单" sheetId="1" r:id="rId1"/></sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', head + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'],
    ['xl/styles.xml', head + `<styleSheet ${ns}><fonts count="2"><font><sz val="11"/><name val="微软雅黑"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="微软雅黑"/></font></fonts><fills count="${3 + colors.length}"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF1F3A4D"/></patternFill></fill>${colors.map((c) => `<fill><patternFill patternType="solid"><fgColor rgb="${FILL[c]}"/></patternFill></fill>`).join('')}</fills><borders count="2">${border}</borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${1 + N * 3}"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>${AL.map((h) => xf(1, 2, h) + xf(0, 0, h) + colors.map((_, i) => xf(0, 3 + i, h)).join('')).join('')}</cellXfs></styleSheet>`],
    ['xl/worksheets/sheet1.xml', head + `<worksheet ${ns}><sheetViews><sheetView workbookViewId="0"><pane ${pin ? `xSplit="${pin}" ` : ''}ySplit="1" topLeftCell="${colName(pin)}2" activePane="${pin ? 'bottomRight' : 'bottomLeft'}" state="frozen"/></sheetView></sheetViews><cols>${cols.map((f, i) => `<col min="${i + 1}" max="${i + 1}" width="${width(f)}" customWidth="1"/>`).join('')}</cols><sheetData>${rows.join('')}</sheetData><autoFilter ref="A1:${last}"/></worksheet>`],
  ]);
}
module.exports = { ordersToXlsx };
