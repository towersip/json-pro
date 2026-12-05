import React, { Suspense } from 'react'
import { AlertCircle, Loader2 } from 'lucide-react'
import { TabItem, SearchOptions, VirtualTreeNode, NodeCopyMode } from '../../types'
import { SearchBar } from '../SearchBar/SearchBar'
import { VirtualJsonTree } from '../TreeView/VirtualJsonTree'
import { JsonTableView } from '../TableView/JsonTableView'
import { JsonStatsView } from '../StatsView/JsonStatsView'
import { LargeJsonTree } from '../LargeJsonView/LargeJsonTree'

// Code splitting / Lazy Loading for heavy components
const MonacoJsonEditor = React.lazy(() =>
  import('../EditorView/MonacoJsonEditor').then((m) => ({ default: m.MonacoJsonEditor }))
)

interface JsonPaneProps {
  tab: TabItem
  theme: 'dark' | 'light'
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
  onCopyNodeJson?: (node: VirtualTreeNode, mode: NodeCopyMode) => Promise<string>
  onEditorChange: (text: string) => void
  onFormat: () => void
  onSelectTableArrayKey: (key: string) => void
}

export const JsonPaneComponent: React.FC<JsonPaneProps> = ({
  tab,
  theme,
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
  onCopyNodeJson,
  onEditorChange,
  onFormat,
  onSelectTableArrayKey,
}) => {
  return (
    <div className="flex-1 flex flex-col h-full overflow-hidden bg-white dark:bg-[#18181b] relative select-none">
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
              onCopyNodeJson={onCopyNodeJson}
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

            </>
          )}
        </div>
      </div>
    </div>
  )
}

export const JsonPane = React.memo(JsonPaneComponent)
