import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  Database,
  FileCode2,
  Loader2,
  ShieldCheck,
  Search,
  ChevronLeft,
  ChevronRight,
  FolderMinus,
  Copy,
  Check,
  X,
} from 'lucide-react'
import { CandidateArray, LargeFileSource, NodeCopyMode, ViewMode, VirtualTreeNode } from '../../types'
import { JsonTableView } from '../TableView/JsonTableView'
import { VirtualJsonTree } from '../TreeView/VirtualJsonTree'
import { copyTextToClipboard, formatFileSize } from '../../services/fileService'
import {
  inspectLargeJsonNode,
  LARGE_TREE_PAGE_SIZE,
  readLargeJsonNodeText,
  readLargeJsonPreview,
  readLargeJsonRows,
  searchLargeJsonFile,
} from '../../services/largeJsonService'
import type { LargeJsonNode, LargeJsonSearchMatch } from '../../services/largeJsonService'

export interface LargeJsonTreeHandle {
  focusSearch: () => void
}

interface LargeJsonTreeProps {
  source: LargeFileSource
  title: string
  fileSize: number
  viewMode: ViewMode
  reloadNonce?: number
  onSwitchViewMode?: (mode: ViewMode) => void
  onNotify?: (type: 'success' | 'error' | 'info' | 'warning', text: string) => void
}

interface PageState {
  pages: Map<number, LargeJsonNode[]>
  total: number
  totalKnown: boolean
  hasMore: boolean
}

const PREVIEW_CHUNK_BYTES = 64 * 1024

function typeLabel(type: LargeJsonNode['type']): string {
  switch (type) {
    case 'object':
      return '对象'
    case 'array':
      return '数组'
    case 'string':
      return '字符串'
    case 'number':
      return '数字'
    case 'boolean':
      return '布尔值'
    case 'null':
      return '空值'
  }
}

function toVirtualNode(node: LargeJsonNode, depth: number, parentId: string | null, expanded: boolean): VirtualTreeNode {
  return {
    id: node.path,
    path: node.path,
    key: node.key,
    value: node.value,
    type: node.type,
    depth,
    childCount: node.childCount ?? 0,
    childCountKnown: node.childCount !== undefined,
    isExpanded: expanded,
    isExpandable: node.isExpandable,
    parentId,
    rawStringPreview: node.preview,
    range: [node.start, node.end],
  }
}

function createPageNode(
  parent: LargeJsonNode,
  offset: number,
  count: number,
  totalKnown: boolean,
  total: number
): VirtualTreeNode {
  const end = totalKnown ? Math.min(total, offset + count) : offset + count
  const pagePath = `${parent.path}::__page__${offset}`
  return {
    id: pagePath,
    path: pagePath,
    key: totalKnown ? `[${offset} ... ${Math.max(offset, end - 1)}]` : `[${offset} ... 更多]`,
    value: undefined,
    type: 'chunk',
    depth: 0,
    childCount: Math.max(0, totalKnown ? total - offset : count),
    isExpanded: false,
    isExpandable: true,
    parentId: parent.path,
    isChunk: true,
    isPlaceholder: true,
    chunkRange: [offset, end],
    childCountKnown: totalKnown,
    range: [parent.start, parent.end],
  }
}

const LargeJsonTreeComponent = forwardRef<LargeJsonTreeHandle, LargeJsonTreeProps>(({
  source,
  title,
  fileSize,
  viewMode,
  reloadNonce = 0,
  onSwitchViewMode,
  onNotify,
}, ref) => {
  const [root, setRoot] = useState<LargeJsonNode | null>(null)
  const [revision, setRevision] = useState(0)
  const [expandedPaths, setExpandedPaths] = useState<Set<string>>(() => new Set(['$']))
  const [error, setError] = useState<string | null>(null)

  // Table state
  const [tableRows, setTableRows] = useState<any[]>([])
  const [tableColumns, setTableColumns] = useState<string[]>([])
  const [tableKey, setTableKey] = useState('root')
  const [tableOffset, setTableOffset] = useState(0)
  const [tableTotal, setTableTotal] = useState(0)
  const [tableTotalKnown, setTableTotalKnown] = useState(false)
  const [tableLoading, setTableLoading] = useState(false)

  // Raw preview offset navigation state
  const [previewOffset, setPreviewOffset] = useState(0)
  const [rawPreview, setRawPreview] = useState('')
  const [previewLoading, setPreviewLoading] = useState(false)

  // Streaming disk search state
  const [diskSearchQuery, setDiskSearchQuery] = useState('')
  const [diskSearchCase, setDiskSearchCase] = useState(false)
  const [diskSearchRegex, setDiskSearchRegex] = useState(false)
  const [diskSearching, setDiskSearching] = useState(false)
  const [diskMatches, setDiskMatches] = useState<LargeJsonSearchMatch[]>([])
  const [diskSearchTruncated, setDiskSearchTruncated] = useState(false)
  const [diskSearchPanelOpen, setDiskSearchPanelOpen] = useState(false)
  const [diskSearchError, setDiskSearchError] = useState<string | null>(null)

  const pageCacheRef = useRef(new Map<string, PageState>())
  const nodeRegistryRef = useRef(new Map<string, LargeJsonNode>())
  const pagePlaceholderRef = useRef(new Map<string, { parentPath: string; offset: number }>())
  const nodeRequestTokenRef = useRef(new Map<string, number>())
  const loadingKeysRef = useRef(new Set<string>())
  const tableRequestTokenRef = useRef(0)
  const diskSearchInputRef = useRef<HTMLInputElement>(null)

  useImperativeHandle(
    ref,
    () => ({
      focusSearch: () => {
        if (viewMode !== 'tree') {
          onSwitchViewMode?.('tree')
          setTimeout(() => {
            diskSearchInputRef.current?.focus()
            diskSearchInputRef.current?.select()
          }, 40)
        } else {
          diskSearchInputRef.current?.focus()
          diskSearchInputRef.current?.select()
        }
      },
    }),
    [viewMode, onSwitchViewMode]
  )

  const forceRender = useCallback(() => setRevision((value) => value + 1), [])

  const loadPage = useCallback(
    async (parent: LargeJsonNode, offset: number) => {
      const cache = pageCacheRef.current.get(parent.path)
      if (cache?.pages.has(offset)) return

      const loadingKey = `${parent.path}:${offset}`
      if (loadingKeysRef.current.has(loadingKey)) return
      loadingKeysRef.current.add(loadingKey)

      const nextToken = (nodeRequestTokenRef.current.get(loadingKey) || 0) + 1
      nodeRequestTokenRef.current.set(loadingKey, nextToken)

      try {
        const result = await inspectLargeJsonNode(
          source,
          parent.start,
          parent.end,
          offset,
          LARGE_TREE_PAGE_SIZE,
          source.isJsonL && parent.path === '$',
          parent.path,
          parent.key
        )
        if (nodeRequestTokenRef.current.get(loadingKey) !== nextToken) return

        const nextCache = cache || {
          pages: new Map<number, LargeJsonNode[]>(),
          total: 0,
          totalKnown: false,
          hasMore: false,
        }
        nextCache.pages.set(offset, result.children)
        nextCache.total = result.totalChildren
        nextCache.totalKnown = result.totalChildrenKnown
        nextCache.hasMore = result.hasMore
        pageCacheRef.current.set(parent.path, nextCache)

        const resolvedParent = { ...parent, ...result.root, path: parent.path, key: parent.key }
        nodeRegistryRef.current.set(parent.path, resolvedParent)
        result.children.forEach((child) => nodeRegistryRef.current.set(child.path, child))
        if (parent.path === '$') setRoot(resolvedParent)
        setError(null)
        forceRender()
      } catch (err: any) {
        setError(err?.message || '无法按需读取 JSON 节点')
      } finally {
        loadingKeysRef.current.delete(loadingKey)
      }
    },
    [forceRender, source]
  )

  useEffect(() => {
    pageCacheRef.current.clear()
    nodeRegistryRef.current.clear()
    pagePlaceholderRef.current.clear()
    loadingKeysRef.current.clear()
    nodeRequestTokenRef.current.clear()
    tableRequestTokenRef.current += 1
    setRoot(null)
    setError(null)
    setTableRows([])
    setTableColumns([])
    setTableOffset(0)
    setTableTotal(0)
    setTableTotalKnown(false)
    setTableLoading(false)
    setPreviewOffset(0)
    setRawPreview('')
    setDiskMatches([])
    setDiskSearchPanelOpen(false)
    setDiskSearchError(null)
    setExpandedPaths(new Set(['$']))

    const seed: LargeJsonNode = {
      key: 'root',
      path: '$',
      type: source.isJsonL ? 'array' : 'object',
      start: 0,
      end: source.fileSize,
      size: source.fileSize,
      isExpandable: true,
    }
    nodeRegistryRef.current.set('$', seed)
    void loadPage(seed, 0)
  }, [loadPage, source.filePath, source.fileSize, source.isJsonL, reloadNonce])

  const getNode = useCallback((node: LargeJsonNode): LargeJsonNode => {
    return nodeRegistryRef.current.get(node.path) || node
  }, [])

  const visibleNodes = useMemo(() => {
    pagePlaceholderRef.current.clear()
    if (!root) return []

    const result: VirtualTreeNode[] = []
    const visit = (rawNode: LargeJsonNode, depth: number, parentId: string | null) => {
      const node = getNode(rawNode)
      const expanded = expandedPaths.has(node.path)
      result.push(toVirtualNode(node, depth, parentId, expanded))
      if (!expanded || !node.isExpandable) return

      const pageState = pageCacheRef.current.get(node.path)
      if (!pageState) return

      const offsets = Array.from(pageState.pages.keys()).sort((a, b) => a - b)
      let cursor = 0
      let hasGap = false
      for (const offset of offsets) {
        const page = pageState.pages.get(offset) || []
        if (offset > cursor) {
          const gapNode = createPageNode(node, cursor, offset - cursor, pageState.totalKnown, pageState.total)
          gapNode.depth = depth + 1
          pagePlaceholderRef.current.set(gapNode.path, { parentPath: node.path, offset: cursor })
          result.push(gapNode)
          hasGap = true
          break
        }
        for (const child of page) {
          visit(child, depth + 1, node.path)
        }
        cursor = Math.max(cursor, offset + page.length)
      }

      if (!hasGap && pageState.hasMore) {
        const pageNode = createPageNode(node, cursor, LARGE_TREE_PAGE_SIZE, pageState.totalKnown, pageState.total)
        pageNode.depth = depth + 1
        pagePlaceholderRef.current.set(pageNode.path, { parentPath: node.path, offset: cursor })
        result.push(pageNode)
      }
    }

    visit(root, 0, null)
    return result
  }, [expandedPaths, getNode, revision, root])

  const handleToggleNode = useCallback(
    (virtualNode: VirtualTreeNode) => {
      const placeholder = pagePlaceholderRef.current.get(virtualNode.path)
      if (placeholder) {
        const parent = nodeRegistryRef.current.get(placeholder.parentPath)
        if (parent) void loadPage(parent, placeholder.offset)
        return
      }

      const node = nodeRegistryRef.current.get(virtualNode.path)
      if (!node || !node.isExpandable) return
      setExpandedPaths((previous) => {
        const next = new Set(previous)
        if (next.has(node.path)) next.delete(node.path)
        else next.add(node.path)
        return next
      })

      if (!expandedPaths.has(node.path) && !pageCacheRef.current.get(node.path)?.pages.has(0)) {
        void loadPage(node, 0)
      }
    },
    [expandedPaths, loadPage]
  )

  const rootChildren = useMemo(() => {
    return pageCacheRef.current.get('$')?.pages.get(0) || []
  }, [revision])

  const candidateArrays = useMemo<CandidateArray[]>(() => {
    if (!root) return []
    const base: CandidateArray[] =
      root.type === 'array'
        ? [
            {
              key: 'root',
              path: '$',
              label: `根列表 (${root.childCount !== undefined ? root.childCount.toLocaleString() : '按需加载'})`,
              count: root.childCount || 0,
            },
          ]
        : rootChildren
            .filter((node) => node.type === 'array')
            .map((node) => ({
              key: node.path,
              path: node.path,
              label: `${String(node.key)} (${node.childCount !== undefined ? node.childCount.toLocaleString() : '按需加载'})`,
              count: node.childCount || 0,
            }))

    // Include currently selected nested array opened from Tree View if not already in top-level candidates
    if (tableKey && tableKey !== 'root' && !base.some((c) => c.key === tableKey)) {
      const nestedNode = nodeRegistryRef.current.get(tableKey)
      if (nestedNode && nestedNode.type === 'array') {
        base.unshift({
          key: nestedNode.path,
          path: nestedNode.path,
          label: `${nestedNode.path.replace(/^\$\./, '')} (${
            nestedNode.childCount !== undefined ? nestedNode.childCount.toLocaleString() : '按需加载'
          })`,
          count: nestedNode.childCount || 0,
        })
      }
    }

    return base
  }, [root, rootChildren, tableKey])

  const loadTableRows = useCallback(
    async (key: string, offset = 0) => {
      const tableNode = key === 'root' ? root : nodeRegistryRef.current.get(key)
      if (!tableNode) return
      const requestToken = ++tableRequestTokenRef.current
      setTableLoading(true)
      try {
        const result = await readLargeJsonRows(
          source,
          tableNode.start,
          tableNode.end,
          offset,
          LARGE_TREE_PAGE_SIZE,
          key === 'root' && source.isJsonL,
          tableNode.path,
          tableNode.key
        )
        if (requestToken !== tableRequestTokenRef.current) return
        setTableRows(result.rows)
        setTableColumns(result.columns)
        setTableOffset(offset)
        setTableTotal(result.totalRows)
        setTableTotalKnown(result.totalRowsKnown)
        setError(null)
      } catch (err: any) {
        if (requestToken !== tableRequestTokenRef.current) return
        setError(err?.message || '无法读取表格数据')
      } finally {
        if (requestToken === tableRequestTokenRef.current) setTableLoading(false)
      }
    },
    [root, source]
  )

  useEffect(() => {
    if (viewMode !== 'table' || candidateArrays.length === 0) return
    const firstKey = candidateArrays[0].key
    setTableKey((previous) => {
      if (candidateArrays.some((item) => item.key === previous)) return previous
      setTableOffset(0)
      return firstKey
    })
  }, [candidateArrays, viewMode])

  useEffect(() => {
    if (viewMode === 'table' && tableKey && candidateArrays.some((item) => item.key === tableKey)) {
      void loadTableRows(tableKey, tableOffset)
    }
  }, [candidateArrays, loadTableRows, tableKey, tableOffset, viewMode])

  useEffect(() => {
    if (viewMode !== 'editor' || !source) return
    let cancelled = false
    setPreviewLoading(true)
    void readLargeJsonPreview(source, previewOffset, PREVIEW_CHUNK_BYTES)
      .then((preview) => {
        if (!cancelled) {
          setRawPreview(preview)
          setPreviewLoading(false)
        }
      })
      .catch((err: any) => {
        if (!cancelled) {
          setRawPreview(`无法读取预览：${err?.message || '未知错误'}`)
          setPreviewLoading(false)
        }
      })
    return () => {
      cancelled = true
    }
  }, [source, viewMode, previewOffset])

  const handleCopyNodeJson = useCallback(
    async (node: VirtualTreeNode, mode: NodeCopyMode): Promise<string> => {
      if (node.isPlaceholder) {
        throw new Error('请先点击展开加载该分页后再复制具体节点')
      }
      if (!node.range) {
        throw new Error('当前节点不支持读取字节范围')
      }
      return readLargeJsonNodeText(source, node.range[0], node.range[1], mode, node.key)
    },
    [source]
  )

  const handleRunDiskSearch = useCallback(async () => {
    const q = diskSearchQuery.trim()
    if (!q) {
      setDiskMatches([])
      setDiskSearchPanelOpen(false)
      setDiskSearchError(null)
      return
    }
    setDiskSearching(true)
    setDiskSearchError(null)
    setDiskSearchPanelOpen(true)
    try {
      const res = await searchLargeJsonFile(source, q, {
        caseSensitive: diskSearchCase,
        isRegex: diskSearchRegex,
        maxMatches: 200,
      })
      setDiskMatches(res.matches)
      setDiskSearchTruncated(res.truncated)
    } catch (err: any) {
      setDiskSearchError(err?.message || '磁盘搜索失败')
      setDiskMatches([])
    } finally {
      setDiskSearching(false)
    }
  }, [diskSearchQuery, diskSearchCase, diskSearchRegex, source])

  const handleOpenArrayInTable = useCallback(
    (arrayPath: string) => {
      const nextKey = arrayPath === '$' ? 'root' : arrayPath
      setTableKey(nextKey)
      setTableOffset(0)
      onSwitchViewMode?.('table')
    },
    [onSwitchViewMode]
  )

  const handleJumpToMatchOffset = useCallback(
    (byteOffset: number) => {
      const aligned = Math.max(0, byteOffset - 1024)
      setPreviewOffset(aligned)
      onSwitchViewMode?.('editor')
    },
    [onSwitchViewMode]
  )

  if (!root) {
    return (
      <div className="h-full flex flex-col items-center justify-center gap-3 text-gray-500 dark:text-gray-400">
        <Loader2 className="w-7 h-7 animate-spin" style={{ color: 'var(--accent-primary)' }} />
        <span className="text-xs">正在从磁盘建立按需索引… {title}</span>
        {error && <span className="text-xs text-rose-500">{error}</span>}
      </div>
    )
  }

  if (viewMode === 'table') {
    return (
      <div className="h-full flex flex-col relative">
        <LargeFileBanner fileSize={fileSize} message="表格分页按需读取，单次最多载入 200 行。" />
        <div className="flex items-center justify-end gap-2 px-3 py-1.5 bg-gray-50 dark:bg-[#202024] border-b border-gray-200 dark:border-[#2d2d32] text-[11px] text-gray-500 dark:text-gray-400">
          <span>
            第 {Math.floor(tableOffset / LARGE_TREE_PAGE_SIZE) + 1} 页 ·{' '}
            {tableTotalKnown
              ? `${tableTotal.toLocaleString()} 行`
              : `${Math.max(tableTotal, tableOffset + tableRows.length).toLocaleString()}+ 行`}
          </span>
          <button
            disabled={tableOffset === 0 || tableLoading}
            onClick={() => setTableOffset((offset) => Math.max(0, offset - LARGE_TREE_PAGE_SIZE))}
            className="px-2 py-0.5 rounded border border-gray-300 dark:border-[#3a3a40] disabled:opacity-40"
          >
            上一页
          </button>
          <button
            disabled={
              tableLoading ||
              (tableTotalKnown ? tableOffset + LARGE_TREE_PAGE_SIZE >= tableTotal : tableRows.length < LARGE_TREE_PAGE_SIZE)
            }
            onClick={() => setTableOffset((offset) => offset + LARGE_TREE_PAGE_SIZE)}
            className="px-2 py-0.5 rounded border border-gray-300 dark:border-[#3a3a40] disabled:opacity-40"
          >
            下一页
          </button>
        </div>
        {tableLoading && (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-white/60 dark:bg-[#18181b]/60">
            <Loader2 className="w-6 h-6 animate-spin" style={{ color: 'var(--accent-primary)' }} />
          </div>
        )}
        <div className="flex-1 min-h-0">
          <JsonTableView
            tabTitle={title}
            candidateArrays={candidateArrays}
            selectedArrayKey={tableKey}
            rows={tableRows}
            columns={tableColumns}
            onNotify={onNotify}
            onSelectArrayKey={(key) => {
              if (key !== tableKey) {
                setTableKey(key)
                setTableOffset(0)
              }
            }}
          />
        </div>
      </div>
    )
  }

  if (viewMode === 'stats') {
    return (
      <LargeFileStats
        title={title}
        fileSize={fileSize}
        root={root}
        loadedPages={pageCacheRef.current.size}
      />
    )
  }

  if (viewMode === 'editor') {
    return (
      <LargeFileRawPreview
        title={title}
        fileSize={fileSize}
        preview={rawPreview}
        offset={previewOffset}
        loading={previewLoading}
        highlightQuery={diskSearchQuery}
        highlightCaseSensitive={diskSearchCase}
        highlightIsRegex={diskSearchRegex}
        onChangeOffset={setPreviewOffset}
      />
    )
  }

  return (
    <div className="h-full flex flex-col relative">
      <LargeFileBanner fileSize={fileSize} message="节点按需读取；支持流式磁盘全文检索与字节偏移预览。" />

      {/* Large-File Streaming Disk Search + Collapse Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 bg-gray-50 dark:bg-[#202024] border-b border-gray-200 dark:border-[#2d2d32] text-xs">
        <div className="flex items-center space-x-1.5 flex-1 min-w-[260px]">
          <div className="relative flex-1 max-w-md flex items-center">
            <Search className="absolute left-2.5 w-3.5 h-3.5 text-gray-400 pointer-events-none" />
            <input
              ref={diskSearchInputRef}
              type="text"
              value={diskSearchQuery}
              onChange={(e) => setDiskSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleRunDiskSearch()
              }}
              placeholder="大文件流式磁盘搜索 (4MB 分块扫描，回车开始)..."
              className="w-full h-7 pl-8 pr-7 text-xs bg-white dark:bg-[#18181b] text-gray-900 dark:text-gray-200 rounded-md border border-gray-300 dark:border-[#383840] focus:outline-none focus:border-accent"
            />
            {diskSearchQuery && (
              <button
                onClick={() => {
                  setDiskSearchQuery('')
                  setDiskMatches([])
                  setDiskSearchPanelOpen(false)
                }}
                className="absolute right-1.5 text-gray-400 hover:text-gray-700 dark:hover:text-gray-200"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          <button
            onClick={() => setDiskSearchCase((v) => !v)}
            style={{
              backgroundColor: diskSearchCase ? 'var(--accent-primary)' : undefined,
              color: diskSearchCase ? '#ffffff' : undefined,
            }}
            className="px-1.5 py-1 rounded text-[11px] font-mono border border-gray-300 dark:border-[#383840] bg-white dark:bg-[#18181b] text-gray-600 dark:text-gray-300"
            title="区分大小写"
          >
            Aa
          </button>
          <button
            onClick={() => setDiskSearchRegex((v) => !v)}
            style={{
              backgroundColor: diskSearchRegex ? 'var(--accent-primary)' : undefined,
              color: diskSearchRegex ? '#ffffff' : undefined,
            }}
            className="px-1.5 py-1 rounded text-[11px] font-mono border border-gray-300 dark:border-[#383840] bg-white dark:bg-[#18181b] text-gray-600 dark:text-gray-300"
            title="正则表达式"
          >
            .*
          </button>
          <button
            onClick={() => void handleRunDiskSearch()}
            disabled={diskSearching || !diskSearchQuery.trim()}
            style={{ backgroundColor: 'var(--accent-primary)' }}
            className="px-2.5 py-1 rounded text-white text-[11px] font-medium disabled:opacity-40 flex items-center space-x-1"
          >
            {diskSearching ? <Loader2 className="w-3 h-3 animate-spin" /> : <Search className="w-3 h-3" />}
            <span>{diskSearching ? '扫描中...' : '磁盘搜索'}</span>
          </button>
        </div>

        <button
          onClick={() => setExpandedPaths(new Set(['$']))}
          className="flex items-center space-x-1 px-2 py-1 rounded bg-white dark:bg-[#28282c] hover:bg-gray-100 dark:hover:bg-[#323238] text-gray-700 dark:text-gray-300 text-[11px] border border-gray-300 dark:border-[#383840]"
          title="折叠到根节点"
        >
          <FolderMinus className="w-3 h-3 text-amber-500" />
          <span>全折叠</span>
        </button>
      </div>

      {/* Streaming Disk Search Results Drawer */}
      {diskSearchPanelOpen && (
        <div className="max-h-52 border-b border-gray-200 dark:border-[#303038] bg-gray-50 dark:bg-[#1b1b1f] flex flex-col">
          <div className="flex items-center justify-between px-3 py-1.5 border-b border-gray-200 dark:border-[#2a2a32] text-[11px]">
            <span className="font-semibold text-gray-700 dark:text-gray-200">
              {diskSearching
                ? '正在流式扫描磁盘文件...'
                : diskSearchError
                ? `搜索出错: ${diskSearchError}`
                : `磁盘搜索命中 ${diskMatches.length} 处${diskSearchTruncated ? '（已达单次 200 条上限）' : ''}`}
            </span>
            <button
              onClick={() => setDiskSearchPanelOpen(false)}
              className="text-gray-400 hover:text-gray-700 dark:hover:text-gray-200"
            >
              关闭
            </button>
          </div>
          {!diskSearching && !diskSearchError && (
            <div className="overflow-auto custom-scrollbar divide-y divide-gray-200/70 dark:divide-[#27272e] text-xs font-mono">
              {diskMatches.length === 0 ? (
                <div className="p-3 text-gray-400 text-center">未找到匹配内容</div>
              ) : (
                diskMatches.map((m, idx) => (
                  <button
                    key={`${m.offset}-${idx}`}
                    onClick={() => handleJumpToMatchOffset(m.offset)}
                    className="w-full text-left px-3 py-1.5 hover:bg-blue-50 dark:hover:bg-blue-500/10 flex items-center justify-between gap-3"
                  >
                    <span className="truncate text-gray-700 dark:text-gray-300">{m.snippet}</span>
                    <span className="flex-shrink-0 text-[10px] text-gray-400">
                      行 {m.lineNumber.toLocaleString()} · 偏移 {formatFileSize(m.offset)} →
                    </span>
                  </button>
                ))
              )}
            </div>
          )}
        </div>
      )}

      {error && (
        <div className="px-3 py-1.5 bg-rose-50 dark:bg-rose-950/30 border-b border-rose-200 dark:border-rose-800/50 text-xs text-rose-600 dark:text-rose-300 flex items-center gap-1.5">
          <AlertCircle className="w-3.5 h-3.5" />
          <span className="truncate">{error}</span>
          <button onClick={() => setError(null)} className="ml-auto text-[11px] underline">
            关闭
          </button>
        </div>
      )}
      <div className="flex-1 min-h-0">
        <VirtualJsonTree
          nodes={visibleNodes}
          onToggleNode={handleToggleNode}
          onOpenArrayInTable={handleOpenArrayInTable}
          onCopyNodeJson={handleCopyNodeJson}
        />
      </div>
    </div>
  )
})

LargeJsonTreeComponent.displayName = 'LargeJsonTree'

const LargeFileBanner: React.FC<{ fileSize: number; message: string }> = ({ fileSize, message }) => (
  <div className="flex items-center gap-2 px-3 py-1.5 bg-indigo-50 dark:bg-indigo-950/25 border-b border-indigo-200 dark:border-indigo-800/40 text-[11px] text-indigo-700 dark:text-indigo-300 select-none">
    <ShieldCheck className="w-3.5 h-3.5 flex-shrink-0" />
    <span className="font-semibold">大文件按需模式</span>
    <span className="text-indigo-500/80 dark:text-indigo-300/70">
      {formatFileSize(fileSize)} · {message}
    </span>
  </div>
)

const LargeFileStats: React.FC<{ title: string; fileSize: number; root: LargeJsonNode; loadedPages: number }> = ({
  title,
  fileSize,
  root,
  loadedPages,
}) => (
  <div className="h-full overflow-auto p-6 bg-gray-50 dark:bg-[#18181b] text-gray-800 dark:text-gray-200">
    <div className="max-w-3xl mx-auto space-y-4">
      <div className="flex items-center gap-2">
        <Database className="w-5 h-5" style={{ color: 'var(--accent-primary)' }} />
        <h2 className="text-sm font-semibold">大文件结构信息</h2>
      </div>
      <p className="text-xs text-gray-500 dark:text-gray-400">{title} 使用磁盘范围扫描，不创建完整内存 AST。</p>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <InfoCard label="文件大小" value={formatFileSize(fileSize)} />
        <InfoCard label="根类型" value={typeLabel(root.type)} />
        <InfoCard label="根层级" value={root.childCount !== undefined ? root.childCount.toLocaleString() : '按需扫描'} />
        <InfoCard label="已缓存节点页" value={String(loadedPages)} />
      </div>
      <div className="rounded-xl border border-indigo-200 dark:border-indigo-800/40 bg-indigo-50/70 dark:bg-indigo-950/20 px-4 py-3 text-xs text-indigo-700 dark:text-indigo-300 leading-relaxed">
        当前统计优先展示可立即获得的根层级信息。深入节点、流式磁盘搜索或表格翻页时，应用会按需从磁盘读取对应字节窗口，始终保持极低内存占用。
      </div>
    </div>
  </div>
)

const InfoCard: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div className="rounded-xl border border-gray-200 dark:border-[#303036] bg-white dark:bg-[#202024] px-3 py-3">
    <div className="text-[11px] text-gray-400 dark:text-gray-500">{label}</div>
    <div className="mt-1 text-sm font-semibold font-mono truncate">{value}</div>
  </div>
)

const LargeFileRawPreview: React.FC<{
  title: string
  fileSize: number
  preview: string
  offset: number
  loading: boolean
  highlightQuery?: string
  highlightCaseSensitive?: boolean
  highlightIsRegex?: boolean
  onChangeOffset: (nextOffset: number) => void
}> = ({
  title,
  fileSize,
  preview,
  offset,
  loading,
  highlightQuery,
  highlightCaseSensitive = false,
  highlightIsRegex = false,
  onChangeOffset,
}) => {
  const [copied, setCopied] = useState(false)
  const [percentInput, setPercentInput] = useState('0')

  const maxOffset = Math.max(0, fileSize - PREVIEW_CHUNK_BYTES)
  const endOffset = Math.min(fileSize, offset + PREVIEW_CHUNK_BYTES)
  const pct =
    maxOffset <= 0
      ? 100
      : Math.min(100, Math.max(0, Math.round((offset / maxOffset) * 100)))

  useEffect(() => {
    setPercentInput(String(pct))
  }, [pct])

  const renderedPreview = useMemo(() => {
    if (!preview) return null
    const q = highlightQuery?.trim()
    if (!q) return preview
    try {
      const pattern = highlightIsRegex ? q : q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      const regex = new RegExp(pattern, highlightCaseSensitive ? 'g' : 'gi')
      const parts: React.ReactNode[] = []
      let lastIdx = 0
      let match: RegExpExecArray | null
      let count = 0
      while ((match = regex.exec(preview)) !== null) {
        if (match[0].length === 0) {
          regex.lastIndex++
          continue
        }
        if (match.index > lastIdx) {
          parts.push(preview.slice(lastIdx, match.index))
        }
        parts.push(
          <mark
            key={`hl-${count++}`}
            className="bg-amber-400/45 dark:bg-amber-500/45 text-amber-950 dark:text-amber-100 rounded px-0.5 font-semibold"
          >
            {match[0]}
          </mark>
        )
        lastIdx = match.index + match[0].length
        if (count >= 250) break
      }
      if (parts.length === 0) return preview
      if (lastIdx < preview.length) parts.push(preview.slice(lastIdx))
      return <>{parts}</>
    } catch {
      return preview
    }
  }, [preview, highlightQuery, highlightCaseSensitive, highlightIsRegex])

  const handleCopyChunk = async () => {
    if (!preview) return
    await copyTextToClipboard(preview)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  return (
    <div className="h-full flex flex-col bg-gray-50 dark:bg-[#1e1e1e]">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-gray-200 dark:border-[#333338] text-xs text-gray-600 dark:text-gray-300 bg-gray-100 dark:bg-[#242428] select-none">
        <div className="flex items-center gap-2">
          <FileCode2 className="w-4 h-4 text-amber-500" />
          <span className="font-semibold">大文件字节窗口预览</span>
          <span className="text-gray-500 dark:text-gray-400 font-mono text-[11px]">
            {formatFileSize(offset)} ~ {formatFileSize(endOffset)} / {formatFileSize(fileSize)} ({pct}%)
          </span>
        </div>

        <div className="flex items-center space-x-1.5 text-[11px]">
          <button
            disabled={offset === 0 || loading}
            onClick={() => onChangeOffset(0)}
            className="px-2 py-0.5 rounded border border-gray-300 dark:border-[#3e3e48] bg-white dark:bg-[#2c2c32] disabled:opacity-40"
          >
            开头
          </button>
          <button
            disabled={offset === 0 || loading}
            onClick={() => onChangeOffset(Math.max(0, offset - PREVIEW_CHUNK_BYTES))}
            className="p-1 rounded border border-gray-300 dark:border-[#3e3e48] bg-white dark:bg-[#2c2c32] disabled:opacity-40"
            title="上一块 (64 KB)"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              const p = Math.max(0, Math.min(100, Number(percentInput) || 0))
              onChangeOffset(Math.min(maxOffset, Math.floor((maxOffset * p) / 100)))
            }}
            className="flex items-center space-x-1"
          >
            <input
              type="number"
              min={0}
              max={100}
              value={percentInput}
              onChange={(e) => setPercentInput(e.target.value)}
              className="w-12 px-1.5 py-0.5 text-center font-mono rounded border border-gray-300 dark:border-[#3e3e48] bg-white dark:bg-[#18181b]"
            />
            <span>%</span>
          </form>
          <button
            disabled={endOffset >= fileSize || loading}
            onClick={() => onChangeOffset(Math.min(maxOffset, offset + PREVIEW_CHUNK_BYTES))}
            className="p-1 rounded border border-gray-300 dark:border-[#3e3e48] bg-white dark:bg-[#2c2c32] disabled:opacity-40"
            title="下一块 (64 KB)"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
          <button
            disabled={endOffset >= fileSize || loading}
            onClick={() => onChangeOffset(maxOffset)}
            className="px-2 py-0.5 rounded border border-gray-300 dark:border-[#3e3e48] bg-white dark:bg-[#2c2c32] disabled:opacity-40"
          >
            末尾
          </button>
          <button
            onClick={() => void handleCopyChunk()}
            disabled={!preview}
            className="flex items-center space-x-1 px-2 py-0.5 rounded border border-gray-300 dark:border-[#3e3e48] bg-white dark:bg-[#2c2c32]"
          >
            {copied ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
            <span>{copied ? '已复制' : '复制当前块'}</span>
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-auto relative custom-scrollbar">
        {loading && (
          <div className="absolute inset-0 bg-white/50 dark:bg-black/40 flex items-center justify-center z-10">
            <Loader2 className="w-5 h-5 animate-spin" style={{ color: 'var(--accent-primary)' }} />
          </div>
        )}
        <pre className="p-4 text-xs font-mono whitespace-pre-wrap break-all text-gray-700 dark:text-gray-300 select-text leading-relaxed">
          {renderedPreview || `正在读取 ${title}…`}
        </pre>
      </div>
    </div>
  )
}

export const LargeJsonTree = React.memo(LargeJsonTreeComponent)
