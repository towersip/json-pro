import React, { useState, useMemo, useRef, useEffect } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import {
  GitCompare,
  Plus,
  Minus,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Copy,
  Check
} from 'lucide-react'
import { TabItem, DiffResult, DiffStats } from '../../types'

interface JsonDiffViewProps {
  currentTab: TabItem
  allTabs: TabItem[]
  onRequestDiff?: (baseTabId: string, targetTabId: string, manualRightJson?: string) => void
  diffResults?: DiffResult[]
  diffStats?: DiffStats
  diffTruncated?: boolean
  isDiffLoading?: boolean
}

export const JsonDiffViewComponent: React.FC<JsonDiffViewProps> = ({
  currentTab,
  allTabs,
  onRequestDiff,
  diffResults = [],
  diffStats = { added: 0, removed: 0, modified: 0, unchanged: 0 },
  diffTruncated = false,
  isDiffLoading = false,
}) => {
  const [selectedTargetTabId, setSelectedTargetTabId] = useState<string>('')
  const [manualRightJson, setManualRightJson] = useState<string>('')
  const [diffMode, setDiffMode] = useState<'tab' | 'manual'>('tab')
  const [onlyShowDifferences, setOnlyShowDifferences] = useState<boolean>(true)
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null)

  const parentRef = useRef<HTMLDivElement>(null)

  // Other tabs available for comparison
  const otherTabs = useMemo(() => {
    return allTabs.filter((t) => t.id !== currentTab.id)
  }, [allTabs, currentTab.id])
  const otherTabIds = useMemo(() => otherTabs.map((tab) => tab.id).join('|'), [otherTabs])

  // Automatically select the first other tab on mount if not set
  useEffect(() => {
    if (selectedTargetTabId && !otherTabs.some((tab) => tab.id === selectedTargetTabId)) {
      setSelectedTargetTabId(otherTabs[0]?.id || '')
    } else if (!selectedTargetTabId && otherTabs.length > 0) {
      setSelectedTargetTabId(otherTabs[0].id)
    }
  }, [otherTabs, selectedTargetTabId])

  // Request diff whenever mode, targetTabId, or manual text changes
  useEffect(() => {
    if (onRequestDiff) {
      if (diffMode === 'tab') {
        const targetId = selectedTargetTabId || otherTabs[0]?.id
        if (targetId) {
          onRequestDiff(currentTab.id, targetId, undefined)
        }
      } else {
        onRequestDiff(currentTab.id, '', manualRightJson)
      }
    }
  }, [currentTab.id, selectedTargetTabId, diffMode, manualRightJson, onRequestDiff, otherTabIds])

  // Filtered diff results
  const displayedDiffs = useMemo(() => {
    if (!onlyShowDifferences) return diffResults
    return diffResults.filter((d) => d.type !== 'unchanged')
  }, [diffResults, onlyShowDifferences])

  // TanStack Virtualizer for high-performance diff list
  const rowVirtualizer = useVirtualizer({
    count: displayedDiffs.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 38,
    overscan: 25,
  })

  const handleCopyPath = (path: string, idx: number, e: React.MouseEvent) => {
    e.stopPropagation()
    navigator.clipboard.writeText(path)
    setCopiedIdx(idx)
    setTimeout(() => setCopiedIdx(null), 1500)
  }

  return (
    <div className="flex flex-col h-full bg-white dark:bg-[#18181b] overflow-hidden text-xs transition-colors">
      {/* Top Diff Config Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-gray-50 dark:bg-[#202024] border-b border-gray-200 dark:border-[#2d2d32]">
        <div className="flex items-center space-x-3">
          <div className="flex items-center space-x-1.5 text-gray-700 dark:text-gray-300 font-medium">
            <span className="text-gray-500 dark:text-gray-400">基准 (Base):</span>
            <span className="px-2 py-0.5 rounded bg-gray-200/80 dark:bg-[#2c2c30] text-blue-700 dark:text-blue-400 font-mono">
              {currentTab.title}
            </span>
          </div>

          <span className="text-gray-400 dark:text-gray-500 font-semibold">VS</span>

          {/* Target Selector */}
          <div className="flex items-center space-x-1">
            <button
              onClick={() => setDiffMode('tab')}
              className={`px-2 py-1 rounded-l-md border transition-colors ${
                diffMode === 'tab'
                  ? 'bg-blue-600/15 text-blue-700 dark:text-blue-300 border-blue-500/40 font-semibold'
                  : 'bg-white dark:bg-[#28282c] text-gray-600 dark:text-gray-400 border-gray-300 dark:border-[#383840]'
              }`}
            >
              对比标签页
            </button>
            <button
              onClick={() => setDiffMode('manual')}
              className={`px-2 py-1 rounded-r-md border transition-colors ${
                diffMode === 'manual'
                  ? 'bg-blue-600/15 text-blue-700 dark:text-blue-300 border-blue-500/40 font-semibold'
                  : 'bg-white dark:bg-[#28282c] text-gray-600 dark:text-gray-400 border-gray-300 dark:border-[#383840]'
              }`}
            >
              粘贴对比
            </button>
          </div>

          {diffMode === 'tab' && otherTabs.length > 0 && (
            <select
              value={selectedTargetTabId || otherTabs[0]?.id}
              onChange={(e) => setSelectedTargetTabId(e.target.value)}
              className="bg-white dark:bg-[#18181b] text-gray-800 dark:text-gray-200 border border-gray-300 dark:border-[#383840] rounded-md px-2 py-1 focus:outline-none focus:border-blue-500 shadow-xs"
            >
              {otherTabs.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
            </select>
          )}
        </div>

        {/* Diff Summary Badges */}
        <div className="flex items-center space-x-3">
          <label className="flex items-center space-x-1.5 cursor-pointer text-gray-700 dark:text-gray-300">
            <input
              type="checkbox"
              checked={onlyShowDifferences}
              onChange={(e) => setOnlyShowDifferences(e.target.checked)}
              className="rounded bg-white dark:bg-[#18181b] border-gray-300 text-blue-600 focus:ring-0"
            />
            <span>仅显示差异项</span>
          </label>

          <div className="flex items-center space-x-2 font-mono">
            <span className="px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
              +{diffStats.added} 新增
            </span>
            <span className="px-2 py-0.5 rounded bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20">
              -{diffStats.removed} 删除
            </span>
            <span className="px-2 py-0.5 rounded bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
              ~{diffStats.modified} 修改
            </span>
          </div>
        </div>
      </div>

      {/* Manual Paste Panel (if selected) */}
      {diffMode === 'manual' && (
        <div className="p-3 bg-gray-50 dark:bg-[#202024] border-b border-gray-200 dark:border-[#2d2d32]">
          <div className="text-xs text-gray-600 dark:text-gray-400 mb-1.5 font-medium">
            粘贴待比对的目标 JSON 文本：
          </div>
          <textarea
            value={manualRightJson}
            onChange={(e) => setManualRightJson(e.target.value)}
            placeholder='{"example": "paste target json here"}'
            className="w-full h-20 p-2 bg-white dark:bg-[#18181b] border border-gray-300 dark:border-[#383840] rounded font-mono text-xs text-gray-900 dark:text-gray-200 focus:outline-none focus:border-blue-500 shadow-xs"
          />
        </div>
      )}

      {/* Truncated notice */}
      {diffTruncated && (
        <div className="bg-amber-50 dark:bg-amber-950/40 border-b border-amber-200 dark:border-amber-800/40 px-3 py-1 flex items-center justify-between text-amber-800 dark:text-amber-300 text-[11px]">
          <span>提示：差异项超过 20,000 条，已自动截断以保持极致 60fps 浏览性能。</span>
        </div>
      )}

      {/* Main Diff Content Display */}
      {isDiffLoading ? (
        <div className="flex-1 flex flex-col items-center justify-center text-gray-400 dark:text-gray-500 space-y-2 select-none">
          <Loader2 className="w-8 h-8 text-blue-500 animate-spin" />
          <p className="text-xs">Worker 正在高速计算差异对比...</p>
        </div>
      ) : diffMode === 'tab' && otherTabs.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center text-gray-400 dark:text-gray-500 space-y-3 select-none">
          <GitCompare className="w-12 h-12 text-gray-300 dark:text-gray-600" />
          <p className="text-sm">
            请先新建或打开另一个标签页以进行双向比对，或切换至“粘贴对比”模式。
          </p>
        </div>
      ) : displayedDiffs.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center text-emerald-600 dark:text-emerald-400 space-y-2 select-none">
          <CheckCircle2 className="w-12 h-12" />
          <p className="text-sm font-medium">两份 JSON 完全一致，未检测到任何差异</p>
        </div>
      ) : (
        /* Virtualized Diff Rows */
        <div
          ref={parentRef}
          className="flex-1 overflow-auto p-2 custom-scrollbar font-mono text-xs select-text"
        >
          <div
            style={{
              height: `${rowVirtualizer.getTotalSize()}px`,
              width: '100%',
              position: 'relative',
            }}
          >
            {rowVirtualizer.getVirtualItems().map((virtualRow) => {
              const diff = displayedDiffs[virtualRow.index]
              if (!diff) return null

              const isAdded = diff.type === 'added'
              const isRemoved = diff.type === 'removed'
              const isModified = diff.type === 'modified'

              let rowBg = 'bg-gray-50 dark:bg-[#1e1e22]'
              let badgeColor = 'text-gray-500 dark:text-gray-400'
              let prefix = ' '

              if (isAdded) {
                rowBg = 'bg-emerald-50/80 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/40 text-emerald-900 dark:text-emerald-300'
                badgeColor = 'text-emerald-600 dark:text-emerald-400'
                prefix = '+'
              } else if (isRemoved) {
                rowBg = 'bg-rose-50/80 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800/40 text-rose-900 dark:text-rose-300'
                badgeColor = 'text-rose-600 dark:text-rose-400'
                prefix = '-'
              } else if (isModified) {
                rowBg = 'bg-amber-50/80 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800/40 text-amber-900 dark:text-amber-300'
                badgeColor = 'text-amber-600 dark:text-amber-400'
                prefix = '~'
              }

              return (
                <div
                  key={virtualRow.index}
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: '100%',
                    transform: `translateY(${virtualRow.start}px)`,
                    paddingLeft: `${Math.min(diff.depth * 12, 120)}px`,
                  }}
                  className="pr-2 group"
                >
                  <div
                    className={`flex items-start px-2.5 py-1.5 rounded border border-transparent ${rowBg} transition-colors`}
                  >
                    <span className={`w-4 font-bold flex-shrink-0 ${badgeColor}`}>
                      {prefix}
                    </span>

                    <button
                      onClick={(e) => handleCopyPath(diff.path, virtualRow.index, e)}
                      title="点击复制 JSONPath"
                      className="text-gray-500 hover:text-blue-600 dark:text-gray-400 dark:hover:text-blue-300 font-semibold mr-2 flex-shrink-0 flex items-center space-x-1"
                    >
                      <span>{diff.path}</span>
                      {copiedIdx === virtualRow.index ? (
                        <Check className="w-2.5 h-2.5 text-emerald-500" />
                      ) : (
                        <Copy className="w-2.5 h-2.5 opacity-0 group-hover:opacity-100 transition-opacity" />
                      )}
                    </button>

                    <div className="flex-1 break-all flex flex-col gap-0.5 min-w-0">
                      {isModified ? (
                        <>
                          <div className="text-rose-600 dark:text-rose-400/80 line-through">
                            - {typeof diff.leftVal === 'object' ? JSON.stringify(diff.leftVal) : String(diff.leftVal)}
                          </div>
                          <div className="text-emerald-700 dark:text-emerald-400 font-medium">
                            + {typeof diff.rightVal === 'object' ? JSON.stringify(diff.rightVal) : String(diff.rightVal)}
                          </div>
                        </>
                      ) : isRemoved ? (
                        <div className="text-rose-600 dark:text-rose-400">
                          {typeof diff.leftVal === 'object' ? JSON.stringify(diff.leftVal) : String(diff.leftVal)}
                        </div>
                      ) : isAdded ? (
                        <div className="text-emerald-700 dark:text-emerald-400">
                          {typeof diff.rightVal === 'object' ? JSON.stringify(diff.rightVal) : String(diff.rightVal)}
                        </div>
                      ) : (
                        <div className="text-gray-600 dark:text-gray-400">
                          {typeof diff.leftVal === 'object' ? JSON.stringify(diff.leftVal) : String(diff.leftVal)}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}

export const JsonDiffView = React.memo(JsonDiffViewComponent)
