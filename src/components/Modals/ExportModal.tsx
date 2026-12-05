import React, { useEffect, useState } from 'react'
import {
  X,
  Download,
  Copy,
  Check,
  FileJson,
  FileSpreadsheet,
  Minimize2,
  Filter,
  Loader2,
} from 'lucide-react'
import { copyTextToClipboard, saveFile, exportToCsv, minifyJson } from '../../services/fileService'

type ExportFormat = 'formatted' | 'minified' | 'csv' | 'jsonl'
type ExportScope = 'all' | 'filtered'

interface ExportModalProps {
  isOpen: boolean
  onClose: () => void
  rawText: string
  isFiltered?: boolean
  isLargeFile?: boolean
  defaultFileName?: string
  onRequestContent?: (format: ExportFormat, scope: ExportScope) => Promise<string>
  onExportLargeFile?: () => Promise<boolean>
}

export const ExportModal: React.FC<ExportModalProps> = ({
  isOpen,
  onClose,
  rawText,
  isFiltered = false,
  isLargeFile = false,
  defaultFileName = 'data.json',
  onRequestContent,
  onExportLargeFile,
}) => {
  const [exportFormat, setExportFormat] = useState<ExportFormat>('formatted')
  const [exportScope, setExportScope] = useState<ExportScope>('all')
  const [copied, setCopied] = useState(false)
  const [isBusy, setIsBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Reset stale error / scope state whenever opening modal or filter changes
  useEffect(() => {
    if (isOpen) {
      setError(null)
      setExportScope(isFiltered ? 'filtered' : 'all')
    }
  }, [isOpen, isFiltered])

  useEffect(() => {
    if (!isOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [isOpen, onClose])

  if (!isOpen) return null

  const getExportContent = async (): Promise<string> => {
    const safeScope: ExportScope = isFiltered ? exportScope : 'all'
    if (onRequestContent) {
      return onRequestContent(exportFormat, safeScope)
    }

    let targetData: unknown
    try {
      targetData = rawText ? JSON.parse(rawText) : null
    } catch {
      return rawText
    }

    if (exportFormat === 'csv') {
      const arr = Array.isArray(targetData)
        ? targetData
        : targetData && typeof targetData === 'object'
        ? [targetData]
        : []
      return exportToCsv(arr)
    }

    if (exportFormat === 'jsonl') {
      if (Array.isArray(targetData)) {
        return targetData.map((item) => JSON.stringify(item)).join('\n')
      }
      return JSON.stringify(targetData)
    }

    if (exportFormat === 'minified') {
      return minifyJson(JSON.stringify(targetData))
    }

    return JSON.stringify(targetData, null, 2)
  }

  const handleDownload = async () => {
    setIsBusy(true)
    setError(null)
    try {
      if (isLargeFile) {
        if (!onExportLargeFile) throw new Error('当前大文件暂不支持导出')
        const saved = await onExportLargeFile()
        if (saved) onClose()
        return
      }
      const content = await getExportContent()
      const baseName = defaultFileName.replace(/\.[^/.]+$/, '')
      let ext = 'json'
      if (exportFormat === 'csv') ext = 'csv'
      else if (exportFormat === 'jsonl') ext = 'jsonl'

      const res = await saveFile(content, `${baseName}_export.${ext}`)
      if (res.saved) onClose()
    } catch (err: any) {
      setError(err?.message || '导出失败')
    } finally {
      setIsBusy(false)
    }
  }

  const handleCopy = async () => {
    setIsBusy(true)
    setError(null)
    try {
      const content = await getExportContent()
      await copyTextToClipboard(content)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch (err: any) {
      setError(err?.message || '复制失败')
    } finally {
      setIsBusy(false)
    }
  }

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 select-none"
    >
      <div className="w-full max-w-md bg-white dark:bg-[#202024] border border-gray-200 dark:border-[#383840] rounded-2xl shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-200 dark:border-[#2d2d32] bg-gray-50 dark:bg-[#242428]">
          <div className="flex items-center space-x-2">
            <Download className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
            <h3 className="text-sm font-bold text-gray-900 dark:text-white">导出数据 (Export Dataset)</h3>
          </div>
          <button
            onClick={onClose}
            className="p-1 text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-black/5 dark:hover:bg-white/10 rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {error && (
          <div className="mx-5 mt-3 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/50 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}

        <div className="p-5 space-y-4 text-xs">
          {isLargeFile ? (
            <div className="rounded-xl border border-indigo-200 dark:border-indigo-800/50 bg-indigo-50 dark:bg-indigo-950/25 px-4 py-4 space-y-2">
              <div className="font-semibold text-indigo-800 dark:text-indigo-200">大文件安全导出</div>
              <p className="text-indigo-700 dark:text-indigo-300 leading-relaxed">
                当前文件不会被拼接成内存字符串。点击保存后将直接复制原始文件，适合 1GB+ JSON / JSONL。
              </p>
              <p className="text-[11px] text-indigo-500 dark:text-indigo-400">
                格式化、压缩和过滤导出需要完整 AST，已在大文件模式中关闭。
              </p>
            </div>
          ) : (
            <>
              {/* Scope Selector (if filtered) */}
              {isFiltered && (
                <div>
                  <label className="block text-gray-700 dark:text-gray-400 font-medium mb-1.5">导出范围</label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      onClick={() => setExportScope('all')}
                      className={`p-2 rounded-lg border text-center font-medium transition-all ${
                        exportScope === 'all'
                          ? 'bg-blue-600/15 border-blue-500/50 text-blue-700 dark:text-blue-300'
                          : 'bg-gray-50 dark:bg-[#18181b] border-gray-200 dark:border-[#333338] text-gray-600 dark:text-gray-400'
                      }`}
                    >
                      完整文件数据
                    </button>
                    <button
                      onClick={() => setExportScope('filtered')}
                      className={`p-2 rounded-lg border text-center font-medium transition-all flex items-center justify-center space-x-1 ${
                        exportScope === 'filtered'
                          ? 'bg-blue-600/15 border-blue-500/50 text-blue-700 dark:text-blue-300'
                          : 'bg-gray-50 dark:bg-[#18181b] border-gray-200 dark:border-[#333338] text-gray-600 dark:text-gray-400'
                      }`}
                    >
                      <Filter className="w-3.5 h-3.5" />
                      <span>当前过滤结果</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Format Selector */}
              <div>
                <label className="block text-gray-700 dark:text-gray-400 font-medium mb-1.5">导出格式</label>
                <div className="space-y-1.5">
                  {[
                    {
                      id: 'formatted',
                      label: '格式化 JSON (.json)',
                      desc: '2空格缩进，易于阅读与排版',
                      icon: <FileJson className="w-4 h-4 text-blue-500" />,
                    },
                    {
                      id: 'minified',
                      label: '紧凑压缩 JSON (.json)',
                      desc: '单行无空白，减小体积与传输开销',
                      icon: <Minimize2 className="w-4 h-4 text-amber-500" />,
                    },
                    {
                      id: 'csv',
                      label: 'CSV 电子表格 (.csv)',
                      desc: '带 UTF-8 BOM，适合 Excel / Numbers 直接打开',
                      icon: <FileSpreadsheet className="w-4 h-4 text-emerald-500" />,
                    },
                    {
                      id: 'jsonl',
                      label: 'JSON Lines (.jsonl)',
                      desc: '逐行存储，兼容大模型与大数据流',
                      icon: <FileJson className="w-4 h-4 text-purple-500" />,
                    },
                  ].map((fmt) => (
                    <div
                      key={fmt.id}
                      onClick={() => setExportFormat(fmt.id as ExportFormat)}
                      className={`p-2.5 rounded-xl border cursor-pointer flex items-center justify-between transition-all ${
                        exportFormat === fmt.id
                          ? 'bg-blue-600/10 dark:bg-blue-600/15 border-blue-500/50 text-gray-900 dark:text-white'
                          : 'bg-gray-50 dark:bg-[#18181b] border-gray-200 dark:border-[#2e2e34] text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-[#252528]'
                      }`}
                    >
                      <div className="flex items-center space-x-2.5">
                        {fmt.icon}
                        <div>
                          <div className="font-semibold text-xs text-gray-900 dark:text-gray-100">{fmt.label}</div>
                          <div className="text-[11px] text-gray-500 dark:text-gray-400">{fmt.desc}</div>
                        </div>
                      </div>
                      <input
                        type="radio"
                        name="format"
                        checked={exportFormat === fmt.id}
                        onChange={() => setExportFormat(fmt.id as ExportFormat)}
                        className="text-blue-600 focus:ring-0"
                      />
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-end space-x-2 px-5 py-3 border-t border-gray-200 dark:border-[#2d2d32] bg-gray-50 dark:bg-[#242428]">
          {!isLargeFile && (
            <button
              onClick={() => void handleCopy()}
              disabled={isBusy}
              className="flex items-center space-x-1.5 px-3 py-2 rounded-lg bg-white dark:bg-[#2c2c32] hover:bg-gray-100 dark:hover:bg-[#383842] text-gray-700 dark:text-gray-200 text-xs font-medium border border-gray-300 dark:border-[#3e3e48] shadow-xs"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span className="text-emerald-600 dark:text-emerald-400 font-medium">已复制到剪贴板</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-gray-500" />
                  <span>复制内容</span>
                </>
              )}
            </button>
          )}

          <button
            onClick={() => void handleDownload()}
            disabled={isBusy}
            className="flex items-center space-x-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium shadow-md transition-colors"
          >
            {isBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
            <span>{isBusy ? '处理中...' : isLargeFile ? '复制原始文件' : '保存到文件'}</span>
          </button>
        </div>
      </div>
    </div>
  )
}
