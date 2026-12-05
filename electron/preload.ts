const { contextBridge, ipcRenderer, webUtils } = require('electron')

export interface SystemInfo {
  platform: string
  arch: string
  nodeVersion: string
  electronVersion: string
  chromeVersion: string
  v8Version: string
}

export interface ElectronAPI {
  openFileDialog: () => Promise<{ canceled: boolean; filePaths: string[] }>
  saveFileDialog: (defaultName?: string) => Promise<{ canceled: boolean; filePath?: string }>
  readFile: (filePath: string) => Promise<{ success: boolean; content?: string; error?: string; size?: number }>
  readFileChunk: (filePath: string, start: number, length: number) => Promise<{ success: boolean; data?: string; error?: string }>
  inspectJsonNode: (
    filePath: string,
    start: number,
    end: number,
    offset?: number,
    limit?: number,
    isJsonL?: boolean,
    rootPath?: string,
    rootKey?: string | number
  ) => Promise<{ success: boolean; data?: any; error?: string }>
  readJsonRows: (
    filePath: string,
    start: number,
    end: number,
    offset?: number,
    limit?: number,
    isJsonL?: boolean,
    rootPath?: string,
    rootKey?: string | number
  ) => Promise<{ success: boolean; data?: any; error?: string }>
  searchLargeFile: (
    filePath: string,
    query: string,
    options?: { caseSensitive?: boolean; isRegex?: boolean; maxMatches?: number }
  ) => Promise<{ success: boolean; data?: any; error?: string }>
  saveFile: (filePath: string, content: string) => Promise<{ success: boolean; error?: string }>
  copyFile: (sourcePath: string, targetPath: string) => Promise<{ success: boolean; error?: string }>
  getFileStats: (filePath: string) => Promise<{ size: number; mtime: number } | null>
  getPathForFile: (file: File) => string
  showItemInFolder: (filePath: string) => Promise<void>
  openExternal: (url: string) => Promise<boolean>
  writeClipboardText: (text: string) => Promise<boolean>
  readClipboardText: () => Promise<string>
  onFileDrop: (callback: (filePath: string) => void) => () => void
  onMenuAction: (channel: string, callback: (...args: any[]) => void) => () => void
  onOpenAbout: (callback: () => void) => () => void
  signalRendererReady: () => Promise<string[]>
  minimizeWindow: () => Promise<void>
  maximizeWindow: () => Promise<void>
  closeWindow: () => Promise<void>
  getSystemInfo: () => Promise<SystemInfo>
  platform: string
  isMac: boolean
  isWindows: boolean
  isLinux: boolean
}

const api: ElectronAPI = {
  openFileDialog: () => ipcRenderer.invoke('dialog:openFile'),
  saveFileDialog: (defaultName) => ipcRenderer.invoke('dialog:saveFile', defaultName),
  readFile: (filePath) => ipcRenderer.invoke('file:read', filePath),
  readFileChunk: (filePath, start, length) => ipcRenderer.invoke('file:readChunk', filePath, start, length),
  inspectJsonNode: (filePath, start, end, offset, limit, isJsonL, rootPath, rootKey) =>
    ipcRenderer.invoke('file:inspectJsonNode', filePath, start, end, offset, limit, isJsonL, rootPath, rootKey),
  readJsonRows: (filePath, start, end, offset, limit, isJsonL, rootPath, rootKey) =>
    ipcRenderer.invoke('file:readJsonRows', filePath, start, end, offset, limit, isJsonL, rootPath, rootKey),
  searchLargeFile: (filePath, query, options) =>
    ipcRenderer.invoke('file:searchText', filePath, query, options),
  saveFile: (filePath, content) => ipcRenderer.invoke('file:save', filePath, content),
  copyFile: (sourcePath, targetPath) => ipcRenderer.invoke('file:copy', sourcePath, targetPath),
  getFileStats: (filePath) => ipcRenderer.invoke('file:stats', filePath),
  getPathForFile: (file: File) => {
    try {
      return webUtils?.getPathForFile ? webUtils.getPathForFile(file) : ''
    } catch {
      return ''
    }
  },
  showItemInFolder: (filePath) => ipcRenderer.invoke('shell:showItemInFolder', filePath),
  openExternal: (url) => ipcRenderer.invoke('shell:openExternal', url),
  writeClipboardText: (text) => ipcRenderer.invoke('clipboard:writeText', text),
  readClipboardText: () => ipcRenderer.invoke('clipboard:readText'),
  onFileDrop: (callback) => {
    const handler = (_event: any, filePath: string) => callback(filePath)
    ipcRenderer.on('app:open-file', handler)
    return () => {
      ipcRenderer.removeListener('app:open-file', handler)
    }
  },
  onMenuAction: (channel, callback) => {
    const handler = (_event: any, ...args: any[]) => callback(...args)
    ipcRenderer.on(channel, handler)
    return () => {
      ipcRenderer.removeListener(channel, handler)
    }
  },
  onOpenAbout: (callback) => {
    const handler = () => {
      callback()
    }
    ipcRenderer.on('app:open-about', handler)
    return () => {
      ipcRenderer.removeListener('app:open-about', handler)
    }
  },
  signalRendererReady: () => ipcRenderer.invoke('app:renderer-ready'),
  minimizeWindow: () => ipcRenderer.invoke('window:minimize'),
  maximizeWindow: () => ipcRenderer.invoke('window:maximize'),
  closeWindow: () => ipcRenderer.invoke('window:close'),
  getSystemInfo: () => ipcRenderer.invoke('app:get-system-info'),
  platform: process.platform,
  isMac: process.platform === 'darwin',
  isWindows: process.platform === 'win32',
  isLinux: process.platform === 'linux'
}

contextBridge.exposeInMainWorld('electronAPI', api)

declare global {
  interface Window {
    electronAPI?: ElectronAPI
  }
}
