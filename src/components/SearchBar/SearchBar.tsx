import React, { useState, useEffect, useRef, useMemo, forwardRef, useImperativeHandle } from 'react'
import {
  Search,
  ChevronDown,
  ChevronUp,
  FolderMinus,
  FolderPlus,
  X,
  Code,
  Sparkles,
  RotateCcw,
  Filter,
  History,
  Trash2,
} from 'lucide-react'
import { CandidateArray, SearchOptions, ViewMode } from '../../types'

export interface SearchBarHandle {
  focus: () => void
  switchToJsonPath: () => void
}

interface SearchBarProps {
  tabId: string
  viewMode: ViewMode
  searchQuery: string
  searchOptions: SearchOptions
  jsonPathQuery: string
  isFiltered?: boolean
  filteredMatchCount?: number
  jsonPathTimeMs?: number
  isJsonPathLoading?: boolean
  matchCount?: number
  visibleMatchCount?: number
  currentMatchIndex?: number
  topLevelKeys?: string[]
  candidateArrays?: CandidateArray[]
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

const JSONPATH_HISTORY_KEY = 'json_pro_jsonpath_history_v1'
const MAX_JSONPATH_HISTORY = 8

function loadJsonPathHistory(): string[] {
  try {
    const raw = localStorage.getItem(JSONPATH_HISTORY_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : []
  } catch {
    return []
  }
}

function saveJsonPathHistory(query: string): string[] {
  const trimmed = query.trim()
  if (!trimmed || trimmed === '$') return loadJsonPathHistory()
  const next = [trimmed, ...loadJsonPathHistory().filter((q) => q !== trimmed)].slice(0, MAX_JSONPATH_HISTORY)
  try {
    localStorage.setItem(JSONPATH_HISTORY_KEY, JSON.stringify(next))
  } catch {
    // Ignore storage quota errors
  }
  return next
}

export const SearchBarComponent = forwardRef<SearchBarHandle, SearchBarProps>(
  (
    {
      tabId,
      viewMode,
      searchQuery,
      searchOptions,
      jsonPathQuery,
      isFiltered = false,
      filteredMatchCount,
      jsonPathTimeMs,
      isJsonPathLoading,
      matchCount = 0,
      visibleMatchCount,
      currentMatchIndex = 0,
      topLevelKeys = [],
      candidateArrays = [],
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
    },
    ref
  ) => {
    const [showPresets, setShowPresets] = useState(false)
    const [isJsonPathMode, setIsJsonPathMode] = useState(false)
    const [localSearchInput, setLocalSearchInput] = useState(searchQuery)
    const [history, setHistory] = useState<string[]>(() => loadJsonPathHistory())

    const searchInputRef = useRef<HTMLInputElement>(null)
    const jsonPathInputRef = useRef<HTMLInputElement>(null)
    const presetsMenuRef = useRef<HTMLDivElement>(null)
    const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
    const lastEmittedSearchRef = useRef(searchQuery)
    const prevTabIdRef = useRef(tabId)

    const effectiveJsonPathMode = viewMode === 'table' ? true : isJsonPathMode

    useImperativeHandle(
      ref,
      () => ({
        focus: () => {
          if (effectiveJsonPathMode) {
            jsonPathInputRef.current?.focus()
            jsonPathInputRef.current?.select()
          } else {
            searchInputRef.current?.focus()
            searchInputRef.current?.select()
          }
        },
        switchToJsonPath: () => {
          setIsJsonPathMode(true)
          setTimeout(() => {
            jsonPathInputRef.current?.focus()
          }, 0)
        },
      }),
      [effectiveJsonPathMode]
    )

    // Sync local search input and cancel any pending debounce timer when switching tabs or clearing externally
    useEffect(() => {
      const switchedTab = prevTabIdRef.current !== tabId
      if (switchedTab) {
        prevTabIdRef.current = tabId
        if (debounceTimerRef.current) {
          clearTimeout(debounceTimerRef.current)
          debounceTimerRef.current = null
        }
        lastEmittedSearchRef.current = searchQuery
        setLocalSearchInput(searchQuery)
        setShowPresets(false)
        return
      }
      if (searchQuery !== lastEmittedSearchRef.current) {
        if (debounceTimerRef.current) {
          clearTimeout(debounceTimerRef.current)
          debounceTimerRef.current = null
        }
        lastEmittedSearchRef.current = searchQuery
        setLocalSearchInput(searchQuery)
      }
    }, [tabId, searchQuery])

    // Debounce keyword search to avoid spamming the Web Worker on large files
    useEffect(() => {
      if (localSearchInput === lastEmittedSearchRef.current) return
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current)
      const delay = localSearchInput.trim() === '' ? 0 : 180
      debounceTimerRef.current = setTimeout(() => {
        debounceTimerRef.current = null
        lastEmittedSearchRef.current = localSearchInput
        onSearchChange(localSearchInput)
      }, delay)
      return () => {
        if (debounceTimerRef.current) {
          clearTimeout(debounceTimerRef.current)
          debounceTimerRef.current = null
        }
      }
    }, [localSearchInput, onSearchChange])

    // Close preset dropdown on outside click or Escape
    useEffect(() => {
      if (!showPresets) return
      const handleOutside = (e: MouseEvent) => {
        if (presetsMenuRef.current && !presetsMenuRef.current.contains(e.target as Node)) {
          setShowPresets(false)
        }
      }
      const handleKey = (e: KeyboardEvent) => {
        if (e.key === 'Escape') setShowPresets(false)
      }
      window.addEventListener('mousedown', handleOutside)
      window.addEventListener('keydown', handleKey)
      return () => {
        window.removeEventListener('mousedown', handleOutside)
        window.removeEventListener('keydown', handleKey)
      }
    }, [showPresets])

    // Dynamic smart JSONPath presets tailored to the active document
    const dynamicPresets = useMemo(() => {
      const presets: { label: string; path: string }[] = []
      const firstArr = candidateArrays[0]
      if (firstArr) {
        if (firstArr.path === '$') {
          presets.push({ label: '提取前 10 条记录', path: '$[0:10]' })
          presets.push({ label: '提取全部数组项', path: '$[*]' })
        } else {
          presets.push({ label: `展开主数组 (${firstArr.path})`, path: `${firstArr.path}[*]` })
          presets.push({ label: `提取前 10 项 (${firstArr.path})`, path: `${firstArr.path}[0:10]` })
        }
      }
      if (topLevelKeys.length > 0) {
        const firstKey = topLevelKeys[0]
        const keyPath = /^[A-Za-z_$][\w$]*$/.test(firstKey) ? `$.${firstKey}` : `$[${JSON.stringify(firstKey)}]`
        presets.push({ label: `提取顶层字段 "${firstKey}"`, path: keyPath })
      }
      presets.push(
        { label: '全部顶层属性', path: '$.*' },
        { label: '递归查找所有 id', path: '$..id' },
        { label: '条件筛选示例 (price > 100)', path: '$..[?(@.price > 100)]' }
      )
      // Deduplicate by path
      const seen = new Set<string>()
      return presets.filter((p) => {
        if (seen.has(p.path)) return false
        seen.add(p.path)
        return true
      })
    }, [candidateArrays, topLevelKeys])

    const runJsonPath = (expr: string) => {
      if (expr.trim() && expr.trim() !== '$') {
        setHistory(saveJsonPathHistory(expr))
      }
      onExecuteJsonPath(expr)
    }

    const flushSearchNow = () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current)
        debounceTimerRef.current = null
      }
      if (localSearchInput !== lastEmittedSearchRef.current) {
        lastEmittedSearchRef.current = localSearchInput
        onSearchChange(localSearchInput)
      }
    }

    const displayMatchTotal = visibleMatchCount ?? matchCount
    const hasHiddenChunkMatches = visibleMatchCount !== undefined && matchCount > visibleMatchCount

    const handleToggleSearchKeys = () => {
      const nextKeys = !searchOptions.searchKeys
      onOptionsChange({
        ...searchOptions,
        searchKeys: nextKeys,
        searchValues: !nextKeys && !searchOptions.searchValues ? true : searchOptions.searchValues,
      })
    }

    const handleToggleSearchValues = () => {
      const nextValues = !searchOptions.searchValues
      onOptionsChange({
        ...searchOptions,
        searchValues: nextValues,
        searchKeys: !nextValues && !searchOptions.searchKeys ? true : searchOptions.searchKeys,
      })
    }

    return (
      <div className="flex flex-col bg-gray-50 dark:bg-[#202024] border-b border-gray-200 dark:border-[#2d2d32] transition-colors">
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
          {/* Left Area: JSONPath or Keyword Search */}
          <div className="flex items-center space-x-2 flex-1 min-w-[300px]">
            {/* Mode Toggle (only in Tree View; Table View uses dedicated JSONPath bar to avoid dual-search confusion) */}
            {viewMode === 'tree' ? (
              <button
                onClick={() => setIsJsonPathMode(!isJsonPathMode)}
                style={{
                  backgroundColor: isJsonPathMode ? 'var(--accent-subtle)' : undefined,
                  color: isJsonPathMode ? 'var(--accent-primary)' : undefined,
                  borderColor: isJsonPathMode ? 'var(--accent-border)' : undefined,
                }}
                className={`flex items-center space-x-1 px-2.5 py-1 rounded-md text-xs font-medium border transition-colors flex-shrink-0 ${
                  isJsonPathMode
                    ? 'font-semibold'
                    : 'bg-white dark:bg-[#28282c] text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200 border-gray-300 dark:border-[#383840]'
                }`}
                title="切换关键词搜索 / JSONPath 查询模式"
              >
                <Code className="w-3.5 h-3.5" />
                <span>JSONPath</span>
              </button>
            ) : (
              <div
                className="flex items-center space-x-1 px-2.5 py-1 rounded-md text-xs font-semibold border flex-shrink-0"
                style={{
                  backgroundColor: 'var(--accent-subtle)',
                  color: 'var(--accent-primary)',
                  borderColor: 'var(--accent-border)',
                }}
              >
                <Code className="w-3.5 h-3.5" />
                <span>JSONPath</span>
              </div>
            )}

            {effectiveJsonPathMode ? (
              /* JSONPath Query Bar */
              <div className="relative flex-1 flex items-center">
                <input
                  ref={jsonPathInputRef}
                  type="text"
                  value={jsonPathQuery}
                  onChange={(e) => onJsonPathChange(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      runJsonPath(jsonPathQuery)
                    } else if (e.key === 'Escape' && jsonPathQuery) {
                      e.preventDefault()
                      onResetJsonPath()
                    }
                  }}
                  placeholder="输入 JSONPath 表达式并回车执行 (例: $.products[*].name 或 $..[?(@.price > 100)])"
                  className="w-full h-8 pl-3 pr-28 text-xs font-mono bg-white dark:bg-[#18181b] text-gray-900 dark:text-gray-200 rounded-lg border border-gray-300 dark:border-[#383840] focus:outline-none focus:border-accent transition-colors shadow-sm"
                />

                <div className="absolute right-1.5 flex items-center space-x-1">
                  {(jsonPathQuery || isFiltered) && (
                    <button
                      onClick={onResetJsonPath}
                      title="重置过滤 (Esc)"
                      className="p-1 text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-black/5 dark:hover:bg-white/10 rounded"
                    >
                      <RotateCcw className="w-3 h-3" />
                    </button>
                  )}

                  <div className="relative" ref={presetsMenuRef}>
                    <button
                      onClick={() => setShowPresets(!showPresets)}
                      className="p-1 text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-black/5 dark:hover:bg-white/10 rounded"
                      title="智能预设与历史记录"
                    >
                      <Sparkles className="w-3 h-3 text-amber-500" />
                    </button>
                    {showPresets && (
                      <div className="absolute right-0 top-7 w-72 max-h-80 overflow-y-auto custom-scrollbar bg-white dark:bg-[#252528] border border-gray-200 dark:border-[#383840] rounded-xl shadow-xl py-1 z-50">
                        {history.length > 0 && (
                          <div className="pb-1 mb-1 border-b border-gray-100 dark:border-[#333338]">
                            <div className="px-3 py-1 flex items-center justify-between text-[10px] uppercase tracking-wider text-gray-500 dark:text-gray-400 font-semibold">
                              <span className="flex items-center space-x-1">
                                <History className="w-3 h-3" />
                                <span>最近查询</span>
                              </span>
                              <button
                                onClick={() => {
                                  localStorage.removeItem(JSONPATH_HISTORY_KEY)
                                  setHistory([])
                                }}
                                className="text-gray-400 hover:text-rose-500 flex items-center space-x-0.5 normal-case font-normal"
                                title="清空历史"
                              >
                                <Trash2 className="w-2.5 h-2.5" />
                                <span>清空</span>
                              </button>
                            </div>
                            {history.map((expr, idx) => (
                              <button
                                key={`hist-${idx}`}
                                onClick={() => {
                                  onJsonPathChange(expr)
                                  runJsonPath(expr)
                                  setShowPresets(false)
                                }}
                                className="w-full text-left px-3 py-1.5 text-xs font-mono text-gray-700 dark:text-gray-300 hover:bg-accent-subtle truncate"
                              >
                                {expr}
                              </button>
                            ))}
                          </div>
                        )}

                        <div className="px-3 py-1 text-[10px] uppercase tracking-wider text-gray-500 dark:text-gray-400 font-semibold">
                          基于当前文档的快速预设
                        </div>
                        {dynamicPresets.map((p, i) => (
                          <button
                            key={i}
                            onClick={() => {
                              onJsonPathChange(p.path)
                              runJsonPath(p.path)
                              setShowPresets(false)
                            }}
                            className="w-full text-left px-3 py-1.5 text-xs text-gray-700 dark:text-gray-300 hover:bg-accent-subtle flex flex-col"
                          >
                            <span className="font-medium">{p.label}</span>
                            <span className="text-[11px] font-mono text-gray-400 dark:text-gray-500 truncate">
                              {p.path}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <button
                    onClick={() => runJsonPath(jsonPathQuery)}
                    disabled={isJsonPathLoading}
                    style={{ backgroundColor: 'var(--accent-primary)' }}
                    className="px-2 py-0.5 text-white rounded text-[11px] font-medium transition-opacity hover:opacity-90 shadow-sm disabled:opacity-50"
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
                  ref={searchInputRef}
                  type="text"
                  value={localSearchInput}
                  onChange={(e) => setLocalSearchInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      e.preventDefault()
                      setLocalSearchInput('')
                      lastEmittedSearchRef.current = ''
                      onSearchChange('')
                      return
                    }
                    if (e.key !== 'Enter') return
                    e.preventDefault()
                    if (localSearchInput !== lastEmittedSearchRef.current) {
                      flushSearchNow()
                      return
                    }
                    if (e.shiftKey) onPrevMatch?.()
                    else onNextMatch?.()
                  }}
                  placeholder="全局搜索 Key 或 Value (⌘F 聚焦，Enter 跳转，支持正则)..."
                  className="w-full h-8 pl-8 pr-36 text-xs bg-white dark:bg-[#18181b] text-gray-900 dark:text-gray-200 rounded-lg border border-gray-300 dark:border-[#383840] focus:outline-none focus:border-accent transition-colors shadow-sm"
                />

                <div className="absolute right-1.5 flex items-center space-x-1">
                  {localSearchInput && (
                    <>
                      <span
                        title={
                          hasHiddenChunkMatches
                            ? `当前已展开 ${displayMatchTotal.toLocaleString()} 个匹配，文档共命中 ${matchCount.toLocaleString()} 处`
                            : undefined
                        }
                        className="text-[10px] text-gray-500 dark:text-gray-400 font-mono mr-1"
                      >
                        {displayMatchTotal > 0
                          ? `${Math.min(currentMatchIndex + 1, displayMatchTotal)}/${displayMatchTotal}${
                              hasHiddenChunkMatches ? ` (${matchCount})` : ''
                            }`
                          : '0 结果'}
                      </span>
                      <button
                        onClick={onPrevMatch}
                        disabled={displayMatchTotal === 0}
                        title="上一个匹配 (Shift+Enter)"
                        className="p-1 text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-black/5 dark:hover:bg-white/10 rounded disabled:opacity-30"
                      >
                        <ChevronUp className="w-3 h-3" />
                      </button>
                      <button
                        onClick={onNextMatch}
                        disabled={displayMatchTotal === 0}
                        title="下一个匹配 (Enter)"
                        className="p-1 text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-black/5 dark:hover:bg-white/10 rounded disabled:opacity-30"
                      >
                        <ChevronDown className="w-3 h-3" />
                      </button>
                      <button
                        onClick={() => {
                          setLocalSearchInput('')
                          lastEmittedSearchRef.current = ''
                          onSearchChange('')
                        }}
                        title="清空搜索 (Esc)"
                        className="p-1 text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-black/5 dark:hover:bg-white/10 rounded"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            )}

            {/* Search Options (Case, Regex, Key/Val, Filter-Only) */}
            {!effectiveJsonPathMode && (
              <div className="flex items-center space-x-0.5 bg-white dark:bg-[#18181b] p-0.5 rounded-md border border-gray-300 dark:border-[#383840] flex-shrink-0">
                <button
                  onClick={() => onOptionsChange({ ...searchOptions, caseSensitive: !searchOptions.caseSensitive })}
                  style={{
                    backgroundColor: searchOptions.caseSensitive ? 'var(--accent-primary)' : undefined,
                    color: searchOptions.caseSensitive ? '#ffffff' : undefined,
                  }}
                  className={`px-1.5 py-0.5 text-[11px] font-mono rounded ${
                    searchOptions.caseSensitive
                      ? 'font-bold'
                      : 'text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200'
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
                    searchOptions.isRegex
                      ? 'font-bold'
                      : 'text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200'
                  }`}
                  title="正则表达式 (.*)"
                >
                  .*
                </button>
                <button
                  onClick={handleToggleSearchKeys}
                  style={{
                    backgroundColor: searchOptions.searchKeys ? 'var(--accent-primary)' : undefined,
                    color: searchOptions.searchKeys ? '#ffffff' : undefined,
                  }}
                  className={`px-1.5 py-0.5 text-[10px] rounded ${
                    searchOptions.searchKeys
                      ? 'font-medium'
                      : 'text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200'
                  }`}
                  title="搜索键名 (Keys)"
                >
                  Key
                </button>
                <button
                  onClick={handleToggleSearchValues}
                  style={{
                    backgroundColor: searchOptions.searchValues ? 'var(--accent-primary)' : undefined,
                    color: searchOptions.searchValues ? '#ffffff' : undefined,
                  }}
                  className={`px-1.5 py-0.5 text-[10px] rounded ${
                    searchOptions.searchValues
                      ? 'font-medium'
                      : 'text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200'
                  }`}
                  title="搜索数值 (Values)"
                >
                  Val
                </button>
                <div className="w-[1px] h-3.5 bg-gray-200 dark:bg-[#333338] mx-0.5" />
                <button
                  onClick={() =>
                    onOptionsChange({ ...searchOptions, filterOnlyMatches: !searchOptions.filterOnlyMatches })
                  }
                  style={{
                    backgroundColor: searchOptions.filterOnlyMatches ? 'var(--accent-primary)' : undefined,
                    color: searchOptions.filterOnlyMatches ? '#ffffff' : undefined,
                  }}
                  className={`flex items-center space-x-0.5 px-1.5 py-0.5 text-[10px] rounded ${
                    searchOptions.filterOnlyMatches
                      ? 'font-medium'
                      : 'text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200'
                  }`}
                  title="仅显示匹配节点及其祖先路径，隐藏无关分支"
                >
                  <Filter className="w-2.5 h-2.5" />
                  <span>仅匹配</span>
                </button>
              </div>
            )}
          </div>

          {/* Right Area: Tree Expand / Collapse Levels (Tree View only!) */}
          {viewMode === 'tree' && (
            <div className="flex items-center space-x-1 text-xs flex-shrink-0">
              <span className="text-gray-400 dark:text-gray-500 text-[11px] mr-1 hidden sm:inline">层级:</span>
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
                title="智能全展开 (最大保护 12,000 容器)"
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
          )}
        </div>

        {/* Always-Visible Active JSONPath Filter Banner (even in keyword mode or Table View!) */}
        {isFiltered && jsonPathQuery && (
          <div
            className="flex items-center justify-between px-3 py-1 border-t text-[11px]"
            style={{
              backgroundColor: 'var(--accent-subtle)',
              borderColor: 'var(--accent-border)',
            }}
          >
            <div className="flex items-center space-x-2 min-w-0">
              <Filter className="w-3 h-3 flex-shrink-0" style={{ color: 'var(--accent-primary)' }} />
              <span className="font-semibold text-gray-800 dark:text-gray-100 flex-shrink-0">
                JSONPath 过滤生效:
              </span>
              <code className="font-mono text-gray-900 dark:text-white bg-white/70 dark:bg-black/30 px-1.5 py-0.5 rounded truncate">
                {jsonPathQuery}
              </code>
              {filteredMatchCount !== undefined && (
                <span className="text-gray-600 dark:text-gray-300 font-mono flex-shrink-0">
                  命中 {filteredMatchCount.toLocaleString()} 项
                  {jsonPathTimeMs !== undefined ? ` · ${jsonPathTimeMs}ms` : ''}
                </span>
              )}
            </div>
            <div className="flex items-center space-x-1.5 flex-shrink-0 ml-2">
              {!effectiveJsonPathMode && (
                <button
                  onClick={() => setIsJsonPathMode(true)}
                  className="px-1.5 py-0.5 rounded text-[11px] text-gray-700 dark:text-gray-200 hover:bg-black/10 dark:hover:bg-white/10"
                >
                  编辑表达式
                </button>
              )}
              <button
                onClick={onResetJsonPath}
                className="flex items-center space-x-1 px-2 py-0.5 rounded bg-white/80 dark:bg-black/30 hover:bg-white dark:hover:bg-black/50 text-gray-800 dark:text-gray-100 font-medium border border-black/10 dark:border-white/10"
              >
                <RotateCcw className="w-2.5 h-2.5" />
                <span>清除过滤</span>
              </button>
            </div>
          </div>
        )}
      </div>
    )
  }
)

SearchBarComponent.displayName = 'SearchBar'

export const SearchBar = React.memo(SearchBarComponent)
