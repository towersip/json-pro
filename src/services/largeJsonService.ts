import {
  LargeFileSource,
  LargeJsonInspectResult,
  LargeJsonRowsResult,
  LargeJsonSearchResult,
  NodeCopyMode,
} from '../types'
import { desktopApi } from './desktopApi'

export type {
  LargeJsonInspectResult,
  LargeJsonNode,
  LargeJsonRowsResult,
  LargeJsonSearchMatch,
  LargeJsonSearchResult,
} from '../types'

export const LARGE_FILE_THRESHOLD = 250 * 1024 * 1024
export const LARGE_TREE_PAGE_SIZE = 200
export const MAX_LARGE_NODE_COPY_BYTES = 32 * 1024 * 1024

function requireDesktopFilePath(source: LargeFileSource): string {
  if (!desktopApi.isDesktop() || !source.filePath) {
    throw new Error('250MB+ 超大文件磁盘按需引擎仅在 macOS / Windows 桌面客户端中可用')
  }
  return source.filePath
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
  const filePath = requireDesktopFilePath(source)
  const result = await desktopApi.inspectJsonNode(
    filePath,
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
  const filePath = requireDesktopFilePath(source)
  const result = await desktopApi.readJsonRows(
    filePath,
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

export async function readLargeJsonPreview(
  source: LargeFileSource,
  start = 0,
  length = 64 * 1024
): Promise<string> {
  const safeLength = Math.min(1024 * 1024, Math.max(1, length))
  const filePath = requireDesktopFilePath(source)
  const result = await desktopApi.readFileChunk(filePath, start, safeLength)
  if (!result.success) throw new Error(result.error || '无法读取原文预览')
  return result.data || ''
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
    const filePath = requireDesktopFilePath(source)
    const result = await desktopApi.readFileChunk(filePath, start, byteLength)
    if (!result.success) throw new Error(result.error || '读取节点数据失败')
    rawText = result.data || ''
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
  const filePath = requireDesktopFilePath(source)
  const dialogRes = await desktopApi.saveFileDialog(defaultName)
  if (dialogRes.canceled || !dialogRes.filePath) return false
  const result = await desktopApi.copyFile(filePath, dialogRes.filePath)
  if (!result.success) throw new Error(result.error || '导出大文件失败')
  return true
}

export async function searchLargeJsonFile(
  source: LargeFileSource,
  query: string,
  options: { caseSensitive?: boolean; isRegex?: boolean; maxMatches?: number } = {}
): Promise<LargeJsonSearchResult> {
  const filePath = requireDesktopFilePath(source)
  const result = await desktopApi.searchLargeFile(filePath, query, options)
  if (!result.success || !result.data) {
    throw new Error(result.error || '大文件搜索失败')
  }
  return result.data
}
