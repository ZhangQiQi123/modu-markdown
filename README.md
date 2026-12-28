# 墨读 Markdown

![release](https://img.shields.io/github/v/release/ZhangQiQi123/modu-markdown?style=flat-square)
![license](https://img.shields.io/github/license/ZhangQiQi123/modu-markdown?style=flat-square)
![platform](https://img.shields.io/badge/platform-Windows%20%7C%20macOS-blue?style=flat-square)

**双击 `.md` 就能舒服地读的桌面 Markdown 阅读器** — 轻量、离线、Windows 与 macOS 双平台。

A lightweight, offline Markdown reader & editor for Windows and macOS. Built with Electron, no framework, no network.

`Windows 10/11 (x64)` · `macOS 11+ (Apple Silicon / Intel)` · `MIT` · `Electron 45`

![工作区 + 阅读模式](docs/images/workspace-reading.png)

## 下载

到 [**Releases**](https://github.com/ZhangQiQi123/modu-markdown/releases) 页面取对应文件，不需要注册账号：

| 平台 | 文件 | 安装方式 |
| --- | --- | --- |
| Windows 10 / 11（x64） | `墨读Markdown-Setup-x.x.x-x64.exe`（同页有 `.zip` 备用） | 双击安装，自动创建快捷方式并关联 `.md`，可正常卸载 |
| macOS 11+（Apple 芯片 M1~M4） | `墨读Markdown-x.x.x-arm64.zip` | 解压后把 `.app` 拖进「应用程序」 |
| macOS 11+（Intel） | `墨读Markdown-x.x.x-x64.zip` | 同上 |

> 安装包未购买代码签名证书：Windows 首次运行可能出现 SmartScreen「未知发布者」，
> 点「更多信息 → 仍要运行」；macOS 首次打开需右键「打开」或在「隐私与安全性」里点「仍要打开」。
> 详细步骤见 [使用教程](docs/使用教程.md)。

## 功能

- **工作区**：`Ctrl+Shift+O` 打开一个文件夹，左栏按目录树列出其中**全部 Markdown 文档**（只收 `.md / .markdown / .mdown / .mkd / .mdx`，自动跳过 `node_modules`、`.git` 等目录），点一下就切换文档；支持文件名筛选、刷新、折叠、当前文档高亮，文件夹里增删文件时列表自动更新
- **GFM 渲染**：标题、表格、任务列表、删除线、自动链接、代码块高亮（highlight.js 全语言）
- **阅读 + 编辑**：`Ctrl+E` 切到左右分栏编辑、实时预览，`Ctrl+S` 保存、另存为、Tab 缩进
- **目录导航**：自动从 h1–h3 生成侧边目录，滚动时高亮当前章节，点击跳转
- **主题与字号**：浅色 / 深色 / 跟随系统；`Ctrl+=`、`Ctrl+-`、`Ctrl+0`，或 `Ctrl+滚轮` 缩放
- **查找**：`Ctrl+F` 文档内查找，`Enter` / `Shift+Enter` 上下跳转，命中项高亮
- **导出**：HTML（样式与本地图片全部内联成单文件，可直接发人）、PDF（A4 打印版式）
- **打开方式**：关联 `.md / .markdown / .mdown / .mkd / .mdx`，支持拖拽、最近打开、命令行/双击打开
- **细节**：相对路径图片自动解析、GB18030 编码兜底、外部链接走系统浏览器、窗口尺寸与偏好记忆、未保存提醒
- **隐私**：全部本地处理，不联网、不上传、无统计

![工作区 + 编辑模式](docs/images/workspace-editing.png)

## 快捷键

macOS 下 `Ctrl` 换成 `⌘`（界面上也会自动显示成 ⌘）。

| 操作 | Windows | macOS |
| --- | --- | --- |
| 打开文件 | `Ctrl + O` | `⌘ + O` |
| 打开文件夹（工作区） | `Ctrl + Shift + O` | `⌘ + Shift + O` |
| 显示 / 隐藏工作区 | `Ctrl + Shift + B` | `⌘ + Shift + B` |
| 保存 / 另存为 | `Ctrl + S` / `Ctrl + Shift + S` | `⌘ + S` / `⌘ + Shift + S` |
| 切换阅读 / 编辑 | `Ctrl + E` | `⌘ + E` |
| 显示 / 隐藏目录 | `Ctrl + B` | `⌘ + B` |
| 查找 | `Ctrl + F` | `⌘ + F` |
| 放大 / 缩小 / 重置字号 | `Ctrl + =` / `Ctrl + -` / `Ctrl + 0` | `⌘ + =` / `⌘ + -` / `⌘ + 0` |
| 关闭窗口 / 全屏 | — / `F11` | `⌘ + W` / `F11` |

## 卸载

- **Windows**：`设置 → 应用 → 已安装的应用 → 墨读 Markdown → 卸载`，或运行安装目录下的 `Uninstall MoDuMarkdown.exe`。卸载时会询问是否一并删除配置（`%APPDATA%\墨读 Markdown`）。
- **macOS**：把 `墨读 Markdown.app` 拖进废纸篓；配置在 `~/Library/Application Support/墨读 Markdown`。

## 从源码运行

环境：Node.js 20+。

```bash
npm install          # 依赖；国内可用仓库自带的 .npmrc 镜像
npm start            # 开发运行
npm run dist         # 打 Windows 安装包（输出到 dist/）
npm run dist:mac     # 打 macOS .app（macOS 上运行，输出 dist/mac*）
npm run dist:mac:dmg # 打 macOS .app + dmg（需在 macOS 上，dmg 依赖系统 hdiutil）
```

- 在 **Windows** 上 `npm run dist` 直接可用；在 **Linux** 上交叉构建 Windows 包时，electron-builder 生成卸载器需要 `wine`（本仓库构建时用纯 JS 卸载器路径绕过，见下文「构建备注」）。
- 图标：`node make-icon.js`（`build/icon.svg` → png / ico）、`node make-icns.js`（`build/icon-1024.png` → `build/icon.icns`）。
- 推 `v*` 标签（如 `v1.2.0`）会触发 GitHub Actions 自动构建两平台产物并附到 Release，见 [.github/workflows/build.yml](https://github.com/ZhangQiQi123/modu-markdown/blob/main/.github/workflows/build.yml)。

## 项目结构

```
modu-markdown/
├── src/
│   ├── main.js          # 主进程：窗口、菜单、文件读写、文件夹扫描、导出、mdlocal 图片协议、设置
│   ├── preload.js       # 受控的 IPC 桥
│   ├── index.html       # 界面骨架
│   ├── app.css          # 应用外壳样式（工具栏 / 目录 / 状态栏 / 主题变量）
│   ├── doc.css          # Markdown 排版样式（同时内联进导出的 HTML / PDF）
│   ├── renderer.js      # 渲染、工作区文件树、目录、编辑保存、查找、导出、最近文件
│   ├── assets/icon.png  # 窗口图标
│   └── vendor/          # marked、DOMPurify、highlight.js 浏览器版及其主题
├── build/               # 打包资源：icon.ico（Win）/ icon.icns（mac）/ license.txt / installer.nsh
├── docs/                # 使用教程与截图
├── 示例工作区/          # 四篇示例文档，可直接当工作区试功能
├── test/                # 示例文档与无头截图脚本（仅开发用）
└── package.json         # 依赖与 electron-builder 配置
```

设计要点：

- 渲染在渲染进程完成，文件系统、对话框、导出都在主进程，中间只经过 `preload.js` 暴露的白名单方法（`contextIsolation: true`、`nodeIntegration: false`）。
- 文档里的相对路径图片通过自定义协议 `mdlocal://local/?p=<绝对路径>` 读取，导出时再由主进程内联成 data URL。
- 页面带 CSP，渲染结果再经 DOMPurify 过滤，文档里写的 `<script>` 不会执行。
- 工作区扫描在主进程做：递归遍历（最大 12 层、上限 4000 个文件），只按扩展名收集 Markdown，跳过隐藏目录与依赖目录；用 `fs.watch(recursive)` 监听变化（Windows 全支持，其他平台不支持时自动退回手动刷新）。

### 构建备注

- **Linux 上交叉构建 Windows 包**：`app-builder-lib` 只在 macOS Catalina 上走纯 JS 卸载器逻辑，Linux 上会去找 `wine`。本仓库构建时临时改了这一行判断（升级 electron-builder 后会被覆盖，Windows 上构建不需要）：

  ```js
  // node_modules/app-builder-lib/out/targets/nsis/NsisTarget.js
  if ((0, macosVersion_1.isMacOsCatalina)() || process.platform === 'linux') { ... }
  ```

- **macOS 应用未做公证**：CI 中用 `codesign --force --deep --sign -` 做 ad-hoc 签名后 `zip` 打包（保留符号链接），Apple 芯片上可正常启动，但首次打开仍需用户手动放行。
- **vendor 打包**：`src/vendor/highlight.min.js` 由 esbuild 生成 —— `npx esbuild --bundle --format=iife --minify` 打包 `import hljs from 'highlight.js'; window.hljs = hljs;`。

## 已知限制

- Windows 未做代码签名，SmartScreen 会提示「未知发布者」；macOS 未做苹果公证（需付费开发者账号），首次打开需手动放行。
- Windows 仅支持 10 / 11 x64（Electron 45 不再支持 Win7/8）；macOS 支持 11 及以上。
- 公式（MathJax/KaTeX）、Mermaid 图表暂未内置，会按纯文本显示。
- 工作区只展示 Markdown 文档，不展示其他类型文件；不含 Markdown 的子目录不会出现在树上。

## 参与

- 遇到问题或有建议，欢迎开 [Issue](https://github.com/ZhangQiQi123/modu-markdown/issues)，附上系统版本、文件类型和复现步骤。
- 提 PR 前请先开 Issue 对齐方向；代码风格跟现有文件保持一致（无框架、原生 DOM、中文注释）。
- 示例文档在 `示例工作区/`，改了渲染逻辑请顺手跑一遍。

## License

[MIT](LICENSE)。第三方组件（Electron、Marked、highlight.js、DOMPurify 等）遵循其各自许可。

> （注：部分内容由豆包 AI 生成）