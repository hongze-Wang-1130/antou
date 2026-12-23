/* 截图里的字：找到每一行在哪（det），再一行行认（rec）。全部在本机跑，不联网。
 * 收 {id, blob}，回 {id, w, h, page 背景色, area 聊天那一块, lines:[{text, score, x, y, w, h, bg, box}]}；bg 是这行字的底色，box 是这块底色的范围（就是聊天气泡） */
import * as ort from './ort.wasm.min.mjs';
ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 2) >> 1)) : 1; ort.env.wasm.wasmPaths = new URL('./', import.meta.url).href;

let ready = null;
const load = () => (ready ||= (async () => {
  const opt = { executionProviders: ['wasm'], graphOptimizationLevel: 'all' };
  const [det, rec, keys] = await Promise.all([ort.InferenceSession.create('/ocr/det.onnx', opt), ort.InferenceSession.create('/ocr/rec.onnx', opt), fetch('/ocr/keys.txt').then((r) => r.text())]);
  return { det, rec, keys: ['', ...keys.replace(/\r/g, '').replace(/\n$/, '').split('\n'), ' '] };
})().catch((e) => { ready = null; throw e; }));

const draw = (src, sx, sy, sw, sh, w, h) => { const c = new OffscreenCanvas(w, h), g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(src, sx, sy, sw, sh, 0, 0, w, h); return g.getImageData(0, 0, w, h).data; };
/** 像素 → 模型要的格式（蓝绿红，一个通道一个通道排） */
function tensor(px, w, h, mean, std, out = new Float32Array(3 * w * h), full = w, at = 0) {
  const n = full * h;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4, j = at + y * full + x; for (let c = 0; c < 3; c++) out[c * n + j] = (px[i + 2 - c] / 255 - mean[c]) / std[c]; }
  return out;
}

/** 哪里有字：概率图里连成一片的，就是一行 */
async function find(det, bmp) {
  const { width: W, height: H } = bmp, k = Math.min(W < 1100 ? 2 : W < 1700 ? 1.5 : 1, Math.sqrt(4.5e6 / (W * H))), w = Math.max(32, Math.round(W * k / 32) * 32), h = Math.max(32, Math.round(H * k / 32) * 32);
  const r = await det.run({ [det.inputNames[0]]: new ort.Tensor('float32', tensor(draw(bmp, 0, 0, W, H, w, h), w, h, [.485, .456, .406], [.229, .224, .225]), [1, 3, h, w]) }), p = r[det.outputNames[0]].data;
  const seen = new Uint8Array(w * h), st = new Int32Array(w * h), out = [], fx = W / w, fy = H / h;
  for (let s = 0; s < p.length; s++) {
    if (seen[s] || p[s] < .3) continue;
    let n = 0, sum = 0, x0 = w, x1 = 0, y0 = h, y1 = 0, top = 0; st[top++] = s; seen[s] = 1;
    while (top) { const i = st[--top], x = i % w, y = (i - x) / w; n++; sum += p[i]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) if (j >= 0 && !seen[j] && p[j] >= .3) { seen[j] = 1; st[top++] = j; } }
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1; if (n < 24 || bh < 4 || sum / n < .5) continue;
    const d = bw * bh * 1.6 / (2 * (bw + bh)), a = Math.max(0, x0 - d), b = Math.max(0, y0 - d), c = Math.min(w, x1 + 1 + d), e = Math.min(h, y1 + 1 + d);
    out.push({ x: a * fx, y: b * fy, w: (c - a) * fx, h: (e - b) * fy });
  }
  return out.sort((a, b) => a.y - b.y || a.x - b.x);
}

async function read({ rec, keys }, bmp, boxes) {
  const todo = boxes.map((b) => ({ b, w: Math.max(16, Math.min(1600, Math.ceil(48 * b.w / b.h))) })).sort((a, b) => a.w - b.w), H = 48;
  for (let i = 0; i < todo.length;) { // 差不多宽的放一批，快一些
    let n = 1; while (n < 6 && i + n < todo.length && todo[i + n].w <= todo[i].w * 1.25 + 24) n++;
    const l = todo.slice(i, i + n), w = Math.ceil(l.at(-1).w / 8) * 8, one = 3 * H * w, all = new Float32Array(n * one); i += n;
    l.forEach((t, k) => tensor(draw(bmp, t.b.x, t.b.y, t.b.w, t.b.h, t.w, H), t.w, H, [.5, .5, .5], [.5, .5, .5], all.subarray(k * one, (k + 1) * one), w));
    const o = (await rec.run({ [rec.inputNames[0]]: new ort.Tensor('float32', all, [n, 3, H, w]) }))[rec.outputNames[0]], [, T, C] = o.dims;
    l.forEach((t, k) => { let last = 0, s = '', sum = 0, m = 0; for (let j = 0; j < T; j++) { const at = (k * T + j) * C; let c = 0, v = -1; for (let q = 0; q < C; q++) if (o.data[at + q] > v) { v = o.data[at + q]; c = q; } if (c && c !== last) { s += keys[c] ?? ''; sum += v; m++; } last = c; } t.b.text = s.trim(); t.b.score = m ? sum / m : 0; });
  }
}

/** 每行字的底色，和这块底色有多大 */
function ground(bmp, lines) {
  const { width: W, height: H } = bmp, px = draw(bmp, 0, 0, W, H, W, H), at = (x, y) => { const i = (y * W + x) * 4; return px[i] << 16 | px[i + 1] << 8 | px[i + 2]; }, near = (a, b) => Math.abs((a >> 16) - (b >> 16)) + Math.abs((a >> 8 & 255) - (b >> 8 & 255)) + Math.abs((a & 255) - (b & 255)) < 14;
  const most = (m) => { let k = 0, v = -1; for (const [c, n] of m) if (n > v) { v = n; k = c; } return k; }, count = new Map(); for (let y = 0; y < H; y += 3) for (let x = 0; x < W; x += 3) { const c = at(x, y); count.set(c, (count.get(c) || 0) + 1); }
  for (const l of lines) {
    const m = new Map(), X0 = Math.max(0, Math.round(l.x)), X1 = Math.min(W - 1, Math.round(l.x + l.w)), Y0 = Math.max(0, Math.round(l.y)), Y1 = Math.min(H - 1, Math.round(l.y + l.h)); for (let y = Y0; y <= Y1; y++) for (let x = X0; x <= X1; x++) { const c = at(x, y); m.set(c, (m.get(c) || 0) + 1); }
    const bg = most(m); l.bg = [bg >> 16, bg >> 8 & 255, bg & 255];
    const far = [...m].map(([c, n]) => [Math.max(Math.abs((c >> 16) - l.bg[0]), Math.abs((c >> 8 & 255) - l.bg[1]), Math.abs((c & 255) - l.bg[2])), n]).sort((a, b) => b[0] - a[0]); let left = (X1 - X0) * (Y1 - Y0) * .02; l.ink = 0; for (const [v, n] of far) if ((left -= n) <= 0) { l.ink = v; break; }
    // 从字的左边沿出发，同色的往四边走，走到头就是气泡的边
    const my = Math.round((Y0 + Y1) / 2); let sx = X0, sy = my; for (const [x, y] of [[X0, my], [X0, Y0 + 1], [X0, Y1 - 1], [X1, my]]) if (near(at(x, y), bg)) { sx = x; sy = y; break; }
    const go = (dx, dy) => { let x = sx, y = sy, miss = 0; while (x + dx >= 0 && x + dx < W && y + dy >= 0 && y + dy < H) { x += dx; y += dy; if (near(at(x, y), bg)) miss = 0; else if (dx ? x < X0 || x > X1 : true) { if (++miss > 1) break; } } return dx ? x : y; };
    let x0 = go(-1, 0), x1 = go(1, 0); for (const y of [Y0 - 3, Y1 + 3]) if (y > 0 && y < H && near(at(X0, y), bg)) { sx = X0; sy = y; x0 = Math.min(x0, go(-1, 0)); x1 = Math.max(x1, go(1, 0)); } // 字的上下两条缝也走一遍，免得被头像、表情挡住
    sy = my; if (!near(at(X0, sy), bg)) sy = near(at(X0, Y0 + 1), bg) ? Y0 + 1 : Y1 - 1; sx = X0 - x0 < 80 ? Math.round((x0 + X0) / 2) : X0 - 2; if (!near(at(sx, sy), bg)) sx = X0; l.box = { x: x0, r: x1, y: go(0, -1), b: go(0, 1) };
  }
  // 背景色一定挨着图的边；一大片白气泡不算
  const rim = new Map(), add = (c) => rim.set(c, (rim.get(c) || 0) + 1); for (let x = 0; x < W; x++) { add(at(x, 2)); add(at(x, H - 3)); } for (let y = 0; y < H; y++) { add(at(2, y)); add(at(W - 3, y)); }
  const page = most([...count].filter(([c]) => (rim.get(c) || 0) > (W + H) * .2)) || most(count);
  // 聊天那一块多大：昵称、时间这些直接写在背景上的字，往四边走到头
  const wide = lines.filter((l) => near(l.bg[0] << 16 | l.bg[1] << 8 | l.bg[2], page) && l.box.r - l.box.x > W * .35), area = { x: wide.length ? Math.min(...wide.map((l) => l.box.x)) : 0, r: wide.length ? Math.max(...wide.map((l) => l.box.r)) : W - 1, y: 0, b: H - 1 };
  let long = 0; for (const x of [area.x + 4, area.r - 4]) for (let y = 0, from = 0, miss = 0; y <= H; y++) { if (y < H && near(at(x, y), page)) { miss = 0; continue; } if (y < H && ++miss < 3) continue; if (y - miss - from > long) { long = y - miss - from; area.y = from; area.b = Math.min(H - 1, y); } from = y + 1; miss = 0; }
  return { page: [page >> 16, page >> 8 & 255, page & 255], area };
}

let queue = Promise.resolve();
onmessage = ({ data: { id, blob } }) => { queue = queue.then(async () => {
  try {
    const t = performance.now(), m = await load(); if (!blob) return postMessage({ id, ok: true });
    const bmp = await createImageBitmap(blob), lines = await find(m.det, bmp), t1 = performance.now(); await read(m, bmp, lines); const good = lines.filter((l) => l.text && l.score > .5), g = ground(bmp, good);
    postMessage({ id, w: bmp.width, h: bmp.height, ...g, lines: good, ms: [Math.round(t1 - t), Math.round(performance.now() - t1)] });
  } catch (e) { postMessage({ id, error: String(e?.message || e) }); }
}); };
