import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlertCircle, Database, FileCode2, Loader2, RefreshCw, ShieldCheck } from 'lucide-react'
import { CandidateArray, LargeFileSource, ViewMode, VirtualTreeNode } from '../../types'
import { JsonTableView } from '../TableView/JsonTableView'
import { VirtualJsonTree } from '../TreeView/VirtualJsonTree'
import { formatFileSize } from '../../services/fileService'
import {
  inspectLargeJsonNode,
  LARGE_TREE_PAGE_SIZE,
  readLargeJsonPreview,
  readLargeJsonRows,
} from '../../services/largeJsonService'
import type { LargeJsonNode } from '../../services/largeJsonService'

interface LargeJsonTreeProps {
  source: LargeFileSource
  title: string
  fileSize: number
  viewMode: ViewMode
}

interface PageState {
  pages: Map<number, LargeJsonNode[]>
  total: number
  totalKnown: boolean
  hasMore: boolean
}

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

function createPageNode(parent: LargeJsonNode, offset: number, count: number, totalKnown: boolean, total: number): VirtualTreeNode {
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
    chunkRange: [offset, end],
    childCountKnown: totalKnown,
    range: [parent.start, parent.end],
  }
}

const LargeJsonTreeComponent: React.FC<LargeJsonTreeProps> = ({ source, title, fileSize, viewMode }) => {
  const [root, setRoot] = useState<LargeJsonNode | null>(null)
  const [revision, setRevision] = useState(0)
  const [expandedPaths, setExpandedPaths] = useState<Set<string>>(() => new Set(['$']))
  const [loadingKeys, setLoadingKeys] = useState<Set<string>>(() => new Set())
  const [error, setError] = useState<string | null>(null)
  const [tableRows, setTableRows] = useState<any[]>([])
  const [tableColumns, setTableColumns] = useState<string[]>([])
  const [tableKey, setTableKey] = useState('root')
  const [tableOffset, setTableOffset] = useState(0)
  const [tableTotal, setTableTotal] = useState(0)
  const [tableTotalKnown, setTableTotalKnown] = useState(false)
  const [tableLoading, setTableLoading] = useState(false)
  const [rawPreview, setRawPreview] = useState('')

  const pageCacheRef = useRef(new Map<string, PageState>())
  const nodeRegistryRef = useRef(new Map<string, LargeJsonNode>())
  const pagePlaceholderRef = useRef(new Map<string, { parentPath: string; offset: number }>())
  const requestTokenRef = useRef(0)
  const loadingKeysRef = useRef(new Set<string>())
  const tableRequestTokenRef = useRef(0)

  const forceRender = useCallback(() => setRevision((value) => value + 1), [])

  const setLoading = useCallback((key: string, value: boolean) => {
    if (value) loadingKeysRef.current.add(key)
    else loadingKeysRef.current.delete(key)
    setLoadingKeys((previous) => {
      const next = new Set(previous)
      if (value) next.add(key)
      else next.delete(key)
      return next
    })
  }, [])

  const loadPage = useCallback(
    async (parent: LargeJsonNode, offset: number) => {
      const cache = pageCacheRef.current.get(parent.path)
      if (cache?.pages.has(offset)) return

      const loadingKey = `${parent.path}:${offset}`
      if (loadingKeysRef.current.has(loadingKey)) return
      setLoading(loadingKey, true)
      const requestToken = ++requestTokenRef.current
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
        if (requestToken < requestTokenRef.current && parent.path === '$') return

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
        setLoading(loadingKey, false)
      }
    },
    [forceRender, setLoading, source]
  )

  useEffect(() => {
    pageCacheRef.current.clear()
    nodeRegistryRef.current.clear()
    pagePlaceholderRef.current.clear()
    loadingKeysRef.current.clear()
    tableRequestTokenRef.current += 1
    setLoadingKeys(new Set())
    setRoot(null)
    setError(null)
    setTableRows([])
    setTableColumns([])
    setTableOffset(0)
    setTableTotal(0)
    setTableTotalKnown(false)
    setTableLoading(false)
    setRawPreview('')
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
  }, [loadPage, source.filePath, source.file, source.fileSize, source.isJsonL])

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
    if (root.type === 'array') {
      return [
        {
          key: 'root',
          label: `根列表 (${root.childCount !== undefined ? root.childCount.toLocaleString() : '持续加载'})`,
          count: root.childCount || 0,
        },
      ]
    }
    return rootChildren
      .filter((node) => node.type === 'array')
      .map((node) => ({
        key: node.path,
        label: `${String(node.key)} (${node.childCount !== undefined ? node.childCount.toLocaleString() : '持续加载'})`,
        count: node.childCount || 0,
      }))
  }, [root, rootChildren])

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
    setTableKey((previous) => (candidateArrays.some((item) => item.key === previous) ? previous : firstKey))
  }, [candidateArrays, viewMode])

  useEffect(() => {
    if (viewMode === 'table' && tableKey && candidateArrays.some((item) => item.key === tableKey)) {
      void loadTableRows(tableKey, tableOffset)
    }
  }, [candidateArrays, loadTableRows, tableKey, tableOffset, viewMode])

  useEffect(() => {
    if (viewMode !== 'editor' || !source) return
    let cancelled = false
    void readLargeJsonPreview(source).then((preview) => {
      if (!cancelled) setRawPreview(preview)
    }).catch((err: any) => {
      if (!cancelled) setRawPreview(`无法读取预览：${err?.message || '未知错误'}`)
    })
    return () => {
      cancelled = true
    }
  }, [source, viewMode])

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
        <LargeFileBanner fileSize={fileSize} message="表格分页读取，单次最多载入 200 行。" />
        <div className="flex items-center justify-end gap-2 px-3 py-1.5 bg-gray-50 dark:bg-[#202024] border-b border-gray-200 dark:border-[#2d2d32] text-[11px] text-gray-500 dark:text-gray-400">
          <span>
            第 {Math.floor(tableOffset / LARGE_TREE_PAGE_SIZE) + 1} 页 · {tableTotalKnown ? `${tableTotal.toLocaleString()} 行` : `${Math.max(tableTotal, tableOffset + tableRows.length).toLocaleString()}+ 行`}
          </span>
          <button
            disabled={tableOffset === 0 || tableLoading}
            onClick={() => setTableOffset((offset) => Math.max(0, offset - LARGE_TREE_PAGE_SIZE))}
            className="px-2 py-0.5 rounded border border-gray-300 dark:border-[#3a3a40] disabled:opacity-40"
          >
            上一页
          </button>
          <button
            disabled={tableLoading || (tableTotalKnown ? tableOffset + LARGE_TREE_PAGE_SIZE >= tableTotal : tableRows.length < LARGE_TREE_PAGE_SIZE)}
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
            candidateArrays={candidateArrays}
            rows={tableRows}
            columns={tableColumns}
            onSelectArrayKey={(key) => {
              setTableKey(key)
              setTableOffset(0)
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
    return <LargeFileRawPreview title={title} fileSize={fileSize} preview={rawPreview} />
  }

  if (viewMode === 'diff') {
    return <LargeFileUnavailable title="超大文件暂不执行全量 Diff" detail="Diff 需要同时构建两份完整 JSON 对象，会违背大文件模式的内存边界。" />
  }

  return (
    <div className="h-full flex flex-col relative">
      <LargeFileBanner fileSize={fileSize} message="节点按需读取；展开或点击“更多”时才访问对应字节范围。" />
      {error && (
        <div className="px-3 py-1.5 bg-rose-50 dark:bg-rose-950/30 border-b border-rose-200 dark:border-rose-800/50 text-xs text-rose-600 dark:text-rose-300 flex items-center gap-1.5">
          <AlertCircle className="w-3.5 h-3.5" />
          <span className="truncate">{error}</span>
          <button onClick={() => setError(null)} className="ml-auto text-[11px] underline">关闭</button>
        </div>
      )}
      <div className="flex-1 min-h-0">
        <VirtualJsonTree nodes={visibleNodes} onToggleNode={handleToggleNode} />
      </div>
    </div>
  )
}

const LargeFileBanner: React.FC<{ fileSize: number; message: string }> = ({ fileSize, message }) => (
  <div className="flex items-center gap-2 px-3 py-1.5 bg-indigo-50 dark:bg-indigo-950/25 border-b border-indigo-200 dark:border-indigo-800/40 text-[11px] text-indigo-700 dark:text-indigo-300 select-none">
    <ShieldCheck className="w-3.5 h-3.5 flex-shrink-0" />
    <span className="font-semibold">大文件按需模式</span>
    <span className="text-indigo-500/80 dark:text-indigo-300/70">{formatFileSize(fileSize)} · {message}</span>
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
        <InfoCard label="根层级" value={root.childCount !== undefined ? root.childCount.toLocaleString() : '持续扫描'} />
        <InfoCard label="已缓存节点页" value={String(loadedPages)} />
      </div>
      <div className="rounded-xl border border-indigo-200 dark:border-indigo-800/40 bg-indigo-50/70 dark:bg-indigo-950/20 px-4 py-3 text-xs text-indigo-700 dark:text-indigo-300 leading-relaxed">
        当前统计优先展示可立即获得的根层级信息。深入节点或表格翻页时，应用会继续从文件中读取对应范围；不会因为查看 1GB+ 文件而把全文复制到渲染进程。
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

const LargeFileRawPreview: React.FC<{ title: string; fileSize: number; preview: string }> = ({ title, fileSize, preview }) => (
  <div className="h-full flex flex-col bg-gray-50 dark:bg-[#1e1e1e]">
    <div className="flex items-center gap-2 px-4 py-3 border-b border-gray-200 dark:border-[#333338] text-xs text-gray-600 dark:text-gray-300">
      <FileCode2 className="w-4 h-4 text-amber-500" />
      <span className="font-semibold">源码预览</span>
      <span className="text-gray-400">仅显示开头 64 KB · {formatFileSize(fileSize)}</span>
    </div>
    <pre className="flex-1 overflow-auto p-4 text-xs font-mono whitespace-pre-wrap break-all text-gray-700 dark:text-gray-300 select-text">
      {preview || `正在读取 ${title}…`}
    </pre>
  </div>
)

const LargeFileUnavailable: React.FC<{ title: string; detail: string }> = ({ title, detail }) => (
  <div className="h-full flex flex-col items-center justify-center gap-3 p-8 text-center bg-gray-50 dark:bg-[#18181b]">
    <RefreshCw className="w-10 h-10 text-amber-500" />
    <h3 className="text-sm font-semibold text-gray-800 dark:text-gray-200">{title}</h3>
    <p className="max-w-md text-xs leading-relaxed text-gray-500 dark:text-gray-400">{detail}</p>
  </div>
)

export const LargeJsonTree = React.memo(LargeJsonTreeComponent)
