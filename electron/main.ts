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

  // Hide native macOS traffic lights so custom UI buttons have 100% control with zero ghosting/overlap
  if (process.platform === 'darwin') {
    win.setWindowButtonVisibility(false)
  }

  // Set macOS application menu
  if (process.platform === 'darwin') {
    const template: Electron.MenuItemConstructorOptions[] = [
      {
        label: app.name,
        submenu: [
          { role: 'about' },
          { type: 'separator' },
          { role: 'services' },
          { type: 'separator' },
          { role: 'hide' },
          { role: 'hideOthers' },
          { role: 'unhide' },
          { type: 'separator' },
          { role: 'quit' }
        ]
      },
      {
        label: '文件',
        submenu: [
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
          { role: 'reload', label: '刷新' },
          { role: 'forceReload', label: '强制刷新' },
          { role: 'toggleDevTools', label: '切换开发者工具' },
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
