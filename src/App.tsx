import React, { useState, useEffect, useRef, useCallback } from 'react'
import { Header } from './components/Header/Header'
import { JsonPane } from './components/Pane/JsonPane'
import { SplitDivider } from './components/SplitView/SplitDivider'
import { StatusBar } from './components/Footer/StatusBar'
import { GenerateSampleModal } from './components/Modals/GenerateSampleModal'
import { ExportModal } from './components/Modals/ExportModal'
import { AboutModal } from './components/Modals/AboutModal'
import { TabItem, ViewMode, SearchOptions, VirtualTreeNode } from './types'
import { openFile } from './services/fileService'
import { generateSampleJson } from './services/sampleDataService'
import { useTheme } from './hooks/useTheme'

export function App() {
  // Theme hook
  const { theme, resolvedTheme, accent, setTheme, setAccent, toggleTheme } = useTheme()

  // Parser Worker
  const parserWorkerRef = useRef<Worker | null>(null)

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
      } else if (type === 'DIFF_RESULT') {
        const { diffResults, stats, truncated } = payload
        setTabs((prev) =>
          prev.map((tab) =>
            tab.viewMode === 'diff' || tab.id === activeTabId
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
        setTabs((prev) =>
          prev.map((tab) =>
            tab.id === activeTabId
              ? { ...tab, error: payload.error, isDiffLoading: false }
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

    // Initialize Tabs on startup: prioritize pending files opened from Finder/OS
    const initApp = async () => {
      let initialFiles: string[] = []
      if (window.electronAPI?.getPendingFiles) {
        try {
          initialFiles = await window.electronAPI.getPendingFiles()
        } catch {
          initialFiles = []
        }
      }

      if (initialFiles && initialFiles.length > 0) {
        const loadedTabs: TabItem[] = []
        for (let i = 0; i < initialFiles.length; i++) {
          const filePath = initialFiles[i]
          const fileName = filePath.split('/').pop() || filePath.split('\\').pop() || 'file.json'
          const isJsonL = fileName.endsWith('.jsonl') || fileName.endsWith('.ndjson')
          const fileRes = await window.electronAPI?.readFile(filePath)
          if (fileRes?.success && fileRes.content !== undefined) {
            const tabId = `tab-${i + 1}`
            const tab: TabItem = {
              id: tabId,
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
              loadingMessage: '正在解析文件...',
            }
            loadedTabs.push(tab)
            parserWorkerRef.current?.postMessage({
              type: 'PARSE_RAW',
              payload: {
                tabId,
                rawText: fileRes.content,
                isJsonL,
                fileSize: fileRes.size || fileRes.content.length,
              },
            })
          }
        }
        if (loadedTabs.length > 0) {
          setTabs(loadedTabs)
          setActiveTabId(loadedTabs[0].id)
          return
        }
      }

      // Default: Load welcome.json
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

      parserWorkerRef.current?.postMessage({
        type: 'PARSE_RAW',
        payload: {
          tabId: 'tab-1',
          rawText: initialText,
          isJsonL: false,
          fileSize: initialText.length,
        },
      })
    }

    initApp()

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

  // Request Diff calculation from Worker
  const handleRequestDiff = useCallback((baseTabId: string, targetTabId: string, manualRightJson?: string) => {
    setTabs((prev) =>
      prev.map((t) => (t.id === baseTabId ? { ...t, isDiffLoading: true } : t))
    )
    parserWorkerRef.current?.postMessage({
      type: 'COMPUTE_DIFF',
      payload: {
        baseTabId,
        targetTabId,
        manualRightJson,
      },
    })
  }, [])

  // Toggle Split Screen Mode
  const handleToggleSplitView = useCallback(() => {
    setIsSplitView((prev) => {
      if (!prev) {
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
          setTabs((t) => [...t, secondTab])
          setLeftTabId(activeTabId)
          setRightTabId(secondTabId)
          parseTabContent(secondTabId, secondText, false, secondText.length)
        } else {
          setLeftTabId(activeTabId)
          const other = tabs.find((t) => t.id !== activeTabId)
          setRightTabId(other ? other.id : tabs[0].id)
        }
        return true
      } else {
        return false
      }
    })
  }, [tabs, activeTabId, parseTabContent])

  // Handle open file
  const handleOpenFile = useCallback(async () => {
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
      if (isSplitView) {
        setRightTabId(newTabId)
      }
      parseTabContent(newTabId, fileData.content, fileData.isJsonL, fileData.size)
    } catch (err: any) {
      alert(`无法打开文件: ${err?.message || '未知错误'}`)
    }
  }, [isSplitView, parseTabContent])

  // Tab management
  const handleNewTab = useCallback(() => {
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
    parserWorkerRef.current?.postMessage({
      type: 'TOGGLE_NODE',
      payload: {
        tabId: targetTab.id,
        path: node.path,
        isFiltered: targetTab.isFiltered,
      },
    })
  }, [tabs])

  // Tree Expand Level
  const handleExpandLevelForTab = useCallback((targetTabId: string, level: number) => {
    const targetTab = tabs.find((t) => t.id === targetTabId)
    if (!targetTab) return
    parserWorkerRef.current?.postMessage({
      type: 'EXPAND_LEVEL',
      payload: {
        tabId: targetTab.id,
        level,
        isFiltered: targetTab.isFiltered,
      },
    })
  }, [tabs])

  // Expand / Collapse All
  const handleCollapseAllForTab = useCallback((targetTabId: string) => {
    const targetTab = tabs.find((t) => t.id === targetTabId)
    if (!targetTab) return
    parserWorkerRef.current?.postMessage({
      type: 'COLLAPSE_ALL',
      payload: {
        tabId: targetTab.id,
        isFiltered: targetTab.isFiltered,
      },
    })
  }, [tabs])

  const handleExpandAllForTab = useCallback((targetTabId: string) => {
    handleExpandLevelForTab(targetTabId, 5)
  }, [handleExpandLevelForTab])

  // JSONPath Execute
  const handleExecuteJsonPathForTab = useCallback((targetTabId: string, pathQuery: string) => {
    setTabs((prev) =>
      prev.map((t) => (t.id === targetTabId ? { ...t, isLoading: true, jsonPathQuery: pathQuery } : t))
    )
    parserWorkerRef.current?.postMessage({
      type: 'EXECUTE_JSONPATH',
      payload: {
        tabId: targetTabId,
        path: pathQuery,
      },
    })
  }, [])

  // Table array selection
  const handleSelectTableArrayKeyForTab = useCallback((targetTabId: string, arrayKey: string) => {
    const targetTab = tabs.find((t) => t.id === targetTabId)
    if (!targetTab) return
    parserWorkerRef.current?.postMessage({
      type: 'GET_TABLE_SLICE',
      payload: {
        tabId: targetTab.id,
        arrayKey,
        isFiltered: targetTab.isFiltered,
      },
    })
  }, [tabs])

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
  const handleSearchChangeForTab = useCallback((targetTabId: string, q: string) => {
    setTabs((prev) =>
      prev.map((t) => (t.id === targetTabId ? { ...t, searchQuery: q } : t))
    )
  }, [])

  const handleSearchOptionsChangeForTab = useCallback((targetTabId: string, opts: SearchOptions) => {
    setTabs((prev) =>
      prev.map((t) => (t.id === targetTabId ? { ...t, searchOptions: opts } : t))
    )
  }, [])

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
      const fileName = filePath.split('/').pop() || filePath.split('\\').pop() || 'file.json'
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

        setTabs((prev) => {
          // If only 1 tab and it's the unmodified initial welcome.json, replace it!
          if (prev.length === 1 && prev[0].id === 'tab-1' && prev[0].title === 'welcome.json') {
            return [newTab]
          }
          return [...prev, newTab]
        })
        setActiveTabId(newTabId)
        parseTabContent(newTabId, fileRes.content, isJsonL, fileRes.size)
      }
    } catch (err) {
      console.error('Failed to open file from path:', err)
    }
  }, [parseTabContent])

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

  // Electron Menu Listeners & Pending Files on Startup (Registered once on mount)
  useEffect(() => {
    // 1. Process any pending files passed on startup (e.g. double clicked in Finder to launch)
    if (window.electronAPI?.getPendingFiles) {
      window.electronAPI.getPendingFiles().then((files) => {
        if (files && files.length > 0) {
          for (const f of files) {
            openFileFromPath(f)
          }
        }
      })
    }

    if (!window.electronAPI) return

    // 2. Listen for "About" menu click
    const cleanupAbout = window.electronAPI.onOpenAbout
      ? window.electronAPI.onOpenAbout(() => {
          setIsAboutModalOpen(true)
        })
      : window.electronAPI.onMenuAction('app:open-about', () => {
          setIsAboutModalOpen(true)
        })

    // 3. Listen for OS double click / Open with while app is already running
    const cleanupDrop = window.electronAPI.onFileDrop((filePath) => {
      openFileFromPath(filePath)
    })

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
