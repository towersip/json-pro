import React, { useState, useMemo } from 'react'
import {
  GitCompare,
  Plus,
  Minus,
  RotateCcw,
  Upload,
  Layers,
  FileJson,
  CheckCircle2,
  AlertCircle
} from 'lucide-react'
import { TabItem, DiffResult } from '../../types'
import { computeJsonDiff } from '../../services/diffService'

interface JsonDiffViewProps {
  currentTab: TabItem
  allTabs: TabItem[]
}

export const JsonDiffView: React.FC<JsonDiffViewProps> = ({ currentTab, allTabs }) => {
  const [selectedTargetTabId, setSelectedTargetTabId] = useState<string>('')
  const [manualRightJson, setManualRightJson] = useState<string>('')
  const [diffMode, setDiffMode] = useState<'tab' | 'manual'>('tab')
  const [onlyShowDifferences, setOnlyShowDifferences] = useState<boolean>(true)

  // Other tabs available for comparison
  const otherTabs = useMemo(() => {
    return allTabs.filter((t) => t.id !== currentTab.id)
  }, [allTabs, currentTab.id])

  const baseParsedData = useMemo(() => {
    try {
      return currentTab.rawText ? JSON.parse(currentTab.rawText) : null
    } catch {
      return null
    }
  }, [currentTab.rawText])

  // Target JSON object to compare against
  const targetParsedData = useMemo(() => {
    if (diffMode === 'tab') {
      const found = otherTabs.find((t) => t.id === selectedTargetTabId) || otherTabs[0]
      if (!found?.rawText) return null
      try {
        return JSON.parse(found.rawText)
      } catch {
        return null
      }
    } else {
      try {
        return manualRightJson.trim() ? JSON.parse(manualRightJson) : null
      } catch {
        return null
      }
    }
  }, [diffMode, otherTabs, selectedTargetTabId, manualRightJson])

  // Compute diff
  const diffResults = useMemo(() => {
    if (!baseParsedData || !targetParsedData) return []
    return computeJsonDiff(baseParsedData, targetParsedData)
  }, [baseParsedData, targetParsedData])

  // Filtered diff results
  const displayedDiffs = useMemo(() => {
    if (!onlyShowDifferences) return diffResults
    return diffResults.filter((d) => d.type !== 'unchanged')
  }, [diffResults, onlyShowDifferences])

  // Stats
  const stats = useMemo(() => {
    let added = 0
    let removed = 0
    let modified = 0
    let unchanged = 0
    for (const d of diffResults) {
      if (d.type === 'added') added++
      else if (d.type === 'removed') removed++
      else if (d.type === 'modified') modified++
      else if (d.type === 'unchanged') unchanged++
    }
    return { added, removed, modified, unchanged }
  }, [diffResults])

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
              +{stats.added} 新增
            </span>
            <span className="px-2 py-0.5 rounded bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20">
              -{stats.removed} 删除
            </span>
            <span className="px-2 py-0.5 rounded bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
              ~{stats.modified} 修改
            </span>
          </div>
        </div>
      </div>

      {/* Manual Paste Panel (if selected) */}
      {diffMode === 'manual' && !targetParsedData && (
        <div className="p-4 bg-gray-50 dark:bg-[#202024] border-b border-gray-200 dark:border-[#2d2d32]">
          <div className="text-xs text-gray-600 dark:text-gray-400 mb-2 font-medium">
            粘贴待比对的目标 JSON 文本：
          </div>
          <textarea
            value={manualRightJson}
            onChange={(e) => setManualRightJson(e.target.value)}
            placeholder='{"example": "paste target json here"}'
            className="w-full h-24 p-2 bg-white dark:bg-[#18181b] border border-gray-300 dark:border-[#383840] rounded font-mono text-xs text-gray-900 dark:text-gray-200 focus:outline-none focus:border-blue-500 shadow-xs"
          />
        </div>
      )}

      {/* Main Diff Content Display */}
      {!targetParsedData ? (
        <div className="flex-1 flex flex-col items-center justify-center text-gray-400 dark:text-gray-500 space-y-3 select-none">
          <GitCompare className="w-12 h-12 text-gray-300 dark:text-gray-600" />
          <p className="text-sm">
            {diffMode === 'tab' && otherTabs.length === 0
              ? '请先新建或打开另一个标签页以进行双向比对，或切换至“粘贴对比”模式。'
              : '请输入或选择有效的比对目标。'}
          </p>
        </div>
      ) : displayedDiffs.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center text-emerald-600 dark:text-emerald-400 space-y-2 select-none">
          <CheckCircle2 className="w-12 h-12" />
          <p className="text-sm font-medium">两份 JSON 完全一致，未检测到任何差异</p>
        </div>
      ) : (
        <div className="flex-1 overflow-auto p-3 custom-scrollbar font-mono">
          <div className="space-y-1">
            {displayedDiffs.map((diff, idx) => {
              const isAdded = diff.type === 'added'
              const isRemoved = diff.type === 'removed'
              const isModified = diff.type === 'modified'

              let rowBg = 'bg-gray-50 dark:bg-[#1e1e22]'
              let badgeColor = 'text-gray-500 dark:text-gray-400'
              let prefix = ' '

              if (isAdded) {
                rowBg = 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/40 text-emerald-900 dark:text-emerald-300'
                badgeColor = 'text-emerald-600 dark:text-emerald-400'
                prefix = '+'
              } else if (isRemoved) {
                rowBg = 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800/40 text-rose-900 dark:text-rose-300'
                badgeColor = 'text-rose-600 dark:text-rose-400'
                prefix = '-'
              } else if (isModified) {
                rowBg = 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800/40 text-amber-900 dark:text-amber-300'
                badgeColor = 'text-amber-600 dark:text-amber-400'
                prefix = '~'
              }

              return (
                <div
                  key={idx}
                  style={{ marginLeft: `${diff.depth * 14}px` }}
                  className={`flex items-start px-3 py-1.5 rounded border border-transparent ${rowBg}`}
                >
                  <span className={`w-4 font-bold flex-shrink-0 ${badgeColor}`}>
                    {prefix}
                  </span>
                  <span className="text-gray-500 dark:text-gray-400 font-semibold mr-2 flex-shrink-0">
                    {diff.path}
                  </span>

                  <div className="flex-1 break-all flex flex-col gap-0.5">
                    {isModified ? (
                      <>
                        <div className="text-rose-600 dark:text-rose-400/80 line-through">
                          - {JSON.stringify(diff.leftVal)}
                        </div>
                        <div className="text-emerald-700 dark:text-emerald-400 font-medium">
                          + {JSON.stringify(diff.rightVal)}
                        </div>
                      </>
                    ) : isRemoved ? (
                      <div className="text-rose-600 dark:text-rose-400">
                        {JSON.stringify(diff.leftVal)}
                      </div>
                    ) : isAdded ? (
                      <div className="text-emerald-700 dark:text-emerald-400">
                        {JSON.stringify(diff.rightVal)}
                      </div>
                    ) : (
                      <div className="text-gray-600 dark:text-gray-400">
                        {JSON.stringify(diff.leftVal)}
                      </div>
                    )}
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
