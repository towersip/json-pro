import React, { useState, useEffect, useRef, useCallback } from 'react'
import { Header } from './components/Header/Header'
import { JsonPane } from './components/Pane/JsonPane'
import { SplitDivider } from './components/SplitView/SplitDivider'
import { StatusBar } from './components/Footer/StatusBar'
import { GenerateSampleModal } from './components/Modals/GenerateSampleModal'
import { ExportModal } from './components/Modals/ExportModal'
import { AboutModal } from './components/Modals/AboutModal'
import { TabItem, ViewMode, SearchOptions, VirtualTreeNode } from './types'
import { getFileName, isJsonLinesFile, isLargeFileSize, openFile, openFileFromPath as readFileFromPath } from './services/fileService'
import { saveLargeFile } from './services/largeJsonService'
import { generateSampleJson } from './services/sampleDataService'
import { useTheme } from './hooks/useTheme'

type ExportFormat = 'formatted' | 'minified' | 'csv' | 'jsonl'
type ExportScope = 'all' | 'filtered'

function createTabId(): string {
  return `tab-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

export function App() {
  // Theme hook
  const { theme, resolvedTheme, accent, setTheme, setAccent, toggleTheme } = useTheme()

  // Parser Worker
  const parserWorkerRef = useRef<Worker | null>(null)
  const requestSequenceRef = useRef(0)
  const latestRequestRef = useRef(new Map<string, number>())
  const exportResolversRef = useRef(
    new Map<number, { resolve: (content: string) => void; reject: (error: Error) => void }>()
  )

  const createWorkerRequest = useCallback((key: string): number => {
    const requestId = ++requestSequenceRef.current
    latestRequestRef.current.set(key, requestId)
    return requestId
  }, [])

  const isLatestWorkerRequest = useCallback((key: string, requestId?: number): boolean => {
    return requestId === undefined || latestRequestRef.current.get(key) === requestId
  }, [])

  // Modals
  const [isSampleModalOpen, setIsSampleModalOpen] = useState(false)
  const [isExportModalOpen, setIsExportModalOpen] = useState(false)
  const [isAboutModalOpen, setIsAboutModalOpen] = useState(false)

  // Split View State
  const [isSplitView, setIsSplitView] = useState<boolean>(false)
  const [leftTabId, setLeftTabId] = useState<string>('tab-1')
  const [rightTabId, setRightTabId] = useState<string>('tab-2')
  const [splitRatio, setSplitRatio] = useState<number>(0.5)

  // Tabs state
  const [tabs, setTabs] = useState<TabItem[]>([])
  const [activeTabId, setActiveTabId] = useState<string>('tab-1')

  const leftTab = tabs.find((t) => t.id === (isSplitView ? leftTabId : activeTabId)) || tabs[0]
  const rightTab = tabs.find((t) => t.id === rightTabId) || tabs[1] || tabs[0]
  const activeTab = tabs.find((t) => t.id === activeTabId) || tabs[0]

  // Initialize Web Worker
  useEffect(() => {
    const worker = new Worker(
      new URL('./workers/jsonParser.worker.ts', import.meta.url),
      { type: 'module' }
    )
    parserWorkerRef.current = worker

    worker.onmessage = (e: MessageEvent) => {
      const { type, tabId, baseTabId, requestId, payload, progress, message } = e.data

      if (type === 'PROGRESS') {
        if (!isLatestWorkerRequest(`parse:${tabId}`, requestId)) return
        setTabs((prev) =>
          prev.map((tab) =>
            tab.id === tabId
              ? { ...tab, parseProgress: progress, loadingMessage: message }
              : tab
          )
        )
      } else if (type === 'PARSE_SUCCESS') {
        if (!isLatestWorkerRequest(`parse:${tabId}`, requestId)) return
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
                  isDirty: false,
                  matchCount: undefined,
                  searchMatchCount: 0,
                  searchMatchIndex: 0,
                }
              : tab
          )
        )
      } else if (type === 'TREE_REBUILT') {
        if (!isLatestWorkerRequest(`tree:${tabId}`, requestId)) return
        const { flatNodes } = payload
        setTabs((prev) =>
          prev.map((tab) =>
            tab.id === tabId ? { ...tab, flatNodes } : tab
          )
        )
      } else if (type === 'JSONPATH_SUCCESS') {
        if (!isLatestWorkerRequest(`jsonpath:${tabId}`, requestId)) return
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
        if (!isLatestWorkerRequest(`jsonpath:${tabId}`, requestId)) return
        setTabs((prev) =>
          prev.map((tab) =>
            tab.id === tabId
              ? { ...tab, error: payload.error, isLoading: false }
              : tab
          )
        )
      } else if (type === 'SEARCH_RESULT') {
        if (!isLatestWorkerRequest(`search:${tabId}`, requestId)) return
        setTabs((prev) =>
          prev.map((tab) =>
            tab.id === tabId
              ? { ...tab, flatNodes: payload.flatNodes, searchMatchCount: payload.matchCount, searchMatchIndex: 0, error: undefined }
              : tab
          )
        )
      } else if (type === 'SEARCH_ERROR') {
        if (!isLatestWorkerRequest(`search:${tabId}`, requestId)) return
        setTabs((prev) =>
          prev.map((tab) => (tab.id === tabId ? { ...tab, error: payload.error, searchMatchCount: 0, searchMatchIndex: 0 } : tab))
        )
      } else if (type === 'DIFF_RESULT') {
        if (!isLatestWorkerRequest(`diff:${baseTabId}`, requestId)) return
        const { diffResults, stats, truncated } = payload
        setTabs((prev) =>
          prev.map((tab) =>
            tab.id === baseTabId
              ? {
                  ...tab,
                  diffResults,
                  diffStats: stats,
                  diffTruncated: truncated,
                  isDiffLoading: false,
                }
              : tab
          )
        )
      } else if (type === 'DIFF_ERROR') {
        if (!isLatestWorkerRequest(`diff:${baseTabId}`, requestId)) return
        setTabs((prev) =>
          prev.map((tab) =>
            tab.id === baseTabId
              ? { ...tab, error: payload.error, isDiffLoading: false }
              : tab
          )
        )
      } else if (type === 'TABLE_SLICE_RESULT') {
        if (!isLatestWorkerRequest(`table:${tabId}`, requestId)) return
        const { rows, columns } = payload
        setTabs((prev) =>
          prev.map((tab) =>
            tab.id === tabId
              ? { ...tab, tableRows: rows, tableColumns: columns }
              : tab
          )
        )
      } else if (type === 'PARSE_ERROR') {
        if (!isLatestWorkerRequest(`parse:${tabId}`, requestId)) return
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
      } else if (type === 'EXPORT_CONTENT_RESULT') {
        const resolver = exportResolversRef.current.get(requestId)
        if (resolver) {
          exportResolversRef.current.delete(requestId)
          resolver.resolve(payload.content)
        }
      } else if (type === 'EXPORT_CONTENT_ERROR') {
        const resolver = exportResolversRef.current.get(requestId)
        if (resolver) {
          exportResolversRef.current.delete(requestId)
          resolver.reject(new Error(payload.error || '导出失败'))
        }
      }
    }

    // Load initial welcome.json tab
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
    setActiveTabId('tab-1')

    const requestId = createWorkerRequest('parse:tab-1')
    worker.postMessage({
      type: 'PARSE_RAW',
      payload: {
        tabId: 'tab-1',
        requestId,
        rawText: initialText,
        isJsonL: false,
        fileSize: initialText.length,
      },
    })

    return () => {
      worker.terminate()
      if (parserWorkerRef.current === worker) parserWorkerRef.current = null
    }
  }, [createWorkerRequest, isLatestWorkerRequest])

  // Parse raw text for a tab via Worker
  const parseTabContent = useCallback((tabId: string, rawText: string, isJsonL = false, fileSize?: number) => {
    const requestId = createWorkerRequest(`parse:${tabId}`)
    setTabs((prev) =>
      prev.map((t) =>
        t.id === tabId
          ? {
              ...t,
              rawText,
              isJsonL,
              fileSize: fileSize ?? rawText.length,
              flatNodes: [],
              candidateArrays: [],
              tableRows: [],
              tableColumns: [],
              isLoading: true,
              parseProgress: 15,
              loadingMessage: '正在读取分块并解析...',
              error: undefined,
              isFiltered: false,
              searchQuery: '',
              searchMatchIndex: 0,
              jsonPathQuery: '',
              matchCount: undefined,
              diffResults: undefined,
              diffStats: undefined,
              diffTruncated: undefined,
            }
          : t
      )
    )

    parserWorkerRef.current?.postMessage({
      type: 'PARSE_RAW',
      payload: { tabId, requestId, rawText, isJsonL, fileSize: fileSize ?? rawText.length },
    })
  }, [createWorkerRequest])

  // Request Diff calculation from Worker
  const handleRequestDiff = useCallback((baseTabId: string, targetTabId: string, manualRightJson?: string) => {
    const requestId = createWorkerRequest(`diff:${baseTabId}`)
    setTabs((prev) =>
      prev.map((t) => (t.id === baseTabId ? { ...t, isDiffLoading: true } : t))
    )
    parserWorkerRef.current?.postMessage({
      type: 'COMPUTE_DIFF',
      payload: {
        baseTabId,
        targetTabId,
        manualRightJson,
        requestId,
      },
    })
  }, [createWorkerRequest])

  const requestExportContent = useCallback(
    (tabId: string, format: ExportFormat, scope: ExportScope): Promise<string> => {
      const requestId = createWorkerRequest(`export:${tabId}`)
      return new Promise((resolve, reject) => {
        if (!parserWorkerRef.current) {
          reject(new Error('解析引擎尚未就绪'))
          return
        }
        exportResolversRef.current.set(requestId, { resolve, reject })
        parserWorkerRef.current?.postMessage({
          type: 'EXPORT_CONTENT',
          payload: {
            tabId,
            format,
            isFiltered: scope === 'filtered',
            requestId,
          },
        })
      })
    },
    [createWorkerRequest]
  )

  // Toggle Split Screen Mode
  const handleToggleSplitView = useCallback(() => {
    if (isSplitView) {
      setIsSplitView(false)
      return
    }

    if (tabs.length === 1) {
      const secondText = generateSampleJson('medium')
      const secondTabId = 'tab-2'
      const secondTab: TabItem = {
        id: secondTabId,
        title: 'products.json',
        fileSize: secondText.length,
        rawText: secondText,
        flatNodes: [],
        candidateArrays: [],
        tableRows: [],
        tableColumns: [],
        isJsonL: false,
        viewMode: 'table',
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
          fileSize: secondText.length,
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
      setTabs((prev) => [...prev, secondTab])
      setLeftTabId(activeTabId)
      setRightTabId(secondTabId)
      parseTabContent(secondTabId, secondText, false, secondText.length)
    } else {
      setLeftTabId(activeTabId)
      const other = tabs.find((t) => t.id !== activeTabId)
      setRightTabId(other ? other.id : tabs[0]?.id || activeTabId)
    }
    setIsSplitView(true)
  }, [isSplitView, tabs, activeTabId, parseTabContent])

  // Handle open file
  const handleOpenFile = useCallback(async () => {
    try {
      const fileData = await openFile()
      if (!fileData) return

      const existingTab = fileData.filePath ? tabs.find((tab) => tab.filePath === fileData.filePath) : undefined
      if (existingTab) {
        setActiveTabId(existingTab.id)
        if (isSplitView) setRightTabId(existingTab.id)
        return
      }

      const newTabId = createTabId()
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
        isLargeFile: fileData.isLargeFile,
        largeSource: fileData.largeSource,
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
        isLoading: !fileData.isLargeFile,
        parseProgress: fileData.isLargeFile ? 100 : 15,
        loadingMessage: fileData.isLargeFile ? '按需模式已就绪' : undefined,
      }

      setTabs((prev) =>
        prev.length === 1 && prev[0].title === 'welcome.json' ? [newTab] : [...prev, newTab]
      )
      setActiveTabId(newTabId)
      if (isSplitView) {
        setRightTabId(newTabId)
      }
      if (!fileData.isLargeFile) {
        parseTabContent(newTabId, fileData.content, fileData.isJsonL, fileData.size)
      }
    } catch (err: any) {
      alert(`无法打开文件: ${err?.message || '未知错误'}`)
    }
  }, [isSplitView, parseTabContent, tabs])

  // Tab management
  const handleNewTab = useCallback(() => {
    const newTabId = createTabId()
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
  }, [parseTabContent])

  const handleCloseTab = useCallback((id: string) => {
    if (tabs.length <= 1) return

    // Clean up memory in Worker thread
    parserWorkerRef.current?.postMessage({
      type: 'CLEANUP_TAB',
      payload: { tabId: id },
    })

    const nextTabs = tabs.filter((t) => t.id !== id)
    setTabs(nextTabs)
    if (activeTabId === id) {
      setActiveTabId(nextTabs[0].id)
    }
    if (leftTabId === id) {
      setLeftTabId(nextTabs[0].id)
    }
    if (rightTabId === id) {
      setRightTabId(nextTabs[1]?.id || nextTabs[0].id)
    }
  }, [tabs, activeTabId, leftTabId, rightTabId])

  // Node Toggle in Virtual Tree for a target tab
  const handleToggleNodeForTab = useCallback((targetTabId: string, node: VirtualTreeNode) => {
    const targetTab = tabs.find((t) => t.id === targetTabId)
    if (!targetTab) return
    const requestId = createWorkerRequest(`tree:${targetTabId}`)
    parserWorkerRef.current?.postMessage({
      type: 'TOGGLE_NODE',
      payload: {
        tabId: targetTab.id,
        path: node.path,
        isFiltered: targetTab.isFiltered,
        requestId,
      },
    })
  }, [tabs, createWorkerRequest])

  // Tree Expand Level
  const handleExpandLevelForTab = useCallback((targetTabId: string, level: number) => {
    const targetTab = tabs.find((t) => t.id === targetTabId)
    if (!targetTab) return
    const requestId = createWorkerRequest(`tree:${targetTabId}`)
    parserWorkerRef.current?.postMessage({
      type: 'EXPAND_LEVEL',
      payload: {
        tabId: targetTab.id,
        level,
        isFiltered: targetTab.isFiltered,
        requestId,
      },
    })
  }, [tabs, createWorkerRequest])

  // Expand / Collapse All
  const handleCollapseAllForTab = useCallback((targetTabId: string) => {
    const targetTab = tabs.find((t) => t.id === targetTabId)
    if (!targetTab) return
    const requestId = createWorkerRequest(`tree:${targetTabId}`)
    parserWorkerRef.current?.postMessage({
      type: 'COLLAPSE_ALL',
      payload: {
        tabId: targetTab.id,
        isFiltered: targetTab.isFiltered,
        requestId,
      },
    })
  }, [tabs, createWorkerRequest])

  const handleExpandAllForTab = useCallback((targetTabId: string) => {
    handleExpandLevelForTab(targetTabId, 5)
  }, [handleExpandLevelForTab])

  // JSONPath Execute
  const handleExecuteJsonPathForTab = useCallback((targetTabId: string, pathQuery: string) => {
    const requestId = createWorkerRequest(`jsonpath:${targetTabId}`)
    createWorkerRequest(`search:${targetTabId}`)
    setTabs((prev) =>
      prev.map((t) =>
        t.id === targetTabId
          ? { ...t, isLoading: true, jsonPathQuery: pathQuery, searchQuery: '', searchMatchCount: 0, searchMatchIndex: 0, error: undefined }
          : t
      )
    )
    parserWorkerRef.current?.postMessage({
      type: 'EXECUTE_JSONPATH',
      payload: {
        tabId: targetTabId,
        path: pathQuery,
        requestId,
      },
    })
  }, [createWorkerRequest])

  // Table array selection
  const handleSelectTableArrayKeyForTab = useCallback((targetTabId: string, arrayKey: string) => {
    const targetTab = tabs.find((t) => t.id === targetTabId)
    if (!targetTab) return
    const requestId = createWorkerRequest(`table:${targetTabId}`)
    parserWorkerRef.current?.postMessage({
      type: 'GET_TABLE_SLICE',
      payload: {
        tabId: targetTab.id,
        arrayKey,
        isFiltered: targetTab.isFiltered,
        requestId,
      },
    })
  }, [tabs, createWorkerRequest])

  // Editor content changed
  const handleEditorChangeForTab = useCallback((targetTabId: string, newText: string) => {
    setTabs((prev) =>
      prev.map((t) =>
        t.id === targetTabId ? { ...t, rawText: newText, isDirty: true } : t
      )
    )
  }, [])

  // Sync editor changes back to tree on view switch
  const handleChangeViewModeForTab = useCallback((targetTabId: string, mode: ViewMode) => {
    const targetTab = tabs.find((t) => t.id === targetTabId)
    if (!targetTab) return

    if (targetTab.viewMode === 'editor' && mode !== 'editor' && targetTab.isDirty) {
      parseTabContent(targetTab.id, targetTab.rawText, targetTab.isJsonL)
    }

    setTabs((prev) =>
      prev.map((t) => (t.id === targetTabId ? { ...t, viewMode: mode } : t))
    )
  }, [tabs, parseTabContent])

  // Search & Filter Callbacks
  const requestSearchForTab = useCallback((targetTabId: string, query: string, options: SearchOptions) => {
    const requestId = createWorkerRequest(`search:${targetTabId}`)
    parserWorkerRef.current?.postMessage({
      type: 'SEARCH',
      payload: {
        tabId: targetTabId,
        query,
        options,
        requestId,
      },
    })
  }, [createWorkerRequest])

  const handleSearchChangeForTab = useCallback((targetTabId: string, q: string) => {
    const targetTab = tabs.find((t) => t.id === targetTabId)
    createWorkerRequest(`jsonpath:${targetTabId}`)
    setTabs((prev) =>
      prev.map((t) =>
        t.id === targetTabId
          ? { ...t, searchQuery: q, searchMatchCount: q.trim() ? t.searchMatchCount : 0, searchMatchIndex: 0, isFiltered: false, jsonPathQuery: '' }
          : t
      )
    )
    if (targetTab) requestSearchForTab(targetTabId, q, targetTab.searchOptions)
  }, [tabs, requestSearchForTab])

  const handleSearchOptionsChangeForTab = useCallback((targetTabId: string, opts: SearchOptions) => {
    const targetTab = tabs.find((t) => t.id === targetTabId)
    createWorkerRequest(`jsonpath:${targetTabId}`)
    setTabs((prev) =>
      prev.map((t) => (t.id === targetTabId ? { ...t, searchOptions: opts, isFiltered: false, jsonPathQuery: '' } : t))
    )
    if (targetTab) requestSearchForTab(targetTabId, targetTab.searchQuery, opts)
  }, [tabs, requestSearchForTab, createWorkerRequest])

  const moveSearchMatchForTab = useCallback((targetTabId: string, direction: 1 | -1) => {
    setTabs((prev) =>
      prev.map((tab) => {
        if (tab.id !== targetTabId) return tab
        const matches = tab.flatNodes.filter((node) => node.isMatched)
        if (matches.length === 0) return tab
        const currentIndex = tab.searchMatchIndex ?? 0
        return {
          ...tab,
          searchMatchIndex: (currentIndex + direction + matches.length) % matches.length,
        }
      })
    )
  }, [])

  const handleNextSearchMatchForTab = useCallback((targetTabId: string) => {
    moveSearchMatchForTab(targetTabId, 1)
  }, [moveSearchMatchForTab])

  const handlePrevSearchMatchForTab = useCallback((targetTabId: string) => {
    moveSearchMatchForTab(targetTabId, -1)
  }, [moveSearchMatchForTab])

  const handleJsonPathChangeForTab = useCallback((targetTabId: string, p: string) => {
    setTabs((prev) =>
      prev.map((t) => (t.id === targetTabId ? { ...t, jsonPathQuery: p } : t))
    )
  }, [])

  const handleResetJsonPathForTab = useCallback((targetTabId: string) => {
    handleExecuteJsonPathForTab(targetTabId, '')
  }, [handleExecuteJsonPathForTab])

  // Open a file from file path (Double click in Finder / OS file association / Drop)
  const openFileFromPath = useCallback(async (filePath: string) => {
    if (!filePath) return
    try {
      const fileData = await readFileFromPath(filePath)
      const existingTab = tabs.find((tab) => tab.filePath === filePath)
      if (existingTab) {
        setActiveTabId(existingTab.id)
        if (isSplitView) setRightTabId(existingTab.id)
        return
      }

      const newTabId = createTabId()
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
        isLargeFile: fileData.isLargeFile,
        largeSource: fileData.largeSource,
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
        isLoading: !fileData.isLargeFile,
        parseProgress: fileData.isLargeFile ? 100 : 15,
        loadingMessage: fileData.isLargeFile ? '按需模式已就绪' : '正在解析...',
      }

      setTabs((prev) => {
        if (prev.length === 0 || (prev.length === 1 && prev[0].title === 'welcome.json')) {
          return [newTab]
        }
        return [...prev, newTab]
      })
      setActiveTabId(newTabId)
      if (isSplitView) setRightTabId(newTabId)
      if (!fileData.isLargeFile) {
        parseTabContent(newTabId, fileData.content, fileData.isJsonL, fileData.size)
      }
    } catch (err) {
      console.error('Failed to open file from path:', err)
    }
  }, [tabs, isSplitView, parseTabContent])

  // Stable refs for menu actions
  const menuActionsRef = useRef({
    handleNewTab,
    handleToggleSplitView,
    handleChangeViewModeForTab,
    setIsAboutModalOpen,
    setIsExportModalOpen,
    setIsSampleModalOpen,
    activeTabId,
  })

  useEffect(() => {
    menuActionsRef.current = {
      handleNewTab,
      handleToggleSplitView,
      handleChangeViewModeForTab,
      setIsAboutModalOpen,
      setIsExportModalOpen,
      setIsSampleModalOpen,
      activeTabId,
    }
  })

  // Electron Menu Listeners & Ready Handshake (Registered once on mount)
  useEffect(() => {
    if (!window.electronAPI) return

    // 1. Listen for "About" menu click
    const cleanupAbout = window.electronAPI.onOpenAbout
      ? window.electronAPI.onOpenAbout(() => {
          setIsAboutModalOpen(true)
        })
      : window.electronAPI.onMenuAction('app:open-about', () => {
          setIsAboutModalOpen(true)
        })

    // 2. Listen for OS double click / Open with while app is running
    const cleanupDrop = window.electronAPI.onFileDrop((filePath) => {
      openFileFromPath(filePath)
    })

    // 3. Handshake with main process: signal that React is ready and flush startup files
    if (window.electronAPI.signalRendererReady) {
      window.electronAPI.signalRendererReady().then((launchFiles) => {
        if (launchFiles && launchFiles.length > 0) {
          for (const f of launchFiles) {
            openFileFromPath(f)
          }
        }
      }).catch(() => {})
    }

    // 4. Other menu actions
    const cleanupNewTab = window.electronAPI.onMenuAction('app:new-tab', () => {
      menuActionsRef.current.handleNewTab()
    })
    const cleanupExport = window.electronAPI.onMenuAction('app:export', () => {
      setIsExportModalOpen(true)
    })
    const cleanupSample = window.electronAPI.onMenuAction('app:sample-data', () => {
      setIsSampleModalOpen(true)
    })
    const cleanupSwitchView = window.electronAPI.onMenuAction('app:switch-view', (mode: ViewMode) => {
      menuActionsRef.current.handleChangeViewModeForTab(menuActionsRef.current.activeTabId, mode)
    })
    const cleanupToggleSplit = window.electronAPI.onMenuAction('app:toggle-split', () => {
      menuActionsRef.current.handleToggleSplitView()
    })

    return () => {
      cleanupAbout?.()
      cleanupDrop?.()
      cleanupNewTab?.()
      cleanupExport?.()
      cleanupSample?.()
      cleanupSwitchView?.()
      cleanupToggleSplit?.()
    }
  }, [openFileFromPath])

  // Handle Drag & Drop in Web View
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
        const isJsonL = isJsonLinesFile(file.name)
        if (isLargeFileSize(file.size)) {
          const newTabId = createTabId()
          const newTab: TabItem = {
            id: newTabId,
            title: file.name,
            fileSize: file.size,
            rawText: '',
            flatNodes: [],
            candidateArrays: [],
            tableRows: [],
            tableColumns: [],
            isJsonL,
            isLargeFile: true,
            largeSource: { file, fileSize: file.size, isJsonL },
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
            isLoading: false,
            parseProgress: 100,
            loadingMessage: '按需模式已就绪',
          }
          setTabs((prev) => [...prev, newTab])
          setActiveTabId(newTabId)
          if (isSplitView) setRightTabId(newTabId)
          return
        }
        const reader = new FileReader()
        reader.onload = (event) => {
          const content = event.target?.result as string
          const newTabId = createTabId()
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
            isLargeFile: false,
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
          if (isSplitView) {
            setRightTabId(newTabId)
          }
          parseTabContent(newTabId, content, isJsonL, file.size)
        }
        reader.readAsText(file)
      }
    }

    window.addEventListener('dragover', handleDragOver)
    window.addEventListener('drop', handleDrop)

    return () => {
      window.removeEventListener('dragover', handleDragOver)
      window.removeEventListener('drop', handleDrop)
    }
  }, [parseTabContent, isSplitView])

  // Keyboard Shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const isCmdOrCtrl = e.metaKey || e.ctrlKey
      if (isCmdOrCtrl && e.key.toLowerCase() === 'o') {
        e.preventDefault()
        handleOpenFile()
      } else if (isCmdOrCtrl && e.key.toLowerCase() === 't') {
        e.preventDefault()
        handleNewTab()
      } else if (isCmdOrCtrl && e.key.toLowerCase() === 'e') {
        e.preventDefault()
        setIsExportModalOpen(true)
      } else if (isCmdOrCtrl && e.key.toLowerCase() === 'w') {
        e.preventDefault()
        if (activeTab) handleCloseTab(activeTab.id)
      } else if (isCmdOrCtrl && (e.key === '\\' || e.key === '|')) {
        e.preventDefault()
        handleToggleSplitView()
      } else if (isCmdOrCtrl && e.key === '1') {
        e.preventDefault()
        handleChangeViewModeForTab(activeTabId, 'tree')
      } else if (isCmdOrCtrl && e.key === '2') {
        e.preventDefault()
        handleChangeViewModeForTab(activeTabId, 'table')
      } else if (isCmdOrCtrl && e.key === '3') {
        e.preventDefault()
        handleChangeViewModeForTab(activeTabId, 'editor')
      } else if (isCmdOrCtrl && e.key === '4') {
        e.preventDefault()
        handleChangeViewModeForTab(activeTabId, 'stats')
      } else if (isCmdOrCtrl && e.key === '5') {
        e.preventDefault()
        handleChangeViewModeForTab(activeTabId, 'diff')
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [activeTab, handleCloseTab, handleOpenFile, handleNewTab, handleToggleSplitView, handleChangeViewModeForTab, activeTabId])

  return (
    <div className="flex flex-col h-screen w-screen bg-white dark:bg-[#18181b] text-gray-900 dark:text-gray-200 overflow-hidden font-sans transition-colors">
      {/* Top Header & Tabs */}
      <Header
        tabs={tabs}
        activeTabId={activeTabId}
        theme={theme}
        accent={accent}
        isSplitView={isSplitView}
        onSelectTab={setActiveTabId}
        onCloseTab={handleCloseTab}
        onNewTab={handleNewTab}
        onOpenFile={handleOpenFile}
        onOpenSampleModal={() => setIsSampleModalOpen(true)}
        onOpenExportModal={() => setIsExportModalOpen(true)}
        onOpenAbout={() => setIsAboutModalOpen(true)}
        onChangeViewMode={(mode) => handleChangeViewModeForTab(activeTabId, mode)}
        onToggleTheme={toggleTheme}
        onSetTheme={setTheme}
        onSetAccent={setAccent}
        onToggleSplitView={handleToggleSplitView}
      />

      {/* Main Viewport Content Area (Single or Split) */}
      <main className="flex-1 relative overflow-hidden flex">
        {isSplitView ? (
          /* Split View Mode: Left and Right Panes with Divider */
          <div className="flex-1 flex w-full h-full overflow-hidden">
            {/* Left Pane */}
            <div style={{ width: `${splitRatio * 100}%` }} className="h-full flex flex-col overflow-hidden">
              {leftTab && (
                <JsonPane
                  tab={leftTab}
                  allTabs={tabs}
                  isSplitView={true}
                  paneSide="left"
                  theme={resolvedTheme}
                  onSelectTab={setLeftTabId}
                  onCloseSplit={() => setIsSplitView(false)}
                  onChangeViewMode={(mode) => handleChangeViewModeForTab(leftTab.id, mode)}
                  onToggleNode={(node) => handleToggleNodeForTab(leftTab.id, node)}
                  onExpandLevel={(lvl) => handleExpandLevelForTab(leftTab.id, lvl)}
                  onCollapseAll={() => handleCollapseAllForTab(leftTab.id)}
                  onExpandAll={() => handleExpandAllForTab(leftTab.id)}
                  onSearchChange={(q) => handleSearchChangeForTab(leftTab.id, q)}
                  onSearchOptionsChange={(opts) => handleSearchOptionsChangeForTab(leftTab.id, opts)}
                  onNextSearchMatch={() => handleNextSearchMatchForTab(leftTab.id)}
                  onPrevSearchMatch={() => handlePrevSearchMatchForTab(leftTab.id)}
                  onJsonPathChange={(p) => handleJsonPathChangeForTab(leftTab.id, p)}
                  onExecuteJsonPath={(p) => handleExecuteJsonPathForTab(leftTab.id, p)}
                  onResetJsonPath={() => handleResetJsonPathForTab(leftTab.id)}
                  onFilterPath={(path) => handleExecuteJsonPathForTab(leftTab.id, path)}
                  onEditorChange={(text) => handleEditorChangeForTab(leftTab.id, text)}
                  onFormat={() => parseTabContent(leftTab.id, leftTab.rawText, leftTab.isJsonL)}
                  onSelectTableArrayKey={(key) => handleSelectTableArrayKeyForTab(leftTab.id, key)}
                  onRequestDiff={handleRequestDiff}
                />
              )}
            </div>

            {/* Draggable Divider */}
            <SplitDivider
              onResize={setSplitRatio}
              onReset={() => setSplitRatio(0.5)}
            />

            {/* Right Pane */}
            <div style={{ width: `${(1 - splitRatio) * 100}%` }} className="h-full flex flex-col overflow-hidden">
              {rightTab && (
                <JsonPane
                  tab={rightTab}
                  allTabs={tabs}
                  isSplitView={true}
                  paneSide="right"
                  theme={resolvedTheme}
                  onSelectTab={setRightTabId}
                  onCloseSplit={() => setIsSplitView(false)}
                  onChangeViewMode={(mode) => handleChangeViewModeForTab(rightTab.id, mode)}
                  onToggleNode={(node) => handleToggleNodeForTab(rightTab.id, node)}
                  onExpandLevel={(lvl) => handleExpandLevelForTab(rightTab.id, lvl)}
                  onCollapseAll={() => handleCollapseAllForTab(rightTab.id)}
                  onExpandAll={() => handleExpandAllForTab(rightTab.id)}
                  onSearchChange={(q) => handleSearchChangeForTab(rightTab.id, q)}
                  onSearchOptionsChange={(opts) => handleSearchOptionsChangeForTab(rightTab.id, opts)}
                  onNextSearchMatch={() => handleNextSearchMatchForTab(rightTab.id)}
                  onPrevSearchMatch={() => handlePrevSearchMatchForTab(rightTab.id)}
                  onJsonPathChange={(p) => handleJsonPathChangeForTab(rightTab.id, p)}
                  onExecuteJsonPath={(p) => handleExecuteJsonPathForTab(rightTab.id, p)}
                  onResetJsonPath={() => handleResetJsonPathForTab(rightTab.id)}
                  onFilterPath={(path) => handleExecuteJsonPathForTab(rightTab.id, path)}
                  onEditorChange={(text) => handleEditorChangeForTab(rightTab.id, text)}
                  onFormat={() => parseTabContent(rightTab.id, rightTab.rawText, rightTab.isJsonL)}
                  onSelectTableArrayKey={(key) => handleSelectTableArrayKeyForTab(rightTab.id, key)}
                  onRequestDiff={handleRequestDiff}
                />
              )}
            </div>
          </div>
        ) : (
          /* Single Viewport Mode */
          activeTab && (
            <JsonPane
              tab={activeTab}
              allTabs={tabs}
              isSplitView={false}
              paneSide="single"
              theme={resolvedTheme}
              onSelectTab={setActiveTabId}
              onChangeViewMode={(mode) => handleChangeViewModeForTab(activeTab.id, mode)}
              onToggleNode={(node) => handleToggleNodeForTab(activeTab.id, node)}
              onExpandLevel={(lvl) => handleExpandLevelForTab(activeTab.id, lvl)}
              onCollapseAll={() => handleCollapseAllForTab(activeTab.id)}
              onExpandAll={() => handleExpandAllForTab(activeTab.id)}
              onSearchChange={(q) => handleSearchChangeForTab(activeTab.id, q)}
              onSearchOptionsChange={(opts) => handleSearchOptionsChangeForTab(activeTab.id, opts)}
              onNextSearchMatch={() => handleNextSearchMatchForTab(activeTab.id)}
              onPrevSearchMatch={() => handlePrevSearchMatchForTab(activeTab.id)}
              onJsonPathChange={(p) => handleJsonPathChangeForTab(activeTab.id, p)}
              onExecuteJsonPath={(p) => handleExecuteJsonPathForTab(activeTab.id, p)}
              onResetJsonPath={() => handleResetJsonPathForTab(activeTab.id)}
              onFilterPath={(path) => handleExecuteJsonPathForTab(activeTab.id, path)}
              onEditorChange={(text) => handleEditorChangeForTab(activeTab.id, text)}
              onFormat={() => parseTabContent(activeTab.id, activeTab.rawText, activeTab.isJsonL)}
              onSelectTableArrayKey={(key) => handleSelectTableArrayKeyForTab(activeTab.id, key)}
              onRequestDiff={handleRequestDiff}
            />
          )
        )}
      </main>

      {/* Official Bottom Status Bar */}
      <StatusBar
        activeTab={activeTab}
        onOpenAbout={() => setIsAboutModalOpen(true)}
      />

      {/* Modals */}
      <AboutModal
        isOpen={isAboutModalOpen}
        onClose={() => setIsAboutModalOpen(false)}
      />

      <GenerateSampleModal
        isOpen={isSampleModalOpen}
        onClose={() => setIsSampleModalOpen(false)}
        onSelectSample={(jsonText, title, isJsonL) => {
          const newTabId = createTabId()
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
          if (isSplitView) {
            setRightTabId(newTabId)
          }
          parseTabContent(newTabId, jsonText, isJsonL, jsonText.length)
        }}
      />

      {activeTab && (
        <ExportModal
          isOpen={isExportModalOpen}
          onClose={() => setIsExportModalOpen(false)}
          tabId={activeTab.id}
          rawText={activeTab.rawText}
          parsedData={undefined}
          filteredData={undefined}
          isFiltered={activeTab.isFiltered}
          isLargeFile={activeTab.isLargeFile}
          defaultFileName={activeTab.title}
          onRequestContent={(format, scope) => requestExportContent(activeTab.id, format, scope)}
          onExportLargeFile={() =>
            activeTab.largeSource
              ? saveLargeFile(activeTab.largeSource, activeTab.title)
              : Promise.resolve(false)
          }
        />
      )}
    </div>
  )
}

export default App
