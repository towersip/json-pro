import React, { useState } from 'react'
import {
  Search,
  ChevronDown,
  ChevronUp,
  FolderMinus,
  FolderPlus,
  X,
  Code,
  Sparkles,
  RotateCcw
} from 'lucide-react'
import { SearchOptions } from '../../types'

interface SearchBarProps {
  searchQuery: string
  searchOptions: SearchOptions
  jsonPathQuery: string
  isJsonPathLoading?: boolean
  matchCount?: number
  currentMatchIndex?: number
  onSearchChange: (query: string) => void
  onOptionsChange: (options: SearchOptions) => void
  onJsonPathChange: (query: string) => void
  onExecuteJsonPath: (query: string) => void
  onResetJsonPath: () => void
  onNextMatch?: () => void
  onPrevMatch?: () => void
  onExpandLevel: (level: number) => void
  onCollapseAll: () => void
  onExpandAll: () => void
}

const JSONPATH_PRESETS = [
  { label: '全部顶层属性', path: '$.*' },
  { label: '所有子项递归 ($..*)', path: '$..*' },
  { label: '提取列表 items[*]', path: '$.items[*]' },
  { label: '提取前 10 项 [0:10]', path: '$[0:10]' },
  { label: '条件筛选 (数值大于 100)', path: '$..[?(@.price > 100)]' },
  { label: '提取所有 ID 字段', path: '$..id' },
]

export const SearchBarComponent: React.FC<SearchBarProps> = ({
  searchQuery,
  searchOptions,
  jsonPathQuery,
  isJsonPathLoading,
  matchCount = 0,
  currentMatchIndex = 0,
  onSearchChange,
  onOptionsChange,
  onJsonPathChange,
  onExecuteJsonPath,
  onResetJsonPath,
  onNextMatch,
  onPrevMatch,
  onExpandLevel,
  onCollapseAll,
  onExpandAll,
}) => {
  const [showPresets, setShowPresets] = useState(false)
  const [isJsonPathMode, setIsJsonPathMode] = useState(false)

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-gray-50 dark:bg-[#202024] border-b border-gray-200 dark:border-[#2d2d32] transition-colors">
      {/* Left Area: JSONPath or Keyword Search */}
      <div className="flex items-center space-x-2 flex-1 min-w-[320px]">
        {/* Mode Toggle (Search vs JSONPath) */}
        <button
          onClick={() => setIsJsonPathMode(!isJsonPathMode)}
          style={{
            backgroundColor: isJsonPathMode ? 'var(--accent-subtle)' : undefined,
            color: isJsonPathMode ? 'var(--accent-primary)' : undefined,
            borderColor: isJsonPathMode ? 'var(--accent-border)' : undefined,
          }}
          className={`flex items-center space-x-1 px-2.5 py-1 rounded-md text-xs font-medium border transition-colors ${
            isJsonPathMode
              ? 'font-semibold'
              : 'bg-white dark:bg-[#28282c] text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200 border-gray-300 dark:border-[#383840]'
          }`}
          title="切换 JSONPath 查询模式"
        >
          <Code className="w-3.5 h-3.5" />
          <span>JSONPath</span>
        </button>

        {isJsonPathMode ? (
          /* JSONPath Query Bar */
          <div className="relative flex-1 flex items-center">
            <input
              type="text"
              value={jsonPathQuery}
              onChange={(e) => onJsonPathChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  onExecuteJsonPath(jsonPathQuery)
                }
              }}
              placeholder="输入 JSONPath 表达式 (例: $.products[*].name 或 $..id)"
              className="w-full h-8 pl-3 pr-24 text-xs font-mono bg-white dark:bg-[#18181b] text-gray-900 dark:text-gray-200 rounded-lg border border-gray-300 dark:border-[#383840] focus:outline-none focus:border-accent transition-colors shadow-sm"
            />
            
            <div className="absolute right-1.5 flex items-center space-x-1">
              {jsonPathQuery && (
                <button
                  onClick={onResetJsonPath}
                  title="重置过滤"
                  className="p-1 text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-black/5 dark:hover:bg-white/10 rounded"
                >
                  <RotateCcw className="w-3 h-3" />
                </button>
              )}
              
              <div className="relative">
                <button
                  onClick={() => setShowPresets(!showPresets)}
                  className="p-1 text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-black/5 dark:hover:bg-white/10 rounded"
                  title="常用 JSONPath 预设"
                >
                  <Sparkles className="w-3 h-3 text-amber-500" />
                </button>
                {showPresets && (
                  <div className="absolute right-0 top-7 w-64 bg-white dark:bg-[#252528] border border-gray-200 dark:border-[#383840] rounded-xl shadow-xl py-1 z-50 animate-in fade-in zoom-in-95 duration-100">
                    <div className="px-3 py-1 text-[10px] uppercase tracking-wider text-gray-500 dark:text-gray-400 font-semibold border-b border-gray-100 dark:border-[#333338]">
                      快速预设
                    </div>
                    {JSONPATH_PRESETS.map((p, i) => (
                      <button
                        key={i}
                        onClick={() => {
                          onJsonPathChange(p.path)
                          onExecuteJsonPath(p.path)
                          setShowPresets(false)
                        }}
                        className="w-full text-left px-3 py-1.5 text-xs text-gray-700 dark:text-gray-300 hover:bg-accent-subtle hover:text-accent flex flex-col"
                      >
                        <span className="font-medium">{p.label}</span>
                        <span className="text-[11px] font-mono text-gray-400 dark:text-gray-500">{p.path}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <button
                onClick={() => onExecuteJsonPath(jsonPathQuery)}
                disabled={isJsonPathLoading}
                style={{ backgroundColor: 'var(--accent-primary)' }}
                className="px-2 py-0.5 text-white rounded text-[11px] font-medium transition-opacity hover:opacity-90 shadow-sm"
              >
                {isJsonPathLoading ? '执行中...' : '运行'}
              </button>
            </div>
          </div>
        ) : (
          /* Full Text / Regex Keyword Search Bar */
          <div className="relative flex-1 flex items-center">
            <Search className="absolute left-2.5 w-3.5 h-3.5 text-gray-400 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return
                e.preventDefault()
                if (e.shiftKey) onPrevMatch?.()
                else onNextMatch?.()
              }}
              placeholder="全局搜索 Key 或 Value (支持正则)..."
              className="w-full h-8 pl-8 pr-28 text-xs bg-white dark:bg-[#18181b] text-gray-900 dark:text-gray-200 rounded-lg border border-gray-300 dark:border-[#383840] focus:outline-none focus:border-accent transition-colors shadow-sm"
            />

            <div className="absolute right-1.5 flex items-center space-x-1">
              {searchQuery && (
                <>
                  <span className="text-[10px] text-gray-500 dark:text-gray-400 font-mono mr-1">
                    {matchCount > 0 ? `${currentMatchIndex + 1}/${matchCount}` : '0 结果'}
                  </span>
                  <button
                    onClick={onPrevMatch}
                    title="上一个匹配 (Shift+Enter)"
                    className="p-1 text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-black/5 dark:hover:bg-white/10 rounded"
                  >
                    <ChevronUp className="w-3 h-3" />
                  </button>
                  <button
                    onClick={onNextMatch}
                    title="下一个匹配 (Enter)"
                    className="p-1 text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-black/5 dark:hover:bg-white/10 rounded"
                  >
                    <ChevronDown className="w-3 h-3" />
                  </button>
                  <button
                    onClick={() => onSearchChange('')}
                    className="p-1 text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-black/5 dark:hover:bg-white/10 rounded"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </>
              )}
            </div>
          </div>
        )}

        {/* Search Options (Case, Regex, Key/Val filter) */}
        {!isJsonPathMode && (
          <div className="flex items-center space-x-0.5 bg-white dark:bg-[#18181b] p-0.5 rounded-md border border-gray-300 dark:border-[#383840]">
            <button
              onClick={() => onOptionsChange({ ...searchOptions, caseSensitive: !searchOptions.caseSensitive })}
              style={{
                backgroundColor: searchOptions.caseSensitive ? 'var(--accent-primary)' : undefined,
                color: searchOptions.caseSensitive ? '#ffffff' : undefined,
              }}
              className={`px-1.5 py-0.5 text-[11px] font-mono rounded ${
                searchOptions.caseSensitive ? 'font-bold' : 'text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200'
              }`}
              title="区分大小写 (Aa)"
            >
              Aa
            </button>
            <button
              onClick={() => onOptionsChange({ ...searchOptions, isRegex: !searchOptions.isRegex })}
              style={{
                backgroundColor: searchOptions.isRegex ? 'var(--accent-primary)' : undefined,
                color: searchOptions.isRegex ? '#ffffff' : undefined,
              }}
              className={`px-1.5 py-0.5 text-[11px] font-mono rounded ${
                searchOptions.isRegex ? 'font-bold' : 'text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200'
              }`}
              title="正则表达式 (.*)"
            >
              .*
            </button>
            <button
              onClick={() => onOptionsChange({ ...searchOptions, searchKeys: !searchOptions.searchKeys })}
              style={{
                backgroundColor: searchOptions.searchKeys ? 'var(--accent-primary)' : undefined,
                color: searchOptions.searchKeys ? '#ffffff' : undefined,
              }}
              className={`px-1.5 py-0.5 text-[10px] rounded ${
                searchOptions.searchKeys ? 'font-medium' : 'text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200'
              }`}
              title="仅匹配键名 (Keys)"
            >
              Key
            </button>
            <button
              onClick={() => onOptionsChange({ ...searchOptions, searchValues: !searchOptions.searchValues })}
              style={{
                backgroundColor: searchOptions.searchValues ? 'var(--accent-primary)' : undefined,
                color: searchOptions.searchValues ? '#ffffff' : undefined,
              }}
              className={`px-1.5 py-0.5 text-[10px] rounded ${
                searchOptions.searchValues ? 'font-medium' : 'text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200'
              }`}
              title="仅匹配数值 (Values)"
            >
              Val
            </button>
          </div>
        )}
      </div>

      {/* Right Area: Tree Expand / Collapse Levels */}
      <div className="flex items-center space-x-1 text-xs">
        <span className="text-gray-400 dark:text-gray-500 text-[11px] mr-1 hidden sm:inline">层级展开:</span>
        <button
          onClick={() => onExpandLevel(1)}
          className="px-2 py-1 rounded bg-white dark:bg-[#28282c] hover:bg-gray-100 dark:hover:bg-[#323238] text-gray-700 dark:text-gray-300 text-[11px] border border-gray-300 dark:border-[#383840] shadow-xs"
          title="展开到第 1 层"
        >
          L1
        </button>
        <button
          onClick={() => onExpandLevel(2)}
          className="px-2 py-1 rounded bg-white dark:bg-[#28282c] hover:bg-gray-100 dark:hover:bg-[#323238] text-gray-700 dark:text-gray-300 text-[11px] border border-gray-300 dark:border-[#383840] shadow-xs"
          title="展开到第 2 层"
        >
          L2
        </button>
        <button
          onClick={() => onExpandLevel(3)}
          className="px-2 py-1 rounded bg-white dark:bg-[#28282c] hover:bg-gray-100 dark:hover:bg-[#323238] text-gray-700 dark:text-gray-300 text-[11px] border border-gray-300 dark:border-[#383840] shadow-xs"
          title="展开到第 3 层"
        >
          L3
        </button>
        <button
          onClick={onExpandAll}
          className="flex items-center space-x-1 px-2 py-1 rounded bg-white dark:bg-[#28282c] hover:bg-gray-100 dark:hover:bg-[#323238] text-gray-700 dark:text-gray-300 text-[11px] border border-gray-300 dark:border-[#383840] shadow-xs"
          title="全部展开"
        >
          <FolderPlus className="w-3 h-3" style={{ color: 'var(--accent-primary)' }} />
          <span>全展开</span>
        </button>
        <button
          onClick={onCollapseAll}
          className="flex items-center space-x-1 px-2 py-1 rounded bg-white dark:bg-[#28282c] hover:bg-gray-100 dark:hover:bg-[#323238] text-gray-700 dark:text-gray-300 text-[11px] border border-gray-300 dark:border-[#383840] shadow-xs"
          title="全部折叠到根节点"
        >
          <FolderMinus className="w-3 h-3 text-amber-500" />
          <span>全折叠</span>
        </button>
      </div>
    </div>
  )
}

export const SearchBar = React.memo(SearchBarComponent)
