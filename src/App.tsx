import React, { useState, useEffect, useRef, useCallback } from 'react'
import { Upload, CheckCircle2, AlertCircle, Info, AlertTriangle, X } from 'lucide-react'
import { Header } from './components/Header/Header'
import { JsonPane } from './components/Pane/JsonPane'
import { SearchBarHandle } from './components/SearchBar/SearchBar'
import type { MonacoEditorHandle } from './components/EditorView/MonacoJsonEditor'
import type { LargeJsonTreeHandle } from './components/LargeJsonView/LargeJsonTree'
import { StatusBar } from './components/Footer/StatusBar'
import { GenerateSampleModal } from './components/Modals/GenerateSampleModal'
import { ExportModal } from './components/Modals/ExportModal'
import { AboutModal } from './components/Modals/AboutModal'
import { ImportModal } from './components/Modals/ImportModal'
import { ShortcutsModal } from './components/Modals/ShortcutsModal'
import {
  loadUpdatePreferences,
  saveUpdatePreferences,
  UpdateModal,
  UpdatePreferences,
} from './components/Modals/UpdateModal'
import {
  TabItem,
  ViewMode,
  SearchOptions,
  VirtualTreeNode,
  NodeCopyMode,
  JsonStats,
  RecentFileItem,
  ToastMessage,
  SchemaLanguage,
} from './types'
import {
  clearRecentFiles,
  copyTextToClipboard,
  getRecentFiles,
  getUtf8ByteLength,
  openFileFromPath as readFileFromPath,
  openFiles,
  OpenFileData,
  readBrowserFile,
  readTextFromClipboard,
  recordRecentFile,
  saveFile,
  saveFileDirect,
} from './services/fileService'
import { saveLargeFile } from './services/largeJsonService'
import { desktopApi, UpdateCheckResult, UpdateProgressEvent } from './services/desktopApi'
import { generateSampleJson } from './services/sampleDataService'
import { looksLikeJsonLines, repairJsonString, tryUnwrapEscapedJson } from './services/jsonUtils'
import { useTheme } from './hooks/useTheme'

type ExportFormat = 'formatted' | 'minified' | 'csv' | 'jsonl'
type ExportScope = 'all' | 'filtered'

const DEFAULT_TABLE_PAGE_SIZE = 1000

function createTabId(): string {
  return `tab-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

function createEmptyStats(fileSize = 0): JsonStats {
  return {
    fileSize,
    totalNodes: 0,
    totalKeys: 0,
    uniqueKeys: 0,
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
  }
}

function createBaseTab(overrides: Partial<TabItem> & { id: string; title: string }): TabItem {
  const fileSize = overrides.fileSize ?? getUtf8ByteLength(overrides.rawText || '')
  return {
    fileSize,
    rawText: '',
    flatNodes: [],
    candidateArrays: [],
    tableRows: [],
    tableColumns: [],
    tableTotalRows: 0,
    tablePage: 0,
    tablePageSize: DEFAULT_TABLE_PAGE_SIZE,
    tableArrayKey: '$',
    isJsonL: false,
    viewMode: 'tree',
    searchQuery: '',
    searchOptions: {
      caseSensitive: false,
      isRegex: false,
      searchKeys: true,
      searchValues: true,
      filterOnlyMatches: false,
    },
    jsonPathQuery: '',
    isFiltered: false,
    stats: createEmptyStats(fileSize),
    isLoading: false,
    parseProgress: 100,
    parseVersion: 0,
    ...overrides,
  }
}

export function App() {
  // Theme hook
  const { theme, resolvedTheme, accent, setTheme, setAccent } = useTheme()

  // Parser Worker & request resolvers
  const parserWorkerRef = useRef<Worker | null>(null)
  const requestSequenceRef = useRef(0)
  const latestRequestRef = useRef(new Map<string, number>())
  const exportResolversRef = useRef(
    new Map<number, { resolve: (content: string) => void; reject: (error: Error) => void }>()
  )
  const nodeJsonResolversRef = useRef(
    new Map<number, { resolve: (content: string) => void; reject: (error: Error) => void }>()
  )
  const schemaResolversRef = useRef(
    new Map<number, { resolve: (code: string) => void; reject: (error: Error) => void }>()
  )
  const searchBarRef = useRef<SearchBarHandle | null>(null)
  const editorRef = useRef<MonacoEditorHandle | null>(null)
  const largeTreeRef = useRef<LargeJsonTreeHandle | null>(null)
  const focusNonceRef = useRef(0)
  const pendingApplyToastRef = useRef(new Set<string>())

  const createWorkerRequest = useCallback((key: string): number => {
    const requestId = ++requestSequenceRef.current
    latestRequestRef.current.set(key, requestId)
    return requestId
  }, [])

  const isLatestWorkerRequest = useCallback((key: string, requestId?: number): boolean => {
    return requestId === undefined || latestRequestRef.current.get(key) === requestId
  }, [])

  // Modals & UI overlays
  const [isSampleModalOpen, setIsSampleModalOpen] = useState(false)
  const [isExportModalOpen, setIsExportModalOpen] = useState(false)
  const [isAboutModalOpen, setIsAboutModalOpen] = useState(false)
  const [isShortcutsModalOpen, setIsShortcutsModalOpen] = useState(false)
  const [isUpdateModalOpen, setIsUpdateModalOpen] = useState(false)
  const [isCheckingUpdate, setIsCheckingUpdate] = useState(false)
  const [updateResult, setUpdateResult] = useState<UpdateCheckResult | null>(null)
  const [updateProgress, setUpdateProgress] = useState<UpdateProgressEvent | null>(null)
  const [updatePrefs, setUpdatePrefs] = useState<UpdatePreferences>(() => loadUpdatePreferences())
  const [importModalState, setImportModalState] = useState<{ open: boolean; mode: 'paste' | 'url' }>({
    open: false,
    mode: 'paste',
  })
  const [isDraggingFile, setIsDraggingFile] = useState(false)
  const dragDepthRef = useRef(0)

  // Toast notifications
  const [toasts, setToasts] = useState<ToastMessage[]>([])
  const addToast = useCallback(
    (
      type: ToastMessage['type'],
      text: string,
      opts?: { actionLabel?: string; onAction?: () => void; durationMs?: number }
    ) => {
      const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
      setToasts((prev) => [...prev.slice(-3), { id, type, text, actionLabel: opts?.actionLabel, onAction: opts?.onAction }])
      const duration = opts?.durationMs ?? (type === 'error' ? 4200 : 2600)
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((item) => item.id !== id))
      }, duration)
    },
    []
  )

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id))
  }, [])

  // Recent files
  const [recentFiles, setRecentFiles] = useState<RecentFileItem[]>(() => getRecentFiles())

  // Tabs state
  const [tabs, setTabs] = useState<TabItem[]>([])
  const [activeTabId, setActiveTabId] = useState<string>('tab-1')
  const [focusTargetByTab, setFocusTargetByTab] = useState<
    Record<string, { path: string; nonce: number } | undefined>
  >({})
  const [searchNavNonceByTab, setSearchNavNonceByTab] = useState<Record<string, number>>({})

  const tabsRef = useRef<TabItem[]>(tabs)
  tabsRef.current = tabs
  const activeTabIdRef = useRef<string>(activeTabId)
  activeTabIdRef.current = activeTabId
  const openingFilePathsRef = useRef<Set<string>>(new Set())

  const activeTab = tabs.find((t) => t.id === activeTabId) || tabs[0]

  // Initialize Web Worker
  useEffect(() => {
    const worker = new Worker(
      new URL('./workers/jsonParser.worker.ts', import.meta.url),
      { type: 'module' }
    )
    parserWorkerRef.current = worker

    worker.onmessage = (e: MessageEvent) => {
      const { type, tabId, requestId, payload, progress, message } = e.data

      if (type === 'PROGRESS') {
        if (!isLatestWorkerRequest(`parse:${tabId}`, requestId)) return
        setTabs((prev) =>
          prev.map((tab) =>
            tab.id === tabId ? { ...tab, parseProgress: progress, loadingMessage: message } : tab
          )
        )
      } else if (type === 'PARSE_SUCCESS') {
        if (!isLatestWorkerRequest(`parse:${tabId}`, requestId)) return
        const { stats, flatNodes, candidateArrays, initialTable, isJsonL, autoDetectedJsonL } = payload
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
                  tableTotalRows: initialTable?.totalRows ?? initialTable?.rows?.length ?? 0,
                  tablePage: initialTable?.page ?? 0,
                  tablePageSize: initialTable?.pageSize ?? DEFAULT_TABLE_PAGE_SIZE,
                  tableArrayKey: initialTable?.arrayKey || candidateArrays?.[0]?.path || '$',
                  isJsonL: Boolean(isJsonL),
                  autoDetectedJsonL: Boolean(autoDetectedJsonL),
                  isLoading: false,
                  parseProgress: 100,
                  parseVersion: (tab.parseVersion ?? 0) + 1,
                  loadingMessage: undefined,
                  error: undefined,
                  parseErrorDetail: undefined,
                  matchCount: undefined,
                  searchMatchCount: 0,
                  searchVisibleMatchCount: 0,
                  searchMatchIndex: 0,
                }
              : tab
          )
        )
        if (pendingApplyToastRef.current.delete(tabId)) {
          addToast('success', '已重新解析并同步所有视图')
        }
        if (autoDetectedJsonL) {
          addToast('info', '已自动识别为 JSON Lines (JSONL) 逐行格式并完成解析')
        }
      } else if (type === 'TREE_REBUILT') {
        if (!isLatestWorkerRequest(`tree:${tabId}`, requestId)) return
        const { flatNodes, focusPath } = payload
        const visibleMatches = (flatNodes as VirtualTreeNode[]).filter((n) => n.isMatched).length
        setTabs((prev) =>
          prev.map((tab) =>
            tab.id === tabId
              ? {
                  ...tab,
                  flatNodes,
                  searchVisibleMatchCount: tab.searchQuery.trim() ? visibleMatches : 0,
                  searchMatchIndex:
                    visibleMatches > 0 ? Math.min(tab.searchMatchIndex ?? 0, visibleMatches - 1) : 0,
                }
              : tab
          )
        )
        if (focusPath) {
          const nextNonce = ++focusNonceRef.current
          setFocusTargetByTab((prev) => ({ ...prev, [tabId]: { path: focusPath, nonce: nextNonce } }))
        }
      } else if (type === 'JSONPATH_SUCCESS') {
        if (!isLatestWorkerRequest(`jsonpath:${tabId}`, requestId)) return
        const { flatNodes, candidateArrays, initialTable, matchCount, timeMs, path } = payload
        setTabs((prev) =>
          prev.map((tab) =>
            tab.id === tabId
              ? {
                  ...tab,
                  isFiltered: Boolean(path && path.trim() !== ''),
                  jsonPathQuery: path || '',
                  jsonPathTimeMs: timeMs,
                  flatNodes,
                  candidateArrays: candidateArrays || [],
                  tableRows: initialTable?.rows || [],
                  tableColumns: initialTable?.columns || [],
                  tableTotalRows: initialTable?.totalRows ?? initialTable?.rows?.length ?? 0,
                  tablePage: initialTable?.page ?? 0,
                  tablePageSize: initialTable?.pageSize ?? DEFAULT_TABLE_PAGE_SIZE,
                  tableArrayKey: initialTable?.arrayKey || candidateArrays?.[0]?.path || '$',
                  matchCount,
                  parseVersion: (tab.parseVersion ?? 0) + 1,
                  isLoading: false,
                  error: undefined,
                  parseErrorDetail: undefined,
                }
              : tab
          )
        )
      } else if (type === 'JSONPATH_ERROR') {
        if (!isLatestWorkerRequest(`jsonpath:${tabId}`, requestId)) return
        setTabs((prev) =>
          prev.map((tab) =>
            tab.id === tabId
              ? { ...tab, error: `JSONPath 错误: ${payload.error}`, parseErrorDetail: undefined, isLoading: false }
              : tab
          )
        )
      } else if (type === 'SEARCH_RESULT') {
        if (!isLatestWorkerRequest(`search:${tabId}`, requestId)) return
        const visibleCount = payload.visibleMatchCount ?? payload.matchCount ?? 0
        setTabs((prev) =>
          prev.map((tab) =>
            tab.id === tabId
              ? {
                  ...tab,
                  flatNodes: payload.flatNodes,
                  searchMatchCount: payload.matchCount,
                  searchVisibleMatchCount: visibleCount,
                  searchMatchIndex: 0,
                  error: undefined,
                  parseErrorDetail: undefined,
                }
              : tab
          )
        )
        if (visibleCount > 0) {
          const nextNonce = ++focusNonceRef.current
          setSearchNavNonceByTab((prev) => ({ ...prev, [tabId]: nextNonce }))
        }
      } else if (type === 'SEARCH_ERROR') {
        if (!isLatestWorkerRequest(`search:${tabId}`, requestId)) return
        setTabs((prev) =>
          prev.map((tab) =>
            tab.id === tabId
              ? {
                  ...tab,
                  error: payload.error,
                  parseErrorDetail: undefined,
                  searchMatchCount: 0,
                  searchVisibleMatchCount: 0,
                  searchMatchIndex: 0,
                }
              : tab
          )
        )
      } else if (type === 'TABLE_SLICE_RESULT') {
        if (!isLatestWorkerRequest(`table:${tabId}`, requestId)) return
        const { rows, columns, totalRows, page, pageSize, arrayKey } = payload
        const resolvedTotal = totalRows ?? rows.length
        setTabs((prev) =>
          prev.map((tab) => {
            if (tab.id !== tabId) return tab
            const resolvedKey = arrayKey || tab.tableArrayKey
            const updatedCandidates = tab.candidateArrays.map((c) => {
              if (c.path === resolvedKey && c.count === 0 && resolvedTotal > 0) {
                const baseName = c.path === '$' ? '根列表 ($)' : c.path.replace(/^\$\./, '')
                return {
                  ...c,
                  count: resolvedTotal,
                  label: `${baseName} (${resolvedTotal.toLocaleString()} 项)`,
                }
              }
              return c
            })
            return {
              ...tab,
              candidateArrays: updatedCandidates,
              tableRows: rows,
              tableColumns: columns,
              tableTotalRows: resolvedTotal,
              tablePage: page ?? 0,
              tablePageSize: pageSize ?? tab.tablePageSize,
              tableArrayKey: resolvedKey,
            }
          })
        )
      } else if (type === 'PARSE_ERROR') {
        if (!isLatestWorkerRequest(`parse:${tabId}`, requestId)) return
        pendingApplyToastRef.current.delete(tabId)
        setTabs((prev) =>
          prev.map((tab) =>
            tab.id === tabId
              ? {
                  ...tab,
                  isLoading: false,
                  flatNodes: [],
                  candidateArrays: [],
                  tableRows: [],
                  tableColumns: [],
                  tableTotalRows: 0,
                  stats: createEmptyStats(tab.fileSize),
                  parseVersion: (tab.parseVersion ?? 0) + 1,
                  error: payload.error,
                  parseErrorDetail: payload.detail,
                  loadingMessage: undefined,
                }
              : tab
          )
        )
      } else if (type === 'NODE_JSON_RESULT') {
        const resolver = nodeJsonResolversRef.current.get(requestId)
        if (resolver) {
          nodeJsonResolversRef.current.delete(requestId)
          resolver.resolve(payload.content)
        }
      } else if (type === 'NODE_JSON_ERROR') {
        const resolver = nodeJsonResolversRef.current.get(requestId)
        if (resolver) {
          nodeJsonResolversRef.current.delete(requestId)
          resolver.reject(new Error(payload.error || '复制节点 JSON 失败'))
        }
      } else if (type === 'SCHEMA_RESULT') {
        const resolver = schemaResolversRef.current.get(requestId)
        if (resolver) {
          schemaResolversRef.current.delete(requestId)
          resolver.resolve(payload.code)
        }
      } else if (type === 'SCHEMA_ERROR') {
        const resolver = schemaResolversRef.current.get(requestId)
        if (resolver) {
          schemaResolversRef.current.delete(requestId)
          resolver.reject(new Error(payload.error || 'Schema 生成失败'))
        }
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
    const initialBytes = getUtf8ByteLength(initialText)
    const initialTab = createBaseTab({
      id: 'tab-1',
      title: 'welcome.json',
      fileSize: initialBytes,
      rawText: initialText,
      isLoading: true,
      parseProgress: 10,
      loadingMessage: '正在初始化...',
    })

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
        fileSize: initialBytes,
      },
    })

    return () => {
      for (const resolver of exportResolversRef.current.values()) {
        resolver.reject(new Error('解析引擎已重启'))
      }
      exportResolversRef.current.clear()
      for (const resolver of nodeJsonResolversRef.current.values()) {
        resolver.reject(new Error('解析引擎已重启'))
      }
      nodeJsonResolversRef.current.clear()
      for (const resolver of schemaResolversRef.current.values()) {
        resolver.reject(new Error('解析引擎已重启'))
      }
      schemaResolversRef.current.clear()
      worker.terminate()
      if (parserWorkerRef.current === worker) parserWorkerRef.current = null
    }
  }, [createWorkerRequest, isLatestWorkerRequest, addToast])

  // Parse raw text for a tab via Worker
  const parseTabContent = useCallback(
    (tabId: string, rawText: string, isJsonL = false, fileSize?: number, keepDirty = false) => {
      const requestId = createWorkerRequest(`parse:${tabId}`)
      const resolvedByteSize = fileSize ?? getUtf8ByteLength(rawText)
      setTabs((prev) =>
        prev.map((t) =>
          t.id === tabId
            ? {
                ...t,
                rawText,
                isJsonL,
                isLargeFile: false,
                largeSource: undefined,
                fileSize: resolvedByteSize,
                flatNodes: [],
                candidateArrays: [],
                tableRows: [],
                tableColumns: [],
                tableTotalRows: 0,
                tablePage: 0,
                isLoading: true,
                parseProgress: 15,
                loadingMessage: '正在读取分块并解析...',
                error: undefined,
                parseErrorDetail: undefined,
                isFiltered: false,
                searchQuery: '',
                searchMatchCount: 0,
                searchVisibleMatchCount: 0,
                searchMatchIndex: 0,
                jsonPathQuery: '',
                jsonPathTimeMs: undefined,
                matchCount: undefined,
                isDirty: keepDirty ? t.isDirty : false,
              }
            : t
        )
      )

      parserWorkerRef.current?.postMessage({
        type: 'PARSE_RAW',
        payload: { tabId, requestId, rawText, isJsonL, fileSize: resolvedByteSize },
      })
    },
    [createWorkerRequest]
  )

  // Helper: add a new tab cleanly (replaces untouched welcome.json and frees its worker store)
  const addOrReplaceWelcomeTab = useCallback(
    (newTab: TabItem, parseAfterAdd = false) => {
      const current = tabsRef.current
      const shouldReplaceWelcome =
        current.length === 1 &&
        current[0].title === 'welcome.json' &&
        !current[0].isDirty &&
        !current[0].filePath
      const replacedWelcomeId = shouldReplaceWelcome ? current[0].id : null

      setTabs((prev) => {
        if (
          prev.length === 1 &&
          prev[0].title === 'welcome.json' &&
          !prev[0].isDirty &&
          !prev[0].filePath
        ) {
          return [newTab]
        }
        return [...prev, newTab]
      })
      if (replacedWelcomeId) {
        parserWorkerRef.current?.postMessage({
          type: 'CLEANUP_TAB',
          payload: { tabId: replacedWelcomeId },
        })
      }
      setActiveTabId(newTab.id)
      if (parseAfterAdd && !newTab.isLargeFile) {
        parseTabContent(newTab.id, newTab.rawText, newTab.isJsonL, newTab.fileSize)
      }
    },
    [parseTabContent]
  )

  // Mount OpenFileData into a tab
  const mountOpenFileData = useCallback(
    (fileData: OpenFileData) => {
      if (fileData.filePath) {
        const existingTab = tabsRef.current.find((tab) => tab.filePath === fileData.filePath)
        if (existingTab) {
          setActiveTabId(existingTab.id)
          return
        }
        setRecentFiles(
          recordRecentFile({
            filePath: fileData.filePath,
            fileName: fileData.fileName,
            fileSize: fileData.size,
            isJsonL: fileData.isJsonL,
          })
        )
      }

      const newTabId = createTabId()
      const newTab = createBaseTab({
        id: newTabId,
        title: fileData.fileName,
        filePath: fileData.filePath,
        fileSize: fileData.size,
        rawText: fileData.content,
        isJsonL: fileData.isJsonL,
        isLargeFile: fileData.isLargeFile,
        largeSource: fileData.largeSource,
        isLoading: !fileData.isLargeFile,
        parseProgress: fileData.isLargeFile ? 100 : 15,
        loadingMessage: fileData.isLargeFile ? '按需模式已就绪' : '正在解析...',
      })

      addOrReplaceWelcomeTab(newTab, !fileData.isLargeFile)
    },
    [addOrReplaceWelcomeTab]
  )

  const openInNewTab = useCallback(
    (jsonText: string, title: string, isJsonL = false, initialView: ViewMode = 'tree') => {
      const newTabId = createTabId()
      const byteSize = getUtf8ByteLength(jsonText)
      const newTab = createBaseTab({
        id: newTabId,
        title,
        fileSize: byteSize,
        rawText: jsonText,
        isJsonL,
        viewMode: initialView,
        isLoading: true,
        parseProgress: 15,
      })
      addOrReplaceWelcomeTab(newTab, true)
    },
    [addOrReplaceWelcomeTab]
  )

  const requestNodeJson = useCallback(
    (tabId: string, node: VirtualTreeNode, mode: NodeCopyMode): Promise<string> => {
      const targetTab = tabsRef.current.find((t) => t.id === tabId)
      const requestId = createWorkerRequest(`nodeJson:${tabId}`)
      return new Promise((resolve, reject) => {
        if (!parserWorkerRef.current) {
          reject(new Error('解析引擎尚未就绪'))
          return
        }
        nodeJsonResolversRef.current.set(requestId, { resolve, reject })
        parserWorkerRef.current.postMessage({
          type: 'GET_NODE_JSON',
          payload: {
            tabId,
            path: node.path,
            mode,
            key: node.key,
            isFiltered: Boolean(targetTab?.isFiltered),
            requestId,
          },
        })
      })
    },
    [createWorkerRequest]
  )

  const requestExportContent = useCallback(
    (tabId: string, format: ExportFormat, scope: ExportScope): Promise<string> => {
      const requestId = createWorkerRequest(`export:${tabId}`)
      return new Promise((resolve, reject) => {
        if (!parserWorkerRef.current) {
          reject(new Error('解析引擎尚未就绪'))
          return
        }
        exportResolversRef.current.set(requestId, { resolve, reject })
        parserWorkerRef.current.postMessage({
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

  const requestExportFullTable = useCallback(
    (tabId: string, format: 'csv' | 'json', visibleColumns: string[], flatten: boolean): Promise<string> => {
      const targetTab = tabsRef.current.find((t) => t.id === tabId)
      const requestId = createWorkerRequest(`export:${tabId}`)
      return new Promise((resolve, reject) => {
        if (!parserWorkerRef.current || !targetTab) {
          reject(new Error('解析引擎尚未就绪'))
          return
        }
        exportResolversRef.current.set(requestId, { resolve, reject })
        parserWorkerRef.current.postMessage({
          type: 'EXPORT_TABLE',
          payload: {
            tabId,
            arrayKey: targetTab.tableArrayKey || '$',
            isFiltered: Boolean(targetTab.isFiltered),
            format,
            columns: visibleColumns,
            flatten,
            requestId,
          },
        })
      })
    },
    [createWorkerRequest]
  )

  const requestSchemaCode = useCallback(
    (tabId: string, language: SchemaLanguage): Promise<string> => {
      const targetTab = tabsRef.current.find((t) => t.id === tabId)
      const requestId = createWorkerRequest(`schema:${tabId}:${language}`)
      return new Promise((resolve, reject) => {
        if (!parserWorkerRef.current || !targetTab) {
          reject(new Error('解析引擎尚未就绪'))
          return
        }
        schemaResolversRef.current.set(requestId, { resolve, reject })
        const rootName = (targetTab.title || 'Root').replace(/\.[^/.]+$/, '') || 'Root'
        parserWorkerRef.current.postMessage({
          type: 'GENERATE_SCHEMA',
          payload: {
            tabId,
            language,
            rootName,
            isFiltered: Boolean(targetTab.isFiltered),
            requestId,
          },
        })
      })
    },
    [createWorkerRequest]
  )

  // Handle open files (multi-file enabled)
  const handleOpenFile = useCallback(async () => {
    try {
      const loadedFiles = await openFiles()
      if (loadedFiles.length === 0) return
      for (const fileData of loadedFiles) {
        mountOpenFileData(fileData)
      }
    } catch (err: any) {
      addToast('error', `无法打开文件: ${err?.message || '未知错误'}`)
    }
  }, [mountOpenFileData, addToast])

  // Open a file from file path (Finder / Explorer / Recent Files / Native Drop)
  const openFileFromPath = useCallback(
    async (filePath: string) => {
      if (!filePath) return
      const existingBeforeRead = tabsRef.current.find((tab) => tab.filePath === filePath)
      if (existingBeforeRead) {
        setActiveTabId(existingBeforeRead.id)
        return
      }
      if (openingFilePathsRef.current.has(filePath)) return

      openingFilePathsRef.current.add(filePath)
      try {
        const fileData = await readFileFromPath(filePath)
        mountOpenFileData(fileData)
      } catch (err: any) {
        addToast('error', `打开失败: ${err?.message || filePath}`)
      } finally {
        openingFilePathsRef.current.delete(filePath)
      }
    },
    [mountOpenFileData, addToast]
  )

  // One-click Quick Paste JSON from clipboard (Cmd+Shift+V)
  const handleQuickPasteJson = useCallback(async () => {
    try {
      const raw = await readTextFromClipboard()
      const trimmed = raw.trim()
      if (!trimmed) {
        setImportModalState({ open: true, mode: 'paste' })
        addToast('info', '剪贴板为空，已为你打开粘贴导入窗口')
        return
      }
      const unwrapped = tryUnwrapEscapedJson(trimmed)
      if (unwrapped !== null) {
        openInNewTab(unwrapped, 'clipboard.json', false)
        addToast('success', '已从剪贴板读取并自动解包转义 JSON')
        return
      }
      const isJsonL = looksLikeJsonLines(trimmed)
      openInNewTab(trimmed, isJsonL ? 'clipboard.jsonl' : 'clipboard.json', isJsonL)
      addToast('success', isJsonL ? '已从剪贴板解析 JSONL 数据' : '已从剪贴板解析 JSON 数据')
    } catch {
      setImportModalState({ open: true, mode: 'paste' })
    }
  }, [openInNewTab, addToast])

  // Save active tab (Cmd+S / Cmd+Shift+S)
  const handleSaveTab = useCallback(
    async (tabId: string, forceSaveAs = false) => {
      const targetTab = tabsRef.current.find((t) => t.id === tabId)
      if (!targetTab) return

      if (targetTab.isLargeFile) {
        if (targetTab.largeSource) {
          try {
            const saved = await saveLargeFile(targetTab.largeSource, targetTab.title)
            if (saved) addToast('success', '已复制保存大文件副本')
          } catch (err: any) {
            addToast('error', err?.message || '保存大文件失败')
          }
        }
        return
      }

      try {
        const byteSize = getUtf8ByteLength(targetTab.rawText)
        if (!forceSaveAs && targetTab.filePath && desktopApi.isDesktop()) {
          await saveFileDirect(targetTab.filePath, targetTab.rawText)
          setTabs((prev) =>
            prev.map((t) =>
              t.id === tabId ? { ...t, isDirty: false, fileSize: byteSize } : t
            )
          )
          if (targetTab.isDirty) {
            parseTabContent(tabId, targetTab.rawText, targetTab.isJsonL, byteSize, false)
          }
          addToast('success', `已保存到 ${targetTab.title}`)
          return
        }

        const res = await saveFile(targetTab.rawText, targetTab.title)
        if (!res.saved) return

        setTabs((prev) =>
          prev.map((t) =>
            t.id === tabId
              ? {
                  ...t,
                  isDirty: false,
                  filePath: res.filePath ?? t.filePath,
                  title: res.fileName ?? t.title,
                  fileSize: byteSize,
                }
              : t
          )
        )
        if (res.filePath && res.fileName) {
          setRecentFiles(
            recordRecentFile({
              filePath: res.filePath,
              fileName: res.fileName,
              fileSize: byteSize,
              isJsonL: targetTab.isJsonL,
            })
          )
        }
        if (targetTab.isDirty) {
          parseTabContent(tabId, targetTab.rawText, targetTab.isJsonL, byteSize, false)
        }
        addToast('success', `已保存为 ${res.fileName || targetTab.title}`)
      } catch (err: any) {
        addToast('error', err?.message || '保存文件失败')
      }
    },
    [parseTabContent, addToast]
  )

  // Open Export Modal (sync dirty editor changes first so export never writes stale data!)
  const handleOpenExportModal = useCallback(() => {
    const current = tabsRef.current.find((t) => t.id === activeTabIdRef.current)
    if (current && current.isDirty && !current.isLargeFile) {
      parseTabContent(current.id, current.rawText, current.isJsonL, getUtf8ByteLength(current.rawText), true)
    }
    setIsExportModalOpen(true)
  }, [parseTabContent])

  // Tab management
  const handleNewTab = useCallback(() => {
    const emptyJson = '{\n  "title": "新建 JSON 文档",\n  "created": "' + new Date().toISOString() + '"\n}'
    const newTabId = createTabId()
    const byteSize = getUtf8ByteLength(emptyJson)
    const newTab = createBaseTab({
      id: newTabId,
      title: 'untitled.json',
      fileSize: byteSize,
      rawText: emptyJson,
      viewMode: 'editor',
      isLoading: true,
      parseProgress: 15,
    })
    setTabs((prev) => [...prev, newTab])
    setActiveTabId(newTabId)
    parseTabContent(newTabId, emptyJson, false, byteSize)
  }, [parseTabContent])

  const cleanupTabsInWorker = useCallback((ids: string[]) => {
    for (const id of ids) {
      parserWorkerRef.current?.postMessage({ type: 'CLEANUP_TAB', payload: { tabId: id } })
    }
  }, [])

  const handleCloseTab = useCallback(
    (id: string) => {
      const currentTabs = tabsRef.current
      if (currentTabs.length <= 1) return

      const closedIdx = currentTabs.findIndex((t) => t.id === id)
      cleanupTabsInWorker([id])

      const nextTabs = currentTabs.filter((t) => t.id !== id)
      setTabs(nextTabs)
      if (activeTabIdRef.current === id && nextTabs.length > 0) {
        const nextIdx = Math.min(Math.max(0, closedIdx), nextTabs.length - 1)
        setActiveTabId(nextTabs[nextIdx].id)
      }
    },
    [cleanupTabsInWorker]
  )

  const handleCloseOtherTabs = useCallback(
    (keepId: string) => {
      const toClose = tabsRef.current.filter((t) => t.id !== keepId).map((t) => t.id)
      if (toClose.length === 0) return
      cleanupTabsInWorker(toClose)
      setTabs((prev) => prev.filter((t) => t.id === keepId))
      setActiveTabId(keepId)
    },
    [cleanupTabsInWorker]
  )

  const handleCloseRightTabs = useCallback(
    (id: string) => {
      const currentTabs = tabsRef.current
      const idx = currentTabs.findIndex((t) => t.id === id)
      if (idx < 0 || idx >= currentTabs.length - 1) return
      const toClose = currentTabs.slice(idx + 1).map((t) => t.id)
      cleanupTabsInWorker(toClose)
      const nextTabs = currentTabs.slice(0, idx + 1)
      setTabs(nextTabs)
      if (toClose.includes(activeTabIdRef.current)) {
        setActiveTabId(id)
      }
    },
    [cleanupTabsInWorker]
  )

  const handleDuplicateTab = useCallback(
    (id: string) => {
      const source = tabsRef.current.find((t) => t.id === id)
      if (!source || source.isLargeFile) return
      openInNewTab(source.rawText, `${source.title.replace(/\.[^/.]+$/, '')}_copy.${source.isJsonL ? 'jsonl' : 'json'}`, source.isJsonL)
    },
    [openInNewTab]
  )

  const handleReloadTab = useCallback(
    async (id: string) => {
      const source = tabsRef.current.find((t) => t.id === id)
      if (!source?.filePath) return
      try {
        const fresh = await readFileFromPath(source.filePath)
        if (fresh.isLargeFile) {
          cleanupTabsInWorker([id])
          setTabs((prev) =>
            prev.map((t) =>
              t.id === id
                ? {
                    ...t,
                    fileSize: fresh.size,
                    isLargeFile: true,
                    largeSource: fresh.largeSource,
                    reloadNonce: (t.reloadNonce ?? 0) + 1,
                    isDirty: false,
                  }
                : t
            )
          )
        } else {
          parseTabContent(id, fresh.content, fresh.isJsonL, fresh.size, false)
        }
        addToast('success', `已从磁盘重新加载 ${source.title}`)
      } catch (err: any) {
        addToast('error', `重新加载失败: ${err?.message || '未知错误'}`)
      }
    },
    [cleanupTabsInWorker, parseTabContent, addToast]
  )

  // Tree Operations
  const handleToggleNodeForTab = useCallback(
    (targetTabId: string, node: VirtualTreeNode) => {
      const targetTab = tabsRef.current.find((t) => t.id === targetTabId)
      if (!targetTab) return
      const requestId = createWorkerRequest(`tree:${targetTabId}`)
      parserWorkerRef.current?.postMessage({
        type: 'TOGGLE_NODE',
        payload: { tabId: targetTab.id, path: node.path, isFiltered: targetTab.isFiltered, requestId },
      })
    },
    [createWorkerRequest]
  )

  const handleExpandLevelForTab = useCallback(
    (targetTabId: string, level: number) => {
      const targetTab = tabsRef.current.find((t) => t.id === targetTabId)
      if (!targetTab) return
      const requestId = createWorkerRequest(`tree:${targetTabId}`)
      parserWorkerRef.current?.postMessage({
        type: 'EXPAND_LEVEL',
        payload: { tabId: targetTab.id, level, isFiltered: targetTab.isFiltered, requestId },
      })
    },
    [createWorkerRequest]
  )

  const handleExpandSubtreeForTab = useCallback(
    (targetTabId: string, path: string) => {
      const targetTab = tabsRef.current.find((t) => t.id === targetTabId)
      if (!targetTab) return
      const requestId = createWorkerRequest(`tree:${targetTabId}`)
      parserWorkerRef.current?.postMessage({
        type: 'EXPAND_SUBTREE',
        payload: { tabId: targetTab.id, path, isFiltered: targetTab.isFiltered, requestId },
      })
    },
    [createWorkerRequest]
  )

  const handleCollapseSubtreeForTab = useCallback(
    (targetTabId: string, path: string) => {
      const targetTab = tabsRef.current.find((t) => t.id === targetTabId)
      if (!targetTab) return
      const requestId = createWorkerRequest(`tree:${targetTabId}`)
      parserWorkerRef.current?.postMessage({
        type: 'COLLAPSE_SUBTREE',
        payload: { tabId: targetTab.id, path, isFiltered: targetTab.isFiltered, requestId },
      })
    },
    [createWorkerRequest]
  )

  const handleCollapseAllForTab = useCallback(
    (targetTabId: string) => {
      const targetTab = tabsRef.current.find((t) => t.id === targetTabId)
      if (!targetTab) return
      const requestId = createWorkerRequest(`tree:${targetTabId}`)
      parserWorkerRef.current?.postMessage({
        type: 'COLLAPSE_ALL',
        payload: { tabId: targetTab.id, isFiltered: targetTab.isFiltered, requestId },
      })
    },
    [createWorkerRequest]
  )

  const handleExpandAllForTab = useCallback(
    (targetTabId: string) => {
      handleExpandLevelForTab(targetTabId, 12)
    },
    [handleExpandLevelForTab]
  )

  const handleJumpToPathForTab = useCallback(
    (targetTabId: string, path: string) => {
      const targetTab = tabsRef.current.find((t) => t.id === targetTabId)
      if (!targetTab) return
      setTabs((prev) => prev.map((t) => (t.id === targetTabId ? { ...t, viewMode: 'tree' } : t)))
      const requestId = createWorkerRequest(`tree:${targetTabId}`)
      parserWorkerRef.current?.postMessage({
        type: 'REVEAL_PATH',
        payload: { tabId: targetTabId, path, isFiltered: targetTab.isFiltered, requestId },
      })
    },
    [createWorkerRequest]
  )

  // JSONPath Execute
  const handleExecuteJsonPathForTab = useCallback(
    (targetTabId: string, pathQuery: string) => {
      const requestId = createWorkerRequest(`jsonpath:${targetTabId}`)
      createWorkerRequest(`search:${targetTabId}`)
      setTabs((prev) =>
        prev.map((t) =>
          t.id === targetTabId
            ? {
                ...t,
                isLoading: true,
                jsonPathQuery: pathQuery,
                searchQuery: '',
                searchMatchCount: 0,
                searchVisibleMatchCount: 0,
                searchMatchIndex: 0,
                error: undefined,
                parseErrorDetail: undefined,
              }
            : t
        )
      )
      parserWorkerRef.current?.postMessage({
        type: 'EXECUTE_JSONPATH',
        payload: { tabId: targetTabId, path: pathQuery, requestId },
      })
    },
    [createWorkerRequest]
  )

  // Table array / pagination selection
  const requestTableSliceForTab = useCallback(
    (targetTabId: string, arrayKey: string, page = 0, pageSize?: number) => {
      const targetTab = tabsRef.current.find((t) => t.id === targetTabId)
      if (!targetTab) return
      const requestId = createWorkerRequest(`table:${targetTabId}`)
      parserWorkerRef.current?.postMessage({
        type: 'GET_TABLE_SLICE',
        payload: {
          tabId: targetTab.id,
          arrayKey,
          isFiltered: targetTab.isFiltered,
          page,
          pageSize: pageSize ?? targetTab.tablePageSize ?? DEFAULT_TABLE_PAGE_SIZE,
          requestId,
        },
      })
    },
    [createWorkerRequest]
  )

  const handleOpenArrayInTableForTab = useCallback(
    (targetTabId: string, arrayPath: string) => {
      const targetTab = tabsRef.current.find((t) => t.id === targetTabId)
      if (!targetTab) return
      setTabs((prev) =>
        prev.map((t) => {
          if (t.id !== targetTabId) return t
          const hasCandidate = t.candidateArrays.some((c) => c.path === arrayPath)
          const nextCandidates = hasCandidate
            ? t.candidateArrays
            : [
                {
                  key: arrayPath,
                  path: arrayPath,
                  label: `${arrayPath.replace(/^\$\./, '')}`,
                  count: 0,
                },
                ...t.candidateArrays,
              ]
          return {
            ...t,
            viewMode: 'table',
            tableArrayKey: arrayPath,
            tablePage: 0,
            candidateArrays: nextCandidates,
          }
        })
      )
      requestTableSliceForTab(targetTabId, arrayPath, 0)
    },
    [requestTableSliceForTab]
  )

  // Editor content changed
  const handleEditorChangeForTab = useCallback((targetTabId: string, newText: string) => {
    const byteSize = getUtf8ByteLength(newText)
    setTabs((prev) =>
      prev.map((t) =>
        t.id === targetTabId ? { ...t, rawText: newText, fileSize: byteSize, isDirty: true } : t
      )
    )
  }, [])

  // Sync editor changes back to tree on view switch
  const handleChangeViewModeForTab = useCallback(
    (targetTabId: string, mode: ViewMode) => {
      const targetTab = tabsRef.current.find((t) => t.id === targetTabId)
      if (!targetTab) return

      if (targetTab.viewMode === 'editor' && mode !== 'editor' && targetTab.isDirty && !targetTab.isLargeFile) {
        parseTabContent(
          targetTab.id,
          targetTab.rawText,
          targetTab.isJsonL,
          getUtf8ByteLength(targetTab.rawText),
          true
        )
      }

      setTabs((prev) => prev.map((t) => (t.id === targetTabId ? { ...t, viewMode: mode } : t)))
    },
    [parseTabContent]
  )

  // Error Recovery: Smart Repair / Switch to JSONL / Jump to Editor Error Line
  const handleRepairJsonForTab = useCallback(
    (targetTabId: string) => {
      const targetTab = tabsRef.current.find((t) => t.id === targetTabId)
      if (!targetTab || targetTab.isLargeFile) return
      const res = repairJsonString(targetTab.rawText, 2)
      if (res.success && res.repaired !== undefined) {
        const byteSize = getUtf8ByteLength(res.repaired)
        setTabs((prev) =>
          prev.map((t) => (t.id === targetTabId ? { ...t, rawText: res.repaired!, fileSize: byteSize, isDirty: true } : t))
        )
        parseTabContent(targetTabId, res.repaired, false, byteSize, true)
        addToast('success', `智能修复成功：${res.changes.join('、')}`)
      } else {
        addToast('error', res.error || '自动修复失败，请前往代码视图手动检查')
      }
    },
    [parseTabContent, addToast]
  )

  const handleToggleJsonLModeForTab = useCallback(
    (targetTabId: string, forceJsonL?: boolean) => {
      const targetTab = tabsRef.current.find((t) => t.id === targetTabId)
      if (!targetTab || targetTab.isLargeFile) return
      const nextJsonL = forceJsonL ?? !targetTab.isJsonL
      parseTabContent(
        targetTabId,
        targetTab.rawText,
        nextJsonL,
        getUtf8ByteLength(targetTab.rawText),
        Boolean(targetTab.isDirty)
      )
      addToast('info', `已切换为 ${nextJsonL ? 'JSONL (逐行)' : '标准 JSON'} 解析模式`)
    },
    [parseTabContent, addToast]
  )

  const handleJumpToErrorInEditorForTab = useCallback((targetTabId: string) => {
    const targetTab = tabsRef.current.find((t) => t.id === targetTabId)
    if (!targetTab) return
    const line = targetTab.parseErrorDetail?.line ?? 1
    const column = targetTab.parseErrorDetail?.column ?? 1
    setTabs((prev) =>
      prev.map((t) =>
        t.id === targetTabId
          ? { ...t, viewMode: 'editor', editorCursorTarget: { line, column, nonce: Date.now() } }
          : t
      )
    )
  }, [])

  // Search & Filter Callbacks (preserves active JSONPath filter!)
  const requestSearchForTab = useCallback(
    (targetTabId: string, query: string, options: SearchOptions) => {
      const targetTab = tabsRef.current.find((t) => t.id === targetTabId)
      const requestId = createWorkerRequest(`search:${targetTabId}`)
      parserWorkerRef.current?.postMessage({
        type: 'SEARCH',
        payload: {
          tabId: targetTabId,
          query,
          options,
          isFiltered: Boolean(targetTab?.isFiltered),
          requestId,
        },
      })
    },
    [createWorkerRequest]
  )

  const handleSearchChangeForTab = useCallback(
    (targetTabId: string, q: string) => {
      const targetTab = tabsRef.current.find((t) => t.id === targetTabId)
      setTabs((prev) =>
        prev.map((t) =>
          t.id === targetTabId
            ? {
                ...t,
                searchQuery: q,
                searchMatchCount: q.trim() ? t.searchMatchCount : 0,
                searchVisibleMatchCount: q.trim() ? t.searchVisibleMatchCount : 0,
                searchMatchIndex: 0,
              }
            : t
        )
      )
      if (targetTab) requestSearchForTab(targetTabId, q, targetTab.searchOptions)
    },
    [requestSearchForTab]
  )

  const handleSearchOptionsChangeForTab = useCallback(
    (targetTabId: string, opts: SearchOptions) => {
      const targetTab = tabsRef.current.find((t) => t.id === targetTabId)
      setTabs((prev) => prev.map((t) => (t.id === targetTabId ? { ...t, searchOptions: opts } : t)))
      if (targetTab) requestSearchForTab(targetTabId, targetTab.searchQuery, opts)
    },
    [requestSearchForTab]
  )

  const moveSearchMatchForTab = useCallback((targetTabId: string, direction: 1 | -1) => {
    const targetTab = tabsRef.current.find((tab) => tab.id === targetTabId)
    if (!targetTab) return
    const matches = targetTab.flatNodes.filter((node) => node.isMatched)
    if (matches.length === 0) return

    const nextNonce = ++focusNonceRef.current
    setTabs((prev) =>
      prev.map((tab) => {
        if (tab.id !== targetTabId) return tab
        const currentMatches = tab.flatNodes.filter((node) => node.isMatched)
        if (currentMatches.length === 0) return tab
        const currentIndex = tab.searchMatchIndex ?? 0
        return {
          ...tab,
          searchMatchIndex: (currentIndex + direction + currentMatches.length) % currentMatches.length,
        }
      })
    )
    setSearchNavNonceByTab((prev) => ({ ...prev, [targetTabId]: nextNonce }))
  }, [])

  const handleJsonPathChangeForTab = useCallback((targetTabId: string, p: string) => {
    setTabs((prev) => prev.map((t) => (t.id === targetTabId ? { ...t, jsonPathQuery: p } : t)))
  }, [])

  const handleResetJsonPathForTab = useCallback(
    (targetTabId: string) => {
      handleExecuteJsonPathForTab(targetTabId, '')
    },
    [handleExecuteJsonPathForTab]
  )

  const handleFocusSearch = useCallback(() => {
    const current = tabsRef.current.find((t) => t.id === activeTabIdRef.current)
    if (!current) return
    if (current.isLargeFile) {
      largeTreeRef.current?.focusSearch()
      return
    }
    if (current.viewMode === 'editor') {
      editorRef.current?.openFind()
      return
    }
    if (current.viewMode === 'stats') {
      handleChangeViewModeForTab(current.id, 'tree')
      setTimeout(() => searchBarRef.current?.focus(), 30)
      return
    }
    if (current.viewMode === 'tree' || current.viewMode === 'table') {
      searchBarRef.current?.focus()
    }
  }, [handleChangeViewModeForTab])

  // GitHub Releases Version Check & Auto-Update Lifecycle
  const handleCheckForUpdates = useCallback(
    async (silent = false) => {
      if (!desktopApi.isDesktop()) {
        if (!silent) {
          setUpdateResult({
            status: 'error',
            currentVersion: '1.0.1',
            canAutoInstall: false,
            releaseUrl: 'https://github.com/towersip/json-pro/releases',
            source: 'github-api',
            error: '自动更新仅在 macOS / Windows 桌面客户端中可用',
          })
          setIsUpdateModalOpen(true)
        }
        return
      }

      if (!silent) {
        setIsUpdateModalOpen(true)
        setUpdateProgress(null)
      }
      setIsCheckingUpdate(true)
      try {
        const res = await desktopApi.checkForUpdates()
        setUpdateResult(res)
        if (silent && res.status === 'available' && res.latestVersion) {
          const prefs = loadUpdatePreferences()
          if (prefs.skippedVersion !== res.latestVersion) {
            addToast('info', `发现新版本 v${res.latestVersion}（GitHub Releases）`, {
              actionLabel: '查看更新',
              onAction: () => setIsUpdateModalOpen(true),
              durationMs: 7000,
            })
          }
        }
      } catch (err: any) {
        const fallback: UpdateCheckResult = {
          status: 'error',
          currentVersion: '1.0.1',
          canAutoInstall: false,
          releaseUrl: 'https://github.com/towersip/json-pro/releases',
          source: 'github-api',
          error: err?.message || String(err) || '检查更新时发生未知错误',
        }
        setUpdateResult(fallback)
      } finally {
        setIsCheckingUpdate(false)
      }
    },
    [addToast]
  )

  const handleInstallUpdate = useCallback(async () => {
    setUpdateProgress({
      phase: 'downloading',
      downloaded: 0,
      percent: 0,
      message: '正在准备下载更新包...',
    })
    try {
      const res = await desktopApi.downloadAndInstallUpdate()
      if (!res.success) {
        const msg = res.error || '下载或安装更新失败'
        setUpdateProgress({ phase: 'error', downloaded: 0, message: msg })
        addToast('error', msg)
      } else {
        addToast('success', '更新包已安装完成，重启应用即可生效')
      }
    } catch (err: any) {
      const msg = err?.message || String(err) || '自动更新失败'
      setUpdateProgress({ phase: 'error', downloaded: 0, message: msg })
      addToast('error', msg)
    }
  }, [addToast])

  const handleRelaunchApp = useCallback(() => {
    void desktopApi.relaunchApp()
  }, [])

  const handleSkipUpdateVersion = useCallback(
    (version: string) => {
      const next = { ...updatePrefs, skippedVersion: version }
      setUpdatePrefs(next)
      saveUpdatePreferences(next)
      addToast('info', `已跳过 v${version} 的自动提醒，您随时可手动检查更新`)
    },
    [updatePrefs, addToast]
  )

  const handleToggleAutoCheckUpdates = useCallback(
    (enabled: boolean) => {
      const next = { ...updatePrefs, autoCheckOnStartup: enabled }
      setUpdatePrefs(next)
      saveUpdatePreferences(next)
    },
    [updatePrefs]
  )

  // Startup silent update check (runs 3s after desktop launch if enabled)
  useEffect(() => {
    if (!desktopApi.isDesktop()) return
    const prefs = loadUpdatePreferences()
    if (!prefs.autoCheckOnStartup) return
    const timer = window.setTimeout(() => {
      void handleCheckForUpdates(true)
    }, 3000)
    return () => window.clearTimeout(timer)
  }, [handleCheckForUpdates])

  // Subscribe to Rust updater download/install progress events
  useEffect(() => {
    if (!desktopApi.isDesktop()) return
    return desktopApi.onUpdateProgress((evt) => {
      setUpdateProgress(evt)
    })
  }, [])

  // Stable refs for native desktop menu listeners
  const menuActionsRef = useRef({
    handleNewTab,
    handleCloseTab,
    handleSaveTab,
    handleQuickPasteJson,
    handleOpenExportModal,
    handleFocusSearch,
    handleChangeViewModeForTab,
    handleCheckForUpdates,
    openFileFromPath,
    activeTabId,
  })

  useEffect(() => {
    menuActionsRef.current = {
      handleNewTab,
      handleCloseTab,
      handleSaveTab,
      handleQuickPasteJson,
      handleOpenExportModal,
      handleFocusSearch,
      handleChangeViewModeForTab,
      handleCheckForUpdates,
      openFileFromPath,
      activeTabId,
    }
  })

  // Tauri Native Menu Listeners, Drag Hover, & Ready Handshake
  useEffect(() => {
    if (!desktopApi.isDesktop()) return

    const cleanupAbout = desktopApi.onEvent('app:open-about', () => setIsAboutModalOpen(true))
    const cleanupCheckUpdates = desktopApi.onEvent('app:check-updates', () => {
      void menuActionsRef.current.handleCheckForUpdates(false)
    })
    const cleanupOpenFile = desktopApi.onFileOpen((filePath) => {
      void menuActionsRef.current.openFileFromPath(filePath)
    })
    const cleanupDragHover = desktopApi.onDragHover((hovering) => {
      setIsDraggingFile(hovering)
    })

    void desktopApi
      .signalRendererReady()
      .then((launchFiles) => {
        if (launchFiles && launchFiles.length > 0) {
          for (const f of launchFiles) {
            void menuActionsRef.current.openFileFromPath(f)
          }
        }
      })
      .catch(() => {})

    const cleanupNewTab = desktopApi.onEvent('app:new-tab', () => {
      menuActionsRef.current.handleNewTab()
    })
    const cleanupCloseTab = desktopApi.onEvent('app:close-tab', () => {
      menuActionsRef.current.handleCloseTab(menuActionsRef.current.activeTabId)
    })
    const cleanupSave = desktopApi.onEvent('app:save-file', () => {
      void menuActionsRef.current.handleSaveTab(menuActionsRef.current.activeTabId, false)
    })
    const cleanupSaveAs = desktopApi.onEvent('app:save-file-as', () => {
      void menuActionsRef.current.handleSaveTab(menuActionsRef.current.activeTabId, true)
    })
    const cleanupPaste = desktopApi.onEvent('app:paste-json', () => {
      void menuActionsRef.current.handleQuickPasteJson()
    })
    const cleanupFind = desktopApi.onEvent('app:focus-search', () => {
      menuActionsRef.current.handleFocusSearch()
    })
    const cleanupExport = desktopApi.onEvent('app:export', () => {
      menuActionsRef.current.handleOpenExportModal()
    })
    const cleanupSample = desktopApi.onEvent('app:sample-data', () => {
      setIsSampleModalOpen(true)
    })
    const cleanupSwitchView = desktopApi.onEvent<ViewMode>('app:switch-view', (mode) => {
      menuActionsRef.current.handleChangeViewModeForTab(menuActionsRef.current.activeTabId, mode)
    })

    return () => {
      cleanupAbout()
      cleanupCheckUpdates()
      cleanupOpenFile()
      cleanupDragHover()
      cleanupNewTab()
      cleanupCloseTab()
      cleanupSave()
      cleanupSaveAs()
      cleanupPaste()
      cleanupFind()
      cleanupExport()
      cleanupSample()
      cleanupSwitchView()
    }
  }, [])

  // Browser Drag & Drop fallback (Desktop mode uses native Tauri DragDropEvent to preserve full disk paths)
  useEffect(() => {
    if (desktopApi.isDesktop()) return

    const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types || []).includes('Files')

    const handleDragEnter = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      dragDepthRef.current += 1
      setIsDraggingFile(true)
    }

    const handleDragOver = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      e.stopPropagation()
    }

    const handleDragLeave = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      dragDepthRef.current = Math.max(0, dragDepthRef.current - 1)
      if (dragDepthRef.current === 0) {
        setIsDraggingFile(false)
      }
    }

    const handleDrop = async (e: DragEvent) => {
      e.preventDefault()
      e.stopPropagation()
      dragDepthRef.current = 0
      setIsDraggingFile(false)

      const files = Array.from(e.dataTransfer?.files || [])
      if (files.length === 0) return

      for (const file of files) {
        try {
          const data = await readBrowserFile(file)
          mountOpenFileData(data)
        } catch (err: any) {
          addToast('error', `无法读取文件 ${file.name}: ${err?.message || '未知错误'}`)
        }
      }
    }

    window.addEventListener('dragenter', handleDragEnter)
    window.addEventListener('dragover', handleDragOver)
    window.addEventListener('dragleave', handleDragLeave)
    window.addEventListener('drop', handleDrop)

    return () => {
      window.removeEventListener('dragenter', handleDragEnter)
      window.removeEventListener('dragover', handleDragOver)
      window.removeEventListener('dragleave', handleDragLeave)
      window.removeEventListener('drop', handleDrop)
    }
  }, [mountOpenFileData, addToast])

  // Global Keyboard Shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const isCmdOrCtrl = e.metaKey || e.ctrlKey
      if (!isCmdOrCtrl) return

      const key = e.key.toLowerCase()
      if (key === 'o') {
        e.preventDefault()
        void handleOpenFile()
      } else if (key === 't') {
        e.preventDefault()
        handleNewTab()
      } else if (key === 's') {
        e.preventDefault()
        void handleSaveTab(activeTabIdRef.current, e.shiftKey)
      } else if (key === 'v' && e.shiftKey) {
        e.preventDefault()
        void handleQuickPasteJson()
      } else if (key === 'f') {
        const current = tabsRef.current.find((t) => t.id === activeTabIdRef.current)
        if (current && current.viewMode !== 'editor') {
          e.preventDefault()
          handleFocusSearch()
        }
      } else if (key === 'e') {
        e.preventDefault()
        handleOpenExportModal()
      } else if (key === 'w') {
        e.preventDefault()
        handleCloseTab(activeTabIdRef.current)
      } else if (key === '/') {
        e.preventDefault()
        setIsShortcutsModalOpen((v) => !v)
      } else if (e.key === '1') {
        e.preventDefault()
        handleChangeViewModeForTab(activeTabIdRef.current, 'tree')
      } else if (e.key === '2') {
        e.preventDefault()
        handleChangeViewModeForTab(activeTabIdRef.current, 'table')
      } else if (e.key === '3') {
        e.preventDefault()
        handleChangeViewModeForTab(activeTabIdRef.current, 'editor')
      } else if (e.key === '4') {
        e.preventDefault()
        handleChangeViewModeForTab(activeTabIdRef.current, 'stats')
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [
    handleCloseTab,
    handleOpenFile,
    handleNewTab,
    handleSaveTab,
    handleQuickPasteJson,
    handleFocusSearch,
    handleOpenExportModal,
    handleChangeViewModeForTab,
  ])

  return (
    <div className="flex flex-col h-screen w-screen bg-white dark:bg-[#18181b] text-gray-900 dark:text-gray-200 overflow-hidden font-sans transition-colors relative">
      {/* Top Header & Tabs */}
      <Header
        tabs={tabs}
        activeTabId={activeTabId}
        recentFiles={recentFiles}
        theme={theme}
        accent={accent}
        onSelectTab={setActiveTabId}
        onCloseTab={handleCloseTab}
        onCloseOtherTabs={handleCloseOtherTabs}
        onCloseRightTabs={handleCloseRightTabs}
        onDuplicateTab={handleDuplicateTab}
        onReloadTab={(id) => void handleReloadTab(id)}
        onRevealTabInFolder={(fp) => void desktopApi.showItemInFolder(fp)}
        onCopyFilePath={(fp) => {
          void copyTextToClipboard(fp).then(() => addToast('success', '已复制文件路径'))
        }}
        onNewTab={handleNewTab}
        onOpenFile={() => void handleOpenFile()}
        onOpenRecentFile={(fp) => void openFileFromPath(fp)}
        onClearRecentFiles={() => setRecentFiles(clearRecentFiles())}
        onQuickPasteJson={() => void handleQuickPasteJson()}
        onOpenImportModal={(mode) => setImportModalState({ open: true, mode })}
        onOpenSampleModal={() => setIsSampleModalOpen(true)}
        onOpenExportModal={handleOpenExportModal}
        onSaveActiveTab={() => void handleSaveTab(activeTabId, false)}
        onChangeViewMode={(mode) => handleChangeViewModeForTab(activeTabId, mode)}
        onSetTheme={setTheme}
        onSetAccent={setAccent}
        onOpenAbout={() => setIsAboutModalOpen(true)}
        availableUpdateVersion={
          updateResult?.status === 'available' ? updateResult.latestVersion || null : null
        }
        onOpenUpdates={() => {
          if (updateResult?.status === 'available') {
            setIsUpdateModalOpen(true)
          } else {
            void handleCheckForUpdates(false)
          }
        }}
      />

      {/* Main Viewport Content Area */}
      <main className="flex-1 relative overflow-hidden flex">
        {activeTab && (
          <JsonPane
            tab={activeTab}
            theme={resolvedTheme}
            searchBarRef={searchBarRef}
            editorRef={editorRef}
            largeTreeRef={largeTreeRef}
            focusTarget={focusTargetByTab[activeTab.id]}
            searchNavNonce={searchNavNonceByTab[activeTab.id] ?? 0}
            onToggleNode={(node) => handleToggleNodeForTab(activeTab.id, node)}
            onExpandLevel={(lvl) => handleExpandLevelForTab(activeTab.id, lvl)}
            onExpandSubtree={(path) => handleExpandSubtreeForTab(activeTab.id, path)}
            onCollapseSubtree={(path) => handleCollapseSubtreeForTab(activeTab.id, path)}
            onCollapseAll={() => handleCollapseAllForTab(activeTab.id)}
            onExpandAll={() => handleExpandAllForTab(activeTab.id)}
            onSearchChange={(q) => handleSearchChangeForTab(activeTab.id, q)}
            onSearchOptionsChange={(opts) => handleSearchOptionsChangeForTab(activeTab.id, opts)}
            onNextSearchMatch={() => moveSearchMatchForTab(activeTab.id, 1)}
            onPrevSearchMatch={() => moveSearchMatchForTab(activeTab.id, -1)}
            onJsonPathChange={(p) => handleJsonPathChangeForTab(activeTab.id, p)}
            onExecuteJsonPath={(p) => handleExecuteJsonPathForTab(activeTab.id, p)}
            onResetJsonPath={() => handleResetJsonPathForTab(activeTab.id)}
            onFilterPath={(path) => handleExecuteJsonPathForTab(activeTab.id, path)}
            onOpenArrayInTable={(path) => handleOpenArrayInTableForTab(activeTab.id, path)}
            onJumpToPath={(path) => handleJumpToPathForTab(activeTab.id, path)}
            onOpenInNewTab={(jsonText, title) => openInNewTab(jsonText, title, false)}
            onCopyNodeJson={(node, mode) => requestNodeJson(activeTab.id, node, mode)}
            onEditorChange={(text) => handleEditorChangeForTab(activeTab.id, text)}
            onApplyEditor={() => {
              pendingApplyToastRef.current.add(activeTab.id)
              parseTabContent(
                activeTab.id,
                activeTab.rawText,
                activeTab.isJsonL,
                getUtf8ByteLength(activeTab.rawText),
                true
              )
            }}
            onSave={() => void handleSaveTab(activeTab.id, false)}
            onRepairJson={() => handleRepairJsonForTab(activeTab.id)}
            onSwitchToJsonL={() => handleToggleJsonLModeForTab(activeTab.id, true)}
            onJumpToErrorInEditor={() => handleJumpToErrorInEditorForTab(activeTab.id)}
            onDismissError={() =>
              setTabs((prev) =>
                prev.map((t) =>
                  t.id === activeTab.id ? { ...t, error: undefined, parseErrorDetail: undefined } : t
                )
              )
            }
            onSwitchViewMode={(mode) => handleChangeViewModeForTab(activeTab.id, mode)}
            onSelectTableArrayKey={(key) => requestTableSliceForTab(activeTab.id, key, 0)}
            onTablePageChange={(page) =>
              requestTableSliceForTab(activeTab.id, activeTab.tableArrayKey, page, activeTab.tablePageSize)
            }
            onTablePageSizeChange={(pageSize) =>
              requestTableSliceForTab(activeTab.id, activeTab.tableArrayKey, 0, pageSize)
            }
            onExportFullTable={(format, cols, flatten) =>
              requestExportFullTable(activeTab.id, format, cols, flatten)
            }
            onGenerateSchema={(lang) => requestSchemaCode(activeTab.id, lang)}
            onNotify={(type, text) => addToast(type, text)}
          />
        )}
      </main>

      {/* Bottom Status Bar */}
      <StatusBar
        activeTab={activeTab}
        availableUpdateVersion={
          updateResult?.status === 'available' ? updateResult.latestVersion || null : null
        }
        onToggleJsonLMode={
          activeTab && !activeTab.isLargeFile
            ? () => handleToggleJsonLModeForTab(activeTab.id)
            : undefined
        }
        onOpenShortcuts={() => setIsShortcutsModalOpen(true)}
        onOpenUpdates={() => {
          if (updateResult?.status === 'available') {
            setIsUpdateModalOpen(true)
          } else {
            void handleCheckForUpdates(false)
          }
        }}
        onOpenAbout={() => setIsAboutModalOpen(true)}
      />

      {/* Visual Drag & Drop Overlay */}
      {isDraggingFile && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center pointer-events-none p-8">
          <div
            className="flex flex-col items-center justify-center px-12 py-10 rounded-3xl border-2 border-dashed bg-white/95 dark:bg-[#1e1e24]/95 shadow-2xl space-y-3"
            style={{ borderColor: 'var(--accent-primary)' }}
          >
            <div
              className="p-4 rounded-2xl"
              style={{ backgroundColor: 'var(--accent-subtle)', color: 'var(--accent-primary)' }}
            >
              <Upload className="w-10 h-10" />
            </div>
            <h3 className="text-base font-bold text-gray-900 dark:text-white">释放鼠标即可打开 JSON / JSONL 文件</h3>
            <p className="text-xs text-gray-500 dark:text-gray-400">支持同时拖入多个文件及 1GB+ 超大文件按需读取</p>
          </div>
        </div>
      )}

      {/* In-App Toast Notification Stack */}
      {toasts.length > 0 && (
        <div className="fixed bottom-9 right-4 z-50 flex flex-col items-end space-y-2 pointer-events-none">
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className={`pointer-events-auto flex items-center space-x-2 px-3.5 py-2 rounded-xl text-xs shadow-xl border backdrop-blur-md max-w-sm ${
                toast.type === 'error'
                  ? 'bg-rose-50/95 dark:bg-rose-950/95 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                  : toast.type === 'warning'
                  ? 'bg-amber-50/95 dark:bg-amber-950/95 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200'
                  : toast.type === 'info'
                  ? 'bg-sky-50/95 dark:bg-sky-950/95 border-sky-200 dark:border-sky-800 text-sky-800 dark:text-sky-200'
                  : 'bg-emerald-50/95 dark:bg-emerald-950/95 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
              }`}
            >
              {toast.type === 'error' && <AlertCircle className="w-4 h-4 flex-shrink-0" />}
              {toast.type === 'warning' && <AlertTriangle className="w-4 h-4 flex-shrink-0" />}
              {toast.type === 'info' && <Info className="w-4 h-4 flex-shrink-0" />}
              {toast.type === 'success' && <CheckCircle2 className="w-4 h-4 flex-shrink-0" />}
              <span className="leading-snug">{toast.text}</span>
              {toast.actionLabel && toast.onAction && (
                <button
                  onClick={() => {
                    toast.onAction?.()
                    dismissToast(toast.id)
                  }}
                  className="underline font-semibold ml-1 flex-shrink-0"
                >
                  {toast.actionLabel}
                </button>
              )}
              <button
                onClick={() => dismissToast(toast.id)}
                className="p-0.5 opacity-60 hover:opacity-100 flex-shrink-0"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Modals */}
      <AboutModal
        isOpen={isAboutModalOpen}
        onClose={() => setIsAboutModalOpen(false)}
        onCheckUpdates={() => void handleCheckForUpdates(false)}
        hasAvailableUpdate={updateResult?.status === 'available'}
        latestVersion={updateResult?.latestVersion}
      />

      <UpdateModal
        isOpen={isUpdateModalOpen}
        isChecking={isCheckingUpdate}
        result={updateResult}
        progress={updateProgress}
        autoCheckOnStartup={updatePrefs.autoCheckOnStartup}
        onClose={() => setIsUpdateModalOpen(false)}
        onCheckAgain={() => void handleCheckForUpdates(false)}
        onInstallUpdate={() => void handleInstallUpdate()}
        onRelaunch={handleRelaunchApp}
        onSkipVersion={handleSkipUpdateVersion}
        onToggleAutoCheck={handleToggleAutoCheckUpdates}
      />

      <ShortcutsModal isOpen={isShortcutsModalOpen} onClose={() => setIsShortcutsModalOpen(false)} />

      <ImportModal
        isOpen={importModalState.open}
        initialMode={importModalState.mode}
        onClose={() => setImportModalState((s) => ({ ...s, open: false }))}
        onImportContent={(content, title, isJsonL) => {
          openInNewTab(content, title, Boolean(isJsonL))
          addToast('success', `已导入 ${title}`)
        }}
      />

      <GenerateSampleModal
        isOpen={isSampleModalOpen}
        onClose={() => setIsSampleModalOpen(false)}
        onSelectSample={(jsonText, title, isJsonL) => {
          openInNewTab(jsonText, title, Boolean(isJsonL))
        }}
      />

      {activeTab && (
        <ExportModal
          isOpen={isExportModalOpen}
          onClose={() => setIsExportModalOpen(false)}
          rawText={activeTab.rawText}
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
