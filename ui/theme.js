/* 首屏渲染前就定好配色和明暗，避免闪一下。每台电脑各存各的。 */
(function () {
  const root = document.documentElement, sys = matchMedia('(prefers-color-scheme: dark)'), K = { mode: 'od.theme', palette: 'od.palette' };
  const read = (k) => { try { return localStorage.getItem(k) || ''; } catch { return ''; } };
  const now = { mode: read(K.mode), palette: read(K.palette) };
  const apply = () => {
    root.dataset.theme = now.mode || (sys.matches ? 'dark' : 'light');
    if (now.palette) root.dataset.palette = now.palette; else delete root.dataset.palette;
  };
  const tell = () => { const s = getComputedStyle(root), v = (n) => s.getPropertyValue(n).trim(); window.desk?.theme?.({ mode: now.mode, bg: v('--bg'), ink: v('--ink') }); };
  window.Theme = {
    now, tell, PALETTES: [['', '石墨', '#232328', '#e9e9ec'], ['pine', '松烟', '#2c5344', '#1d2a25'], ['plum', '绛紫', '#5c3550', '#2b1f28'], ['navy', '黛蓝', '#2a3d66', '#1a2133']],
    set(k, v) { now[k] = v; try { localStorage.setItem(K[k], v); } catch { /* 只在本次有效 */ } apply(); tell(); },
  };
  apply(); sys.addEventListener('change', () => { apply(); tell(); }); addEventListener('load', tell);
})();
