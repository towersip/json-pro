import React, { useRef, useState, useMemo, useCallback, useEffect } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import {
  ChevronRight,
  ChevronDown,
  Copy,
  Check,
  Code,
  Filter,
  Layers,
  Braces,
  MoreHorizontal,
  Loader2,
  AlertCircle,
  Eye,
  Table as TableIcon,
  FolderPlus,
  FolderMinus,
  PanelRight,
} from 'lucide-react'
import { NodeCopyMode, SearchOptions, VirtualTreeNode } from '../../types'
import { copyTextToClipboard } from '../../services/fileService'
import { toJsAccessorPath } from '../../services/jsonUtils'
import { TypeBadge } from '../Common/TypeBadge'
import { NodeInspectorDrawer } from './NodeInspectorDrawer'

interface VirtualJsonTreeProps {
  nodes: VirtualTreeNode[]
  onToggleNode: (node: VirtualTreeNode) => void
  onExpandSubtree?: (path: string) => void
  onCollapseSubtree?: (path: string) => void
  onFilterPath?: (path: string) => void
  onOpenArrayInTable?: (path: string) => void
  onOpenInNewTab?: (jsonText: string, title: string) => void
  onCopyNodeJson?: (node: VirtualTreeNode, mode: NodeCopyMode) => Promise<string>
  /** External navigation target (Stats jump / Search match navigation) with monotonic nonce */
  focusTarget?: { path: string; nonce: number } | null
  /** Currently focused search match path (for amber highlight only while searching) */
  searchMatchPath?: string
  searchQuery?: string
  searchOptions?: SearchOptions
}

function isContainerNode(node: VirtualTreeNode): boolean {
  return node.type === 'object' || node.type === 'array' || node.type === 'chunk'
}

function resolveLocalPrimitiveText(node: VirtualTreeNode, mode: NodeCopyMode): string | null {
  if (isContainerNode(node) || node.isChunk || node.isPlaceholder || node.value === undefined) {
    return null
  }
  if (mode === 'value') {
    return String(node.value)
  }
  if (mode === 'wrapped' && typeof node.key === 'string') {
    return JSON.stringify({ [node.key]: node.value }, null, 2)
  }
  return JSON.stringify(node.value)
}

export const VirtualJsonTreeComponent: React.FC<VirtualJsonTreeProps> = ({
  nodes,
  onToggleNode,
  onExpandSubtree,
  onCollapseSubtree,
  onFilterPath,
  onOpenArrayInTable,
  onOpenInNewTab,
  onCopyNodeJson,
  focusTarget,
  searchMatchPath,
  searchQuery,
  searchOptions = {
    caseSensitive: false,
    isRegex: false,
    searchKeys: true,
    searchValues: true,
  },
}) => {
  const parentRef = useRef<HTMLDivElement>(null)
  const [hoveredPath, setHoveredPath] = useState<string | null>(null)
  const [activeNodePath, setActiveNodePath] = useState<string>('$')
  const [inspectorOpen, setInspectorOpen] = useState<boolean>(false)
  const [copiedType, setCopiedType] = useState<{ path: string; action: string } | null>(null)
  const [copyingKey, setCopyingKey] = useState<string | null>(null)
  const [copyFeedback, setCopyFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null)
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; node: VirtualTreeNode } | null>(null)
  const feedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const handledFocusNonceRef = useRef<number>(0)

  // TanStack Virtualizer
  const rowVirtualizer = useVirtualizer({
    count: nodes.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 28,
    overscan: 20,
  })

  // Sync active selection & scroll ONLY once per external navigation nonce (never yanks user scroll on expand/collapse!)
  useEffect(() => {
    if (!focusTarget || focusTarget.nonce === handledFocusNonceRef.current) return
    const index = nodes.findIndex((node) => node.path === focusTarget.path)
    if (index >= 0) {
      handledFocusNonceRef.current = focusTarget.nonce
      setActiveNodePath(focusTarget.path)
      rowVirtualizer.scrollToIndex(index, { align: 'center' })
    }
  }, [nodes, rowVirtualizer, focusTarget])

  const activeNode = useMemo(() => {
    return nodes.find((n) => n.path === activeNodePath) || nodes[0] || null
  }, [nodes, activeNodePath])

  const effectiveActivePath = activeNode?.path || '$'

  const scheduleFeedbackClear = useCallback((durationMs: number) => {
    if (feedbackTimerRef.current !== null) {
      clearTimeout(feedbackTimerRef.current)
    }
    feedbackTimerRef.current = setTimeout(() => {
      feedbackTimerRef.current = null
      setCopiedType(null)
      setCopyFeedback(null)
    }, durationMs)
  }, [])

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current !== null) {
        clearTimeout(feedbackTimerRef.current)
      }
    }
  }, [])

  useEffect(() => {
    if (!contextMenu) return
    const closeMenu = () => setContextMenu(null)
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setContextMenu(null)
    }
    window.addEventListener('mousedown', closeMenu)
    window.addEventListener('keydown', handleKeyDown)
    window.addEventListener('scroll', closeMenu, true)
    return () => {
      window.removeEventListener('mousedown', closeMenu)
      window.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('scroll', closeMenu, true)
    }
  }, [contextMenu])

  // Copy plain text helper
  const handleCopy = useCallback(
    async (text: string, path: string, action: string, e?: React.MouseEvent, toastText?: string) => {
      e?.stopPropagation()
      try {
        await copyTextToClipboard(text)
        setCopiedType({ path, action })
        setCopyFeedback({ type: 'success', text: toastText || '已复制到剪贴板' })
        scheduleFeedbackClear(1800)
      } catch (err: any) {
        setCopyFeedback({ type: 'error', text: err?.message || '复制失败' })
        scheduleFeedbackClear(3000)
      }
    },
    [scheduleFeedbackClear]
  )

  const handleCopyNode = useCallback(
    async (node: VirtualTreeNode, mode: NodeCopyMode, action: string, e?: React.MouseEvent) => {
      e?.stopPropagation()
      if (node.isPlaceholder) {
        setCopyFeedback({ type: 'error', text: '请先点击展开加载该分页后再复制具体节点' })
        scheduleFeedbackClear(2600)
        return
      }

      const activeKey = `${node.path}:${action}`
      setCopyingKey(activeKey)
      try {
        const localText = resolveLocalPrimitiveText(node, mode)
        let text: string
        if (localText !== null) {
          text = localText
        } else if (onCopyNodeJson) {
          text = await onCopyNodeJson(node, mode)
        } else {
          throw new Error('当前节点暂不支持读取 JSON 内容')
        }

        await copyTextToClipboard(text)
        setCopiedType({ path: node.path, action })
        const label =
          mode === 'minified'
            ? '压缩 JSON'
            : mode === 'wrapped'
            ? '含键名 JSON'
            : mode === 'value'
            ? '数值'
            : 'JSON'
        setCopyFeedback({ type: 'success', text: `已复制 ${node.path} 的${label}` })
        scheduleFeedbackClear(1800)
      } catch (err: any) {
        setCopyFeedback({ type: 'error', text: err?.message || '复制节点 JSON 失败' })
        scheduleFeedbackClear(3200)
      } finally {
        setCopyingKey((current) => (current === activeKey ? null : current))
      }
    },
    [onCopyNodeJson, scheduleFeedbackClear]
  )

  const openContextMenu = useCallback((x: number, y: number, node: VirtualTreeNode) => {
    const menuWidth = 240
    const menuHeight = 350
    const clampedX = Math.max(8, Math.min(x, window.innerWidth - menuWidth - 8))
    const clampedY = Math.max(8, Math.min(y, window.innerHeight - menuHeight - 8))
    setContextMenu({ x: clampedX, y: clampedY, node })
  }, [])

  // Keyboard navigation in virtual tree
  const handleTreeKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (nodes.length === 0) return
      const currentIdx = Math.max(
        0,
        nodes.findIndex((n) => n.path === activeNodePath)
      )
      const currentNode = nodes[currentIdx]
      if (!currentNode) return

      if (e.key === 'ArrowDown') {
        e.preventDefault()
        const nextIdx = Math.min(nodes.length - 1, currentIdx + 1)
        setActiveNodePath(nodes[nextIdx].path)
        rowVirtualizer.scrollToIndex(nextIdx, { align: 'auto' })
      } else if (e.key === 'ArrowUp') {
        e.preventDefault()
        const prevIdx = Math.max(0, currentIdx - 1)
        setActiveNodePath(nodes[prevIdx].path)
        rowVirtualizer.scrollToIndex(prevIdx, { align: 'auto' })
      } else if (e.key === 'ArrowRight') {
        e.preventDefault()
        if (currentNode.isExpandable && !currentNode.isExpanded) {
          onToggleNode(currentNode)
        } else if (currentNode.isExpanded && currentIdx + 1 < nodes.length) {
          setActiveNodePath(nodes[currentIdx + 1].path)
          rowVirtualizer.scrollToIndex(currentIdx + 1, { align: 'auto' })
        }
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault()
        if (currentNode.isExpandable && currentNode.isExpanded) {
          onToggleNode(currentNode)
        } else if (currentNode.parentId) {
          const parentIdx = nodes.findIndex((n) => n.id === currentNode.parentId)
          if (parentIdx >= 0) {
            setActiveNodePath(nodes[parentIdx].path)
            rowVirtualizer.scrollToIndex(parentIdx, { align: 'auto' })
          }
        }
      } else if (e.key === 'Enter') {
        e.preventDefault()
        if (currentNode.isExpandable) {
          onToggleNode(currentNode)
        } else {
          setInspectorOpen(true)
        }
      } else if (e.key === ' ') {
        e.preventDefault()
        setInspectorOpen((v) => !v)
      } else if (e.key === 'Escape') {
        if (contextMenu) setContextMenu(null)
        else if (inspectorOpen) setInspectorOpen(false)
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'c') {
        const selection = window.getSelection()?.toString()
        if (!selection) {
          e.preventDefault()
          const mode: NodeCopyMode = isContainerNode(currentNode) ? 'formatted' : 'value'
          void handleCopyNode(currentNode, mode, mode === 'value' ? 'val' : 'json')
        }
      }
    },
    [nodes, activeNodePath, rowVirtualizer, onToggleNode, contextMenu, inspectorOpen, handleCopyNode]
  )

  // Pre-compiled Search Regex for high-performance highlight (trimmed to match worker)
  const searchRegex = useMemo(() => {
    const normalized = searchQuery?.trim()
    if (!normalized) return null
    try {
      const pattern = searchOptions.isRegex
        ? normalized
        : normalized.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      return new RegExp(pattern, searchOptions.caseSensitive ? 'g' : 'gi')
    } catch {
      return null
    }
  }, [searchQuery, searchOptions.caseSensitive, searchOptions.isRegex])

  const renderHighlightedText = (text: string, shouldHighlight = true) => {
    if (!shouldHighlight || !searchRegex || !text) return text
    try {
      const regex = new RegExp(searchRegex.source, searchRegex.flags)
      const nodesOut: React.ReactNode[] = []
      let lastIndex = 0
      let match: RegExpExecArray | null
      let matchIdx = 0

      while ((match = regex.exec(text)) !== null) {
        const matchedStr = match[0]
        if (matchedStr.length === 0) {
          regex.lastIndex++
          continue
        }
        if (match.index > lastIndex) {
          nodesOut.push(text.slice(lastIndex, match.index))
        }
        nodesOut.push(
          <mark
            key={`m-${matchIdx++}`}
            className="bg-amber-400/40 dark:bg-amber-500/40 text-amber-900 dark:text-amber-200 rounded px-0.5 font-semibold"
          >
            {matchedStr}
          </mark>
        )
        lastIndex = match.index + matchedStr.length
        if (matchIdx >= 100) break
      }

      if (nodesOut.length === 0) return text
      if (lastIndex < text.length) {
        nodesOut.push(text.slice(lastIndex))
      }
      return <>{nodesOut}</>
    } catch {
      return text
    }
  }

  // Stable breadcrumbs based on effectiveActivePath (always matches a real node in the current tree!)
  const breadcrumbSegments = useMemo(() => {
    const p = effectiveActivePath || '$'
    if (p === '$') return [{ label: '$ (Root)', path: '$', isChunk: false }]
    const segments: { label: string; path: string; isChunk: boolean }[] = [{ label: '$', path: '$', isChunk: false }]
    let accumulated = '$'
    const tokenPattern = /\.([A-Za-z_$][\w$]*)|\[(\d+)(?:\.\.(\d+))?\]|\[(?:"((?:\\.|[^"])*)"|'((?:\\.|[^'])*)')\]/g
    for (const match of p.matchAll(tokenPattern)) {
      const token = match[0]
      const isChunk = match[2] !== undefined && match[3] !== undefined
      let decodedBracketKey = match[4] ?? match[5] ?? token
      if (match[4] !== undefined) {
        try {
          decodedBracketKey = JSON.parse(`"${match[4]}"`)
        } catch {
          decodedBracketKey = match[4]
        }
      }
      const label = match[1]
        ? match[1]
        : match[2] !== undefined
        ? isChunk
          ? `[${match[2]}..${match[3]}]`
          : `[${match[2]}]`
        : decodedBracketKey
      accumulated += token
      segments.push({ label, path: accumulated, isChunk })
    }
    return segments
  }, [effectiveActivePath])

  const scrollToBreadcrumbPath = useCallback(
    (segPath: string) => {
      setActiveNodePath(segPath)
      const idx = nodes.findIndex((n) => n.path === segPath)
      if (idx >= 0) {
        rowVirtualizer.scrollToIndex(idx, { align: 'center' })
      }
    },
    [nodes, rowVirtualizer]
  )

  if (nodes.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-full text-gray-400 dark:text-gray-500 space-y-2 select-none">
        <Layers className="w-12 h-12 text-gray-300 dark:text-gray-600" />
        <p className="text-sm">暂无数据或无匹配节点</p>
      </div>
    )
  }

  return (
    <div className="flex flex-col h-full bg-white dark:bg-[#18181b] overflow-hidden transition-colors">
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Main Virtual Tree Container */}
        <div
          ref={parentRef}
          tabIndex={0}
          onKeyDown={handleTreeKeyDown}
          className="flex-1 overflow-auto font-mono text-xs select-text focus:outline-none custom-scrollbar"
        >
          <div
            style={{
              height: `${rowVirtualizer.getTotalSize()}px`,
              width: '100%',
              position: 'relative',
            }}
          >
            {rowVirtualizer.getVirtualItems().map((virtualRow) => {
              const node = nodes[virtualRow.index]
              if (!node) return null

              const isHovered = hoveredPath === node.path
              const isSelected = effectiveActivePath === node.path
              const isSearchCurrent = Boolean(searchMatchPath) && searchMatchPath === node.path
              const isContainer = isContainerNode(node)
              const isNodeCopied = copiedType?.path === node.path
              const isNodeCopying = copyingKey?.startsWith(`${node.path}:`) ?? false
              const indentPadding = node.depth * 20 + 8
              const childCountLabel = node.childCountKnown === false ? '?' : node.childCount
              const highlightKey = node.matchType === 'key' || node.matchType === 'both'
              const highlightValue = node.matchType === 'value' || node.matchType === 'both'

              return (
                <div
                  key={node.id}
                  onClick={() => {
                    setContextMenu(null)
                    setActiveNodePath(node.path)
                    // Avoid toggling if the user dragged to select text
                    const selectedText = window.getSelection()?.toString()
                    if (selectedText && selectedText.length > 0) return
                    if (node.isExpandable) {
                      onToggleNode(node)
                    }
                  }}
                  onDoubleClick={() => {
                    if (!node.isPlaceholder) {
                      setActiveNodePath(node.path)
                      setInspectorOpen(true)
                    }
                  }}
                  onContextMenu={(e) => {
                    if (node.isPlaceholder) return
                    e.preventDefault()
                    e.stopPropagation()
                    setActiveNodePath(node.path)
                    openContextMenu(e.clientX, e.clientY, node)
                  }}
                  onMouseEnter={() => setHoveredPath(node.path)}
                  onMouseLeave={() => setHoveredPath(null)}
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: '100%',
                    height: `${virtualRow.size}px`,
                    transform: `translateY(${virtualRow.start}px)`,
                  }}
                  className={`group flex items-center px-2 cursor-pointer border-b border-transparent transition-colors ${
                    isSearchCurrent
                      ? 'bg-amber-100/80 text-gray-900 border-amber-400/50 dark:bg-amber-500/20 dark:text-white dark:border-amber-500/40'
                      : isSelected
                      ? 'bg-blue-50 text-blue-950 border-blue-200 dark:bg-blue-600/20 dark:text-white dark:border-blue-500/30'
                      : isHovered
                      ? 'bg-gray-100 dark:bg-[#222226]'
                      : 'hover:bg-gray-50 dark:hover:bg-[#1f1f23]'
                  }`}
                >
                  {/* Indentation with guide lines */}
                  <div
                    style={{ width: `${indentPadding}px` }}
                    className="flex-shrink-0 flex items-center h-full relative"
                  >
                    {Array.from({ length: node.depth }).map((_, i) => (
                      <div
                        key={i}
                        style={{ left: `${i * 20 + 10}px` }}
                        className="absolute top-0 bottom-0 w-[1px] bg-black/[0.06] dark:bg-white/[0.04] group-hover:bg-black/[0.12] dark:group-hover:bg-white/[0.08]"
                      />
                    ))}
                  </div>

                  {/* Expand / Collapse Icon */}
                  <div className="w-5 h-5 flex items-center justify-center flex-shrink-0 mr-1 text-gray-400">
                    {node.isExpandable ? (
                      <button
                        onClick={(e) => {
                          e.stopPropagation()
                          setActiveNodePath(node.path)
                          onToggleNode(node)
                        }}
                        className="p-0.5 hover:text-gray-900 dark:hover:text-gray-100 hover:bg-black/5 dark:hover:bg-white/10 rounded transition-transform"
                      >
                        {node.isExpanded ? (
                          <ChevronDown className="w-3.5 h-3.5 text-gray-600 dark:text-gray-300" />
                        ) : (
                          <ChevronRight className="w-3.5 h-3.5 text-gray-400 dark:text-gray-400" />
                        )}
                      </button>
                    ) : (
                      <span className="w-1.5 h-1.5 rounded-full bg-black/[0.12] dark:bg-white/[0.12]" />
                    )}
                  </div>

                  {/* Key Name / Index */}
                  <div className="flex items-center space-x-1.5 flex-shrink-0">
                    <span
                      className={`font-medium ${
                        node.isChunk
                          ? 'text-teal-600 dark:text-teal-300 font-semibold'
                          : typeof node.key === 'number'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-blue-700 dark:text-[#9cdcfe]'
                      }`}
                    >
                      {renderHighlightedText(String(node.key), highlightKey)}
                    </span>
                    <span className="text-gray-400 dark:text-gray-500">:</span>
                  </div>

                  {/* Type Badge */}
                  <div className="ml-2 flex-shrink-0">
                    <TypeBadge type={node.type} count={childCountLabel} />
                  </div>

                  {/* Value Preview */}
                  <div className="ml-2 truncate flex-1 text-gray-700 dark:text-gray-300 flex items-center min-w-0">
                    {node.type === 'string' && (
                      <>
                        <span className="text-amber-800 dark:text-[#ce9178] truncate">
                          {renderHighlightedText(node.rawStringPreview || '', highlightValue)}
                        </span>
                        {(node.stringLength ?? 0) > 120 && (
                          <span className="ml-1.5 flex-shrink-0 text-[10px] px-1 rounded bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
                            {node.stringLength!.toLocaleString()}字
                          </span>
                        )}
                      </>
                    )}
                    {node.type === 'number' && (
                      <span className="text-emerald-700 dark:text-[#b5cea8] truncate">
                        {renderHighlightedText(String(node.value), highlightValue)}
                      </span>
                    )}
                    {node.type === 'boolean' && (
                      <span className="text-sky-700 dark:text-[#569cd6] font-semibold">
                        {renderHighlightedText(String(node.value), highlightValue)}
                      </span>
                    )}
                    {node.type === 'null' && (
                      <span className="text-sky-700 dark:text-[#569cd6] italic">
                        {renderHighlightedText('null', highlightValue)}
                      </span>
                    )}
                    {node.type === 'object' && !node.isExpanded && (
                      <span className="text-gray-400 dark:text-gray-500 italic">
                        {`{ ... ${childCountLabel} 属性 }`}
                      </span>
                    )}
                    {node.type === 'array' && !node.isExpanded && (
                      <span className="text-gray-400 dark:text-gray-500 italic">
                        {`[ ... ${childCountLabel} 项 ]`}
                      </span>
                    )}
                  </div>

                  {/* Hover Quick Actions Bar */}
                  {!node.isPlaceholder && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className={`flex items-center space-x-1 transition-opacity bg-white dark:bg-[#28282c] px-2 py-0.5 rounded-md border border-gray-300 dark:border-[#383840] shadow-sm ml-2 flex-shrink-0 ${
                        isNodeCopied || isNodeCopying || contextMenu?.node.path === node.path
                          ? 'opacity-100'
                          : 'opacity-0 group-hover:opacity-100'
                      }`}
                    >
                      {isContainer ? (
                        <button
                          onClick={(e) => void handleCopyNode(node, 'formatted', 'json', e)}
                          title="复制当前子级下的 JSON（格式化）"
                          className="flex items-center space-x-1 px-1.5 py-0.5 hover:bg-black/5 dark:hover:bg-white/10 rounded text-[11px] text-gray-600 hover:text-gray-900 dark:text-gray-300 dark:hover:text-white"
                        >
                          {copyingKey === `${node.path}:json` ? (
                            <Loader2 className="w-3 h-3 animate-spin text-blue-500" />
                          ) : copiedType?.path === node.path && copiedType.action === 'json' ? (
                            <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                          ) : (
                            <Braces className="w-3 h-3 text-blue-600 dark:text-blue-400" />
                          )}
                          <span
                            className={
                              copiedType?.path === node.path && copiedType.action === 'json'
                                ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                                : ''
                            }
                          >
                            {copiedType?.path === node.path && copiedType.action === 'json' ? '已复制' : '复制 JSON'}
                          </span>
                        </button>
                      ) : (
                        <>
                          <button
                            onClick={(e) => void handleCopyNode(node, 'value', 'val', e)}
                            title="复制数值 (Value)"
                            className="p-1 hover:bg-black/5 dark:hover:bg-white/10 rounded text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-200"
                          >
                            {copyingKey === `${node.path}:val` ? (
                              <Loader2 className="w-3 h-3 animate-spin text-blue-500" />
                            ) : copiedType?.path === node.path && copiedType.action === 'val' ? (
                              <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                          </button>

                          <button
                            onClick={(e) => void handleCopyNode(node, 'formatted', 'json', e)}
                            title="复制该字段 JSON 值"
                            className="p-1 hover:bg-black/5 dark:hover:bg-white/10 rounded text-gray-500 hover:text-blue-600 dark:text-gray-400 dark:hover:text-blue-300"
                          >
                            {copyingKey === `${node.path}:json` ? (
                              <Loader2 className="w-3 h-3 animate-spin text-blue-500" />
                            ) : copiedType?.path === node.path && copiedType.action === 'json' ? (
                              <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                            ) : (
                              <Braces className="w-3 h-3" />
                            )}
                          </button>
                        </>
                      )}

                      <button
                        onClick={() => {
                          setActiveNodePath(node.path)
                          setInspectorOpen(true)
                        }}
                        title="在右侧检查器查看完整值 / 解析内嵌内容"
                        className="p-1 hover:bg-black/5 dark:hover:bg-white/10 rounded text-gray-500 hover:text-sky-600 dark:text-gray-400 dark:hover:text-sky-300"
                      >
                        <Eye className="w-3 h-3" />
                      </button>

                      {onOpenArrayInTable && node.type === 'array' && node.childCount > 0 && (
                        <button
                          onClick={() => onOpenArrayInTable(node.path)}
                          title="在表格视图中打开此数组"
                          className="p-1 hover:bg-black/5 dark:hover:bg-white/10 rounded text-gray-500 hover:text-emerald-600 dark:text-gray-400 dark:hover:text-emerald-300"
                        >
                          <TableIcon className="w-3 h-3" />
                        </button>
                      )}

                      <button
                        onClick={(e) => void handleCopy(node.path, node.path, 'path', e, `已复制路径 ${node.path}`)}
                        title="复制 JSONPath 路径"
                        className="p-1 hover:bg-black/5 dark:hover:bg-white/10 rounded text-gray-500 hover:text-blue-600 dark:text-gray-400 dark:hover:text-blue-300"
                      >
                        {copiedType?.path === node.path && copiedType.action === 'path' ? (
                          <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                        ) : (
                          <Code className="w-3 h-3" />
                        )}
                      </button>

                      {onFilterPath && !node.isChunk && (
                        <button
                          onClick={() => onFilterPath(node.path)}
                          title="以此路径为根过滤 (JSONPath)"
                          className="p-1 hover:bg-black/5 dark:hover:bg-white/10 rounded text-gray-500 hover:text-indigo-600 dark:text-gray-400 dark:hover:text-indigo-300"
                        >
                          <Filter className="w-3 h-3" />
                        </button>
                      )}

                      <button
                        onMouseDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation()
                          if (contextMenu?.node.path === node.path) {
                            setContextMenu(null)
                            return
                          }
                          const rect = e.currentTarget.getBoundingClientRect()
                          openContextMenu(rect.right - 236, rect.bottom + 4, node)
                        }}
                        title="更多操作"
                        className="p-1 hover:bg-black/5 dark:hover:bg-white/10 rounded text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-200"
                      >
                        <MoreHorizontal className="w-3 h-3" />
                      </button>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </div>

        {/* Node Inspector Drawer */}
        {inspectorOpen && activeNode && (
          <NodeInspectorDrawer
            node={activeNode}
            onClose={() => setInspectorOpen(false)}
            onLoadNodeJson={onCopyNodeJson}
            onOpenInNewTab={onOpenInNewTab}
          />
        )}
      </div>

      {/* Feedback Toast */}
      {copyFeedback && (
        <div
          className={`fixed bottom-14 right-4 z-40 flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-xs shadow-lg border backdrop-blur-sm select-none ${
            copyFeedback.type === 'error'
              ? 'bg-rose-50/95 dark:bg-rose-950/90 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-200'
              : 'bg-emerald-50/95 dark:bg-emerald-950/90 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-200'
          }`}
        >
          {copyFeedback.type === 'error' ? (
            <AlertCircle className="w-3.5 h-3.5 flex-shrink-0" />
          ) : (
            <Check className="w-3.5 h-3.5 flex-shrink-0" />
          )}
          <span className="max-w-xs truncate">{copyFeedback.text}</span>
        </div>
      )}

      {/* Node Context Menu */}
      {contextMenu && (
        <div
          onMouseDown={(e) => e.stopPropagation()}
          style={{ left: `${contextMenu.x}px`, top: `${contextMenu.y}px` }}
          className="fixed z-50 w-60 bg-white dark:bg-[#252529] border border-gray-200 dark:border-[#383842] rounded-xl shadow-2xl py-1.5 text-xs text-gray-700 dark:text-gray-200 select-none"
        >
          <div className="px-3 py-1 text-[10px] font-mono text-gray-400 dark:text-gray-500 truncate border-b border-gray-100 dark:border-[#32323a] mb-1">
            {contextMenu.node.path}
          </div>

          <button
            onClick={() => {
              const target = contextMenu.node
              setContextMenu(null)
              setActiveNodePath(target.path)
              setInspectorOpen(true)
            }}
            className="w-full px-3 py-1.5 text-left hover:bg-blue-50 dark:hover:bg-blue-500/15 flex items-center space-x-2"
          >
            <Eye className="w-3.5 h-3.5 text-sky-500" />
            <span>查看详情 / 完整值</span>
          </button>

          {isContainerNode(contextMenu.node) && !contextMenu.node.isChunk && onExpandSubtree && onCollapseSubtree && (
            <>
              <button
                onClick={() => {
                  const target = contextMenu.node
                  setContextMenu(null)
                  onExpandSubtree(target.path)
                }}
                className="w-full px-3 py-1.5 text-left hover:bg-blue-50 dark:hover:bg-blue-500/15 flex items-center space-x-2"
              >
                <FolderPlus className="w-3.5 h-3.5 text-emerald-500" />
                <span>展开当前子树</span>
              </button>
              <button
                onClick={() => {
                  const target = contextMenu.node
                  setContextMenu(null)
                  onCollapseSubtree(target.path)
                }}
                className="w-full px-3 py-1.5 text-left hover:bg-blue-50 dark:hover:bg-blue-500/15 flex items-center space-x-2"
              >
                <FolderMinus className="w-3.5 h-3.5 text-amber-500" />
                <span>折叠当前子树</span>
              </button>
            </>
          )}

          {onOpenArrayInTable && contextMenu.node.type === 'array' && contextMenu.node.childCount > 0 && (
            <button
              onClick={() => {
                const target = contextMenu.node
                setContextMenu(null)
                onOpenArrayInTable(target.path)
              }}
              className="w-full px-3 py-1.5 text-left hover:bg-blue-50 dark:hover:bg-blue-500/15 flex items-center space-x-2"
            >
              <TableIcon className="w-3.5 h-3.5 text-emerald-500" />
              <span>在表格视图中打开</span>
            </button>
          )}

          <div className="my-1 border-t border-gray-100 dark:border-[#32323a]" />

          <button
            onClick={() => {
              const target = contextMenu.node
              setContextMenu(null)
              void handleCopyNode(target, 'formatted', 'json')
            }}
            className="w-full px-3 py-1.5 text-left hover:bg-blue-50 dark:hover:bg-blue-500/15 flex items-center space-x-2"
          >
            <Braces className="w-3.5 h-3.5 text-blue-500" />
            <span>复制子级 JSON（格式化）</span>
          </button>

          <button
            onClick={() => {
              const target = contextMenu.node
              setContextMenu(null)
              void handleCopyNode(target, 'minified', 'minified')
            }}
            className="w-full px-3 py-1.5 text-left hover:bg-blue-50 dark:hover:bg-blue-500/15 flex items-center space-x-2"
          >
            <Code className="w-3.5 h-3.5 text-indigo-500" />
            <span>复制子级 JSON（压缩）</span>
          </button>

          {contextMenu.node.path !== '$' &&
            !contextMenu.node.isChunk &&
            typeof contextMenu.node.key === 'string' && (
              <button
                onClick={() => {
                  const target = contextMenu.node
                  setContextMenu(null)
                  void handleCopyNode(target, 'wrapped', 'wrapped')
                }}
                className="w-full px-3 py-1.5 text-left hover:bg-blue-50 dark:hover:bg-blue-500/15 flex items-center space-x-2"
              >
                <Braces className="w-3.5 h-3.5 text-teal-500" />
                <span>复制含键名 JSON（{`{ "key": ... }`}）</span>
              </button>
            )}

          {!isContainerNode(contextMenu.node) && (
            <button
              onClick={() => {
                const target = contextMenu.node
                setContextMenu(null)
                void handleCopyNode(target, 'value', 'val')
              }}
              className="w-full px-3 py-1.5 text-left hover:bg-blue-50 dark:hover:bg-blue-500/15 flex items-center space-x-2"
            >
              <Copy className="w-3.5 h-3.5 text-gray-500 dark:text-gray-400" />
              <span>复制数值 (Value)</span>
            </button>
          )}

          {contextMenu.node.path !== '$' && !contextMenu.node.isChunk && (
            <button
              onClick={() => {
                const target = contextMenu.node
                setContextMenu(null)
                void handleCopy(String(target.key), target.path, 'key', undefined, `已复制键名 ${String(target.key)}`)
              }}
              className="w-full px-3 py-1.5 text-left hover:bg-blue-50 dark:hover:bg-blue-500/15 flex items-center space-x-2"
            >
              <Copy className="w-3.5 h-3.5 text-gray-500 dark:text-gray-400" />
              <span>复制键名 (Key)</span>
            </button>
          )}

          <div className="my-1 border-t border-gray-100 dark:border-[#32323a]" />

          <button
            onClick={() => {
              const target = contextMenu.node
              setContextMenu(null)
              void handleCopy(target.path, target.path, 'path', undefined, `已复制路径 ${target.path}`)
            }}
            className="w-full px-3 py-1.5 text-left hover:bg-blue-50 dark:hover:bg-blue-500/15 flex items-center space-x-2"
          >
            <Code className="w-3.5 h-3.5 text-gray-500 dark:text-gray-400" />
            <span>复制 JSONPath 路径</span>
          </button>

          <button
            onClick={() => {
              const target = contextMenu.node
              setContextMenu(null)
              const jsAccessor = toJsAccessorPath(target.path)
              void handleCopy(jsAccessor, target.path, 'jsPath', undefined, `已复制 JS 路径 ${jsAccessor}`)
            }}
            className="w-full px-3 py-1.5 text-left hover:bg-blue-50 dark:hover:bg-blue-500/15 flex items-center space-x-2"
          >
            <Code className="w-3.5 h-3.5 text-amber-500" />
            <span>复制 JS 访问路径</span>
          </button>

          {onFilterPath && !contextMenu.node.isChunk && (
            <button
              onClick={() => {
                const target = contextMenu.node
                setContextMenu(null)
                onFilterPath(target.path)
              }}
              className="w-full px-3 py-1.5 text-left hover:bg-blue-50 dark:hover:bg-blue-500/15 flex items-center space-x-2"
            >
              <Filter className="w-3.5 h-3.5 text-indigo-500" />
              <span>以此路径为根过滤</span>
            </button>
          )}
        </div>
      )}

      {/* Bottom Interactive Breadcrumbs Navigation */}
      <div className="h-7 bg-gray-100 dark:bg-[#1c1c1f] border-t border-gray-200 dark:border-[#2a2a2e] px-3 flex items-center justify-between text-[11px] text-gray-600 dark:text-gray-400 font-mono select-none transition-colors">
        <div className="flex items-center space-x-1 overflow-x-auto no-scrollbar min-w-0">
          <span className="text-gray-400 dark:text-gray-500 font-sans mr-1 flex-shrink-0">路径:</span>
          {breadcrumbSegments.map((seg, idx) => (
            <React.Fragment key={`${seg.path}-${idx}`}>
              {idx > 0 && <span className="text-gray-400 dark:text-gray-600">&gt;</span>}
              <button
                onClick={() => scrollToBreadcrumbPath(seg.path)}
                title={`定位到 ${seg.path}`}
                className={`px-1 py-0.5 rounded transition-colors flex-shrink-0 ${
                  seg.path === effectiveActivePath
                    ? 'font-semibold text-blue-700 dark:text-blue-400 bg-blue-500/10'
                    : 'hover:text-blue-600 dark:hover:text-blue-400 hover:underline'
                }`}
              >
                {seg.label}
              </button>
            </React.Fragment>
          ))}
        </div>

        <div className="flex items-center space-x-2.5 flex-shrink-0 ml-2">
          {onFilterPath && activeNode && !activeNode.isChunk && activeNode.path !== '$' && (
            <button
              onClick={() => onFilterPath(activeNode.path)}
              className="flex items-center space-x-1 text-gray-500 hover:text-indigo-600 dark:text-gray-400 dark:hover:text-indigo-400 text-[10px]"
              title="以当前选中路径作为根过滤"
            >
              <Filter className="w-2.5 h-2.5" />
              <span>过滤此路径</span>
            </button>
          )}

          <button
            onClick={(e) =>
              void handleCopy(
                effectiveActivePath,
                'breadcrumb',
                'breadcrumb',
                e,
                `已复制路径 ${effectiveActivePath}`
              )
            }
            className="flex items-center space-x-1 text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-200"
            title="复制当前完整路径"
          >
            {copiedType?.path === 'breadcrumb' ? (
              <span className="text-emerald-600 dark:text-emerald-400 text-[10px] flex items-center font-medium">
                <Check className="w-3 h-3 mr-0.5" /> 已复制
              </span>
            ) : (
              <span className="text-[10px] flex items-center">
                <Copy className="w-2.5 h-2.5 mr-1" /> 复制路径
              </span>
            )}
          </button>

          <button
            onClick={() => setInspectorOpen((v) => !v)}
            style={{
              color: inspectorOpen ? 'var(--accent-primary)' : undefined,
            }}
            className="flex items-center space-x-1 text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-200 text-[10px]"
            title="开关右侧节点详情检查器 (Space)"
          >
            <PanelRight className="w-3 h-3" />
            <span>详情</span>
          </button>
        </div>
      </div>
    </div>
  )
}

export const VirtualJsonTree = React.memo(VirtualJsonTreeComponent)
