import { JSONPath } from 'jsonpath-plus'
import { JsonStats, JsonValueType, NodeCopyMode, VirtualTreeNode } from '../types'

const ARRAY_CHUNK_SIZE = 500 // Group large arrays into chunks of 500
const MAX_SEARCH_MATCHES = 10000
const MAX_SEARCH_EXPANDED_CHUNKS = 64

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

function getObjectPath(currentPath: string, key: string): string {
  if (/^[A-Za-z_$][\w$]*$/.test(key)) {
    return currentPath === '$' ? `$.${key}` : `${currentPath}.${key}`
  }
  return `${currentPath}[${JSON.stringify(key)}]`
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
  } else if (Array.isArray(data)) {
    // JSONPath results are arrays even when the selected top-level array key
    // no longer exists on the filtered value. Treat the result itself as the
    // table source so filtering does not unexpectedly blank the table.
    targetArr = data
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

export function resolveValueByTreePath(rootData: any, targetPath: string): { found: boolean; value: any } {
  if (!targetPath || targetPath === '$') {
    return { found: rootData !== undefined, value: rootData }
  }
  if (!targetPath.startsWith('$')) {
    return { found: false, value: undefined }
  }

  let current = rootData
  let cursor = 1

  while (cursor < targetPath.length) {
    if (current === null || typeof current !== 'object') {
      return { found: false, value: undefined }
    }

    const ch = targetPath[cursor]
    if (ch === '.') {
      const rest = targetPath.slice(cursor + 1)
      const match = /^([A-Za-z_$][\w$]*)/.exec(rest)
      if (!match || Array.isArray(current)) {
        return { found: false, value: undefined }
      }
      const prop = match[1]
      if (!Object.prototype.hasOwnProperty.call(current, prop)) {
        return { found: false, value: undefined }
      }
      current = current[prop]
      cursor += 1 + prop.length
      continue
    }

    if (ch === '[') {
      const rest = targetPath.slice(cursor)
      const chunkMatch = /^\[(\d+)\.\.(\d+)\]/.exec(rest)
      if (chunkMatch) {
        if (!Array.isArray(current)) {
          return { found: false, value: undefined }
        }
        const start = Number(chunkMatch[1])
        const end = Number(chunkMatch[2])
        current = current.slice(start, end + 1)
        cursor += chunkMatch[0].length
        continue
      }

      const indexMatch = /^\[(\d+)\]/.exec(rest)
      if (indexMatch) {
        if (!Array.isArray(current)) {
          return { found: false, value: undefined }
        }
        const index = Number(indexMatch[1])
        if (index < 0 || index >= current.length) {
          return { found: false, value: undefined }
        }
        current = current[index]
        cursor += indexMatch[0].length
        continue
      }

      const keyMatch = /^\[("(?:\\.|[^"])*")\]/.exec(rest)
      if (keyMatch) {
        if (Array.isArray(current)) {
          return { found: false, value: undefined }
        }
        const prop = JSON.parse(keyMatch[1])
        if (!Object.prototype.hasOwnProperty.call(current, prop)) {
          return { found: false, value: undefined }
        }
        current = current[prop]
        cursor += keyMatch[0].length
        continue
      }

      return { found: false, value: undefined }
    }

    return { found: false, value: undefined }
  }

  return { found: true, value: current }
}

export function formatResolvedNodeText(
  value: any,
  mode: NodeCopyMode,
  key?: string | number
): string {
  if (mode === 'value' && (value === null || typeof value !== 'object')) {
    return String(value)
  }
  if (mode === 'wrapped' && typeof key === 'string') {
    return JSON.stringify({ [key]: value }, null, 2)
  }
  if (mode === 'minified') {
    const serialized = JSON.stringify(value)
    return serialized === undefined ? 'null' : serialized
  }
  const serialized = JSON.stringify(value, null, 2)
  return serialized === undefined ? 'null' : serialized
}

function exportDataToCsv(data: any): string {
  const rows = Array.isArray(data) ? data : data === undefined ? [] : [data]
  if (rows.length === 0) return ''

  const objectHeaders = Array.from(
    new Set(
      rows.reduce((acc: string[], item: any) => {
        if (item && typeof item === 'object' && !Array.isArray(item)) {
          return acc.concat(Object.keys(item))
        }
        return acc
      }, [])
    )
  )
  const headers = objectHeaders.length > 0 ? objectHeaders : ['value']
  const escapeCell = (value: unknown) => {
    if (value === undefined || value === null) return '""'
    const text = typeof value === 'object' ? JSON.stringify(value) : String(value)
    return `"${text.replace(/"/g, '""')}"`
  }

  return [
    headers.map(escapeCell).join(','),
    ...rows.map((item) =>
      headers
        .map((header) => {
          const value = header === 'value' && (item === null || typeof item !== 'object') ? item : item?.[header]
          return escapeCell(value)
        })
        .join(',')
    ),
  ].join('\r\n')
}

function buildSearchResult(
  data: any,
  query: string,
  options: { caseSensitive: boolean; isRegex: boolean; searchKeys: boolean; searchValues: boolean },
  tabId: string
): { flatNodes: VirtualTreeNode[]; matchCount: number; error?: string } {
  const normalizedQuery = query.trim()
  if (!normalizedQuery) {
    const paths = expandedPathsStore.get(tabId)
    return { flatNodes: buildFlatNodes(data, paths || new Set(['$']), 0), matchCount: 0 }
  }

  let matcher: (value: string) => boolean
  try {
    const expression = options.isRegex
      ? new RegExp(normalizedQuery, options.caseSensitive ? '' : 'i')
      : new RegExp(normalizedQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), options.caseSensitive ? '' : 'i')
    matcher = (value: string) => expression.test(value)
  } catch {
    return { flatNodes: [], matchCount: 0, error: '正则表达式无效' }
  }

  const matches = new Map<string, 'key' | 'value'>()
  const expandedPaths = new Set<string>(['$'])
  const expandedChunks = new Set<string>()
  const stack: Array<{ value: any; path: string; key: string | number; ancestors: string[] }> = [
    { value: data, path: '$', key: 'root', ancestors: [] },
  ]
  let matchCount = 0

  const recordMatch = (path: string, matchType: 'key' | 'value', ancestors: string[]) => {
    if (matches.has(path)) return
    matches.set(path, matchType)
    matchCount++
    for (const ancestor of ancestors) {
      expandedPaths.add(ancestor)
    }
    if (matchCount <= MAX_SEARCH_MATCHES) {
      for (const ancestor of ancestors) {
        const chunkStart = ancestor.match(/\[(\d+)\.\.\d+\]$/)
        if (chunkStart) expandedChunks.add(ancestor)
      }
    }
  }

  while (stack.length > 0 && matchCount < MAX_SEARCH_MATCHES) {
    const current = stack.pop()!
    const isContainer = current.value !== null && typeof current.value === 'object'
    const keyMatches = current.path !== '$' && options.searchKeys && matcher(String(current.key))
    const valueMatches = !isContainer && options.searchValues && matcher(String(current.value))

    if (keyMatches || valueMatches) {
      recordMatch(current.path, keyMatches ? 'key' : 'value', [
        ...current.ancestors,
        ...(isContainer ? [current.path] : []),
      ])
    }

    if (!isContainer) continue

    if (Array.isArray(current.value)) {
      const childAncestors = [...current.ancestors, current.path]
      const chunked = current.value.length > ARRAY_CHUNK_SIZE
      for (let i = current.value.length - 1; i >= 0; i--) {
        const chunkPath = chunked
          ? `${current.path}[${Math.floor(i / ARRAY_CHUNK_SIZE) * ARRAY_CHUNK_SIZE}..${Math.min(
              Math.floor(i / ARRAY_CHUNK_SIZE) * ARRAY_CHUNK_SIZE + ARRAY_CHUNK_SIZE,
              current.value.length
            ) - 1}]`
          : null
        stack.push({
          value: current.value[i],
          path: `${current.path}[${i}]`,
          key: i,
          ancestors: chunkPath ? [...childAncestors, chunkPath] : childAncestors,
        })
      }
    } else {
      const entries = Object.entries(current.value)
      for (let i = entries.length - 1; i >= 0; i--) {
        const [key, value] = entries[i]
        stack.push({
          value,
          path: getObjectPath(current.path, key),
          key,
          ancestors: [...current.ancestors, current.path],
        })
      }
    }
  }

  // Expanding every matching chunk would materialize up to 500 rows per
  // chunk. Keep the search result bounded while still reporting all matches.
  let expandedChunkCount = 0
  for (const chunkPath of expandedChunks) {
    if (expandedChunkCount >= MAX_SEARCH_EXPANDED_CHUNKS) {
      expandedPaths.delete(chunkPath)
      continue
    }
    expandedPaths.add(chunkPath)
    expandedChunkCount++
  }

  expandedPathsStore.set(tabId, expandedPaths)

  const flatNodes = buildFlatNodes(data, expandedPaths, 0).map((node) => {
    const matchType = matches.get(node.path)
    return matchType ? { ...node, isMatched: true, matchType } : node
  })

  return { flatNodes, matchCount }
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
          const itemPath = getObjectPath(currentPath, k)
          walk(data[k], itemPath, k, depth + 1, node.id)
        }
      }
    }
  }

  walk(rootData, '$', 'root', 0, null)
  return flatNodes
}

function collectExpandedPaths(rootData: any, maxDepth: number): Set<string> {
  const paths = new Set<string>(['$'])
  const stack: Array<{ value: any; path: string; depth: number }> = [
    { value: rootData, path: '$', depth: 0 },
  ]

  while (stack.length > 0) {
    const current = stack.pop()!
    if (
      current.depth >= maxDepth ||
      current.value === null ||
      typeof current.value !== 'object'
    ) {
      continue
    }

    if (Array.isArray(current.value)) {
      // Large arrays stay represented by collapsed chunks. Expanding all
      // 500-item chunks would defeat the virtual tree's memory guard.
      if (current.value.length > ARRAY_CHUNK_SIZE) continue
      for (let i = current.value.length - 1; i >= 0; i--) {
        if (current.value[i] !== null && typeof current.value[i] === 'object') {
          const path = `${current.path}[${i}]`
          paths.add(path)
          stack.push({ value: current.value[i], path, depth: current.depth + 1 })
        }
      }
    } else {
      const entries = Object.entries(current.value)
      for (let i = entries.length - 1; i >= 0; i--) {
        const [key, value] = entries[i]
        if (value !== null && typeof value === 'object') {
          const path = getObjectPath(current.path, key)
          paths.add(path)
          stack.push({ value, path, depth: current.depth + 1 })
        }
      }
    }
  }

  return paths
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
    const { tabId, rawText, isJsonL, fileSize, requestId } = payload
    const startTime = performance.now()

    try {
      self.postMessage({ type: 'PROGRESS', tabId, requestId, progress: 25, message: '解析 JSON 语法中...' })
      await new Promise((r) => setTimeout(r, 10))

      let parsedData: any
      if (isJsonL) {
        parsedData = parseJsonLLines(rawText)
      } else {
        parsedData = JSON.parse(rawText)
      }

      // Store parsed data inside Worker memory
      dataStore.set(tabId, parsedData)
      filteredDataStore.delete(tabId)
      expandedPathsStore.set(tabId, new Set(['$']))

      self.postMessage({ type: 'PROGRESS', tabId, requestId, progress: 65, message: '构建统计特征与指标...' })
      await new Promise((r) => setTimeout(r, 10))

      const parseTimeMs = Math.round(performance.now() - startTime)
      const stats = computeStatsFast(parsedData, parseTimeMs, fileSize ?? rawText.length)

      self.postMessage({ type: 'PROGRESS', tabId, requestId, progress: 90, message: '生成首屏虚拟树节点...' })
      await new Promise((r) => setTimeout(r, 10))

      // Only expand root ($), top-level children stay collapsed by default
      const flatNodes = buildFlatNodes(parsedData, expandedPathsStore.get(tabId) || new Set(['$']), 0)
      const candidateArrays = extractCandidateArrays(parsedData)
      const initialTable = getTableDataSlice(parsedData, candidateArrays[0]?.key || 'root')

      // DO NOT transfer giant parsedData through postMessage!
      self.postMessage({
        type: 'PARSE_SUCCESS',
        tabId,
        requestId,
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
        requestId,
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
    const { tabId, path, isFiltered, requestId } = payload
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
          requestId,
          payload: { flatNodes },
        })
      }
    } catch (err: any) {
      self.postMessage({ type: 'ERROR', tabId, requestId, payload: { error: err?.message } })
    }
  } else if (type === 'EXPAND_LEVEL') {
    const { tabId, level, isFiltered, requestId } = payload
    try {
      const targetData = isFiltered ? filteredDataStore.get(tabId) : dataStore.get(tabId)
      if (targetData !== undefined) {
        const pathsSet = collectExpandedPaths(targetData, Math.max(0, level))
        expandedPathsStore.set(tabId, pathsSet)
        const flatNodes = buildFlatNodes(targetData, pathsSet, 0)
        self.postMessage({
          type: 'TREE_REBUILT',
          tabId,
          requestId,
          payload: { flatNodes },
        })
      }
    } catch (err: any) {
      self.postMessage({ type: 'ERROR', tabId, requestId, payload: { error: err?.message } })
    }
  } else if (type === 'COLLAPSE_ALL') {
    const { tabId, isFiltered, requestId } = payload
    try {
      const pathsSet = new Set(['$'])
      expandedPathsStore.set(tabId, pathsSet)
      const targetData = isFiltered ? filteredDataStore.get(tabId) : dataStore.get(tabId)
      if (targetData !== undefined) {
        const flatNodes = buildFlatNodes(targetData, pathsSet, 0)
        self.postMessage({
          type: 'TREE_REBUILT',
          tabId,
          requestId,
          payload: { flatNodes },
        })
      }
    } catch (err: any) {
      self.postMessage({ type: 'ERROR', tabId, requestId, payload: { error: err?.message } })
    }
  } else if (type === 'SEARCH') {
    const { tabId, query, options, requestId } = payload
    try {
      const rootData = dataStore.get(tabId)
      if (rootData === undefined) return

      const result = buildSearchResult(rootData, query, options, tabId)
      if (result.error) {
        self.postMessage({
          type: 'SEARCH_ERROR',
          tabId,
          requestId,
          payload: { error: result.error },
        })
        return
      }

      self.postMessage({
        type: 'SEARCH_RESULT',
        tabId,
        requestId,
        payload: {
          flatNodes: result.flatNodes,
          matchCount: result.matchCount,
        },
      })
    } catch (err: any) {
      self.postMessage({
        type: 'SEARCH_ERROR',
        tabId,
        requestId,
        payload: { error: err?.message || '搜索过程中发生错误' },
      })
    }
  } else if (type === 'EXECUTE_JSONPATH') {
    const { tabId, path, requestId } = payload
    const startTime = performance.now()
    try {
      const rootData = dataStore.get(tabId)
      if (rootData === undefined) return

      if (!path || path.trim() === '' || path.trim() === '$') {
        filteredDataStore.delete(tabId)
        const pathsSet = new Set(['$'])
        expandedPathsStore.set(tabId, pathsSet)
        const flatNodes = buildFlatNodes(rootData, pathsSet, 0)
        self.postMessage({
          type: 'JSONPATH_SUCCESS',
          tabId,
          requestId,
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
      expandedPathsStore.set(tabId, new Set(['$']))
      const matchCount = Array.isArray(result) ? result.length : result !== undefined ? 1 : 0
      const flatNodes = buildFlatNodes(result, new Set(['$']), 0)
      const timeMs = Math.round(performance.now() - startTime)

      self.postMessage({
        type: 'JSONPATH_SUCCESS',
        tabId,
        requestId,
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
        requestId,
        payload: { error: err?.message || 'JSONPath 查询错误', path },
      })
    }
  } else if (type === 'GET_TABLE_SLICE') {
    const { tabId, arrayKey, isFiltered, requestId } = payload
    const targetData = isFiltered ? filteredDataStore.get(tabId) : dataStore.get(tabId)
    if (targetData !== undefined) {
      const tableData = getTableDataSlice(targetData, arrayKey)
      self.postMessage({
        type: 'TABLE_SLICE_RESULT',
        tabId,
        requestId,
        payload: tableData,
      })
    }
  } else if (type === 'GET_NODE_JSON') {
    const { tabId, path, mode = 'formatted', key, isFiltered, requestId } = payload as {
      tabId: string
      path: string
      mode?: NodeCopyMode
      key?: string | number
      isFiltered?: boolean
      requestId: number
    }
    try {
      const targetData = isFiltered
        ? filteredDataStore.has(tabId)
          ? filteredDataStore.get(tabId)
          : dataStore.get(tabId)
        : dataStore.get(tabId)
      if (targetData === undefined) {
        throw new Error('当前标签页尚未完成解析')
      }
      const resolved = resolveValueByTreePath(targetData, path)
      if (!resolved.found) {
        throw new Error('无法定位当前节点数据')
      }
      const content = formatResolvedNodeText(resolved.value, mode, key)
      self.postMessage({
        type: 'NODE_JSON_RESULT',
        tabId,
        requestId,
        payload: { content },
      })
    } catch (err: any) {
      self.postMessage({
        type: 'NODE_JSON_ERROR',
        tabId,
        requestId,
        payload: { error: err?.message || '节点 JSON 序列化失败（可能体积过大）' },
      })
    }
  } else if (type === 'EXPORT_CONTENT') {
    const { tabId, format, isFiltered, requestId } = payload
    try {
      const targetData = isFiltered
        ? filteredDataStore.has(tabId)
          ? filteredDataStore.get(tabId)
          : dataStore.get(tabId)
        : dataStore.get(tabId)
      let content = ''
      if (targetData === undefined) {
        throw new Error('当前标签页尚未完成解析')
      }
      if (format === 'csv') {
        content = exportDataToCsv(targetData)
      } else if (format === 'minified') {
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
        requestId,
        payload: { content },
      })
    } catch (err: any) {
      self.postMessage({ type: 'EXPORT_CONTENT_ERROR', tabId, requestId, payload: { error: err?.message } })
    }
  }
}
