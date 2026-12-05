import {
  inspectJsonRange,
  LargeJsonInspectResult,
  LargeJsonRangeReader,
  LargeJsonRowsResult,
  LargeJsonSearchResult,
  readJsonRows,
  searchLargeJsonText,
} from './largeJsonScanner'
import { LargeFileSource, NodeCopyMode } from '../types'

export type {
  LargeJsonInspectResult,
  LargeJsonNode,
  LargeJsonRowsResult,
  LargeJsonSearchMatch,
  LargeJsonSearchResult,
} from './largeJsonScanner'

export const LARGE_FILE_THRESHOLD = 250 * 1024 * 1024
export const LARGE_TREE_PAGE_SIZE = 200
export const MAX_LARGE_NODE_COPY_BYTES = 32 * 1024 * 1024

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

export async function readLargeJsonNodeText(
  source: LargeFileSource,
  start: number,
  end: number,
  mode: NodeCopyMode = 'formatted',
  key?: string | number
): Promise<string> {
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end < start) {
    throw new Error('节点字节范围无效')
  }

  const byteLength = end - start
  if (byteLength > MAX_LARGE_NODE_COPY_BYTES) {
    const sizeMb = (byteLength / (1024 * 1024)).toFixed(1)
    throw new Error(`该节点体积过大 (${sizeMb} MB)，超过单次剪贴板复制上限 (32 MB)`)
  }

  let rawText = ''
  if (byteLength > 0) {
    if (isElectronSource(source)) {
      const result = await window.electronAPI!.readFileChunk(source.filePath, start, byteLength)
      if (!result.success) throw new Error(result.error || '读取节点数据失败')
      rawText = result.data || ''
    } else {
      const data = await createBrowserReader(getBrowserSource(source)).read(start, byteLength)
      rawText = new TextDecoder('utf-8', { fatal: false }).decode(data)
    }
  }

  // Reformat smaller slices cleanly; keep multi-MB slices raw to avoid redundant full AST clones.
  if (byteLength <= 4 * 1024 * 1024) {
    try {
      const parsed = JSON.parse(rawText)
      if (mode === 'value' && (parsed === null || typeof parsed !== 'object')) {
        return String(parsed)
      }
      if (mode === 'wrapped' && typeof key === 'string') {
        return JSON.stringify({ [key]: parsed }, null, 2)
      }
      if (mode === 'minified') {
        return JSON.stringify(parsed)
      }
      return JSON.stringify(parsed, null, 2)
    } catch {
      // Multi-line JSONL root is not a single JSON value; fall back to raw slice text.
      return rawText
    }
  }

  if (mode === 'wrapped' && typeof key === 'string') {
    return `{\n  ${JSON.stringify(key)}: ${rawText}\n}`
  }

  return rawText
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

export async function searchLargeJsonFile(
  source: LargeFileSource,
  query: string,
  options: { caseSensitive?: boolean; isRegex?: boolean; maxMatches?: number } = {}
): Promise<LargeJsonSearchResult> {
  if (isElectronSource(source)) {
    const result = await window.electronAPI!.searchLargeFile(source.filePath, query, options)
    if (!result.success || !result.data) {
      throw new Error(result.error || '大文件搜索失败')
    }
    return result.data
  }

  return searchLargeJsonText(createBrowserReader(getBrowserSource(source)), query, options)
}
