import React, { useEffect } from 'react'
import {
  X,
  RefreshCw,
  Download,
  CheckCircle2,
  AlertCircle,
  Sparkles,
  ExternalLink,
  RotateCw,
  ArrowRight,
  ShieldCheck,
  SkipForward,
  Calendar,
} from 'lucide-react'
import { desktopApi, UpdateCheckResult, UpdateProgressEvent } from '../../services/desktopApi'
import { formatFileSize } from '../../services/fileService'

export interface UpdatePreferences {
  autoCheckOnStartup: boolean
  skippedVersion: string | null
}

const UPDATE_PREFS_KEY = 'json_pro_update_prefs_v1'

export function loadUpdatePreferences(): UpdatePreferences {
  try {
    const raw = localStorage.getItem(UPDATE_PREFS_KEY)
    if (!raw) return { autoCheckOnStartup: true, skippedVersion: null }
    const parsed = JSON.parse(raw)
    return {
      autoCheckOnStartup: parsed?.autoCheckOnStartup !== false,
      skippedVersion: typeof parsed?.skippedVersion === 'string' ? parsed.skippedVersion : null,
    }
  } catch {
    return { autoCheckOnStartup: true, skippedVersion: null }
  }
}

export function saveUpdatePreferences(prefs: UpdatePreferences): void {
  try {
    localStorage.setItem(UPDATE_PREFS_KEY, JSON.stringify(prefs))
  } catch {
    // Ignore storage quota errors
  }
}

interface UpdateModalProps {
  isOpen: boolean
  isChecking: boolean
  result: UpdateCheckResult | null
  progress: UpdateProgressEvent | null
  autoCheckOnStartup: boolean
  onClose: () => void
  onCheckAgain: () => void
  onInstallUpdate: () => void
  onRelaunch: () => void
  onSkipVersion: (version: string) => void
  onToggleAutoCheck: (enabled: boolean) => void
}

function formatPublishedDate(raw?: string): string | null {
  if (!raw) return null
  const date = new Date(raw)
  if (Number.isNaN(date.getTime())) return raw
  return date.toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export const UpdateModal: React.FC<UpdateModalProps> = ({
  isOpen,
  isChecking,
  result,
  progress,
  autoCheckOnStartup,
  onClose,
  onCheckAgain,
  onInstallUpdate,
  onRelaunch,
  onSkipVersion,
  onToggleAutoCheck,
}) => {
  const isBusy = progress?.phase === 'downloading' || progress?.phase === 'installing'

  useEffect(() => {
    if (!isOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isBusy) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [isOpen, isBusy, onClose])

  if (!isOpen) return null

  const formattedDate = formatPublishedDate(result?.publishedAt)
  const isReadyToRestart = progress?.phase === 'ready'
  const pct = progress?.percent !== undefined ? Math.round(progress.percent) : null

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !isBusy) onClose()
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-md p-4 select-none"
    >
      <div className="w-full max-w-lg bg-white dark:bg-[#1f1f24] border border-gray-200 dark:border-[#363642] rounded-2xl shadow-2xl overflow-hidden flex flex-col font-sans">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-200 dark:border-[#2e2e36] bg-gradient-to-r from-indigo-500/10 via-sky-500/5 to-transparent">
          <div className="flex items-center space-x-2.5">
            <div
              className="w-8 h-8 rounded-xl flex items-center justify-center text-white shadow-sm"
              style={{ backgroundColor: 'var(--accent-primary)' }}
            >
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-gray-900 dark:text-white">
                版本检测与自动更新
              </h3>
              <p className="text-[11px] text-gray-500 dark:text-gray-400">
                更新源：GitHub Releases (towersip/json-pro)
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            disabled={isBusy}
            className="p-1.5 text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-black/5 dark:hover:bg-white/10 rounded-lg transition-colors disabled:opacity-30"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 text-xs">
          {/* Checking State */}
          {isChecking && (
            <div className="py-8 flex flex-col items-center justify-center space-y-3 text-center">
              <RefreshCw className="w-8 h-8 animate-spin" style={{ color: 'var(--accent-primary)' }} />
              <div className="space-y-1">
                <div className="text-sm font-semibold text-gray-900 dark:text-white">
                  正在连接 GitHub 检查最新版本...
                </div>
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  正在校验最新版本清单与数字签名信息
                </p>
              </div>
            </div>
          )}

          {/* Up to Date State */}
          {!isChecking && result?.status === 'up_to_date' && (
            <div className="py-5 flex flex-col items-center justify-center space-y-3 text-center">
              <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center">
                <CheckCircle2 className="w-6 h-6 text-emerald-500" />
              </div>
              <div className="space-y-1">
                <div className="text-sm font-bold text-gray-900 dark:text-white">
                  当前已是最新版本 (v{result.currentVersion})
                </div>
                <p className="text-xs text-gray-500 dark:text-gray-400 max-w-sm">
                  {result.message || '您正在运行 JSON Pro 最新桌面版本。'}
                </p>
              </div>
            </div>
          )}

          {/* Error State */}
          {!isChecking && result?.status === 'error' && (
            <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/60 space-y-2.5">
              <div className="flex items-start space-x-2.5 text-rose-700 dark:text-rose-300">
                <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                <div className="space-y-1 min-w-0">
                  <div className="font-semibold">检查更新失败</div>
                  <p className="text-[11px] leading-relaxed break-words opacity-90">
                    {result.error || '无法获取最新版本信息，请检查网络或代理设置。'}
                  </p>
                </div>
              </div>
              <div className="pt-1 flex items-center space-x-2">
                <button
                  onClick={onCheckAgain}
                  className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-medium text-[11px] flex items-center space-x-1"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>重试检查</span>
                </button>
                <button
                  onClick={() => void desktopApi.openExternal(result.releaseUrl)}
                  className="px-3 py-1.5 rounded-lg bg-white dark:bg-[#2a2a32] border border-gray-300 dark:border-[#3e3e48] text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-[#34343e] text-[11px] flex items-center space-x-1"
                >
                  <ExternalLink className="w-3 h-3" />
                  <span>打开 GitHub Releases</span>
                </button>
              </div>
            </div>
          )}

          {/* Update Available State */}
          {!isChecking && result?.status === 'available' && (
            <div className="space-y-3.5">
              {/* Version Diff Card */}
              <div className="p-3.5 rounded-xl bg-gray-50 dark:bg-[#17171b] border border-gray-200 dark:border-[#2e2e36] flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center space-x-2 font-mono">
                  <span className="px-2 py-0.5 rounded-md bg-gray-200 dark:bg-[#2a2a32] text-gray-700 dark:text-gray-300 text-xs font-semibold">
                    v{result.currentVersion}
                  </span>
                  <ArrowRight className="w-3.5 h-3.5 text-gray-400" />
                  <span
                    className="px-2.5 py-0.5 rounded-md text-white text-xs font-bold shadow-xs"
                    style={{ backgroundColor: 'var(--accent-primary)' }}
                  >
                    v{result.latestVersion}
                  </span>
                </div>

                <div className="flex items-center space-x-2 text-[11px] text-gray-500 dark:text-gray-400">
                  {result.canAutoInstall && (
                    <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 font-medium">
                      <ShieldCheck className="w-3 h-3" />
                      <span>{result.source === 'tauri-updater' ? '已验证签名 · 应用内更新' : '应用内一键更新'}</span>
                    </span>
                  )}
                  {formattedDate && (
                    <span className="inline-flex items-center space-x-1">
                      <Calendar className="w-3 h-3" />
                      <span>{formattedDate}</span>
                    </span>
                  )}
                </div>
              </div>

              {/* Release Notes */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-gray-600 dark:text-gray-400 uppercase tracking-wider">
                    更新日志 (Release Notes)
                  </span>
                  {result.assetName && (
                    <span className="text-[10px] font-mono text-gray-400">
                      {result.assetName}
                      {result.assetSize ? ` (${formatFileSize(result.assetSize)})` : ''}
                    </span>
                  )}
                </div>
                <div className="max-h-48 overflow-y-auto custom-scrollbar p-3 rounded-xl bg-gray-50 dark:bg-[#151519] border border-gray-200 dark:border-[#2b2b34] text-gray-700 dark:text-gray-300 leading-relaxed whitespace-pre-wrap select-text font-sans text-xs">
                  {result.releaseNotes?.trim() || '本次发布包含性能优化与稳定性修复。'}
                </div>
              </div>

              {/* Notice when fallback mode */}
              {!result.canAutoInstall && result.message && (
                <div className="px-3 py-2 rounded-lg bg-amber-500/10 border border-amber-500/25 text-amber-700 dark:text-amber-300 text-[11px] leading-relaxed">
                  {result.message}
                </div>
              )}

              {/* Download / Install Progress */}
              {progress && (
                <div className="p-3 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/25 border border-indigo-200 dark:border-indigo-800/50 space-y-2">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-gray-800 dark:text-gray-200">
                      {progress.phase === 'downloading' && '正在应用内下载更新...'}
                      {progress.phase === 'installing' && (progress.message || '正在校验并原地安装更新...')}
                      {progress.phase === 'ready' && (progress.message || '更新已安装完成，重启应用即可生效')}
                      {progress.phase === 'error' && (progress.message || '下载或安装失败')}
                    </span>
                    <span className="font-mono text-gray-600 dark:text-gray-300">
                      {progress.total
                        ? `${formatFileSize(progress.downloaded)} / ${formatFileSize(progress.total)}`
                        : progress.downloaded > 0
                        ? formatFileSize(progress.downloaded)
                        : ''}
                      {pct !== null ? ` (${pct}%)` : ''}
                    </span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-gray-200 dark:bg-[#272730] overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-200 ${
                        progress.phase === 'error'
                          ? 'bg-rose-500'
                          : progress.phase === 'ready'
                          ? 'bg-emerald-500'
                          : ''
                      }`}
                      style={{
                        width: `${pct !== null ? pct : progress.phase === 'installing' ? 100 : 15}%`,
                        backgroundColor:
                          progress.phase === 'error' || progress.phase === 'ready'
                            ? undefined
                            : 'var(--accent-primary)',
                      }}
                    />
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-gray-50 dark:bg-[#18181c] border-t border-gray-200 dark:border-[#2d2d35] flex flex-wrap items-center justify-between gap-2 text-xs">
          {/* Left: Auto check preference */}
          <label className="flex items-center space-x-2 text-[11px] text-gray-600 dark:text-gray-400 cursor-pointer">
            <input
              type="checkbox"
              checked={autoCheckOnStartup}
              onChange={(e) => onToggleAutoCheck(e.target.checked)}
              className="rounded border-gray-300 dark:border-gray-600 accent-indigo-500"
            />
            <span>启动时自动检测更新</span>
          </label>

          {/* Right: Action Buttons */}
          <div className="flex items-center space-x-2">
            {!isChecking && result?.status === 'available' && !isBusy && !isReadyToRestart && result.latestVersion && (
              <button
                onClick={() => {
                  onSkipVersion(result.latestVersion!)
                  onClose()
                }}
                className="px-2.5 py-1.5 rounded-lg text-gray-500 hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-200 hover:bg-black/5 dark:hover:bg-white/5 flex items-center space-x-1 text-[11px]"
              >
                <SkipForward className="w-3 h-3" />
                <span>跳过此版本</span>
              </button>
            )}

            {!isChecking && result?.status === 'up_to_date' && (
              <>
                <button
                  onClick={() => void desktopApi.openExternal(result.releaseUrl)}
                  className="px-3 py-1.5 rounded-lg bg-white dark:bg-[#26262e] border border-gray-300 dark:border-[#3a3a45] text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-[#32323c] flex items-center space-x-1"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>GitHub Releases</span>
                </button>
                <button
                  onClick={onCheckAgain}
                  style={{ backgroundColor: 'var(--accent-primary)' }}
                  className="px-3.5 py-1.5 rounded-lg text-white font-medium hover:opacity-90 flex items-center space-x-1 shadow-sm"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>重新检查</span>
                </button>
              </>
            )}

            {!isChecking && result?.status === 'available' && (
              <>
                {isReadyToRestart ? (
                  <button
                    onClick={onRelaunch}
                    className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold shadow-sm flex items-center space-x-1.5"
                  >
                    <RotateCw className="w-3.5 h-3.5" />
                    <span>立即重启应用</span>
                  </button>
                ) : result.canAutoInstall ? (
                  <>
                    <button
                      onClick={() => void desktopApi.openExternal(result.releaseUrl)}
                      disabled={isBusy}
                      className="px-3 py-1.5 rounded-lg bg-white dark:bg-[#26262e] border border-gray-300 dark:border-[#3a3a45] text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-[#32323c] disabled:opacity-40 flex items-center space-x-1"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>详情</span>
                    </button>
                    <button
                      onClick={onInstallUpdate}
                      disabled={isBusy}
                      style={{ backgroundColor: 'var(--accent-primary)' }}
                      className="px-4 py-1.5 rounded-lg text-white font-semibold hover:opacity-90 disabled:opacity-50 flex items-center space-x-1.5 shadow-sm"
                    >
                      {isBusy ? (
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Download className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {isBusy
                          ? '正在更新...'
                          : progress?.phase === 'error'
                          ? '重试应用内更新'
                          : '立即应用内更新'}
                      </span>
                    </button>
                  </>
                ) : (
                  <button
                    onClick={() =>
                      void desktopApi.openExternal(result.downloadUrl || result.releaseUrl)
                    }
                    style={{ backgroundColor: 'var(--accent-primary)' }}
                    className="px-4 py-1.5 rounded-lg text-white font-semibold hover:opacity-90 flex items-center space-x-1.5 shadow-sm"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{result.downloadUrl ? '下载安装包' : '前往 GitHub 下载'}</span>
                  </button>
                )}
              </>
            )}

            {!isChecking && (!result || result.status === 'error') && (
              <button
                onClick={onClose}
                className="px-4 py-1.5 rounded-lg bg-gray-200 dark:bg-[#2c2c34] text-gray-800 dark:text-gray-200 font-medium hover:opacity-90"
              >
                关闭
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
