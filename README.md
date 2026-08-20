# JSON Pro - 跨平台高性能大文件 JSON 查看与多维分析套件

![Platform](https://img.shields.io/badge/Platform-macOS%20%7C%20Windows%20%7C%20Linux%20%7C%20Web-blue?style=flat-square)
![React 18 & TypeScript](https://img.shields.io/badge/Stack-React%2018%20%7C%20TypeScript%20%7C%20Electron%20%7C%20Vite-61DAFB?style=flat-square)
![License](https://img.shields.io/badge/License-MIT-green?style=flat-square)

**JSON Pro** 是一款现代化、极速响应的跨平台桌面级 JSON/JSONL 查看与多维分析套件（支持 macOS、Windows、Linux 及 Web 浏览器）。针对开发人员在日常处理 **10MB ~ 1GB+ 大型 JSON 文件、日志埋点以及大模型 JSON Lines 数据** 时常见的卡顿、内存暴涨和渲染崩溃问题进行了底层多线程异步与虚拟化深度优化。

---

## ✨ 核心特性

### 1. 🚀 专为大文件设计的极速性能引擎
- **Web Worker 异步分块解析**：后台线程执行流式解析与 AST 索引构建，主线程始终保持 60fps 丝滑流畅。
- **1GB+ 磁盘范围模式**：文件大于 250MB 后不再调用 `readFile` / `JSON.parse` 全量载入；Electron 主进程按字节范围扫描，树节点和表格页按需读取。
- **虚拟化按需渲染 (Virtual Scrolling)**：基于 `@tanstack/react-virtual` 树形/表格虚拟滚动，即便包含数十万级节点也仅渲染可视区域 DOM。
- **巨型数组智能分页 (Array Chunking)**：超长数组（超过 500 项）自动以 `[0 ... 499]`, `[500 ... 999]` 分块展示，杜绝 DOM 爆炸。
- **JSON Lines (JSONL) 支持**：完美兼容大数据日志与大模型数据格式。

> 大文件模式优先保证打开、树形展开、表格分页、源码预览和原始文件复制的内存边界；全文 JSONPath、全量 Diff、Monaco 全文编辑以及格式化/压缩导出不会对 1GB+ 文件创建完整 AST。

### 2. 🌲 五大多维专业视图 & 🪟 左右双栏分屏
- **Split View (双屏协同模式)**：
  - 点击顶部栏 **双屏对比 (Columns2)** 或使用快捷键 `Cmd + \` 开启左右双栏分屏。
  - 左右窗口可自由独立选择不同的 JSON 标签页与不同的视图（如左边树形，右边表格/代码）。
  - 支持鼠标拖拽中间分割线调节左右占比，双击分割线一键恢复 1:1 等分。
- **Tree View (树形视图)**：
  - 类型徽章（`string`, `number`, `bool`, `null`, `object{N}`, `array[N]`, `chunk`）。
  - 层级一键展开（L1 / L2 / L3 / 全展开 / 全折叠）。
  - 悬浮快捷复制：复制 Value、复制 Key、复制 JSONPath、以当前节点为根过滤。
  - 底部交互式面包屑导航，可快速回溯与定位。
- **Table View (表格视图)**：
  - 自动识别对象数组并提炼表头。
  - 支持列升序/降序排列、列显隐配置、关键字表格过滤与一键导出 CSV。
- **Raw View (源码视图)**：
  - 嵌入 Monaco Editor，支持 JSON 代码高亮、折叠、智能格式化 (Format) 与压缩 (Minify)。
- **Stats & Schema (结构与指标分析)**：
  - 统计文件大小、节点总数、独立键数量、最大嵌套深度与 Worker 解析耗时。
  - 数据类型占比彩色可视化分布图与顶层字段清单。
- **Diff View (双向差异对比)**：
  - 支持与任意打开的标签页或外部粘贴内容进行对比，高亮标注新增 (`+`)、删除 (`-`)、修改 (`~`) 节点。

### 3. 🔍 高级检索与实时 JSONPath 查询
- **JSONPath 引擎**：支持即时运行 `$.store.book[*].author` 或 `$..[?(@.price > 100)]`，毫秒级提取并刷新视图。
- **全局搜索**：支持大小写敏感 (Aa)、正则表达式 (.*)、仅匹配 Key、仅匹配 Value、快捷上/下一个匹配跳转。

### 4. 🍎 精致的原生 macOS 质感 & 🎨 强调色调色盘
- 适配 macOS 深色/明亮/跟随系统三档主题。
- 提供 7 款设计师强调色（极光紫蓝、霓虹魅紫、赛博青碧、翡翠雅绿、日落玫瑰、暖阳琥珀、经典蓝）。
- 支持将 `.json` / `.jsonl` 文件直接拖拽进窗口打开。
- 完整的多标签页 (Tabs) 切换管理。
- 内置测试数据生成器（提供 10KB、1MB、10MB、30MB+ 及 JSONL 样本，一键压测）。

---

## ⌨️ 常用快捷键

| 快捷键 | 功能说明 |
| :--- | :--- |
| `Cmd + O` | 打开本地 JSON / JSONL 文件 |
| `Cmd + W` | 关闭当前标签页 |
| `Cmd + \` | 切换左右双栏分屏模式 (Split View) |
| `Cmd + 1` | 切换至 🌲 树形视图 (Tree View) |
| `Cmd + 2` | 切换至 📊 表格视图 (Table View) |
| `Cmd + 3` | 切换至 📝 源码视图 (Raw View) |
| `Cmd + 4` | 切换至 📈 统计指标 (Stats View) |
| `Cmd + 5` | 切换至 ⚖️ 差异对比 (Diff View) |
| `Cmd + F` | 聚焦搜索栏 |

---

## 🛠️ 安装与运行指南

### 1. 本地开发调试
```bash
# 启动桌面开发环境 (带热重载与 Electron 原生窗口)
npm run dev
```

### 2. 编译生产代码
```bash
npm run build
```

### 3. 打包 macOS 原生安装包 (.dmg / .app)
```bash
npm run app:build
```
打包产物将输出至 `release/` 目录下。

---

## 📂 项目结构

```
.
├── electron/
│   ├── main.ts              # Electron 主进程 (macOS 原生窗体、菜单、IPC 流式文件读取)
│   └── preload.ts           # Preload 桥接安全通信 API
├── src/
│   ├── components/
│   │   ├── Header/          # 顶部标签页、macOS 窗体按钮与视图切换
│   │   ├── SearchBar/       # 搜索过滤与 JSONPath 查询工具栏
│   │   ├── TreeView/        # 虚拟化 JSON 树形渲染器
│   │   ├── TableView/       # 虚拟化表格视图与列管理
│   │   ├── EditorView/      # Monaco Editor 源码视图
│   │   ├── StatsView/       # 数据特征统计与结构分析
│   │   ├── DiffView/        # JSON 双向差异对比
│   │   ├── Modals/          # 样本数据生成器与导出弹窗
│   │   └── Common/          # 类型徽章等通用组件
│   ├── workers/
│   │   ├── jsonParser.worker.ts   # 后台分块解析与虚拟节点生成 Worker
│   │   └── jsonPath.worker.ts     # JSONPath 查询计算 Worker
│   ├── services/            # 文件读写、CSV导出、数据生成、差异计算
│   │   ├── largeJsonScanner.ts # 跨 Electron / Web 的字节范围 JSON 扫描器
│   │   └── largeJsonService.ts # 大文件源、分页读取与安全导出
│   ├── types/               # TypeScript 类型定义
│   ├── App.tsx              # 应用状态主入口
│   ├── main.tsx             # React 渲染入口
│   └── index.css            # 样式与 macOS 滚动条
├── electron-builder.json    # macOS 安装包打包配置
├── vite.config.ts           # Vite + Electron 构建配置
└── package.json
```
