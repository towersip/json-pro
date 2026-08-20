import { app, BrowserWindow, ipcMain, dialog, shell, Menu } from 'electron'
import path from 'path'
import fs from 'fs'
import { promises as fsPromises } from 'fs'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

process.env.DIST = path.join(__dirname, '../dist')
process.env.VITE_PUBLIC = app.isPackaged ? process.env.DIST : path.join(process.env.DIST, '../public')

let win: BrowserWindow | null = null
const preload = path.join(__dirname, 'preload.js')
const url = process.env.VITE_DEV_SERVER_URL

function createWindow() {
  win = new BrowserWindow({
    width: 1300,
    height: 860,
    minWidth: 900,
    minHeight: 600,
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    trafficLightPosition: { x: 16, y: 16 },
    transparent: false,
    backgroundColor: '#18181b',
    vibrancy: 'under-window',
    visualEffectState: 'active',
    webPreferences: {
      preload,
      nodeIntegration: false,
      contextIsolation: true,
      webSecurity: true,
    },
  })

  // Set macOS application menu
  if (process.platform === 'darwin') {
    const template: Electron.MenuItemConstructorOptions[] = [
      {
        label: 'MacJSON Pro',
        submenu: [
          {
            label: '关于 MacJSON Pro',
            click: () => win?.webContents.send('app:open-about')
          },
          { type: 'separator' },
          { role: 'services', label: '服务' },
          { type: 'separator' },
          { role: 'hide', label: '隐藏 MacJSON Pro' },
          { role: 'hideOthers', label: '隐藏其他' },
          { role: 'unhide', label: '显示全部' },
          { type: 'separator' },
          { role: 'quit', label: '退出 MacJSON Pro' }
        ]
      },
      {
        label: '文件',
        submenu: [
          {
            label: '新建标签页',
            accelerator: 'CmdOrCtrl+T',
            click: () => win?.webContents.send('app:new-tab')
          },
          {
            label: '打开文件...',
            accelerator: 'CmdOrCtrl+O',
            click: async () => {
              const res = await handleOpenFile()
              if (!res.canceled && res.filePaths.length > 0 && win) {
                win.webContents.send('app:open-file', res.filePaths[0])
              }
            }
          },
          {
            label: '导出数据...',
            accelerator: 'CmdOrCtrl+E',
            click: () => win?.webContents.send('app:export')
          },
          { type: 'separator' },
          {
            label: '载入测试大文件样本...',
            click: () => win?.webContents.send('app:sample-data')
          },
          { type: 'separator' },
          { role: 'close', label: '关闭窗口' }
        ]
      },
      {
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
      },
      {
        label: '视图',
        submenu: [
          {
            label: '树形视图 (Tree)',
            accelerator: 'CmdOrCtrl+1',
            click: () => win?.webContents.send('app:switch-view', 'tree')
          },
          {
            label: '表格视图 (Table)',
            accelerator: 'CmdOrCtrl+2',
            click: () => win?.webContents.send('app:switch-view', 'table')
          },
          {
            label: '源码视图 (Raw)',
            accelerator: 'CmdOrCtrl+3',
            click: () => win?.webContents.send('app:switch-view', 'editor')
          },
          {
            label: '指标分析 (Stats)',
            accelerator: 'CmdOrCtrl+4',
            click: () => win?.webContents.send('app:switch-view', 'stats')
          },
          {
            label: '差异比对 (Diff)',
            accelerator: 'CmdOrCtrl+5',
            click: () => win?.webContents.send('app:switch-view', 'diff')
          },
          { type: 'separator' },
          {
            label: '开启/退出双屏分屏',
            accelerator: 'CmdOrCtrl+\\',
            click: () => win?.webContents.send('app:toggle-split')
          },
          { type: 'separator' },
          { role: 'reload', label: '刷新' },
          { role: 'toggleDevTools', label: '开发者工具' },
          { type: 'separator' },
          { role: 'resetZoom', label: '实际大小' },
          { role: 'zoomIn', label: '放大' },
          { role: 'zoomOut', label: '缩小' },
          { type: 'separator' },
          { role: 'togglefullscreen', label: '全屏切换' }
        ]
      },
      {
        label: '窗口',
        submenu: [
          { role: 'minimize', label: '最小化' },
          { role: 'zoom', label: '缩放' },
          { type: 'separator' },
          { role: 'front', label: '前置全部窗口' }
        ]
      }
    ]
    const menu = Menu.buildFromTemplate(template)
    Menu.setApplicationMenu(menu)
  }

  if (url) {
    win.loadURL(url)
  } else {
    win.loadFile(path.join(process.env.DIST || '', 'index.html'))
  }

  win.on('closed', () => {
    win = null
  })
}

// IPC Handlers
async function handleOpenFile() {
  if (!win) return { canceled: true, filePaths: [] }
  return dialog.showOpenDialog(win, {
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
  if (!win) return { canceled: true }
  const result = await dialog.showSaveDialog(win, {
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
    const stats = await fsPromises.stat(filePath)
    // Read file in UTF-8
    const content = await fsPromises.readFile(filePath, 'utf-8')
    return { success: true, content, size: stats.size }
  } catch (err: any) {
    return { success: false, error: err?.message || '读取文件失败' }
  }
})

ipcMain.handle('file:readChunk', async (_, filePath: string, start: number, length: number) => {
  try {
    const buffer = Buffer.alloc(length)
    const fd = await fsPromises.open(filePath, 'r')
    const { bytesRead } = await fd.read(buffer, 0, length, start)
    await fd.close()
    return { success: true, data: buffer.slice(0, bytesRead).toString('utf-8') }
  } catch (err: any) {
    return { success: false, error: err?.message || '读取数据块失败' }
  }
})

ipcMain.handle('file:save', async (_, filePath: string, content: string) => {
  try {
    await fsPromises.writeFile(filePath, content, 'utf-8')
    return { success: true }
  } catch (err: any) {
    return { success: false, error: err?.message || '保存文件失败' }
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
  win?.minimize()
})

ipcMain.handle('window:maximize', () => {
  if (!win) return
  if (win.isMaximized()) {
    win.unmaximize()
  } else {
    win.maximize()
  }
})

ipcMain.handle('window:close', () => {
  win?.close()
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

// Handle opening files directly from macOS Finder (Open with...)
app.on('open-file', (event, filePath) => {
  event.preventDefault()
  if (win && win.webContents) {
    win.webContents.send('app:open-file', filePath)
  }
})
