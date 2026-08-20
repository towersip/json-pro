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
  Laptop,
  Palette,
  Columns2
} from 'lucide-react'
import { TabItem, ViewMode } from '../../types'
import { ThemeMode, AccentColor, ACCENT_PALETTES } from '../../hooks/useTheme'
import { formatFileSize } from '../../services/fileService'

interface HeaderProps {
  tabs: TabItem[]
  activeTabId: string
  theme: ThemeMode
  accent: AccentColor
  isSplitView?: boolean
  onSelectTab: (id: string) => void
  onCloseTab: (id: string) => void
  onNewTab: () => void
  onOpenFile: () => void
  onOpenSampleModal: () => void
  onOpenExportModal: () => void
  onChangeViewMode: (mode: ViewMode) => void
  onToggleTheme: () => void
  onSetTheme: (theme: ThemeMode) => void
  onSetAccent: (accent: AccentColor) => void
  onToggleSplitView?: () => void
}

export const HeaderComponent: React.FC<HeaderProps> = ({
  tabs,
  activeTabId,
  theme,
  accent,
  isSplitView = false,
  onSelectTab,
  onCloseTab,
  onNewTab,
  onOpenFile,
  onOpenSampleModal,
  onOpenExportModal,
  onChangeViewMode,
  onToggleTheme,
  onSetTheme,
  onSetAccent,
  onToggleSplitView,
}) => {
  const [showThemeMenu, setShowThemeMenu] = useState(false)
  const [showPaletteMenu, setShowPaletteMenu] = useState(false)
  const activeTab = tabs.find((t) => t.id === activeTabId)
  const isElectron = typeof window !== 'undefined' && !!window.electronAPI
  const isMac = typeof window !== 'undefined' && (
    !!window.electronAPI?.isMac ||
    /Mac|Macintosh|Apple/i.test(navigator.userAgent || '')
  )

  return (
    <header className="flex flex-col border-b border-gray-200 dark:border-[#2d2d30] bg-[#f8f9fa] dark:bg-[#1e1e20] select-none transition-colors">
      {/* Top Window Drag Bar / Tabs Row */}
      <div className="flex items-center h-11 px-2 border-b border-gray-200 dark:border-[#2a2a2e] justify-between relative" style={{ WebkitAppRegion: 'drag' } as any}>
        {/* Left: macOS Window Traffic Lights Controls & Tabs */}
        <div className="flex items-center space-x-1.5 overflow-x-auto no-scrollbar max-w-[65%] z-10" style={{ WebkitAppRegion: 'no-drag' } as any}>
          {isMac && (
            <div className="w-20 flex-shrink-0 flex items-center pl-2 space-x-2 select-none py-1 group/traffic">
              <button
                onClick={() => {
                  if (window.electronAPI?.closeWindow) {
                    window.electronAPI.closeWindow()
                  } else if (activeTab) {
                    onCloseTab(activeTab.id)
                  }
                }}
                className="w-3 h-3 rounded-full bg-gray-400/50 dark:bg-[#48484e] hover:bg-gray-500 dark:hover:bg-[#606068] transition-colors flex items-center justify-center cursor-pointer shadow-2xs focus:outline-none"
                title="关闭窗口"
              />
              <button
                onClick={() => {
                  if (window.electronAPI?.minimizeWindow) {
                    window.electronAPI.minimizeWindow()
                  }
                }}
                className="w-3 h-3 rounded-full bg-gray-400/50 dark:bg-[#48484e] hover:bg-gray-500 dark:hover:bg-[#606068] transition-colors flex items-center justify-center cursor-pointer shadow-2xs focus:outline-none"
                title="最小化"
              />
              <button
                onClick={() => {
                  if (window.electronAPI?.maximizeWindow) {
                    window.electronAPI.maximizeWindow()
                  } else if (onToggleSplitView) {
                    onToggleSplitView()
                  }
                }}
                className="w-3 h-3 rounded-full bg-gray-400/50 dark:bg-[#48484e] hover:bg-gray-500 dark:hover:bg-[#606068] transition-colors flex items-center justify-center cursor-pointer shadow-2xs focus:outline-none"
                title="最大化 / 缩放"
              />
            </div>
          )}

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
                <FileJson
                  className="w-3.5 h-3.5 mr-1.5 flex-shrink-0"
                  style={{ color: isActive ? 'var(--accent-primary)' : undefined }}
                />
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

        {/* Right: Quick Actions, Split Toggle, Palette & Theme */}
        <div className="flex items-center space-x-1.5 z-10" style={{ WebkitAppRegion: 'no-drag' } as any}>
          {/* Split View Toggle */}
          {onToggleSplitView && (
            <button
              onClick={onToggleSplitView}
              title={`分屏查看两份 JSON (${isSplitView ? '点击恢复单屏' : '点击开启左右双栏分屏'})`}
              style={{
                backgroundColor: isSplitView ? 'var(--accent-subtle)' : undefined,
                color: isSplitView ? 'var(--accent-primary)' : undefined,
                borderColor: isSplitView ? 'var(--accent-border)' : undefined,
              }}
              className={`flex items-center space-x-1 px-2.5 h-8 rounded-lg text-xs font-medium border transition-colors ${
                isSplitView
                  ? 'font-bold shadow-xs'
                  : 'bg-gray-200/70 hover:bg-gray-300/70 dark:bg-[#27272a] dark:hover:bg-[#323238] text-gray-700 dark:text-gray-200 border-gray-300 dark:border-[#3a3a40]'
              }`}
            >
              <Columns2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{isSplitView ? '退出分屏' : '双屏对比'}</span>
            </button>
          )}

          {/* Accent Color Swatch Picker */}
          <div className="relative">
            <button
              onClick={() => {
                setShowPaletteMenu(!showPaletteMenu)
                setShowThemeMenu(false)
              }}
              title="切换主题色调"
              className="flex items-center space-x-1 px-2 h-8 rounded-lg bg-gray-200/70 hover:bg-gray-300/70 dark:bg-[#27272a] dark:hover:bg-[#323238] text-gray-700 dark:text-gray-200 text-xs font-medium transition-colors border border-gray-300 dark:border-[#3a3a40]"
            >
              <span
                className="w-3 h-3 rounded-full shadow-sm"
                style={{ backgroundColor: ACCENT_PALETTES[accent]?.color || '#6366f1' }}
              />
              <Palette className="w-3.5 h-3.5 text-gray-500 dark:text-gray-400" />
            </button>

            {showPaletteMenu && (
              <div className="absolute right-0 top-9 w-48 bg-white dark:bg-[#252528] border border-gray-200 dark:border-[#383840] rounded-xl shadow-xl p-2 z-50 animate-in fade-in zoom-in-95 duration-100">
                <div className="text-[11px] font-semibold text-gray-500 dark:text-gray-400 mb-1.5 px-1 pb-1 border-b border-gray-100 dark:border-[#333338]">
                  选择强调主题色
                </div>
                <div className="space-y-1">
                  {(Object.keys(ACCENT_PALETTES) as AccentColor[]).map((key) => {
                    const item = ACCENT_PALETTES[key]
                    const isSelected = accent === key
                    return (
                      <button
                        key={key}
                        onClick={() => {
                          onSetAccent(key)
                          setShowPaletteMenu(false)
                        }}
                        className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs flex items-center justify-between transition-colors ${
                          isSelected
                            ? 'bg-gray-100 dark:bg-white/10 font-bold'
                            : 'hover:bg-gray-50 dark:hover:bg-white/5 text-gray-700 dark:text-gray-300'
                        }`}
                      >
                        <div className="flex items-center space-x-2">
                          <span
                            className="w-3.5 h-3.5 rounded-full shadow-xs flex-shrink-0"
                            style={{ backgroundColor: item.color }}
                          />
                          <span className="text-[11px]">{item.label}</span>
                        </div>
                        {isSelected && <Check className="w-3 h-3 text-gray-600 dark:text-gray-300" />}
                      </button>
                    )
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Theme Switcher Button */}
          <div className="relative">
            <button
              onClick={() => {
                setShowThemeMenu(!showThemeMenu)
                setShowPaletteMenu(false)
              }}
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
            <FolderOpen className="w-3.5 h-3.5" style={{ color: 'var(--accent-primary)' }} />
            <span>打开文件</span>
          </button>

          <button
            onClick={onOpenSampleModal}
            className="flex items-center space-x-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-all border border-accent bg-accent-subtle"
            style={{ color: 'var(--accent-primary)' }}
          >
            <Sparkles className="w-3.5 h-3.5" />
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

      {/* Secondary Bar: Single Pane View Mode Switcher (Shown when not in split mode) */}
      {!isSplitView && (
        <div className="flex items-center justify-between px-3 py-1.5 bg-[#f0f2f5] dark:bg-[#18181b] transition-colors">
          {/* View Mode Navigation Pills */}
          <div className="flex items-center space-x-1 p-0.5 bg-gray-200/80 dark:bg-[#202024] rounded-lg border border-gray-300 dark:border-[#2d2d32]">
            <button
              onClick={() => onChangeViewMode('tree')}
              style={{
                backgroundColor: activeTab?.viewMode === 'tree' ? 'var(--accent-primary)' : undefined,
                color: activeTab?.viewMode === 'tree' ? '#ffffff' : undefined,
              }}
              className={`flex items-center space-x-1.5 px-3 py-1 rounded-md text-xs font-medium transition-colors ${
                activeTab?.viewMode === 'tree'
                  ? 'shadow-sm'
                  : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200 hover:bg-black/5 dark:hover:bg-white/5'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>树形视图 (Tree)</span>
            </button>

            <button
              onClick={() => onChangeViewMode('table')}
              style={{
                backgroundColor: activeTab?.viewMode === 'table' ? 'var(--accent-primary)' : undefined,
                color: activeTab?.viewMode === 'table' ? '#ffffff' : undefined,
              }}
              className={`flex items-center space-x-1.5 px-3 py-1 rounded-md text-xs font-medium transition-colors ${
                activeTab?.viewMode === 'table'
                  ? 'shadow-sm'
                  : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200 hover:bg-black/5 dark:hover:bg-white/5'
              }`}
            >
              <TableIcon className="w-3.5 h-3.5" />
              <span>表格视图 (Table)</span>
            </button>

            <button
              onClick={() => onChangeViewMode('editor')}
              style={{
                backgroundColor: activeTab?.viewMode === 'editor' ? 'var(--accent-primary)' : undefined,
                color: activeTab?.viewMode === 'editor' ? '#ffffff' : undefined,
              }}
              className={`flex items-center space-x-1.5 px-3 py-1 rounded-md text-xs font-medium transition-colors ${
                activeTab?.viewMode === 'editor'
                  ? 'shadow-sm'
                  : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200 hover:bg-black/5 dark:hover:bg-white/5'
              }`}
            >
              <Code2 className="w-3.5 h-3.5" />
              <span>代码视图 (Raw)</span>
            </button>

            <button
              onClick={() => onChangeViewMode('stats')}
              style={{
                backgroundColor: activeTab?.viewMode === 'stats' ? 'var(--accent-primary)' : undefined,
                color: activeTab?.viewMode === 'stats' ? '#ffffff' : undefined,
              }}
              className={`flex items-center space-x-1.5 px-3 py-1 rounded-md text-xs font-medium transition-colors ${
                activeTab?.viewMode === 'stats'
                  ? 'shadow-sm'
                  : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200 hover:bg-black/5 dark:hover:bg-white/5'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5" />
              <span>结构与指标 (Stats)</span>
            </button>

            <button
              onClick={() => onChangeViewMode('diff')}
              style={{
                backgroundColor: activeTab?.viewMode === 'diff' ? 'var(--accent-primary)' : undefined,
                color: activeTab?.viewMode === 'diff' ? '#ffffff' : undefined,
              }}
              className={`flex items-center space-x-1.5 px-3 py-1 rounded-md text-xs font-medium transition-colors ${
                activeTab?.viewMode === 'diff'
                  ? 'shadow-sm'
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
      )}
    </header>
  )
}

export const Header = React.memo(HeaderComponent)

