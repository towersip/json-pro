import { JSONPath } from 'jsonpath-plus'
import {
  CandidateArray,
  DataHotspot,
  FieldProfile,
  JsonStats,
  JsonValueType,
  NodeCopyMode,
  SchemaLanguage,
  VirtualTreeNode,
} from '../types'
import {
  flattenObjectRow,
  looksLikeJsonLines,
  parseJsonErrorDetail,
  stripBom,
} from '../services/jsonUtils'
import { generateSchemaCode } from '../services/schemaGenerator'

const ARRAY_CHUNK_SIZE = 500 // Group large arrays into chunks of 500
const MAX_SEARCH_MATCHES = 10000
const MAX_SEARCH_EXPANDED_CHUNKS = 64
const DEFAULT_TABLE_PAGE_SIZE = 1000

// In-Worker Data Store (Keeps giant objects in worker thread to avoid structuredClone overhead)
const dataStore = new Map<string, any>()
const filteredDataStore = new Map<string, any>()
const expandedPathsStore = new Map<string, Set<string>>()
const searchStateStore = new Map<
  string,
  {
    matches: Map<string, 'key' | 'value' | 'both'>
    keepPaths: Set<string> | null
    totalMatchCount: number
  }
>()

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

export function getObjectPath(currentPath: string, key: string): string {
  if (/^[A-Za-z_$][\w$]*$/.test(key)) {
    return currentPath === '$' ? `$.${key}` : `${currentPath}.${key}`
  }
  return `${currentPath}[${JSON.stringify(key)}]`
}

function summarizeSample(val: unknown): string {
  if (val === null) return 'null'
  if (val === undefined) return 'undefined'
  if (typeof val === 'string') return val.length === 0 ? '""' : truncateString(val, 48)
  if (typeof val === 'number' || typeof val === 'boolean') return String(val)
  if (Array.isArray(val)) return `Array(${val.length})`
  if (typeof val === 'object') return `{${Object.keys(val as object).length} keys}`
  return String(val)
}

function computeFieldProfiles(data: any): FieldProfile[] {
  let records: any[] = []
  if (Array.isArray(data)) {
    records = data.slice(0, 300).filter((item) => item !== null && typeof item === 'object' && !Array.isArray(item))
  } else if (data && typeof data === 'object') {
    // Prefer first object array if root is an envelope object like { code, data: [...] }
    const candidates = extractCandidateArrays(data)
    const best = candidates.find((c) => c.isObjectArray)
    if (best) {
      const resolved = resolveValueByTreePath(data, best.path)
      if (resolved.found && Array.isArray(resolved.value)) {
        records = resolved.value
          .slice(0, 300)
          .filter((item) => item !== null && typeof item === 'object' && !Array.isArray(item))
      }
    }
    if (records.length === 0) {
      records = [data]
    }
  }

  if (records.length === 0) return []

  const fieldMap = new Map<
    string,
    {
      types: Set<string>
      presentCount: number
      nonNullCount: number
      sampleValue: string
      hasSample: boolean
    }
  >()

  for (const record of records) {
    for (const [k, v] of Object.entries(record)) {
      let entry = fieldMap.get(k)
      if (!entry) {
        if (fieldMap.size >= 80) continue
        entry = {
          types: new Set<string>(),
          presentCount: 0,
          nonNullCount: 0,
          sampleValue: '',
          hasSample: false,
        }
        fieldMap.set(k, entry)
      }
      entry.presentCount++
      const t = getType(v)
      entry.types.add(t)
      if (v !== null && v !== undefined) {
        entry.nonNullCount++
        if (!entry.hasSample) {
          entry.sampleValue = summarizeSample(v)
          entry.hasSample = true
        }
      }
    }
  }

  const total = records.length
  return Array.from(fieldMap.entries()).map(([name, info]) => ({
    name,
    types: Array.from(info.types),
    presentCount: info.presentCount,
    nonNullCount: info.nonNullCount,
    totalCount: total,
    presenceRate: Math.round((info.presentCount / total) * 100),
    sampleValue: info.hasSample ? info.sampleValue : 'null',
  }))
}

/**
 * Ultra-fast non-blocking iterative stats calculation
 * Uses an iterative stack with budget to prevent CPU freeze on 100MB+ files.
 */
function computeStatsFast(data: any, parseTimeMs: number, fileSize: number): JsonStats {
  let totalNodes = 0
  let totalKeys = 0
  const uniqueKeySet = new Set<string>()
  let maxDepth = 0
  let deepestPath = '$'
  let arrayCount = 0
  let objectCount = 0
  let stringCount = 0
  let numberCount = 0
  let booleanCount = 0
  let nullCount = 0
  let isSampled = false
  const topLevelKeys: string[] = []
  const containerHotspots: DataHotspot[] = []

  const stack: { val: any; depth: number; path: string }[] = [{ val: data, depth: 1, path: '$' }]
  const MAX_SAMPLED_NODES = 80000 // Sample budget to guarantee < 50ms compute

  while (stack.length > 0) {
    if (totalNodes >= MAX_SAMPLED_NODES) {
      isSampled = true
      break
    }
    const item = stack.pop()!
    totalNodes++
    if (item.depth > maxDepth) {
      maxDepth = item.depth
      deepestPath = item.path
    }
    const val = item.val
    const type = getType(val)

    if (type === 'object') {
      objectCount++
      const keys = Object.keys(val)
      totalKeys += keys.length
      if (keys.length >= 10 || item.depth <= 2) {
        containerHotspots.push({
          path: item.path,
          type: 'object',
          size: keys.length,
          label: `${keys.length.toLocaleString()} 个键`,
        })
      }
      if (item.depth === 1) {
        for (let i = 0; i < Math.min(keys.length, 80); i++) {
          topLevelKeys.push(keys[i])
        }
      }
      for (let i = 0; i < keys.length; i++) {
        const k = keys[i]
        if (uniqueKeySet.size < 50000) uniqueKeySet.add(k)
        stack.push({ val: val[k], depth: item.depth + 1, path: getObjectPath(item.path, k) })
      }
    } else if (type === 'array') {
      arrayCount++
      const len = val.length
      if (len > 0) {
        containerHotspots.push({
          path: item.path,
          type: 'array',
          size: len,
          label: `${len.toLocaleString()} 项元素`,
        })
      }
      const sampleLen = Math.min(len, 500)
      for (let i = sampleLen - 1; i >= 0; i--) {
        stack.push({ val: val[i], depth: item.depth + 1, path: `${item.path}[${i}]` })
      }
      if (len > 500) {
        isSampled = true
        totalNodes += len - 500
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

  // Sort & deduplicate hotspots (top 5 largest containers + deepest path)
  const sortedContainers = containerHotspots
    .sort((a, b) => b.size - a.size)
    .slice(0, 5)
  const hotspots: DataHotspot[] = [...sortedContainers]
  if (maxDepth > 1) {
    hotspots.push({
      path: deepestPath,
      type: 'depth',
      size: maxDepth,
      label: `最深路径 (${maxDepth} 层)`,
    })
  }

  const fieldProfiles = computeFieldProfiles(data)

  return {
    fileSize,
    totalNodes,
    totalKeys,
    uniqueKeys: uniqueKeySet.size,
    maxDepth,
    deepestPath,
    isSampled,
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
    fieldProfiles,
    hotspots,
    parseTimeMs,
  }
}

/**
 * Recursively discover candidate arrays (up to depth 5) for Table View,
 * so real-world envelope APIs like `{ code: 200, data: { items: [...] } }` work out of the box!
 */
export function extractCandidateArrays(data: any): CandidateArray[] {
  const list: CandidateArray[] = []
  const seen = new Set<string>()
  const queue: Array<{ value: any; path: string; depth: number }> = [{ value: data, path: '$', depth: 0 }]

  let visited = 0
  const MAX_DISCOVERY_VISITS = 400

  while (queue.length > 0 && list.length < 30 && visited < MAX_DISCOVERY_VISITS) {
    const current = queue.shift()!
    visited++

    if (Array.isArray(current.value)) {
      if (current.value.length > 0 && !seen.has(current.path)) {
        seen.add(current.path)
        const sample = current.value.slice(0, 10)
        const isObjectArray = sample.some((item) => item !== null && typeof item === 'object' && !Array.isArray(item))
        const displayName = current.path === '$' ? '根列表 ($)' : current.path.replace(/^\$\./, '')
        list.push({
          key: current.path,
          path: current.path,
          label: `${displayName} (${current.value.length.toLocaleString()} 项)`,
          count: current.value.length,
          isObjectArray,
        })
      }
      continue
    }

    if (current.value && typeof current.value === 'object' && current.depth < 5) {
      const entries = Object.entries(current.value).slice(0, 60)
      for (const [k, v] of entries) {
        if (v !== null && typeof v === 'object') {
          queue.push({
            value: v,
            path: getObjectPath(current.path, k),
            depth: current.depth + 1,
          })
        }
      }
    }
  }

  // Prioritize object arrays, then larger arrays
  list.sort((a, b) => {
    if (Boolean(b.isObjectArray) !== Boolean(a.isObjectArray)) {
      return b.isObjectArray ? 1 : -1
    }
    if (a.path === '$') return -1
    if (b.path === '$') return 1
    return b.count - a.count
  })

  return list
}

function resolveArrayForTable(data: any, arrayKey: string): any[] {
  if (!arrayKey || arrayKey === 'root' || arrayKey === '$') {
    if (Array.isArray(data)) return data
    const candidates = extractCandidateArrays(data)
    if (candidates.length > 0) {
      const resolved = resolveValueByTreePath(data, candidates[0].path)
      if (resolved.found && Array.isArray(resolved.value)) return resolved.value
    }
    return []
  }

  // Support both full JSONPath ($.data.items) and legacy bare top-level key (products)
  const targetPath = arrayKey.startsWith('$') ? arrayKey : getObjectPath('$', arrayKey)
  const resolved = resolveValueByTreePath(data, targetPath)
  if (resolved.found && Array.isArray(resolved.value)) {
    return resolved.value
  }
  if (Array.isArray(data)) {
    return data
  }
  return []
}

/**
 * Get paginated table rows from in-memory data
 */
export function getTableDataSlice(
  data: any,
  arrayKey: string,
  page = 0,
  pageSize = DEFAULT_TABLE_PAGE_SIZE
): { rows: any[]; columns: string[]; totalRows: number; page: number; pageSize: number; arrayKey: string } {
  const targetArr = resolveArrayForTable(data, arrayKey)
  const safePageSize = Math.min(5000, Math.max(50, pageSize))
  const totalRows = targetArr.length
  const maxPage = Math.max(0, Math.ceil(totalRows / safePageSize) - 1)
  const safePage = Math.max(0, Math.min(page, maxPage))
  const start = safePage * safePageSize
  const rows = targetArr.slice(start, start + safePageSize)

  const colSet = new Set<string>()
  const sample = rows.slice(0, 500)
  for (const item of sample) {
    if (item && typeof item === 'object' && !Array.isArray(item)) {
      Object.keys(item).forEach((k) => colSet.add(k))
    }
  }
  if (colSet.size === 0) colSet.add('value')

  return {
    rows,
    columns: Array.from(colSet),
    totalRows,
    page: safePage,
    pageSize: safePageSize,
    arrayKey: arrayKey || '$',
  }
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

function exportDataToCsv(data: any, explicitColumns?: string[], flatten = false): string {
  const rawRows = Array.isArray(data) ? data : data === undefined ? [] : [data]
  if (rawRows.length === 0) return ''

  const rows = flatten ? rawRows.map((row) => flattenObjectRow(row)) : rawRows

  let headers: string[]
  if (explicitColumns && explicitColumns.length > 0) {
    headers = explicitColumns
  } else {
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
    headers = objectHeaders.length > 0 ? objectHeaders : ['value']
  }

  const escapeCell = (value: unknown) => {
    if (value === undefined || value === null) return '""'
    const text = typeof value === 'object' ? JSON.stringify(value) : String(value)
    return `"${text.replace(/"/g, '""')}"`
  }

  return (
    '\ufeff' +
    [
      headers.map(escapeCell).join(','),
      ...rows.map((item) =>
        headers
          .map((header) => {
            const isPlainObj = item !== null && typeof item === 'object' && !Array.isArray(item)
            const value = header === 'value' && !isPlainObj ? item : isPlainObj ? item[header] : undefined
            return escapeCell(value)
          })
          .join(',')
      ),
    ].join('\r\n')
  )
}

function decorateWithSearchState(tabId: string, nodes: VirtualTreeNode[]): VirtualTreeNode[] {
  const state = searchStateStore.get(tabId)
  if (!state || state.matches.size === 0) return nodes
  return nodes.map((node) => {
    const matchType = state.matches.get(node.path)
    return matchType ? { ...node, isMatched: true, matchType } : node
  })
}

function buildSearchResult(
  data: any,
  query: string,
  options: {
    caseSensitive: boolean
    isRegex: boolean
    searchKeys: boolean
    searchValues: boolean
    filterOnlyMatches?: boolean
  },
  tabId: string
): { flatNodes: VirtualTreeNode[]; matchCount: number; visibleMatchCount: number; error?: string } {
  const normalizedQuery = query.trim()
  if (!normalizedQuery) {
    searchStateStore.delete(tabId)
    const paths = expandedPathsStore.get(tabId)
    return {
      flatNodes: buildFlatNodes(data, paths || new Set(['$']), 0),
      matchCount: 0,
      visibleMatchCount: 0,
    }
  }

  if (!options.searchKeys && !options.searchValues) {
    searchStateStore.delete(tabId)
    const paths = expandedPathsStore.get(tabId)
    return {
      flatNodes: buildFlatNodes(data, paths || new Set(['$']), 0),
      matchCount: 0,
      visibleMatchCount: 0,
    }
  }

  let matcher: (value: string) => boolean
  try {
    const expression = options.isRegex
      ? new RegExp(normalizedQuery, options.caseSensitive ? '' : 'i')
      : new RegExp(normalizedQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), options.caseSensitive ? '' : 'i')
    matcher = (value: string) => expression.test(value)
  } catch {
    return { flatNodes: [], matchCount: 0, visibleMatchCount: 0, error: '正则表达式无效' }
  }

  const matches = new Map<string, 'key' | 'value' | 'both'>()
  const expandedPaths = new Set<string>(['$'])
  const keepPaths = new Set<string>(['$'])
  const expandedChunks = new Set<string>()
  const stack: Array<{ value: any; path: string; key: string | number; ancestors: string[] }> = [
    { value: data, path: '$', key: 'root', ancestors: [] },
  ]
  let matchCount = 0

  const recordMatch = (path: string, matchType: 'key' | 'value' | 'both', ancestors: string[]) => {
    if (matches.has(path)) return
    matches.set(path, matchType)
    keepPaths.add(path)
    matchCount++
    for (const ancestor of ancestors) {
      expandedPaths.add(ancestor)
      keepPaths.add(ancestor)
    }
    if (matchCount <= MAX_SEARCH_MATCHES) {
      for (const ancestor of ancestors) {
        if (/\[(\d+)\.\.\d+\]$/.test(ancestor)) {
          expandedChunks.add(ancestor)
        }
      }
    }
  }

  while (stack.length > 0 && matchCount < MAX_SEARCH_MATCHES) {
    const current = stack.pop()!
    const isContainer = current.value !== null && typeof current.value === 'object'
    const keyMatches = current.path !== '$' && options.searchKeys && matcher(String(current.key))
    const valueMatches = !isContainer && options.searchValues && matcher(String(current.value))

    if (keyMatches || valueMatches) {
      const matchType: 'key' | 'value' | 'both' =
        keyMatches && valueMatches ? 'both' : keyMatches ? 'key' : 'value'
      recordMatch(current.path, matchType, current.ancestors)
    }

    if (!isContainer) continue

    if (Array.isArray(current.value)) {
      const childAncestors = [...current.ancestors, current.path]
      const chunked = current.value.length > ARRAY_CHUNK_SIZE
      for (let i = current.value.length - 1; i >= 0; i--) {
        const chunkStartIdx = Math.floor(i / ARRAY_CHUNK_SIZE) * ARRAY_CHUNK_SIZE
        const chunkPath = chunked
          ? `${current.path}[${chunkStartIdx}..${Math.min(chunkStartIdx + ARRAY_CHUNK_SIZE, current.value.length) - 1}]`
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

  // Keep expanded chunks bounded unless filter-only mode prunes non-matching siblings
  if (!options.filterOnlyMatches) {
    let expandedChunkCount = 0
    for (const chunkPath of expandedChunks) {
      if (expandedChunkCount >= MAX_SEARCH_EXPANDED_CHUNKS) {
        expandedPaths.delete(chunkPath)
        continue
      }
      expandedPaths.add(chunkPath)
      expandedChunkCount++
    }
  }

  expandedPathsStore.set(tabId, expandedPaths)
  const activeKeepPaths = options.filterOnlyMatches ? keepPaths : null
  searchStateStore.set(tabId, {
    matches,
    keepPaths: activeKeepPaths,
    totalMatchCount: matchCount,
  })

  let visibleMatchCount = 0
  const flatNodes = buildFlatNodes(data, expandedPaths, 0, activeKeepPaths, options.filterOnlyMatches ? matches : null).map((node) => {
    const matchType = matches.get(node.path)
    if (matchType) {
      visibleMatchCount++
      return { ...node, isMatched: true, matchType }
    }
    return node
  })

  return { flatNodes, matchCount, visibleMatchCount }
}

/**
 * Build virtual flattened tree nodes with strictly bounded lazy expansion
 */
export function buildFlatNodes(
  rootData: any,
  expandedPaths: Set<string> = new Set(['$']),
  maxInitialDepth = 0,
  keepPaths: Set<string> | null = null,
  matchedPaths: Map<string, unknown> | null = null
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
    let stringLength: number | undefined
    if (type === 'string') {
      stringLength = value.length
      preview = `"${truncateString(value)}"`
    } else if (type === 'number' || type === 'boolean' || type === 'null') {
      preview = String(value)
    }

    const isExpanded = isChunk
      ? expandedPaths.has(path)
      : expandedPaths.has(path) || depth <= maxInitialDepth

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
      stringLength,
    }
  }

  function walk(
    data: any,
    currentPath: string,
    currentKey: string | number,
    depth: number,
    parentId: string | null,
    insideMatchedSubtree = false
  ) {
    if (keepPaths && !insideMatchedSubtree && !keepPaths.has(currentPath)) {
      return
    }

    const node = createNode(currentKey, data, currentPath, depth, parentId, false)
    flatNodes.push(node)

    const nextInsideMatched =
      insideMatchedSubtree || Boolean(matchedPaths && matchedPaths.has(currentPath))

    if (node.isExpandable && node.isExpanded) {
      const type = node.type

      if (type === 'array') {
        const len = data.length
        if (len > ARRAY_CHUNK_SIZE) {
          for (let i = 0; i < len; i += ARRAY_CHUNK_SIZE) {
            const end = Math.min(i + ARRAY_CHUNK_SIZE, len)
            const chunkPath = `${currentPath}[${i}..${end - 1}]`
            if (keepPaths && !nextInsideMatched && !keepPaths.has(chunkPath)) {
              continue
            }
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
                walk(data[idx], itemPath, idx, depth + 2, chunkNode.id, nextInsideMatched)
              }
            }
          }
        } else {
          for (let i = 0; i < len; i++) {
            const itemPath = `${currentPath}[${i}]`
            walk(data[i], itemPath, i, depth + 1, node.id, nextInsideMatched)
          }
        }
      } else if (type === 'object') {
        const keys = Object.keys(data)
        for (let i = 0; i < keys.length; i++) {
          const k = keys[i]
          const itemPath = getObjectPath(currentPath, k)
          walk(data[k], itemPath, k, depth + 1, node.id, nextInsideMatched)
        }
      }
    }
  }

  walk(rootData, '$', 'root', 0, null)
  return flatNodes
}

function collectExpandedPaths(rootData: any, maxDepth: number, maxContainers = 12000): Set<string> {
  const paths = new Set<string>(['$'])
  const stack: Array<{ value: any; path: string; depth: number }> = [
    { value: rootData, path: '$', depth: 0 },
  ]

  while (stack.length > 0 && paths.size < maxContainers) {
    const current = stack.pop()!
    if (
      current.depth >= maxDepth ||
      current.value === null ||
      typeof current.value !== 'object'
    ) {
      continue
    }

    if (Array.isArray(current.value)) {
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

function collectSubtreePaths(rootData: any, startPath: string, maxDepth = 8, maxContainers = 6000): Set<string> {
  const resolved = resolveValueByTreePath(rootData, startPath)
  const result = new Set<string>()
  if (!resolved.found || resolved.value === null || typeof resolved.value !== 'object') {
    return result
  }

  const stack: Array<{ value: any; path: string; depth: number }> = [
    { value: resolved.value, path: startPath, depth: 0 },
  ]
  result.add(startPath)

  while (stack.length > 0 && result.size < maxContainers) {
    const current = stack.pop()!
    if (current.depth >= maxDepth || current.value === null || typeof current.value !== 'object') {
      continue
    }
    if (Array.isArray(current.value)) {
      if (current.value.length > ARRAY_CHUNK_SIZE) continue
      for (let i = current.value.length - 1; i >= 0; i--) {
        if (current.value[i] !== null && typeof current.value[i] === 'object') {
          const childPath = `${current.path}[${i}]`
          result.add(childPath)
          stack.push({ value: current.value[i], path: childPath, depth: current.depth + 1 })
        }
      }
    } else {
      const entries = Object.entries(current.value)
      for (let i = entries.length - 1; i >= 0; i--) {
        const [key, value] = entries[i]
        if (value !== null && typeof value === 'object') {
          const childPath = getObjectPath(current.path, key)
          result.add(childPath)
          stack.push({ value, path: childPath, depth: current.depth + 1 })
        }
      }
    }
  }

  return result
}

/**
 * Add all ancestor paths (including array chunk wrappers) so targetPath becomes visible in the virtual tree.
 */
function addAncestorPathsForReveal(rootData: any, targetPath: string, expandedPaths: Set<string>): void {
  expandedPaths.add('$')
  if (!targetPath || targetPath === '$') return

  let current = rootData
  let cursor = 1
  let currentPath = '$'

  while (cursor < targetPath.length) {
    if (current === null || typeof current !== 'object') break
    const ch = targetPath[cursor]

    if (ch === '.') {
      const rest = targetPath.slice(cursor + 1)
      const match = /^([A-Za-z_$][\w$]*)/.exec(rest)
      if (!match || Array.isArray(current)) break
      const prop = match[1]
      expandedPaths.add(currentPath)
      current = current[prop]
      currentPath = getObjectPath(currentPath, prop)
      cursor += 1 + prop.length
      continue
    }

    if (ch === '[') {
      const rest = targetPath.slice(cursor)
      const indexMatch = /^\[(\d+)\]/.exec(rest)
      if (indexMatch && Array.isArray(current)) {
        const index = Number(indexMatch[1])
        expandedPaths.add(currentPath)
        if (current.length > ARRAY_CHUNK_SIZE) {
          const chunkStart = Math.floor(index / ARRAY_CHUNK_SIZE) * ARRAY_CHUNK_SIZE
          const chunkEnd = Math.min(chunkStart + ARRAY_CHUNK_SIZE, current.length) - 1
          expandedPaths.add(`${currentPath}[${chunkStart}..${chunkEnd}]`)
        }
        current = current[index]
        currentPath = `${currentPath}[${index}]`
        cursor += indexMatch[0].length
        continue
      }

      const keyMatch = /^\[("(?:\\.|[^"])*")\]/.exec(rest)
      if (keyMatch && !Array.isArray(current)) {
        const prop = JSON.parse(keyMatch[1])
        expandedPaths.add(currentPath)
        current = current[prop]
        currentPath = getObjectPath(currentPath, prop)
        cursor += keyMatch[0].length
        continue
      }

      break
    }

    break
  }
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

function rebuildNodesForTab(tabId: string, targetData: any, pathsSet: Set<string>): VirtualTreeNode[] {
  const searchState = searchStateStore.get(tabId)
  const rawNodes = buildFlatNodes(
    targetData,
    pathsSet,
    0,
    searchState?.keepPaths ?? null,
    searchState?.keepPaths ? searchState.matches : null
  )
  return decorateWithSearchState(tabId, rawNodes)
}

// Guard worker listener so importing pure helpers in Node tests does not crash
if (typeof self !== 'undefined' && typeof self.postMessage === 'function') {
  self.onmessage = (e: MessageEvent) => {
    const { type, payload } = e.data

    if (type === 'PARSE_RAW') {
      const { tabId, rawText, isJsonL, fileSize, requestId } = payload
      const startTime = performance.now()

      try {
        self.postMessage({ type: 'PROGRESS', tabId, requestId, progress: 25, message: '解析 JSON 语法中...' })

        const cleanText = stripBom(rawText)
        let parsedData: any
        let effectiveJsonL = Boolean(isJsonL)
        let autoDetectedJsonL = false

        if (effectiveJsonL) {
          parsedData = parseJsonLLines(cleanText)
        } else {
          try {
            parsedData = JSON.parse(cleanText)
          } catch (primaryErr) {
            if (looksLikeJsonLines(cleanText)) {
              parsedData = parseJsonLLines(cleanText)
              effectiveJsonL = true
              autoDetectedJsonL = true
            } else {
              throw primaryErr
            }
          }
        }

        // Store parsed data inside Worker memory
        dataStore.set(tabId, parsedData)
        filteredDataStore.delete(tabId)
        searchStateStore.delete(tabId)
        expandedPathsStore.set(tabId, new Set(['$']))

        self.postMessage({ type: 'PROGRESS', tabId, requestId, progress: 65, message: '构建统计特征与指标...' })

        const parseTimeMs = Math.round(performance.now() - startTime)
        const stats = computeStatsFast(parsedData, parseTimeMs, fileSize ?? rawText.length)

        self.postMessage({ type: 'PROGRESS', tabId, requestId, progress: 90, message: '生成首屏虚拟树节点...' })

        const flatNodes = buildFlatNodes(parsedData, expandedPathsStore.get(tabId) || new Set(['$']), 0)
        const candidateArrays = extractCandidateArrays(parsedData)
        const initialArrayKey = candidateArrays[0]?.path || '$'
        const initialTable = getTableDataSlice(parsedData, initialArrayKey, 0, DEFAULT_TABLE_PAGE_SIZE)

        self.postMessage({
          type: 'PARSE_SUCCESS',
          tabId,
          requestId,
          payload: {
            stats,
            flatNodes,
            candidateArrays,
            initialTable,
            isJsonL: effectiveJsonL,
            autoDetectedJsonL,
          },
        })
      } catch (err: any) {
        // Clear any stale parsed state so downstream views/export never read outdated data
        dataStore.delete(tabId)
        filteredDataStore.delete(tabId)
        searchStateStore.delete(tabId)
        expandedPathsStore.delete(tabId)

        const detail = parseJsonErrorDetail(rawText, err)
        self.postMessage({
          type: 'PARSE_ERROR',
          tabId,
          requestId,
          payload: {
            error: detail.line
              ? `第 ${detail.line} 行第 ${detail.column} 列语法错误: ${detail.message}`
              : detail.message || 'JSON 解析失败，请检查文件格式',
            detail,
          },
        })
      }
    } else if (type === 'CLEANUP_TAB') {
      const { tabId } = payload
      dataStore.delete(tabId)
      filteredDataStore.delete(tabId)
      expandedPathsStore.delete(tabId)
      searchStateStore.delete(tabId)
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
          const flatNodes = rebuildNodesForTab(tabId, targetData, pathsSet)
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
          const flatNodes = rebuildNodesForTab(tabId, targetData, pathsSet)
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
    } else if (type === 'EXPAND_SUBTREE') {
      const { tabId, path, isFiltered, requestId } = payload
      try {
        const targetData = isFiltered ? filteredDataStore.get(tabId) : dataStore.get(tabId)
        if (targetData !== undefined) {
          const pathsSet = new Set(expandedPathsStore.get(tabId) || ['$'])
          const subtreePaths = collectSubtreePaths(targetData, path)
          subtreePaths.forEach((p) => pathsSet.add(p))
          expandedPathsStore.set(tabId, pathsSet)
          const flatNodes = rebuildNodesForTab(tabId, targetData, pathsSet)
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
    } else if (type === 'COLLAPSE_SUBTREE') {
      const { tabId, path, isFiltered, requestId } = payload
      try {
        const targetData = isFiltered ? filteredDataStore.get(tabId) : dataStore.get(tabId)
        if (targetData !== undefined) {
          const pathsSet = new Set(expandedPathsStore.get(tabId) || ['$'])
          for (const existing of Array.from(pathsSet)) {
            if (
              existing === path ||
              existing.startsWith(`${path}.`) ||
              existing.startsWith(`${path}[`)
            ) {
              pathsSet.delete(existing)
            }
          }
          if (path === '$') pathsSet.add('$')
          expandedPathsStore.set(tabId, pathsSet)
          const flatNodes = rebuildNodesForTab(tabId, targetData, pathsSet)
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
    } else if (type === 'REVEAL_PATH') {
      const { tabId, path, isFiltered, requestId } = payload
      try {
        const targetData = isFiltered ? filteredDataStore.get(tabId) : dataStore.get(tabId)
        if (targetData !== undefined) {
          const pathsSet = new Set(expandedPathsStore.get(tabId) || ['$'])
          addAncestorPathsForReveal(targetData, path, pathsSet)
          expandedPathsStore.set(tabId, pathsSet)
          const flatNodes = rebuildNodesForTab(tabId, targetData, pathsSet)
          self.postMessage({
            type: 'TREE_REBUILT',
            tabId,
            requestId,
            payload: { flatNodes, focusPath: path },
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
          const flatNodes = rebuildNodesForTab(tabId, targetData, pathsSet)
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
      const { tabId, query, options, isFiltered, requestId } = payload
      try {
        const targetData =
          isFiltered && filteredDataStore.has(tabId)
            ? filteredDataStore.get(tabId)
            : dataStore.get(tabId)
        if (targetData === undefined) return

        const result = buildSearchResult(targetData, query, options, tabId)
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
            visibleMatchCount: result.visibleMatchCount,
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

        searchStateStore.delete(tabId)

        if (!path || path.trim() === '' || path.trim() === '$') {
          filteredDataStore.delete(tabId)
          const pathsSet = new Set(['$'])
          expandedPathsStore.set(tabId, pathsSet)
          const flatNodes = buildFlatNodes(rootData, pathsSet, 0)
          const candidateArrays = extractCandidateArrays(rootData)
          const initialArrayKey = candidateArrays[0]?.path || '$'
          const initialTable = getTableDataSlice(rootData, initialArrayKey, 0, DEFAULT_TABLE_PAGE_SIZE)

          self.postMessage({
            type: 'JSONPATH_SUCCESS',
            tabId,
            requestId,
            payload: {
              flatNodes,
              candidateArrays,
              initialTable,
              matchCount: Array.isArray(rootData) ? rootData.length : 1,
              timeMs: Math.round(performance.now() - startTime),
              path: '',
            },
          })
          return
        }

        const trimmedPath = path.trim()
        const result =
          rootData === null || typeof rootData !== 'object'
            ? []
            : JSONPath({
                path: trimmedPath,
                json: rootData,
                ignoreEvalErrors: true,
              })

        filteredDataStore.set(tabId, result)
        expandedPathsStore.set(tabId, new Set(['$']))
        const matchCount = Array.isArray(result) ? result.length : result !== undefined ? 1 : 0
        const flatNodes = buildFlatNodes(result, new Set(['$']), 0)
        const candidateArrays = extractCandidateArrays(result)
        const initialArrayKey = candidateArrays[0]?.path || '$'
        const initialTable = getTableDataSlice(result, initialArrayKey, 0, DEFAULT_TABLE_PAGE_SIZE)
        const timeMs = Math.round(performance.now() - startTime)

        self.postMessage({
          type: 'JSONPATH_SUCCESS',
          tabId,
          requestId,
          payload: {
            flatNodes,
            candidateArrays,
            initialTable,
            matchCount,
            timeMs,
            path: path.trim(),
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
      const { tabId, arrayKey, isFiltered, page = 0, pageSize = DEFAULT_TABLE_PAGE_SIZE, requestId } = payload
      const targetData =
        isFiltered && filteredDataStore.has(tabId)
          ? filteredDataStore.get(tabId)
          : dataStore.get(tabId)
      if (targetData !== undefined) {
        const tableData = getTableDataSlice(targetData, arrayKey, page, pageSize)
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
    } else if (type === 'GENERATE_SCHEMA') {
      const { tabId, language, rootName = 'Root', isFiltered, requestId } = payload as {
        tabId: string
        language: SchemaLanguage
        rootName?: string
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
        const code = generateSchemaCode(targetData, language, rootName)
        self.postMessage({
          type: 'SCHEMA_RESULT',
          tabId,
          requestId,
          payload: { code, language },
        })
      } catch (err: any) {
        self.postMessage({
          type: 'SCHEMA_ERROR',
          tabId,
          requestId,
          payload: { error: err?.message || 'Schema 生成失败' },
        })
      }
    } else if (type === 'EXPORT_TABLE') {
      const { tabId, arrayKey, isFiltered, format, columns, flatten, requestId } = payload as {
        tabId: string
        arrayKey: string
        isFiltered?: boolean
        format: 'csv' | 'json'
        columns?: string[]
        flatten?: boolean
        requestId: number
      }
      try {
        const targetData =
          isFiltered && filteredDataStore.has(tabId)
            ? filteredDataStore.get(tabId)
            : dataStore.get(tabId)
        if (targetData === undefined) throw new Error('当前标签页尚未完成解析')
        const arr = resolveArrayForTable(targetData, arrayKey)
        const content =
          format === 'csv'
            ? exportDataToCsv(arr, columns, Boolean(flatten))
            : JSON.stringify(arr, null, 2)
        self.postMessage({
          type: 'EXPORT_CONTENT_RESULT',
          tabId,
          requestId,
          payload: { content },
        })
      } catch (err: any) {
        self.postMessage({
          type: 'EXPORT_CONTENT_ERROR',
          tabId,
          requestId,
          payload: { error: err?.message || '表格导出失败' },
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
}
