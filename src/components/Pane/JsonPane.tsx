import React, { Suspense } from 'react'
import { AlertCircle, Loader2, Wrench, Code2, FileCode, X } from 'lucide-react'
import { TabItem, SearchOptions, VirtualTreeNode, NodeCopyMode, SchemaLanguage, ViewMode } from '../../types'
import { SearchBar, SearchBarHandle } from '../SearchBar/SearchBar'
import { VirtualJsonTree } from '../TreeView/VirtualJsonTree'
import { JsonTableView } from '../TableView/JsonTableView'
import { JsonStatsView } from '../StatsView/JsonStatsView'
import { LargeJsonTree, LargeJsonTreeHandle } from '../LargeJsonView/LargeJsonTree'
import type { MonacoEditorHandle } from '../EditorView/MonacoJsonEditor'
import { desktopApi } from '../../services/desktopApi'

// Code splitting / Lazy Loading for heavy components
const MonacoJsonEditor = React.lazy(() =>
  import('../EditorView/MonacoJsonEditor').then((m) => ({ default: m.MonacoJsonEditor }))
)

interface JsonPaneProps {
  tab: TabItem
  theme: 'dark' | 'light'
  searchBarRef?: React.Ref<SearchBarHandle>
  editorRef?: React.Ref<MonacoEditorHandle>
  largeTreeRef?: React.Ref<LargeJsonTreeHandle>
  focusTarget?: { path: string; nonce: number } | null
  searchNavNonce?: number
  onToggleNode: (node: VirtualTreeNode) => void
  onExpandLevel: (level: number) => void
  onExpandSubtree: (path: string) => void
  onCollapseSubtree: (path: string) => void
  onCollapseAll: () => void
  onExpandAll: () => void
  onSearchChange: (q: string) => void
  onSearchOptionsChange: (opts: SearchOptions) => void
  onNextSearchMatch?: () => void
  onPrevSearchMatch?: () => void
  onJsonPathChange: (p: string) => void
  onExecuteJsonPath: (p: string) => void
  onResetJsonPath: () => void
  onFilterPath: (path: string) => void
  onOpenArrayInTable: (path: string) => void
  onJumpToPath: (path: string) => void
  onOpenInNewTab: (jsonText: string, title: string) => void
  onCopyNodeJson?: (node: VirtualTreeNode, mode: NodeCopyMode) => Promise<string>
  onEditorChange: (text: string) => void
  onApplyEditor: () => void
  onSave: () => void
  onRepairJson: () => void
  onSwitchToJsonL: () => void
  onJumpToErrorInEditor: () => void
  onDismissError: () => void
  onSwitchViewMode: (mode: ViewMode) => void
  onSelectTableArrayKey: (key: string) => void
  onTablePageChange: (page: number) => void
  onTablePageSizeChange: (pageSize: number) => void
  onExportFullTable: (format: 'csv' | 'json', visibleColumns: string[], flatten: boolean) => Promise<string>
  onGenerateSchema: (language: SchemaLanguage) => Promise<string>
  onNotify: (type: 'success' | 'error' | 'info' | 'warning', text: string) => void
}

export const JsonPaneComponent: React.FC<JsonPaneProps> = ({
  tab,
  theme,
  searchBarRef,
  editorRef,
  largeTreeRef,
  focusTarget,
  searchNavNonce = 0,
  onToggleNode,
  onExpandLevel,
  onExpandSubtree,
  onCollapseSubtree,
  onCollapseAll,
  onExpandAll,
  onSearchChange,
  onSearchOptionsChange,
  onNextSearchMatch,
  onPrevSearchMatch,
  onJsonPathChange,
  onExecuteJsonPath,
  onResetJsonPath,
  onFilterPath,
  onOpenArrayInTable,
  onJumpToPath,
  onOpenInNewTab,
  onCopyNodeJson,
  onEditorChange,
  onApplyEditor,
  onSave,
  onRepairJson,
  onSwitchToJsonL,
  onJumpToErrorInEditor,
  onDismissError,
  onSwitchViewMode,
  onSelectTableArrayKey,
  onTablePageChange,
  onTablePageSizeChange,
  onExportFullTable,
  onGenerateSchema,
  onNotify,
}) => {
  const hasActiveSearch = tab.searchQuery.trim().length > 0
  const matchedSearchPath = hasActiveSearch
    ? tab.flatNodes.filter((node) => node.isMatched)[tab.searchMatchIndex ?? 0]?.path
    : undefined
  const effectiveFocusTarget = React.useMemo(() => {
    if (matchedSearchPath && searchNavNonce > 0) {
      if (!focusTarget || searchNavNonce >= focusTarget.nonce) {
        return { path: matchedSearchPath, nonce: searchNavNonce }
      }
    }
    return focusTarget ?? null
  }, [matchedSearchPath, searchNavNonce, focusTarget])

  return (
    <div className="flex-1 flex flex-col h-full overflow-hidden bg-white dark:bg-[#18181b] relative select-none">
      {/* Search and JSONPath Toolbar (Shown in Tree and Table modes) */}
      {!tab.isLargeFile && (tab.viewMode === 'tree' || tab.viewMode === 'table') && (
        <SearchBar
          ref={searchBarRef}
          tabId={tab.id}
          viewMode={tab.viewMode}
          searchQuery={tab.searchQuery}
          searchOptions={tab.searchOptions}
          jsonPathQuery={tab.jsonPathQuery}
          isFiltered={tab.isFiltered}
          filteredMatchCount={tab.matchCount}
          jsonPathTimeMs={tab.jsonPathTimeMs}
          matchCount={tab.searchMatchCount}
          visibleMatchCount={tab.searchVisibleMatchCount}
          currentMatchIndex={tab.searchMatchIndex}
          isJsonPathLoading={tab.isLoading}
          topLevelKeys={tab.stats?.topLevelKeys}
          candidateArrays={tab.candidateArrays}
          onSearchChange={onSearchChange}
          onOptionsChange={onSearchOptionsChange}
          onNextMatch={onNextSearchMatch}
          onPrevMatch={onPrevSearchMatch}
          onJsonPathChange={onJsonPathChange}
          onExecuteJsonPath={onExecuteJsonPath}
          onResetJsonPath={onResetJsonPath}
          onExpandLevel={onExpandLevel}
          onCollapseAll={onCollapseAll}
          onExpandAll={onExpandAll}
        />
      )}

      {/* Viewport Content Area */}
      <div className="flex-1 relative overflow-hidden flex flex-col">
        {/* Loading Overlay */}
        {tab.isLoading && (
          <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-white/80 dark:bg-[#18181b]/85 backdrop-blur-sm select-none">
            <div className="flex flex-col items-center p-5 bg-white dark:bg-[#202024] border border-gray-200 dark:border-[#383840] rounded-2xl shadow-xl space-y-3 max-w-xs w-full mx-4">
              <Loader2 className="w-7 h-7 text-blue-500 animate-spin" />
              <div className="text-center">
                <h4 className="text-xs font-semibold text-gray-900 dark:text-gray-100">
                  {tab.loadingMessage || '正在极速处理数据...'}
                </h4>
                <p className="text-[11px] text-gray-400 font-mono mt-0.5">
                  {tab.title} ({Math.max(1, Math.round(tab.fileSize / 1024))} KB)
                </p>
              </div>
              <div className="w-full bg-gray-200 dark:bg-[#18181b] rounded-full h-1.5 overflow-hidden border border-gray-300 dark:border-[#2d2d32]">
                <div
                  style={{ width: `${tab.parseProgress}%`, backgroundColor: 'var(--accent-primary)' }}
                  className="h-full rounded-full transition-all duration-300"
                />
              </div>
            </div>
          </div>
        )}

        {/* Rich Error Recovery Banner */}
        {tab.error && (
          <div className="bg-rose-50 dark:bg-rose-950/40 border-b border-rose-200 dark:border-rose-800/50 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-rose-700 dark:text-rose-200 text-xs">
            <div className="flex items-center space-x-2 min-w-0 flex-1">
              <AlertCircle className="w-4 h-4 text-rose-500 dark:text-rose-400 flex-shrink-0" />
              <div className="min-w-0">
                <div className="font-medium truncate">{tab.error}</div>
                {tab.parseErrorDetail?.snippet && (
                  <div className="font-mono text-[11px] text-rose-600/80 dark:text-rose-300/80 truncate mt-0.5">
                    {tab.parseErrorDetail.snippet}
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-center space-x-1.5 flex-shrink-0">
              {tab.parseErrorDetail?.canTryRepair && !tab.isLargeFile && (
                <button
                  onClick={onRepairJson}
                  className="flex items-center space-x-1 px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-medium shadow-xs"
                >
                  <Wrench className="w-3 h-3" />
                  <span>智能修复 JSON</span>
                </button>
              )}

              {!tab.isJsonL && !tab.isLargeFile && (tab.parseErrorDetail?.canTryJsonL || tab.rawText.includes('\n')) && (
                <button
                  onClick={onSwitchToJsonL}
                  className="flex items-center space-x-1 px-2 py-1 rounded-md bg-white dark:bg-[#2a2a30] hover:bg-gray-100 dark:hover:bg-[#35353d] text-gray-800 dark:text-gray-200 border border-rose-300 dark:border-rose-700/60 text-[11px]"
                >
                  <FileCode className="w-3 h-3 text-indigo-500" />
                  <span>按 JSONL 解析</span>
                </button>
              )}

              {tab.viewMode !== 'editor' && !tab.isLargeFile && (
                <button
                  onClick={onJumpToErrorInEditor}
                  className="flex items-center space-x-1 px-2 py-1 rounded-md bg-white dark:bg-[#2a2a30] hover:bg-gray-100 dark:hover:bg-[#35353d] text-gray-800 dark:text-gray-200 border border-rose-300 dark:border-rose-700/60 text-[11px]"
                >
                  <Code2 className="w-3 h-3 text-blue-500" />
                  <span>在编辑器定位</span>
                </button>
              )}

              <button
                onClick={onDismissError}
                className="p-1 text-rose-500 hover:text-rose-800 dark:hover:text-rose-200 rounded"
                title="关闭提示"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Views */}
        <div className="flex-1 h-full overflow-hidden">
          {tab.isLargeFile && tab.largeSource ? (
            <LargeJsonTree
              ref={largeTreeRef}
              key={tab.id}
              source={tab.largeSource}
              title={tab.title}
              fileSize={tab.fileSize}
              viewMode={tab.viewMode}
              reloadNonce={tab.reloadNonce}
              onSwitchViewMode={onSwitchViewMode}
              onNotify={onNotify}
            />
          ) : (
            <>
              {tab.viewMode === 'tree' && (
                <VirtualJsonTree
                  key={tab.id}
                  nodes={tab.flatNodes}
                  onToggleNode={onToggleNode}
                  onExpandSubtree={onExpandSubtree}
                  onCollapseSubtree={onCollapseSubtree}
                  onFilterPath={onFilterPath}
                  onOpenArrayInTable={onOpenArrayInTable}
                  onOpenInNewTab={onOpenInNewTab}
                  onCopyNodeJson={onCopyNodeJson}
                  focusTarget={effectiveFocusTarget}
                  searchMatchPath={matchedSearchPath}
                  searchQuery={tab.searchQuery}
                  searchOptions={tab.searchOptions}
                />
              )}

              {tab.viewMode === 'table' && (
                <JsonTableView
                  key={tab.id}
                  tabTitle={tab.title}
                  candidateArrays={tab.candidateArrays}
                  selectedArrayKey={tab.tableArrayKey}
                  rows={tab.tableRows}
                  columns={tab.tableColumns}
                  totalRows={tab.tableTotalRows}
                  page={tab.tablePage}
                  pageSize={tab.tablePageSize}
                  onSelectArrayKey={onSelectTableArrayKey}
                  onPageChange={onTablePageChange}
                  onPageSizeChange={onTablePageSizeChange}
                  onExportFullTable={onExportFullTable}
                  onOpenInNewTab={onOpenInNewTab}
                  onNotify={onNotify}
                />
              )}

              {tab.viewMode === 'editor' && (
                <Suspense
                  fallback={
                    <div className="flex items-center justify-center h-full text-gray-400 text-xs space-x-2">
                      <Loader2 className="w-4 h-4 animate-spin text-blue-500" />
                      <span>正在载入本地 Monaco 源码编辑器...</span>
                    </div>
                  }
                >
                  <MonacoJsonEditor
                    ref={editorRef}
                    tabId={tab.id}
                    value={tab.rawText}
                    isJsonL={tab.isJsonL}
                    isDirty={tab.isDirty}
                    canSaveDirect={Boolean(tab.filePath && desktopApi.isDesktop())}
                    cursorTarget={tab.editorCursorTarget}
                    onChange={onEditorChange}
                    onApply={onApplyEditor}
                    onSave={onSave}
                    onNotify={onNotify}
                    fileSize={tab.fileSize}
                    theme={theme}
                  />
                </Suspense>
              )}

              {tab.viewMode === 'stats' && tab.stats && (
                <JsonStatsView
                  tabId={tab.id}
                  tabTitle={tab.title}
                  stats={tab.stats}
                  parseVersion={tab.parseVersion}
                  isFiltered={tab.isFiltered}
                  jsonPathQuery={tab.jsonPathQuery}
                  hasError={Boolean(tab.error)}
                  rawTextLength={tab.fileSize}
                  onJumpToPath={onJumpToPath}
                  onGenerateSchema={onGenerateSchema}
                />
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}

export const JsonPane = React.memo(JsonPaneComponent)
