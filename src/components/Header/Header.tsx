import React, { useEffect, useRef, useState } from 'react'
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
  Check,
  FileJson,
  Sun,
  Moon,
  Laptop,
  Palette,
  ClipboardPaste,
  History,
  Trash2,
  RefreshCw,
  FolderSearch,
  Copy,
  Files,
  ShieldCheck,
  Save,
  ArrowUpCircle,
  AlertCircle,
  Loader2,
} from 'lucide-react'
import { RecentFileItem, TabItem, ViewMode } from '../../types'
import { ThemeMode, AccentColor, ACCENT_PALETTES } from '../../hooks/useTheme'
import { formatFileSize } from '../../services/fileService'
import { desktopApi } from '../../services/desktopApi'
import { AppLogo } from '../Common/AppLogo'

interface HeaderProps {
  tabs: TabItem[]
  activeTabId: string
  recentFiles: RecentFileItem[]
  theme: ThemeMode
  accent: AccentColor
  onSelectTab: (id: string) => void
  onCloseTab: (id: string) => void
  onCloseOtherTabs: (id: string) => void
  onCloseRightTabs: (id: string) => void
  onDuplicateTab: (id: string) => void
  onReloadTab: (id: string) => void
  onRevealTabInFolder: (filePath: string) => void
  onCopyFilePath: (filePath: string) => void
  onNewTab: () => void
  onOpenFile: () => void
  onOpenRecentFile: (filePath: string) => void
  onClearRecentFiles: () => void
  onQuickPasteJson: () => void
  onOpenImportModal: (mode: 'paste' | 'url') => void
  onOpenSampleModal: () => void
  onOpenExportModal: () => void
  onSaveActiveTab: () => void
  onChangeViewMode: (mode: ViewMode) => void
  onSetTheme: (theme: ThemeMode) => void
  onSetAccent: (accent: AccentColor) => void
  onOpenAbout?: () => void
  availableUpdateVersion?: string | null
  onOpenUpdates?: () => void
}

export const HeaderComponent: React.FC<HeaderProps> = ({
  tabs,
  activeTabId,
  recentFiles,
  theme,
  accent,
  onSelectTab,
  onCloseTab,
  onCloseOtherTabs,
  onCloseRightTabs,
  onDuplicateTab,
  onReloadTab,
  onRevealTabInFolder,
  onCopyFilePath,
  onNewTab,
  onOpenFile,
  onOpenRecentFile,
  onClearRecentFiles,
  onQuickPasteJson,
  onOpenImportModal,
  onOpenSampleModal,
  onOpenExportModal,
  onSaveActiveTab,
  onChangeViewMode,
  onSetTheme,
  onSetAccent,
  onOpenAbout,
  availableUpdateVersion,
  onOpenUpdates,
}) => {
  const [openMenu, setOpenMenu] = useState<'none' | 'theme' | 'palette' | 'recent'>('none')
  const [tabContextMenu, setTabContextMenu] = useState<{ x: number; y: number; tab: TabItem } | null>(null)
  const menusContainerRef = useRef<HTMLDivElement>(null)

  const activeTab = tabs.find((t) => t.id === activeTabId)
  const isDesktop = desktopApi.isDesktop()
  const isDesktopMac = desktopApi.isDesktopMac()
  const isMac = desktopApi.isMac()

  // Close header popovers on outside click or Escape
  useEffect(() => {
    if (openMenu === 'none') return
    const handleOutside = (e: MouseEvent) => {
      if (menusContainerRef.current && !menusContainerRef.current.contains(e.target as Node)) {
        setOpenMenu('none')
      }
    }
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenu('none')
    }
    window.addEventListener('mousedown', handleOutside)
    window.addEventListener('keydown', handleKey)
    return () => {
      window.removeEventListener('mousedown', handleOutside)
      window.removeEventListener('keydown', handleKey)
    }
  }, [openMenu])

  // Close tab context menu on outside click or Escape
  useEffect(() => {
    if (!tabContextMenu) return
    const close = () => setTabContextMenu(null)
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setTabContextMenu(null)
    }
    window.addEventListener('mousedown', close)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', close)
      window.removeEventListener('keydown', onKey)
    }
  }, [tabContextMenu])

  return (
    <header className="flex flex-col border-b border-gray-200 dark:border-[#2d2d30] bg-[#f8f9fa] dark:bg-[#1e1e20] select-none transition-colors">
      {/* Top Window Drag Bar / Tabs Row */}
      <div
        data-tauri-drag-region
        onDoubleClick={(e) => {
          if (e.target === e.currentTarget && isDesktop) {
            void desktopApi.maximizeWindow()
          }
        }}
        className="flex items-center h-11 px-2 border-b border-gray-200 dark:border-[#2a2a2e] justify-between relative"
      >
        {/* Left: macOS Traffic lights spacing & Tabs */}
        <div
          data-tauri-drag-region
          className="flex min-w-0 flex-1 items-center space-x-1.5 overflow-x-auto no-scrollbar z-10 pr-2"
        >
          {isDesktopMac && <div data-tauri-drag-region className="w-[76px] h-full flex-shrink-0" />}

          {tabs.map((tab) => {
            const isActive = tab.id === activeTabId
            return (
              <div
                key={tab.id}
                onClick={() => onSelectTab(tab.id)}
                onMouseDown={(e) => {
                  // Middle click to close tab
                  if (e.button === 1 && tabs.length > 1) {
                    e.preventDefault()
                    onCloseTab(tab.id)
                  }
                }}
                onContextMenu={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                  const x = Math.max(8, Math.min(e.clientX, window.innerWidth - 210))
                  const y = Math.max(8, Math.min(e.clientY, window.innerHeight - 240))
                  setTabContextMenu({ x, y, tab })
                }}
                title={tab.filePath || tab.title}
                className={`group flex flex-shrink-0 items-center h-8 px-2.5 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer transition-all border ${
                  isActive
                    ? 'bg-white text-gray-900 border-gray-300 dark:bg-[#28282c] dark:text-white dark:border-[#3c3c44] shadow-sm'
                    : 'text-gray-500 hover:text-gray-900 hover:bg-gray-200/60 dark:text-gray-400 dark:hover:text-gray-200 dark:hover:bg-[#232326] border-transparent'
                }`}
              >
                <FileJson
                  className="w-3.5 h-3.5 mr-1.5 flex-shrink-0"
                  style={{ color: isActive ? 'var(--accent-primary)' : undefined }}
                />
                <span className="truncate max-w-[130px]">{tab.title}</span>
                {tab.isDirty && (
                  <span
                    className="ml-1.5 w-1.5 h-1.5 rounded-full bg-amber-500 flex-shrink-0"
                    title="有未保存的修改"
                  />
                )}
                {tab.isFiltered && (
                  <span
                    className="ml-1 w-1.5 h-1.5 rounded-full flex-shrink-0"
                    style={{ backgroundColor: 'var(--accent-primary)' }}
                    title={`JSONPath 过滤生效: ${tab.jsonPathQuery}`}
                  />
                )}
                {tab.fileSize > 0 && (
                  <span className="ml-1.5 flex-shrink-0 whitespace-nowrap text-[10px] text-gray-400 dark:text-gray-500 font-mono">
                    {formatFileSize(tab.fileSize)}
                  </span>
                )}
                {tabs.length > 1 && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation()
                      onCloseTab(tab.id)
                    }}
                    title="关闭标签 (⌘W)"
                    className={`ml-1.5 p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10 text-gray-400 hover:text-gray-700 dark:text-gray-500 dark:hover:text-gray-200 transition-opacity ${
                      isActive ? 'opacity-60 group-hover:opacity-100' : 'opacity-0 group-hover:opacity-100'
                    }`}
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            )
          })}

          <button
            onClick={onNewTab}
            title="新建空白标签 (⌘T)"
            className="flex flex-shrink-0 items-center justify-center w-7 h-7 rounded-lg text-gray-500 hover:text-gray-900 hover:bg-gray-200/60 dark:text-gray-400 dark:hover:text-gray-200 dark:hover:bg-[#28282c] transition-colors"
          >
            <Plus className="w-4 h-4" />
          </button>

          {/* Draggable flexible spacer between tabs and actions */}
          <div data-tauri-drag-region className="flex-1 min-w-[24px] h-8" />
        </div>

        {/* Right: Quick Actions, Recent, Palette & Theme */}
        <div
          ref={menusContainerRef}
          className="flex flex-shrink-0 items-center space-x-1.5 z-10"
        >
          {/* Update Available Pill */}
          {availableUpdateVersion && onOpenUpdates && (
            <button
              onClick={onOpenUpdates}
              title={`发现新版本 v${availableUpdateVersion}，点击查看更新日志并一键升级`}
              className="flex items-center space-x-1 px-2.5 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-700 dark:text-emerald-300 text-xs font-semibold transition-colors border border-emerald-500/35"
            >
              <ArrowUpCircle className="w-3.5 h-3.5 text-emerald-500" />
              <span className="hidden xl:inline">更新 v{availableUpdateVersion}</span>
              <span className="xl:hidden">更新</span>
            </button>
          )}
          {/* Quick Paste JSON Button */}
          <button
            onClick={onQuickPasteJson}
            onContextMenu={(e) => {
              e.preventDefault()
              onOpenImportModal('paste')
            }}
            title="一键读取剪贴板并解析 JSON (⌘⇧V)；点击右侧「导入」可手动粘贴或从 URL 加载"
            className="flex items-center space-x-1 px-2.5 py-1.5 rounded-lg bg-gray-200/70 hover:bg-gray-300/70 dark:bg-[#27272a] dark:hover:bg-[#323238] text-gray-800 dark:text-gray-200 text-xs font-medium transition-colors border border-gray-300 dark:border-[#3a3a40]"
          >
            <ClipboardPaste className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
            <span className="hidden lg:inline">粘贴 JSON</span>
          </button>

          {/* Open File + Recent History */}
          <div className="flex items-center">
            <button
              onClick={onOpenFile}
              title="打开本地 JSON / JSONL 文件 (⌘O，支持多选)"
              className={`flex items-center space-x-1.5 px-2.5 py-1.5 bg-gray-200/70 hover:bg-gray-300/70 dark:bg-[#27272a] dark:hover:bg-[#323238] text-gray-800 dark:text-gray-200 text-xs font-medium transition-colors border border-gray-300 dark:border-[#3a3a40] ${
                recentFiles.length > 0 ? 'rounded-l-lg border-r-0' : 'rounded-lg'
              }`}
            >
              <FolderOpen className="w-3.5 h-3.5" style={{ color: 'var(--accent-primary)' }} />
              <span>打开</span>
            </button>

            {recentFiles.length > 0 && (
              <div className="relative">
                <button
                  onClick={() => setOpenMenu(openMenu === 'recent' ? 'none' : 'recent')}
                  title="最近打开的文件"
                  className="flex items-center justify-center px-1.5 h-[30px] rounded-r-lg bg-gray-200/70 hover:bg-gray-300/70 dark:bg-[#27272a] dark:hover:bg-[#323238] text-gray-600 dark:text-gray-300 transition-colors border border-gray-300 dark:border-[#3a3a40]"
                >
                  <History className="w-3.5 h-3.5" />
                </button>

                {openMenu === 'recent' && (
                  <div className="absolute right-0 top-9 w-72 bg-white dark:bg-[#252528] border border-gray-200 dark:border-[#383840] rounded-xl shadow-xl py-1.5 z-50">
                    <div className="flex items-center justify-between px-3 py-1 border-b border-gray-100 dark:border-[#333338] mb-1">
                      <span className="text-[11px] font-semibold text-gray-500 dark:text-gray-400">最近打开</span>
                      <button
                        onClick={() => {
                          onClearRecentFiles()
                          setOpenMenu('none')
                        }}
                        className="text-[10px] text-gray-400 hover:text-rose-500 flex items-center space-x-0.5"
                      >
                        <Trash2 className="w-2.5 h-2.5" />
                        <span>清空</span>
                      </button>
                    </div>
                    <div className="max-h-72 overflow-y-auto custom-scrollbar">
                      {recentFiles.map((item) => (
                        <button
                          key={item.filePath}
                          onClick={() => {
                            onOpenRecentFile(item.filePath)
                            setOpenMenu('none')
                          }}
                          title={item.filePath}
                          className="w-full text-left px-3 py-1.5 hover:bg-gray-100 dark:hover:bg-white/5 flex flex-col"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-medium text-gray-800 dark:text-gray-200 truncate">
                              {item.fileName}
                            </span>
                            <span className="text-[10px] font-mono text-gray-400 flex-shrink-0">
                              {formatFileSize(item.fileSize)}
                            </span>
                          </div>
                          <span className="text-[10px] font-mono text-gray-400 dark:text-gray-500 truncate">
                            {item.filePath}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Import (Paste / URL) */}
          <button
            onClick={() => onOpenImportModal('url')}
            title="从远程 URL 或粘贴框导入 JSON"
            className="hidden sm:flex items-center space-x-1 px-2 py-1.5 rounded-lg bg-gray-200/70 hover:bg-gray-300/70 dark:bg-[#27272a] dark:hover:bg-[#323238] text-gray-800 dark:text-gray-200 text-xs font-medium transition-colors border border-gray-300 dark:border-[#3a3a40]"
          >
            <span>URL</span>
          </button>

          <button
            onClick={onOpenSampleModal}
            className="flex items-center space-x-1 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-all border border-accent bg-accent-subtle"
            style={{ color: 'var(--accent-primary)' }}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span className="hidden md:inline">测试数据</span>
          </button>

          {activeTab?.isDirty && !activeTab.isLargeFile && (
            <button
              onClick={onSaveActiveTab}
              title="保存修改 (⌘S)"
              className="flex items-center space-x-1 px-2.5 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-700 dark:text-amber-300 text-xs font-semibold transition-colors border border-amber-500/35"
            >
              <Save className="w-3.5 h-3.5" />
              <span>保存</span>
            </button>
          )}

          <button
            onClick={onOpenExportModal}
            disabled={!activeTab || (!activeTab.isLargeFile && activeTab.flatNodes.length === 0 && !activeTab.rawText)}
            className="flex items-center space-x-1 px-2.5 py-1.5 rounded-lg bg-gray-200/70 hover:bg-gray-300/70 dark:bg-[#27272a] dark:hover:bg-[#323238] disabled:opacity-40 disabled:pointer-events-none text-gray-800 dark:text-gray-200 text-xs font-medium transition-colors border border-gray-300 dark:border-[#3a3a40]"
          >
            <Download className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            <span>导出</span>
          </button>

          {/* Accent Color Swatch Picker */}
          <div className="relative">
            <button
              onClick={() => setOpenMenu(openMenu === 'palette' ? 'none' : 'palette')}
              title="切换主题色调"
              className="flex items-center space-x-1 px-2 h-8 rounded-lg bg-gray-200/70 hover:bg-gray-300/70 dark:bg-[#27272a] dark:hover:bg-[#323238] text-gray-700 dark:text-gray-200 text-xs font-medium transition-colors border border-gray-300 dark:border-[#3a3a40]"
            >
              <span
                className="w-3 h-3 rounded-full shadow-sm"
                style={{ backgroundColor: ACCENT_PALETTES[accent]?.color || '#6366f1' }}
              />
              <Palette className="w-3.5 h-3.5 text-gray-500 dark:text-gray-400" />
            </button>

            {openMenu === 'palette' && (
              <div className="absolute right-0 top-9 w-48 bg-white dark:bg-[#252528] border border-gray-200 dark:border-[#383840] rounded-xl shadow-xl p-2 z-50">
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
                          setOpenMenu('none')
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
              onClick={() => setOpenMenu(openMenu === 'theme' ? 'none' : 'theme')}
              title={`当前主题: ${theme === 'dark' ? '深色模式' : theme === 'light' ? '明亮模式' : '跟随系统'}`}
              className="flex items-center justify-center w-8 h-8 rounded-lg bg-gray-200/70 hover:bg-gray-300/70 dark:bg-[#27272a] dark:hover:bg-[#323238] text-gray-700 dark:text-gray-200 text-xs font-medium transition-colors border border-gray-300 dark:border-[#3a3a40]"
            >
              {theme === 'dark' && <Moon className="w-3.5 h-3.5 text-blue-400" />}
              {theme === 'light' && <Sun className="w-3.5 h-3.5 text-amber-500" />}
              {theme === 'system' && <Laptop className="w-3.5 h-3.5 text-indigo-400" />}
            </button>

            {openMenu === 'theme' && (
              <div className="absolute right-0 top-9 w-36 bg-white dark:bg-[#252528] border border-gray-200 dark:border-[#383840] rounded-xl shadow-xl py-1 z-50">
                <button
                  onClick={() => {
                    onSetTheme('light')
                    setOpenMenu('none')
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
                    setOpenMenu('none')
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
                    setOpenMenu('none')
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

          {onOpenAbout && (
            <button
              onClick={onOpenAbout}
              className="flex items-center justify-center w-8 h-8 rounded-lg bg-gray-200/70 hover:bg-gray-300/70 dark:bg-[#27272a] dark:hover:bg-[#323238] text-gray-700 dark:text-gray-200 transition-colors border border-gray-300 dark:border-[#3a3a40] shadow-xs"
              title="关于 JSON Pro (About)"
            >
              <AppLogo className="w-4 h-4 rounded" size={16} />
            </button>
          )}
        </div>
      </div>

      {/* Secondary Bar: View Mode Switcher */}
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
            <span>结构与 Schema (Stats)</span>
          </button>
        </div>

        {/* Status Indicator */}
        {activeTab && (
          <div className="flex items-center space-x-3 text-xs text-gray-500 dark:text-gray-400 font-mono">
            {activeTab.isLargeFile ? (
              <span className="flex items-center text-indigo-600 dark:text-indigo-400 font-medium">
                <ShieldCheck className="w-3.5 h-3.5 mr-1" />
                磁盘按需模式 · {formatFileSize(activeTab.fileSize)}
              </span>
            ) : activeTab.isLoading ? (
              <span className="flex items-center text-blue-600 dark:text-blue-400 font-medium">
                <Loader2 className="w-3 h-3 mr-1 animate-spin" />
                解析中...
              </span>
            ) : activeTab.error ? (
              <span className="flex items-center text-rose-600 dark:text-rose-400 font-medium">
                <AlertCircle className="w-3.5 h-3.5 mr-1" />
                解析异常
              </span>
            ) : (
              <>
                {activeTab.stats?.parseTimeMs !== undefined && (
                  <span className="flex items-center text-emerald-600 dark:text-emerald-400/90 font-medium">
                    <Check className="w-3 h-3 mr-1" />
                    解析耗时: {activeTab.stats.parseTimeMs}ms
                  </span>
                )}
                {activeTab.stats?.totalNodes !== undefined && (
                  <span className="hidden sm:inline">
                    节点:{' '}
                    <strong className="text-gray-800 dark:text-gray-200">
                      {activeTab.stats.totalNodes.toLocaleString()}
                      {activeTab.stats.isSampled ? '+' : ''}
                    </strong>
                  </span>
                )}
                {activeTab.stats?.maxDepth !== undefined && (
                  <span className="hidden md:inline">
                    深度: <strong className="text-gray-800 dark:text-gray-200">{activeTab.stats.maxDepth}</strong>
                  </span>
                )}
              </>
            )}
          </div>
        )}
      </div>

      {/* Tab Right-Click Context Menu */}
      {tabContextMenu && (
        <div
          onMouseDown={(e) => e.stopPropagation()}
          style={{ left: `${tabContextMenu.x}px`, top: `${tabContextMenu.y}px` }}
          className="fixed z-50 w-52 bg-white dark:bg-[#252529] border border-gray-200 dark:border-[#383842] rounded-xl shadow-2xl py-1.5 text-xs text-gray-700 dark:text-gray-200 select-none"
        >
          <div className="px-3 py-1 text-[10px] font-mono text-gray-400 truncate border-b border-gray-100 dark:border-[#32323a] mb-1">
            {tabContextMenu.tab.title}
          </div>

          {!tabContextMenu.tab.isLargeFile && (
            <button
              onClick={() => {
                onDuplicateTab(tabContextMenu.tab.id)
                setTabContextMenu(null)
              }}
              className="w-full px-3 py-1.5 text-left hover:bg-blue-50 dark:hover:bg-blue-500/15 flex items-center space-x-2"
            >
              <Files className="w-3.5 h-3.5 text-blue-500" />
              <span>复制当前标签页</span>
            </button>
          )}

          {tabContextMenu.tab.filePath && (
            <>
              <button
                onClick={() => {
                  onReloadTab(tabContextMenu.tab.id)
                  setTabContextMenu(null)
                }}
                className="w-full px-3 py-1.5 text-left hover:bg-blue-50 dark:hover:bg-blue-500/15 flex items-center space-x-2"
              >
                <RefreshCw className="w-3.5 h-3.5 text-emerald-500" />
                <span>从磁盘重新加载</span>
              </button>

              {isDesktop && (
                <button
                  onClick={() => {
                    onRevealTabInFolder(tabContextMenu.tab.filePath!)
                    setTabContextMenu(null)
                  }}
                  className="w-full px-3 py-1.5 text-left hover:bg-blue-50 dark:hover:bg-blue-500/15 flex items-center space-x-2"
                >
                  <FolderSearch className="w-3.5 h-3.5 text-amber-500" />
                  <span>{isMac ? '在访达 (Finder) 中显示' : '在文件夹中显示'}</span>
                </button>
              )}

              <button
                onClick={() => {
                  onCopyFilePath(tabContextMenu.tab.filePath!)
                  setTabContextMenu(null)
                }}
                className="w-full px-3 py-1.5 text-left hover:bg-blue-50 dark:hover:bg-blue-500/15 flex items-center space-x-2"
              >
                <Copy className="w-3.5 h-3.5 text-gray-500" />
                <span>复制文件路径</span>
              </button>
            </>
          )}

          {tabs.length > 1 && (
            <>
              <div className="my-1 border-t border-gray-100 dark:border-[#32323a]" />
              <button
                onClick={() => {
                  onCloseTab(tabContextMenu.tab.id)
                  setTabContextMenu(null)
                }}
                className="w-full px-3 py-1.5 text-left hover:bg-rose-50 dark:hover:bg-rose-500/15 text-rose-600 dark:text-rose-400"
              >
                关闭当前标签
              </button>
              <button
                onClick={() => {
                  onCloseOtherTabs(tabContextMenu.tab.id)
                  setTabContextMenu(null)
                }}
                className="w-full px-3 py-1.5 text-left hover:bg-blue-50 dark:hover:bg-blue-500/15"
              >
                关闭其他标签
              </button>
              <button
                onClick={() => {
                  onCloseRightTabs(tabContextMenu.tab.id)
                  setTabContextMenu(null)
                }}
                className="w-full px-3 py-1.5 text-left hover:bg-blue-50 dark:hover:bg-blue-500/15"
              >
                关闭右侧标签
              </button>
            </>
          )}
        </div>
      )}
    </header>
  )
}

export const Header = React.memo(HeaderComponent)
