'use strict';

/**
 * 墨读 Markdown —— 主进程
 * 职责：窗口管理、菜单、文件读写、导出（HTML / PDF）、本地图片协议、设置持久化
 */

const {
  app, BrowserWindow, Menu, dialog, ipcMain, shell,
  nativeTheme, protocol, screen
} = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const { pathToFileURL } = require('node:url');
const iconv = require('iconv-lite');

const APP_NAME = '墨读 Markdown';
const SCHEME = 'mdlocal';

const DEFAULT_SETTINGS = {
  theme: 'system',        // system | light | dark
  fontSize: 16,           // 阅读区字号 px
  showToc: true,          // 目录栏
  showWs: true,           // 工作区栏
  mode: 'read',           // read | edit
  recent: [],             // [{ path, name, ts }]
  workspace: null,        // 上次打开的文件夹
  bounds: null,           // { x, y, width, height }
  maximized: false
};

const MD_EXT = new Set(['.md', '.markdown', '.mdown', '.mkd', '.mdx']);
const SKIP_DIRS = new Set([
  'node_modules', '.git', '.svn', '.hg', '.idea', '.vscode', '.vs',
  '$RECYCLE.BIN', 'System Volume Information', 'AppData'
]);
const WS_MAX_FILES = 4000;
const WS_MAX_DEPTH = 12;

let settings = { ...DEFAULT_SETTINGS };
let mainWindow = null;
let allowClose = false;     // 关闭拦截用
let rendererReady = false;  // 渲染进程是否已加载完成
let pendingFile = null;     // 启动参数里的文件

const settingsPath = () => path.join(app.getPath('userData'), 'settings.json');

/* ------------------------------------------------------------------ */
/* 设置读写                                                            */
/* ------------------------------------------------------------------ */

function readSettings() {
  try {
    const raw = fs.readFileSync(settingsPath(), 'utf8');
    const parsed = JSON.parse(raw);
    settings = { ...DEFAULT_SETTINGS, ...parsed };
    if (!Array.isArray(settings.recent)) settings.recent = [];
  } catch {
    settings = { ...DEFAULT_SETTINGS };
  }
}

function writeSettings() {
  try {
    fs.mkdirSync(path.dirname(settingsPath()), { recursive: true });
    fs.writeFileSync(settingsPath(), JSON.stringify(settings, null, 2), 'utf8');
  } catch (err) {
    console.error('保存设置失败:', err);
  }
}

/* ------------------------------------------------------------------ */
/* 文本解码：优先 UTF-8，出现乱码再尝试 GB18030                           */
/* ------------------------------------------------------------------ */

function decodeBuffer(buf) {
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    return { text: buf.subarray(3).toString('utf8'), bom: true, encoding: 'UTF-8 (BOM)' };
  }
  const asUtf8 = buf.toString('utf8');
  if (!asUtf8.includes('\uFFFD')) {
    return { text: asUtf8, bom: false, encoding: 'UTF-8' };
  }
  try {
    return { text: iconv.decode(buf, 'gb18030'), bom: false, encoding: 'GB18030' };
  } catch {
    return { text: asUtf8, bom: false, encoding: 'UTF-8' };
  }
}

/* ------------------------------------------------------------------ */
/* 本地图片自定义协议 mdlocal://local/?p=<绝对路径>                      */
/* ------------------------------------------------------------------ */

const MIME = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.gif': 'image/gif', '.webp': 'image/webp', '.bmp': 'image/bmp',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.avif': 'image/avif'
};

protocol.registerSchemesAsPrivileged([
  { scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, bypassCSP: true } }
]);

function registerProtocol() {
  protocol.handle(SCHEME, async (request) => {
    try {
      const url = new URL(request.url);
      const target = url.searchParams.get('p');
      if (!target) return new Response('bad request', { status: 400 });
      const data = await fsp.readFile(target);
      const type = MIME[path.extname(target).toLowerCase()] || 'application/octet-stream';
      return new Response(data, { headers: { 'content-type': type } });
    } catch {
      return new Response('not found', { status: 404 });
    }
  });
}

/* ------------------------------------------------------------------ */
/* 窗口                                                               */
/* ------------------------------------------------------------------ */

function validBounds(b) {
  if (!b || typeof b.width !== 'number' || typeof b.height !== 'number') return null;
  if (b.width < 480 || b.height < 360) return null;
  const displays = screen.getAllDisplays();
  const visible = displays.some((d) => {
    const w = d.workArea;
    return b.x + 80 < w.x + w.width && b.x + b.width - 80 > w.x &&
           b.y + 40 < w.y + w.height && b.y + b.height - 40 > w.y;
  });
  return visible ? b : null;
}

function createWindow() {
  readSettings();
  nativeTheme.themeSource = settings.theme;

  const saved = validBounds(settings.bounds);
  mainWindow = new BrowserWindow({
    width: saved ? saved.width : 1180,
    height: saved ? saved.height : 800,
    x: saved ? saved.x : undefined,
    y: saved ? saved.y : undefined,
    minWidth: 760,
    minHeight: 480,
    show: false,
    backgroundColor: settings.theme === 'dark' ? '#16171a' : '#ffffff',
    title: APP_NAME,
    icon: path.join(__dirname, 'assets', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false
    }
  });

  if (settings.maximized) mainWindow.maximize();
  mainWindow.loadFile(path.join(__dirname, 'index.html'));

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  // 拦截关闭：有未保存内容时交给渲染进程询问
  mainWindow.on('close', (e) => {
    if (allowClose) return;
    e.preventDefault();
    mainWindow.webContents.executeJavaScript('window.__beforeClose && window.__beforeClose()', true)
      .then((canClose) => {
        if (canClose) {
          allowClose = true;
          saveWindowState();
          mainWindow.close();
        }
      })
      .catch(() => {
        allowClose = true;
        saveWindowState();
        mainWindow.close();
      });
  });

  mainWindow.on('closed', () => { mainWindow = null; rendererReady = false; });

  buildMenu();
  watchWorkspace(settings.workspace || null);
}

/** 打开指定文件：渲染进程就绪则直发，否则缓存待发 */
function sendOpen(file) {
  if (mainWindow && rendererReady) {
    mainWindow.webContents.send('file:open-external', file);
  } else {
    pendingFile = file;
  }
}

function saveWindowState() {
  if (!mainWindow) return;
  try {
    settings.maximized = mainWindow.isMaximized();
    if (!settings.maximized) settings.bounds = mainWindow.getBounds();
    writeSettings();
  } catch { /* ignore */ }
}

/* ------------------------------------------------------------------ */
/* 菜单                                                               */
/* ------------------------------------------------------------------ */

let recentForMenu = [];

const IS_MAC = process.platform === 'darwin';

function buildMenu() {
  const send = (action) => () => mainWindow && mainWindow.webContents.send('menu:action', action);

  const recentItems = recentForMenu.length
    ? recentForMenu.map((item) => ({
        label: item.name,
        toolTip: item.path,
        click: () => mainWindow && mainWindow.webContents.send('file:open-external', item.path)
      }))
    : [{ label: '（暂无记录）', enabled: false }];

  // macOS 需要标准的「应用」菜单（关于 / 服务 / 隐藏 / 退出），Windows 不需要
  const appMenu = IS_MAC
    ? [{
        label: APP_NAME,
        submenu: [
          { label: `关于 ${APP_NAME}`, click: send('about') },
          { type: 'separator' },
          { role: 'services', label: '服务' },
          { type: 'separator' },
          { role: 'hide', label: `隐藏 ${APP_NAME}` },
          { role: 'hideOthers', label: '隐藏其他' },
          { role: 'unhide', label: '全部显示' },
          { type: 'separator' },
          { role: 'quit', label: `退出 ${APP_NAME}` }
        ]
      }]
    : [];

  const template = [
    ...appMenu,
    {
      label: IS_MAC ? '文件' : '文件(&F)',
      submenu: [
        { label: '打开…', accelerator: 'CmdOrCtrl+O', click: send('open') },
        { label: '打开文件夹…', accelerator: 'CmdOrCtrl+Shift+O', click: send('openFolder') },
        { label: '关闭工作区', click: send('closeWorkspace') },
        { label: '打开最近的文件', submenu: recentItems },
        { type: 'separator' },
        { label: '保存', accelerator: 'CmdOrCtrl+S', click: send('save') },
        { label: '另存为…', accelerator: 'CmdOrCtrl+Shift+S', click: send('saveAs') },
        { type: 'separator' },
        {
          label: '导出',
          submenu: [
            { label: '导出为 HTML…', click: send('exportHtml') },
            { label: '导出为 PDF…', click: send('exportPdf') }
          ]
        },
        { type: 'separator' },
        { label: '在文件夹中显示', click: send('revealInFolder') },
        { type: 'separator' },
        IS_MAC
          ? { label: '关闭窗口', accelerator: 'CmdOrCtrl+W', role: 'close' }
          : { label: '退出', accelerator: 'Alt+F4', role: 'quit' }
      ]
    },
    {
      label: IS_MAC ? '编辑' : '编辑(&E)',
      submenu: [
        { label: '撤销', accelerator: 'CmdOrCtrl+Z', role: 'undo' },
        { label: '重做', accelerator: 'CmdOrCtrl+Shift+Z', role: 'redo' },
        { type: 'separator' },
        { label: '剪切', accelerator: 'CmdOrCtrl+X', role: 'cut' },
        { label: '复制', accelerator: 'CmdOrCtrl+C', role: 'copy' },
        { label: '粘贴', accelerator: 'CmdOrCtrl+V', role: 'paste' },
        { label: '全选', accelerator: 'CmdOrCtrl+A', role: 'selectAll' },
        { type: 'separator' },
        { label: '查找', accelerator: 'CmdOrCtrl+F', click: send('find') }
      ]
    },
    {
      label: IS_MAC ? '视图' : '视图(&V)',
      submenu: [
        { label: '切换阅读 / 编辑', accelerator: 'CmdOrCtrl+E', click: send('toggleMode') },
        { label: '显示目录', accelerator: 'CmdOrCtrl+B', click: send('toggleToc') },
        { label: '显示工作区', accelerator: 'CmdOrCtrl+Shift+B', click: send('toggleWs') },
        { type: 'separator' },
        {
          label: '主题',
          submenu: [
            { label: '跟随系统', type: 'radio', checked: settings.theme === 'system', click: send('theme:system') },
            { label: '浅色', type: 'radio', checked: settings.theme === 'light', click: send('theme:light') },
            { label: '深色', type: 'radio', checked: settings.theme === 'dark', click: send('theme:dark') }
          ]
        },
        { type: 'separator' },
        { label: '放大字号', accelerator: 'CmdOrCtrl+=', click: send('zoomIn') },
        { label: '缩小字号', accelerator: 'CmdOrCtrl+-', click: send('zoomOut') },
        { label: '重置字号', accelerator: 'CmdOrCtrl+0', click: send('zoomReset') },
        { type: 'separator' },
        { label: '全屏', accelerator: 'F11', role: 'togglefullscreen' },
        { label: '重新加载', accelerator: 'CmdOrCtrl+R', click: send('reload') },
        ...(app.isPackaged ? [] : [{ label: '开发者工具', accelerator: 'CmdOrCtrl+Shift+I', role: 'toggleDevTools' }])
      ]
    },
    {
      label: IS_MAC ? '帮助' : '帮助(&H)',
      submenu: [
        { label: '快捷键一览', click: send('shortcuts') },
        { label: '关于墨读 Markdown', click: send('about') }
      ]
    }
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

/* ------------------------------------------------------------------ */
/* 启动参数 & 单实例                                                   */
/* ------------------------------------------------------------------ */

function fileFromArgv(argv) {
  const start = app.isPackaged ? 1 : 2;
  const args = argv.slice(start);
  const hit = args.find((a) => typeof a === 'string' && !a.startsWith('-') &&
    /\.(md|markdown|mdown|mkd|mdx|txt)$/i.test(a));
  return hit || null;
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', (_e, argv) => {
    const file = fileFromArgv(argv);
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
      if (file) sendOpen(file);
    } else if (file) {
      pendingFile = file;
      createWindow();
    }
  });

  app.on('open-file', (event, filePath) => {
    event.preventDefault();
    sendOpen(filePath);
  });

  app.whenReady().then(() => {
    app.setAppUserModelId('com.modu.markdown');
    pendingFile = fileFromArgv(process.argv) || pendingFile;
    registerProtocol();
    createWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });

  app.on('before-quit', () => { allowClose = true; });
}

/* ------------------------------------------------------------------ */
/* 工作区：文件夹递归扫描（只收 Markdown） & 变更监听                    */
/* ------------------------------------------------------------------ */

let wsWatcher = null;
let wsWatchTimer = null;

/** 递归收集目录下的 Markdown 文件；跳过隐藏目录、依赖目录和常见噪声目录 */
async function collectMarkdown(root, dir, depth, out) {
  if (depth > WS_MAX_DEPTH || out.length >= WS_MAX_FILES) return;
  let entries = [];
  try {
    entries = await fsp.readdir(dir, { withFileTypes: true });
  } catch {
    return;   // 无权限或已消失的目录直接跳过
  }
  entries.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN', { numeric: true }));

  for (const ent of entries) {
    if (out.length >= WS_MAX_FILES) return;
    if (ent.name.startsWith('.')) continue;
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      if (SKIP_DIRS.has(ent.name)) continue;
      await collectMarkdown(root, full, depth + 1, out);
    } else if (ent.isFile() && MD_EXT.has(path.extname(ent.name).toLowerCase())) {
      try {
        const st = await fsp.stat(full);
        out.push({
          abs: full,
          rel: path.relative(root, full).split(path.sep).join('/'),
          name: ent.name,
          size: st.size,
          mtime: st.mtimeMs
        });
      } catch { /* 文件刚好被删除 */ }
    }
  }
}

/** 监听文件夹变化：新建/删除/改名后通知界面刷新列表（Windows 支持递归监听） */
function watchWorkspace(root) {
  if (wsWatcher) { try { wsWatcher.close(); } catch { /* ignore */ } wsWatcher = null; }
  clearTimeout(wsWatchTimer);
  if (!root) return;
  try {
    wsWatcher = fs.watch(root, { recursive: true }, () => {
      clearTimeout(wsWatchTimer);
      wsWatchTimer = setTimeout(() => {
        if (mainWindow && rendererReady) mainWindow.webContents.send('workspace:changed');
      }, 700);
    });
    wsWatcher.on('error', () => { watchWorkspace(null); });
  } catch {
    wsWatcher = null;   // 平台不支持递归监听时，退回手动刷新
  }
}

/* ------------------------------------------------------------------ */
/* IPC：文件                                                          */
/* ------------------------------------------------------------------ */

ipcMain.handle('dialog:open-folder', async () => {
  if (!mainWindow) return null;
  const result = await dialog.showOpenDialog(mainWindow, {
    title: '打开文件夹作为工作区',
    properties: ['openDirectory'],
    buttonLabel: '作为工作区打开'
  });
  if (result.canceled || !result.filePaths.length) return null;
  return result.filePaths[0];
});

ipcMain.handle('workspace:scan', async (_e, root) => {
  try {
    if (!root) return { ok: false, error: '没有指定文件夹' };
    const abs = path.resolve(String(root));
    const stat = await fsp.stat(abs);
    if (!stat.isDirectory()) return { ok: false, error: '该路径不是文件夹' };
    const files = [];
    await collectMarkdown(abs, abs, 0, files);
    return {
      ok: true,
      root: abs,
      name: path.basename(abs) || abs,
      files,
      truncated: files.length >= WS_MAX_FILES
    };
  } catch (err) {
    return { ok: false, error: err.code === 'ENOENT' ? '文件夹不存在或已被移动' : err.message };
  }
});

ipcMain.on('workspace:watch', (_e, root) => { watchWorkspace(root || null); });

// 判断拖进来的路径是文件还是文件夹
ipcMain.handle('path:kind', async (_e, target) => {
  try {
    const stat = await fsp.stat(path.resolve(String(target)));
    if (stat.isDirectory()) return 'dir';
    return 'file';
  } catch { return 'missing'; }
});

ipcMain.handle('dialog:open', async () => {
  if (!mainWindow) return null;
  const result = await dialog.showOpenDialog(mainWindow, {
    title: '打开 Markdown 文档',
    properties: ['openFile'],
    filters: [
      { name: 'Markdown 文档', extensions: ['md', 'markdown', 'mdown', 'mkd', 'mdx'] },
      { name: '文本文件', extensions: ['txt'] },
      { name: '所有文件', extensions: ['*'] }
    ]
  });
  if (result.canceled || !result.filePaths.length) return null;
  return result.filePaths[0];
});

ipcMain.handle('file:read', async (_e, filePath) => {
  try {
    // 统一转成绝对路径：双击打开、拖拽、命令行参数都可能是相对路径
    const absPath = path.resolve(filePath);
    const stat = await fsp.stat(absPath);
    if (stat.isDirectory()) return { ok: false, error: '这是一个文件夹，无法作为文档打开' };
    if (stat.size > 80 * 1024 * 1024) return { ok: false, error: '文件超过 80MB，暂不支持打开' };
    const buf = await fsp.readFile(absPath);
    const { text, bom, encoding } = decodeBuffer(buf);
    return {
      ok: true,
      path: absPath,
      name: path.basename(absPath),
      dir: path.dirname(absPath),
      content: text,
      bom,
      encoding,
      size: stat.size,
      mtime: stat.mtimeMs
    };
  } catch (err) {
    return { ok: false, error: err.code === 'ENOENT' ? '文件不存在或已被移动' : err.message };
  }
});

ipcMain.handle('file:save', async (_e, { path: filePath, content, bom }) => {
  try {
    await fsp.writeFile(filePath, (bom ? '\uFEFF' : '') + content, 'utf8');
    const stat = await fsp.stat(filePath);
    return { ok: true, path: filePath, name: path.basename(filePath), dir: path.dirname(filePath), mtime: stat.mtimeMs };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('file:save-as', async (_e, { content, bom, defaultName }) => {
  if (!mainWindow) return { ok: false, canceled: true };
  const result = await dialog.showSaveDialog(mainWindow, {
    title: '另存为',
    defaultPath: defaultName || '未命名.md',
    filters: [{ name: 'Markdown 文档', extensions: ['md'] }, { name: '所有文件', extensions: ['*'] }]
  });
  if (result.canceled || !result.filePath) return { ok: false, canceled: true };
  try {
    await fsp.writeFile(result.filePath, (bom ? '\uFEFF' : '') + content, 'utf8');
    return { ok: true, path: result.filePath, name: path.basename(result.filePath), dir: path.dirname(result.filePath) };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

// 同步保存：用于“关闭窗口前保存”这类必须同步完成的场景
ipcMain.on('file:save-sync', (event, { path: filePath, content, bom, defaultName }) => {
  let target = filePath;
  if (!target) {
    target = dialog.showSaveDialogSync(mainWindow, {
      title: '保存 Markdown 文档',
      defaultPath: defaultName || '未命名.md',
      filters: [{ name: 'Markdown 文档', extensions: ['md'] }]
    });
  }
  if (!target) { event.returnValue = { ok: false, canceled: true }; return; }
  try {
    fs.writeFileSync(target, (bom ? '\uFEFF' : '') + content, 'utf8');
    event.returnValue = { ok: true, path: target, name: path.basename(target), dir: path.dirname(target) };
  } catch (err) {
    event.returnValue = { ok: false, error: err.message };
  }
});

/* ------------------------------------------------------------------ */
/* IPC：未保存确认                                                     */
/* ------------------------------------------------------------------ */

const UNSAVED_BUTTONS = ['保存', '不保存', '取消'];

ipcMain.on('dialog:confirm-unsaved-sync', (event, name) => {
  const choice = dialog.showMessageBoxSync(mainWindow, {
    type: 'warning',
    noLink: true,
    buttons: UNSAVED_BUTTONS,
    defaultId: 0,
    cancelId: 2,
    title: APP_NAME,
    message: `“${name || '当前文档'}”有未保存的修改`,
    detail: '是否保存后再继续？'
  });
  event.returnValue = choice;   // 0 保存 / 1 不保存 / 2 取消
});

/* ------------------------------------------------------------------ */
/* IPC：设置 / 目录栏 / 最近文件                                        */
/* ------------------------------------------------------------------ */

ipcMain.handle('settings:get', () => settings);

ipcMain.handle('settings:set', (_e, patch) => {
  settings = { ...settings, ...patch };
  if (patch.theme && nativeTheme.themeSource !== patch.theme) {
    nativeTheme.themeSource = patch.theme;
    buildMenu();
  }
  writeSettings();
  return settings;
});

ipcMain.on('recent:update', (_e, list) => {
  recentForMenu = Array.isArray(list) ? list : [];
  buildMenu();
});

ipcMain.handle('app:info', () => ({
  version: app.getVersion(),
  name: APP_NAME,
  electron: process.versions.electron,
  chrome: process.versions.chrome,
  node: process.versions.node,
  platform: process.platform,
  userData: app.getPath('userData')
}));

ipcMain.on('window:title', (_e, title) => {
  if (mainWindow) mainWindow.setTitle(title ? `${title} — ${APP_NAME}` : APP_NAME);
});

ipcMain.on('window:dirty', (_e, dirty) => {
  if (mainWindow && process.platform === 'darwin') mainWindow.setDocumentEdited(!!dirty);
});

// 渲染进程初始化完成（监听器已注册）后，才允许直接推送打开事件
ipcMain.on('app:renderer-ready', () => {
  rendererReady = true;
  // 若在渲染进程就绪前积压了待打开文件（例如二次启动转发），此时补发
  if (pendingFile && mainWindow) {
    const target = pendingFile;
    pendingFile = null;
    mainWindow.webContents.send('file:open-external', target);
  }
});

// 渲染进程初始化完成后主动取一次待打开文件，避免事件早于监听注册
ipcMain.handle('app:take-pending', () => {
  const target = pendingFile;
  pendingFile = null;
  return target;
});

/* ------------------------------------------------------------------ */
/* IPC：系统交互                                                       */
/* ------------------------------------------------------------------ */

ipcMain.handle('shell:open-external', (_e, url) => {
  if (typeof url === 'string' && /^(https?:|mailto:)/i.test(url)) return shell.openExternal(url);
  return false;
});

ipcMain.handle('shell:open-path', (_e, target) => shell.openPath(target));
ipcMain.handle('shell:show-item', (_e, target) => { shell.showItemInFolder(target); return true; });

ipcMain.handle('asset:doc-css', async () => {
  try {
    return await fsp.readFile(path.join(__dirname, 'doc.css'), 'utf8');
  } catch { return ''; }
});

// 读取应用内置资源（仅限 src 目录内），用于导出时内联样式
ipcMain.handle('asset:read', async (_e, rel) => {
  const safe = path.normalize(String(rel || '')).replace(/^(\.\.[\\/])+/, '');
  const full = path.join(__dirname, safe);
  if (!full.startsWith(__dirname)) return '';
  try { return await fsp.readFile(full, 'utf8'); } catch { return ''; }
});

// 原生信息框（关于 / 快捷键）
ipcMain.handle('dialog:info', (_e, payload = {}) => {
  if (!mainWindow) return;
  dialog.showMessageBox(mainWindow, {
    type: 'info',
    noLink: true,
    title: payload.title || APP_NAME,
    message: payload.message || '',
    detail: payload.detail || '',
    buttons: ['好'],
    defaultId: 0,
    cancelId: 0
  });
});

/* ------------------------------------------------------------------ */
/* 导出：把 mdlocal 图片内联成 data URL                                 */
/* ------------------------------------------------------------------ */

async function inlineLocalImages(html) {
  const pattern = /mdlocal:\/\/local\/\?p=([^"'\s)]+)/g;
  const targets = [...new Set([...html.matchAll(pattern)].map((m) => decodeURIComponent(m[1])))];
  let out = html;
  for (const file of targets) {
    try {
      const stat = await fsp.stat(file);
      if (stat.size > 12 * 1024 * 1024) continue;      // 过大的图片保持原样
      const buf = await fsp.readFile(file);
      const type = MIME[path.extname(file).toLowerCase()] || 'image/png';
      const dataUrl = `data:${type};base64,${buf.toString('base64')}`;
      out = out.split(`mdlocal://local/?p=${encodeURIComponent(file)}`).join(dataUrl);
    } catch { /* 图片缺失则跳过 */ }
  }
  return out;
}

ipcMain.handle('export:html', async (_e, { html, title }) => {
  if (!mainWindow) return { ok: false, canceled: true };
  const result = await dialog.showSaveDialog(mainWindow, {
    title: '导出为 HTML',
    defaultPath: `${(title || '文档').replace(/\.[^.]+$/, '')}.html`,
    filters: [{ name: 'HTML 文件', extensions: ['html'] }]
  });
  if (result.canceled || !result.filePath) return { ok: false, canceled: true };
  try {
    const content = await inlineLocalImages(html);
    await fsp.writeFile(result.filePath, content, 'utf8');
    return { ok: true, path: result.filePath };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('export:pdf', async (_e, { html, title }) => {
  if (!mainWindow) return { ok: false, canceled: true };
  const result = await dialog.showSaveDialog(mainWindow, {
    title: '导出为 PDF',
    defaultPath: `${(title || '文档').replace(/\.[^.]+$/, '')}.pdf`,
    filters: [{ name: 'PDF 文件', extensions: ['pdf'] }]
  });
  if (result.canceled || !result.filePath) return { ok: false, canceled: true };

  const tmp = path.join(os.tmpdir(), `modu-print-${Date.now()}.html`);
  let printWin = null;
  try {
    const content = await inlineLocalImages(html);
    await fsp.writeFile(tmp, content, 'utf8');

    printWin = new BrowserWindow({
      show: false,
      webPreferences: { javascript: false, contextIsolation: true, sandbox: true }
    });
    await printWin.loadFile(tmp);
    await new Promise((r) => setTimeout(r, 250));

    const pdf = await printWin.webContents.printToPDF({
      printBackground: true,
      pageSize: 'A4',
      margins: { top: 0.6, bottom: 0.6, left: 0.55, right: 0.55 }
    });
    await fsp.writeFile(result.filePath, pdf);
    return { ok: true, path: result.filePath };
  } catch (err) {
    return { ok: false, error: err.message };
  } finally {
    if (printWin && !printWin.isDestroyed()) printWin.destroy();
    fsp.unlink(tmp).catch(() => {});
  }
});