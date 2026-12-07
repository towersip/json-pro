import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import {
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Download,
  Eye,
  Search,
  Table as TableIcon,
  Layers,
  Check,
  Copy,
  X,
  GitBranch,
  ChevronLeft,
  ChevronRight,
  FilePlus2,
  FileJson,
  Loader2,
} from 'lucide-react'
import { CandidateArray } from '../../types'
import { copyTextToClipboard, exportToCsv, saveFile } from '../../services/fileService'
import { flattenObjectRow } from '../../services/jsonUtils'

interface JsonTableViewProps {
  tabTitle?: string
  candidateArrays: CandidateArray[]
  selectedArrayKey?: string
  rows: any[]
  columns: string[]
  totalRows?: number
  page?: number
  pageSize?: number
  onSelectArrayKey?: (key: string) => void
  onPageChange?: (page: number) => void
  onPageSizeChange?: (pageSize: number) => void
  onExportFullTable?: (format: 'csv' | 'json', visibleColumns: string[], flatten: boolean) => Promise<string>
  onOpenInNewTab?: (jsonText: string, title: string) => void
  onNotify?: (type: 'success' | 'error' | 'info' | 'warning', text: string) => void
}

function compareCellValues(valA: unknown, valB: unknown): number {
  if (valA === valB) return 0
  if (valA === null || valA === undefined) return 1
  if (valB === null || valB === undefined) return -1

  if (typeof valA === 'number' && typeof valB === 'number') {
    return valA - valB
  }
  if (typeof valA === 'boolean' && typeof valB === 'boolean') {
    return valA === valB ? 0 : valA ? 1 : -1
  }

  const strA = typeof valA === 'object' ? JSON.stringify(valA) : String(valA)
  const strB = typeof valB === 'object' ? JSON.stringify(valB) : String(valB)
  return strA.localeCompare(strB, undefined, { numeric: true, sensitivity: 'base' })
}

export const JsonTableViewComponent: React.FC<JsonTableViewProps> = ({
  tabTitle = 'table',
  candidateArrays,
  selectedArrayKey: controlledArrayKey,
  rows,
  columns,
  totalRows,
  page = 0,
  pageSize = 1000,
  onSelectArrayKey,
  onPageChange,
  onPageSizeChange,
  onExportFullTable,
  onOpenInNewTab,
  onNotify,
}) => {
  const [localArrayKey, setLocalArrayKey] = useState<string>(
    controlledArrayKey || candidateArrays[0]?.key || '$'
  )
  const [sortState, setSortState] = useState<{ col: string | null; dir: 'asc' | 'desc' }>({
    col: null,
    dir: 'asc',
  })
  const sortCol = sortState.col
  const sortDir = sortState.dir
  const [tableFilterInput, setTableFilterInput] = useState<string>('')
  const [debouncedTableFilter, setDebouncedTableFilter] = useState<string>('')
  const [flattenNested, setFlattenNested] = useState<boolean>(false)
  const [hiddenCols, setHiddenCols] = useState<Set<string>>(new Set())
  const [colSearch, setColSearch] = useState<string>('')
  const [showColMenu, setShowColMenu] = useState(false)
  const [selectedRowIndex, setSelectedRowIndex] = useState<number | null>(null)
  const [copiedNotification, setCopiedNotification] = useState(false)
  const [copiedCellKey, setCopiedCellKey] = useState<string | null>(null)
  const [isExporting, setIsExporting] = useState(false)

  const selectedRowData =
    selectedRowIndex !== null && selectedRowIndex >= 0 && selectedRowIndex < rows.length
      ? rows[selectedRowIndex]
      : undefined

  const colMenuRef = useRef<HTMLDivElement>(null)

  const activeArrayKey = controlledArrayKey || localArrayKey

  // Stable signature of candidate arrays so pagination doesn't reset unnecessarily
  const candidateSignature = useMemo(
    () => candidateArrays.map((c) => `${c.key}:${c.count}`).join('|'),
    [candidateArrays]
  )

  // 150ms debounce for table search input
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedTableFilter(tableFilterInput)
    }, 150)
    return () => clearTimeout(timer)
  }, [tableFilterInput])

  // Close column popover on outside click or Escape
  useEffect(() => {
    if (!showColMenu) return
    const handleOutside = (e: MouseEvent) => {
      if (colMenuRef.current && !colMenuRef.current.contains(e.target as Node)) {
        setShowColMenu(false)
      }
    }
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowColMenu(false)
    }
    window.addEventListener('mousedown', handleOutside)
    window.addEventListener('keydown', handleKey)
    return () => {
      window.removeEventListener('mousedown', handleOutside)
      window.removeEventListener('keydown', handleKey)
    }
  }, [showColMenu])

  // Reset local sort/filter/selection when the underlying array list changes shape
  useEffect(() => {
    const firstKey = candidateArrays[0]?.key || '$'
    if (!controlledArrayKey || !candidateArrays.some((c) => c.key === controlledArrayKey)) {
      setLocalArrayKey(firstKey)
    } else {
      setLocalArrayKey(controlledArrayKey)
    }
    setSortState({ col: null, dir: 'asc' })
    setHiddenCols(new Set())
    setTableFilterInput('')
    setDebouncedTableFilter('')
    setSelectedRowIndex(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [candidateSignature])

  useEffect(() => {
    if (controlledArrayKey) {
      setLocalArrayKey(controlledArrayKey)
    }
  }, [controlledArrayKey])

  // Compute flattened rows & effective columns when flattenNested is enabled
  const { displayRows, effectiveColumns } = useMemo(() => {
    if (!flattenNested) {
      return { displayRows: rows, effectiveColumns: columns }
    }
    const flatRows = rows.map((r) => flattenObjectRow(r, 3))
    const colSet = new Set<string>()
    const sample = flatRows.slice(0, 500)
    for (const item of sample) {
      Object.keys(item).forEach((k) => colSet.add(k))
    }
    if (colSet.size === 0) colSet.add('value')
    return {
      displayRows: flatRows,
      effectiveColumns: Array.from(colSet),
    }
  }, [rows, columns, flattenNested])

  useEffect(() => {
    setHiddenCols((prev) => new Set([...prev].filter((column) => effectiveColumns.includes(column))))
  }, [effectiveColumns])

  useEffect(() => {
    setSelectedRowIndex(null)
  }, [rows])

  // Filtered and Sorted rows (track original row index so clicking opens full unflattened row)
  const processedEntries = useMemo(() => {
    let entries = displayRows.map((displayRow, idx) => ({
      displayRow,
      rawRow: rows[idx],
      originalIndex: idx,
    }))

    const q = debouncedTableFilter.trim().toLowerCase()
    if (q) {
      entries = entries.filter(({ displayRow }) => {
        if (displayRow === null || displayRow === undefined) return false
        if (typeof displayRow === 'object') {
          return Object.values(displayRow).some((val) => {
            if (val === null || val === undefined) return false
            const text = typeof val === 'object' ? JSON.stringify(val) : String(val)
            return text.toLowerCase().includes(q)
          })
        }
        return String(displayRow).toLowerCase().includes(q)
      })
    }

    if (sortCol) {
      entries = [...entries].sort((a, b) => {
        const isPlainA = a.displayRow !== null && typeof a.displayRow === 'object' && !Array.isArray(a.displayRow)
        const isPlainB = b.displayRow !== null && typeof b.displayRow === 'object' && !Array.isArray(b.displayRow)
        const valA = isPlainA ? a.displayRow[sortCol] : a.displayRow
        const valB = isPlainB ? b.displayRow[sortCol] : b.displayRow
        const cmp = compareCellValues(valA, valB)
        return sortDir === 'asc' ? cmp : -cmp
      })
    }

    return entries
  }, [displayRows, rows, debouncedTableFilter, sortCol, sortDir])

  const visibleColumns = useMemo(() => {
    return effectiveColumns.filter((c) => !hiddenCols.has(c))
  }, [effectiveColumns, hiddenCols])

  const filteredColumnMenuList = useMemo(() => {
    const q = colSearch.trim().toLowerCase()
    if (!q) return effectiveColumns
    return effectiveColumns.filter((c) => c.toLowerCase().includes(q))
  }, [effectiveColumns, colSearch])

  const hasNestedObjects = useMemo(() => {
    return rows.slice(0, 30).some(
      (r) =>
        r &&
        typeof r === 'object' &&
        !Array.isArray(r) &&
        Object.values(r).some((v) => v !== null && typeof v === 'object' && !Array.isArray(v))
    )
  }, [rows])

  // Virtualizer for table rows
  const parentRef = useRef<HTMLDivElement>(null)
  const rowVirtualizer = useVirtualizer({
    count: processedEntries.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 36,
    overscan: 15,
  })

  // 3-state sort: asc -> desc -> none (pure atomic state transition for React StrictMode safety)
  const handleSort = useCallback((col: string) => {
    setSortState((prev) => {
      if (prev.col !== col) {
        return { col, dir: 'asc' }
      }
      if (prev.dir === 'asc') {
        return { col, dir: 'desc' }
      }
      return { col: null, dir: 'asc' }
    })
  }, [])

  const effectiveTotalRows = totalRows ?? rows.length
  const totalPages = Math.max(1, Math.ceil(effectiveTotalRows / pageSize))
  const isPaginated = Boolean(onPageChange) && effectiveTotalRows > rows.length
  const showPaginationBar = Boolean(onPageChange) && (effectiveTotalRows > rows.length || effectiveTotalRows > 200)
  const rowNumberOffset = page * pageSize

  const baseExportName = useMemo(() => {
    const cleanTab = tabTitle.replace(/\.[^/.]+$/, '') || 'table'
    const cleanArr = activeArrayKey === '$' || activeArrayKey === 'root'
      ? ''
      : '_' + activeArrayKey.replace(/^\$\./, '').replace(/[^A-Za-z0-9_-]+/g, '_')
    return `${cleanTab}${cleanArr}`
  }, [tabTitle, activeArrayKey])

  // Handle Export CSV (respects visibleColumns & flatten, exports full dataset when unfiltered!)
  const handleExportCsv = async () => {
    setIsExporting(true)
    try {
      const hasLocalFilter = debouncedTableFilter.trim().length > 0
      const csv =
        !hasLocalFilter && isPaginated && onExportFullTable
          ? await onExportFullTable('csv', visibleColumns, flattenNested)
          : exportToCsv(
              processedEntries.map((e) => e.displayRow),
              visibleColumns
            )
      const saved = await saveFile(csv, `${baseExportName}.csv`)
      if (saved.saved) {
        onNotify?.('success', `已导出 CSV：${saved.fileName || `${baseExportName}.csv`}`)
      }
    } catch (err: any) {
      onNotify?.('error', err?.message || '导出 CSV 失败')
    } finally {
      setIsExporting(false)
    }
  }

  const handleExportJson = async () => {
    setIsExporting(true)
    try {
      const hasLocalFilter = debouncedTableFilter.trim().length > 0
      const json =
        !hasLocalFilter && isPaginated && onExportFullTable
          ? await onExportFullTable('json', visibleColumns, flattenNested)
          : JSON.stringify(
              processedEntries.map((e) => e.rawRow),
              null,
              2
            )
      const saved = await saveFile(json, `${baseExportName}.json`)
      if (saved.saved) {
        onNotify?.('success', `已导出 JSON：${saved.fileName || `${baseExportName}.json`}`)
      }
    } catch (err: any) {
      onNotify?.('error', err?.message || '导出 JSON 失败')
    } finally {
      setIsExporting(false)
    }
  }

  const handleCopyCell = useCallback(async (val: unknown, cellKey: string) => {
    try {
      const text = val !== null && typeof val === 'object' ? JSON.stringify(val, null, 2) : String(val ?? 'null')
      await copyTextToClipboard(text)
      setCopiedCellKey(cellKey)
      setTimeout(() => {
        setCopiedCellKey((current) => (current === cellKey ? null : current))
      }, 1500)
    } catch (err) {
      console.error('Failed to copy cell:', err)
    }
  }, [])

  if (candidateArrays.length === 0 && rows.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-full text-gray-400 dark:text-gray-500 space-y-3 p-6 select-none">
        <TableIcon className="w-12 h-12 text-gray-300 dark:text-gray-600" />
        <p className="text-sm font-medium text-gray-600 dark:text-gray-400">当前 JSON 未检测到可转换的数组数据</p>
        <p className="text-xs text-gray-400 dark:text-gray-500 max-w-sm text-center">
          表格视图支持渲染根数组或任意嵌套数组（如列表、对象集、日志记录）。你也可以在树形视图中右键任意数组节点选择“在表格视图中打开”，或通过上方 JSONPath 提取列表。
        </p>
      </div>
    )
  }

  return (
    <div className="flex flex-col h-full bg-white dark:bg-[#18181b] overflow-hidden transition-colors">
      {/* Table Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-gray-50 dark:bg-[#202024] border-b border-gray-200 dark:border-[#2d2d32]">
        {/* Left: Array selector + filter + row count */}
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[280px]">
          {candidateArrays.length > 0 && (
            <div className="flex items-center space-x-1.5 text-xs text-gray-700 dark:text-gray-300">
              <Layers className="w-3.5 h-3.5 flex-shrink-0" style={{ color: 'var(--accent-primary)' }} />
              <select
                value={activeArrayKey}
                onChange={(e) => {
                  setLocalArrayKey(e.target.value)
                  onSelectArrayKey?.(e.target.value)
                }}
                className="max-w-[220px] bg-white dark:bg-[#18181b] text-gray-800 dark:text-gray-200 border border-gray-300 dark:border-[#383840] rounded-md px-2 py-1 text-xs focus:outline-none focus:border-accent shadow-xs font-mono"
              >
                {candidateArrays.map((c) => (
                  <option key={c.key} value={c.key}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="relative flex-1 min-w-[160px] max-w-xs">
            <Search className="absolute left-2.5 top-2 w-3.5 h-3.5 text-gray-400 pointer-events-none" />
            <input
              type="text"
              value={tableFilterInput}
              onChange={(e) => setTableFilterInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && tableFilterInput) {
                  setTableFilterInput('')
                }
              }}
              placeholder="当前页快速过滤..."
              className="w-full h-7 pl-8 pr-7 text-xs bg-white dark:bg-[#18181b] text-gray-800 dark:text-gray-200 rounded-md border border-gray-300 dark:border-[#383840] focus:outline-none focus:border-accent shadow-xs"
            />
            {tableFilterInput && (
              <button
                onClick={() => setTableFilterInput('')}
                className="absolute right-1.5 top-1.5 p-0.5 text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 rounded"
                title="清空过滤"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          <span className="text-xs text-gray-500 dark:text-gray-400 font-mono whitespace-nowrap">
            {debouncedTableFilter.trim()
              ? `${processedEntries.length.toLocaleString()} / ${rows.length.toLocaleString()} 行`
              : isPaginated
              ? `共 ${effectiveTotalRows.toLocaleString()} 行 (当前页 ${rows.length.toLocaleString()})`
              : `${processedEntries.length.toLocaleString()} 行`}
          </span>
        </div>

        {/* Right: Flatten toggle, Column manager, Exports */}
        <div className="flex items-center flex-wrap gap-1.5 text-xs">
          {hasNestedObjects && (
            <button
              onClick={() => setFlattenNested((v) => !v)}
              style={{
                backgroundColor: flattenNested ? 'var(--accent-subtle)' : undefined,
                color: flattenNested ? 'var(--accent-primary)' : undefined,
                borderColor: flattenNested ? 'var(--accent-border)' : undefined,
              }}
              className={`flex items-center space-x-1 px-2.5 py-1 rounded-md border shadow-xs transition-colors ${
                flattenNested
                  ? 'font-semibold'
                  : 'bg-white dark:bg-[#28282c] hover:bg-gray-100 dark:hover:bg-[#323238] text-gray-700 dark:text-gray-300 border-gray-300 dark:border-[#383840]'
              }`}
              title="将嵌套对象字段（如 device.os、geo.city）展开为独立表格列"
            >
              <GitBranch className="w-3.5 h-3.5" />
              <span>扁平化列</span>
            </button>
          )}

          {/* Column Toggle Menu */}
          <div className="relative" ref={colMenuRef}>
            <button
              onClick={() => setShowColMenu(!showColMenu)}
              className="flex items-center space-x-1 px-2.5 py-1 rounded-md bg-white dark:bg-[#28282c] hover:bg-gray-100 dark:hover:bg-[#323238] text-gray-700 dark:text-gray-300 border border-gray-300 dark:border-[#383840] shadow-xs"
            >
              <Eye className="w-3.5 h-3.5 text-gray-500 dark:text-gray-400" />
              <span>
                列显隐 ({visibleColumns.length}/{effectiveColumns.length})
              </span>
            </button>

            {showColMenu && (
              <div className="absolute right-0 top-8 w-60 bg-white dark:bg-[#252528] border border-gray-200 dark:border-[#383840] rounded-xl shadow-xl p-2 z-50">
                <div className="flex items-center justify-between text-[11px] font-semibold text-gray-500 dark:text-gray-400 mb-1.5 pb-1 border-b border-gray-100 dark:border-[#333338]">
                  <span>显示列配置</span>
                  <div className="flex items-center space-x-1.5 font-normal text-[10px]">
                    <button
                      onClick={() => setHiddenCols(new Set())}
                      className="text-blue-600 dark:text-blue-400 hover:underline"
                    >
                      全选
                    </button>
                    {effectiveColumns.length > 10 && (
                      <button
                        onClick={() => setHiddenCols(new Set(effectiveColumns.slice(10)))}
                        className="text-gray-500 hover:text-gray-800 dark:hover:text-gray-200 hover:underline"
                      >
                        前10列
                      </button>
                    )}
                    <button
                      onClick={() => {
                        const inverted = new Set(effectiveColumns.filter((c) => !hiddenCols.has(c)))
                        if (inverted.size < effectiveColumns.length) setHiddenCols(inverted)
                      }}
                      className="text-gray-500 hover:text-gray-800 dark:hover:text-gray-200 hover:underline"
                    >
                      反选
                    </button>
                  </div>
                </div>

                {effectiveColumns.length > 8 && (
                  <input
                    type="text"
                    value={colSearch}
                    onChange={(e) => setColSearch(e.target.value)}
                    placeholder="筛选列名..."
                    className="w-full h-6 px-2 mb-1.5 text-[11px] bg-gray-50 dark:bg-[#18181b] border border-gray-200 dark:border-[#333338] rounded focus:outline-none focus:border-accent"
                  />
                )}

                <div className="max-h-56 overflow-y-auto custom-scrollbar space-y-0.5">
                  {filteredColumnMenuList.map((col) => {
                    const isVisible = !hiddenCols.has(col)
                    return (
                      <label
                        key={col}
                        className="flex items-center space-x-2 py-1 px-1 rounded hover:bg-gray-100 dark:hover:bg-white/5 cursor-pointer text-xs text-gray-800 dark:text-gray-200"
                      >
                        <input
                          type="checkbox"
                          checked={isVisible}
                          onChange={() => {
                            const next = new Set(hiddenCols)
                            if (isVisible) {
                              // Keep at least 1 column visible
                              if (visibleColumns.length > 1) next.add(col)
                            } else {
                              next.delete(col)
                            }
                            setHiddenCols(next)
                          }}
                          className="rounded bg-white dark:bg-[#18181b] border-gray-300 text-blue-600 focus:ring-0"
                        />
                        <span className="truncate font-mono text-[11px]" title={col}>
                          {col}
                        </span>
                      </label>
                    )
                  })}
                </div>
              </div>
            )}
          </div>

          <button
            onClick={() => void handleExportCsv()}
            disabled={isExporting || processedEntries.length === 0}
            className="flex items-center space-x-1 px-2.5 py-1 rounded-md bg-white dark:bg-[#28282c] hover:bg-gray-100 dark:hover:bg-[#323238] text-gray-800 dark:text-gray-200 border border-gray-300 dark:border-[#383840] shadow-xs disabled:opacity-40"
            title="导出当前可见列为 CSV（自动带 UTF-8 BOM 防止 Excel 中文乱码）"
          >
            {isExporting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Download className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            )}
            <span>导出 CSV</span>
          </button>

          <button
            onClick={() => void handleExportJson()}
            disabled={isExporting || processedEntries.length === 0}
            className="flex items-center space-x-1 px-2 py-1 rounded-md bg-white dark:bg-[#28282c] hover:bg-gray-100 dark:hover:bg-[#323238] text-gray-800 dark:text-gray-200 border border-gray-300 dark:border-[#383840] shadow-xs disabled:opacity-40"
            title="导出当前表格数据为 JSON"
          >
            <FileJson className="w-3.5 h-3.5 text-blue-500 dark:text-blue-400" />
            <span>JSON</span>
          </button>
        </div>
      </div>

      {/* Pagination Bar (when array exceeds minimum page size so user can adjust page size or navigate pages) */}
      {showPaginationBar && onPageChange && (
        <div className="flex items-center justify-between px-3 py-1 bg-gray-50/70 dark:bg-[#1c1c20] border-b border-gray-200 dark:border-[#2a2a30] text-[11px] text-gray-600 dark:text-gray-400 select-none">
          <div className="flex items-center space-x-2 font-mono">
            <span>
              显示第 {(rowNumberOffset + 1).toLocaleString()} ~{' '}
              {Math.min(rowNumberOffset + rows.length, effectiveTotalRows).toLocaleString()} 行，共{' '}
              <strong className="text-gray-900 dark:text-gray-100">{effectiveTotalRows.toLocaleString()}</strong> 行
            </span>
          </div>

          <div className="flex items-center space-x-2">
            {onPageSizeChange && (
              <label className="flex items-center space-x-1 text-[11px]">
                <span>每页</span>
                <select
                  value={pageSize}
                  onChange={(e) => onPageSizeChange(Number(e.target.value))}
                  className="bg-white dark:bg-[#252529] border border-gray-300 dark:border-[#3a3a42] rounded px-1.5 py-0.5 text-[11px] font-mono focus:outline-none"
                >
                  {[200, 500, 1000, 2000, 5000].map((size) => (
                    <option key={size} value={size}>
                      {size}
                    </option>
                  ))}
                </select>
                <span>行</span>
              </label>
            )}

            <div className="flex items-center space-x-1">
              <button
                disabled={page <= 0}
                onClick={() => onPageChange(Math.max(0, page - 1))}
                className="p-1 rounded border border-gray-300 dark:border-[#3a3a42] bg-white dark:bg-[#252529] hover:bg-gray-100 dark:hover:bg-[#323238] disabled:opacity-35"
                title="上一页"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <span className="font-mono px-1.5">
                {page + 1} / {totalPages}
              </span>
              <button
                disabled={page + 1 >= totalPages}
                onClick={() => onPageChange(Math.min(totalPages - 1, page + 1))}
                className="p-1 rounded border border-gray-300 dark:border-[#3a3a42] bg-white dark:bg-[#252529] hover:bg-gray-100 dark:hover:bg-[#323238] disabled:opacity-35"
                title="下一页"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Table Body with Virtualizer */}
      <div className="flex-1 flex overflow-hidden">
        <div
          ref={parentRef}
          className="flex-1 overflow-auto custom-scrollbar font-mono text-xs select-text"
        >
          <div style={{ minWidth: `${Math.max(visibleColumns.length * 160 + 64, 400)}px` }}>
            {/* Sticky Table Header */}
            <div className="sticky top-0 bg-gray-100 dark:bg-[#242428] border-b border-gray-300 dark:border-[#383840] z-20 flex font-sans font-semibold text-gray-800 dark:text-gray-300 select-none">
              <div className="w-14 flex-shrink-0 px-2 py-2 text-center text-gray-400 dark:text-gray-500 border-r border-gray-300 dark:border-[#333338]">
                #
              </div>
              {visibleColumns.map((col) => (
                <div
                  key={col}
                  onClick={() => handleSort(col)}
                  title={`${col}（点击排序：升序 → 降序 → 恢复）`}
                  className="group flex-1 min-w-[160px] px-3 py-2 flex items-center justify-between border-r border-gray-300 dark:border-[#333338] hover:bg-gray-200/70 dark:hover:bg-[#2c2c30] cursor-pointer transition-colors"
                >
                  <span className="truncate font-mono text-[11px]">{col}</span>
                  <span className="ml-1 text-gray-400 flex-shrink-0">
                    {sortCol === col ? (
                      sortDir === 'asc' ? (
                        <ArrowUp className="w-3 h-3 text-blue-600 dark:text-blue-400" />
                      ) : (
                        <ArrowDown className="w-3 h-3 text-blue-600 dark:text-blue-400" />
                      )
                    ) : (
                      <ArrowUpDown className="w-3 h-3 text-gray-400 dark:text-gray-600 opacity-0 group-hover:opacity-100" />
                    )}
                  </span>
                </div>
              ))}
            </div>

            {/* Virtualized Rows */}
            <div
              style={{
                height: `${rowVirtualizer.getTotalSize()}px`,
                width: '100%',
                position: 'relative',
              }}
            >
              {rowVirtualizer.getVirtualItems().map((virtualRow) => {
                const entry = processedEntries[virtualRow.index]
                if (!entry) return null
                const { displayRow, originalIndex } = entry
                const isSelected = selectedRowIndex === originalIndex

                return (
                  <div
                    key={virtualRow.index}
                    onClick={() => setSelectedRowIndex(originalIndex)}
                    style={{
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      width: '100%',
                      height: `${virtualRow.size}px`,
                      transform: `translateY(${virtualRow.start}px)`,
                    }}
                    className={`flex items-center border-b border-gray-200 dark:border-[#242428] cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-blue-100 text-blue-950 dark:bg-blue-600/20 dark:text-white font-medium'
                        : virtualRow.index % 2 === 0
                        ? 'bg-white hover:bg-gray-50 dark:bg-[#18181b] dark:hover:bg-[#202024]'
                        : 'bg-gray-50/60 hover:bg-gray-100/60 dark:bg-[#1b1b1f] dark:hover:bg-[#202024]'
                    }`}
                  >
                    <div className="w-14 flex-shrink-0 px-2 py-1.5 text-center text-gray-400 dark:text-gray-500 border-r border-gray-200 dark:border-[#242428] select-none text-[11px]">
                      {rowNumberOffset + originalIndex + 1}
                    </div>

                    {visibleColumns.map((col) => {
                      const isPlainObj =
                        displayRow !== null && typeof displayRow === 'object' && !Array.isArray(displayRow)
                      const val = isPlainObj ? displayRow[col] : displayRow
                      let displayVal = ''
                      let colorClass = 'text-gray-800 dark:text-gray-300'

                      if (val === null || val === undefined) {
                        displayVal = 'null'
                        colorClass = 'text-gray-400 dark:text-gray-500 italic'
                      } else if (typeof val === 'object') {
                        displayVal = JSON.stringify(val)
                        colorClass = 'text-blue-600 dark:text-blue-400'
                      } else if (typeof val === 'number') {
                        displayVal = String(val)
                        colorClass = 'text-emerald-700 dark:text-emerald-400'
                      } else if (typeof val === 'boolean') {
                        displayVal = String(val)
                        colorClass = 'text-sky-700 dark:text-sky-400 font-semibold'
                      } else {
                        displayVal = String(val)
                        colorClass = 'text-amber-800 dark:text-amber-300'
                      }

                      const isObjectCell = val !== null && typeof val === 'object'
                      const cellKey = `${virtualRow.index}:${col}`
                      return (
                        <div
                          key={col}
                          className={`group/cell flex-1 min-w-[160px] px-3 py-1.5 flex items-center justify-between gap-1 border-r border-gray-200 dark:border-[#242428] ${colorClass}`}
                          title={isObjectCell ? JSON.stringify(val, null, 2) : String(val ?? 'null')}
                        >
                          <span className="truncate">{displayVal}</span>
                          <button
                            onClick={(e) => {
                              e.stopPropagation()
                              void handleCopyCell(val, cellKey)
                            }}
                            title={isObjectCell ? '复制该子级 JSON' : '复制单元格内容'}
                            className={`flex-shrink-0 p-0.5 rounded bg-white/90 dark:bg-[#28282c]/90 border border-gray-300 dark:border-[#3c3c44] text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100 transition-opacity ${
                              copiedCellKey === cellKey ? 'opacity-100' : 'opacity-0 group-hover/cell:opacity-100'
                            }`}
                          >
                            {copiedCellKey === cellKey ? (
                              <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                          </button>
                        </div>
                      )
                    })}
                  </div>
                )
              })}
            </div>
          </div>
        </div>

        {/* Selected Row Detail Drawer */}
        {selectedRowIndex !== null && (
          <div className="w-80 max-w-[42vw] flex-shrink-0 border-l border-gray-200 dark:border-[#2d2d32] bg-gray-50 dark:bg-[#1e1e22] flex flex-col font-sans select-text shadow-lg">
            <div className="flex items-center justify-between px-3 py-2 border-b border-gray-200 dark:border-[#2d2d32] bg-gray-100 dark:bg-[#242428] select-none">
              <span className="text-xs font-semibold text-gray-800 dark:text-gray-200">行详情 (Row Inspector)</span>
              <div className="flex items-center space-x-1">
                {onOpenInNewTab && (
                  <button
                    onClick={() =>
                      onOpenInNewTab(JSON.stringify(selectedRowData, null, 2), `${baseExportName}_row.json`)
                    }
                    title="在新标签页以树形视图打开该行"
                    className="p-1 text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10 rounded"
                  >
                    <FilePlus2 className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  onClick={() => {
                    void copyTextToClipboard(JSON.stringify(selectedRowData, null, 2))
                      .then(() => {
                        setCopiedNotification(true)
                        setTimeout(() => setCopiedNotification(false), 1500)
                      })
                      .catch((err) => {
                        console.error('Failed to copy row JSON:', err)
                      })
                  }}
                  className="px-2 py-0.5 text-[11px] bg-white dark:bg-[#323238] hover:bg-gray-200 dark:hover:bg-[#3e3e46] text-gray-700 dark:text-gray-200 border border-gray-300 dark:border-[#44444c] rounded flex items-center space-x-1 shadow-xs"
                >
                  {copiedNotification ? (
                    <span className="text-emerald-600 dark:text-emerald-400 flex items-center">
                      <Check className="w-3 h-3 mr-0.5" /> 已复制
                    </span>
                  ) : (
                    <span>复制 JSON</span>
                  )}
                </button>
                <button
                  onClick={() => setSelectedRowIndex(null)}
                  className="text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 p-1 text-xs"
                >
                  ✕
                </button>
              </div>
            </div>
            <div className="flex-1 p-3 overflow-auto font-mono text-xs text-gray-800 dark:text-gray-300 custom-scrollbar bg-white dark:bg-[#161619]">
              <pre className="whitespace-pre-wrap break-all leading-relaxed">
                {JSON.stringify(selectedRowData, null, 2)}
              </pre>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

export const JsonTableView = React.memo(JsonTableViewComponent)
