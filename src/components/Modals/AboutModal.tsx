import React, { useState, useEffect } from 'react'
import { X, Zap, CheckCircle2, Monitor, RefreshCw, ExternalLink } from 'lucide-react'
import { desktopApi, SystemInfo } from '../../services/desktopApi'
import { AppLogo } from '../Common/AppLogo'

interface AboutModalProps {
  isOpen: boolean
  onClose: () => void
  onCheckUpdates?: () => void
  hasAvailableUpdate?: boolean
  latestVersion?: string
}

export const AboutModal: React.FC<AboutModalProps> = ({
  isOpen,
  onClose,
  onCheckUpdates,
  hasAvailableUpdate = false,
  latestVersion,
}) => {
  const [sysInfo, setSysInfo] = useState<SystemInfo | null>(null)

  useEffect(() => {
    if (isOpen && desktopApi.isDesktop()) {
      desktopApi
        .getSystemInfo()
        .then((info) => {
          if (info) setSysInfo(info)
        })
        .catch(() => {})
    }
  }, [isOpen])

  useEffect(() => {
    if (!isOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [isOpen, onClose])

  if (!isOpen) return null

  const isMac = sysInfo?.platform === 'darwin' || (!sysInfo && desktopApi.isMac())
  const isWindows = sysInfo?.platform === 'win32' || (!sysInfo && desktopApi.isWindows())
  const archLabel = sysInfo?.arch ? ` (${sysInfo.arch})` : ''
  const platformName = isMac
    ? `macOS${archLabel || ' (Apple Silicon / Intel)'}`
    : isWindows
    ? `Windows${archLabel || ' (x64 / ARM64)'}`
    : sysInfo?.platform
    ? `${sysInfo.platform}${archLabel}`
    : 'Web Browser'

  const appVersion = sysInfo?.appVersion || '1.0.0'

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-md p-4 select-none"
    >
      <div className="w-full max-w-md bg-white dark:bg-[#1f1f23] border border-gray-200 dark:border-[#383842] rounded-3xl shadow-2xl overflow-hidden flex flex-col font-sans">
        {/* Top Gradient & Close */}
        <div className="relative pt-7 pb-4 px-6 flex flex-col items-center justify-center border-b border-gray-100 dark:border-[#2a2a30] bg-gradient-to-b from-blue-500/10 via-indigo-500/5 to-transparent">
          <button
            onClick={onClose}
            className="absolute top-4 right-4 p-1.5 text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-black/5 dark:hover:bg-white/10 rounded-full transition-colors"
          >
            <X className="w-4 h-4" />
          </button>

          {/* App Logo */}
          <div className="relative group cursor-default">
            <div className="absolute -inset-1 bg-gradient-to-r from-blue-500 to-indigo-500 rounded-2xl blur-md opacity-40 group-hover:opacity-75 transition duration-300" />
            <AppLogo className="relative w-20 h-20 shadow-xl rounded-2xl" size={80} />
          </div>

          <h2 className="text-xl font-black text-gray-900 dark:text-white mt-3.5 tracking-tight flex items-center space-x-1.5">
            <span>JSON Pro</span>
            <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-blue-500/15 text-blue-600 dark:text-blue-400 border border-blue-500/30">
              v{appVersion} Rust
            </span>
          </h2>
          <p className="text-xs text-gray-500 dark:text-gray-400 mt-1 font-medium text-center">
            基于 Rust + Tauri v2 的跨平台高性能大文件 JSON 查看与分析套件
          </p>
        </div>

        {/* Core Specs & Features */}
        <div className="p-5 space-y-4 text-xs">
          {/* Spec Badges */}
          <div className="grid grid-cols-2 gap-2">
            <div className="flex items-center space-x-2 p-2.5 rounded-xl bg-gray-50 dark:bg-[#18181b] border border-gray-200 dark:border-[#2d2d34]">
              <Monitor className="w-4 h-4 text-sky-500 flex-shrink-0" />
              <div className="min-w-0">
                <div className="text-[10px] text-gray-400 dark:text-gray-500 font-medium">运行平台</div>
                <div className="text-xs font-semibold text-gray-800 dark:text-gray-200 truncate">{platformName}</div>
              </div>
            </div>

            <div className="flex items-center space-x-2 p-2.5 rounded-xl bg-gray-50 dark:bg-[#18181b] border border-gray-200 dark:border-[#2d2d34]">
              <Zap className="w-4 h-4 text-amber-500 flex-shrink-0" />
              <div className="min-w-0">
                <div className="text-[10px] text-gray-400 dark:text-gray-500 font-medium">解析引擎</div>
                <div className="text-xs font-semibold text-gray-800 dark:text-gray-200 truncate">
                  Rust 原生流扫 + Worker
                </div>
              </div>
            </div>
          </div>

          {/* Feature Bullets */}
          <div className="space-y-2 py-1">
            <div className="flex items-start space-x-2 text-gray-600 dark:text-gray-300">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 mt-0.5 flex-shrink-0" />
              <span>
                <strong>Rust 原生 1GB+ 流式引擎</strong>：4MB 磁盘滑窗扫描 + 正则流式检索 + 极低内存占用
              </span>
            </div>
            <div className="flex items-start space-x-2 text-gray-600 dark:text-gray-300">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 mt-0.5 flex-shrink-0" />
              <span>
                <strong>多维深度视图</strong>：虚拟树 + 节点检查器、分页扁平表格、离线 Monaco 编辑器、Schema 代码推导
              </span>
            </div>
            <div className="flex items-start space-x-2 text-gray-600 dark:text-gray-300">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 mt-0.5 flex-shrink-0" />
              <span>
                <strong>GitHub 自动更新</strong>：启动静默检测 GitHub Releases 新版本，支持签名校验与一键升级重启
              </span>
            </div>
          </div>

          {/* System Runtime Footer */}
          <div className="p-2.5 rounded-xl bg-gray-100/70 dark:bg-[#18181b]/70 border border-gray-200 dark:border-[#2b2b32] text-[11px] font-mono text-gray-500 dark:text-gray-400 space-y-1">
            <div className="flex justify-between">
              <span>Runtime</span>
              <span className="text-gray-700 dark:text-gray-300">
                {sysInfo ? sysInfo.runtime : 'Browser / Web Engine'}
              </span>
            </div>
            <div className="flex justify-between">
              <span>Engine</span>
              <span className="text-gray-700 dark:text-gray-300">
                {sysInfo ? sysInfo.engine : 'Web Worker / Browser'}
              </span>
            </div>
          </div>

          {/* Update & GitHub quick actions */}
          <div className="flex items-center justify-between gap-2">
            {onCheckUpdates && (
              <button
                onClick={() => {
                  onClose()
                  onCheckUpdates()
                }}
                className="flex-1 flex items-center justify-center space-x-1.5 px-3 py-2 rounded-xl bg-gray-100 hover:bg-gray-200 dark:bg-[#27272e] dark:hover:bg-[#32323c] text-gray-800 dark:text-gray-200 border border-gray-200 dark:border-[#383844] font-medium transition-colors"
              >
                <RefreshCw className="w-3.5 h-3.5" style={{ color: 'var(--accent-primary)' }} />
                <span>
                  {hasAvailableUpdate && latestVersion ? `更新至 v${latestVersion}` : '检查更新'}
                </span>
              </button>
            )}
            <button
              onClick={() => void desktopApi.openExternal('https://github.com/945967063/json-pro')}
              className="flex-1 flex items-center justify-center space-x-1.5 px-3 py-2 rounded-xl bg-gray-100 hover:bg-gray-200 dark:bg-[#27272e] dark:hover:bg-[#32323c] text-gray-800 dark:text-gray-200 border border-gray-200 dark:border-[#383844] font-medium transition-colors"
            >
              <ExternalLink className="w-3.5 h-3.5 text-gray-500" />
              <span>GitHub 主页</span>
            </button>
          </div>
        </div>

        {/* Modal Footer */}
        <div className="px-5 py-3.5 bg-gray-50 dark:bg-[#18181b] border-t border-gray-200 dark:border-[#2d2d34] flex items-center justify-between text-xs">
          <span className="text-[11px] text-gray-400 dark:text-gray-500">© 2026 lileyi. All rights reserved.</span>
          <button
            onClick={onClose}
            style={{ backgroundColor: 'var(--accent-primary)' }}
            className="px-4 py-1.5 text-white font-medium rounded-xl shadow-sm hover:opacity-90 transition-opacity"
          >
            确定
          </button>
        </div>
      </div>
    </div>
  )
}
