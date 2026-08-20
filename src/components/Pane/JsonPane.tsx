import React, { Suspense } from 'react'
import {
  Layers,
  Table as TableIcon,
  Code2,
  BarChart3,
  GitCompare,
  FileJson,
  X,
  AlertCircle,
  Loader2
} from 'lucide-react'
import { TabItem, ViewMode, SearchOptions, VirtualTreeNode } from '../../types'
import { SearchBar } from '../SearchBar/SearchBar'
import { VirtualJsonTree } from '../TreeView/VirtualJsonTree'
import { JsonTableView } from '../TableView/JsonTableView'
import { JsonStatsView } from '../StatsView/JsonStatsView'
import { formatFileSize } from '../../services/fileService'
import { LargeJsonTree } from '../LargeJsonView/LargeJsonTree'

// Code splitting / Lazy Loading for heavy components
const MonacoJsonEditor = React.lazy(() =>
  import('../EditorView/MonacoJsonEditor').then((m) => ({ default: m.MonacoJsonEditor }))
)

const JsonDiffView = React.lazy(() =>
  import('../DiffView/JsonDiffView').then((m) => ({ default: m.JsonDiffView }))
)

interface JsonPaneProps {
  tab: TabItem
  allTabs: TabItem[]
  isSplitView: boolean
  paneSide?: 'left' | 'right' | 'single'
  theme: 'dark' | 'light'
  onSelectTab: (tabId: string) => void
  onCloseSplit?: () => void
  onChangeViewMode: (mode: ViewMode) => void
  onToggleNode: (node: VirtualTreeNode) => void
  onExpandLevel: (level: number) => void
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
  onEditorChange: (text: string) => void
  onFormat: () => void
  onSelectTableArrayKey: (key: string) => void
  onRequestDiff?: (baseTabId: string, targetTabId: string, manualRightJson?: string) => void
}

export const JsonPaneComponent: React.FC<JsonPaneProps> = ({
  tab,
  allTabs,
  isSplitView,
  paneSide = 'single',
  theme,
  onSelectTab,
  onCloseSplit,
  onChangeViewMode,
  onToggleNode,
  onExpandLevel,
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
  onEditorChange,
  onFormat,
  onSelectTableArrayKey,
  onRequestDiff,
}) => {
  return (
    <div className="flex-1 flex flex-col h-full overflow-hidden bg-white dark:bg-[#18181b] relative select-none">
      {/* Pane Top Bar (Shown in split view or as pane header) */}
      {isSplitView && (
        <div className="flex items-center justify-between px-3 py-1.5 bg-gray-100 dark:bg-[#202024] border-b border-gray-200 dark:border-[#2d2d32] transition-colors">
          {/* Left: Tab switch dropdown & label */}
          <div className="flex items-center space-x-2">
            <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-gray-200/80 dark:bg-white/10 text-gray-600 dark:text-gray-400">
              {paneSide === 'left' ? '左侧窗口' : '右侧窗口'}
            </span>

            {/* Select active tab for this pane */}
            <div className="relative flex items-center">
              <FileJson className="w-3.5 h-3.5 mr-1 text-gray-500" style={{ color: 'var(--accent-primary)' }} />
              <select
                value={tab.id}
                onChange={(e) => onSelectTab(e.target.value)}
                className="bg-white dark:bg-[#18181b] text-gray-800 dark:text-gray-200 border border-gray-300 dark:border-[#383840] rounded-md px-2 py-0.5 text-xs font-medium focus:outline-none focus:border-accent shadow-2xs max-w-[160px] truncate"
              >
                {allTabs.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title} ({formatFileSize(t.fileSize)})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Center / Right: View mode selector pills & Close */}
          <div className="flex items-center space-x-1.5">
            <div className="flex items-center space-x-0.5 bg-gray-200/80 dark:bg-[#18181b] p-0.5 rounded-lg border border-gray-300 dark:border-[#2d2d32]">
              <button
                onClick={() => onChangeViewMode('tree')}
                style={{
                  backgroundColor: tab.viewMode === 'tree' ? 'var(--accent-primary)' : undefined,
                  color: tab.viewMode === 'tree' ? '#ffffff' : undefined,
                }}
                className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors ${
                  tab.viewMode === 'tree'
                    ? 'shadow-xs'
                    : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200'
                }`}
                title="树形视图"
              >
                <Layers className="w-3 h-3" />
              </button>

              <button
                onClick={() => onChangeViewMode('table')}
                style={{
                  backgroundColor: tab.viewMode === 'table' ? 'var(--accent-primary)' : undefined,
                  color: tab.viewMode === 'table' ? '#ffffff' : undefined,
                }}
                className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors ${
                  tab.viewMode === 'table'
                    ? 'shadow-xs'
                    : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200'
                }`}
                title="表格视图"
              >
                <TableIcon className="w-3 h-3" />
              </button>

              <button
                onClick={() => onChangeViewMode('editor')}
                style={{
                  backgroundColor: tab.viewMode === 'editor' ? 'var(--accent-primary)' : undefined,
                  color: tab.viewMode === 'editor' ? '#ffffff' : undefined,
                }}
                className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors ${
                  tab.viewMode === 'editor'
                    ? 'shadow-xs'
                    : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200'
                }`}
                title="源码视图"
              >
                <Code2 className="w-3 h-3" />
              </button>

              <button
                onClick={() => onChangeViewMode('stats')}
                style={{
                  backgroundColor: tab.viewMode === 'stats' ? 'var(--accent-primary)' : undefined,
                  color: tab.viewMode === 'stats' ? '#ffffff' : undefined,
                }}
                className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors ${
                  tab.viewMode === 'stats'
                    ? 'shadow-xs'
                    : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200'
                }`}
                title="指标分析"
              >
                <BarChart3 className="w-3 h-3" />
              </button>

              <button
                onClick={() => onChangeViewMode('diff')}
                style={{
                  backgroundColor: tab.viewMode === 'diff' ? 'var(--accent-primary)' : undefined,
                  color: tab.viewMode === 'diff' ? '#ffffff' : undefined,
                }}
                className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors ${
                  tab.viewMode === 'diff'
                    ? 'shadow-xs'
                    : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200'
                }`}
                title="差异比对"
              >
                <GitCompare className="w-3 h-3" />
              </button>
            </div>

            {onCloseSplit && (
              <button
                onClick={onCloseSplit}
                title="关闭分屏模式"
                className="p-1 hover:bg-gray-200 dark:hover:bg-white/10 rounded text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 transition-colors"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Search and JSONPath Toolbar (Shown in Tree and Table modes) */}
      {!tab.isLargeFile && (tab.viewMode === 'tree' || tab.viewMode === 'table') && (
        <SearchBar
          searchQuery={tab.searchQuery}
          searchOptions={tab.searchOptions}
          jsonPathQuery={tab.jsonPathQuery}
          matchCount={tab.searchMatchCount}
          currentMatchIndex={tab.searchMatchIndex}
          isJsonPathLoading={tab.isLoading}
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
                  {tab.title} ({Math.round(tab.fileSize / 1024)} KB)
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

        {/* Error Banner */}
        {tab.error && (
          <div className="bg-rose-50 dark:bg-rose-950/40 border-b border-rose-200 dark:border-rose-800/50 px-3 py-1.5 flex items-center justify-between text-rose-700 dark:text-rose-300 text-xs">
            <div className="flex items-center space-x-1.5">
              <AlertCircle className="w-3.5 h-3.5 text-rose-500 dark:text-rose-400 flex-shrink-0" />
              <span className="truncate">{tab.error}</span>
            </div>
          </div>
        )}

        {/* Views */}
        <div className="flex-1 h-full overflow-hidden">
          {tab.isLargeFile && tab.largeSource ? (
            <LargeJsonTree
              source={tab.largeSource}
              title={tab.title}
              fileSize={tab.fileSize}
              viewMode={tab.viewMode}
            />
          ) : (
            <>
          {tab.viewMode === 'tree' && (
            <VirtualJsonTree
              nodes={tab.flatNodes}
              onToggleNode={onToggleNode}
              onFilterPath={onFilterPath}
              selectedPath={tab.flatNodes.filter((node) => node.isMatched)[tab.searchMatchIndex ?? 0]?.path}
              searchQuery={tab.searchQuery}
              searchOptions={tab.searchOptions}
            />
          )}

          {tab.viewMode === 'table' && (
            <JsonTableView
              candidateArrays={tab.candidateArrays}
              rows={tab.tableRows}
              columns={tab.tableColumns}
              onSelectArrayKey={onSelectTableArrayKey}
            />
          )}

          {tab.viewMode === 'editor' && (
            <Suspense
              fallback={
                <div className="flex items-center justify-center h-full text-gray-400 text-xs space-x-2">
                  <Loader2 className="w-4 h-4 animate-spin text-blue-500" />
                  <span>正在按需载入 Monaco 源码编辑器...</span>
                </div>
              }
            >
              <MonacoJsonEditor
                value={tab.rawText}
                onChange={onEditorChange}
                onFormat={onFormat}
                fileSize={tab.fileSize}
                theme={theme}
              />
            </Suspense>
          )}

          {tab.viewMode === 'stats' && tab.stats && (
            <JsonStatsView
              stats={tab.stats}
              rawTextLength={tab.fileSize}
            />
          )}

          {tab.viewMode === 'diff' && (
            <Suspense
              fallback={
                <div className="flex items-center justify-center h-full text-gray-400 text-xs space-x-2">
                  <Loader2 className="w-4 h-4 animate-spin text-blue-500" />
                  <span>正在载入 Diff 比对模块...</span>
                </div>
              }
            >
              <JsonDiffView
                currentTab={tab}
                allTabs={allTabs}
                onRequestDiff={onRequestDiff}
                diffResults={tab.diffResults}
                diffStats={tab.diffStats}
                diffTruncated={tab.diffTruncated}
                isDiffLoading={tab.isDiffLoading}
              />
            </Suspense>
          )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}

export const JsonPane = React.memo(JsonPaneComponent)
