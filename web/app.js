'use strict';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const uid = () => Math.random().toString(36).slice(2, 10);

// ====================================================================
// Storage: native host (files in Documents\Inkwell) or localStorage preview
// ====================================================================
const host = window.inkwellHost || null;                       // Electron shell (macOS, Linux)
const native = !!(host || (window.chrome && window.chrome.webview)); // or the WebView2 shell (Windows)
let onClosing = null;
const Store = host ? hostStore() : native ? (() => {
  let seq = 0;
  const pend = new Map();
  chrome.webview.addEventListener('message', ev => {
    const m = ev.data;
    if (m.event === 'closing') { if (onClosing) onClosing(); return; }
    const p = pend.get(m.id);
    if (!p) return;
    pend.delete(m.id);
    if (m.error) p.rej(new Error(m.error)); else p.res(m.result);
  });
  const call = (op, args) => new Promise((res, rej) => {
    const id = ++seq;
    pend.set(id, { res, rej });
    chrome.webview.postMessage({ id, op, args: args || {} });
  });
  return {
    list: () => call('list'), load: name => call('load', { name }),
    save: (name, json, thumb) => call('save', { name, json, thumb }),
    create: name => call('create', { name }), rename: (name, to) => call('rename', { name, to }),
    remove: name => call('delete', { name }), duplicate: name => call('duplicate', { name }),
    exportFile: (name, data) => call('export', { name, data }),
    reveal: () => call('reveal'), where: () => call('where'), closed: () => call('closed'),
  };
})() : browserStore();

// Browser and installed-PWA build: boards live in IndexedDB on this device.
function browserStore() {
  let dbp = null;
  const db = () => dbp || (dbp = new Promise((res, rej) => {
    const r = indexedDB.open('inkwell', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('boards', { keyPath: 'name' });
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  }));
  const tx = async (mode, fn) => {
    const d = await db();
    return new Promise((res, rej) => {
      const t = d.transaction('boards', mode), q = fn(t.objectStore('boards'));
      t.oncomplete = () => res(q ? q.result : undefined);
      t.onerror = t.onabort = () => rej(t.error || new Error('Storage failed'));
    });
  };
  const get = name => tx('readonly', st => st.get(name));
  const all = () => tx('readonly', st => st.getAll());
  const put = rec => tx('readwrite', st => { st.put(rec); });
  const del = name => tx('readwrite', st => { st.delete(name); });
  const clean = n => String(n || '').trim().slice(0, 80) || 'Untitled board';
  const uniq = async n => {
    n = clean(n);
    const names = new Set((await all()).map(x => x.name));
    if (!names.has(n)) return n;
    let k = 2;
    while (names.has(n + ' ' + k)) k++;
    return n + ' ' + k;
  };
  // Ask the browser not to evict boards when disk space runs low.
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  return {
    async list() { return (await all()).map(x => ({ name: x.name, modified: x.modified, thumb: x.thumb || '' })).sort((p, q) => q.modified - p.modified); },
    async load(name) { const x = await get(name); return x ? x.json : '{}'; },
    async save(name, json, thumb) { const old = await get(name); await put({ name, json, thumb: thumb || (old && old.thumb) || '', modified: Date.now() }); },
    async create(name) { const n = await uniq(name); await put({ name: n, json: '{}', thumb: '', modified: Date.now() }); return n; },
    async rename(name, to) {
      if (clean(to) === name) return name;
      const x = await get(name), n = await uniq(to);
      await put({ ...x, name: n }); await del(name);
      return n;
    },
    async remove(name) { await del(name); },
    async duplicate(name) { const x = await get(name), n = await uniq(name + ' copy'); await put({ ...x, name: n, modified: Date.now() }); return n; },
    async exportFile(name, data) { const el = document.createElement('a'); el.href = 'data:image/png;base64,' + data; el.download = name; el.click(); return name; },
    async reveal() {},
    async where() { return 'this browser, on this device. Use Download on a board to keep a copy elsewhere.'; },
    async closed() {},
  };
}

function hostStore() {
  const call = (op, args) => host.call(op, args || {});
  host.onClosing(() => { if (onClosing) onClosing(); });
  return {
    list: () => call('list'), load: name => call('load', { name }),
    save: (name, json, thumb) => call('save', { name, json, thumb }),
    create: name => call('create', { name }), rename: (name, to) => call('rename', { name, to }),
    remove: name => call('delete', { name }), duplicate: name => call('duplicate', { name }),
    exportFile: (name, data) => call('export', { name, data }),
    reveal: () => call('reveal'), where: () => call('where'), closed: () => call('closed'),
  };
}

// ====================================================================
// Inks
// ====================================================================
const SOLIDS = ['#2b2d2f', '#faf7f0', '#8a8f8c', '#c8553d', '#e08e45', '#e3b23c', '#6a994e', '#4a9a94', '#3f6fa3', '#7a5c9e', '#d27c9a', '#7b5b43'];
const HILITES = ['#ffe066', '#b5e48c', '#ffafcc', '#a0d8f1', '#ffc38b', '#cdb4f0'];
const NOTES = ['#ffe98a', '#ffc2d1', '#b8f2c9', '#b5e3ff', '#e0c8ff', '#ffd0a6', '#f4f1ea'];
const SPECIAL = {
  gold:     { name: 'Gold', period: 230, stops: ['#7a5a12', '#d4a72c', '#fff1a8', '#e6b422', '#9c7a1c', '#f6d365', '#7a5a12'] },
  silver:   { name: 'Silver', period: 230, stops: ['#6b7280', '#e5e7eb', '#9ca3af', '#ffffff', '#8b93a1', '#6b7280'] },
  rosegold: { name: 'Rose gold', period: 230, stops: ['#8e4b56', '#e8a3a0', '#ffd9cf', '#d98d8a', '#8e4b56'] },
  copper:   { name: 'Copper', period: 230, stops: ['#6e3a1e', '#c9703a', '#ffc49b', '#b5622f', '#6e3a1e'] },
  rainbow:  { name: 'Rainbow', period: 520, stops: ['#ff3b30', '#ff9500', '#ffcc00', '#34c759', '#00c7be', '#007aff', '#af52de', '#ff3b30'] },
  sunset:   { name: 'Sunset', period: 420, stops: ['#ff512f', '#f09819', '#ff5e9c', '#7b2ff7', '#ff512f'] },
  ocean:    { name: 'Ocean', period: 380, stops: ['#00c6ff', '#0072ff', '#1de9b6', '#00c6ff'] },
  aurora:   { name: 'Aurora', period: 460, stops: ['#00f5a0', '#00d9f5', '#a56bff', '#ff6bd6', '#00f5a0'] },
  fire:     { name: 'Fire', period: 300, stops: ['#ffe259', '#ff9a00', '#ff3d00', '#b31217', '#ff9a00', '#ffe259'] },
  galaxy:   { name: 'Galaxy', period: 420, stops: ['#2a1b6b', '#5b2be0', '#e94fd1', '#24c6dc', '#2a1b6b'] },
  neonpink: { name: 'Neon pink', glow: '#ff2bd6' },
  neoncyan: { name: 'Neon cyan', glow: '#00e5ff' },
  neonlime: { name: 'Neon lime', glow: '#7dff3a' },
  neongold: { name: 'Neon amber', glow: '#ffb300' },
};
const inkInfo = ink => (ink && ink.startsWith('g:') && SPECIAL[ink.slice(2)]) || { solid: ink || '#000000' };
const inkSolid = ink => { const i = inkInfo(ink); return i.solid || i.glow || i.stops[1]; };
function inkCss(ink) {
  const i = inkInfo(ink);
  if (i.solid) return i.solid;
  if (i.glow) return `radial-gradient(circle, #fff 12%, ${i.glow} 50%, #111 100%)`;
  return `linear-gradient(135deg, ${i.stops.join(',')})`;
}
const hexRgb = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
function lut(info) {
  if (info._lut) return info._lut;
  const N = 96, s = info.stops.map(hexRgb), out = [];
  for (let i = 0; i < N; i++) {
    const t = i / N * (s.length - 1), a = Math.floor(t), f = t - a, c0 = s[a], c1 = s[Math.min(a + 1, s.length - 1)];
    out.push(`rgb(${Math.round(c0[0] + (c1[0] - c0[0]) * f)},${Math.round(c0[1] + (c1[1] - c0[1]) * f)},${Math.round(c0[2] + (c1[2] - c0[2]) * f)})`);
  }
  return (info._lut = out);
}
function flatStyle(ctx, ink, b) {
  const i = inkInfo(ink);
  if (i.solid) return i.solid;
  if (i.glow) return i.glow;
  const g = ctx.createLinearGradient(b.x, b.y, b.x + b.w, b.y + b.h);
  i.stops.forEach((c, k) => g.addColorStop(k / (i.stops.length - 1), c));
  return g;
}
function isDark(hex) { const [r, g, b] = hexRgb(hex); return (0.299 * r + 0.587 * g + 0.114 * b) / 255 < 0.45; }

// ====================================================================
// State
// ====================================================================
const FONTS = {
  sans: '"Segoe UI", system-ui, sans-serif',
  hand: '"Ink Free", "Segoe Print", "Comic Sans MS", cursive',
  serif: 'Georgia, "Times New Roman", serif',
  mono: 'Consolas, "Cascadia Mono", monospace',
};
const DEFAULTS = {
  pen: { ink: '#2b2d2f', size: 4 },
  hi: { ink: '#ffe066', size: 24 },
  eraser: { size: 14 },
  shape: { ink: '#3f6fa3', size: 3, kind: 'rect', fill: false },
  text: { ink: '#2b2d2f', size: 28, font: 'sans' },
  note: { color: '#ffe98a' },
};
let settings = JSON.parse(JSON.stringify(DEFAULTS));
try { const s = JSON.parse(localStorage.getItem('inkwell:settings') || '{}'); for (const k in DEFAULTS) Object.assign(settings[k], s[k] || {}); } catch (e) { /* defaults */ }
for (const k of ['pen', 'text', 'shape']) if (settings[k].ink === '#1b1b1f') settings[k].ink = '#2b2d2f';
const saveSettings = () => { try { localStorage.setItem('inkwell:settings', JSON.stringify(settings)); } catch (e) { /* ignore */ } };

let board = null;            // { name, bg: { color, pattern } }
let els = [];                // elements, treated as immutable
let cam = { x: 0, y: 0, z: 1 };
let hist = [[]], hi = 0;
let sel = new Set();
let tool = 'pen', propsCollapsed = false;
let act = null;              // current pointer action
let editing = null, editingId = null;
let clip = [], pasteN = 0;
let laser = [];
let W = 0, H = 0, dpr = 1;
let spaceDown = false, penSeen = false, pinch = null, hover = false, lastPt = { x: 0, y: 0 };
const touches = new Map();
const MARK = '[Inkwell selection]';

const home = $('#home'), stage = $('#stage'), base = $('#base'), over = $('#over'), ed = $('#editor');
const bctx = base.getContext('2d'), octx = over.getContext('2d');
const mctx = document.createElement('canvas').getContext('2d');
const toWorld = (sx, sy) => ({ x: sx / cam.z + cam.x, y: sy / cam.z + cam.y });

// ====================================================================
// Geometry
// ====================================================================
const bbCache = new WeakMap();
function bbox(e) {
  let b = bbCache.get(e);
  if (!b) { b = calcBox(e); bbCache.set(e, b); }
  return b;
}
const fontOf = e => `${e.size}px ${FONTS[e.font] || FONTS.sans}`;
function calcBox(e) {
  if (e.t === 's') {
    const P = e.pts;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < P.length; i += 3) {
      if (P[i] < x0) x0 = P[i]; if (P[i] > x1) x1 = P[i];
      if (P[i + 1] < y0) y0 = P[i + 1]; if (P[i + 1] > y1) y1 = P[i + 1];
    }
    const pad = e.size * (inkInfo(e.ink).glow ? 3.2 : 0.85);
    return { x: x0 - pad, y: y0 - pad, w: x1 - x0 + pad * 2, h: y1 - y0 + pad * 2 };
  }
  if (e.t === 'shape') {
    const pad = e.size * (e.kind === 'arrow' ? 4.5 : 0.6) + (inkInfo(e.ink).glow ? e.size * 3 : 0);
    const x = Math.min(e.x1, e.x2), y = Math.min(e.y1, e.y2);
    return { x: x - pad, y: y - pad, w: Math.abs(e.x2 - e.x1) + pad * 2, h: Math.abs(e.y2 - e.y1) + pad * 2 };
  }
  if (e.t === 'text') {
    mctx.font = fontOf(e);
    const lines = e.text.split('\n');
    let w = 0;
    for (const l of lines) w = Math.max(w, mctx.measureText(l).width);
    return { x: e.x, y: e.y, w: Math.max(w, e.size * 0.5), h: lines.length * e.size * 1.3 };
  }
  return { x: e.x, y: e.y, w: e.w, h: e.h };
}
function unionBox(list) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const e of list) {
    const b = bbox(e);
    x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h);
  }
  return x0 === Infinity ? null : { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
const selEls = () => els.filter(e => sel.has(e.id));
const selBox = () => unionBox(selEls());
function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  const t = l2 ? clamp(((px - ax) * dx + (py - ay) * dy) / l2, 0, 1) : 0;
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}
function shapePoly(kind, x, y, w, h) {
  const cx = x + w / 2, cy = y + h / 2;
  switch (kind) {
    case 'tri': return [[cx, y], [x + w, y + h], [x, y + h]];
    case 'diamond': return [[cx, y], [x + w, cy], [cx, y + h], [x, cy]];
    case 'hex': return [[x + w * 0.25, y], [x + w * 0.75, y], [x + w, cy], [x + w * 0.75, y + h], [x + w * 0.25, y + h], [x, cy]];
    case 'star': {
      const p = [];
      for (let i = 0; i < 10; i++) {
        const r = i % 2 ? 0.42 : 1, a = -Math.PI / 2 + i * Math.PI / 5;
        p.push([cx + Math.cos(a) * r * w / 2, cy + Math.sin(a) * r * h / 2]);
      }
      return p;
    }
    default: return [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
  }
}
function hit(e, x, y, tol) {
  const b = bbox(e);
  if (x < b.x - tol || x > b.x + b.w + tol || y < b.y - tol || y > b.y + b.h + tol) return false;
  if (e.t === 's') {
    const P = e.pts, n = P.length / 3, r = tol + e.size * 0.7;
    if (n === 1) return Math.hypot(x - P[0], y - P[1]) <= r;
    for (let i = 1; i < n; i++) if (segDist(x, y, P[i * 3 - 3], P[i * 3 - 2], P[i * 3], P[i * 3 + 1]) <= r) return true;
    return false;
  }
  if (e.t === 'shape') {
    const r = tol + e.size / 2;
    if (e.kind === 'line' || e.kind === 'arrow') return segDist(x, y, e.x1, e.y1, e.x2, e.y2) <= r;
    const sx = Math.min(e.x1, e.x2), sy = Math.min(e.y1, e.y2), w = Math.abs(e.x2 - e.x1), h = Math.abs(e.y2 - e.y1);
    if (e.fill) return x >= sx - r && x <= sx + w + r && y >= sy - r && y <= sy + h + r;
    if (e.kind === 'ellipse') {
      const rx = w / 2 || 1, ry = h / 2 || 1;
      return Math.abs(Math.hypot((x - sx - rx) / rx, (y - sy - ry) / ry) - 1) * Math.min(rx, ry) <= r;
    }
    const p = shapePoly(e.kind, sx, sy, w, h);
    for (let i = 0; i < p.length; i++) {
      const q = p[(i + 1) % p.length];
      if (segDist(x, y, p[i][0], p[i][1], q[0], q[1]) <= r) return true;
    }
    return false;
  }
  return true;
}
function topHit(x, y, tol) {
  for (let i = els.length - 1; i >= 0; i--) if (hit(els[i], x, y, tol)) return els[i];
  return null;
}
function moveEl(e, dx, dy) {
  if (e.t === 's') {
    const P = e.pts.slice();
    for (let i = 0; i < P.length; i += 3) { P[i] += dx; P[i + 1] += dy; }
    return { ...e, pts: P };
  }
  if (e.t === 'shape') return { ...e, x1: e.x1 + dx, y1: e.y1 + dy, x2: e.x2 + dx, y2: e.y2 + dy };
  return { ...e, x: e.x + dx, y: e.y + dy };
}
function scaleEl(e, s, ax, ay) {
  const fx = v => ax + (v - ax) * s, fy = v => ay + (v - ay) * s;
  if (e.t === 's') {
    const P = e.pts.slice();
    for (let i = 0; i < P.length; i += 3) { P[i] = fx(P[i]); P[i + 1] = fy(P[i + 1]); }
    return { ...e, pts: P, size: e.size * s };
  }
  if (e.t === 'shape') return { ...e, x1: fx(e.x1), y1: fy(e.y1), x2: fx(e.x2), y2: fy(e.y2), size: e.size * s };
  if (e.t === 'text') return { ...e, x: fx(e.x), y: fy(e.y), size: e.size * s };
  if (e.t === 'note') return { ...e, x: fx(e.x), y: fy(e.y), w: e.w * s, h: e.h * s, fs: e.fs * s };
  return { ...e, x: fx(e.x), y: fy(e.y), w: e.w * s, h: e.h * s };
}

// ====================================================================
// Drawing
// ====================================================================
const widthAt = (s, p) => s.size * (0.4 + 1.2 * p);
function drawStroke(ctx, s, k) {
  const P = s.pts, n = P.length / 3, info = inkInfo(s.ink);
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const smooth = () => {
    ctx.beginPath(); ctx.moveTo(P[0], P[1]);
    for (let i = 1; i < n - 1; i++) {
      const x = P[i * 3], y = P[i * 3 + 1];
      ctx.quadraticCurveTo(x, y, (x + P[i * 3 + 3]) / 2, (y + P[i * 3 + 4]) / 2);
    }
    ctx.lineTo(P[n * 3 - 3], P[n * 3 - 2]);
    if (n === 1) ctx.lineTo(P[0] + 0.01, P[1]);
  };
  if (s.tool === 'hi') {
    ctx.globalAlpha = 0.4; ctx.strokeStyle = flatStyle(ctx, s.ink, calcBox(s)); ctx.lineWidth = s.size;
    smooth(); ctx.stroke(); ctx.globalAlpha = 1;
    return;
  }
  if (info.glow) {
    ctx.shadowColor = info.glow; ctx.shadowBlur = s.size * 2.4 * k; ctx.strokeStyle = info.glow; ctx.lineWidth = s.size;
    smooth(); ctx.stroke(); ctx.stroke();
    ctx.shadowBlur = 0; ctx.shadowColor = 'transparent'; ctx.strokeStyle = 'rgba(255,255,255,.92)'; ctx.lineWidth = s.size * 0.38; ctx.stroke();
    return;
  }
  const L = info.solid ? null : lut(info), period = (info.period || 300) * Math.max(0.5, s.size / 5);
  if (n === 1) {
    ctx.fillStyle = info.solid || L[20];
    ctx.beginPath(); ctx.arc(P[0], P[1], Math.max(widthAt(s, P[2]), s.size * 0.9) / 2, 0, 7); ctx.fill();
    return;
  }
  let dist = s.off || 0, px = P[0], py = P[1], curW = -1, curC = null, open = false;
  for (let i = 1; i < n; i++) {
    const x = P[i * 3], y = P[i * 3 + 1], last = i === n - 1;
    const ex = last ? x : (x + P[i * 3 + 3]) / 2, ey = last ? y : (y + P[i * 3 + 4]) / 2;
    const w = Math.max(0.12, Math.round((0.4 + 1.2 * P[i * 3 + 2]) * 10) / 10) * s.size;
    let c = info.solid;
    if (L) { dist += Math.hypot(ex - px, ey - py); c = L[Math.floor(dist / period * L.length) % L.length]; }
    if (w !== curW || c !== curC) {
      if (open) ctx.stroke();
      ctx.beginPath(); ctx.moveTo(px, py); ctx.lineWidth = w; ctx.strokeStyle = c;
      curW = w; curC = c; open = true;
    }
    if (last) ctx.lineTo(ex, ey); else ctx.quadraticCurveTo(x, y, ex, ey);
    px = ex; py = ey;
  }
  if (open) ctx.stroke();
}
function drawShape(ctx, e, k) {
  const x = Math.min(e.x1, e.x2), y = Math.min(e.y1, e.y2), w = Math.abs(e.x2 - e.x1), h = Math.abs(e.y2 - e.y1);
  const info = inkInfo(e.ink), style = flatStyle(ctx, e.ink, { x, y, w: w || 1, h: h || 1 });
  const lineish = e.kind === 'line' || e.kind === 'arrow';
  if (info.glow) { ctx.shadowColor = info.glow; ctx.shadowBlur = e.size * 2.4 * k; }
  ctx.lineWidth = e.size; ctx.strokeStyle = style; ctx.fillStyle = style; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  ctx.beginPath();
  if (lineish) { ctx.moveTo(e.x1, e.y1); ctx.lineTo(e.x2, e.y2); }
  else if (e.kind === 'ellipse') ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
  else { const p = shapePoly(e.kind, x, y, w, h); ctx.moveTo(p[0][0], p[0][1]); for (let i = 1; i < p.length; i++) ctx.lineTo(p[i][0], p[i][1]); ctx.closePath(); }
  if (e.fill && !lineish) { ctx.globalAlpha = 0.24; ctx.fill(); ctx.globalAlpha = 1; }
  ctx.stroke();
  if (e.kind === 'arrow') {
    const a = Math.atan2(e.y2 - e.y1, e.x2 - e.x1), l = Math.min(Math.max(e.size * 4.2, 10 / (k || 1)), Math.hypot(w, h) * 0.6 + e.size);
    ctx.beginPath(); ctx.moveTo(e.x2, e.y2);
    ctx.lineTo(e.x2 - l * Math.cos(a - 0.42), e.y2 - l * Math.sin(a - 0.42));
    ctx.lineTo(e.x2 - l * Math.cos(a + 0.42), e.y2 - l * Math.sin(a + 0.42));
    ctx.closePath(); ctx.fill(); ctx.stroke();
  }
}
function drawText(ctx, e, k) {
  if (!e.text) return;
  const info = inkInfo(e.ink);
  if (info.glow) { ctx.shadowColor = info.glow; ctx.shadowBlur = e.size * 0.5 * k; }
  ctx.font = fontOf(e); ctx.textBaseline = 'top'; ctx.fillStyle = flatStyle(ctx, e.ink, bbox(e));
  e.text.split('\n').forEach((l, i) => ctx.fillText(l, e.x, e.y + i * e.size * 1.3 + e.size * 0.15));
}
const wrapCache = new WeakMap();
function wrapNote(e) {
  let lines = wrapCache.get(e);
  if (lines) return lines;
  mctx.font = `${e.fs}px ${FONTS.hand}`;
  const max = e.w - e.fs * 1.4;
  lines = [];
  for (const para of e.text.split('\n')) {
    let cur = '';
    for (const word of para.split(' ')) {
      const t = cur ? cur + ' ' + word : word;
      if (cur && mctx.measureText(t).width > max) { lines.push(cur); cur = word; } else cur = t;
    }
    lines.push(cur);
  }
  wrapCache.set(e, lines);
  return lines;
}
function drawNote(ctx, e, k) {
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,.28)'; ctx.shadowBlur = 16 * k * e.fs / 20; ctx.shadowOffsetY = 5 * k * e.fs / 20;
  ctx.fillStyle = e.color; ctx.beginPath(); ctx.roundRect(e.x, e.y, e.w, e.h, e.fs * 0.3); ctx.fill();
  ctx.restore();
  const g = ctx.createLinearGradient(e.x, e.y, e.x + e.w, e.y + e.h);
  g.addColorStop(0, 'rgba(255,255,255,.28)'); g.addColorStop(1, 'rgba(0,0,0,.07)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.roundRect(e.x, e.y, e.w, e.h, e.fs * 0.3); ctx.fill();
  if (e.id === editingId || !e.text) return;
  ctx.font = `${e.fs}px ${FONTS.hand}`; ctx.textBaseline = 'top'; ctx.fillStyle = '#24211a';
  ctx.save(); ctx.beginPath(); ctx.rect(e.x, e.y, e.w, e.h); ctx.clip();
  wrapNote(e).forEach((l, i) => ctx.fillText(l, e.x + e.fs * 0.7, e.y + e.fs * 0.7 + i * e.fs * 1.3 + e.fs * 0.15));
  ctx.restore();
}
const imgs = new Map();
function getImg(src) {
  let i = imgs.get(src);
  if (!i) { i = new Image(); i.onload = () => redraw(); i.src = src; imgs.set(src, i); }
  return i;
}
function drawEl(ctx, e, k) {
  ctx.save();
  if (e.t === 's') drawStroke(ctx, e, k);
  else if (e.t === 'shape') drawShape(ctx, e, k);
  else if (e.t === 'text') { if (e.id !== editingId) drawText(ctx, e, k); }
  else if (e.t === 'note') drawNote(ctx, e, k);
  else if (e.t === 'img') {
    const im = getImg(e.src);
    if (im.complete && im.naturalWidth) ctx.drawImage(im, e.x, e.y, e.w, e.h);
    else { ctx.fillStyle = 'rgba(128,128,128,.25)'; ctx.fillRect(e.x, e.y, e.w, e.h); }
  }
  ctx.restore();
}
function drawBg(ctx, v, w, h, bg) {
  ctx.fillStyle = bg.color; ctx.fillRect(0, 0, w, h);
  if (!bg.pattern || bg.pattern === 'none') return;
  let sp = 32 * v.z;
  while (sp < 14) sp *= 2;
  while (w * h / (sp * sp) > 30000) sp *= 2;
  const ox = ((-v.x * v.z) % sp + sp) % sp, oy = ((-v.y * v.z) % sp + sp) % sp;
  ctx.fillStyle = isDark(bg.color) ? 'rgba(255,255,255,.13)' : 'rgba(58,50,40,.12)';
  ctx.beginPath();
  if (bg.pattern === 'dots') { for (let x = ox; x < w; x += sp) for (let y = oy; y < h; y += sp) ctx.rect(x - 1, y - 1, 2, 2); }
  else {
    for (let y = oy; y < h; y += sp) ctx.rect(0, y, w, 1);
    if (bg.pattern === 'grid') for (let x = ox; x < w; x += sp) ctx.rect(x, 0, 1, h);
  }
  ctx.fill();
  if (bg.pattern === 'grid') {
    const m = sp * 5, mx = ((-v.x * v.z) % m + m) % m, my = ((-v.y * v.z) % m + m) % m;
    ctx.beginPath();
    for (let x = mx; x < w; x += m) ctx.rect(x, 0, 1, h);
    for (let y = my; y < h; y += m) ctx.rect(0, y, w, 1);
    ctx.fill();
  }
}
// Paint the board. v = view {x,y,z}; w,h = size in CSS px; k = device pixels per CSS px.
function paintScene(ctx, v, k, w, h, opt) {
  ctx.setTransform(k, 0, 0, k, 0, 0);
  if (opt && opt.bg === false) ctx.clearRect(0, 0, w, h); else drawBg(ctx, v, w, h, board.bg);
  const s = k * v.z;
  ctx.setTransform(s, 0, 0, s, -v.x * s, -v.y * s);
  const vw = w / v.z, vh = h / v.z;
  for (const e of els) {
    const b = bbox(e);
    if (b.x > v.x + vw || b.x + b.w < v.x || b.y > v.y + vh || b.y + b.h < v.y) continue;
    drawEl(ctx, e, s);
  }
}

// ---- render loop ----
let needBase = true, needOver = true, raf = 0, lastMs = 0, rendered = { x: 0, y: 0, z: 1 }, idleT = 0;
function schedule() { if (!raf) raf = requestAnimationFrame(frame); }
function redraw() { needBase = true; needOver = true; schedule(); }
function redrawOver() { needOver = true; schedule(); }
function frame() {
  raf = 0;
  if (!board) return;
  if (needBase) {
    needBase = false;
    const t = performance.now();
    base.style.transform = '';
    paintScene(bctx, cam, dpr, W, H);
    rendered = { ...cam };
    lastMs = performance.now() - t;
  }
  if (needOver) { needOver = false; paintOverlay(); }
  if (laser.length) { needOver = true; schedule(); }
}
function camChanged() {
  $('#zoom').textContent = Math.round(cam.z * 100) + '%';
  placeEditor();
  if (lastMs < 10) needBase = true;
  else {
    // Heavy board: slide the last frame with CSS, repaint crisply once the gesture pauses.
    const s = cam.z / rendered.z;
    base.style.transform = `translate(${(rendered.x - cam.x) * cam.z}px,${(rendered.y - cam.y) * cam.z}px) scale(${s})`;
    clearTimeout(idleT);
    idleT = setTimeout(redraw, 110);
  }
  needOver = true; schedule();
  markDirty(2500, true);
}
function paintOverlay() {
  const z = cam.z, s = dpr * z;
  octx.setTransform(dpr, 0, 0, dpr, 0, 0); octx.clearRect(0, 0, W, H);
  octx.setTransform(s, 0, 0, s, -cam.x * s, -cam.y * s);
  if (act && act.type === 'draw') { octx.save(); drawStroke(octx, act.el, s); octx.restore(); }
  if (act && act.type === 'shape') { octx.save(); drawShape(octx, act.el, s); octx.restore(); }
  const sb = tool === 'select' && sel.size ? selBox() : null;
  if (sb) {
    octx.strokeStyle = '#5f8f77'; octx.lineWidth = 1.5 / z; octx.setLineDash([6 / z, 4 / z]);
    octx.strokeRect(sb.x, sb.y, sb.w, sb.h); octx.setLineDash([]);
    const hs = 5 / z;
    octx.fillStyle = '#fff';
    for (const [cx, cy] of [[sb.x, sb.y], [sb.x + sb.w, sb.y], [sb.x + sb.w, sb.y + sb.h], [sb.x, sb.y + sb.h]]) {
      octx.fillRect(cx - hs, cy - hs, hs * 2, hs * 2); octx.strokeRect(cx - hs, cy - hs, hs * 2, hs * 2);
    }
  }
  if (act && act.type === 'marquee') {
    const x = Math.min(act.x1, act.x2), y = Math.min(act.y1, act.y2), w = Math.abs(act.x2 - act.x1), h = Math.abs(act.y2 - act.y1);
    octx.fillStyle = 'rgba(95,143,119,.14)'; octx.fillRect(x, y, w, h);
    octx.strokeStyle = '#5f8f77'; octx.lineWidth = 1 / z; octx.strokeRect(x, y, w, h);
  }
  octx.setTransform(dpr, 0, 0, dpr, 0, 0);
  // laser trail
  const now = performance.now();
  laser = laser.filter(p => !p || now - p.t < 1100);
  while (laser.length && !laser[0]) laser.shift();
  if (laser.length) {
    octx.lineCap = 'round'; octx.shadowColor = '#ff2d55'; octx.shadowBlur = 14;
    for (let i = 1; i < laser.length; i++) {
      const a = laser[i - 1], b = laser[i];
      if (!a || !b) continue;
      const al = 1 - (now - b.t) / 1100;
      octx.strokeStyle = `rgba(255,70,110,${al})`; octx.lineWidth = 1 + 5 * al;
      octx.beginPath(); octx.moveTo(a.x, a.y); octx.lineTo(b.x, b.y); octx.stroke();
    }
    octx.shadowBlur = 0;
  }
  if (hover && !spaceDown && (!act || act.type === 'erase' || act.type === 'laser')) {
    if (tool === 'eraser') {
      octx.strokeStyle = isDark(board.bg.color) ? 'rgba(255,255,255,.8)' : 'rgba(0,0,0,.6)'; octx.lineWidth = 1.5;
      octx.beginPath(); octx.arc(lastPt.x, lastPt.y, settings.eraser.size, 0, 7); octx.stroke();
    } else if (tool === 'laser') {
      octx.fillStyle = '#ff2d55'; octx.shadowColor = '#ff2d55'; octx.shadowBlur = 16;
      octx.beginPath(); octx.arc(lastPt.x, lastPt.y, 5, 0, 7); octx.fill(); octx.shadowBlur = 0;
    }
  }
  // floating selection bar
  const bar = $('#selbar');
  if (sb && !act && !editing) {
    bar.hidden = false;
    let top = (sb.y - cam.y) * z - 54;
    if (top < 64) top = Math.min(H - 130, (sb.y + sb.h - cam.y) * z + 14);
    bar.style.left = clamp((sb.x + sb.w / 2 - cam.x) * z - 70, 8, W - 150) + 'px';
    bar.style.top = top + 'px';
  } else bar.hidden = true;
}
function resize() {
  W = innerWidth; H = innerHeight; dpr = devicePixelRatio || 1;
  for (const c of [base, over]) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); c.style.width = W + 'px'; c.style.height = H + 'px'; }
  redraw();
}
addEventListener('resize', () => { if (board) { resize(); placeEditor(); } });

// ====================================================================
// History + saving
// ====================================================================
function commit() {
  hist.length = hi + 1; hist.push(els); hi++;
  if (hist.length > 300) { hist.shift(); hi--; }
  afterChange();
}
function afterChange() { markDirty(); updateUndo(); redraw(); }
function undo() { if (hi > 0) { hi--; els = hist[hi]; sel = new Set(); selChanged(); afterChange(); } }
function redo() { if (hi < hist.length - 1) { hi++; els = hist[hi]; sel = new Set(); selChanged(); afterChange(); } }
function updateUndo() { $('[data-act=undo]').disabled = hi === 0; $('[data-act=redo]').disabled = hi >= hist.length - 1; }

let saveT = 0, dirtyFlag = false, saveP = Promise.resolve();
const setStatus = s => { $('#status').textContent = s; };
function markDirty(ms, quiet) {
  if (!board) return;
  dirtyFlag = true;
  if (!quiet) setStatus('Saving…');
  clearTimeout(saveT);
  saveT = setTimeout(save, ms || 900);
}
function save() {
  clearTimeout(saveT);
  saveP = saveP.then(async () => {
    if (!board || !dirtyFlag) return;
    dirtyFlag = false;
    try {
      await Store.save(board.name, JSON.stringify({ v: 1, bg: board.bg, cam, els }), makeThumb());
      if (!dirtyFlag) setStatus('Saved');
    } catch (err) { dirtyFlag = true; setStatus('Save failed'); console.error(err); }
  });
  return saveP;
}
onClosing = () => { if (editing) commitEdit(); save().then(() => Store.closed(), () => Store.closed()); };

function fitView(w, h, pad, maxZ) {
  const b = unionBox(els);
  if (!b) return { x: -w / 2, y: -h / 2, z: 1 };
  const z = clamp(Math.min((w - pad * 2) / b.w, (h - pad * 2) / b.h), 0.05, maxZ);
  return { x: b.x + b.w / 2 - w / 2 / z, y: b.y + b.h / 2 - h / 2 / z, z };
}
function makeThumb() {
  const c = document.createElement('canvas');
  c.width = 480; c.height = 300;
  paintScene(c.getContext('2d'), fitView(480, 300, 24, 1.5), 1, 480, 300);
  return c.toDataURL('image/png');
}
async function exportPng(transparent, toClipboard) {
  const b = unionBox(els);
  if (!b) return toast('Nothing on the board yet');
  const m0 = Math.max(b.w, b.h), pad = m0 * 0.05 + 10 / cam.z;
  const w = b.w + pad * 2, h = b.h + pad * 2, m = Math.max(w, h);
  const k = Math.min(8000 / m, Math.max(2, 2400 / m));
  const c = document.createElement('canvas');
  c.width = Math.ceil(w * k); c.height = Math.ceil(h * k);
  paintScene(c.getContext('2d'), { x: b.x - pad, y: b.y - pad, z: 1 }, k, w, h, { bg: !transparent });
  if (toClipboard) {
    c.toBlob(async blob => {
      try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]); toast('Copied to clipboard'); }
      catch (e) { toast('Could not copy: ' + e.message); }
    });
    return;
  }
  try {
    const r = await Store.exportFile(board.name + '.png', c.toDataURL('image/png').split(',')[1]);
    if (r) toast('Saved ' + r);
  } catch (e) { toast('Export failed: ' + e.message); }
}

// ====================================================================
// Text + notes editing
// ====================================================================
function placeEditor() {
  if (!editing) return;
  const e = els.find(x => x.id === editing.id);
  if (!e) return;
  const z = cam.z;
  if (e.t === 'text') {
    ed.className = '';
    const tmp = { ...e, text: ed.value || ' ' }, b = calcBox(tmp);
    ed.style.left = (e.x - cam.x) * z + 'px'; ed.style.top = (e.y - cam.y) * z + 'px';
    ed.style.fontSize = e.size * z + 'px'; ed.style.fontFamily = FONTS[e.font] || FONTS.sans; ed.style.color = inkSolid(e.ink);
    ed.style.width = (b.w + e.size * 1.5) * z + 'px'; ed.style.height = b.h * z + 'px';
  } else {
    ed.className = 'note';
    ed.style.left = (e.x + e.fs * 0.7 - cam.x) * z + 'px'; ed.style.top = (e.y + e.fs * 0.7 - cam.y) * z + 'px';
    ed.style.fontSize = e.fs * z + 'px'; ed.style.fontFamily = FONTS.hand; ed.style.color = '#24211a';
    ed.style.width = (e.w - e.fs * 1.4) * z + 'px'; ed.style.height = (e.h - e.fs * 1.4) * z + 'px';
  }
  ed.style.caretColor = e.t === 'note' ? '#24211a' : (isDark(board.bg.color) ? '#fff' : '#000');
}
function startEdit(el) {
  editing = { id: el.id }; editingId = el.id;
  ed.value = el.text; ed.hidden = false;
  placeEditor(); redraw();
  setTimeout(() => { ed.focus(); ed.setSelectionRange(ed.value.length, ed.value.length); }, 0);
}
function commitEdit() {
  if (!editing) return;
  const id = editing.id, txt = ed.value;
  editing = null; editingId = null; ed.hidden = true;
  els = els.map(e => e.id !== id || e.text === txt ? e : { ...e, text: txt }).filter(e => !(e.id === id && e.t === 'text' && !txt.trim()));
  const prev = hist[hi];
  if (els.length !== prev.length || els.some((e, i) => e !== prev[i])) commit(); else redraw();
}
ed.addEventListener('blur', commitEdit);
ed.addEventListener('input', placeEditor);
function newText(w) {
  const size = settings.text.size / cam.z;
  const el = { id: uid(), t: 'text', x: w.x, y: w.y - size * 0.65, text: '', size, ink: settings.text.ink, font: settings.text.font };
  els = [...els, el]; startEdit(el);
}
function newNote(w) {
  const s = 220 / cam.z;
  const el = { id: uid(), t: 'note', x: w.x - s / 2, y: w.y - s / 2, w: s, h: s, text: '', color: settings.note.color, fs: 20 / cam.z };
  els = [...els, el]; startEdit(el);
}

// ====================================================================
// Shape recognition (hold the pen still at the end of a stroke)
// ====================================================================
function recognise(P) {
  const n = P.length / 3;
  if (n < 8) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, len = 0;
  for (let i = 0; i < n; i++) {
    const x = P[i * 3], y = P[i * 3 + 1];
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    if (i) len += Math.hypot(x - P[i * 3 - 3], y - P[i * 3 - 2]);
  }
  const w = x1 - x0, h = y1 - y0, diag = Math.hypot(w, h);
  if (diag * cam.z < 30) return null;
  const ax = P[0], ay = P[1], bx = P[n * 3 - 3], by = P[n * 3 - 2], chord = Math.hypot(bx - ax, by - ay);
  if (chord > 0.9 * len) {
    let dev = 0;
    for (let i = 0; i < n; i++) dev = Math.max(dev, segDist(P[i * 3], P[i * 3 + 1], ax, ay, bx, by));
    if (dev < 0.07 * chord) return { kind: 'line', label: 'line', x1: ax, y1: ay, x2: bx, y2: by };
  }
  if (chord < 0.3 * diag && w > 0 && h > 0) {
    const cx = x0 + w / 2, cy = y0 + h / 2, rx = w / 2, ry = h / 2;
    let eErr = 0, rErr = 0;
    for (let i = 0; i < n; i++) {
      const x = P[i * 3], y = P[i * 3 + 1];
      eErr += Math.abs(Math.hypot((x - cx) / rx, (y - cy) / ry) - 1);
      rErr += Math.min(x - x0, x1 - x, y - y0, y1 - y) / Math.min(w, h);
    }
    const eS = eErr / n / 0.11, rS = rErr / n / 0.06;
    if (Math.min(eS, rS) > 1.25) return null;
    return eS < rS ? { kind: 'ellipse', label: 'ellipse', x1: x0, y1: y0, x2: x1, y2: y1 } : { kind: 'rect', label: 'rectangle', x1: x0, y1: y0, x2: x1, y2: y1 };
  }
  return null;
}
function snap() {
  const a = act;
  if (!a || a.type !== 'draw') return;
  const r = recognise(a.el.pts);
  if (!r) return;
  els = [...els, { id: uid(), t: 'shape', kind: r.kind, x1: r.x1, y1: r.y1, x2: r.x2, y2: r.y2, ink: a.el.ink, size: a.el.size, fill: false }];
  act = { type: 'done', id: a.id };
  commit(); toast('Snapped to ' + r.label);
}

// ====================================================================
// Pointer input
// ====================================================================
function startPan(e) { act = { type: 'pan', id: e.pointerId, sx: e.clientX, sy: e.clientY, cx: cam.x, cy: cam.y }; over.style.cursor = 'grabbing'; }
function origMap() { const m = new Map(); for (const e of els) if (sel.has(e.id)) m.set(e.id, e); return m; }
function cancelAct() {
  if (!act) return;
  clearTimeout(act.hold);
  if (act.type === 'move' || act.type === 'resize') els = act.before;
  if (act.type === 'erase' && act.changed) commit();
  act = null; document.body.classList.remove('drawing'); redraw();
}
// Rub out the part of a stroke under the eraser, leaving the rest as separate strokes.
function cutStroke(e, x, y, r) {
  const P = e.pts, n = P.length / 3, R = r + e.size * 0.25;
  if (n === 1) return Math.hypot(P[0] - x, P[1] - y) <= R ? [] : null;
  const step = Math.max(r * 0.3, 0.75 / cam.z), D = [P[0], P[1], P[2]];
  for (let i = 1; i < n; i++) {
    const ax = P[i * 3 - 3], ay = P[i * 3 - 2], ap = P[i * 3 - 1], bx = P[i * 3], by = P[i * 3 + 1], bp = P[i * 3 + 2];
    // only subdivide near the eraser so the cut lands on its edge
    const k = segDist(x, y, ax, ay, bx, by) <= R + step ? Math.ceil(Math.hypot(bx - ax, by - ay) / step) : 1;
    for (let j = 1; j <= k; j++) { const t = j / k; D.push(ax + (bx - ax) * t, ay + (by - ay) * t, ap + (bp - ap) * t); }
  }
  const out = [], m = D.length / 3;
  let cur = null, dist = e.off || 0, removed = false, px = D[0], py = D[1];
  for (let i = 0; i < m; i++) {
    const qx = D[i * 3], qy = D[i * 3 + 1];
    dist += Math.hypot(qx - px, qy - py); px = qx; py = qy;
    if (Math.hypot(qx - x, qy - y) <= R) { removed = true; cur = null; continue; }
    if (!cur) { cur = { ...e, id: uid(), pts: [], off: dist }; out.push(cur); }
    cur.pts.push(qx, qy, D[i * 3 + 2]);
  }
  return removed ? out.filter(p => p.pts.length >= 6) : null;
}
function eraseSeg(x0, y0, x1, y1) {
  const r = settings.eraser.size / cam.z, steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / (r * 0.5)));
  let out = els;
  for (let i = 0; i <= steps; i++) {
    const x = x0 + (x1 - x0) * i / steps, y = y0 + (y1 - y0) * i / steps;
    let next = null;
    for (let j = 0; j < out.length; j++) {
      const e = out[j];
      let parts = null;
      if (e.t === 's' && hit(e, x, y, r)) parts = cutStroke(e, x, y, r);
      else if (e.t === 'shape' && hit(e, x, y, r)) parts = [];
      if (!parts) { if (next) next.push(e); continue; }
      if (!next) next = out.slice(0, j);
      for (const p of parts) next.push(p);
    }
    if (next) out = next;
  }
  if (out !== els) { els = out; act.changed = true; redraw(); }
}
function startTool(e) {
  const w = toWorld(e.clientX, e.clientY), id = e.pointerId;
  const t = (e.button === 5 || (e.buttons & 32)) ? 'eraser' : tool;
  document.body.classList.add('drawing');
  if (t === 'pen' || t === 'hi') {
    const st = settings[t], pen = e.pointerType === 'pen';
    act = { type: 'draw', id, pen, sx: w.x, sy: w.y, t: e.timeStamp, hx: e.clientX, hy: e.clientY, lp: 0.3,
      el: { id: uid(), t: 's', tool: t, ink: st.ink, size: st.size / cam.z, pts: [w.x, w.y, pen ? (e.pressure || 0.5) : 0.3] } };
  } else if (t === 'eraser') {
    act = { type: 'erase', id, lx: w.x, ly: w.y, changed: false };
    eraseSeg(w.x, w.y, w.x, w.y);
  } else if (t === 'shape') {
    const st = settings.shape;
    act = { type: 'shape', id, el: { id: uid(), t: 'shape', kind: st.kind, ink: st.ink, size: st.size / cam.z, fill: st.fill, x1: w.x, y1: w.y, x2: w.x, y2: w.y } };
  } else if (t === 'laser') {
    act = { type: 'laser', id }; laser.push({ x: e.clientX, y: e.clientY, t: performance.now() });
  } else if (t === 'text') act = { type: 'click', id, fn: () => newText(w) };
  else if (t === 'note') act = { type: 'click', id, fn: () => newNote(w) };
  else if (t === 'select') startSelect(e, w);
  redrawOver();
}
function cornerAt(w) {
  const b = sel.size ? selBox() : null;
  if (!b) return null;
  const hs = 9 / cam.z, c = [[b.x, b.y], [b.x + b.w, b.y], [b.x + b.w, b.y + b.h], [b.x, b.y + b.h]];
  for (let i = 0; i < 4; i++) if (Math.abs(w.x - c[i][0]) < hs && Math.abs(w.y - c[i][1]) < hs) return { i, c: c[i], an: c[(i + 2) % 4], b };
  return { b };
}
function startSelect(e, w) {
  const id = e.pointerId, k = cornerAt(w);
  if (k && k.c) {
    act = { type: 'resize', id, ax: k.an[0], ay: k.an[1], d0: Math.hypot(k.c[0] - k.an[0], k.c[1] - k.an[1]) || 1, orig: origMap(), before: els, moved: false };
    return;
  }
  const h = topHit(w.x, w.y, 6 / cam.z);
  const inBox = k && w.x >= k.b.x && w.x <= k.b.x + k.b.w && w.y >= k.b.y && w.y <= k.b.y + k.b.h;
  if (h && e.shiftKey) { if (sel.has(h.id)) sel.delete(h.id); else sel.add(h.id); }
  else if (h && !sel.has(h.id) && !(inBox && sel.size > 1)) sel = new Set([h.id]);
  if (h || (inBox && !e.shiftKey)) act = { type: 'move', id, wx: w.x, wy: w.y, orig: origMap(), before: els, moved: false };
  else { if (!e.shiftKey) sel = new Set(); act = { type: 'marquee', id, x1: w.x, y1: w.y, x2: w.x, y2: w.y, add: e.shiftKey }; }
  selChanged();
}
function moveAct(e) {
  const a = act, w = toWorld(e.clientX, e.clientY);
  switch (a.type) {
    case 'pan': cam.x = a.cx - (e.clientX - a.sx) / cam.z; cam.y = a.cy - (e.clientY - a.sy) / cam.z; camChanged(); break;
    case 'draw': {
      if (Math.hypot(e.clientX - a.hx, e.clientY - a.hy) > 6) {
        a.hx = e.clientX; a.hy = e.clientY; clearTimeout(a.hold);
        if (a.el.tool === 'pen') a.hold = setTimeout(snap, 550);
      }
      const sm = a.pen ? 0.75 : 0.55;
      a.sx += (w.x - a.sx) * sm; a.sy += (w.y - a.sy) * sm;
      const P = a.el.pts, d = Math.hypot(a.sx - P[P.length - 3], a.sy - P[P.length - 2]) * cam.z;
      if (d < 1.4) break;
      let p;
      if (a.pen) p = e.pressure || a.lp;
      else {
        const v = d / Math.max(1, e.timeStamp - a.t);
        p = a.lp + (clamp(0.74 - v * 0.2, 0.2, 0.74) - a.lp) * 0.22;
      }
      a.lp = p; a.t = e.timeStamp;
      P.push(a.sx, a.sy, p);
      needOver = true; schedule();
      break;
    }
    case 'erase': eraseSeg(a.lx, a.ly, w.x, w.y); a.lx = w.x; a.ly = w.y; redrawOver(); break;
    case 'shape': {
      const s = a.el;
      let x2 = w.x, y2 = w.y;
      if (e.shiftKey) {
        const dx = x2 - s.x1, dy = y2 - s.y1;
        if (s.kind === 'line' || s.kind === 'arrow') {
          const ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 12)) * (Math.PI / 12), l = Math.hypot(dx, dy);
          x2 = s.x1 + Math.cos(ang) * l; y2 = s.y1 + Math.sin(ang) * l;
        } else { const m = Math.max(Math.abs(dx), Math.abs(dy)); x2 = s.x1 + Math.sign(dx || 1) * m; y2 = s.y1 + Math.sign(dy || 1) * m; }
      }
      a.el = { ...s, x2, y2 }; redrawOver();
      break;
    }
    case 'laser': laser.push({ x: e.clientX, y: e.clientY, t: performance.now() }); redrawOver(); break;
    case 'move': {
      const dx = w.x - a.wx, dy = w.y - a.wy;
      if (!a.moved && Math.hypot(dx, dy) * cam.z < 3) break;
      a.moved = true;
      els = a.before.map(el => a.orig.has(el.id) ? moveEl(el, dx, dy) : el);
      redraw();
      break;
    }
    case 'resize': {
      const s = Math.max(0.03, Math.hypot(w.x - a.ax, w.y - a.ay) / a.d0);
      a.moved = true;
      els = a.before.map(el => a.orig.has(el.id) ? scaleEl(el, s, a.ax, a.ay) : el);
      redraw();
      break;
    }
    case 'marquee': a.x2 = w.x; a.y2 = w.y; redrawOver(); break;
  }
}
function finishAct(e) {
  const a = act;
  act = null; document.body.classList.remove('drawing'); clearTimeout(a.hold);
  switch (a.type) {
    case 'draw': {
      const w = toWorld(e.clientX, e.clientY), P = a.el.pts;
      if (P.length > 3 || Math.hypot(w.x - P[0], w.y - P[1]) * cam.z > 1.5) P.push(w.x, w.y, P[P.length - 1]);
      if (!a.pen && a.el.tool === 'pen') {
        const n = P.length / 3, k = Math.min(5, n - 1);
        for (let i = 0; i < k; i++) P[(n - 1 - i) * 3 + 2] *= 0.4 + 0.6 * i / k;
      }
      els = [...els, a.el]; commit();
      break;
    }
    case 'shape': if (Math.hypot(a.el.x2 - a.el.x1, a.el.y2 - a.el.y1) * cam.z >= 4) { els = [...els, a.el]; commit(); } break;
    case 'erase': if (a.changed) commit(); break;
    case 'move': case 'resize': if (a.moved) commit(); break;
    case 'marquee': {
      const x = Math.min(a.x1, a.x2), y = Math.min(a.y1, a.y2), w = Math.abs(a.x2 - a.x1), h = Math.abs(a.y2 - a.y1);
      if (w * cam.z > 3 || h * cam.z > 3) {
        for (const el of els) { const b = bbox(el); if (b.x < x + w && b.x + b.w > x && b.y < y + h && b.y + b.h > y) sel.add(el.id); }
      }
      selChanged();
      break;
    }
    case 'click': a.fn(); break;
    case 'laser': laser.push(null); break;
  }
  setCursor(); redrawOver();
}
over.addEventListener('pointerdown', e => {
  closePops();
  try { over.setPointerCapture(e.pointerId); } catch (x) { /* ignore */ }
  lastPt = { x: e.clientX, y: e.clientY }; hover = true;
  if (e.pointerType === 'pen') penSeen = true;
  if (editing) { commitEdit(); if (e.pointerType !== 'touch') return; }
  if (e.pointerType === 'touch') {
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touches.size === 2) {
      cancelAct();
      const [a, b] = [...touches.values()];
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
      return;
    }
    if (touches.size > 2) return;
    if (penSeen) { startPan(e); return; }
  }
  if (act) return;
  if (e.button === 1 || e.button === 2 || spaceDown || tool === 'pan') { startPan(e); e.preventDefault(); return; }
  if (e.button !== 0 && e.button !== 5) return;
  startTool(e);
});
over.addEventListener('pointermove', e => {
  lastPt = { x: e.clientX, y: e.clientY }; hover = true;
  if (e.pointerType === 'touch' && touches.has(e.pointerId)) {
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && touches.size >= 2) {
      const [a, b] = [...touches.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y) || 1, cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
      const w = toWorld(pinch.cx, pinch.cy);
      cam.z = clamp(cam.z * d / pinch.d, 0.05, 20); cam.x = w.x - cx / cam.z; cam.y = w.y - cy / cam.z;
      pinch = { d, cx, cy }; camChanged();
      return;
    }
  }
  if (!act) {
    if (tool === 'laser') laser.push({ x: e.clientX, y: e.clientY, t: performance.now() });
    if (tool === 'eraser' || tool === 'laser') redrawOver();
    else if (tool === 'select' && !spaceDown) {
      const w = toWorld(e.clientX, e.clientY), k = cornerAt(w);
      over.style.cursor = k && k.c ? (k.i % 2 ? 'nesw-resize' : 'nwse-resize') : topHit(w.x, w.y, 6 / cam.z) ? 'move' : 'default';
    }
    return;
  }
  if (e.pointerId !== act.id) return;
  const evs = act.type === 'draw' && e.getCoalescedEvents ? e.getCoalescedEvents() : null;
  if (evs && evs.length) { for (const ce of evs) { if (act && act.type === 'draw') moveAct(ce); } }
  else moveAct(e);
});
function onUp(e) {
  if (e.pointerType === 'touch') { touches.delete(e.pointerId); if (touches.size < 2) pinch = null; }
  if (act && e.pointerId === act.id) finishAct(e);
}
over.addEventListener('pointerup', onUp);
over.addEventListener('pointercancel', onUp);
over.addEventListener('pointerleave', () => { hover = false; if (laser.length) laser.push(null); redrawOver(); });
over.addEventListener('contextmenu', e => e.preventDefault());
over.addEventListener('dblclick', e => {
  const w = toWorld(e.clientX, e.clientY), h = topHit(w.x, w.y, 6 / cam.z);
  if (tool === 'select' && h && (h.t === 'text' || h.t === 'note')) { sel = new Set(); selChanged(); startEdit(h); }
});
function zoomAt(sx, sy, f) {
  const w = toWorld(sx, sy);
  cam.z = clamp(cam.z * f, 0.05, 20); cam.x = w.x - sx / cam.z; cam.y = w.y - sy / cam.z;
  camChanged();
}
over.addEventListener('wheel', e => {
  e.preventDefault();
  if (e.ctrlKey) zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.01));
  else if (e.deltaX === 0 && Math.abs(e.deltaY) >= 50 && Number.isInteger(e.deltaY)) zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.0015));
  else { cam.x += e.deltaX / cam.z; cam.y += e.deltaY / cam.z; camChanged(); }
}, { passive: false });

// ====================================================================
// Selection operations, clipboard, images
// ====================================================================
function selChanged() { renderProps(); redrawOver(); }
function delSel() { if (!sel.size) return; els = els.filter(e => !sel.has(e.id)); sel = new Set(); selChanged(); commit(); }
function addClones(list, off) {
  const c = list.map(e => ({ ...moveEl(e, off, off), id: uid() }));
  els = [...els, ...c]; sel = new Set(c.map(e => e.id));
  setTool('select', true); selChanged(); commit();
}
function dupSel() { if (sel.size) addClones(selEls(), 24 / cam.z); }
function order(front) {
  if (!sel.size) return;
  const s = selEls(), o = els.filter(e => !sel.has(e.id));
  els = front ? [...o, ...s] : [...s, ...o]; commit();
}
function onCopy(e, cut) {
  if (!board || inField(e.target) || !sel.size) return;
  clip = selEls(); pasteN = 0;
  e.clipboardData.setData('text/plain', MARK);
  e.preventDefault();
  if (cut) delSel();
}
addEventListener('copy', e => onCopy(e, false));
addEventListener('cut', e => onCopy(e, true));
function applyInk(ink) {
  els = els.map(e => sel.has(e.id) && (e.t === 's' || e.t === 'shape' || e.t === 'text') ? { ...e, ink } : e);
  commit();
}
function nudge(dx, dy) { if (!sel.size) return; els = els.map(e => sel.has(e.id) ? moveEl(e, dx, dy) : e); commit(); }
function addImageFile(file) {
  if (!file) return;
  const fr = new FileReader();
  fr.onload = () => {
    const im = new Image();
    im.onload = () => {
      let src = fr.result, w = im.naturalWidth, h = im.naturalHeight;
      const max = 2200;
      if (Math.max(w, h) > max) {
        const k = max / Math.max(w, h), c = document.createElement('canvas');
        c.width = Math.round(w * k); c.height = Math.round(h * k);
        c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
        src = c.toDataURL(file.type === 'image/png' ? 'image/png' : 'image/jpeg', 0.9);
        w = c.width; h = c.height;
      }
      const f = Math.min(1, W * 0.6 / w, H * 0.6 / h) / cam.z, ww = w * f, hh = h * f;
      const el = { id: uid(), t: 'img', x: cam.x + W / 2 / cam.z - ww / 2, y: cam.y + H / 2 / cam.z - hh / 2, w: ww, h: hh, src };
      els = [...els, el]; sel = new Set([el.id]); setTool('select', true); selChanged(); commit();
    };
    im.src = fr.result;
  };
  fr.readAsDataURL(file);
}
$('#file').addEventListener('change', e => { addImageFile(e.target.files[0]); e.target.value = ''; });
function inField(t) { return !!t && /INPUT|TEXTAREA/.test(t.tagName || ''); }
addEventListener('paste', e => {
  if (!board || inField(e.target)) return;
  const items = [...((e.clipboardData && e.clipboardData.items) || [])];
  const img = items.find(i => i.type.startsWith('image/'));
  if (img) { addImageFile(img.getAsFile()); e.preventDefault(); return; }
  const txt = e.clipboardData.getData('text/plain');
  if (txt === MARK && clip.length) { pasteN++; addClones(clip, 24 * pasteN / cam.z); }
  else if (txt && txt !== MARK) {
    const size = settings.text.size / cam.z;
    const el = { id: uid(), t: 'text', x: cam.x + W / 2 / cam.z, y: cam.y + H / 2 / cam.z, text: txt.replace(/\r/g, '').slice(0, 5000), size, ink: settings.text.ink, font: settings.text.font };
    const b = calcBox(el); el.x -= b.w / 2; el.y -= b.h / 2;
    els = [...els, el]; sel = new Set([el.id]); setTool('select', true); selChanged(); commit();
  }
  e.preventDefault();
});
stage.addEventListener('dragover', e => e.preventDefault());
stage.addEventListener('drop', e => {
  e.preventDefault();
  for (const f of e.dataTransfer.files) if (f.type.startsWith('image/')) addImageFile(f);
});

// ====================================================================
// UI
// ====================================================================
const svg = d => `<svg viewBox="0 0 24 24">${d}</svg>`;
const ICON = {
  select: '<path d="M5 3l14 8-6.5 1.8L9.5 19z"/>',
  pan: '<path d="M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3"/>',
  pen: '<path d="M3 21l1.2-4.6L16.5 4.1a2 2 0 0 1 2.8 0l.6.6a2 2 0 0 1 0 2.8L7.6 19.8z"/><path d="M14.5 6.1l3.4 3.4"/>',
  hi: '<path d="M4 20h6"/><path d="M8.5 16.5l-2-2L16 5l3 3z"/><path d="M6.5 14.5L5 18l3.5-1.5"/>',
  eraser: '<path d="M8 20h12"/><path d="M4.6 14.4l8.3-8.3a2 2 0 0 1 2.8 0l3.2 3.2a2 2 0 0 1 0 2.8L12 19H8.2l-3.6-3.6a.8.8 0 0 1 0-1z"/><path d="M9 10l5 5"/>',
  shape: '<rect x="3" y="3" width="11" height="11" rx="1.5"/><circle cx="15.5" cy="15.5" r="5.5"/>',
  text: '<path d="M5 6V4h14v2M12 4v16M9 20h6"/>',
  note: '<path d="M4 4h16v10l-6 6H4z"/><path d="M14 20v-6h6"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="M4 18l5-5 4 4 3-3 4 4"/>',
  laser: '<circle cx="12" cy="12" r="2.5"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1"/>',
  home: '<rect x="3" y="3" width="7.5" height="7.5" rx="1.5"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="1.5"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="1.5"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.5"/>',
  undo: '<path d="M8 5L3 10l5 5"/><path d="M3 10h11a5.5 5.5 0 0 1 0 11h-3"/>',
  redo: '<path d="M16 5l5 5-5 5"/><path d="M21 10H10a5.5 5.5 0 0 0 0 11h3"/>',
  bg: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18M15 3v18"/>',
  export: '<path d="M12 3v12M7 10l5 5 5-5M4 20h16"/>',
  zoomout: '<path d="M5 12h14"/>',
  zoomin: '<path d="M5 12h14M12 5v14"/>',
  fit: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/><rect x="9" y="9" width="6" height="6" rx="1"/>',
  full: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  dup: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
  front: '<path d="M12 20V6M6 12l6-6 6 6M5 3h14"/>',
  back: '<path d="M12 4v14M6 12l6 6 6-6M5 21h14"/>',
  del: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/>',
};
const TOOLS = [
  ['select', 'Select (V)'], ['pan', 'Pan (H, or hold Space)'], ['pen', 'Pen (P)'], ['hi', 'Highlighter (M)'], ['eraser', 'Eraser (E)'],
  ['shape', 'Shapes (S)'], ['text', 'Text (T)'], ['note', 'Sticky note (N)'], ['image', 'Insert image (I)'], ['laser', 'Laser pointer (L)'],
];
const SHAPES = [['line', '<path d="M4 20L20 4"/>'], ['arrow', '<path d="M4 20L20 4M11 4h9v9"/>'], ['rect', '<rect x="3" y="5" width="18" height="14" rx="1"/>'],
  ['ellipse', '<ellipse cx="12" cy="12" rx="9" ry="7"/>'], ['tri', '<path d="M12 4l9 16H3z"/>'], ['diamond', '<path d="M12 3l9 9-9 9-9-9z"/>'],
  ['hex', '<path d="M7.5 4h9l4.5 8-4.5 8h-9L3 12z"/>'], ['star', '<path d="M12 3l2.6 6 6.4.6-4.8 4.3 1.4 6.3L12 17l-5.6 3.2 1.4-6.3L3 9.6 9.4 9z"/>']];
const BGS = [['#fbf9f4', 'Paper'], ['#ffffff', 'White'], ['#eef0ec', 'Mist'], ['#e6ede4', 'Sage'], ['#1e2430', 'Slate'], ['#0e1016', 'Midnight'], ['#1d3b2f', 'Chalkboard'], ['#123a6b', 'Blueprint']];

function buildUi() {
  $$('[data-act]').forEach(b => { if (ICON[b.dataset.act] && !b.textContent.trim()) b.innerHTML = svg(ICON[b.dataset.act]); });
  $('#toolbar').innerHTML = TOOLS.map(([id, title]) => `<button data-tool="${id}" title="${title}">${svg(ICON[id])}</button>`).join('');
  $('#toolbar').addEventListener('click', e => { const b = e.target.closest('[data-tool]'); if (b) setTool(b.dataset.tool); });
  $('#helpPop').innerHTML = [
    ['h', 'Tools'], ['V', 'Select'], ['H / Space', 'Pan'], ['P', 'Pen'], ['M', 'Highlighter'], ['E', 'Eraser'], ['S', 'Shapes'], ['T', 'Text'], ['N', 'Sticky note'], ['I', 'Image'], ['L', 'Laser pointer'],
    ['h', 'Drawing'], ['Hold still', 'Snap a stroke to a line, ellipse or rectangle'], ['Shift', 'Square shapes, 15° lines'], ['1 – 9', 'Quick colours'], ['[  ]', 'Thinner / thicker'], ['G', 'Cycle background: none, dots, grid, lines'],
    ['h', 'Board'], ['Wheel', 'Zoom'], ['Middle / right drag', 'Pan'], ['Ctrl+0', 'Zoom to fit'], ['Ctrl+Z / Ctrl+Y', 'Undo / redo'], ['Ctrl+C / V / D', 'Copy, paste, duplicate'],
    ['Ctrl+V', 'Paste an image or text from anywhere'], ['Del', 'Delete selection'], ['Arrows', 'Nudge selection'], ['Tab', 'Hide the interface'], ['F11', 'Fullscreen'],
  ].map(([k, v]) => k === 'h' ? `<h4>${v}</h4>` : `<kbd>${k}</kbd><span>${v}</span>`).join('');
  $('#bgPop').innerHTML = `<div class="row">${BGS.map(([c, n]) => `<button class="sw sq" data-bg="${c}" title="${n}" style="background:${c}"></button>`).join('')}</div>
    <div class="row">${['none', 'dots', 'grid', 'lines'].map(p => `<button class="txt" data-pat="${p}">${p[0].toUpperCase() + p.slice(1)}</button>`).join('')}</div>`;
  $('#bgPop').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.bg) { const was = isDark(board.bg.color); board.bg = { ...board.bg, color: b.dataset.bg }; adaptInk(was); }
    if (b.dataset.pat) board.bg = { ...board.bg, pattern: b.dataset.pat };
    syncBg(); markDirty(); redraw();
  });
  stage.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b) doAct(b.dataset.act); });
  const props = $('#props');
  props.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    const d = b.dataset;
    if (d.ink) setInk(d.ink);
    else if (d.kind) { settings.shape.kind = d.kind; }
    else if (d.font) { settings.text.font = d.font; }
    else if (d.note) { settings.note.color = d.note; }
    else if (d.fill) { settings.shape.fill = !settings.shape.fill; }
    else if (d.clear) { if (els.length) { els = []; sel = new Set(); commit(); toast('Board cleared — Ctrl+Z brings it back'); } }
    saveSettings(); renderProps();
  });
  props.addEventListener('input', e => {
    if (e.target.type === 'range') { settings[tool].size = +e.target.value; $('.val', props).textContent = e.target.value; saveSettings(); }
    if (e.target.type === 'color') setInk(e.target.value, true);
  });
  props.addEventListener('change', e => { if (e.target.type === 'color') renderProps(); });
  const nameEl = $('#boardName');
  nameEl.addEventListener('change', async () => {
    const to = nameEl.value.trim();
    if (!to || to === board.name) { nameEl.value = board.name; return; }
    await save();
    try { board.name = await Store.rename(board.name, to); } catch (e) { toast('Could not rename: ' + e.message); }
    nameEl.value = board.name; document.title = board.name + ' — Inkwell';
  });
  $('#newBoard').onclick = newBoard;
  $('#reveal').onclick = () => Store.reveal();
  $('#search').oninput = renderCards;
  if (!native) wireBrowser();
  Store.where().then(p => { $('#where').textContent = 'Boards are saved automatically to ' + p; if (!native) $('#reveal').hidden = true; });
}
function syncBg() {
  document.body.style.background = board ? board.bg.color : '';
  $$('#bgPop [data-bg]').forEach(b => b.classList.toggle('on', board && b.dataset.bg === board.bg.color));
  $$('#bgPop [data-pat]').forEach(b => b.classList.toggle('on', board && b.dataset.pat === (board.bg.pattern || 'none')));
}
function adaptInk(wasDark) {
  const dark = isDark(board.bg.color);
  if (dark === wasDark) return;
  const from = dark ? '#2b2d2f' : '#faf7f0', to = dark ? '#faf7f0' : '#2b2d2f';
  for (const k of ['pen', 'text', 'shape']) if (settings[k].ink === from) settings[k].ink = to;
  saveSettings(); renderProps();
}
function closePops(except) { for (const id of ['bgPop', 'exportPop', 'helpPop']) if (id !== except) $('#' + id).hidden = true; }
function togglePop(id) { closePops(id); const p = $('#' + id); p.hidden = !p.hidden; }
function doAct(a) {
  switch (a) {
    case 'home': showHome(); break;
    case 'undo': undo(); break;
    case 'redo': redo(); break;
    case 'bg': togglePop('bgPop'); break;
    case 'export': togglePop('exportPop'); break;
    case 'help': togglePop('helpPop'); break;
    case 'png': closePops(); exportPng(false); break;
    case 'pngT': closePops(); exportPng(true); break;
    case 'copyimg': closePops(); exportPng(false, true); break;
    case 'zoomin': zoomAt(W / 2, H / 2, 1.25); break;
    case 'zoomout': zoomAt(W / 2, H / 2, 0.8); break;
    case 'zoomreset': zoomAt(W / 2, H / 2, 1 / cam.z); break;
    case 'fit': cam = fitView(W, H, 110, 1.5); camChanged(); redraw(); break;
    case 'full': if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen().catch(() => {}); break;
    case 'dup': dupSel(); break;
    case 'front': order(true); break;
    case 'back': order(false); break;
    case 'del': delSel(); break;
  }
}
function setCursor() {
  over.style.cursor = spaceDown || tool === 'pan' ? 'grab' : tool === 'select' ? 'default' : tool === 'text' ? 'text' : tool === 'eraser' || tool === 'laser' ? 'none' : 'crosshair';
}
function setTool(t, keep) {
  if (editing) commitEdit();
  if (t === 'image') { $('#file').click(); return; }
  if (t === tool && !keep) propsCollapsed = !propsCollapsed;
  else if (t !== tool) { tool = t; propsCollapsed = false; if (t !== 'select') sel = new Set(); }
  $$('#toolbar [data-tool]').forEach(b => b.classList.toggle('on', b.dataset.tool === tool));
  renderProps(); setCursor(); redrawOver();
}
function setInk(ink, quiet) {
  if (tool === 'select') { if (sel.size) applyInk(ink); return; }
  if (!settings[tool] || !('ink' in settings[tool])) return;
  settings[tool].ink = ink; saveSettings();
  if (!quiet) renderProps();
}
function renderProps() {
  const p = $('#props'), t = tool;
  const sw = (ink, cur, title) => `<button class="sw${ink === cur ? ' on' : ''}" data-ink="${ink}" title="${title || ink}" style="background:${inkCss(ink)}"></button>`;
  const solids = (cur, list) => `<div class="row">${list.map(c => sw(c, cur)).join('')}<label class="sw custom${custom(cur, list) ? ' set on' : ''}" title="Pick any colour" style="${custom(cur, list) ? 'background:' + cur : ''}">+<input type="color" value="${/^#[0-9a-f]{6}$/i.test(cur) ? cur : '#52796f'}"></label></div>`;
  const custom = (cur, list) => /^#[0-9a-f]{6}$/i.test(cur) && !list.includes(cur);
  const specials = cur => `<div class="row">${Object.keys(SPECIAL).map(k => sw('g:' + k, cur, SPECIAL[k].name)).join('')}</div>`;
  const size = (v, min, max) => `<div class="row"><span class="lbl">Size</span><input type="range" min="${min}" max="${max}" value="${v}"><span class="val">${v}</span></div>`;
  let h = '';
  if (t === 'pen') h = solids(settings.pen.ink, SOLIDS) + specials(settings.pen.ink) + size(settings.pen.size, 1, 40);
  else if (t === 'hi') h = solids(settings.hi.ink, HILITES) + size(settings.hi.size, 8, 60);
  else if (t === 'shape') {
    h = `<div class="row">${SHAPES.map(([k, d]) => `<button data-kind="${k}" class="${k === settings.shape.kind ? 'on' : ''}" title="${k}">${svg(d)}</button>`).join('')}
      <i class="sep"></i><button data-fill="1" class="wide${settings.shape.fill ? ' on' : ''}">Fill</button></div>` + solids(settings.shape.ink, SOLIDS) + specials(settings.shape.ink) + size(settings.shape.size, 1, 24);
  } else if (t === 'text') {
    h = `<div class="row">${Object.keys(FONTS).map(f => `<button data-font="${f}" class="wide${f === settings.text.font ? ' on' : ''}" style="font-family:${FONTS[f].replace(/"/g, "'")}">${{ sans: 'Clean', hand: 'Handwritten', serif: 'Serif', mono: 'Mono' }[f]}</button>`).join('')}</div>`
      + solids(settings.text.ink, SOLIDS) + specials(settings.text.ink) + size(settings.text.size, 12, 120);
  } else if (t === 'note') h = `<div class="row">${NOTES.map(c => `<button class="sw sq${c === settings.note.color ? ' on' : ''}" data-note="${c}" style="background:${c}"></button>`).join('')}</div>`;
  else if (t === 'eraser') h = size(settings.eraser.size, 6, 60) + '<div class="row"><span class="hint">Rubs out just the ink you pass over.</span><span class="grow"></span><button data-clear="1" class="wide">Clear board</button></div>';
  else if (t === 'laser') h = '<div class="row"><span class="hint">Move the pointer to draw attention. The trail fades on its own and nothing is saved.</span></div>';
  else if (t === 'select' && sel.size) h = solids('', SOLIDS) + specials('');
  p.innerHTML = h;
  p.hidden = !h || propsCollapsed;
}
function saveText(name, text) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' })), el = document.createElement('a');
  el.href = url; el.download = name; el.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
// Extras that only make sense in a browser tab: board import, the install prompt and offline support.
function wireBrowser() {
  $('#importBoard').hidden = false;
  $('#importBoard').onclick = () => $('#boardFile').click();
  $('#boardFile').onchange = async e => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    try {
      const text = await f.text(), d = JSON.parse(text);
      if (!d || typeof d !== 'object' || (d.els && !Array.isArray(d.els))) throw new Error('This is not an Inkwell board file.');
      const n = await Store.create(f.name.replace(/\.(inkwell|json)$/i, ''));
      // Render a thumbnail from the file without opening the board.
      const keep = [board, els];
      board = { name: n, bg: d.bg || { color: '#fbf9f4', pattern: 'dots' } }; els = d.els || [];
      let thumb = '';
      try { thumb = makeThumb(); } finally { board = keep[0]; els = keep[1]; }
      await Store.save(n, text, thumb);
    } catch (err) { await dialog({ title: 'Could not import that file', msg: err.message }); }
    boards = await Store.list(); renderCards();
  };
  let installEvt = null;
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; $('#installApp').hidden = false; });
  addEventListener('appinstalled', () => { installEvt = null; $('#installApp').hidden = true; });
  $('#installApp').onclick = async () => {
    if (!installEvt) return;
    installEvt.prompt();
    await installEvt.userChoice;
    installEvt = null; $('#installApp').hidden = true;
  };
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
}
let toastT = 0;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2600); }
function dialog(o) {
  return new Promise(res => {
    const m = $('#modal'), f = $('form', m), inp = $('input', m), ok = $('.primary', m), ask = o.value !== undefined;
    $('h3', m).textContent = o.title; $('p', m).textContent = o.msg || ''; $('p', m).hidden = !o.msg;
    inp.hidden = !ask; inp.value = o.value || ''; ok.textContent = o.ok || 'OK';
    m.hidden = false;
    if (ask) { inp.focus(); inp.select(); } else ok.focus();
    const done = v => { m.hidden = true; res(v); };
    f.onsubmit = e => { e.preventDefault(); done(ask ? inp.value.trim() : true); };
    $('[data-x]', m).onclick = () => done(null);
    m.onkeydown = e => { if (e.key === 'Escape') done(null); };
  });
}

// ---- keyboard ----
addEventListener('keydown', e => {
  if (!board || !$('#modal').hidden) return;
  if (inField(e.target)) {
    if (e.key === 'Escape' || (e.key === 'Enter' && (e.target.id === 'boardName' || e.ctrlKey))) e.target.blur();
    return;
  }
  const k = e.key.toLowerCase(), c = e.ctrlKey || e.metaKey;
  if (k === ' ') { spaceDown = true; setCursor(); e.preventDefault(); return; }
  if (k === 'f11') { doAct('full'); e.preventDefault(); return; }
  if (k === 'tab') { document.body.classList.toggle('zen'); e.preventDefault(); return; }
  if (c) {
    if (k === 'z') { if (e.shiftKey) redo(); else undo(); }
    else if (k === 'y') redo();
    else if (k === 'a') { setTool('select', true); sel = new Set(els.map(x => x.id)); selChanged(); }
    else if (k === 'd') dupSel();
    else if (k === '0') doAct('fit');
    else if (k === '=' || k === '+') doAct('zoomin');
    else if (k === '-') doAct('zoomout');
    else return;
    e.preventDefault();
    return;
  }
  const map = { v: 'select', h: 'pan', p: 'pen', m: 'hi', e: 'eraser', s: 'shape', t: 'text', n: 'note', i: 'image', l: 'laser' };
  if (map[k]) { setTool(map[k], true); e.preventDefault(); }
  else if (k === 'g') { const p = ['none', 'dots', 'grid', 'lines'], n = p[(p.indexOf(board.bg.pattern || 'none') + 1) % 4]; board.bg = { ...board.bg, pattern: n }; syncBg(); markDirty(); redraw(); toast('Background: ' + n); }
  else if (k === 'delete' || k === 'backspace') delSel();
  else if (k === 'escape') { closePops(); cancelAct(); sel = new Set(); selChanged(); document.body.classList.remove('zen'); }
  else if (k.startsWith('arrow') && sel.size) {
    const d = (e.shiftKey ? 10 : 1) / cam.z;
    nudge(k === 'arrowleft' ? -d : k === 'arrowright' ? d : 0, k === 'arrowup' ? -d : k === 'arrowdown' ? d : 0);
    e.preventDefault();
  } else if (/^[1-9]$/.test(k) && settings[tool] && 'ink' in settings[tool]) setInk((tool === 'hi' ? HILITES : SOLIDS)[k - 1] || SOLIDS[0]);
  else if ((k === '[' || k === ']') && settings[tool] && 'size' in settings[tool]) {
    settings[tool].size = clamp(settings[tool].size + (k === ']' ? 1 : -1) * Math.max(1, Math.round(settings[tool].size * 0.15)), 1, 120);
    saveSettings(); renderProps();
  }
});
addEventListener('keyup', e => { if (e.key === ' ') { spaceDown = false; setCursor(); } });
addEventListener('blur', () => { spaceDown = false; });

// ====================================================================
// Home / board lifecycle
// ====================================================================
let boards = [];
function renderCards() {
  const q = $('#search').value.trim().toLowerCase(), box = $('#cards');
  box.innerHTML = '';
  const add = document.createElement('div');
  add.className = 'card new'; add.tabIndex = 0;
  add.innerHTML = '<div><b>+</b><span>New board</span></div>';
  add.onclick = newBoard;
  box.append(add);
  const act = (id, label, icon) => `<button data-c="${id}" title="${label}" aria-label="${label}">${svg(icon)}</button>`;
  for (const b of boards) {
    if (q && !b.name.toLowerCase().includes(q)) continue;
    const c = document.createElement('div');
    c.className = 'card'; c.tabIndex = 0;
    c.innerHTML = '<div class="thumb"></div><div class="meta"><div class="name"></div><div class="date"></div></div><div class="acts">' + act('rename', 'Rename', ICON.pen) + act('dup', 'Duplicate', ICON.dup) + (native ? '' : act('download', 'Download a copy', ICON.export)) + act('del', 'Delete', ICON.del) + '</div>';
    if (b.thumb) $('.thumb', c).style.backgroundImage = `url(${b.thumb})`;
    $('.name', c).textContent = b.name;
    $('.date', c).textContent = new Date(b.modified).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
    c.onclick = async e => {
      const btn = e.target.closest('[data-c]'), a = btn && btn.dataset.c;
      try {
        if (!a) return openBoard(b.name);
        if (a === 'download') { saveText(b.name + '.inkwell', await Store.load(b.name)); return; }
        if (a === 'rename') { const to = await dialog({ title: 'Rename board', value: b.name, ok: 'Rename' }); if (!to || to === b.name) return; await Store.rename(b.name, to); }
        if (a === 'dup') await Store.duplicate(b.name);
        if (a === 'del') { if (!await dialog({ title: `Delete "${b.name}"?`, msg: native ? 'It goes to the Recycle Bin, so you can still get it back.' : 'This cannot be undone.', ok: 'Delete' })) return; await Store.remove(b.name); }
      } catch (err) { await dialog({ title: 'That did not work', msg: err.message }); }
      boards = await Store.list(); renderCards();
    };
    c.onkeydown = e => { if (e.key === 'Enter' && e.target === c) openBoard(b.name); };
    box.append(c);
  }
}
async function newBoard() {
  const name = await dialog({ title: 'New board', value: 'Untitled board', ok: 'Create' });
  if (name === null) return;
  openBoard(await Store.create(name || 'Untitled board'));
}
async function showHome() {
  if (board) { if (editing) commitEdit(); cancelAct(); await save(); board = null; }
  if (document.fullscreenElement) document.exitFullscreen();
  stage.hidden = true; home.hidden = false; document.title = 'Inkwell'; document.body.style.background = '';
  boards = await Store.list(); renderCards();
}
async function openBoard(name) {
  let d;
  try { d = JSON.parse((await Store.load(name)) || '{}'); }
  catch (err) { await dialog({ title: 'Could not open this board', msg: err.message }); return; }
  board = { name, bg: d.bg || { color: '#fbf9f4', pattern: 'dots' } };
  els = Array.isArray(d.els) ? d.els : [];
  home.hidden = true; stage.hidden = false;
  W = innerWidth; H = innerHeight;
  cam = d.cam && d.cam.z ? d.cam : { x: -W / 2, y: -H / 2, z: 1 };
  hist = [els]; hi = 0; sel = new Set(); act = null; laser = []; dirtyFlag = false; lastMs = 0;
  $('#boardName').value = name; document.title = name + ' — Inkwell'; setStatus('Saved');
  $('#zoom').textContent = Math.round(cam.z * 100) + '%';
  adaptInk(!isDark(board.bg.color)); // make sure default ink is visible on this background
  syncBg(); updateUndo(); setTool(tool, true); resize();
}
async function init() {
  buildUi();
  boards = await Store.list();
  if (!boards.length) openBoard(await Store.create('My first board'));
  else renderCards();
}
init();
