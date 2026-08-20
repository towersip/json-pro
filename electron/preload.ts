const { contextBridge, ipcRenderer } = require('electron')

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
  saveFile: (filePath: string, content: string) => Promise<{ success: boolean; error?: string }>
  getFileStats: (filePath: string) => Promise<{ size: number; mtime: number } | null>
  showItemInFolder: (filePath: string) => Promise<void>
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
  saveFile: (filePath, content) => ipcRenderer.invoke('file:save', filePath, content),
  getFileStats: (filePath) => ipcRenderer.invoke('file:stats', filePath),
  showItemInFolder: (filePath) => ipcRenderer.invoke('shell:showItemInFolder', filePath),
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
