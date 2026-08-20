import React from 'react'
import {
  Layers,
  FileCode,
  HardDrive,
  Cpu,
  Info,
  GitBranch,
  CheckCircle2,
  Sparkles
} from 'lucide-react'
import { TabItem } from '../../types'
import { formatFileSize } from '../../services/fileService'
import { AppLogo } from '../Common/AppLogo'

interface StatusBarProps {
  activeTab?: TabItem
  onOpenAbout: () => void
}

export const StatusBarComponent: React.FC<StatusBarProps> = ({ activeTab, onOpenAbout }) => {
  const isMac = typeof window !== 'undefined' && (
    !!window.electronAPI?.isMac ||
    /Mac|Macintosh|Apple/i.test(navigator.userAgent || '')
  )
  const modKey = isMac ? '⌘' : 'Ctrl+'

  return (
    <footer className="h-6 bg-gray-100 dark:bg-[#141416] border-t border-gray-200 dark:border-[#27272a] px-3 flex items-center justify-between text-[11px] text-gray-500 dark:text-gray-400 select-none font-mono transition-colors z-20">
      {/* Left: Document Metrics */}
      <div className="flex items-center space-x-3 overflow-x-auto no-scrollbar">
        {activeTab ? (
          <>
            <div className="flex items-center space-x-1">
              <span className="w-2 h-2 rounded-full bg-emerald-500 flex-shrink-0 animate-pulse" />
              <span className="font-semibold text-gray-700 dark:text-gray-300 truncate max-w-[140px]">
                {activeTab.title}
              </span>
            </div>

            <div className="hidden sm:flex items-center space-x-1 text-gray-400 dark:text-gray-500">
              <span>编码:</span>
              <span className="text-gray-600 dark:text-gray-300">UTF-8</span>
            </div>

            <div className="flex items-center space-x-1">
              <span className="text-gray-400 dark:text-gray-500">格式:</span>
              <span className="text-gray-600 dark:text-gray-300 uppercase">
                {activeTab.isJsonL ? 'JSONL' : 'JSON'}
              </span>
            </div>

            <div className="flex items-center space-x-1">
              <span className="text-gray-400 dark:text-gray-500">大小:</span>
              <span className="text-gray-600 dark:text-gray-300">
                {formatFileSize(activeTab.fileSize)}
              </span>
            </div>

            {activeTab.stats?.totalNodes !== undefined && activeTab.stats.totalNodes > 0 && (
              <div className="hidden md:flex items-center space-x-1">
                <span className="text-gray-400 dark:text-gray-500">节点:</span>
                <span className="text-gray-600 dark:text-gray-300">
                  {activeTab.stats.totalNodes.toLocaleString()}
                </span>
              </div>
            )}
          </>
        ) : (
          <span className="text-gray-400">未载入文件</span>
        )}
      </div>

      {/* Middle: Quick Shortcuts Guide */}
      <div className="hidden lg:flex items-center space-x-3 text-[10px] text-gray-400 dark:text-gray-500 font-sans">
        <span>{modKey}O 打开</span>
        <span>•</span>
        <span>{modKey}\ 分屏</span>
        <span>•</span>
        <span>{modKey}1~5 视图</span>
      </div>

      {/* Right: Engine status & About App Trigger */}
      <div className="flex items-center space-x-2.5 flex-shrink-0">
        <div className="hidden sm:flex items-center space-x-1 text-[10px] text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-1.5 py-0.5 rounded border border-emerald-500/20">
          <CheckCircle2 className="w-2.5 h-2.5" />
          <span>Worker 60fps 引擎就绪</span>
        </div>

        <button
          onClick={onOpenAbout}
          className="flex items-center space-x-1 hover:text-blue-600 dark:hover:text-blue-400 text-gray-500 dark:text-gray-400 transition-colors"
          title="关于 JSON Pro (About)"
        >
          <AppLogo className="w-3 h-3 rounded-xs" size={12} />
          <span className="font-bold">JSON Pro v1.0.0</span>
        </button>
      </div>
    </footer>
  )
}

export const StatusBar = React.memo(StatusBarComponent)
