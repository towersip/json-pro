# JSON Pro - Rust + Tauri v2 跨平台高性能大文件 JSON 查看与分析套件

![Platform](https://img.shields.io/badge/Platform-macOS%20%7C%20Windows-blue?style=flat-square)
![Stack](https://img.shields.io/badge/Stack-Rust%20%7C%20Tauri%20v2%20%7C%20React%2018%20%7C%20TypeScript-orange?style=flat-square)
![License](https://img.shields.io/badge/License-MIT-green?style=flat-square)

**JSON Pro** 是一款使用 **Rust + Tauri v2** 重构的原生级跨平台桌面应用（重点支持 **macOS Apple Silicon / Intel** 与 **Windows x64 / ARM64**）。相比旧版 Electron 架构，安装包体积大幅缩小、内存占用显著降低、冷启动瞬时响应，并将 **250MB ~ 1GB+ 超大 JSON/JSONL 磁盘流式扫描与正则检索** 下沉至原生 Rust 引擎执行，同时内置 **GitHub Releases 版本检测与签名校验自动更新**。

---

## ✨ 核心特性

### 1. 🦀 Rust 原生桌面核心与 1GB+ 流式引擎
- **原生 Rust 大文件流式扫描器 (`src-tauri/src/large_json.rs`)**：文件大于 250MB 后自动启用磁盘按需范围模式，采用 4MB 滑动字节窗口与后台线程池扫描树节点、分页表格，不将整个文件载入内存。
- **Rust 流式磁盘全文 / 正则搜索**：原生 `regex` 引擎 4MB 分块零拷贝扫描 1GB+ 文件，精确追踪 UTF-8 字节偏移与行号，支持按偏移量/百分比跳转预览源码。
- **免 CORS 原生远程加载**：`从 URL 加载` 通过 Rust `reqwest` 客户端发起请求，彻底摆脱浏览器跨域限制。
- **原生系统集成**：支持 macOS/Windows 文件关联（双击 `.json` / `.jsonl` / `.ndjson` / `.geojson` 直接打开）、单实例窗口前置唤起、原生 OS 拖放保留真实磁盘路径、原生中文化系统菜单与剪贴板。

### 2. 🔄 GitHub Releases 版本检测与自动更新
- **启动静默检测 + 手动检查**：应用启动 3 秒后自动检测 GitHub Releases 最新版本（可在更新弹窗中关闭或「跳过此版本」），亦可随时通过顶部菜单栏 `检查更新...`、底栏状态栏或 `关于` 弹窗触发。
- **双模式更新引擎 (`src-tauri/src/updater.rs`)**：
  - **签名自动更新模式（主链路）**：接入官方 `tauri-plugin-updater`，拉取 `https://github.com/towersip/json-pro/releases/latest/download/latest.json`，完成 Ed25519 数字签名校验、实时进度条下载、原地安装并一键重启生效。
  - **零配置应用内直连更新模式（免手动下载安装包）**：即使未配置 Ed25519 签名密钥，Rust 核心也会直接从 `github.com/towersip/json-pro/releases/download/` 流式下载当前平台更新包（macOS 优先下载轻量 `.app.tar.gz`，兼容 `.dmg`；Windows 下载静默更新包），自动校验 `.sha256` 完整性、实时展示进度条，在 macOS 上原地原子替换 `.app`（失败自动回滚）并在 Windows 上退出后静默原地升级并自动重启。

### 3. 🌲 四大多维专业视图与开发提效工具
- **Tree View（虚拟树 + 节点检查器）**：60fps 虚拟滚动、超长数组自动分块、完整键盘导航（`↑/↓/←/→/Space/Cmd+C`）、右侧节点详情检查器自动识别内嵌 JSON、JWT 解码、时间戳转本地时间、颜色色块与 URL 外链。
- **Table View（多维分页表格）**：递归发现嵌套数组、嵌套对象列扁平化、200~5,000 行真分页、3 态排序、行详情抽屉及带 UTF-8 BOM 的 CSV 导出。
- **Raw View（100% 离线 Monaco 代码编辑器）**：内置本地 Monaco Worker 无需外网 CDN、宽松 JSON 智能修复、递归键名排序、格式化/压缩/转义及直接保存回磁盘。
- **Stats & Schema**：结构热点路径、字段完整度画像，一键生成 **TypeScript Interface / JSON Schema (Draft-07) / Go Struct**。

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
| `Cmd/Ctrl + 1~4` | 切换 树形 / 表格 / 代码 / 统计与 Schema 视图 |
| `Cmd/Ctrl + /` | 打开 / 关闭快捷键指南弹窗 |

---

## 📦 下载与安装说明

前往 [GitHub Releases](https://github.com/towersip/json-pro/releases) 下载对应平台安装包：

- **macOS (Apple Silicon M1/M2/M3/M4)**：下载 `*_aarch64.dmg`，双击挂载并将 `JSON Pro.app` 拖入「应用程序 (`/Applications`)」文件夹。
- **macOS (Intel)**：下载 `*_x64.dmg`，双击挂载并拖入「应用程序」文件夹。
- **Windows (x64 / ARM64)**：下载 `*-setup.exe` 并运行安装。

### macOS 首次打开提示「“JSON Pro.app”已损坏，无法打开」？

由于开源版本暂未经过 Apple 付费开发者公证（Notarization），通过浏览器下载的安装包会被 macOS 自动打上隔离标记（`com.apple.quarantine`）。将应用拖入 `/Applications` 后，在「终端 (Terminal)」执行一次以下命令即可正常打开：

```bash
xattr -cr "/Applications/JSON Pro.app"
```

> 仅首次从浏览器下载 `.dmg` 安装时需要执行一次；之后使用应用内「检查更新 → 立即应用内更新」会自动下载、清除隔离属性并原地重启生效，无需再次执行。

---

## 🛠️ 本地开发与打包指南

### 环境依赖
- **Node.js** `>= 20`
- **Rust** `>= 1.80`（推荐通过 [rustup](https://rustup.rs/) 安装最新 stable）
- **macOS**：Xcode Command Line Tools (`xcode-select --install`)
- **Windows**：Visual Studio C++ Build Tools + WebView2（Windows 10/11 默认内置）

### 常用命令

```bash
# 安装前端依赖
npm install

# 启动桌面应用开发调试模式（热重载 Vite + Rust Tauri）
npm run app:dev

# 仅运行 Rust 单元测试 / 编译检查
npm run rust:test
npm run rust:check

# 打包当前系统安装包（输出在 src-tauri/target/release/bundle/）
npm run app:build

# 指定打包 macOS (.dmg + .app) 或 Windows (NSIS .exe)
npm run app:mac
npm run app:win
```

---

## 🚀 GitHub 自动打包与自动更新发布指南

项目已内置 `.github/workflows/release.yml`，推送 `v*` 标签即可在 GitHub Actions 上自动并行构建 **macOS (Apple Silicon + Intel)** 与 **Windows (x64)** 安装包，生成签名文件与 `latest.json` 并原子发布到 GitHub Releases。

### 第一步：生成自动更新签名密钥（仅首次配置）

```bash
npx tauri signer generate -w ~/.tauri/json-pro.key
```

执行后会生成私钥文件 `~/.tauri/json-pro.key` 和公钥 `~/.tauri/json-pro.key.pub`：
1. **配置公钥（任选其一）**：
   - 方式 A：将公钥内容填入 `src-tauri/tauri.conf.json` 中的 `plugins.updater.pubkey` 字段；
   - 方式 B：在 GitHub 仓库 `Settings -> Secrets and variables -> Actions -> Variables` 中新增变量 `TAURI_UPDATER_PUBKEY`。
2. **配置私钥 Secret**：
   - 在 GitHub 仓库 `Settings -> Secrets and variables -> Actions -> Secrets` 中新增：
     - `TAURI_SIGNING_PRIVATE_KEY`：`~/.tauri/json-pro.key` 文件的完整内容
     - `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`：生成密钥时设置的密码（若未设密码可留空）

> 注意：请勿将私钥文件提交到 Git 仓库（`.gitignore` 已自动排除 `*.key`）。即使暂未配置私钥，推送标签仍可自动打包并上传 `.dmg` 与 `-setup.exe`，桌面端会通过 GitHub Releases API 兜底检测到新版本并引导下载。

### 第二步：同步版本号并推送标签发布

```bash
# 1. 一键同步更新 package.json / src-tauri/Cargo.toml / src-tauri/tauri.conf.json 版本号
npm run release:bump -- 1.0.1

# 2. 提交并推送 Git 标签，自动触发 GitHub Actions 跨平台构建与发布
git add package.json src-tauri/Cargo.toml src-tauri/tauri.conf.json
git commit -m "chore(release): v1.0.1"
git tag v1.0.1
git push origin main --tags
```

GitHub Actions 会在 macOS Apple Silicon、macOS Intel 与 Windows x64 全部构建上传完成后自动发布正式 Release，已安装的客户端即可检测到 `v1.0.1` 并完成应用内自动更新。
