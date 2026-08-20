import { app, BrowserWindow, ipcMain, dialog, shell, Menu } from 'electron'
import path from 'path'
import fs from 'fs'
import { promises as fsPromises } from 'fs'
import { fileURLToPath } from 'url'
import { inspectJsonRange, LargeJsonRangeReader, readJsonRows } from '../src/services/largeJsonScanner'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

process.env.DIST = path.join(__dirname, '../dist')
process.env.VITE_PUBLIC = app.isPackaged ? process.env.DIST : path.join(process.env.DIST, '../public')

// Set application name
app.name = 'JSON Pro'

let win: BrowserWindow | null = null
const preload = fs.existsSync(path.join(__dirname, 'preload.cjs'))
  ? path.join(__dirname, 'preload.cjs')
  : path.join(__dirname, 'preload.js')
const url = process.env.VITE_DEV_SERVER_URL

// State: whether renderer has finished mounting and is ready to receive IPC events
let isRendererReady = false
let pendingOpenFiles: string[] = []
const bootstrapGlobals = globalThis as typeof globalThis & {
  __JSON_PRO_PENDING_OPEN_FILES?: string[]
  __JSON_PRO_MAIN_LOADED?: boolean
}

function isSupportedDataFile(filePath: string): boolean {
  if (!filePath || typeof filePath !== 'string') return false
  const lower = filePath.toLowerCase()
  return (
    lower.endsWith('.json') ||
    lower.endsWith('.jsonl') ||
    lower.endsWith('.ndjson') ||
    lower.endsWith('.geojson') ||
    lower.endsWith('.txt')
  )
}

function extractFilesFromArgv(argv: string[]): string[] {
  const files: string[] = []
  for (const arg of argv.slice(1)) {
    if (!arg.startsWith('-') && !arg.startsWith('--') && isSupportedDataFile(arg) && fs.existsSync(arg)) {
      files.push(path.resolve(arg))
    }
  }
  return files
}

// Check initial startup arguments (Windows/Linux)
const startupFiles = extractFilesFromArgv(process.argv)
if (startupFiles.length > 0) {
  pendingOpenFiles.push(...startupFiles)
}

if (bootstrapGlobals.__JSON_PRO_PENDING_OPEN_FILES?.length) {
  pendingOpenFiles.push(...bootstrapGlobals.__JSON_PRO_PENDING_OPEN_FILES)
  bootstrapGlobals.__JSON_PRO_PENDING_OPEN_FILES.length = 0
}
bootstrapGlobals.__JSON_PRO_MAIN_LOADED = true

// Single instance lock for Windows/Linux
const gotTheLock = app.requestSingleInstanceLock()
if (!gotTheLock) {
  app.quit()
} else {
  app.on('second-instance', (_event, argv) => {
    if (win) {
      if (win.isMinimized()) win.restore()
      win.show()
      win.focus()

      const newFiles = extractFilesFromArgv(argv)
      for (const file of newFiles) {
        if (isRendererReady && win.webContents && !win.isDestroyed()) {
          win.webContents.send('app:open-file', file)
        } else {
          pendingOpenFiles.push(file)
        }
      }
    }
  })
}

function sendToActiveWindow(channel: string, ...args: any[]) {
  const windows = BrowserWindow.getAllWindows()
  if (windows.length === 0 && win && !win.isDestroyed()) {
    if (win.isMinimized()) win.restore()
    win.show()
    win.focus()
    win.webContents.send(channel, ...args)
    return
  }
  for (const targetWin of windows) {
    if (targetWin && targetWin.webContents && !targetWin.isDestroyed()) {
      if (targetWin.isMinimized()) targetWin.restore()
      targetWin.show()
      targetWin.focus()
      targetWin.webContents.send(channel, ...args)
    }
  }
}

function createApplicationMenu() {
  const isMac = process.platform === 'darwin'

  const macAppMenu: Electron.MenuItemConstructorOptions = {
    label: 'JSON Pro',
    submenu: [
      {
        label: '关于 JSON Pro',
        click: () => {
          sendToActiveWindow('app:open-about')
        }
      },
      { type: 'separator' },
      { role: 'services', label: '服务' },
      { type: 'separator' },
      { role: 'hide', label: '隐藏 JSON Pro' },
      { role: 'hideOthers', label: '隐藏其他' },
      { role: 'unhide', label: '显示全部' },
      { type: 'separator' },
      { role: 'quit', label: '退出 JSON Pro' }
    ]
  }

  const fileMenu: Electron.MenuItemConstructorOptions = {
    label: '文件',
    submenu: [
      {
        label: '新建标签页',
        accelerator: 'CmdOrCtrl+T',
        click: () => sendToActiveWindow('app:new-tab')
      },
      {
        label: '打开文件...',
        accelerator: 'CmdOrCtrl+O',
        click: async () => {
          const res = await handleOpenFile()
          if (!res.canceled && res.filePaths.length > 0) {
            sendToActiveWindow('app:open-file', res.filePaths[0])
          }
        }
      },
      {
        label: '导出数据...',
        accelerator: 'CmdOrCtrl+E',
        click: () => sendToActiveWindow('app:export')
      },
      { type: 'separator' },
      {
        label: '载入测试大文件样本...',
        click: () => sendToActiveWindow('app:sample-data')
      },
      { type: 'separator' },
      isMac ? { role: 'close', label: '关闭窗口' } : { role: 'quit', label: '退出' }
    ]
  }

  const editMenu: Electron.MenuItemConstructorOptions = {
    label: '编辑',
    submenu: [
      { role: 'undo', label: '撤销' },
      { role: 'redo', label: '重做' },
      { type: 'separator' },
      { role: 'cut', label: '剪切' },
      { role: 'copy', label: '复制' },
      { role: 'paste', label: '粘贴' },
      { role: 'selectAll', label: '全选' }
    ]
  }

  const viewMenu: Electron.MenuItemConstructorOptions = {
    label: '视图',
    submenu: [
      {
        label: '树形视图 (Tree)',
        accelerator: 'CmdOrCtrl+1',
        click: () => sendToActiveWindow('app:switch-view', 'tree')
      },
      {
        label: '表格视图 (Table)',
        accelerator: 'CmdOrCtrl+2',
        click: () => sendToActiveWindow('app:switch-view', 'table')
      },
      {
        label: '源码视图 (Raw)',
        accelerator: 'CmdOrCtrl+3',
        click: () => sendToActiveWindow('app:switch-view', 'editor')
      },
      {
        label: '指标分析 (Stats)',
        accelerator: 'CmdOrCtrl+4',
        click: () => sendToActiveWindow('app:switch-view', 'stats')
      },
      {
        label: '差异比对 (Diff)',
        accelerator: 'CmdOrCtrl+5',
        click: () => sendToActiveWindow('app:switch-view', 'diff')
      },
      { type: 'separator' },
      {
        label: '开启/退出双屏分屏',
        accelerator: 'CmdOrCtrl+\\',
        click: () => sendToActiveWindow('app:toggle-split')
      },
      { type: 'separator' },
      { role: 'reload', label: '刷新' },
      { role: 'toggleDevTools', label: '切换开发者工具' },
      { type: 'separator' },
      { role: 'resetZoom', label: '实际大小' },
      { role: 'zoomIn', label: '放大' },
      { role: 'zoomOut', label: '缩小' },
      { type: 'separator' },
      { role: 'togglefullscreen', label: '全屏切换' }
    ]
  }

  const windowMenu: Electron.MenuItemConstructorOptions = {
    label: '窗口',
    submenu: [
      { role: 'minimize', label: '最小化' },
      { role: 'zoom', label: '缩放' },
      { type: 'separator' },
      { role: 'front', label: '前置全部窗口' }
    ]
  }

  const helpMenu: Electron.MenuItemConstructorOptions = {
    label: '帮助',
    submenu: [
      {
        label: '关于 JSON Pro',
        click: () => sendToActiveWindow('app:open-about')
      },
      {
        label: '访问 GitHub 开源主页',
        click: () => shell.openExternal('https://github.com/945967063/json-pro')
      }
    ]
  }

  const template: Electron.MenuItemConstructorOptions[] = isMac
    ? [macAppMenu, fileMenu, editMenu, viewMenu, windowMenu, helpMenu]
    : [fileMenu, editMenu, viewMenu, windowMenu, helpMenu]

  const menu = Menu.buildFromTemplate(template)
  Menu.setApplicationMenu(menu)
}

function createWindow() {
  const isMac = process.platform === 'darwin'
  const iconPath = path.join(process.env.VITE_PUBLIC || '', 'icon.png')

  win = new BrowserWindow({
    width: 1300,
    height: 860,
    minWidth: 900,
    minHeight: 600,
    title: 'JSON Pro - 高性能大文件 JSON 查看器与分析工具',
    titleBarStyle: isMac ? 'hiddenInset' : 'default',
    trafficLightPosition: isMac ? { x: 16, y: 16 } : undefined,
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    transparent: false,
    backgroundColor: '#18181b',
    vibrancy: isMac ? 'under-window' : undefined,
    visualEffectState: isMac ? 'active' : undefined,
    webPreferences: {
      preload,
      nodeIntegration: false,
      contextIsolation: true,
      webSecurity: true,
    },
  })

  createApplicationMenu()

  if (url) {
    win.loadURL(url)
  } else {
    win.loadFile(path.join(process.env.DIST || '', 'index.html'))
  }

  win.on('closed', () => {
    win = null
    isRendererReady = false
  })
}

// IPC Handlers
async function handleOpenFile() {
  const targetWin = BrowserWindow.getFocusedWindow() || win
  if (!targetWin) return { canceled: true, filePaths: [] }
  return dialog.showOpenDialog(targetWin, {
    title: '选择 JSON / JSONL 文件',
    properties: ['openFile'],
    filters: [
      { name: 'JSON 数据文件', extensions: ['json', 'jsonl', 'txt', 'geojson', 'ndjson'] },
      { name: '所有文件', extensions: ['*'] }
    ]
  })
}

ipcMain.handle('dialog:openFile', handleOpenFile)

ipcMain.handle('dialog:saveFile', async (_, defaultName = 'export.json') => {
  const targetWin = BrowserWindow.getFocusedWindow() || win
  if (!targetWin) return { canceled: true }
  const result = await dialog.showSaveDialog(targetWin, {
    title: '保存 JSON 文件',
    defaultPath: defaultName,
    filters: [
      { name: 'JSON 文件', extensions: ['json'] },
      { name: 'CSV 电子表格', extensions: ['csv'] },
      { name: 'JSONL 数据文件', extensions: ['jsonl'] },
      { name: '所有文件', extensions: ['*'] }
    ]
  })
  return { canceled: result.canceled, filePath: result.filePath }
})

ipcMain.handle('file:read', async (_, filePath: string) => {
  try {
    if (typeof filePath !== 'string' || filePath.length === 0) {
      return { success: false, error: '文件路径无效' }
    }
    const stats = await fsPromises.stat(filePath)
    const content = await fsPromises.readFile(filePath, 'utf-8')
    return { success: true, content, size: stats.size }
  } catch (err: any) {
    return { success: false, error: err?.message || '读取文件失败' }
  }
})

ipcMain.handle('file:readChunk', async (_, filePath: string, start: number, length: number) => {
  if (
    typeof filePath !== 'string' ||
    !Number.isSafeInteger(start) ||
    start < 0 ||
    !Number.isSafeInteger(length) ||
    length <= 0 ||
    length > 64 * 1024 * 1024
  ) {
    return { success: false, error: '文件分块参数无效' }
  }

  let fd: fsPromises.FileHandle | undefined
  try {
    const buffer = Buffer.alloc(length)
    fd = await fsPromises.open(filePath, 'r')
    const { bytesRead } = await fd.read(buffer, 0, length, start)
    return { success: true, data: buffer.slice(0, bytesRead).toString('utf-8') }
  } catch (err: any) {
    return { success: false, error: err?.message || '读取数据块失败' }
  } finally {
    await fd?.close().catch(() => {})
  }
})

async function withRangeReader<T>(
  filePath: string,
  callback: (reader: LargeJsonRangeReader) => Promise<T>
): Promise<T> {
  const stats = await fsPromises.stat(filePath)
  let fd: fsPromises.FileHandle | undefined
  try {
    fd = await fsPromises.open(filePath, 'r')
    const reader: LargeJsonRangeReader = {
      size: stats.size,
      read: async (start, length) => {
        const buffer = Buffer.alloc(length)
        const { bytesRead } = await fd!.read(buffer, 0, length, start)
        return new Uint8Array(buffer.subarray(0, bytesRead))
      },
    }
    return await callback(reader)
  } finally {
    await fd?.close().catch(() => {})
  }
}

function validateJsonRangeArgs(
  filePath: string,
  start: number,
  end: number,
  offset: number,
  limit: number
): string | null {
  if (typeof filePath !== 'string' || filePath.length === 0) return '文件路径无效'
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end <= start) {
    return 'JSON 范围参数无效'
  }
  if (!Number.isSafeInteger(offset) || offset < 0) return 'JSON 分页偏移无效'
  if (!Number.isSafeInteger(limit) || limit <= 0 || limit > 500) return 'JSON 分页大小无效'
  return null
}

ipcMain.handle(
  'file:inspectJsonNode',
  async (
    _,
    filePath: string,
    start: number,
    end: number,
    offset = 0,
    limit = 200,
    isJsonL = false,
    rootPath = '$',
    rootKey: string | number = 'root'
  ) => {
    const validationError = validateJsonRangeArgs(filePath, start, end, offset, limit)
    if (validationError) return { success: false, error: validationError }
    try {
      const data = await withRangeReader(filePath, (reader) => {
        if (end > reader.size) throw new Error('JSON 范围超出文件边界')
        return inspectJsonRange(reader, { start, end, offset, limit, isJsonL, rootPath, rootKey })
      })
      return { success: true, data }
    } catch (err: any) {
      return { success: false, error: err?.message || '扫描 JSON 结构失败' }
    }
  }
)

ipcMain.handle(
  'file:readJsonRows',
  async (
    _,
    filePath: string,
    start: number,
    end: number,
    offset = 0,
    limit = 200,
    isJsonL = false,
    rootPath = '$',
    rootKey: string | number = 'root'
  ) => {
    const validationError = validateJsonRangeArgs(filePath, start, end, offset, limit)
    if (validationError) return { success: false, error: validationError }
    try {
      const data = await withRangeReader(filePath, (reader) => {
        if (end > reader.size) throw new Error('JSON 范围超出文件边界')
        return readJsonRows(reader, { start, end, offset, limit, isJsonL, rootPath, rootKey })
      })
      return { success: true, data }
    } catch (err: any) {
      return { success: false, error: err?.message || '读取 JSON 表格数据失败' }
    }
  }
)

ipcMain.handle('file:save', async (_, filePath: string, content: string) => {
  try {
    if (typeof filePath !== 'string' || filePath.length === 0 || typeof content !== 'string') {
      return { success: false, error: '保存参数无效' }
    }
    await fsPromises.writeFile(filePath, content, 'utf-8')
    return { success: true }
  } catch (err: any) {
    return { success: false, error: err?.message || '保存文件失败' }
  }
})

ipcMain.handle('file:copy', async (_, sourcePath: string, targetPath: string) => {
  try {
    if (
      typeof sourcePath !== 'string' ||
      sourcePath.length === 0 ||
      typeof targetPath !== 'string' ||
      targetPath.length === 0
    ) {
      return { success: false, error: '复制文件参数无效' }
    }
    await fsPromises.copyFile(sourcePath, targetPath)
    return { success: true }
  } catch (err: any) {
    return { success: false, error: err?.message || '复制文件失败' }
  }
})

ipcMain.handle('file:stats', async (_, filePath: string) => {
  try {
    const stats = await fsPromises.stat(filePath)
    return { size: stats.size, mtime: stats.mtimeMs }
  } catch {
    return null
  }
})

ipcMain.handle('shell:showItemInFolder', async (_, filePath: string) => {
  shell.showItemInFolder(filePath)
})

// Window Controls
ipcMain.handle('window:minimize', () => {
  const targetWin = BrowserWindow.getFocusedWindow() || win
  targetWin?.minimize()
})

ipcMain.handle('window:maximize', () => {
  const targetWin = BrowserWindow.getFocusedWindow() || win
  if (!targetWin) return
  if (targetWin.isMaximized()) {
    targetWin.unmaximize()
  } else {
    targetWin.maximize()
  }
})

ipcMain.handle('window:close', () => {
  const targetWin = BrowserWindow.getFocusedWindow() || win
  targetWin?.close()
})

// System Info
ipcMain.handle('app:get-system-info', () => ({
  platform: process.platform,
  arch: process.arch,
  nodeVersion: process.versions.node,
  electronVersion: process.versions.electron,
  chromeVersion: process.versions.chrome,
  v8Version: process.versions.v8,
}))

// Handshake protocol: called when React is mounted and ready
ipcMain.handle('app:renderer-ready', () => {
  isRendererReady = true
  const filesToOpen = [...pendingOpenFiles]
  pendingOpenFiles = []
  return filesToOpen
})

app.whenReady().then(createWindow)

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow()
  }
})

// Handle opening files directly from macOS Finder (Open with... or double click)
app.on('open-file', (event, filePath) => {
  event.preventDefault()
  if (!isSupportedDataFile(filePath)) return
  if (isRendererReady && win && win.webContents && !win.isDestroyed()) {
    win.webContents.send('app:open-file', filePath)
  } else {
    pendingOpenFiles.push(filePath)
  }
})
