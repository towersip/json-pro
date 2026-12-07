import React from 'react'
import { CheckCircle2, Keyboard, RefreshCw, ArrowUpCircle } from 'lucide-react'
import { TabItem } from '../../types'
import { formatFileSize } from '../../services/fileService'
import { desktopApi } from '../../services/desktopApi'
import { AppLogo } from '../Common/AppLogo'

interface StatusBarProps {
  activeTab?: TabItem
  availableUpdateVersion?: string | null
  onToggleJsonLMode?: () => void
  onOpenShortcuts: () => void
  onOpenUpdates: () => void
  onOpenAbout: () => void
}

export const StatusBarComponent: React.FC<StatusBarProps> = ({
  activeTab,
  availableUpdateVersion,
  onToggleJsonLMode,
  onOpenShortcuts,
  onOpenUpdates,
  onOpenAbout,
}) => {
  const isMac = desktopApi.isMac()
  const isDesktop = desktopApi.isDesktop()
  const modKey = isMac ? '⌘' : 'Ctrl+'

  return (
    <footer className="h-6 bg-gray-100 dark:bg-[#141416] border-t border-gray-200 dark:border-[#27272a] px-3 flex items-center justify-between text-[11px] text-gray-500 dark:text-gray-400 select-none font-mono transition-colors z-20">
      {/* Left: Document Metrics */}
      <div className="flex items-center space-x-3 overflow-x-auto no-scrollbar">
        {activeTab ? (
          <>
            <div className="flex items-center space-x-1">
              <span
                className={`w-2 h-2 rounded-full flex-shrink-0 ${
                  activeTab.error
                    ? 'bg-rose-500'
                    : activeTab.isDirty
                    ? 'bg-amber-500'
                    : 'bg-emerald-500'
                }`}
              />
              <span className="font-semibold text-gray-700 dark:text-gray-300 truncate max-w-[160px]">
                {activeTab.title}
              </span>
              {activeTab.isDirty && (
                <span className="text-[10px] text-amber-600 dark:text-amber-400 font-sans">(未保存)</span>
              )}
            </div>

            <div className="hidden sm:flex items-center space-x-1 text-gray-400 dark:text-gray-500">
              <span>编码:</span>
              <span className="text-gray-600 dark:text-gray-300">UTF-8</span>
            </div>

            {onToggleJsonLMode && !activeTab.isLargeFile ? (
              <button
                onClick={onToggleJsonLMode}
                title="点击在标准 JSON 与 JSON Lines (JSONL) 解析模式间切换"
                className="flex items-center space-x-1 hover:text-gray-900 dark:hover:text-white transition-colors"
              >
                <span className="text-gray-400 dark:text-gray-500">格式:</span>
                <span className="text-gray-700 dark:text-gray-200 uppercase font-semibold">
                  {activeTab.isJsonL ? 'JSONL' : 'JSON'}
                </span>
                <RefreshCw className="w-2.5 h-2.5 opacity-60" />
              </button>
            ) : (
              <div className="flex items-center space-x-1">
                <span className="text-gray-400 dark:text-gray-500">格式:</span>
                <span className="text-gray-600 dark:text-gray-300 uppercase">
                  {activeTab.isJsonL ? 'JSONL' : 'JSON'}
                </span>
              </div>
            )}

            <div className="flex items-center space-x-1">
              <span className="text-gray-400 dark:text-gray-500">大小:</span>
              <span className="text-gray-600 dark:text-gray-300">{formatFileSize(activeTab.fileSize)}</span>
            </div>

            {!activeTab.isLargeFile && activeTab.stats?.totalNodes !== undefined && activeTab.stats.totalNodes > 0 && (
              <div className="hidden md:flex items-center space-x-1">
                <span className="text-gray-400 dark:text-gray-500">节点:</span>
                <span className="text-gray-600 dark:text-gray-300">
                  {activeTab.stats.totalNodes.toLocaleString()}
                  {activeTab.stats.isSampled ? '+' : ''}
                </span>
              </div>
            )}
          </>
        ) : (
          <span className="text-gray-400">未载入文件</span>
        )}
      </div>

      {/* Middle: Quick Shortcuts Guide */}
      <div className="hidden lg:flex items-center space-x-2.5 text-[10px] text-gray-400 dark:text-gray-500 font-sans">
        <span>{modKey}O 打开</span>
        <span>•</span>
        <span>{modKey}⇧V 粘贴</span>
        <span>•</span>
        <span>{modKey}F 搜索</span>
        <span>•</span>
        <span>{modKey}S 保存</span>
        <span>•</span>
        <span>{modKey}1~4 视图</span>
      </div>

      {/* Right: Shortcuts, Engine status & About App Trigger */}
      <div className="flex items-center space-x-2.5 flex-shrink-0">
        <button
          onClick={onOpenShortcuts}
          className="flex items-center space-x-1 hover:text-gray-900 dark:hover:text-white text-gray-500 dark:text-gray-400 transition-colors font-sans text-[10px]"
          title={`快捷键指南 (${modKey}/)`}
        >
          <Keyboard className="w-3 h-3" />
          <span className="hidden sm:inline">快捷键</span>
        </button>

        <div className="hidden md:flex items-center space-x-1 text-[10px] text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-1.5 py-0.5 rounded border border-emerald-500/20">
          <CheckCircle2 className="w-2.5 h-2.5" />
          <span>
            {activeTab?.isLargeFile
              ? isDesktop
                ? 'Rust 流式引擎'
                : '磁盘流式引擎'
              : isDesktop
              ? 'Rust + Worker 就绪'
              : 'Worker 引擎就绪'}
          </span>
        </div>

        {isDesktop && (
          <button
            onClick={onOpenUpdates}
            className={`flex items-center space-x-1 transition-colors font-sans text-[10px] ${
              availableUpdateVersion
                ? 'text-emerald-600 dark:text-emerald-400 font-semibold hover:underline'
                : 'text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
            }`}
            title={
              availableUpdateVersion
                ? `发现新版本 v${availableUpdateVersion}，点击更新`
                : '检查 GitHub 最新版本更新'
            }
          >
            <ArrowUpCircle className="w-3 h-3" />
            <span className="hidden sm:inline">
              {availableUpdateVersion ? `新版本 v${availableUpdateVersion}` : '检查更新'}
            </span>
          </button>
        )}

        <button
          onClick={onOpenAbout}
          className="flex items-center space-x-1 hover:text-blue-600 dark:hover:text-blue-400 text-gray-500 dark:text-gray-400 transition-colors"
          title="关于 JSON Pro (About)"
        >
          <AppLogo className="w-3 h-3 rounded-xs" size={12} />
          <span className="font-bold">JSON Pro</span>
        </button>
      </div>
    </footer>
  )
}

export const StatusBar = React.memo(StatusBarComponent)
