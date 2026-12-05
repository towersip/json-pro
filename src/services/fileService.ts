import { LargeFileSource, RecentFileItem } from '../types'
import { LARGE_FILE_THRESHOLD } from './largeJsonService'

const RECENT_FILES_STORAGE_KEY = 'json_pro_recent_files_v1'
const MAX_RECENT_FILES = 12

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const k = 1024
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB']
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(k)), sizes.length - 1)
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i]
}

export function getFileName(filePath: string): string {
  return filePath.split(/[\\/]/).pop() || 'file.json'
}

export function isJsonLinesFile(fileName: string): boolean {
  const lowerName = fileName.toLowerCase()
  return lowerName.endsWith('.jsonl') || lowerName.endsWith('.ndjson')
}

export interface OpenFileData {
  fileName: string
  content: string
  filePath?: string
  size: number
  isJsonL: boolean
  isLargeFile: boolean
  largeSource?: LargeFileSource
}

export function isLargeFileSize(size: number): boolean {
  return Number.isFinite(size) && size > LARGE_FILE_THRESHOLD
}

function createLargeSource(
  filePath: string | undefined,
  file: File | undefined,
  size: number,
  isJsonL: boolean
): LargeFileSource {
  return {
    filePath,
    file,
    fileSize: size,
    isJsonL,
  }
}

export function getRecentFiles(): RecentFileItem[] {
  try {
    const raw = localStorage.getItem(RECENT_FILES_STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export function recordRecentFile(item: Omit<RecentFileItem, 'lastOpened'>): RecentFileItem[] {
  if (!item.filePath) return getRecentFiles()
  const existing = getRecentFiles().filter((entry) => entry.filePath !== item.filePath)
  const next: RecentFileItem[] = [
    { ...item, lastOpened: Date.now() },
    ...existing,
  ].slice(0, MAX_RECENT_FILES)
  try {
    localStorage.setItem(RECENT_FILES_STORAGE_KEY, JSON.stringify(next))
  } catch {
    // Ignore storage quota errors
  }
  return next
}

export function removeRecentFile(filePath: string): RecentFileItem[] {
  const next = getRecentFiles().filter((entry) => entry.filePath !== filePath)
  try {
    localStorage.setItem(RECENT_FILES_STORAGE_KEY, JSON.stringify(next))
  } catch {
    // Ignore
  }
  return next
}

export function clearRecentFiles(): RecentFileItem[] {
  try {
    localStorage.removeItem(RECENT_FILES_STORAGE_KEY)
  } catch {
    // Ignore
  }
  return []
}

export async function openFiles(): Promise<OpenFileData[]> {
  // If running in Electron
  if (typeof window !== 'undefined' && window.electronAPI) {
    const dialogRes = await window.electronAPI.openFileDialog()
    if (dialogRes.canceled || dialogRes.filePaths.length === 0) {
      return []
    }
    const results: OpenFileData[] = []
    for (const filePath of dialogRes.filePaths) {
      const data = await openFileFromPath(filePath)
      results.push(data)
    }
    return results
  }

  // Browser fallback using input[type="file"] (multi-file enabled)
  return new Promise((resolve, reject) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.multiple = true
    input.accept = '.json,.jsonl,.txt,.ndjson,.geojson,.log'
    input.onchange = async (e: Event) => {
      const target = e.target as HTMLInputElement | null
      const files = Array.from(target?.files || [])
      if (files.length === 0) {
        resolve([])
        return
      }
      try {
        const loaded = await Promise.all(files.map((file) => readBrowserFile(file)))
        resolve(loaded)
      } catch (err) {
        reject(err)
      }
    }
    input.oncancel = () => resolve([])
    input.click()
  })
}

export async function readBrowserFile(file: File): Promise<OpenFileData> {
  const isJsonL = isJsonLinesFile(file.name)
  if (isLargeFileSize(file.size)) {
    return {
      fileName: file.name,
      content: '',
      size: file.size,
      isJsonL,
      isLargeFile: true,
      largeSource: createLargeSource(undefined, file, file.size, isJsonL),
    }
  }
  const content = await file.text()
  return {
    fileName: file.name,
    content,
    size: file.size,
    isJsonL,
    isLargeFile: false,
  }
}

export async function openFile(): Promise<OpenFileData | null> {
  const files = await openFiles()
  return files[0] ?? null
}

export async function openFileFromPath(filePath: string): Promise<OpenFileData> {
  if (typeof window === 'undefined' || !window.electronAPI) {
    throw new Error('当前环境不支持通过路径打开文件')
  }
  const fileName = getFileName(filePath)
  const isJsonL = isJsonLinesFile(fileName)
  const fileStats = await window.electronAPI.getFileStats(filePath)
  if (!fileStats) throw new Error('无法获取文件信息（文件可能已移动或删除）')

  if (isLargeFileSize(fileStats.size)) {
    return {
      fileName,
      filePath,
      content: '',
      size: fileStats.size,
      isJsonL,
      isLargeFile: true,
      largeSource: createLargeSource(filePath, undefined, fileStats.size, isJsonL),
    }
  }

  const fileRes = await window.electronAPI.readFile(filePath)
  if (!fileRes.success || fileRes.content === undefined) {
    throw new Error(fileRes.error || '无法读取文件')
  }
  return {
    fileName,
    filePath,
    content: fileRes.content,
    size: fileRes.size || fileRes.content.length,
    isJsonL,
    isLargeFile: false,
  }
}

export async function saveFileDirect(filePath: string, content: string): Promise<boolean> {
  if (typeof window === 'undefined' || !window.electronAPI) {
    return false
  }
  const res = await window.electronAPI.saveFile(filePath, content)
  if (!res.success) {
    throw new Error(res.error || '保存文件失败')
  }
  return true
}

export async function saveFile(
  content: string,
  defaultName = 'export.json'
): Promise<{ saved: boolean; filePath?: string; fileName?: string }> {
  if (typeof window !== 'undefined' && window.electronAPI) {
    const dialogRes = await window.electronAPI.saveFileDialog(defaultName)
    if (dialogRes.canceled || !dialogRes.filePath) {
      return { saved: false }
    }
    const saveRes = await window.electronAPI.saveFile(dialogRes.filePath, content)
    if (!saveRes.success) {
      throw new Error(saveRes.error || '保存文件失败')
    }
    return {
      saved: true,
      filePath: dialogRes.filePath,
      fileName: getFileName(dialogRes.filePath),
    }
  }

  // Browser download fallback
  const mime = defaultName.endsWith('.csv')
    ? 'text/csv;charset=utf-8'
    : defaultName.endsWith('.ts')
    ? 'text/typescript;charset=utf-8'
    : defaultName.endsWith('.go')
    ? 'text/plain;charset=utf-8'
    : 'application/json;charset=utf-8'
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = defaultName
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  return { saved: true, fileName: defaultName }
}

export function exportToCsv(data: any[], explicitColumns?: string[]): string {
  if (!Array.isArray(data) || data.length === 0) return ''

  let headers: string[]
  if (explicitColumns && explicitColumns.length > 0) {
    headers = explicitColumns
  } else {
    const objectHeaders = Array.from(
      new Set(
        data.reduce((acc: string[], item: any) => {
          if (item && typeof item === 'object' && !Array.isArray(item)) {
            return acc.concat(Object.keys(item))
          }
          return acc
        }, [])
      )
    )
    headers = objectHeaders.length > 0 ? objectHeaders : ['value']
  }

  const escapeCsvCell = (value: unknown): string => {
    if (value === undefined || value === null) return '""'
    const normalized = typeof value === 'object' ? JSON.stringify(value) : String(value)
    return `"${normalized.replace(/"/g, '""')}"`
  }

  const rows = [headers.map(escapeCsvCell).join(',')]

  for (const item of data) {
    const row = headers.map((header) => {
      const val = header === 'value' && (item === null || typeof item !== 'object') ? item : item?.[header]
      return escapeCsvCell(val)
    })
    rows.push(row.join(','))
  }

  // Prepend UTF-8 BOM so Excel opens Chinese characters cleanly without mojibake
  return '\ufeff' + rows.join('\r\n')
}

export function formatJson(jsonString: string, indent = 2): string {
  try {
    const parsed = JSON.parse(jsonString)
    return JSON.stringify(parsed, null, indent)
  } catch {
    return jsonString
  }
}

export async function copyTextToClipboard(text: string): Promise<void> {
  if (typeof window !== 'undefined' && window.electronAPI?.writeClipboardText) {
    const copied = await window.electronAPI.writeClipboardText(text)
    if (copied) return
  }

  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      return
    } catch {
      // Fallback below if async file/worker read caused transient activation expiry.
    }
  }

  if (typeof document === 'undefined') {
    throw new Error('当前环境不支持剪贴板写入')
  }

  const textarea = document.createElement('textarea')
  textarea.value = text
  textarea.setAttribute('readonly', '')
  textarea.style.position = 'fixed'
  textarea.style.left = '-9999px'
  textarea.style.top = '0'
  textarea.style.opacity = '0'
  document.body.appendChild(textarea)
  textarea.focus()
  textarea.select()

  try {
    const ok = document.execCommand('copy')
    if (!ok) throw new Error('写入剪贴板失败')
  } finally {
    document.body.removeChild(textarea)
  }
}

export async function readTextFromClipboard(): Promise<string> {
  if (typeof window !== 'undefined' && window.electronAPI?.readClipboardText) {
    return window.electronAPI.readClipboardText()
  }
  if (typeof navigator !== 'undefined' && navigator.clipboard?.readText) {
    return navigator.clipboard.readText()
  }
  throw new Error('当前浏览器不支持直接读取剪贴板，请新建标签页后按 Ctrl/Cmd+V 粘贴')
}

export function minifyJson(jsonString: string): string {
  try {
    const parsed = JSON.parse(jsonString)
    return JSON.stringify(parsed)
  } catch {
    return jsonString
  }
}
