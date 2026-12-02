// Regenerates the README screenshots: `npm run screenshots`.
// Runs the real app against a throwaway boards folder, so it never touches your own boards.
const { app } = require('electron');
const fs = require('fs'), os = require('os'), path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'inkwell-shots-'));
process.env.INKWELL_DIR = path.join(tmp, 'boards');
process.env.INKWELL_SHOT = '1';
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion'); // capture even when the window is covered
app.setPath('userData', path.join(tmp, 'profile'));
const out = path.join(__dirname, '..', 'docs');
fs.mkdirSync(out, { recursive: true });

const demo = `
(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  while (!board) await wait(50);
  const S = (ink, size, pts, tool) => ({ id: uid(), t: 's', tool: tool || 'pen', ink, size, pts });
  const wave = (x, y, len, amp, per) => { const a = []; for (let i = 0; i <= len; i += 4) a.push(x + i, y + Math.sin(i / per) * amp, Math.min(0.55, 0.25 + i / 60, 0.25 + (len - i) / 60)); return a; };
  const line = (x1, y1, x2, y2) => [x1, y1, 0.5, (x1 + x2) / 2, (y1 + y2) / 2, 0.5, x2, y2, 0.5];
  const spiral = (cx, cy, turns, grow) => { const a = []; for (let t = 0; t <= turns * 6.283; t += 0.12) a.push(cx + Math.cos(t) * (6 + t * grow), cy + Math.sin(t) * (6 + t * grow), 0.5); return a; };
  const T = (x, y, text, size, ink, font) => ({ id: uid(), t: 'text', x, y, text, size, ink, font: font || 'hand' });
  const R = (kind, x1, y1, x2, y2, ink, size, fill) => ({ id: uid(), t: 'shape', kind, x1, y1, x2, y2, ink, size: size || 3, fill: !!fill });
  const N = (x, y, text, color) => ({ id: uid(), t: 'note', x, y, w: 200, h: 200, text, color, fs: 20 });
  const show = async (name, bg, list, t, ink) => {
    await save();
    board.name = await Store.rename(board.name, name);
    board.bg = bg; els = list; cam = { x: 0, y: 0, z: 1 }; hist = [els]; hi = 0; sel = new Set();
    $('#boardName').value = board.name; syncBg(); setTool(t, true); propsCollapsed = false;
    if (ink) settings[t].ink = ink;
    renderProps(); updateUndo(); redraw(); dirtyFlag = true; await save(); await wait(350);
  };
  const next = async name => { await showHome(); await openBoard(await Store.create(name)); };

  const plan = [
    S('#ffe066', 40, line(98, 132, 300, 132), 'hi'),
    T(90, 86, 'Launch plan', 64, '#2b2d2f'),
    S('g:gold', 7, wave(92, 186, 330, 5, 17)),
    R('rect', 90, 262, 290, 352, '#3f6fa3', 3, true), T(128, 286, 'Research', 30, '#3f6fa3'),
    R('arrow', 304, 307, 376, 307, '#2b2d2f', 3),
    R('rect', 390, 262, 590, 352, '#6a994e', 3, true), T(442, 286, 'Design', 30, '#6a994e'),
    R('arrow', 604, 307, 676, 307, '#2b2d2f', 3),
    R('rect', 690, 262, 890, 352, '#c8553d', 3, true), T(752, 286, 'Build', 30, '#c8553d'),
    R('arrow', 904, 307, 976, 307, '#2b2d2f', 3),
    R('ellipse', 990, 248, 1230, 366, 'g:sunset', 5, false), T(1056, 284, 'Ship it', 34, 'g:sunset'),
    R('star', 1238, 196, 1300, 256, '#e3b23c', 3, true),
    N(100, 430, 'Talk to five customers this week', '#ffe98a'),
    N(340, 452, 'Keep the first version small', '#b8f2c9'),
    N(580, 430, 'Dark mode? Maybe later', '#ffc2d1'),
    S('g:aurora', 6, spiral(1110, 540, 3.2, 4.2)),
    T(1010, 660, 'keep iterating', 28, '#8a8f8c'),
    S('#c8553d', 4, wave(860, 470, 120, 9, 7)),
    T(850, 500, 'risky bit', 26, '#c8553d'),
  ];
  await show('Launch plan', { color: '#fbf9f4', pattern: 'dots' }, plan, 'pen', '#c8553d');
  await host.call('shot', { file: 'board.png' });

  await next('Late night ideas');
  const night = [
    T(90, 90, 'Late night ideas', 60, 'g:gold', 'serif'),
    S('g:neonpink', 6, wave(90, 250, 520, 34, 26)),
    S('g:neoncyan', 6, wave(90, 330, 520, 34, 26)),
    R('ellipse', 720, 180, 960, 380, 'g:neoncyan', 5, false),
    R('star', 1010, 170, 1230, 390, 'g:neonlime', 5, false),
    S('g:galaxy', 9, spiral(300, 560, 2.6, 5)),
    T(520, 470, 'gradients follow the stroke', 34, '#faf7f0'),
    S('g:rainbow', 8, wave(520, 540, 420, 10, 14)),
    R('arrow', 500, 600, 400, 580, '#faf7f0', 3),
    N(1010, 450, 'Neon inks glow on dark boards', '#e0c8ff'),
  ];
  await show('Late night ideas', { color: '#0e1016', pattern: 'grid' }, night, 'shape', 'g:neoncyan');
  await host.call('shot', { file: 'board-dark.png' });

  await next('Sprint retro');
  await show('Sprint retro', { color: '#e6ede4', pattern: 'lines' }, [
    T(80, 70, 'What went well', 40, '#2f4a40'), N(80, 150, 'Pairing on the tricky parts', '#b8f2c9'), N(300, 150, 'Shipped on time', '#b8f2c9'),
    T(600, 70, 'What to change', 40, '#c8553d'), N(600, 150, 'Fewer meetings on Fridays', '#ffc2d1'), N(820, 150, 'Smaller pull requests', '#ffd0a6'),
  ], 'select');
  await next('System sketch');
  await show('System sketch', { color: '#123a6b', pattern: 'grid' }, [
    R('rect', 100, 120, 300, 220, '#faf7f0', 3), T(150, 150, 'Client', 30, '#faf7f0', 'mono'),
    R('arrow', 310, 170, 440, 170, '#faf7f0', 3),
    R('hex', 450, 100, 670, 240, '#faf7f0', 3), T(520, 150, 'API', 30, '#faf7f0', 'mono'),
    R('arrow', 680, 170, 810, 170, '#faf7f0', 3),
    R('ellipse', 820, 110, 1040, 230, '#faf7f0', 3), T(880, 150, 'Store', 30, '#faf7f0', 'mono'),
  ], 'select');
  await next('Scratch');
  await show('Scratch', { color: '#ffffff', pattern: 'dots' }, [S('g:sunset', 10, spiral(400, 300, 3, 9)), S('g:ocean', 10, wave(100, 560, 700, 30, 30))], 'select');
  await showHome(); await wait(350);
  $('#where').textContent = 'Boards are saved automatically to Documents/Inkwell';
  await host.call('shot', { file: 'gallery.png' });
  return 'done';
})()`;

require('../electron/main.js').ready.then(async win => {
  const { ipcMain } = require('electron');
  ipcMain.removeHandler('inkwell');
  const real = require('../electron/main.js').ops;
  ipcMain.handle('inkwell', async (e, op, args) => {
    if (op === 'shot') { fs.writeFileSync(path.join(out, args.file), (await win.webContents.capturePage()).toPNG()); return true; }
    return real[op](args || {});
  });
  try { console.log(await win.webContents.executeJavaScript(demo)); }
  catch (err) { console.error(err); process.exitCode = 1; }
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* profile still locked; the OS temp cleaner will take it */ }
  app.exit(process.exitCode || 0);
});
