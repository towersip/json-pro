import { invoke, isTauri } from '@tauri-apps/api/core'
import { listen, UnlistenFn } from '@tauri-apps/api/event'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { open as openDialog, save as saveDialog } from '@tauri-apps/plugin-dialog'
import { readText as readClipboard, writeText as writeClipboard } from '@tauri-apps/plugin-clipboard-manager'
import type {
  LargeJsonInspectResult,
  LargeJsonRowsResult,
  LargeJsonSearchResult,
} from './largeJsonScanner'

export interface SystemInfo {
  platform: string
  arch: string
  appVersion: string
  tauriVersion: string
  runtime: string
  engine: string
}

export interface UpdateCheckResult {
  status: 'available' | 'up_to_date' | 'error'
  currentVersion: string
  latestVersion?: string
  canAutoInstall: boolean
  releaseNotes?: string
  publishedAt?: string
  releaseUrl: string
  downloadUrl?: string
  assetName?: string
  assetSize?: number
  source: 'tauri-updater' | 'github-api'
  message?: string
  error?: string
}

export interface UpdateProgressEvent {
  phase: 'downloading' | 'installing' | 'ready' | 'error'
  downloaded: number
  total?: number
  percent?: number
  message?: string
}

export interface FetchUrlResult {
  success: boolean
  content?: string
  status?: number
  contentType?: string
  error?: string
}

export function isDesktopRuntime(): boolean {
  try {
    return typeof window !== 'undefined' && isTauri()
  } catch {
    return false
  }
}

export function isMacPlatform(): boolean {
  if (typeof navigator === 'undefined') return false
  return /Mac|Macintosh|Apple/i.test(navigator.platform || navigator.userAgent || '')
}

export function isWindowsPlatform(): boolean {
  if (typeof navigator === 'undefined') return false
  return /Win|Windows/i.test(navigator.platform || navigator.userAgent || '')
}

export function isDesktopMac(): boolean {
  return isDesktopRuntime() && isMacPlatform()
}

function subscribeTauriEvent<T>(eventName: string, handler: (payload: T) => void): () => void {
  if (!isDesktopRuntime()) return () => {}

  let disposed = false
  let unlistenFn: UnlistenFn | null = null

  void listen<T>(eventName, (event) => {
    if (!disposed) {
      handler(event.payload)
    }
  }).then((fn) => {
    if (disposed) {
      fn()
    } else {
      unlistenFn = fn
    }
  })

  return () => {
    disposed = true
    if (unlistenFn) {
      unlistenFn()
      unlistenFn = null
    }
  }
}

export const desktopApi = {
  isDesktop: isDesktopRuntime,
  isMac: isMacPlatform,
  isWindows: isWindowsPlatform,
  isDesktopMac,

  async openFileDialog(): Promise<{ canceled: boolean; filePaths: string[] }> {
    if (!isDesktopRuntime()) return { canceled: true, filePaths: [] }
    const selected = await openDialog({
      title: '选择 JSON / JSONL 文件',
      multiple: true,
      directory: false,
      filters: [
        {
          name: 'JSON 数据文件',
          extensions: ['json', 'jsonl', 'txt', 'geojson', 'ndjson', 'log'],
        },
        { name: '所有文件', extensions: ['*'] },
      ],
    })
    if (!selected) return { canceled: true, filePaths: [] }
    const filePaths = Array.isArray(selected) ? selected : [selected]
    return { canceled: filePaths.length === 0, filePaths }
  },

  async saveFileDialog(defaultName = 'export.json'): Promise<{ canceled: boolean; filePath?: string }> {
    if (!isDesktopRuntime()) return { canceled: true }
    const filePath = await saveDialog({
      title: '保存 JSON 文件',
      defaultPath: defaultName,
      filters: [
        { name: 'JSON 文件', extensions: ['json'] },
        { name: 'CSV 电子表格', extensions: ['csv'] },
        { name: 'JSONL 数据文件', extensions: ['jsonl'] },
        { name: '所有文件', extensions: ['*'] },
      ],
    })
    if (!filePath) return { canceled: true }
    return { canceled: false, filePath }
  },

  async readFile(
    filePath: string
  ): Promise<{ success: boolean; content?: string; error?: string; size?: number }> {
    return invoke('read_file_text', { filePath })
  },

  async readFileChunk(
    filePath: string,
    start: number,
    length: number
  ): Promise<{ success: boolean; data?: string; error?: string }> {
    return invoke('read_file_chunk', { filePath, start, length })
  },

  async inspectJsonNode(
    filePath: string,
    start: number,
    end: number,
    offset = 0,
    limit = 200,
    isJsonL = false,
    rootPath = '$',
    rootKey: string | number = 'root'
  ): Promise<{ success: boolean; data?: LargeJsonInspectResult; error?: string }> {
    return invoke('inspect_json_node', {
      filePath,
      start,
      end,
      offset,
      limit,
      isJsonL,
      rootPath,
      rootKey,
    })
  },

  async readJsonRows(
    filePath: string,
    start: number,
    end: number,
    offset = 0,
    limit = 200,
    isJsonL = false,
    rootPath = '$',
    rootKey: string | number = 'root'
  ): Promise<{ success: boolean; data?: LargeJsonRowsResult; error?: string }> {
    return invoke('read_json_rows_cmd', {
      filePath,
      start,
      end,
      offset,
      limit,
      isJsonL,
      rootPath,
      rootKey,
    })
  },

  async searchLargeFile(
    filePath: string,
    query: string,
    options?: { caseSensitive?: boolean; isRegex?: boolean; maxMatches?: number }
  ): Promise<{ success: boolean; data?: LargeJsonSearchResult; error?: string }> {
    return invoke('search_large_file', { filePath, query, options })
  },

  async saveFile(filePath: string, content: string): Promise<{ success: boolean; error?: string }> {
    return invoke('save_file_text', { filePath, content })
  },

  async copyFile(sourcePath: string, targetPath: string): Promise<{ success: boolean; error?: string }> {
    return invoke('copy_file_path', { sourcePath, targetPath })
  },

  async getFileStats(filePath: string): Promise<{ size: number; mtime: number } | null> {
    return invoke('get_file_stats', { filePath })
  },

  async fetchRemoteUrl(url: string, authHeader?: string): Promise<FetchUrlResult> {
    return invoke('fetch_remote_url', {
      url,
      authHeader: authHeader?.trim() ? authHeader.trim() : null,
    })
  },

  async showItemInFolder(filePath: string): Promise<void> {
    if (!isDesktopRuntime()) return
    await invoke('reveal_in_folder', { filePath })
  },

  async openExternal(targetUrl: string): Promise<boolean> {
    if (!isDesktopRuntime()) {
      window.open(targetUrl, '_blank', 'noopener,noreferrer')
      return true
    }
    return invoke('open_external_url', { targetUrl })
  },

  async writeClipboardText(text: string): Promise<boolean> {
    if (!isDesktopRuntime()) return false
    try {
      await writeClipboard(text)
      return true
    } catch {
      return false
    }
  },

  async readClipboardText(): Promise<string> {
    if (!isDesktopRuntime()) return ''
    return readClipboard()
  },

  async signalRendererReady(): Promise<string[]> {
    if (!isDesktopRuntime()) return []
    return invoke('signal_renderer_ready')
  },

  async getSystemInfo(): Promise<SystemInfo | null> {
    if (!isDesktopRuntime()) return null
    return invoke('get_system_info')
  },

  async checkForUpdates(): Promise<UpdateCheckResult> {
    if (!isDesktopRuntime()) {
      return {
        status: 'error',
        currentVersion: '1.0.0',
        canAutoInstall: false,
        releaseUrl: 'https://github.com/945967063/json-pro/releases',
        source: 'github-api',
        error: '自动更新仅在 macOS / Windows 桌面客户端中可用',
      }
    }
    return invoke('check_for_updates')
  },

  async downloadAndInstallUpdate(): Promise<{ success: boolean; error?: string }> {
    return invoke('download_and_install_update')
  },

  async relaunchApp(): Promise<void> {
    if (!isDesktopRuntime()) return
    await invoke('relaunch_app')
  },

  async minimizeWindow(): Promise<void> {
    if (!isDesktopRuntime()) return
    await getCurrentWindow().minimize()
  },

  async maximizeWindow(): Promise<void> {
    if (!isDesktopRuntime()) return
    await getCurrentWindow().toggleMaximize()
  },

  async closeWindow(): Promise<void> {
    if (!isDesktopRuntime()) return
    await getCurrentWindow().close()
  },

  async startWindowDragging(): Promise<void> {
    if (!isDesktopRuntime()) return
    await getCurrentWindow().startDragging()
  },

  onEvent: subscribeTauriEvent,

  onFileOpen(handler: (filePath: string) => void): () => void {
    return subscribeTauriEvent<string>('app:open-file', handler)
  },

  onDragHover(handler: (hovering: boolean) => void): () => void {
    return subscribeTauriEvent<boolean>('app:drag-hover', handler)
  },

  onUpdateProgress(handler: (progress: UpdateProgressEvent) => void): () => void {
    return subscribeTauriEvent<UpdateProgressEvent>('updater:progress', handler)
  },
}
