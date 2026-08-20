import React from 'react'
import {
  FolderOpen,
  Sparkles,
  Download,
  Plus,
  X,
  Layers,
  Table as TableIcon,
  Code2,
  BarChart3,
  GitCompare,
  Check,
  FileJson
} from 'lucide-react'
import { TabItem, ViewMode } from '../../types'
import { formatFileSize } from '../../services/fileService'

interface HeaderProps {
  tabs: TabItem[]
  activeTabId: string
  onSelectTab: (id: string) => void
  onCloseTab: (id: string) => void
  onNewTab: () => void
  onOpenFile: () => void
  onOpenSampleModal: () => void
  onOpenExportModal: () => void
  onChangeViewMode: (mode: ViewMode) => void
}

export const Header: React.FC<HeaderProps> = ({
  tabs,
  activeTabId,
  onSelectTab,
  onCloseTab,
  onNewTab,
  onOpenFile,
  onOpenSampleModal,
  onOpenExportModal,
  onChangeViewMode,
}) => {
  const activeTab = tabs.find((t) => t.id === activeTabId)
  const isMac = !!window.electronAPI?.isMac

  return (
    <header className="flex flex-col border-b border-[#2d2d30] bg-[#1e1e20] select-none">
      {/* Top Window Drag Bar / Tabs Row */}
      <div className="flex items-center h-11 px-2 border-b border-[#2a2a2e] justify-between relative" style={{ WebkitAppRegion: 'drag' } as any}>
        {/* Left: macOS Traffic lights spacing & Tabs */}
        <div className="flex items-center space-x-1.5 overflow-x-auto no-scrollbar max-w-[70%] z-10" style={{ WebkitAppRegion: 'no-drag' } as any}>
          {isMac && <div className="w-16 flex-shrink-0" />}

          {tabs.map((tab) => {
            const isActive = tab.id === activeTabId
            return (
              <div
                key={tab.id}
                onClick={() => onSelectTab(tab.id)}
                className={`group flex items-center h-8 px-3 rounded-lg text-xs font-medium cursor-pointer transition-all border ${
                  isActive
                    ? 'bg-[#28282c] text-white border-[#3c3c44] shadow-sm'
                    : 'text-gray-400 hover:text-gray-200 hover:bg-[#232326] border-transparent'
                }`}
              >
                <FileJson className={`w-3.5 h-3.5 mr-1.5 flex-shrink-0 ${isActive ? 'text-blue-400' : 'text-gray-500'}`} />
                <span className="truncate max-w-[120px]">{tab.title}</span>
                {tab.fileSize > 0 && (
                  <span className="ml-1.5 text-[10px] text-gray-500 font-mono">
                    {formatFileSize(tab.fileSize)}
                  </span>
                )}
                {tabs.length > 1 && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation()
                      onCloseTab(tab.id)
                    }}
                    className="ml-2 p-0.5 rounded hover:bg-white/10 text-gray-500 hover:text-gray-200 opacity-0 group-hover:opacity-100 transition-opacity"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            )
          })}

          <button
            onClick={onNewTab}
            title="新建空白标签"
            className="flex items-center justify-center w-7 h-7 rounded-lg text-gray-400 hover:text-gray-200 hover:bg-[#28282c] transition-colors"
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>

        {/* Right: Quick Action Buttons */}
        <div className="flex items-center space-x-1.5 z-10" style={{ WebkitAppRegion: 'no-drag' } as any}>
          <button
            onClick={onOpenFile}
            className="flex items-center space-x-1.5 px-2.5 py-1.5 rounded-lg bg-[#27272a] hover:bg-[#323238] text-gray-200 text-xs font-medium transition-colors border border-[#3a3a40]"
          >
            <FolderOpen className="w-3.5 h-3.5 text-sky-400" />
            <span>打开文件</span>
          </button>

          <button
            onClick={onOpenSampleModal}
            className="flex items-center space-x-1.5 px-2.5 py-1.5 rounded-lg bg-gradient-to-r from-blue-600/20 to-indigo-600/20 hover:from-blue-600/30 hover:to-indigo-600/30 text-blue-300 text-xs font-medium transition-all border border-blue-500/30"
          >
            <Sparkles className="w-3.5 h-3.5 text-blue-400" />
            <span>测试数据 (大文件)</span>
          </button>

          <button
            onClick={onOpenExportModal}
            disabled={!activeTab || activeTab.flatNodes.length === 0}
            className="flex items-center space-x-1.5 px-2.5 py-1.5 rounded-lg bg-[#27272a] hover:bg-[#323238] disabled:opacity-40 disabled:pointer-events-none text-gray-200 text-xs font-medium transition-colors border border-[#3a3a40]"
          >
            <Download className="w-3.5 h-3.5 text-emerald-400" />
            <span>导出</span>
          </button>
        </div>
      </div>

      {/* Secondary Bar: View Mode Switcher */}
      <div className="flex items-center justify-between px-3 py-1.5 bg-[#18181b]">
        {/* View Mode Navigation Pills */}
        <div className="flex items-center space-x-1 p-0.5 bg-[#202024] rounded-lg border border-[#2d2d32]">
          <button
            onClick={() => onChangeViewMode('tree')}
            className={`flex items-center space-x-1.5 px-3 py-1 rounded-md text-xs font-medium transition-colors ${
              activeTab?.viewMode === 'tree'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-gray-400 hover:text-gray-200 hover:bg-white/5'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>树形视图 (Tree)</span>
          </button>

          <button
            onClick={() => onChangeViewMode('table')}
            className={`flex items-center space-x-1.5 px-3 py-1 rounded-md text-xs font-medium transition-colors ${
              activeTab?.viewMode === 'table'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-gray-400 hover:text-gray-200 hover:bg-white/5'
            }`}
          >
            <TableIcon className="w-3.5 h-3.5" />
            <span>表格视图 (Table)</span>
          </button>

          <button
            onClick={() => onChangeViewMode('editor')}
            className={`flex items-center space-x-1.5 px-3 py-1 rounded-md text-xs font-medium transition-colors ${
              activeTab?.viewMode === 'editor'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-gray-400 hover:text-gray-200 hover:bg-white/5'
            }`}
          >
            <Code2 className="w-3.5 h-3.5" />
            <span>代码视图 (Raw)</span>
          </button>

          <button
            onClick={() => onChangeViewMode('stats')}
            className={`flex items-center space-x-1.5 px-3 py-1 rounded-md text-xs font-medium transition-colors ${
              activeTab?.viewMode === 'stats'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-gray-400 hover:text-gray-200 hover:bg-white/5'
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5" />
            <span>结构与指标 (Stats)</span>
          </button>

          <button
            onClick={() => onChangeViewMode('diff')}
            className={`flex items-center space-x-1.5 px-3 py-1 rounded-md text-xs font-medium transition-colors ${
              activeTab?.viewMode === 'diff'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-gray-400 hover:text-gray-200 hover:bg-white/5'
            }`}
          >
            <GitCompare className="w-3.5 h-3.5" />
            <span>差异对比 (Diff)</span>
          </button>
        </div>

        {/* Status Indicator */}
        {activeTab && (
          <div className="flex items-center space-x-3 text-xs text-gray-400 font-mono">
            {activeTab.stats?.parseTimeMs !== undefined && (
              <span className="flex items-center text-emerald-400/90">
                <Check className="w-3 h-3 mr-1" />
                解析耗时: {activeTab.stats.parseTimeMs}ms
              </span>
            )}
            {activeTab.stats?.totalNodes !== undefined && (
              <span className="text-gray-400">
                节点: <strong className="text-gray-200">{activeTab.stats.totalNodes.toLocaleString()}</strong>
              </span>
            )}
            {activeTab.stats?.maxDepth !== undefined && (
              <span className="text-gray-400">
                最大深度: <strong className="text-gray-200">{activeTab.stats.maxDepth}</strong>
              </span>
            )}
          </div>
        )}
      </div>
    </header>
  )
}
