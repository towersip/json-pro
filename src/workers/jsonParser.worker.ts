import { JSONPath } from 'jsonpath-plus'
import { JsonStats, JsonValueType, VirtualTreeNode, DiffResult } from '../types'

const ARRAY_CHUNK_SIZE = 500 // Group large arrays into chunks of 500

// In-Worker Data Store (Keeps giant objects in worker thread to avoid structuredClone overhead)
const dataStore = new Map<string, any>()
const filteredDataStore = new Map<string, any>()
const expandedPathsStore = new Map<string, Set<string>>()

function getType(val: any): JsonValueType {
  if (val === null) return 'null'
  if (Array.isArray(val)) return 'array'
  if (typeof val === 'object') return 'object'
  if (typeof val === 'number') return 'number'
  if (typeof val === 'boolean') return 'boolean'
  return 'string'
}

function truncateString(str: string, maxLen = 120): string {
  if (str.length <= maxLen) return str
  return str.slice(0, maxLen) + '...'
}

/**
 * Ultra-fast non-blocking iterative stats calculation
 * Uses an iterative queue with budget to prevent CPU freeze on 100MB+ files
 */
function computeStatsFast(data: any, parseTimeMs: number, fileSize: number): JsonStats {
  let totalNodes = 0
  let totalKeys = 0
  let maxDepth = 0
  let arrayCount = 0
  let objectCount = 0
  let stringCount = 0
  let numberCount = 0
  let booleanCount = 0
  let nullCount = 0
  const topLevelKeys: string[] = []

  const queue: { val: any; depth: number }[] = [{ val: data, depth: 1 }]
  const MAX_SAMPLED_NODES = 80000 // Sample budget to guarantee < 50ms compute

  while (queue.length > 0) {
    if (totalNodes >= MAX_SAMPLED_NODES) {
      break
    }
    const item = queue.pop()!
    totalNodes++
    if (item.depth > maxDepth) maxDepth = item.depth
    const val = item.val
    const type = getType(val)

    if (type === 'object') {
      objectCount++
      const keys = Object.keys(val)
      totalKeys += keys.length
      if (item.depth === 1) {
        for (let i = 0; i < Math.min(keys.length, 50); i++) {
          topLevelKeys.push(keys[i])
        }
      }
      for (let i = 0; i < keys.length; i++) {
        queue.push({ val: val[keys[i]], depth: item.depth + 1 })
      }
    } else if (type === 'array') {
      arrayCount++
      const len = val.length
      const sampleLen = Math.min(len, 500)
      for (let i = 0; i < sampleLen; i++) {
        queue.push({ val: val[i], depth: item.depth + 1 })
      }
      if (len > 500) {
        totalNodes += (len - 500)
      }
    } else if (type === 'string') {
      stringCount++
    } else if (type === 'number') {
      numberCount++
    } else if (type === 'boolean') {
      booleanCount++
    } else if (type === 'null') {
      nullCount++
    }
  }

  return {
    fileSize,
    totalNodes,
    totalKeys,
    maxDepth,
    arrayCount,
    objectCount,
    stringCount,
    numberCount,
    booleanCount,
    nullCount,
    typeDistribution: {
      'Object (对象)': objectCount,
      'Array (数组)': arrayCount,
      'String (字符串)': stringCount,
      'Number (数值)': numberCount,
      'Boolean (布尔)': booleanCount,
      'Null (空值)': nullCount,
    },
    topLevelKeys,
    parseTimeMs,
  }
}

/**
 * Extract candidate arrays for Table View
 */
function extractCandidateArrays(data: any): { key: string; label: string; count: number }[] {
  const list: { key: string; label: string; count: number }[] = []
  if (Array.isArray(data)) {
    list.push({ key: 'root', label: `根列表 (Root Array, ${data.length.toLocaleString()} 项)`, count: data.length })
  } else if (data && typeof data === 'object') {
    for (const [k, v] of Object.entries(data)) {
      if (Array.isArray(v) && v.length > 0) {
        list.push({ key: k, label: `${k} (${v.length.toLocaleString()} 项)`, count: v.length })
      }
    }
  }
  return list
}

/**
 * Get table page rows from in-memory data
 */
function getTableDataSlice(data: any, arrayKey: string, limit = 5000): { rows: any[]; columns: string[] } {
  let targetArr: any[] = []
  if (arrayKey === 'root' || !arrayKey) {
    targetArr = Array.isArray(data) ? data : []
  } else if (data && typeof data === 'object' && Array.isArray(data[arrayKey])) {
    targetArr = data[arrayKey]
  }

  const rows = targetArr.slice(0, limit)
  const colSet = new Set<string>()
  const sample = rows.slice(0, 100)
  for (const item of sample) {
    if (item && typeof item === 'object') {
      Object.keys(item).forEach((k) => colSet.add(k))
    }
  }
  if (colSet.size === 0) colSet.add('value')

  return { rows, columns: Array.from(colSet) }
}

/**
 * Build virtual flattened tree nodes with strictly bounded lazy expansion
 */
export function buildFlatNodes(
  rootData: any,
  expandedPaths: Set<string> = new Set(['$']),
  maxInitialDepth = 0
): VirtualTreeNode[] {
  const flatNodes: VirtualTreeNode[] = []

  function createNode(
    key: string | number,
    value: any,
    path: string,
    depth: number,
    parentId: string | null,
    isChunk = false
  ): VirtualTreeNode {
    const type = isChunk ? 'chunk' : getType(value)
    const isContainer = type === 'object' || type === 'array' || type === 'chunk'
    const childCount = isContainer
      ? type === 'array'
        ? value.length
        : type === 'object'
        ? Object.keys(value).length
        : 0
      : 0

    let preview = ''
    if (type === 'string') {
      preview = `"${truncateString(value)}"`
    } else if (type === 'number' || type === 'boolean' || type === 'null') {
      preview = String(value)
    }

    // Crucial: Chunks only expand if explicitly in expandedPaths.
    // Containers only expand if in expandedPaths OR if depth <= maxInitialDepth (for root).
    const isExpanded = isChunk
      ? expandedPaths.has(path)
      : (expandedPaths.has(path) || depth <= maxInitialDepth)

    return {
      id: path,
      path,
      key,
      value: isContainer ? undefined : value,
      type,
      depth,
      childCount,
      isExpanded: isContainer ? isExpanded : false,
      isExpandable: isContainer && (type === 'chunk' || childCount > 0),
      parentId,
      rawStringPreview: preview,
    }
  }

  function walk(
    data: any,
    currentPath: string,
    currentKey: string | number,
    depth: number,
    parentId: string | null
  ) {
    const node = createNode(currentKey, data, currentPath, depth, parentId, false)
    flatNodes.push(node)

    if (node.isExpandable && node.isExpanded) {
      const type = node.type

      if (type === 'array') {
        const len = data.length
        if (len > ARRAY_CHUNK_SIZE) {
          // Chunked array representation
          for (let i = 0; i < len; i += ARRAY_CHUNK_SIZE) {
            const end = Math.min(i + ARRAY_CHUNK_SIZE, len)
            const chunkPath = `${currentPath}[${i}..${end - 1}]`
            const chunkExpanded = expandedPaths.has(chunkPath)

            const chunkNode: VirtualTreeNode = {
              id: chunkPath,
              path: chunkPath,
              key: `[${i} ... ${end - 1}]`,
              value: undefined,
              type: 'chunk',
              depth: depth + 1,
              childCount: end - i,
              isExpanded: chunkExpanded,
              isExpandable: true,
              parentId: node.id,
              isChunk: true,
              chunkRange: [i, end],
            }
            flatNodes.push(chunkNode)

            if (chunkExpanded) {
              for (let idx = i; idx < end; idx++) {
                const itemPath = `${currentPath}[${idx}]`
                walk(data[idx], itemPath, idx, depth + 2, chunkNode.id)
              }
            }
          }
        } else {
          for (let i = 0; i < len; i++) {
            const itemPath = `${currentPath}[${i}]`
            walk(data[i], itemPath, i, depth + 1, node.id)
          }
        }
      } else if (type === 'object') {
        const keys = Object.keys(data)
        for (let i = 0; i < keys.length; i++) {
          const k = keys[i]
          const itemPath = currentPath === '$' ? `$.${k}` : `${currentPath}.${k}`
          walk(data[k], itemPath, k, depth + 1, node.id)
        }
      }
    }
  }

  walk(rootData, '$', 'root', 0, null)
  return flatNodes
}

/**
 * Compute JSON diff asynchronously in Worker thread
 */
function computeJsonDiffInternal(left: any, right: any, maxDifferences = 10000): { results: DiffResult[]; truncated: boolean } {
  const results: DiffResult[] = []
  let count = 0
  let isTruncated = false

  function compare(l: any, r: any, currentPath: string, depth: number) {
    if (count >= maxDifferences) {
      isTruncated = true
      return
    }

    if (l === r) {
      results.push({
        path: currentPath,
        type: 'unchanged',
        leftVal: l,
        rightVal: r,
        depth,
      })
      count++
      return
    }

    if (l === undefined && r !== undefined) {
      results.push({
        path: currentPath,
        type: 'added',
        rightVal: r,
        depth,
      })
      count++
      return
    }

    if (l !== undefined && r === undefined) {
      results.push({
        path: currentPath,
        type: 'removed',
        leftVal: l,
        depth,
      })
      count++
      return
    }

    const typeL = typeof l
    const typeR = typeof r

    if (typeL !== typeR || l === null || r === null || typeL !== 'object') {
      results.push({
        path: currentPath,
        type: 'modified',
        leftVal: l,
        rightVal: r,
        depth,
      })
      count++
      return
    }

    const isArrayL = Array.isArray(l)
    const isArrayR = Array.isArray(r)

    if (isArrayL !== isArrayR) {
      results.push({
        path: currentPath,
        type: 'modified',
        leftVal: l,
        rightVal: r,
        depth,
      })
      count++
      return
    }

    if (isArrayL) {
      const maxLen = Math.max(l.length, r.length)
      for (let i = 0; i < maxLen; i++) {
        if (count >= maxDifferences) {
          isTruncated = true
          break
        }
        const itemPath = `${currentPath}[${i}]`
        compare(l[i], r[i], itemPath, depth + 1)
      }
    } else {
      const keysSet = new Set<string>()
      for (const k in l) keysSet.add(k)
      for (const k in r) keysSet.add(k)
      for (const k of keysSet) {
        if (count >= maxDifferences) {
          isTruncated = true
          break
        }
        const itemPath = currentPath === '$' ? `$.${k}` : `${currentPath}.${k}`
        compare(l[k], r[k], itemPath, depth + 1)
      }
    }
  }

  compare(left, right, '$', 0)
  return { results, truncated: isTruncated }
}

/**
 * Streaming parser for JSONL / NDJSON (avoids giant intermediate array allocations)
 */
function parseJsonLLines(rawText: string): any[] {
  const result: any[] = []
  let start = 0
  const len = rawText.length

  while (start < len) {
    let nextNewline = rawText.indexOf('\n', start)
    if (nextNewline === -1) {
      nextNewline = len
    }

    let line = rawText.slice(start, nextNewline)
    if (line.endsWith('\r')) {
      line = line.slice(0, -1)
    }

    const trimmed = line.trim()
    if (trimmed.length > 0) {
      try {
        result.push(JSON.parse(trimmed))
      } catch {
        result.push({ __raw_line: trimmed, __parse_error: true })
      }
    }

    start = nextNewline + 1
  }

  return result
}

// Web Worker message listener
self.onmessage = async (e: MessageEvent) => {
  const { type, payload } = e.data

  if (type === 'PARSE_RAW') {
    const { tabId, rawText, isJsonL, fileSize } = payload
    const startTime = performance.now()

    try {
      self.postMessage({ type: 'PROGRESS', tabId, progress: 25, message: '解析 JSON 语法中...' })
      await new Promise((r) => setTimeout(r, 10))

      let parsedData: any
      if (isJsonL) {
        parsedData = parseJsonLLines(rawText)
      } else {
        parsedData = JSON.parse(rawText)
      }

      // Store parsed data inside Worker memory
      dataStore.set(tabId, parsedData)
      expandedPathsStore.set(tabId, new Set(['$']))

      self.postMessage({ type: 'PROGRESS', tabId, progress: 65, message: '构建统计特征与指标...' })
      await new Promise((r) => setTimeout(r, 10))

      const parseTimeMs = Math.round(performance.now() - startTime)
      const stats = computeStatsFast(parsedData, parseTimeMs, fileSize || rawText.length)

      self.postMessage({ type: 'PROGRESS', tabId, progress: 90, message: '生成首屏虚拟树节点...' })
      await new Promise((r) => setTimeout(r, 10))

      // Only expand root ($), top-level children stay collapsed by default
      const flatNodes = buildFlatNodes(parsedData, new Set(['$']), 0)
      const candidateArrays = extractCandidateArrays(parsedData)
      const initialTable = getTableDataSlice(parsedData, candidateArrays[0]?.key || 'root')

      // DO NOT transfer giant parsedData through postMessage!
      self.postMessage({
        type: 'PARSE_SUCCESS',
        tabId,
        payload: {
          stats,
          flatNodes,
          candidateArrays,
          initialTable,
        },
      })
    } catch (err: any) {
      self.postMessage({
        type: 'PARSE_ERROR',
        tabId,
        payload: {
          error: err?.message || 'JSON 解析失败，请检查文件格式',
        },
      })
    }
  } else if (type === 'CLEANUP_TAB') {
    // Memory leak fix: free data structures associated with the closed tab
    const { tabId } = payload
    dataStore.delete(tabId)
    filteredDataStore.delete(tabId)
    expandedPathsStore.delete(tabId)
  } else if (type === 'TOGGLE_NODE') {
    const { tabId, path, isFiltered } = payload
    try {
      const pathsSet = expandedPathsStore.get(tabId) || new Set(['$'])
      if (pathsSet.has(path)) {
        pathsSet.delete(path)
      } else {
        pathsSet.add(path)
      }
      expandedPathsStore.set(tabId, pathsSet)

      const targetData = isFiltered ? filteredDataStore.get(tabId) : dataStore.get(tabId)
      if (targetData !== undefined) {
        const flatNodes = buildFlatNodes(targetData, pathsSet, 0)
        self.postMessage({
          type: 'TREE_REBUILT',
          tabId,
          payload: { flatNodes },
        })
      }
    } catch (err: any) {
      self.postMessage({ type: 'ERROR', tabId, payload: { error: err?.message } })
    }
  } else if (type === 'EXPAND_LEVEL') {
    const { tabId, level, isFiltered } = payload
    try {
      const targetData = isFiltered ? filteredDataStore.get(tabId) : dataStore.get(tabId)
      if (targetData !== undefined) {
        const flatNodes = buildFlatNodes(targetData, new Set(['$']), level)
        self.postMessage({
          type: 'TREE_REBUILT',
          tabId,
          payload: { flatNodes },
        })
      }
    } catch (err: any) {
      self.postMessage({ type: 'ERROR', tabId, payload: { error: err?.message } })
    }
  } else if (type === 'COLLAPSE_ALL') {
    const { tabId, isFiltered } = payload
    try {
      const pathsSet = new Set(['$'])
      expandedPathsStore.set(tabId, pathsSet)
      const targetData = isFiltered ? filteredDataStore.get(tabId) : dataStore.get(tabId)
      if (targetData !== undefined) {
        const flatNodes = buildFlatNodes(targetData, pathsSet, 0)
        self.postMessage({
          type: 'TREE_REBUILT',
          tabId,
          payload: { flatNodes },
        })
      }
    } catch (err: any) {
      self.postMessage({ type: 'ERROR', tabId, payload: { error: err?.message } })
    }
  } else if (type === 'EXECUTE_JSONPATH') {
    const { tabId, path } = payload
    const startTime = performance.now()
    try {
      const rootData = dataStore.get(tabId)
      if (!rootData) return

      if (!path || path.trim() === '' || path.trim() === '$') {
        filteredDataStore.delete(tabId)
        const flatNodes = buildFlatNodes(rootData, new Set(['$']), 0)
        self.postMessage({
          type: 'JSONPATH_SUCCESS',
          tabId,
          payload: {
            flatNodes,
            matchCount: Array.isArray(rootData) ? rootData.length : 1,
            timeMs: Math.round(performance.now() - startTime),
            path: '',
          },
        })
        return
      }

      const result = JSONPath({
        path: path.trim(),
        json: rootData,
      })

      filteredDataStore.set(tabId, result)
      const matchCount = Array.isArray(result) ? result.length : result !== undefined ? 1 : 0
      const flatNodes = buildFlatNodes(result, new Set(['$']), 0)
      const timeMs = Math.round(performance.now() - startTime)

      self.postMessage({
        type: 'JSONPATH_SUCCESS',
        tabId,
        payload: {
          flatNodes,
          matchCount,
          timeMs,
          path,
        },
      })
    } catch (err: any) {
      self.postMessage({
        type: 'JSONPATH_ERROR',
        tabId,
        payload: { error: err?.message || 'JSONPath 查询错误', path },
      })
    }
  } else if (type === 'COMPUTE_DIFF') {
    // Heavy diff calculation offloaded to Web Worker
    const { baseTabId, targetTabId, manualRightJson } = payload
    try {
      const baseData = dataStore.get(baseTabId)
      let targetData: any = null

      if (targetTabId) {
        targetData = dataStore.get(targetTabId)
      } else if (manualRightJson) {
        targetData = JSON.parse(manualRightJson)
      }

      if (baseData === undefined || targetData === null) {
        self.postMessage({
          type: 'DIFF_RESULT',
          payload: {
            diffResults: [],
            stats: { added: 0, removed: 0, modified: 0, unchanged: 0 },
            truncated: false,
          },
        })
        return
      }

      const { results: diffResults, truncated } = computeJsonDiffInternal(baseData, targetData, 20000)

      let added = 0
      let removed = 0
      let modified = 0
      let unchanged = 0
      for (let i = 0; i < diffResults.length; i++) {
        const t = diffResults[i].type
        if (t === 'added') added++
        else if (t === 'removed') removed++
        else if (t === 'modified') modified++
        else if (t === 'unchanged') unchanged++
      }

      self.postMessage({
        type: 'DIFF_RESULT',
        payload: {
          diffResults,
          stats: { added, removed, modified, unchanged },
          truncated,
        },
      })
    } catch (err: any) {
      self.postMessage({
        type: 'DIFF_ERROR',
        payload: { error: err?.message || '比对过程中发生错误' },
      })
    }
  } else if (type === 'GET_TABLE_SLICE') {
    const { tabId, arrayKey, isFiltered } = payload
    const targetData = isFiltered ? filteredDataStore.get(tabId) : dataStore.get(tabId)
    if (targetData !== undefined) {
      const tableData = getTableDataSlice(targetData, arrayKey)
      self.postMessage({
        type: 'TABLE_SLICE_RESULT',
        tabId,
        payload: tableData,
      })
    }
  } else if (type === 'EXPORT_CONTENT') {
    const { tabId, format, isFiltered } = payload
    try {
      const targetData = isFiltered ? (filteredDataStore.get(tabId) ?? dataStore.get(tabId)) : dataStore.get(tabId)
      let content = ''
      if (format === 'minified') {
        content = JSON.stringify(targetData)
      } else if (format === 'jsonl') {
        if (Array.isArray(targetData)) {
          content = targetData.map((item) => JSON.stringify(item)).join('\n')
        } else {
          content = JSON.stringify(targetData)
        }
      } else {
        content = JSON.stringify(targetData, null, 2)
      }
      self.postMessage({
        type: 'EXPORT_CONTENT_RESULT',
        tabId,
        payload: { content },
      })
    } catch (err: any) {
      self.postMessage({ type: 'ERROR', tabId, payload: { error: err?.message } })
    }
  }
}
