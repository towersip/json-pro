import React, { useState, useEffect, useRef, useCallback } from 'react'
import { Header } from './components/Header/Header'
import { SearchBar } from './components/SearchBar/SearchBar'
import { VirtualJsonTree } from './components/TreeView/VirtualJsonTree'
import { JsonTableView } from './components/TableView/JsonTableView'
import { MonacoJsonEditor } from './components/EditorView/MonacoJsonEditor'
import { JsonStatsView } from './components/StatsView/JsonStatsView'
import { JsonDiffView } from './components/DiffView/JsonDiffView'
import { GenerateSampleModal } from './components/Modals/GenerateSampleModal'
import { ExportModal } from './components/Modals/ExportModal'
import { TabItem, ViewMode, VirtualTreeNode } from './types'
import { openFile } from './services/fileService'
import { generateSampleJson } from './services/sampleDataService'
import { useTheme } from './hooks/useTheme'
import { AlertCircle, Loader2 } from 'lucide-react'

export function App() {
  // Theme hook
  const { theme, resolvedTheme, accent, setTheme, setAccent, toggleTheme } = useTheme()

  // Parser Worker
  const parserWorkerRef = useRef<Worker | null>(null)

  // Modals
  const [isSampleModalOpen, setIsSampleModalOpen] = useState(false)
  const [isExportModalOpen, setIsExportModalOpen] = useState(false)

  // Tabs state
  const [tabs, setTabs] = useState<TabItem[]>([])
  const [activeTabId, setActiveTabId] = useState<string>('tab-1')

  const activeTab = tabs.find((t) => t.id === activeTabId)

  // Initialize Web Worker
  useEffect(() => {
    parserWorkerRef.current = new Worker(
      new URL('./workers/jsonParser.worker.ts', import.meta.url),
      { type: 'module' }
    )

    parserWorkerRef.current.onmessage = (e: MessageEvent) => {
      const { type, tabId, payload, progress, message } = e.data

      if (type === 'PROGRESS') {
        setTabs((prev) =>
          prev.map((tab) =>
            tab.id === tabId
              ? { ...tab, parseProgress: progress, loadingMessage: message }
              : tab
          )
        )
      } else if (type === 'PARSE_SUCCESS') {
        const { stats, flatNodes, candidateArrays, initialTable } = payload
        setTabs((prev) =>
          prev.map((tab) =>
            tab.id === tabId
              ? {
                  ...tab,
                  stats,
                  flatNodes,
                  candidateArrays: candidateArrays || [],
                  tableRows: initialTable?.rows || [],
                  tableColumns: initialTable?.columns || [],
                  isLoading: false,
                  parseProgress: 100,
                  loadingMessage: undefined,
                  error: undefined,
                }
              : tab
          )
        )
      } else if (type === 'TREE_REBUILT') {
        const { flatNodes } = payload
        setTabs((prev) =>
          prev.map((tab) =>
            tab.id === tabId ? { ...tab, flatNodes } : tab
          )
        )
      } else if (type === 'JSONPATH_SUCCESS') {
        const { flatNodes, matchCount, path } = payload
        setTabs((prev) =>
          prev.map((tab) =>
            tab.id === tabId
              ? {
                  ...tab,
                  isFiltered: path && path.trim() !== '',
                  flatNodes,
                  matchCount,
                  isLoading: false,
                }
              : tab
          )
        )
      } else if (type === 'JSONPATH_ERROR') {
        setTabs((prev) =>
          prev.map((tab) =>
            tab.id === tabId
              ? { ...tab, error: payload.error, isLoading: false }
              : tab
          )
        )
      } else if (type === 'TABLE_SLICE_RESULT') {
        const { rows, columns } = payload
        setTabs((prev) =>
          prev.map((tab) =>
            tab.id === tabId
              ? { ...tab, tableRows: rows, tableColumns: columns }
              : tab
          )
        )
      } else if (type === 'PARSE_ERROR') {
        setTabs((prev) =>
          prev.map((tab) =>
            tab.id === tabId
              ? {
                  ...tab,
                  isLoading: false,
                  error: payload.error,
                  loadingMessage: undefined,
                }
              : tab
          )
        )
      }
    }

    // Load initial sample data
    const initialText = generateSampleJson('small')
    const initialTab: TabItem = {
      id: 'tab-1',
      title: 'welcome.json',
      fileSize: initialText.length,
      rawText: initialText,
      flatNodes: [],
      candidateArrays: [],
      tableRows: [],
      tableColumns: [],
      isJsonL: false,
      viewMode: 'tree',
      searchQuery: '',
      searchOptions: {
        caseSensitive: false,
        isRegex: false,
        searchKeys: true,
        searchValues: true,
      },
      jsonPathQuery: '',
      isFiltered: false,
      stats: {
        fileSize: initialText.length,
        totalNodes: 0,
        totalKeys: 0,
        maxDepth: 0,
        arrayCount: 0,
        objectCount: 0,
        stringCount: 0,
        numberCount: 0,
        booleanCount: 0,
        nullCount: 0,
        typeDistribution: {},
        topLevelKeys: [],
        parseTimeMs: 0,
      },
      isLoading: true,
      parseProgress: 10,
      loadingMessage: '正在初始化...',
    }

    setTabs([initialTab])

    parserWorkerRef.current.postMessage({
      type: 'PARSE_RAW',
      payload: {
        tabId: 'tab-1',
        rawText: initialText,
        isJsonL: false,
        fileSize: initialText.length,
      },
    })

    return () => {
      parserWorkerRef.current?.terminate()
    }
  }, [])

  // Parse raw text for a tab via Worker
  const parseTabContent = useCallback((tabId: string, rawText: string, isJsonL = false, fileSize?: number) => {
    setTabs((prev) =>
      prev.map((t) =>
        t.id === tabId
          ? {
              ...t,
              rawText,
              isJsonL,
              fileSize: fileSize || rawText.length,
              isLoading: true,
              parseProgress: 15,
              loadingMessage: '正在读取分块并解析...',
              error: undefined,
              isFiltered: false,
            }
          : t
      )
    )

    parserWorkerRef.current?.postMessage({
      type: 'PARSE_RAW',
      payload: { tabId, rawText, isJsonL, fileSize: fileSize || rawText.length },
    })
  }, [])

  // Handle open file
  const handleOpenFile = async () => {
    try {
      const fileData = await openFile()
      if (!fileData) return

      const newTabId = `tab-${Date.now()}`
      const newTab: TabItem = {
        id: newTabId,
        title: fileData.fileName,
        filePath: fileData.filePath,
        fileSize: fileData.size,
        rawText: fileData.content,
        flatNodes: [],
        candidateArrays: [],
        tableRows: [],
        tableColumns: [],
        isJsonL: fileData.isJsonL,
        viewMode: 'tree',
        searchQuery: '',
        searchOptions: {
          caseSensitive: false,
          isRegex: false,
          searchKeys: true,
          searchValues: true,
        },
        jsonPathQuery: '',
        isFiltered: false,
        stats: {
          fileSize: fileData.size,
          totalNodes: 0,
          totalKeys: 0,
          maxDepth: 0,
          arrayCount: 0,
          objectCount: 0,
          stringCount: 0,
          numberCount: 0,
          booleanCount: 0,
          nullCount: 0,
          typeDistribution: {},
          topLevelKeys: [],
          parseTimeMs: 0,
        },
        isLoading: true,
        parseProgress: 15,
      }

      setTabs((prev) => [...prev, newTab])
      setActiveTabId(newTabId)
      parseTabContent(newTabId, fileData.content, fileData.isJsonL, fileData.size)
    } catch (err: any) {
      alert(`无法打开文件: ${err?.message || '未知错误'}`)
    }
  }

  // Handle Drag & Drop
  useEffect(() => {
    const handleDragOver = (e: DragEvent) => {
      e.preventDefault()
      e.stopPropagation()
    }

    const handleDrop = async (e: DragEvent) => {
      e.preventDefault()
      e.stopPropagation()

      if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
        const file = e.dataTransfer.files[0]
        const isJsonL = file.name.endsWith('.jsonl') || file.name.endsWith('.ndjson')
        const reader = new FileReader()
        reader.onload = (event) => {
          const content = event.target?.result as string
          const newTabId = `tab-${Date.now()}`
          const newTab: TabItem = {
            id: newTabId,
            title: file.name,
            fileSize: file.size,
            rawText: content,
            flatNodes: [],
            candidateArrays: [],
            tableRows: [],
            tableColumns: [],
            isJsonL,
            viewMode: 'tree',
            searchQuery: '',
            searchOptions: {
              caseSensitive: false,
              isRegex: false,
              searchKeys: true,
              searchValues: true,
            },
            jsonPathQuery: '',
            isFiltered: false,
            stats: {
              fileSize: file.size,
              totalNodes: 0,
              totalKeys: 0,
              maxDepth: 0,
              arrayCount: 0,
              objectCount: 0,
              stringCount: 0,
              numberCount: 0,
              booleanCount: 0,
              nullCount: 0,
              typeDistribution: {},
              topLevelKeys: [],
              parseTimeMs: 0,
            },
            isLoading: true,
            parseProgress: 15,
          }
          setTabs((prev) => [...prev, newTab])
          setActiveTabId(newTabId)
          parseTabContent(newTabId, content, isJsonL, file.size)
        }
        reader.readAsText(file)
      }
    }

    window.addEventListener('dragover', handleDragOver)
    window.addEventListener('drop', handleDrop)

    // Electron drop listener
    const cleanupElectron = window.electronAPI?.onFileDrop(async (filePath) => {
      const fileName = filePath.split('/').pop() || 'file.json'
      const isJsonL = fileName.endsWith('.jsonl') || fileName.endsWith('.ndjson')
      const fileRes = await window.electronAPI?.readFile(filePath)
      if (fileRes?.success && fileRes.content !== undefined) {
        const newTabId = `tab-${Date.now()}`
        const newTab: TabItem = {
          id: newTabId,
          title: fileName,
          filePath,
          fileSize: fileRes.size || fileRes.content.length,
          rawText: fileRes.content,
          flatNodes: [],
          candidateArrays: [],
          tableRows: [],
          tableColumns: [],
          isJsonL,
          viewMode: 'tree',
          searchQuery: '',
          searchOptions: {
            caseSensitive: false,
            isRegex: false,
            searchKeys: true,
            searchValues: true,
          },
          jsonPathQuery: '',
          isFiltered: false,
          stats: {
            fileSize: fileRes.size || fileRes.content.length,
            totalNodes: 0,
            totalKeys: 0,
            maxDepth: 0,
            arrayCount: 0,
            objectCount: 0,
            stringCount: 0,
            numberCount: 0,
            booleanCount: 0,
            nullCount: 0,
            typeDistribution: {},
            topLevelKeys: [],
            parseTimeMs: 0,
          },
          isLoading: true,
          parseProgress: 15,
        }
        setTabs((prev) => [...prev, newTab])
        setActiveTabId(newTabId)
        parseTabContent(newTabId, fileRes.content, isJsonL, fileRes.size)
      }
    })

    return () => {
      window.removeEventListener('dragover', handleDragOver)
      window.removeEventListener('drop', handleDrop)
      cleanupElectron?.()
    }
  }, [parseTabContent])

  // Tab management
  const handleNewTab = () => {
    const newTabId = `tab-${Date.now()}`
    const emptyJson = '{\n  "title": "新建 JSON 文档",\n  "created": "' + new Date().toISOString() + '"\n}'
    const newTab: TabItem = {
      id: newTabId,
      title: 'untitled.json',
      fileSize: emptyJson.length,
      rawText: emptyJson,
      flatNodes: [],
      candidateArrays: [],
      tableRows: [],
      tableColumns: [],
      isJsonL: false,
      viewMode: 'tree',
      searchQuery: '',
      searchOptions: {
        caseSensitive: false,
        isRegex: false,
        searchKeys: true,
        searchValues: true,
      },
      jsonPathQuery: '',
      isFiltered: false,
      stats: {
        fileSize: emptyJson.length,
        totalNodes: 0,
        totalKeys: 0,
        maxDepth: 0,
        arrayCount: 0,
        objectCount: 0,
        stringCount: 0,
        numberCount: 0,
        booleanCount: 0,
        nullCount: 0,
        typeDistribution: {},
        topLevelKeys: [],
        parseTimeMs: 0,
      },
      isLoading: true,
      parseProgress: 15,
    }
    setTabs((prev) => [...prev, newTab])
    setActiveTabId(newTabId)
    parseTabContent(newTabId, emptyJson, false)
  }

  const handleCloseTab = (id: string) => {
    if (tabs.length <= 1) return
    const nextTabs = tabs.filter((t) => t.id !== id)
    setTabs(nextTabs)
    if (activeTabId === id) {
      setActiveTabId(nextTabs[0].id)
    }
  }

  // Node Toggle in Virtual Tree
  const handleToggleNode = (node: VirtualTreeNode) => {
    if (!activeTab) return
    parserWorkerRef.current?.postMessage({
      type: 'TOGGLE_NODE',
      payload: {
        tabId: activeTab.id,
        path: node.path,
        isFiltered: activeTab.isFiltered,
      },
    })
  }

  // Tree Expand Level
  const handleExpandLevel = (level: number) => {
    if (!activeTab) return
    parserWorkerRef.current?.postMessage({
      type: 'EXPAND_LEVEL',
      payload: {
        tabId: activeTab.id,
        level,
        isFiltered: activeTab.isFiltered,
      },
    })
  }

  // Expand / Collapse All
  const handleCollapseAll = () => {
    if (!activeTab) return
    parserWorkerRef.current?.postMessage({
      type: 'COLLAPSE_ALL',
      payload: {
        tabId: activeTab.id,
        isFiltered: activeTab.isFiltered,
      },
    })
  }

  const handleExpandAll = () => {
    if (!activeTab) return
    handleExpandLevel(5)
  }

  // JSONPath Execute
  const handleExecuteJsonPath = (pathQuery: string) => {
    if (!activeTab) return
    setTabs((prev) =>
      prev.map((t) => (t.id === activeTabId ? { ...t, isLoading: true, jsonPathQuery: pathQuery } : t))
    )
    parserWorkerRef.current?.postMessage({
      type: 'EXECUTE_JSONPATH',
      payload: {
        tabId: activeTab.id,
        path: pathQuery,
      },
    })
  }

  const handleResetJsonPath = () => {
    if (!activeTab) return
    handleExecuteJsonPath('')
  }

  // Filter Subtree Shortcut
  const handleFilterSubtree = (path: string) => {
    if (!activeTab) return
    handleExecuteJsonPath(path)
  }

  // Table array selection
  const handleSelectTableArrayKey = (arrayKey: string) => {
    if (!activeTab) return
    parserWorkerRef.current?.postMessage({
      type: 'GET_TABLE_SLICE',
      payload: {
        tabId: activeTab.id,
        arrayKey,
        isFiltered: activeTab.isFiltered,
      },
    })
  }

  // Editor content changed
  const handleEditorChange = (newText: string) => {
    if (!activeTab) return
    setTabs((prev) =>
      prev.map((t) =>
        t.id === activeTabId ? { ...t, rawText: newText, isDirty: true } : t
      )
    )
  }

  // Sync editor changes back to tree on view switch
  const handleChangeViewMode = (mode: ViewMode) => {
    if (!activeTab) return

    if (activeTab.viewMode === 'editor' && mode !== 'editor' && activeTab.isDirty) {
      parseTabContent(activeTab.id, activeTab.rawText, activeTab.isJsonL)
    }

    setTabs((prev) =>
      prev.map((t) => (t.id === activeTabId ? { ...t, viewMode: mode } : t))
    )
  }

  // Keyboard Shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const isCmdOrCtrl = e.metaKey || e.ctrlKey
      if (isCmdOrCtrl && e.key.toLowerCase() === 'o') {
        e.preventDefault()
        handleOpenFile()
      } else if (isCmdOrCtrl && e.key.toLowerCase() === 'w') {
        e.preventDefault()
        if (activeTab) handleCloseTab(activeTab.id)
      } else if (isCmdOrCtrl && e.key === '1') {
        e.preventDefault()
        handleChangeViewMode('tree')
      } else if (isCmdOrCtrl && e.key === '2') {
        e.preventDefault()
        handleChangeViewMode('table')
      } else if (isCmdOrCtrl && e.key === '3') {
        e.preventDefault()
        handleChangeViewMode('editor')
      } else if (isCmdOrCtrl && e.key === '4') {
        e.preventDefault()
        handleChangeViewMode('stats')
      } else if (isCmdOrCtrl && e.key === '5') {
        e.preventDefault()
        handleChangeViewMode('diff')
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [activeTab, tabs])

  return (
    <div className="flex flex-col h-screen w-screen bg-white dark:bg-[#18181b] text-gray-900 dark:text-gray-200 overflow-hidden font-sans transition-colors">
      {/* Top Header & Tabs */}
      <Header
        tabs={tabs}
        activeTabId={activeTabId}
        theme={theme}
        accent={accent}
        onSelectTab={setActiveTabId}
        onCloseTab={handleCloseTab}
        onNewTab={handleNewTab}
        onOpenFile={handleOpenFile}
        onOpenSampleModal={() => setIsSampleModalOpen(true)}
        onOpenExportModal={() => setIsExportModalOpen(true)}
        onChangeViewMode={handleChangeViewMode}
        onToggleTheme={toggleTheme}
        onSetTheme={setTheme}
        onSetAccent={setAccent}
      />

      {/* Search and JSONPath Toolbar */}
      {activeTab && (activeTab.viewMode === 'tree' || activeTab.viewMode === 'table') && (
        <SearchBar
          searchQuery={activeTab.searchQuery}
          searchOptions={activeTab.searchOptions}
          jsonPathQuery={activeTab.jsonPathQuery}
          isJsonPathLoading={activeTab.isLoading}
          onSearchChange={(q) =>
            setTabs((prev) =>
              prev.map((t) => (t.id === activeTabId ? { ...t, searchQuery: q } : t))
            )
          }
          onOptionsChange={(opts) =>
            setTabs((prev) =>
              prev.map((t) => (t.id === activeTabId ? { ...t, searchOptions: opts } : t))
            )
          }
          onJsonPathChange={(p) =>
            setTabs((prev) =>
              prev.map((t) => (t.id === activeTabId ? { ...t, jsonPathQuery: p } : t))
            )
          }
          onExecuteJsonPath={handleExecuteJsonPath}
          onResetJsonPath={handleResetJsonPath}
          onExpandLevel={handleExpandLevel}
          onCollapseAll={handleCollapseAll}
          onExpandAll={handleExpandAll}
        />
      )}

      {/* Main Viewport Content Area */}
      <main className="flex-1 relative overflow-hidden flex flex-col">
        {/* Loading Overlay */}
        {activeTab?.isLoading && (
          <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-white/80 dark:bg-[#18181b]/85 backdrop-blur-sm select-none">
            <div className="flex flex-col items-center p-6 bg-white dark:bg-[#202024] border border-gray-200 dark:border-[#383840] rounded-2xl shadow-2xl space-y-4 max-w-sm w-full mx-4">
              <Loader2 className="w-8 h-8 text-blue-500 animate-spin" />
              <div className="text-center">
                <h4 className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                  {activeTab.loadingMessage || '正在极速处理数据...'}
                </h4>
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-1 font-mono">
                  {activeTab.title} ({Math.round(activeTab.fileSize / 1024)} KB)
                </p>
              </div>

              {/* Progress bar */}
              <div className="w-full bg-gray-200 dark:bg-[#18181b] rounded-full h-2 overflow-hidden border border-gray-300 dark:border-[#2d2d32]">
                <div
                  style={{ width: `${activeTab.parseProgress}%` }}
                  className="bg-blue-600 h-full rounded-full transition-all duration-300 shadow-sm"
                />
              </div>
            </div>
          </div>
        )}

        {/* Error Banner */}
        {activeTab?.error && (
          <div className="bg-rose-50 dark:bg-rose-950/40 border-b border-rose-200 dark:border-rose-800/50 px-4 py-2 flex items-center justify-between text-rose-700 dark:text-rose-300 text-xs">
            <div className="flex items-center space-x-2">
              <AlertCircle className="w-4 h-4 text-rose-500 dark:text-rose-400 flex-shrink-0" />
              <span>{activeTab.error}</span>
            </div>
            <button
              onClick={() =>
                setTabs((prev) =>
                  prev.map((t) => (t.id === activeTabId ? { ...t, error: undefined } : t))
                )
              }
              className="text-rose-600 hover:text-rose-800 dark:text-rose-400 dark:hover:text-rose-200 ml-2"
            >
              ✕
            </button>
          </div>
        )}

        {/* Dynamic View Mode Renderer */}
        {activeTab && (
          <div className="flex-1 h-full overflow-hidden">
            {activeTab.viewMode === 'tree' && (
              <VirtualJsonTree
                nodes={activeTab.flatNodes}
                onToggleNode={handleToggleNode}
                onFilterPath={handleFilterSubtree}
                searchQuery={activeTab.searchQuery}
              />
            )}

            {activeTab.viewMode === 'table' && (
              <JsonTableView
                candidateArrays={activeTab.candidateArrays}
                rows={activeTab.tableRows}
                columns={activeTab.tableColumns}
                onSelectArrayKey={handleSelectTableArrayKey}
              />
            )}

            {activeTab.viewMode === 'editor' && (
              <MonacoJsonEditor
                value={activeTab.rawText}
                onChange={handleEditorChange}
                onFormat={() => {
                  parseTabContent(activeTab.id, activeTab.rawText, activeTab.isJsonL)
                }}
                fileSize={activeTab.fileSize}
                theme={resolvedTheme}
              />
            )}

            {activeTab.viewMode === 'stats' && activeTab.stats && (
              <JsonStatsView
                stats={activeTab.stats}
                rawTextLength={activeTab.fileSize}
              />
            )}

            {activeTab.viewMode === 'diff' && (
              <JsonDiffView
                currentTab={activeTab}
                allTabs={tabs}
              />
            )}
          </div>
        )}
      </main>

      {/* Modals */}
      <GenerateSampleModal
        isOpen={isSampleModalOpen}
        onClose={() => setIsSampleModalOpen(false)}
        onSelectSample={(jsonText, title, isJsonL) => {
          const newTabId = `tab-${Date.now()}`
          const newTab: TabItem = {
            id: newTabId,
            title,
            fileSize: jsonText.length,
            rawText: jsonText,
            flatNodes: [],
            candidateArrays: [],
            tableRows: [],
            tableColumns: [],
            isJsonL: !!isJsonL,
            viewMode: 'tree',
            searchQuery: '',
            searchOptions: {
              caseSensitive: false,
              isRegex: false,
              searchKeys: true,
              searchValues: true,
            },
            jsonPathQuery: '',
            isFiltered: false,
            stats: {
              fileSize: jsonText.length,
              totalNodes: 0,
              totalKeys: 0,
              maxDepth: 0,
              arrayCount: 0,
              objectCount: 0,
              stringCount: 0,
              numberCount: 0,
              booleanCount: 0,
              nullCount: 0,
              typeDistribution: {},
              topLevelKeys: [],
              parseTimeMs: 0,
            },
            isLoading: true,
            parseProgress: 15,
          }
          setTabs((prev) => [...prev, newTab])
          setActiveTabId(newTabId)
          parseTabContent(newTabId, jsonText, isJsonL, jsonText.length)
        }}
      />

      {activeTab && (
        <ExportModal
          isOpen={isExportModalOpen}
          onClose={() => setIsExportModalOpen(false)}
          rawText={activeTab.rawText}
          parsedData={undefined}
          filteredData={undefined}
          isFiltered={activeTab.isFiltered}
          defaultFileName={activeTab.title}
        />
      )}
    </div>
  )
}
export default App
