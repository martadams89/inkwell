// Inkwell shell for macOS and Linux. Windows uses the much smaller WebView2 host in /host.
// Both shells load the same /web app and expose the same storage operations.
const { app, BrowserWindow, ipcMain, dialog, shell, Menu } = require('electron');
const path = require('path');
const fs = require('fs');

// AppImages cannot ship a setuid sandbox helper, and recent Ubuntu releases block the
// unprivileged fallback. Inkwell only ever loads its own bundled files, never remote content.
// The deb, rpm and pacman packages install the helper properly, so they keep the sandbox.
if (process.platform === 'linux' && process.env.APPIMAGE) app.commandLine.appendSwitch('no-sandbox');

const shotMode = !!process.env.INKWELL_SHOT;
const boardsDir = process.env.INKWELL_DIR || path.join(app.getPath('documents'), 'Inkwell');
const thumbsDir = path.join(boardsDir, '.thumbs');
let win = null, closeOk = false, closeAsked = false;

function clean(name) {
  const s = String(name || '').replace(/[<>:"/\\|?*\x00-\x1f]/g, '').trim().replace(/^\.+|\.+$/g, '').trim().slice(0, 80).trim();
  return s || 'Untitled board';
}
const boardPath = n => path.join(boardsDir, clean(n) + '.inkwell');
const thumbPath = n => path.join(thumbsDir, clean(n) + '.png');
function unique(name) {
  name = clean(name);
  if (!fs.existsSync(boardPath(name))) return name;
  for (let i = 2; ; i++) if (!fs.existsSync(boardPath(name + ' ' + i))) return name + ' ' + i;
}

const ops = {
  where: () => boardsDir,
  list() {
    return fs.readdirSync(boardsDir).filter(f => f.endsWith('.inkwell')).map(f => {
      const name = f.slice(0, -'.inkwell'.length), tp = thumbPath(name);
      return {
        name,
        modified: fs.statSync(path.join(boardsDir, f)).mtimeMs,
        thumb: fs.existsSync(tp) ? 'data:image/png;base64,' + fs.readFileSync(tp).toString('base64') : '',
      };
    }).sort((a, b) => b.modified - a.modified);
  },
  load: a => fs.readFileSync(boardPath(a.name), 'utf8'),
  save(a) {
    const p = boardPath(a.name), tmp = p + '.tmp';
    fs.writeFileSync(tmp, String(a.json), 'utf8');
    fs.renameSync(tmp, p);
    const comma = String(a.thumb || '').indexOf(',');
    if (comma > 0) fs.writeFileSync(thumbPath(a.name), Buffer.from(a.thumb.slice(comma + 1), 'base64'));
    return true;
  },
  create(a) {
    const n = unique(a.name);
    fs.writeFileSync(boardPath(n), '{}', 'utf8');
    return n;
  },
  rename(a) {
    const from = clean(a.name);
    let to = clean(a.to);
    if (from === to) return from;
    const caseOnly = from.toLowerCase() === to.toLowerCase();
    if (!caseOnly) to = unique(to);
    fs.renameSync(boardPath(from), boardPath(to));
    if (fs.existsSync(thumbPath(from))) fs.renameSync(thumbPath(from), thumbPath(to));
    return to;
  },
  duplicate(a) {
    const n = unique(clean(a.name) + ' copy');
    fs.copyFileSync(boardPath(a.name), boardPath(n));
    if (fs.existsSync(thumbPath(a.name))) fs.copyFileSync(thumbPath(a.name), thumbPath(n));
    return n;
  },
  async delete(a) {
    const p = boardPath(a.name);
    if (fs.existsSync(p)) {
      try { await shell.trashItem(p); } catch (e) { fs.unlinkSync(p); }
    }
    if (fs.existsSync(thumbPath(a.name))) fs.unlinkSync(thumbPath(a.name));
    return true;
  },
  async export(a) {
    const base = clean(path.basename(String(a.name || 'board'), '.png'));
    const r = await dialog.showSaveDialog(win, {
      title: 'Save board as image',
      defaultPath: path.join(app.getPath('pictures'), base + '.png'),
      filters: [{ name: 'PNG image', extensions: ['png'] }],
    });
    if (r.canceled || !r.filePath) return null;
    fs.writeFileSync(r.filePath, Buffer.from(String(a.data), 'base64'));
    return r.filePath;
  },
  reveal() { shell.openPath(boardsDir); return true; },
  closed() { closeOk = true; setImmediate(() => { if (win) win.close(); }); return true; },
};

function createWindow() {
  fs.mkdirSync(thumbsDir, { recursive: true });
  win = new BrowserWindow({
    width: shotMode ? 1440 : 1280, height: shotMode ? 900 : 800, useContentSize: true,
    minWidth: 640, minHeight: 480, show: false, title: 'Inkwell', backgroundColor: '#f4f1ea',
    icon: path.join(__dirname, '..', 'assets', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  if (!shotMode) win.maximize();
  win.show();
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', e => e.preventDefault());
  // Give the page a moment to flush its autosave before the window goes away.
  win.on('close', e => {
    if (closeOk) return;
    e.preventDefault();
    if (closeAsked) return;
    closeAsked = true;
    win.webContents.send('inkwell-closing');
    setTimeout(() => { closeOk = true; if (win) win.close(); }, 3000);
  });
  win.on('closed', () => { win = null; });
  return win.loadFile(path.join(__dirname, '..', 'web', 'index.html')).then(() => win);
}

ipcMain.handle('inkwell', async (e, op, args) => {
  if (!e.senderFrame || !e.senderFrame.url.startsWith('file:')) throw new Error('Blocked');
  if (!Object.prototype.hasOwnProperty.call(ops, op)) throw new Error('Unknown operation: ' + op);
  return ops[op](args || {});
});

if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.on('window-all-closed', () => app.quit());

// macOS needs an Edit menu for Cmd+C / Cmd+V to reach the page. Undo is left to the app itself.
Menu.setApplicationMenu(process.platform === 'darwin' ? Menu.buildFromTemplate([
  { role: 'appMenu' },
  { label: 'Edit', submenu: [{ role: 'cut' }, { role: 'copy' }, { role: 'paste' }] },
  { role: 'windowMenu' },
]) : null);

exports.ready = app.whenReady().then(createWindow);
exports.ops = ops;
