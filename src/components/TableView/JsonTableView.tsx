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
  Copy
} from 'lucide-react'
import { CandidateArray } from '../../types'
import { copyTextToClipboard, exportToCsv, saveFile } from '../../services/fileService'

interface JsonTableViewProps {
  candidateArrays: CandidateArray[]
  rows: any[]
  columns: string[]
  onSelectArrayKey?: (key: string) => void
}

export const JsonTableViewComponent: React.FC<JsonTableViewProps> = ({
  candidateArrays,
  rows,
  columns,
  onSelectArrayKey,
}) => {
  const [selectedArrayKey, setSelectedArrayKey] = useState<string>(candidateArrays[0]?.key || 'root')
  const [sortCol, setSortCol] = useState<string | null>(null)
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc')
  const [tableFilterInput, setTableFilterInput] = useState<string>('')
  const [debouncedTableFilter, setDebouncedTableFilter] = useState<string>('')
  const [hiddenCols, setHiddenCols] = useState<Set<string>>(new Set())
  const [showColMenu, setShowColMenu] = useState(false)
  const [selectedRowData, setSelectedRowData] = useState<any | null>(null)
  const [copiedNotification, setCopiedNotification] = useState(false)
  const [copiedCellKey, setCopiedCellKey] = useState<string | null>(null)

  // 150ms debounce for table search input
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedTableFilter(tableFilterInput)
    }, 150)
    return () => clearTimeout(timer)
  }, [tableFilterInput])

  // A pane is reused when switching tabs. Reset table-local state so the
  // selector, hidden columns, sort order and row inspector never leak across
  // documents.
  useEffect(() => {
    const firstKey = candidateArrays[0]?.key || 'root'
    setSelectedArrayKey(firstKey)
    setSortCol(null)
    setSortDir('asc')
    setHiddenCols(new Set())
    setTableFilterInput('')
    setDebouncedTableFilter('')
    setSelectedRowData(null)
    onSelectArrayKey?.(firstKey)
    // The callback is intentionally omitted: App creates a new callback when
    // tab state changes, but this effect should run only for a new array shape.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [candidateArrays])

  useEffect(() => {
    setHiddenCols((prev) => new Set([...prev].filter((column) => columns.includes(column))))
  }, [columns])

  useEffect(() => {
    setSelectedRowData(null)
  }, [rows])

  // Filtered and Sorted rows
  const processedRows = useMemo(() => {
    let list = rows

    // Text filtering with debounced query
    const q = debouncedTableFilter.trim().toLowerCase()
    if (q) {
      list = list.filter((item) => {
        if (item === null || item === undefined) return false
        if (typeof item === 'object') {
          return Object.values(item).some((val) =>
            val !== null && val !== undefined && String(val).toLowerCase().includes(q)
          )
        }
        return String(item).toLowerCase().includes(q)
      })
    }

    // Column sorting
    if (sortCol) {
      list = [...list].sort((a, b) => {
        const valA = a && typeof a === 'object' ? a[sortCol] : a
        const valB = b && typeof b === 'object' ? b[sortCol] : b

        if (valA === valB) return 0
        if (valA === null || valA === undefined) return 1
        if (valB === null || valB === undefined) return -1

        const compareRes = valA < valB ? -1 : 1
        return sortDir === 'asc' ? compareRes : -compareRes
      })
    }

    return list
  }, [rows, debouncedTableFilter, sortCol, sortDir])

  const visibleColumns = useMemo(() => {
    return columns.filter((c) => !hiddenCols.has(c))
  }, [columns, hiddenCols])

  // Virtualizer for table rows
  const parentRef = useRef<HTMLDivElement>(null)
  const rowVirtualizer = useVirtualizer({
    count: processedRows.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 36,
    overscan: 15,
  })

  // Handle Sort
  const handleSort = useCallback((col: string) => {
    setSortCol((prevCol) => {
      if (prevCol === col) {
        setSortDir((prevDir) => (prevDir === 'asc' ? 'desc' : 'asc'))
        return col
      } else {
        setSortDir('asc')
        return col
      }
    })
  }, [])

  // Handle Export CSV
  const handleExportCsv = async () => {
    const csv = exportToCsv(processedRows)
    await saveFile(csv, 'table_export.csv')
  }

  const handleCopyCellJson = useCallback(async (val: unknown, cellKey: string) => {
    try {
      await copyTextToClipboard(JSON.stringify(val, null, 2))
      setCopiedCellKey(cellKey)
      setTimeout(() => {
        setCopiedCellKey((current) => (current === cellKey ? null : current))
      }, 1500)
    } catch (err) {
      console.error('Failed to copy cell JSON:', err)
    }
  }, [])

  if (candidateArrays.length === 0 && rows.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-full text-gray-400 dark:text-gray-500 space-y-3 p-6 select-none">
        <TableIcon className="w-12 h-12 text-gray-300 dark:text-gray-600" />
        <p className="text-sm font-medium text-gray-600 dark:text-gray-400">当前 JSON 未检测到可转换的数组数据</p>
        <p className="text-xs text-gray-400 dark:text-gray-500 max-w-sm text-center">
          表格视图专用于渲染数组（如列表、对象集、日志记录）。请切换至树形视图 (Tree) 查看。
        </p>
      </div>
    )
  }

  return (
    <div className="flex flex-col h-full bg-white dark:bg-[#18181b] overflow-hidden transition-colors">
      {/* Table Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-gray-50 dark:bg-[#202024] border-b border-gray-200 dark:border-[#2d2d32]">
        {/* Left: Array selector + filter */}
        <div className="flex items-center space-x-2 flex-1 min-w-[300px]">
          {candidateArrays.length > 1 && (
            <div className="flex items-center space-x-1.5 text-xs text-gray-700 dark:text-gray-300">
              <Layers className="w-3.5 h-3.5 text-blue-500 dark:text-blue-400" />
              <select
                value={selectedArrayKey}
                onChange={(e) => {
                  setSelectedArrayKey(e.target.value)
                  onSelectArrayKey?.(e.target.value)
                }}
                className="bg-white dark:bg-[#18181b] text-gray-800 dark:text-gray-200 border border-gray-300 dark:border-[#383840] rounded-md px-2 py-1 text-xs focus:outline-none focus:border-blue-500 shadow-xs"
              >
                {candidateArrays.map((c) => (
                  <option key={c.key} value={c.key}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="relative flex-1 max-w-xs">
            <Search className="absolute left-2.5 top-2 w-3.5 h-3.5 text-gray-400 pointer-events-none" />
            <input
              type="text"
              value={tableFilterInput}
              onChange={(e) => setTableFilterInput(e.target.value)}
              placeholder="表格内快速过滤..."
              className="w-full h-7 pl-8 pr-3 text-xs bg-white dark:bg-[#18181b] text-gray-800 dark:text-gray-200 rounded-md border border-gray-300 dark:border-[#383840] focus:outline-none focus:border-blue-500 shadow-xs"
            />
          </div>

          <span className="text-xs text-gray-500 dark:text-gray-400 font-mono">
            {processedRows.length.toLocaleString()} 行
          </span>
        </div>

        {/* Right: Column manager & Export */}
        <div className="flex items-center space-x-2 text-xs">
          {/* Column Toggle Menu */}
          <div className="relative">
            <button
              onClick={() => setShowColMenu(!showColMenu)}
              className="flex items-center space-x-1 px-2.5 py-1 rounded-md bg-white dark:bg-[#28282c] hover:bg-gray-100 dark:hover:bg-[#323238] text-gray-700 dark:text-gray-300 border border-gray-300 dark:border-[#383840] shadow-xs"
            >
              <Eye className="w-3.5 h-3.5 text-gray-500 dark:text-gray-400" />
              <span>列显隐 ({visibleColumns.length}/{columns.length})</span>
            </button>

            {showColMenu && (
              <div className="absolute right-0 top-8 w-48 max-h-64 overflow-y-auto bg-white dark:bg-[#252528] border border-gray-200 dark:border-[#383840] rounded-xl shadow-xl p-2 z-50 animate-in fade-in zoom-in-95 duration-100">
                <div className="text-[11px] font-semibold text-gray-500 dark:text-gray-400 mb-1.5 pb-1 border-b border-gray-100 dark:border-[#333338]">
                  显示列配置
                </div>
                {columns.map((col) => {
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
                          if (isVisible) next.add(col)
                          else next.delete(col)
                          setHiddenCols(next)
                        }}
                        className="rounded bg-white dark:bg-[#18181b] border-gray-300 text-blue-600 focus:ring-0"
                      />
                      <span className="truncate">{col}</span>
                    </label>
                  )
                })}
              </div>
            )}
          </div>

          <button
            onClick={handleExportCsv}
            className="flex items-center space-x-1.5 px-2.5 py-1 rounded-md bg-white dark:bg-[#28282c] hover:bg-gray-100 dark:hover:bg-[#323238] text-gray-800 dark:text-gray-200 border border-gray-300 dark:border-[#383840] shadow-xs"
          >
            <Download className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            <span>导出 CSV</span>
          </button>
        </div>
      </div>

      {/* Main Table Body with Virtualizer */}
      <div className="flex-1 flex overflow-hidden">
        <div
          ref={parentRef}
          className="flex-1 overflow-auto custom-scrollbar font-mono text-xs select-text"
        >
          <div style={{ minWidth: `${Math.max(visibleColumns.length * 150 + 60, 400)}px` }}>
            {/* Sticky Table Header */}
            <div className="sticky top-0 bg-gray-100 dark:bg-[#242428] border-b border-gray-300 dark:border-[#383840] z-20 flex font-sans font-semibold text-gray-800 dark:text-gray-300 select-none">
              <div className="w-12 flex-shrink-0 px-2 py-2 text-center text-gray-400 dark:text-gray-500 border-r border-gray-300 dark:border-[#333338]">
                #
              </div>
              {visibleColumns.map((col) => (
                <div
                  key={col}
                  onClick={() => handleSort(col)}
                  className="group flex-1 min-w-[150px] px-3 py-2 flex items-center justify-between border-r border-gray-300 dark:border-[#333338] hover:bg-gray-200/70 dark:hover:bg-[#2c2c30] cursor-pointer transition-colors"
                >
                  <span className="truncate">{col}</span>
                  <span className="ml-1 text-gray-400">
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
                const row = processedRows[virtualRow.index]
                const isSelected = selectedRowData === row

                return (
                  <div
                    key={virtualRow.index}
                    onClick={() => setSelectedRowData(row)}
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
                    <div className="w-12 flex-shrink-0 px-2 py-1.5 text-center text-gray-400 dark:text-gray-500 border-r border-gray-200 dark:border-[#242428] select-none text-[11px]">
                      {virtualRow.index + 1}
                    </div>

                    {visibleColumns.map((col) => {
                      const val = row && typeof row === 'object' ? row[col] : row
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
                          className={`group/cell flex-1 min-w-[150px] px-3 py-1.5 flex items-center justify-between gap-1 border-r border-gray-200 dark:border-[#242428] ${colorClass}`}
                          title={isObjectCell ? JSON.stringify(val, null, 2) : String(val)}
                        >
                          <span className="truncate">{displayVal}</span>
                          {isObjectCell && (
                            <button
                              onClick={(e) => {
                                e.stopPropagation()
                                void handleCopyCellJson(val, cellKey)
                              }}
                              title="复制该子级 JSON"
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
                          )}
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
        {selectedRowData && (
          <div className="w-80 border-l border-gray-200 dark:border-[#2d2d32] bg-gray-50 dark:bg-[#1e1e22] flex flex-col font-sans select-text shadow-lg">
            <div className="flex items-center justify-between px-3 py-2 border-b border-gray-200 dark:border-[#2d2d32] bg-gray-100 dark:bg-[#242428]">
              <span className="text-xs font-semibold text-gray-800 dark:text-gray-200">行详情 (Row Inspector)</span>
              <div className="flex items-center space-x-1">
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
                  onClick={() => setSelectedRowData(null)}
                  className="text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 p-1 text-xs"
                >
                  ✕
                </button>
              </div>
            </div>
            <div className="flex-1 p-3 overflow-auto font-mono text-xs text-gray-800 dark:text-gray-300 custom-scrollbar">
              <pre className="whitespace-pre-wrap break-all">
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
