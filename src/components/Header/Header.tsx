import React, { useState } from 'react'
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
  FileJson,
  Sun,
  Moon,
  Laptop
} from 'lucide-react'
import { TabItem, ViewMode } from '../../types'
import { ThemeMode } from '../../hooks/useTheme'
import { formatFileSize } from '../../services/fileService'

interface HeaderProps {
  tabs: TabItem[]
  activeTabId: string
  theme: ThemeMode
  onSelectTab: (id: string) => void
  onCloseTab: (id: string) => void
  onNewTab: () => void
  onOpenFile: () => void
  onOpenSampleModal: () => void
  onOpenExportModal: () => void
  onChangeViewMode: (mode: ViewMode) => void
  onToggleTheme: () => void
  onSetTheme: (theme: ThemeMode) => void
}

export const Header: React.FC<HeaderProps> = ({
  tabs,
  activeTabId,
  theme,
  onSelectTab,
  onCloseTab,
  onNewTab,
  onOpenFile,
  onOpenSampleModal,
  onOpenExportModal,
  onChangeViewMode,
  onToggleTheme,
  onSetTheme,
}) => {
  const [showThemeMenu, setShowThemeMenu] = useState(false)
  const activeTab = tabs.find((t) => t.id === activeTabId)
  const isMac = !!window.electronAPI?.isMac

  return (
    <header className="flex flex-col border-b border-gray-200 dark:border-[#2d2d30] bg-[#f8f9fa] dark:bg-[#1e1e20] select-none transition-colors">
      {/* Top Window Drag Bar / Tabs Row */}
      <div className="flex items-center h-11 px-2 border-b border-gray-200 dark:border-[#2a2a2e] justify-between relative" style={{ WebkitAppRegion: 'drag' } as any}>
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
                    ? 'bg-white text-gray-900 border-gray-300 dark:bg-[#28282c] dark:text-white dark:border-[#3c3c44] shadow-sm'
                    : 'text-gray-500 hover:text-gray-900 hover:bg-gray-200/60 dark:text-gray-400 dark:hover:text-gray-200 dark:hover:bg-[#232326] border-transparent'
                }`}
              >
                <FileJson className={`w-3.5 h-3.5 mr-1.5 flex-shrink-0 ${isActive ? 'text-blue-500 dark:text-blue-400' : 'text-gray-400 dark:text-gray-500'}`} />
                <span className="truncate max-w-[120px]">{tab.title}</span>
                {tab.fileSize > 0 && (
                  <span className="ml-1.5 text-[10px] text-gray-400 dark:text-gray-500 font-mono">
                    {formatFileSize(tab.fileSize)}
                  </span>
                )}
                {tabs.length > 1 && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation()
                      onCloseTab(tab.id)
                    }}
                    className="ml-2 p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10 text-gray-400 hover:text-gray-700 dark:text-gray-500 dark:hover:text-gray-200 opacity-0 group-hover:opacity-100 transition-opacity"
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
            className="flex items-center justify-center w-7 h-7 rounded-lg text-gray-500 hover:text-gray-900 hover:bg-gray-200/60 dark:text-gray-400 dark:hover:text-gray-200 dark:hover:bg-[#28282c] transition-colors"
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>

        {/* Right: Quick Action Buttons & Theme Switcher */}
        <div className="flex items-center space-x-1.5 z-10" style={{ WebkitAppRegion: 'no-drag' } as any}>
          {/* Theme Switcher Button */}
          <div className="relative">
            <button
              onClick={() => setShowThemeMenu(!showThemeMenu)}
              title={`当前主题: ${theme === 'dark' ? '深色模式' : theme === 'light' ? '明亮模式' : '跟随系统'}`}
              className="flex items-center justify-center w-8 h-8 rounded-lg bg-gray-200/70 hover:bg-gray-300/70 dark:bg-[#27272a] dark:hover:bg-[#323238] text-gray-700 dark:text-gray-200 text-xs font-medium transition-colors border border-gray-300 dark:border-[#3a3a40]"
            >
              {theme === 'dark' && <Moon className="w-3.5 h-3.5 text-blue-400" />}
              {theme === 'light' && <Sun className="w-3.5 h-3.5 text-amber-500" />}
              {theme === 'system' && <Laptop className="w-3.5 h-3.5 text-indigo-400" />}
            </button>

            {showThemeMenu && (
              <div className="absolute right-0 top-9 w-36 bg-white dark:bg-[#252528] border border-gray-200 dark:border-[#383840] rounded-xl shadow-xl py-1 z-50 animate-in fade-in zoom-in-95 duration-100">
                <button
                  onClick={() => {
                    onSetTheme('light')
                    setShowThemeMenu(false)
                  }}
                  className={`w-full text-left px-3 py-1.5 text-xs flex items-center space-x-2 transition-colors ${
                    theme === 'light'
                      ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400 font-semibold'
                      : 'text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-white/5'
                  }`}
                >
                  <Sun className="w-3.5 h-3.5 text-amber-500" />
                  <span>明亮模式</span>
                </button>
                <button
                  onClick={() => {
                    onSetTheme('dark')
                    setShowThemeMenu(false)
                  }}
                  className={`w-full text-left px-3 py-1.5 text-xs flex items-center space-x-2 transition-colors ${
                    theme === 'dark'
                      ? 'bg-blue-500/10 text-blue-600 dark:text-blue-400 font-semibold'
                      : 'text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-white/5'
                  }`}
                >
                  <Moon className="w-3.5 h-3.5 text-blue-400" />
                  <span>深色模式</span>
                </button>
                <button
                  onClick={() => {
                    onSetTheme('system')
                    setShowThemeMenu(false)
                  }}
                  className={`w-full text-left px-3 py-1.5 text-xs flex items-center space-x-2 transition-colors ${
                    theme === 'system'
                      ? 'bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 font-semibold'
                      : 'text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-white/5'
                  }`}
                >
                  <Laptop className="w-3.5 h-3.5 text-indigo-400" />
                  <span>跟随系统</span>
                </button>
              </div>
            )}
          </div>

          <button
            onClick={onOpenFile}
            className="flex items-center space-x-1.5 px-2.5 py-1.5 rounded-lg bg-gray-200/70 hover:bg-gray-300/70 dark:bg-[#27272a] dark:hover:bg-[#323238] text-gray-800 dark:text-gray-200 text-xs font-medium transition-colors border border-gray-300 dark:border-[#3a3a40]"
          >
            <FolderOpen className="w-3.5 h-3.5 text-sky-500 dark:text-sky-400" />
            <span>打开文件</span>
          </button>

          <button
            onClick={onOpenSampleModal}
            className="flex items-center space-x-1.5 px-2.5 py-1.5 rounded-lg bg-blue-500/10 hover:bg-blue-500/20 text-blue-600 dark:text-blue-300 text-xs font-medium transition-all border border-blue-500/30"
          >
            <Sparkles className="w-3.5 h-3.5 text-blue-500 dark:text-blue-400" />
            <span>测试数据 (大文件)</span>
          </button>

          <button
            onClick={onOpenExportModal}
            disabled={!activeTab || activeTab.flatNodes.length === 0}
            className="flex items-center space-x-1.5 px-2.5 py-1.5 rounded-lg bg-gray-200/70 hover:bg-gray-300/70 dark:bg-[#27272a] dark:hover:bg-[#323238] disabled:opacity-40 disabled:pointer-events-none text-gray-800 dark:text-gray-200 text-xs font-medium transition-colors border border-gray-300 dark:border-[#3a3a40]"
          >
            <Download className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            <span>导出</span>
          </button>
        </div>
      </div>

      {/* Secondary Bar: View Mode Switcher */}
      <div className="flex items-center justify-between px-3 py-1.5 bg-[#f0f2f5] dark:bg-[#18181b] transition-colors">
        {/* View Mode Navigation Pills */}
        <div className="flex items-center space-x-1 p-0.5 bg-gray-200/80 dark:bg-[#202024] rounded-lg border border-gray-300 dark:border-[#2d2d32]">
          <button
            onClick={() => onChangeViewMode('tree')}
            className={`flex items-center space-x-1.5 px-3 py-1 rounded-md text-xs font-medium transition-colors ${
              activeTab?.viewMode === 'tree'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200 hover:bg-black/5 dark:hover:bg-white/5'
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
                : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200 hover:bg-black/5 dark:hover:bg-white/5'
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
                : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200 hover:bg-black/5 dark:hover:bg-white/5'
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
                : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200 hover:bg-black/5 dark:hover:bg-white/5'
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
                : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200 hover:bg-black/5 dark:hover:bg-white/5'
            }`}
          >
            <GitCompare className="w-3.5 h-3.5" />
            <span>差异对比 (Diff)</span>
          </button>
        </div>

        {/* Status Indicator */}
        {activeTab && (
          <div className="flex items-center space-x-3 text-xs text-gray-500 dark:text-gray-400 font-mono">
            {activeTab.stats?.parseTimeMs !== undefined && (
              <span className="flex items-center text-emerald-600 dark:text-emerald-400/90 font-medium">
                <Check className="w-3 h-3 mr-1" />
                解析耗时: {activeTab.stats.parseTimeMs}ms
              </span>
            )}
            {activeTab.stats?.totalNodes !== undefined && (
              <span>
                节点: <strong className="text-gray-800 dark:text-gray-200">{activeTab.stats.totalNodes.toLocaleString()}</strong>
              </span>
            )}
            {activeTab.stats?.maxDepth !== undefined && (
              <span>
                最大深度: <strong className="text-gray-800 dark:text-gray-200">{activeTab.stats.maxDepth}</strong>
              </span>
            )}
          </div>
        )}
      </div>
    </header>
  )
}
