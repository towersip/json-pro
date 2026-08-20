import React, { useState, useEffect } from 'react'
import {
  X,
  Sparkles,
  Cpu,
  Layers,
  Zap,
  CheckCircle2,
  ExternalLink,
  ShieldCheck,
  Globe,
  Monitor
} from 'lucide-react'
import { SystemInfo } from '../../../electron/preload'

interface AboutModalProps {
  isOpen: boolean
  onClose: () => void
}

export const AboutModal: React.FC<AboutModalProps> = ({ isOpen, onClose }) => {
  const [sysInfo, setSysInfo] = useState<SystemInfo | null>(null)

  useEffect(() => {
    if (isOpen && window.electronAPI?.getSystemInfo) {
      window.electronAPI.getSystemInfo().then(setSysInfo).catch(() => {})
    }
  }, [isOpen])

  if (!isOpen) return null

  const isMac = sysInfo?.platform === 'darwin' || (!sysInfo && /Mac|Macintosh/i.test(navigator.userAgent))
  const isWindows = sysInfo?.platform === 'win32' || (!sysInfo && /Windows|Win32/i.test(navigator.userAgent))
  const isLinux = sysInfo?.platform === 'linux' || (!sysInfo && /Linux/i.test(navigator.userAgent))
  const platformName = isMac
    ? 'macOS (Universal)'
    : isWindows
    ? 'Windows (x64/ARM)'
    : isLinux
    ? 'Linux (Desktop)'
    : 'Web Browser'

  const archName = sysInfo?.arch === 'arm64' ? 'ARM64 (Apple Silicon)' : sysInfo?.arch === 'x64' ? 'x64 (Intel/AMD)' : 'Universal 64-bit'

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-md p-4 select-none animate-in fade-in duration-150">
      <div className="w-full max-w-md bg-white dark:bg-[#1f1f23] border border-gray-200 dark:border-[#383842] rounded-3xl shadow-2xl overflow-hidden animate-in zoom-in-95 duration-150 flex flex-col font-sans">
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
            <img
              src="/app-icon.png"
              alt="JSON Pro Logo"
              className="relative w-20 h-20 rounded-2xl shadow-xl object-cover border border-white/20 dark:border-white/10"
              onError={(e) => {
                // Fallback to SVG logo if image load fails
                ;(e.target as HTMLImageElement).src = '/logo.svg'
              }}
            />
          </div>

          <h2 className="text-xl font-black text-gray-900 dark:text-white mt-3.5 tracking-tight flex items-center space-x-1.5">
            <span>JSON Pro</span>
            <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-blue-500/15 text-blue-600 dark:text-blue-400 border border-blue-500/30">
              v1.0.0 Pro
            </span>
          </h2>
          <p className="text-xs text-gray-500 dark:text-gray-400 mt-1 font-medium text-center">
            全平台高性能大文件 JSON 查看器与多维结构分析套件
          </p>
        </div>

        {/* Core Specs & Features */}
        <div className="p-5 space-y-4 text-xs">
          {/* Spec Badges */}
          <div className="grid grid-cols-2 gap-2">
            <div className="flex items-center space-x-2 p-2.5 rounded-xl bg-gray-50 dark:bg-[#18181b] border border-gray-200 dark:border-[#2d2d34]">
              <Monitor className="w-4 h-4 text-sky-500 flex-shrink-0" />
              <div>
                <div className="text-[10px] text-gray-400 dark:text-gray-500 font-medium">运行平台</div>
                <div className="text-xs font-semibold text-gray-800 dark:text-gray-200 truncate">{platformName}</div>
              </div>
            </div>

            <div className="flex items-center space-x-2 p-2.5 rounded-xl bg-gray-50 dark:bg-[#18181b] border border-gray-200 dark:border-[#2d2d34]">
              <Zap className="w-4 h-4 text-amber-500 flex-shrink-0" />
              <div>
                <div className="text-[10px] text-gray-400 dark:text-gray-500 font-medium">解析引擎</div>
                <div className="text-xs font-semibold text-gray-800 dark:text-gray-200">Web Worker 多线程</div>
              </div>
            </div>
          </div>

          {/* Feature Bullets */}
          <div className="space-y-2 py-1">
            <div className="flex items-start space-x-2 text-gray-600 dark:text-gray-300">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 mt-0.5 flex-shrink-0" />
              <span><strong>1GB+ 大文件秒级载入</strong>：TanStack Virtualizer 虚拟化 60fps 滚动</span>
            </div>
            <div className="flex items-start space-x-2 text-gray-600 dark:text-gray-300">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 mt-0.5 flex-shrink-0" />
              <span><strong>多维视图分析</strong>：虚拟树形 (Tree)、二维表格 (Table)、源码 (Raw)、统计 (Stats)、比对 (Diff)</span>
            </div>
            <div className="flex items-start space-x-2 text-gray-600 dark:text-gray-300">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 mt-0.5 flex-shrink-0" />
              <span><strong>跨平台全生态支持</strong>：macOS (Apple Silicon/Intel)、Windows、Linux 及 Web</span>
            </div>
          </div>

          {/* System Runtime Footer */}
          <div className="p-2.5 rounded-xl bg-gray-100/70 dark:bg-[#18181b]/70 border border-gray-200 dark:border-[#2b2b32] text-[11px] font-mono text-gray-500 dark:text-gray-400 space-y-1">
            <div className="flex justify-between">
              <span>Runtime</span>
              <span className="text-gray-700 dark:text-gray-300">
                {sysInfo ? `Electron ${sysInfo.electronVersion} · Node ${sysInfo.nodeVersion}` : 'Browser / Web Engine'}
              </span>
            </div>
            <div className="flex justify-between">
              <span>Engine</span>
              <span className="text-gray-700 dark:text-gray-300">
                {sysInfo ? `Chromium ${sysInfo.chromeVersion} · V8 ${sysInfo.v8Version}` : 'Chromium / Web Worker'}
              </span>
            </div>
          </div>
        </div>

        {/* Modal Footer */}
        <div className="px-5 py-3.5 bg-gray-50 dark:bg-[#18181b] border-t border-gray-200 dark:border-[#2d2d34] flex items-center justify-between text-xs">
          <span className="text-[11px] text-gray-400 dark:text-gray-500">
            © 2026 Antigravity. All rights reserved.
          </span>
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
