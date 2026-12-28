'use strict';

/**
 * 墨读 Markdown —— 渲染进程
 * 负责：Markdown 渲染、目录、编辑/保存、查找、导出、最近文件、主题与字号
 */

const $ = (id) => document.getElementById(id);

const els = {
  // 工具栏
  btnOpen: $('btnOpen'),
  btnOpenFolder: $('btnOpenFolder'),
  modeSwitch: $('modeSwitch'),
  btnToc: $('btnToc'),
  btnWsToggle: $('btnWsToggle'),
  fileName: $('fileName'),
  dirtyDot: $('dirtyDot'),
  btnZoomIn: $('btnZoomIn'),
  btnZoomOut: $('btnZoomOut'),
  zoomLabel: $('zoomLabel'),
  btnTheme: $('btnTheme'),
  themeIcon: $('themeIcon'),
  btnExport: $('btnExport'),
  exportMenu: $('exportMenu'),
  // 工作区
  wsPane: $('wsPane'),
  wsTitle: $('wsTitle'),
  wsFilter: $('wsFilter'),
  wsMeta: $('wsMeta'),
  wsList: $('wsList'),
  btnWsRefresh: $('btnWsRefresh'),
  btnWsClose: $('btnWsClose'),
  btnWsOther: $('btnWsOther'),
  // 内容区
  workspace: $('workspace'),
  editorPane: $('editorPane'),
  editor: $('editor'),
  viewer: $('viewer'),
  doc: $('doc'),
  tocPane: $('tocPane'),
  tocList: $('tocList'),
  // 欢迎页
  welcome: $('welcome'),
  welcomeOpen: $('welcomeOpen'),
  welcomeOpenFolder: $('welcomeOpenFolder'),
  recentBlock: $('recentBlock'),
  recentList: $('recentList'),
  clearRecent: $('clearRecent'),
  // 状态栏
  statusPath: $('statusPath'),
  statusWords: $('statusWords'),
  statusLines: $('statusLines'),
  statusCursor: $('statusCursor'),
  statusEncoding: $('statusEncoding'),
  statusState: $('statusState'),
  // 查找
  findbar: $('findbar'),
  findInput: $('findInput'),
  findCount: $('findCount'),
  findPrev: $('findPrev'),
  findNext: $('findNext'),
  findClose: $('findClose'),
  // 样式表
  hljsLight: $('hljsLight'),
  hljsDark: $('hljsDark'),
  toastRoot: $('toastRoot')
};

const state = {
  path: null,
  dir: null,
  name: null,
  text: '',
  savedText: '',
  bom: false,
  encoding: 'UTF-8',
  mode: 'read',
  theme: 'system',
  fontSize: 16,
  showToc: true,
  showWs: true,
  recent: [],
  workspace: null,      // { root, name, files: [{ abs, rel, name }], truncated }
  wsFilter: '',
  wsCollapsed: new Set(),
  matches: [],
  matchIndex: -1,
  findQuery: ''
};

let renderTimer = null;
let lastRenderAt = 0;
let IS_MAC = false;         // 由 app:info 判定，用于把快捷键提示显示成 ⌘

/* ================================================================== */
/* 工具函数                                                           */
/* ================================================================== */

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function isDirty() {
  return state.text !== state.savedText;
}

function formatNum(n) {
  return n.toLocaleString('zh-CN');
}

function debounce(fn, wait) {
  let t = null;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), wait);
  };
}

function svgIcon(href, cls = 'ico') {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', cls);
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', href);
  svg.appendChild(use);
  return svg;
}

function toast(message, duration = 2000) {
  const node = document.createElement('div');
  node.className = 'toast';
  node.textContent = message;
  els.toastRoot.appendChild(node);
  requestAnimationFrame(() => node.classList.add('show'));
  setTimeout(() => {
    node.classList.remove('show');
    setTimeout(() => node.remove(), 240);
  }, duration);
}

/** 把相对路径拼到文档所在目录上（不依赖 node 的 path 模块） */
function joinPath(baseDir, rel) {
  let clean = rel;
  try { clean = decodeURI(rel); } catch { /* 保留原样 */ }
  clean = clean.split('#')[0].split('?')[0];
  if (!clean) return '';
  if (/^(https?:|data:|blob:|mailto:)/i.test(clean)) return '';
  if (/^file:\/\//i.test(clean)) {
    clean = decodeURI(clean.replace(/^file:\/\//i, ''));
    if (/^\/[a-zA-Z]:\//.test(clean)) clean = clean.slice(1);
    return clean;
  }
  if (/^[a-zA-Z]:[\\/]/.test(clean)) return clean;      // Windows 绝对路径
  if (clean.startsWith('\\\\')) return clean;            // UNC 路径
  if (clean.startsWith('/')) return clean;               // POSIX 绝对路径
  if (!baseDir) return clean;

  const sep = baseDir.includes('\\') ? '\\' : '/';
  const parts = baseDir.split(/[\\/]+/);
  clean.split(/[\\/]+/).forEach((seg) => {
    if (!seg || seg === '.') return;
    if (seg === '..') { if (parts.length > 1) parts.pop(); return; }
    parts.push(seg);
  });
  return parts.join(sep);
}

function toLocalUrl(absPath) {
  return `mdlocal://local/?p=${encodeURIComponent(absPath)}`;
}

function slugify(text, used) {
  const base = (text || '')
    .trim().toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^\w\u4e00-\u9fa5-]+/g, '')
    .replace(/^-+|-+$/g, '') || 'section';
  let id = base;
  let i = 2;
  while (used.has(id)) { id = `${base}-${i++}`; }
  used.add(id);
  return id;
}

/* ================================================================== */
/* 主题与字号                                                         */
/* ================================================================== */

function resolveDark() {
  if (state.theme === 'dark') return true;
  if (state.theme === 'light') return false;
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

function applyTheme() {
  const dark = resolveDark();
  document.body.dataset.theme = dark ? 'dark' : 'light';
  els.hljsLight.disabled = dark;
  els.hljsDark.disabled = !dark;
  els.themeIcon.setAttribute('href', dark ? '#i-moon' : '#i-sun');
  const names = { system: '跟随系统', light: '浅色', dark: '深色' };
  els.btnTheme.title = `主题：${names[state.theme] || '跟随系统'}（点击切换）`;
}

function setTheme(theme) {
  state.theme = theme;
  applyTheme();
  window.api.setSettings({ theme });
}

function cycleTheme() {
  const order = ['system', 'light', 'dark'];
  const next = order[(order.indexOf(state.theme) + 1) % order.length];
  setTheme(next);
  toast(`主题：${{ system: '跟随系统', light: '浅色', dark: '深色' }[next]}`);
}

function applyFontSize() {
  els.doc.style.setProperty('--doc-size', `${state.fontSize}px`);
  els.zoomLabel.textContent = `${Math.round((state.fontSize / 16) * 100)}%`;
}

function adjustFont(delta) {
  const next = Math.min(26, Math.max(12, state.fontSize + delta));
  if (next === state.fontSize) return;
  state.fontSize = next;
  applyFontSize();
  window.api.setSettings({ fontSize: next });
}

function resetFont() {
  state.fontSize = 16;
  applyFontSize();
  window.api.setSettings({ fontSize: 16 });
}

/* ================================================================== */
/* 目录显隐 / 模式切换                                                */
/* ================================================================== */

function applyTocVisibility() {
  document.body.classList.toggle('toc-hidden', !state.showToc);
  els.btnToc.classList.toggle('is-active', state.showToc);
}

function toggleToc() {
  state.showToc = !state.showToc;
  applyTocVisibility();
  window.api.setSettings({ showToc: state.showToc });
}

function setMode(mode, persist = true) {
  state.mode = mode;
  els.editorPane.hidden = mode !== 'edit';
  document.body.classList.toggle('edit-mode', mode === 'edit');
  [...els.modeSwitch.querySelectorAll('.seg-btn')].forEach((b) => {
    b.classList.toggle('is-active', b.dataset.mode === mode);
  });
  if (mode === 'edit') {
    if (els.editor.value !== state.text) els.editor.value = state.text;
    els.editor.focus();
  }
  updateCursorStatus();
  if (persist) window.api.setSettings({ mode });
}

function toggleMode() {
  setMode(state.mode === 'read' ? 'edit' : 'read');
}

/* ================================================================== */
/* 工作区（文件夹里的 Markdown 列表）                                   */
/* ================================================================== */

function applyWsVisibility() {
  const has = !!state.workspace;
  document.body.classList.toggle('no-ws', !has);
  document.body.classList.toggle('ws-hidden', has && !state.showWs);
  els.btnWsToggle.classList.toggle('is-active', has && state.showWs);
  els.btnWsToggle.title = has
    ? '显示 / 隐藏工作区（Ctrl+Shift+B）'
    : '打开文件夹作为工作区（Ctrl+Shift+O）';
}

/** 选中文件夹 → 扫描 → 记住 */
async function openFolderDialog() {
  if (!(await confirmBeforeLosing())) return;
  const dir = await window.api.openFolderDialog();
  if (!dir) return;
  await useWorkspace(dir, true);
}

/** 把一个目录设为工作区。persist=true 时写入设置并开启监听 */
async function useWorkspace(root, persist = false) {
  const res = await window.api.scanWorkspace(root);
  if (!res || !res.ok) {
    toast(`打开文件夹失败：${(res && res.error) || '未知错误'}`, 3200);
    return false;
  }
  state.workspace = { root: res.root, name: res.name, files: res.files, truncated: !!res.truncated };
  state.wsFilter = '';
  els.wsFilter.value = '';
  state.wsCollapsed.clear();
  state.showWs = true;
  applyWsVisibility();
  renderWorkspace();
  if (persist) {
    window.api.setSettings({ workspace: res.root, showWs: true });
    window.api.watchWorkspace(res.root);
  }
  if (!state.path) showWelcome();      // 没有文档时回到欢迎页，工作区依然可见
  return true;
}

/** 重新扫描当前工作区（保留筛选与折叠状态） */
async function refreshWorkspace(silent = true) {
  if (!state.workspace) return;
  const res = await window.api.scanWorkspace(state.workspace.root);
  if (!res || !res.ok) {
    if (!silent) toast(`刷新失败：${(res && res.error) || '未知错误'}`, 3000);
    return;
  }
  state.workspace.files = res.files;
  state.workspace.truncated = !!res.truncated;
  renderWorkspace();
}

function closeWorkspace() {
  if (!state.workspace) { toast('当前没有打开的工作区'); return; }
  state.workspace = null;
  state.wsFilter = '';
  state.wsCollapsed.clear();
  els.wsFilter.value = '';
  els.wsList.innerHTML = '';
  els.wsMeta.textContent = '';
  els.wsTitle.textContent = '工作区';
  els.wsTitle.title = '';
  window.api.setSettings({ workspace: null });
  window.api.watchWorkspace(null);
  applyWsVisibility();
  toast('已关闭工作区');
}

function toggleWorkspace() {
  if (!state.workspace) { openFolderDialog(); return; }
  state.showWs = !state.showWs;
  applyWsVisibility();
  window.api.setSettings({ showWs: state.showWs });
}

/** 把相对路径列表拼成树 */
function buildWsTree(files) {
  const root = { dirs: new Map(), files: [] };
  files.forEach((f) => {
    const parts = f.rel.split('/');
    let node = root;
    for (let i = 0; i < parts.length - 1; i += 1) {
      let child = node.dirs.get(parts[i]);
      if (!child) {
        child = { name: parts[i], dirs: new Map(), files: [] };
        node.dirs.set(parts[i], child);
      }
      node = child;
    }
    node.files.push(f);
  });
  return root;
}

function nodeMatches(node, pathKey, query) {
  if (!query) return true;
  if (node.files.some((f) => f.name.toLowerCase().includes(query) || f.rel.toLowerCase().includes(query))) return true;
  for (const [name, child] of node.dirs) {
    if (nodeMatches(child, pathKey ? `${pathKey}/${name}` : name, query)) return true;
  }
  return false;
}

function renderWsNode(node, container, prefix, depth, query) {
  const dirNames = [...node.dirs.keys()].sort((a, b) => a.localeCompare(b, 'zh-CN', { numeric: true }));

  dirNames.forEach((dn) => {
    const child = node.dirs.get(dn);
    const pathKey = prefix ? `${prefix}/${dn}` : dn;
    if (query && !nodeMatches(child, pathKey, query)) return;

    const expanded = query ? true : !state.wsCollapsed.has(pathKey);
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'ws-dir';
    row.style.paddingLeft = `${10 + depth * 12}px`;
    row.title = pathKey;
    row.append(
      svgIcon(expanded ? '#i-chevron-down' : '#i-chevron-right'),
      svgIcon('#i-folder'),
      Object.assign(document.createElement('span'), { className: 'ws-dir-name', textContent: dn })
    );
    row.addEventListener('click', () => {
      if (query) return;
      if (state.wsCollapsed.has(pathKey)) state.wsCollapsed.delete(pathKey);
      else state.wsCollapsed.add(pathKey);
      renderWorkspace();
    });
    container.appendChild(row);

    if (expanded) renderWsNode(child, container, pathKey, depth + 1, query);
  });

  const files = query
    ? node.files.filter((f) => f.name.toLowerCase().includes(query) || f.rel.toLowerCase().includes(query))
    : node.files;

  files.forEach((f) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ws-file';
    btn.style.paddingLeft = `${14 + depth * 12}px`;
    btn.textContent = f.name;
    btn.title = f.rel;
    if (state.path && f.abs === state.path) btn.classList.add('is-active');
    btn.addEventListener('click', () => openFile(f.abs));
    container.appendChild(btn);
  });
}

function renderWorkspace() {
  if (!state.workspace) return;
  const { name, root, files } = state.workspace;
  els.wsTitle.textContent = name;
  els.wsTitle.title = root;

  const query = state.wsFilter.trim().toLowerCase();
  els.wsList.innerHTML = '';

  if (!files.length) {
    const empty = document.createElement('div');
    empty.className = 'ws-empty';
    empty.textContent = '这个文件夹里没有 Markdown 文档（.md / .markdown / .mdown / .mkd / .mdx）';
    els.wsList.appendChild(empty);
    els.wsMeta.textContent = '0 个文档';
    return;
  }

  const tree = buildWsTree(files);
  renderWsNode(tree, els.wsList, '', 0, query);

  const shown = els.wsList.querySelectorAll('.ws-file').length;
  const parts = [query ? `匹配 ${shown} / ${files.length} 个文档` : `${files.length} 个文档`];
  if (state.workspace.truncated) parts.push('已达 4000 个上限');
  els.wsMeta.textContent = parts.join(' · ');

  if (!shown) {
    const empty = document.createElement('div');
    empty.className = 'ws-empty';
    empty.textContent = '没有匹配的文档';
    els.wsList.appendChild(empty);
  }

  const active = els.wsList.querySelector('.ws-file.is-active');
  if (active) active.scrollIntoView({ block: 'nearest' });
}

/* ================================================================== */
/* 文档渲染                                                           */
/* ================================================================== */

function scheduleRender() {
  clearTimeout(renderTimer);
  const big = state.text.length > 400000;
  renderTimer = setTimeout(() => {
    render();
    updateStatus();
  }, big ? 420 : 150);
}

function render() {
  if (!state.path && !state.text) {
    showWelcome();
    return;
  }

  let rawHtml = '';
  try {
    rawHtml = marked.parse(state.text, { gfm: true, breaks: false });
  } catch (err) {
    rawHtml = `<pre>${escapeHtml(state.text)}</pre>`;
  }

  const clean = DOMPurify.sanitize(rawHtml, {
    USE_PROFILES: { html: true },
    ADD_ATTR: ['target', 'align', 'colspan', 'rowspan', 'start', 'checked', 'disabled', 'type'],
    FORBID_TAGS: ['style', 'script', 'iframe', 'object', 'embed', 'form', 'base', 'link', 'meta']
  });

  els.doc.innerHTML = clean;
  decorateDocument();

  els.welcome.hidden = true;
  els.doc.hidden = false;
  document.body.classList.remove('no-doc');

  buildToc();
  updateScrollSpy();

  if (!els.findbar.hidden && state.findQuery) runFind(state.findQuery, true);
}

/** 给渲染结果补上 id、锚点、代码高亮、复制按钮、表格容器、图片与链接改写 */
function decorateDocument() {
  const used = new Set();

  // 标题 id + 锚点
  els.doc.querySelectorAll('h1,h2,h3,h4,h5,h6').forEach((h) => {
    const title = h.textContent.trim();
    h.dataset.title = title;
    const id = slugify(title, used);
    h.id = id;

    const anchor = document.createElement('a');
    anchor.className = 'heading-anchor';
    anchor.href = `#${id}`;
    anchor.textContent = '#';
    anchor.addEventListener('click', (e) => {
      e.preventDefault();
      scrollToAnchor(id);
    });
    h.prepend(anchor);
  });

  // 图片：相对路径改写为 mdlocal 协议
  els.doc.querySelectorAll('img').forEach((img) => {
    const src = img.getAttribute('src') || '';
    if (!src) return;
    if (/^(https?:|data:|blob:|mdlocal:)/i.test(src)) {
      img.referrerPolicy = 'no-referrer';
      return;
    }
    const abs = joinPath(state.dir, src);
    if (!abs) return;
    img.src = toLocalUrl(abs);
    img.addEventListener('error', () => {
      img.classList.add('img-broken');
      img.alt = img.alt ? `${img.alt}（图片无法加载）` : '图片无法加载';
    }, { once: true });
  });

  // 链接
  els.doc.querySelectorAll('a').forEach((a) => {
    const href = a.getAttribute('href') || '';
    if (href.startsWith('#')) {
      a.addEventListener('click', (e) => {
        e.preventDefault();
        scrollToAnchor(href.slice(1));
      });
      return;
    }
    if (/^(https?:|mailto:)/i.test(href)) {
      a.addEventListener('click', (e) => {
        e.preventDefault();
        window.api.openExternal(href);
      });
      return;
    }
    const target = joinPath(state.dir, href);
    if (!target) return;
    a.title = target;
    a.addEventListener('click', (e) => {
      e.preventDefault();
      if (/\.(md|markdown|mdown|mkd|mdx)$/i.test(target)) openFile(target);
      else window.api.openPath(target);
    });
  });

  // 代码高亮
  els.doc.querySelectorAll('pre code').forEach((code) => {
    const langMatch = /(?:^|\s)language-([\w+#.-]+)/i.exec(code.className || '');
    const lang = langMatch ? langMatch[1].toLowerCase() : '';
    try {
      if (lang && window.hljs.getLanguage(lang)) {
        code.innerHTML = window.hljs.highlight(code.textContent, { language: lang }).value;
        code.classList.add('hljs');
      } else if (!lang && code.textContent.length < 12000) {
        code.innerHTML = window.hljs.highlightAuto(code.textContent).value;
        code.classList.add('hljs');
      } else {
        code.classList.add('hljs');
      }
    } catch {
      code.classList.add('hljs');
    }
    if (lang) {
      const label = document.createElement('span');
      label.className = 'lang-label';
      label.textContent = lang;
      code.parentElement.appendChild(label);
    }
  });

  // 复制按钮
  els.doc.querySelectorAll('pre').forEach((pre) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'copy-btn';
    btn.textContent = '复制';
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const code = pre.querySelector('code');
      try {
        await navigator.clipboard.writeText(code ? code.innerText : pre.innerText);
        btn.textContent = '已复制';
        setTimeout(() => { btn.textContent = '复制'; }, 1200);
      } catch {
        toast('复制失败，请手动选中复制');
      }
    });
    pre.appendChild(btn);
  });

  // 表格横向滚动容器
  els.doc.querySelectorAll('table').forEach((table) => {
    if (table.parentElement && table.parentElement.classList.contains('table-wrap')) return;
    const wrap = document.createElement('div');
    wrap.className = 'table-wrap';
    table.parentNode.insertBefore(wrap, table);
    wrap.appendChild(table);
  });
}

function scrollToAnchor(id) {
  const target = document.getElementById(id);
  if (!target) return;
  const top = target.getBoundingClientRect().top - els.viewer.getBoundingClientRect().top + els.viewer.scrollTop - 16;
  els.viewer.scrollTo({ top, behavior: 'smooth' });
}

/* ================================================================== */
/* 目录                                                               */
/* ================================================================== */

function buildToc() {
  els.tocList.innerHTML = '';
  const headings = [...els.doc.querySelectorAll('h1,h2,h3')];
  if (!headings.length) {
    const empty = document.createElement('div');
    empty.className = 'toc-empty';
    empty.textContent = state.path ? '本文档没有标题' : '—';
    els.tocList.appendChild(empty);
    return;
  }
  headings.forEach((h) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'toc-item';
    btn.dataset.level = h.tagName[1];
    btn.dataset.target = h.id;
    btn.textContent = h.dataset.title || h.textContent;
    btn.title = btn.textContent;
    btn.addEventListener('click', () => scrollToAnchor(h.id));
    els.tocList.appendChild(btn);
  });
}

let spyFrame = null;

function updateScrollSpy() {
  if (spyFrame) return;
  spyFrame = requestAnimationFrame(() => {
    spyFrame = null;
    const items = [...els.tocList.querySelectorAll('.toc-item')];
    if (!items.length) return;
    const viewerTop = els.viewer.getBoundingClientRect().top;
    let activeId = items[0].dataset.target;
    for (const item of items) {
      const h = document.getElementById(item.dataset.target);
      if (!h) continue;
      if (h.getBoundingClientRect().top - viewerTop <= 90) activeId = item.dataset.target;
      else break;
    }
    items.forEach((item) => {
      item.classList.toggle('is-active', item.dataset.target === activeId);
    });
  });
}

/* ================================================================== */
/* 状态栏                                                             */
/* ================================================================== */

function updateStatus() {
  const text = state.text || '';
  const lines = text ? text.split(/\r\n|\r|\n/).length : 0;
  const cjk = (text.match(/[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/g) || []).length;
  const latin = (text.replace(/[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/g, ' ').match(/[A-Za-z0-9_][A-Za-z0-9_'’-]*/g) || []).length;

  els.statusWords.textContent = `${formatNum(cjk + latin)} 字`;
  els.statusLines.textContent = `${formatNum(lines)} 行`;
  els.statusEncoding.textContent = state.encoding || 'UTF-8';
  els.statusPath.textContent = state.path || '未打开文件';
  els.statusPath.title = state.path || '';
  els.statusState.textContent = !state.path ? '就绪' : (isDirty() ? '未保存' : '已保存');
  updateCursorStatus();
}

function updateCursorStatus() {
  const show = state.mode === 'edit' && state.path;
  els.statusCursor.hidden = !show;
  if (!show) return;
  const pos = els.editor.selectionStart || 0;
  const before = state.text.slice(0, pos);
  const line = before.split(/\r\n|\r|\n/).length;
  const col = pos - Math.max(before.lastIndexOf('\n'), before.lastIndexOf('\r')) ;
  els.statusCursor.textContent = `第 ${line} 行，第 ${col} 列`;
}

/* ================================================================== */
/* 标题与最近文件                                                     */
/* ================================================================== */

function updateTitle() {
  const dirty = isDirty();
  const name = state.path ? state.name : '';
  els.fileName.textContent = name || '未打开文件';
  els.fileName.classList.toggle('is-empty', !name);
  els.dirtyDot.hidden = !dirty;
  document.title = name ? `${name}${dirty ? ' •' : ''} — 墨读 Markdown` : '墨读 Markdown';
  window.api.setTitle(name ? `${name}${dirty ? ' •' : ''}` : '');
  window.api.setDirty(dirty);
}

function pushRecent(filePath, name) {
  state.recent = [
    { path: filePath, name, ts: Date.now() },
    ...state.recent.filter((r) => r.path !== filePath)
  ].slice(0, 10);
  window.api.setSettings({ recent: state.recent });
  window.api.syncRecent(state.recent);
  renderRecent();
}

function renderRecent() {
  els.recentList.innerHTML = '';
  const list = state.recent || [];
  els.recentBlock.hidden = list.length === 0;

  list.forEach((item) => {
    const li = document.createElement('li');

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'recent-item';
    btn.title = item.path;

    const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    icon.setAttribute('class', 'ico');
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', '#i-doc');
    icon.appendChild(use);

    const name = document.createElement('span');
    name.className = 'recent-name';
    name.textContent = item.name;

    const dir = document.createElement('span');
    dir.className = 'recent-dir';
    dir.textContent = item.path.replace(/[\\/][^\\/]+$/, '');

    btn.append(icon, name, dir);
    btn.addEventListener('click', () => openFile(item.path));

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'recent-remove';
    remove.title = '从列表中移除';
    const rIcon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    rIcon.setAttribute('class', 'ico');
    const rUse = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    rUse.setAttribute('href', '#i-close');
    rIcon.appendChild(rUse);
    remove.appendChild(rIcon);
    remove.addEventListener('click', (e) => {
      e.stopPropagation();
      state.recent = state.recent.filter((r) => r.path !== item.path);
      window.api.setSettings({ recent: state.recent });
      window.api.syncRecent(state.recent);
      renderRecent();
    });

    li.append(btn, remove);
    els.recentList.appendChild(li);
  });
}

function showWelcome() {
  document.body.classList.add('no-doc');
  els.doc.hidden = true;
  els.welcome.hidden = false;
  els.tocList.innerHTML = '';
  els.statusPath.textContent = '未打开文件';
  els.statusPath.title = '';
  els.statusState.textContent = '就绪';
  els.statusWords.textContent = '0 字';
  els.statusLines.textContent = '0 行';
  els.statusEncoding.textContent = '—';
  els.statusCursor.hidden = true;
  document.title = '墨读 Markdown';
  window.api.setTitle('');
}

/* ================================================================== */
/* 打开 / 保存                                                        */
/* ================================================================== */

async function confirmBeforeLosing() {
  if (!isDirty()) return true;
  const choice = window.api.confirmUnsavedSync(state.name);   // 0 保存 / 1 不保存 / 2 取消
  if (choice === 2) return false;
  if (choice === 1) return true;
  return doSaveSync();
}

async function openDialog() {
  if (!(await confirmBeforeLosing())) return;
  const filePath = await window.api.openDialog();
  if (!filePath) return;
  await loadFile(filePath);
}

async function openFile(filePath) {
  if (!filePath) return;
  if (!(await confirmBeforeLosing())) return;
  await loadFile(filePath);
}

async function loadFile(filePath) {
  const res = await window.api.readFile(filePath);
  if (!res.ok) {
    toast(`打开失败：${res.error}`, 3200);
    return;
  }
  state.path = res.path;
  state.dir = res.dir;
  state.name = res.name;
  state.text = res.content;
  state.savedText = res.content;
  state.bom = !!res.bom;
  state.encoding = res.encoding || 'UTF-8';

  els.editor.value = state.text;
  els.editor.scrollTop = 0;
  els.viewer.scrollTop = 0;

  render();
  updateStatus();
  updateTitle();
  pushRecent(res.path, res.name);
  if (state.workspace) renderWorkspace();
}

async function doSave() {
  if (!state.path) return doSaveAs();
  if (!isDirty()) { toast('没有需要保存的修改'); return true; }
  const res = await window.api.save({ path: state.path, content: state.text, bom: state.bom });
  if (!res.ok) { toast(`保存失败：${res.error}`, 3200); return false; }
  state.savedText = state.text;
  updateTitle();
  updateStatus();
  toast('已保存');
  return true;
}

async function doSaveAs() {
  const res = await window.api.saveAs({
    content: state.text,
    bom: state.bom,
    defaultName: state.name || '未命名.md'
  });
  if (!res.ok) {
    if (!res.canceled) toast(`保存失败：${res.error}`, 3200);
    return false;
  }
  state.path = res.path;
  state.name = res.name;
  state.dir = res.dir;
  state.savedText = state.text;
  updateTitle();
  updateStatus();
  pushRecent(res.path, res.name);
  if (state.workspace) renderWorkspace();
  toast('已保存');
  return true;
}

function doSaveSync() {
  const res = window.api.saveSync({
    path: state.path,
    content: state.text,
    bom: state.bom,
    defaultName: state.name || '未命名.md'
  });
  if (!res || !res.ok) {
    if (res && !res.canceled) toast(`保存失败：${res.error}`, 3200);
    return false;
  }
  state.path = res.path;
  state.name = res.name;
  state.dir = res.dir;
  state.savedText = state.text;
  updateTitle();
  updateStatus();
  return true;
}

/* ================================================================== */
/* 导出                                                               */
/* ================================================================== */

async function buildStandaloneHtml() {
  const [docCss, hljsCss] = await Promise.all([
    window.api.readAsset('doc.css'),
    window.api.readAsset('vendor/hljs-github.min.css')
  ]);

  const clone = els.doc.cloneNode(true);
  clone.querySelectorAll('.copy-btn, .heading-anchor, .lang-label').forEach((n) => n.remove());
  clone.querySelectorAll('.img-broken').forEach((n) => n.classList.remove('img-broken'));
  clone.hidden = false;
  clone.style.setProperty('--doc-size', `${state.fontSize}px`);

  const title = escapeHtml((state.name || '文档').replace(/\.[^.\\/]+$/, ''));

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>${docCss}</style>
<style>${hljsCss}</style>
</head>
<body class="export-body">
<article class="markdown-body">${clone.innerHTML}</article>
</body>
</html>`;
}

async function exportHtml() {
  if (!state.path) { toast('请先打开一个文档'); return; }
  const html = await buildStandaloneHtml();
  const res = await window.api.exportHtml({ html, title: state.name });
  if (res.ok) toast('已导出 HTML 文件');
  else if (!res.canceled) toast(`导出失败：${res.error}`, 3200);
}

async function exportPdf() {
  if (!state.path) { toast('请先打开一个文档'); return; }
  const html = await buildStandaloneHtml();
  toast('正在生成 PDF…', 1600);
  const res = await window.api.exportPdf({ html, title: state.name });
  if (res.ok) toast('已导出 PDF 文件');
  else if (!res.canceled) toast(`导出失败：${res.error}`, 3200);
}

/* ================================================================== */
/* 查找                                                               */
/* ================================================================== */

function collectRanges(root, query) {
  const ranges = [];
  if (!root || !query) return ranges;
  const needle = query.toLowerCase();

  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
      const parent = node.parentElement;
      if (!parent) return NodeFilter.FILTER_REJECT;
      if (parent.closest('script, style, noscript')) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    }
  });

  let node;
  while ((node = walker.nextNode())) {
    const haystack = node.nodeValue.toLowerCase();
    let from = 0;
    while (true) {
      const idx = haystack.indexOf(needle, from);
      if (idx === -1) break;
      const range = document.createRange();
      range.setStart(node, idx);
      range.setEnd(node, idx + needle.length);
      ranges.push(range);
      from = idx + Math.max(1, needle.length);
      if (ranges.length > 3000) return ranges;
    }
  }
  return ranges;
}

function clearFindHighlights() {
  if (!window.CSS || !CSS.highlights) return;
  CSS.highlights.delete('find-match');
  CSS.highlights.delete('find-current');
}

function runFind(query, keepIndex = false) {
  state.findQuery = query;
  clearFindHighlights();

  if (!window.CSS || !CSS.highlights) {
    els.findCount.textContent = '不支持';
    return;
  }
  if (!query) {
    state.matches = [];
    state.matchIndex = -1;
    els.findCount.textContent = '0/0';
    return;
  }

  const ranges = collectRanges(els.doc, query);
  state.matches = ranges;

  if (!ranges.length) {
    state.matchIndex = -1;
    els.findCount.textContent = '0/0';
    return;
  }

  CSS.highlights.set('find-match', new Highlight(...ranges));
  if (!keepIndex || state.matchIndex < 0 || state.matchIndex >= ranges.length) state.matchIndex = 0;
  focusMatch();
}

function focusMatch() {
  if (state.matchIndex < 0 || !state.matches.length) return;
  const range = state.matches[state.matchIndex];
  CSS.highlights.set('find-current', new Highlight(range));
  els.findCount.textContent = `${state.matchIndex + 1}/${state.matches.length}`;

  const rect = range.getBoundingClientRect();
  const viewerRect = els.viewer.getBoundingClientRect();
  if (rect.top < viewerRect.top + 60 || rect.bottom > viewerRect.bottom - 40) {
    els.viewer.scrollTop += rect.top - viewerRect.top - viewerRect.height / 2.6;
  }
}

function stepMatch(delta) {
  if (!state.matches.length) return;
  state.matchIndex = (state.matchIndex + delta + state.matches.length) % state.matches.length;
  focusMatch();
}

function openFind() {
  if (!state.path) return;
  els.findbar.hidden = false;
  els.findInput.focus();
  els.findInput.select();
  if (state.findQuery) runFind(state.findQuery, true);
}

function closeFind() {
  els.findbar.hidden = true;
  state.findQuery = '';
  clearFindHighlights();
  state.matches = [];
  state.matchIndex = -1;
  els.viewer.focus();
}

/* ================================================================== */
/* 平台差异：macOS 把 Ctrl 显示成 ⌘                                     */
/* ================================================================== */

function applyPlatformHints() {
  if (!IS_MAC) return;
  document.querySelectorAll('.key-hints kbd').forEach((kbd) => {
    if (kbd.textContent === 'Ctrl') kbd.textContent = '⌘';
  });
}

/* ================================================================== */
/* 对话框与菜单动作                                                   */
/* ================================================================== */

async function showShortcuts() {
  const info = await window.api.info();
  const K = info.platform === 'darwin' ? '⌘' : 'Ctrl';
  const detail = [
    `打开文件\t\t${K} + O`,
    `打开文件夹\t\t${K} + Shift + O`,
    `显示 / 隐藏工作区\t${K} + Shift + B`,
    `保存\t\t\t${K} + S`,
    `另存为\t\t${K} + Shift + S`,
    `切换阅读 / 编辑\t${K} + E`,
    `显示 / 隐藏目录\t${K} + B`,
    `查找\t\t\t${K} + F`,
    `放大 / 缩小字号\t${K} + = / ${K} + -`,
    `重置字号\t\t${K} + 0`,
    '全屏\t\t\tF11',
    '',
    '阅读区按住 Ctrl（macOS 为 ⌘）滚动滚轮或触控板缩放，也可调整字号。'
  ].join('\n');
  window.api.infoBox('快捷键一览', `${info.name} 常用快捷键`, detail);
}

async function showAbout() {
  const info = await window.api.info();
  const detail = [
    `版本：${info.version}`,
    `运行环境：Electron ${info.electron} · Chromium ${info.chrome}`,
    '',
    '一个专注于「打开就能舒服地读」的 Markdown 工具：',
    '支持 GFM 表格、任务列表、代码高亮、目录导航，',
    '可编辑保存，也能一键导出 HTML 与 PDF。',
    '',
    `配置目录：${info.userData}`
  ].join('\n');
  window.api.infoBox('关于墨读 Markdown', '墨读 Markdown', detail);
}

function handleMenuAction(action) {
  switch (action) {
    case 'open': openDialog(); break;
    case 'openFolder': openFolderDialog(); break;
    case 'closeWorkspace': closeWorkspace(); break;
    case 'toggleWs': toggleWorkspace(); break;
    case 'save': doSave(); break;
    case 'saveAs': doSaveAs(); break;
    case 'toggleMode': toggleMode(); break;
    case 'toggleToc': toggleToc(); break;
    case 'theme:system': setTheme('system'); break;
    case 'theme:light': setTheme('light'); break;
    case 'theme:dark': setTheme('dark'); break;
    case 'zoomIn': adjustFont(1); break;
    case 'zoomOut': adjustFont(-1); break;
    case 'zoomReset': resetFont(); break;
    case 'find': openFind(); break;
    case 'exportHtml': exportHtml(); break;
    case 'exportPdf': exportPdf(); break;
    case 'revealInFolder':
      if (state.path) window.api.showInFolder(state.path);
      else toast('请先打开一个文档');
      break;
    case 'shortcuts': showShortcuts(); break;
    case 'about': showAbout(); break;
    case 'reload': location.reload(); break;
    default: break;
  }
}

/* ================================================================== */
/* 事件绑定                                                           */
/* ================================================================== */

function bindEvents() {
  els.btnOpen.addEventListener('click', openDialog);
  els.btnOpenFolder.addEventListener('click', openFolderDialog);
  els.welcomeOpen.addEventListener('click', openDialog);
  els.welcomeOpenFolder.addEventListener('click', openFolderDialog);

  // 工作区
  els.btnWsToggle.addEventListener('click', toggleWorkspace);
  els.btnWsRefresh.addEventListener('click', () => refreshWorkspace(false));
  els.btnWsClose.addEventListener('click', closeWorkspace);
  els.btnWsOther.addEventListener('click', openFolderDialog);
  els.wsFilter.addEventListener('input', debounce(() => {
    state.wsFilter = els.wsFilter.value;
    renderWorkspace();
  }, 120));
  els.wsFilter.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { els.wsFilter.value = ''; state.wsFilter = ''; renderWorkspace(); els.wsFilter.blur(); }
  });
  window.api.onWorkspaceChanged(() => refreshWorkspace(true));

  els.modeSwitch.addEventListener('click', (e) => {
    const btn = e.target.closest('.seg-btn');
    if (!btn) return;
    setMode(btn.dataset.mode);
  });

  els.btnToc.addEventListener('click', toggleToc);
  els.btnTheme.addEventListener('click', cycleTheme);
  els.btnZoomIn.addEventListener('click', () => adjustFont(1));
  els.btnZoomOut.addEventListener('click', () => adjustFont(-1));

  // 导出下拉
  els.btnExport.addEventListener('click', (e) => {
    e.stopPropagation();
    els.exportMenu.hidden = !els.exportMenu.hidden;
  });
  els.exportMenu.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-export]');
    if (!btn) return;
    els.exportMenu.hidden = true;
    if (btn.dataset.export === 'html') exportHtml();
    if (btn.dataset.export === 'pdf') exportPdf();
    if (btn.dataset.export === 'reveal') {
      if (state.path) window.api.showInFolder(state.path);
      else toast('请先打开一个文档');
    }
  });
  document.addEventListener('click', () => { els.exportMenu.hidden = true; });

  // 编辑器
  els.editor.addEventListener('input', () => {
    state.text = els.editor.value;
    updateTitle();
    updateStatus();
    scheduleRender();
  });

  els.editor.addEventListener('keydown', (e) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      const start = els.editor.selectionStart;
      const end = els.editor.selectionEnd;
      const value = els.editor.value;
      els.editor.value = `${value.slice(0, start)}  ${value.slice(end)}`;
      els.editor.selectionStart = els.editor.selectionEnd = start + 2;
      els.editor.dispatchEvent(new Event('input'));
    }
  });

  ['click', 'keyup', 'input', 'select'].forEach((evt) => {
    els.editor.addEventListener(evt, updateCursorStatus);
  });

  // 滚动：目录高亮
  els.viewer.addEventListener('scroll', updateScrollSpy, { passive: true });

  // Ctrl + 滚轮缩放
  els.viewer.addEventListener('wheel', (e) => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    adjustFont(e.deltaY < 0 ? 1 : -1);
  }, { passive: false });

  els.editor.addEventListener('wheel', (e) => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    adjustFont(e.deltaY < 0 ? 1 : -1);
  }, { passive: false });

  // 状态栏路径点击 → 在文件夹中显示
  els.statusPath.addEventListener('click', () => {
    if (state.path) window.api.showInFolder(state.path);
  });

  // 最近文件
  els.clearRecent.addEventListener('click', () => {
    state.recent = [];
    window.api.setSettings({ recent: [] });
    window.api.syncRecent([]);
    renderRecent();
  });

  // 查找条
  els.findInput.addEventListener('input', debounce(() => runFind(els.findInput.value.trim()), 120));
  els.findInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); stepMatch(e.shiftKey ? -1 : 1); }
    if (e.key === 'Escape') { e.preventDefault(); closeFind(); }
  });
  els.findPrev.addEventListener('click', () => stepMatch(-1));
  els.findNext.addEventListener('click', () => stepMatch(1));
  els.findClose.addEventListener('click', closeFind);

  // 全局快捷键（菜单之外的补充，输入框内不拦截）
  document.addEventListener('keydown', (e) => {
    const inField = ['INPUT', 'TEXTAREA'].includes(document.activeElement && document.activeElement.tagName);

    if (e.key === 'Escape') {
      if (!els.findbar.hidden) { closeFind(); return; }
      if (!els.exportMenu.hidden) { els.exportMenu.hidden = true; return; }
    }

    const ctrl = e.ctrlKey || e.metaKey;
    if (!ctrl) return;

    if (e.key.toLowerCase() === 'f' && !inField) { e.preventDefault(); openFind(); }
    if (e.key.toLowerCase() === 's') { e.preventDefault(); doSave(); }
    if (e.key.toLowerCase() === 'e') { e.preventDefault(); toggleMode(); }
    if (e.key.toLowerCase() === 'b' && !e.shiftKey) { e.preventDefault(); toggleToc(); }
    if (e.key === '=' || e.key === '+') { e.preventDefault(); adjustFont(1); }
    if (e.key === '-') { e.preventDefault(); adjustFont(-1); }
    if (e.key === '0') { e.preventDefault(); resetFont(); }
  });

  // 拖拽打开
  let dragDepth = 0;
  const mask = document.createElement('div');
  mask.id = 'dropMask';
  mask.textContent = '松开以打开 Markdown 文件或文件夹';
  document.body.appendChild(mask);

  window.addEventListener('dragenter', (e) => {
    if (![...(e.dataTransfer?.types || [])].includes('Files')) return;
    dragDepth++;
    mask.classList.add('show');
  });

  window.addEventListener('dragover', (e) => {
    if (![...(e.dataTransfer?.types || [])].includes('Files')) return;
    e.preventDefault();
  });

  window.addEventListener('dragleave', () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) mask.classList.remove('show');
  });

  window.addEventListener('drop', async (e) => {
    e.preventDefault();
    dragDepth = 0;
    mask.classList.remove('show');
    const file = e.dataTransfer?.files?.[0];
    if (!file) return;
    const filePath = window.api.getPathForFile(file);
    if (!filePath) { toast('无法获取文件路径，请使用「打开」按钮'); return; }

    // 拖进来的是文件夹 → 作为工作区；是文件 → 直接打开
    const kind = await window.api.pathKind(filePath);
    if (kind === 'dir') {
      await useWorkspace(filePath, true);
      toast(`已把「${filePath.split(/[\\/]/).pop()}」设为工作区`);
      return;
    }
    openFile(filePath);
  });

  // 系统主题变化
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  if (mq.addEventListener) mq.addEventListener('change', () => { if (state.theme === 'system') applyTheme(); });

  // 渲染进程被主进程关窗时调用
  window.__beforeClose = async () => {
    if (!isDirty()) return true;
    const choice = window.api.confirmUnsavedSync(state.name);
    if (choice === 2) return false;
    if (choice === 1) return true;
    return doSaveSync();
  };

  // 菜单 & 外部打开
  window.api.onMenuAction(handleMenuAction);
  window.api.onOpenFile((p) => openFile(p));
}

/* ================================================================== */
/* 启动                                                               */
/* ================================================================== */

(async function init() {
  try {
    const settings = await window.api.getSettings();
    state.theme = settings.theme || 'system';
    state.fontSize = Number(settings.fontSize) || 16;
    state.showToc = settings.showToc !== false;
    state.showWs = settings.showWs !== false;
    state.recent = Array.isArray(settings.recent) ? settings.recent : [];
    state.mode = settings.mode === 'edit' ? 'edit' : 'read';

    try {
      const info = await window.api.info();
      IS_MAC = info.platform === 'darwin';
    } catch { /* 取不到就按 Windows 文案 */ }
    applyPlatformHints();

    applyTheme();
    applyFontSize();
    applyTocVisibility();
    setMode(state.mode, false);
    renderRecent();
    window.api.syncRecent(state.recent);
    bindEvents();
    applyWsVisibility();

    // 启动时若带着文件参数（双击 .md 打开），在这里兜底取一次
    const pending = await window.api.takePendingFile();
    if (pending) await openFile(pending);
    else showWelcome();

    // 恢复上次的工作区（扫描失败则清掉记录）
    if (settings.workspace) {
      const ok = await useWorkspace(settings.workspace, false);
      if (ok) window.api.watchWorkspace(settings.workspace);
      else window.api.setSettings({ workspace: null });
    }

    // 告知主进程：监听器已就绪，之后可直接推送打开事件
    window.api.markReady();
  } catch (err) {
    console.error('初始化失败', err);
  }
})();