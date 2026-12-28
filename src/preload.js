'use strict';

/**
 * preload —— 只向页面暴露必要的、参数受控的能力
 */

const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('api', {
  /* 文件 */
  openDialog: () => ipcRenderer.invoke('dialog:open'),
  openFolderDialog: () => ipcRenderer.invoke('dialog:open-folder'),
  scanWorkspace: (root) => ipcRenderer.invoke('workspace:scan', root),
  watchWorkspace: (root) => ipcRenderer.send('workspace:watch', root),
  revealWorkspace: (root) => ipcRenderer.invoke('shell:open-path', root),
  pathKind: (target) => ipcRenderer.invoke('path:kind', target),
  readFile: (filePath) => ipcRenderer.invoke('file:read', filePath),
  save: (payload) => ipcRenderer.invoke('file:save', payload),
  saveSync: (payload) => ipcRenderer.sendSync('file:save-sync', payload),
  saveAs: (payload) => ipcRenderer.invoke('file:save-as', payload),

  /* 交互确认 */
  confirmUnsavedSync: (name) => ipcRenderer.sendSync('dialog:confirm-unsaved-sync', name),

  /* 设置 */
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (patch) => ipcRenderer.invoke('settings:set', patch),
  syncRecent: (list) => ipcRenderer.send('recent:update', list),

  /* 导出 */
  exportHtml: (payload) => ipcRenderer.invoke('export:html', payload),
  exportPdf: (payload) => ipcRenderer.invoke('export:pdf', payload),
  getDocCss: () => ipcRenderer.invoke('asset:doc-css'),
  readAsset: (rel) => ipcRenderer.invoke('asset:read', rel),
  infoBox: (title, message, detail) => ipcRenderer.invoke('dialog:info', { title, message, detail }),

  /* 系统 */
  openExternal: (url) => ipcRenderer.invoke('shell:open-external', url),
  openPath: (p) => ipcRenderer.invoke('shell:open-path', p),
  showInFolder: (p) => ipcRenderer.invoke('shell:show-item', p),
  info: () => ipcRenderer.invoke('app:info'),
  takePendingFile: () => ipcRenderer.invoke('app:take-pending'),
  markReady: () => ipcRenderer.send('app:renderer-ready'),

  /* 窗口标题 / 脏标记 */
  setTitle: (title) => ipcRenderer.send('window:title', title),
  setDirty: (dirty) => ipcRenderer.send('window:dirty', dirty),

  /* 拖拽文件取真实路径 */
  getPathForFile: (file) => {
    try { return webUtils.getPathForFile(file); } catch { return ''; }
  },

  /* 事件订阅 */
  onOpenFile: (cb) => ipcRenderer.on('file:open-external', (_e, p) => cb(p)),
  onMenuAction: (cb) => ipcRenderer.on('menu:action', (_e, action) => cb(action)),
  onWorkspaceChanged: (cb) => ipcRenderer.on('workspace:changed', () => cb())
});