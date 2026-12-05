# JSON Pro - 跨平台高性能大文件 JSON 查看与多维分析套件

![Platform](https://img.shields.io/badge/Platform-macOS%20%7C%20Windows%20%7C%20Linux%20%7C%20Web-blue?style=flat-square)
![React 18 & TypeScript](https://img.shields.io/badge/Stack-React%2018%20%7C%20TypeScript%20%7C%20Electron%20%7C%20Vite-61DAFB?style=flat-square)
![License](https://img.shields.io/badge/License-MIT-green?style=flat-square)

**JSON Pro** 是一款现代化、极速响应的跨平台桌面级 JSON/JSONL 查看与多维分析套件（支持 macOS、Windows、Linux 及 Web 浏览器）。针对开发人员在日常处理 **10MB ~ 1GB+ 大型 JSON 文件、日志埋点、嵌套接口响应以及大模型 JSON Lines 数据** 时常见的卡顿、内存暴涨、编辑不便与排错低效问题进行了底层多线程异步、虚拟化与开发体验深度优化。

---

## ✨ 核心特性

### 1. 🚀 专为大文件设计的极速性能引擎
- **Web Worker 异步解析与查询**：后台线程执行流式解析、统计分析、JSONPath 查询与 Schema 代码推导，主线程始终保持 60fps 丝滑流畅。
- **1GB+ 磁盘按需范围模式**：文件大于 250MB 后不再全量载入内存；Electron 主进程 / 浏览器 File API 按字节范围按需扫描树节点与分页表格。
- **大文件流式磁盘搜索 & 字节偏移预览**：支持 4MB 分块流式全文/正则检索，并支持按字节偏移 / 百分比任意翻页预览 1GB+ 源码片段。
- **虚拟化按需渲染 (Virtual Scrolling)**：基于 `@tanstack/react-virtual` 树形/表格虚拟滚动，超长数组（>500 项）自动分块展示。
- **智能 JSON Lines (JSONL) 自动识别**：不仅根据 `.jsonl`/`.ndjson` 扩展名识别，还能自动探测粘贴或无后缀日志中的 JSONL 格式，并支持底部状态栏一键切换 JSON / JSONL 解析模式。

### 2. 🌲 四大多维专业视图
- **Tree View (树形视图 + 节点检查器)**：
  - 类型徽章、层级一键展开（L1 / L2 / L3 / 智能全展开 / 全折叠）以及任意节点的 **子树展开/折叠**。
  - **完整键盘导航**（`↑`/`↓`/`←`/`→`/`Enter`/`Space`/`Cmd+C`）。
  - **右侧节点详情检查器 (Node Inspector)**：查看超长字符串完整值，自动识别 **内嵌 JSON 字符串**（一键解析并在新标签页打开）、**JWT Token 解码**、**Unix/ISO 时间戳转本地时间**、**URL 外链**与 **颜色色块预览**。
  - 悬浮 & 右键菜单：复制格式化/压缩/含键名 JSON、复制 Value/Key/JSONPath/JS 访问路径、以此路径为根过滤、**右键任意数组节点直接在表格视图中打开**。
  - 底部稳定面包屑导航，点击即可精确定位节点。
- **Table View (多维表格视图)**：
  - **递归发现嵌套数组**（自动识别如 `$.data.items` 等常见接口返回结构）。
  - **真分页浏览**：支持 200 ~ 5,000 行/页切换，不再静默截断超长数组；支持导出全量数组数据。
  - **嵌套对象列扁平化 (`扁平化列`)**：将 `device.os`、`geo.city` 等嵌套对象自动展开为独立可排序、可过滤、可导出的表格列。
  - 3 态智能排序（升序 / 降序 / 还原）、列搜索与批量显隐、全单元格悬浮复制、行详情抽屉（支持在新标签页打开该行），导出 CSV 自动遵循当前可见列并附带 UTF-8 BOM（Excel 打开中文不乱码）。
- **Raw View (离线内置 Monaco 代码编辑器)**：
  - **100% 离线本地打包 Monaco Editor & JSON Worker**，无需外网 CDN，离线秒开。
  - 支持缩进配置（2 空格 / 4 空格 / Tab）、压缩、**递归键名排序 (A→Z / Z→A)**、**宽松 JSON 智能修复**（去注释/去尾逗号/修单引号与无引号键/转 Python 字面量/解包转义 JSON）、转义/还原、一键折叠/展开与自动换行切换。
  - 实时语法校验徽章（点击直接跳转错误行/列）、**直接保存 (`Cmd+S`) / 另存为 (`Cmd+Shift+S`)** 以及立即同步视图。
- **Stats & Schema (结构分析与代码生成)**：
  - 统计文件大小、节点总数、**独立键名数与总出现次数**、最大嵌套深度（支持点击跳转最深路径）与解析耗时。
  - 数据类型占比分布、可点击顶层字段、**结构热点路径 (Hotspots)** 与 **字段完整度画像表 (Field Profile)**。
  - **内置代码与 Schema 生成器**：一键推导并复制/导出 **TypeScript Interface**、**JSON Schema (Draft-07)** 与 **Go Struct**。

### 3. 🔍 高级检索、JSONPath 与便捷导入
- **关键词检索**：防抖异步搜索，支持区分大小写 (`Aa`)、正则 (`.*`)、Key/Val 范围过滤以及 **「仅匹配」分支过滤模式**（隐藏无关节点）。
- **JSONPath 引擎**：基于当前文档动态生成智能预设、自动保存历史查询记录；过滤生效时顶部常驻醒目过滤条，且与 **表格视图自动联动**。
- **极速导入体验**：支持 **一键粘贴剪贴板 JSON (`Cmd+Shift+V`)**、**从远程 URL 加载**、**多文件同时打开/拖拽**（带拖放遮罩提示）、**最近打开文件历史** 以及报错横幅一键智能修复。

---

## ⌨️ 常用快捷键

| 快捷键 | 功能说明 |
| :--- | :--- |
| `Cmd/Ctrl + O` | 打开本地 JSON / JSONL 文件（支持多选） |
| `Cmd/Ctrl + Shift + V` | 一键从剪贴板粘贴并解析 JSON |
| `Cmd/Ctrl + T` | 新建空白标签页 |
| `Cmd/Ctrl + S` | 保存当前文档（编辑后写回磁盘） |
| `Cmd/Ctrl + Shift + S` | 另存为文件 |
| `Cmd/Ctrl + E` | 打开导出弹窗 (JSON / Minified / CSV / JSONL) |
| `Cmd/Ctrl + W` | 关闭当前标签页（亦支持鼠标中键关闭与标签右键菜单） |
| `Cmd/Ctrl + F` | 聚焦搜索栏（代码视图下调用 Monaco 内置查找） |
| `Cmd/Ctrl + 1~4` | 切换 🌲 树形 / 📊 表格 / 📝 代码 / 📈 统计与 Schema 视图 |
| `Cmd/Ctrl + /` | 打开 / 关闭快捷键指南弹窗 |
| `↑ / ↓ / ← / → / Space` | 树形视图键盘导航与开关右侧节点检查器 |

---

## 🛠️ 安装与运行指南

### 1. 本地开发调试
```bash
npm run dev
```

### 2. 编译生产代码
```bash
npm run build
```

### 3. 打包原生桌面安装包 (.dmg / .exe / .AppImage)
```bash
npm run app:build
```
打包产物将输出至 `release/` 目录下。
