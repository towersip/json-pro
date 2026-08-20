import {
  inspectJsonRange,
  LargeJsonInspectResult,
  LargeJsonRangeReader,
  LargeJsonRowsResult,
  readJsonRows,
} from './largeJsonScanner'
import { LargeFileSource } from '../types'

export type { LargeJsonInspectResult, LargeJsonNode, LargeJsonRowsResult } from './largeJsonScanner'

export const LARGE_FILE_THRESHOLD = 250 * 1024 * 1024
export const LARGE_TREE_PAGE_SIZE = 200

function createBrowserReader(file: File): LargeJsonRangeReader {
  return {
    size: file.size,
    read: async (start, length) => {
      const buffer = await file.slice(start, start + length).arrayBuffer()
      return new Uint8Array(buffer)
    },
  }
}

function getBrowserSource(source: LargeFileSource): File {
  if (!source.file) throw new Error('浏览器大文件句柄已失效，请重新打开文件')
  return source.file
}

function isElectronSource(source: LargeFileSource): source is LargeFileSource & { filePath: string } {
  return Boolean(source.filePath && typeof window !== 'undefined' && window.electronAPI)
}

export async function inspectLargeJsonNode(
  source: LargeFileSource,
  start = 0,
  end = source.fileSize,
  offset = 0,
  limit = LARGE_TREE_PAGE_SIZE,
  isJsonL = source.isJsonL,
  rootPath = '$',
  rootKey: string | number = 'root'
): Promise<LargeJsonInspectResult> {
  if (isElectronSource(source)) {
    const result = await window.electronAPI!.inspectJsonNode(
      source.filePath,
      start,
      end,
      offset,
      limit,
      isJsonL,
      rootPath,
      rootKey
    )
    if (!result.success || !result.data) {
      throw new Error(result.error || '无法扫描大文件 JSON 结构')
    }
    return result.data
  }

  return inspectJsonRange(createBrowserReader(getBrowserSource(source)), {
    start,
    end,
    offset,
    limit,
    isJsonL,
    rootPath,
    rootKey,
  })
}

export async function readLargeJsonRows(
  source: LargeFileSource,
  start: number,
  end: number,
  offset = 0,
  limit = LARGE_TREE_PAGE_SIZE,
  isJsonL = source.isJsonL,
  rootPath = '$',
  rootKey: string | number = 'root'
): Promise<LargeJsonRowsResult> {
  if (isElectronSource(source)) {
    const result = await window.electronAPI!.readJsonRows(
      source.filePath,
      start,
      end,
      offset,
      limit,
      isJsonL,
      rootPath,
      rootKey
    )
    if (!result.success || !result.data) {
      throw new Error(result.error || '无法读取大文件表格数据')
    }
    return result.data
  }

  return readJsonRows(createBrowserReader(getBrowserSource(source)), {
    start,
    end,
    offset,
    limit,
    isJsonL,
    rootPath,
    rootKey,
  })
}

export async function readLargeJsonPreview(
  source: LargeFileSource,
  start = 0,
  length = 64 * 1024
): Promise<string> {
  const safeLength = Math.min(1024 * 1024, Math.max(1, length))
  if (isElectronSource(source)) {
    const result = await window.electronAPI!.readFileChunk(source.filePath, start, safeLength)
    if (!result.success) throw new Error(result.error || '无法读取原文预览')
    return result.data || ''
  }

  const data = await createBrowserReader(getBrowserSource(source)).read(start, safeLength)
  return new TextDecoder('utf-8', { fatal: false }).decode(data)
}

export async function saveLargeFile(source: LargeFileSource, defaultName: string): Promise<boolean> {
  if (isElectronSource(source)) {
    const dialogRes = await window.electronAPI!.saveFileDialog(defaultName)
    if (dialogRes.canceled || !dialogRes.filePath) return false
    const result = await window.electronAPI!.copyFile(source.filePath, dialogRes.filePath)
    if (!result.success) throw new Error(result.error || '导出大文件失败')
    return true
  }

  const file = getBrowserSource(source)
  const url = URL.createObjectURL(file)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = defaultName
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  return true
}
