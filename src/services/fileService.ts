import { LargeFileSource } from '../types'
import { LARGE_FILE_THRESHOLD } from './largeJsonService'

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

function createLargeSource(filePath: string | undefined, file: File | undefined, size: number, isJsonL: boolean): LargeFileSource {
  return {
    filePath,
    file,
    fileSize: size,
    isJsonL,
  }
}

export async function openFile(): Promise<OpenFileData | null> {
  // If running in Electron
  if (typeof window !== 'undefined' && window.electronAPI) {
    const dialogRes = await window.electronAPI.openFileDialog()
    if (dialogRes.canceled || dialogRes.filePaths.length === 0) {
      return null
    }
    const filePath = dialogRes.filePaths[0]
    const fileName = getFileName(filePath)
    const isJsonL = isJsonLinesFile(fileName)

    const fileStats = await window.electronAPI.getFileStats(filePath)
    if (!fileStats) throw new Error('无法获取文件信息')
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

  // Browser fallback using input[type="file"]
  return new Promise((resolve, reject) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = '.json,.jsonl,.txt,.ndjson,.geojson'
    input.onchange = async (e: Event) => {
      const target = e.target as HTMLInputElement | null
      const file = target?.files?.[0]
      if (!file) {
        resolve(null)
        return
      }
      const isJsonL = isJsonLinesFile(file.name)
      if (isLargeFileSize(file.size)) {
        resolve({
          fileName: file.name,
          content: '',
          size: file.size,
          isJsonL,
          isLargeFile: true,
          largeSource: createLargeSource(undefined, file, file.size, isJsonL),
        })
        return
      }
      const reader = new FileReader()
      reader.onload = (event) => {
        const content = event.target?.result as string
        resolve({
          fileName: file.name,
          content,
          size: file.size,
          isJsonL,
          isLargeFile: false,
        })
      }
      reader.onerror = () => reject(new Error('文件读取失败'))
      reader.readAsText(file)
    }
    input.oncancel = () => resolve(null)
    input.click()
  })
}

export async function openFileFromPath(filePath: string): Promise<OpenFileData> {
  if (typeof window === 'undefined' || !window.electronAPI) {
    throw new Error('当前环境不支持通过路径打开文件')
  }
  const fileName = getFileName(filePath)
  const isJsonL = isJsonLinesFile(fileName)
  const fileStats = await window.electronAPI.getFileStats(filePath)
  if (!fileStats) throw new Error('无法获取文件信息')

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

export async function saveFile(content: string, defaultName = 'export.json'): Promise<boolean> {
  if (typeof window !== 'undefined' && window.electronAPI) {
    const dialogRes = await window.electronAPI.saveFileDialog(defaultName)
    if (dialogRes.canceled || !dialogRes.filePath) {
      return false
    }
    const saveRes = await window.electronAPI.saveFile(dialogRes.filePath, content)
    return saveRes.success
  }

  // Browser download fallback
  const blob = new Blob([content], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = defaultName
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
  return true
}

export function exportToCsv(data: any[]): string {
  if (!Array.isArray(data) || data.length === 0) return ''

  // Extract all unique column headers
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
  const headers = objectHeaders.length > 0 ? objectHeaders : ['value']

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

  return rows.join('\r\n')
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

export function minifyJson(jsonString: string): string {
  try {
    const parsed = JSON.parse(jsonString)
    return JSON.stringify(parsed)
  } catch {
    return jsonString
  }
}
