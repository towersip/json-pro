import React, { useRef, useState, useMemo, useCallback, useEffect } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import {
  ChevronRight,
  ChevronDown,
  Copy,
  Check,
  Code,
  Filter,
  Layers
} from 'lucide-react'
import { SearchOptions, VirtualTreeNode } from '../../types'
import { TypeBadge } from '../Common/TypeBadge'

interface VirtualJsonTreeProps {
  nodes: VirtualTreeNode[]
  onToggleNode: (node: VirtualTreeNode) => void
  onFilterPath?: (path: string) => void
  selectedPath?: string
  searchQuery?: string
  searchOptions?: SearchOptions
}

export const VirtualJsonTreeComponent: React.FC<VirtualJsonTreeProps> = ({
  nodes,
  onToggleNode,
  onFilterPath,
  selectedPath,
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
  const [copiedType, setCopiedType] = useState<{ path: string; action: string } | null>(null)
  const [activeBreadcrumbPath, setActiveBreadcrumbPath] = useState<string>('$')

  // TanStack Virtualizer
  const rowVirtualizer = useVirtualizer({
    count: nodes.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 28,
    overscan: 20,
  })

  useEffect(() => {
    if (!selectedPath) return
    const index = nodes.findIndex((node) => node.path === selectedPath)
    if (index >= 0) rowVirtualizer.scrollToIndex(index, { align: 'center' })
  }, [nodes, rowVirtualizer, selectedPath])

  // Copy helper
  const handleCopy = useCallback((text: string, path: string, action: string, e: React.MouseEvent) => {
    e.stopPropagation()
    navigator.clipboard.writeText(text)
    setCopiedType({ path, action })
    setTimeout(() => setCopiedType(null), 1800)
  }, [])

  // Pre-compiled Search Regex for high-performance highlight without repeated RegExp allocation in render loop
  const searchRegex = useMemo(() => {
    if (!searchQuery || !searchQuery.trim()) return null
    try {
      const pattern = searchOptions.isRegex
        ? searchQuery
        : searchQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      return new RegExp(`(${pattern})`, searchOptions.caseSensitive ? 'g' : 'gi')
    } catch {
      return null
    }
  }, [searchQuery, searchOptions.caseSensitive, searchOptions.isRegex])

  // Highlight search text with precompiled regex
  const renderHighlightedText = (text: string, shouldHighlight = true) => {
    if (!shouldHighlight || !searchRegex || !text) return text
    try {
      const parts = text.split(searchRegex)
      if (parts.length <= 1) return text
      return (
        <>
          {parts.map((part, i) =>
            i % 2 === 1 ? (
              <mark key={i} className="bg-amber-400/40 dark:bg-amber-500/40 text-amber-900 dark:text-amber-200 rounded px-0.5 font-semibold">
                {part}
              </mark>
            ) : (
              part
            )
          )}
        </>
      )
    } catch {
      return text
    }
  }

  // Breadcrumbs parsing
  const breadcrumbSegments = useMemo(() => {
    const p = hoveredPath || activeBreadcrumbPath || '$'
    if (p === '$') return [{ label: '$ (Root)', path: '$' }]
    const segments: { label: string; path: string }[] = [{ label: '$', path: '$' }]
    let accumulated = '$'
    const tokenPattern = /\.([A-Za-z_$][\w$]*)|\[(\d+)(?:\.\.(\d+))?\]|\[(?:"((?:\\.|[^"])*)"|'((?:\\.|[^'])*)')\]/g
    for (const match of p.matchAll(tokenPattern)) {
      const token = match[0]
      const label = match[1]
        ? match[1]
        : match[2] !== undefined
        ? match[3] !== undefined
          ? `[${match[2]}..${match[3]}]`
          : `[${match[2]}]`
        : match[4] ?? match[5] ?? token
      accumulated += token
      segments.push({ label, path: accumulated })
    }
    return segments
  }, [hoveredPath, activeBreadcrumbPath])

  if (nodes.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-full text-gray-400 dark:text-gray-500 space-y-2 select-none">
        <Layers className="w-12 h-12 text-gray-300 dark:text-gray-600 animate-pulse" />
        <p className="text-sm">暂无数据或无匹配节点</p>
      </div>
    )
  }

  return (
    <div className="flex flex-col h-full bg-white dark:bg-[#18181b] overflow-hidden transition-colors">
      {/* Main Virtual Tree Container */}
      <div
        ref={parentRef}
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
            const isSelected = selectedPath === node.path
            const indentPadding = node.depth * 20 + 8
            const childCountLabel = node.childCountKnown === false ? '?' : node.childCount

            return (
              <div
                key={node.id}
                onClick={() => {
                  setActiveBreadcrumbPath(node.path)
                  if (node.isExpandable) {
                    onToggleNode(node)
                  }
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
                  isSelected
                    ? 'bg-blue-50 text-blue-900 border-blue-300 dark:bg-blue-600/20 dark:text-white dark:border-blue-500/30'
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
                    <span className="w-2 h-2 rounded-full bg-black/[0.1] dark:bg-white/[0.08]" />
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
                    {renderHighlightedText(String(node.key), node.matchType === 'key')}
                  </span>
                  <span className="text-gray-400 dark:text-gray-500">:</span>
                </div>

                {/* Type Badge */}
                <div className="ml-2 flex-shrink-0">
                  <TypeBadge type={node.type} count={childCountLabel} />
                </div>

                {/* Value Preview */}
                <div className="ml-2 truncate flex-1 text-gray-700 dark:text-gray-300">
                  {node.type === 'string' && (
                    <span className="text-amber-800 dark:text-[#ce9178]">
                      {renderHighlightedText(node.rawStringPreview || '', node.matchType === 'value')}
                    </span>
                  )}
                  {node.type === 'number' && (
                    <span className="text-emerald-700 dark:text-[#b5cea8]">
                      {renderHighlightedText(String(node.value), node.matchType === 'value')}
                    </span>
                  )}
                  {node.type === 'boolean' && (
                    <span className="text-sky-700 dark:text-[#569cd6] font-semibold">
                      {renderHighlightedText(String(node.value), node.matchType === 'value')}
                    </span>
                  )}
                  {node.type === 'null' && (
                    <span className="text-sky-700 dark:text-[#569cd6] italic">null</span>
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
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="flex items-center space-x-1 opacity-0 group-hover:opacity-100 transition-opacity bg-white dark:bg-[#28282c] px-2 py-0.5 rounded-md border border-gray-300 dark:border-[#383840] shadow-sm ml-2 flex-shrink-0"
                >
                  <button
                    onClick={(e) =>
                      handleCopy(
                        node.value !== undefined
                          ? typeof node.value === 'object'
                            ? JSON.stringify(node.value, null, 2)
                            : String(node.value)
                          : String(node.key),
                        node.path,
                        'val',
                        e
                      )
                    }
                    title="复制数值 (Value)"
                    className="p-1 hover:bg-black/5 dark:hover:bg-white/10 rounded text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-200"
                  >
                    {copiedType?.path === node.path && copiedType.action === 'val' ? (
                      <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                  </button>

                  <button
                    onClick={(e) => handleCopy(node.path, node.path, 'path', e)}
                    title="复制 JSONPath 路径"
                    className="p-1 hover:bg-black/5 dark:hover:bg-white/10 rounded text-gray-500 hover:text-blue-600 dark:text-gray-400 dark:hover:text-blue-300"
                  >
                    {copiedType?.path === node.path && copiedType.action === 'path' ? (
                      <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <Code className="w-3 h-3" />
                    )}
                  </button>

                  {onFilterPath && (
                    <button
                      onClick={() => onFilterPath(node.path)}
                      title="以此路径为根过滤 (JSONPath)"
                      className="p-1 hover:bg-black/5 dark:hover:bg-white/10 rounded text-gray-500 hover:text-indigo-600 dark:text-gray-400 dark:hover:text-indigo-300"
                    >
                      <Filter className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      </div>

      {/* Bottom Interactive Breadcrumbs Navigation */}
      <div className="h-7 bg-gray-100 dark:bg-[#1c1c1f] border-t border-gray-200 dark:border-[#2a2a2e] px-3 flex items-center justify-between text-[11px] text-gray-600 dark:text-gray-400 font-mono select-none transition-colors">
        <div className="flex items-center space-x-1 overflow-x-auto no-scrollbar">
          <span className="text-gray-400 dark:text-gray-500 font-sans mr-1">路径:</span>
          {breadcrumbSegments.map((seg, idx) => (
            <React.Fragment key={idx}>
              {idx > 0 && <span className="text-gray-400 dark:text-gray-600">&gt;</span>}
              <button
                onClick={() => {
                  setActiveBreadcrumbPath(seg.path)
                  if (onFilterPath) onFilterPath(seg.path)
                }}
                className="hover:text-blue-600 dark:hover:text-blue-400 hover:underline px-1 py-0.5 rounded transition-colors"
              >
                {seg.label}
              </button>
            </React.Fragment>
          ))}
        </div>

        <button
          onClick={(e) =>
            handleCopy(
              hoveredPath || activeBreadcrumbPath,
              'breadcrumb',
              'breadcrumb',
              e
            )
          }
          className="flex items-center space-x-1 text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-200 flex-shrink-0 ml-2"
          title="复制当前完整路径"
        >
          {copiedType?.path === 'breadcrumb' ? (
            <span className="text-emerald-600 dark:text-emerald-400 text-[10px] flex items-center font-medium">
              <Check className="w-3 h-3 mr-0.5" /> 已复制路径
            </span>
          ) : (
            <span className="text-[10px] flex items-center">
              <Copy className="w-2.5 h-2.5 mr-1" /> 复制路径
            </span>
          )}
        </button>
      </div>
    </div>
  )
}

export const VirtualJsonTree = React.memo(VirtualJsonTreeComponent)
