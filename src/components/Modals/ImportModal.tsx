import React, { useEffect, useState } from 'react'
import { X, ClipboardPaste, Globe, Loader2, Sparkles, AlertCircle, Wrench } from 'lucide-react'
import { readTextFromClipboard } from '../../services/fileService'
import { desktopApi } from '../../services/desktopApi'
import { looksLikeJsonLines, repairJsonString, tryUnwrapEscapedJson } from '../../services/jsonUtils'

interface ImportModalProps {
  isOpen: boolean
  initialMode?: 'paste' | 'url'
  onClose: () => void
  onImportContent: (content: string, title: string, isJsonL?: boolean) => void
}

export const ImportModal: React.FC<ImportModalProps> = ({
  isOpen,
  initialMode = 'paste',
  onClose,
  onImportContent,
}) => {
  const [mode, setMode] = useState<'paste' | 'url'>(initialMode)
  const [pasteText, setPasteText] = useState('')
  const [urlInput, setUrlInput] = useState('')
  const [authHeader, setAuthHeader] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (isOpen) {
      setMode(initialMode)
      setError(null)
    }
  }, [isOpen, initialMode])

  useEffect(() => {
    if (!isOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [isOpen, onClose])

  if (!isOpen) return null

  const handleReadClipboard = async () => {
    setError(null)
    try {
      const text = await readTextFromClipboard()
      if (!text.trim()) {
        setError('剪贴板为空')
        return
      }
      setPasteText(text)
    } catch (err: any) {
      setError(err?.message || '无法读取系统剪贴板，请直接在下方按 Cmd/Ctrl+V 粘贴')
    }
  }

  const handleSubmitPaste = (autoRepair = false) => {
    const trimmed = pasteText.trim()
    if (!trimmed) {
      setError('请先粘贴 JSON 或 JSONL 内容')
      return
    }
    setError(null)

    let finalText = trimmed
    let isJsonL = false

    const unwrapped = tryUnwrapEscapedJson(trimmed)
    if (unwrapped !== null) {
      finalText = unwrapped
    } else if (autoRepair) {
      const res = repairJsonString(trimmed, 2)
      if (res.success && res.repaired) {
        finalText = res.repaired
      } else if (looksLikeJsonLines(trimmed)) {
        isJsonL = true
      } else {
        setError(res.error || '无法自动修复，已尝试解析失败')
        return
      }
    } else if (looksLikeJsonLines(trimmed)) {
      isJsonL = true
    }

    const title = isJsonL ? 'pasted.jsonl' : 'pasted.json'
    onImportContent(finalText, title, isJsonL)
    setPasteText('')
    onClose()
  }

  const handleFetchUrl = async () => {
    const trimmed = urlInput.trim()
    if (!trimmed) {
      setError('请输入有效的 HTTP/HTTPS 地址')
      return
    }
    if (!/^https?:\/\//i.test(trimmed)) {
      setError('仅支持 http:// 或 https:// 协议地址')
      return
    }

    setLoading(true)
    setError(null)
    try {
      let text = ''
      if (desktopApi.isDesktop()) {
        // Use native Rust reqwest client to bypass browser CORS restrictions
        const res = await desktopApi.fetchRemoteUrl(trimmed, authHeader)
        if (!res.success || res.content === undefined) {
          throw new Error(res.error || '请求远程 JSON 失败')
        }
        text = res.content
      } else {
        const headers: Record<string, string> = {
          Accept: 'application/json, application/x-ndjson, text/plain, */*',
        }
        if (authHeader.trim()) {
          headers.Authorization = authHeader.trim()
        }
        const response = await fetch(trimmed, { headers })
        if (!response.ok) {
          throw new Error(`请求失败: HTTP ${response.status} ${response.statusText}`)
        }
        text = await response.text()
      }
      if (!text.trim()) {
        throw new Error('接口返回内容为空')
      }
      const urlObj = new URL(trimmed)
      const segment = urlObj.pathname.split('/').filter(Boolean).pop() || urlObj.hostname
      const isJsonL =
        segment.toLowerCase().endsWith('.jsonl') ||
        segment.toLowerCase().endsWith('.ndjson') ||
        looksLikeJsonLines(text)
      const fileName = /\.(json|jsonl|ndjson)$/i.test(segment)
        ? segment
        : `${segment}.${isJsonL ? 'jsonl' : 'json'}`

      onImportContent(text, fileName, isJsonL)
      onClose()
    } catch (err: any) {
      setError(err?.message || '请求远程 JSON 失败（请检查网络或跨域 CORS 限制）')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 select-none"
    >
      <div className="w-full max-w-lg bg-white dark:bg-[#202024] border border-gray-200 dark:border-[#383840] rounded-2xl shadow-2xl overflow-hidden flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-gray-200 dark:border-[#2d2d32] bg-gray-50 dark:bg-[#242428]">
          <div className="flex items-center space-x-2">
            <button
              onClick={() => {
                setMode('paste')
                setError(null)
              }}
              style={{
                backgroundColor: mode === 'paste' ? 'var(--accent-primary)' : undefined,
                color: mode === 'paste' ? '#ffffff' : undefined,
              }}
              className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                mode === 'paste'
                  ? 'shadow-xs'
                  : 'text-gray-600 dark:text-gray-400 hover:bg-black/5 dark:hover:bg-white/5'
              }`}
            >
              <ClipboardPaste className="w-3.5 h-3.5" />
              <span>粘贴文本导入</span>
            </button>
            <button
              onClick={() => {
                setMode('url')
                setError(null)
              }}
              style={{
                backgroundColor: mode === 'url' ? 'var(--accent-primary)' : undefined,
                color: mode === 'url' ? '#ffffff' : undefined,
              }}
              className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                mode === 'url'
                  ? 'shadow-xs'
                  : 'text-gray-600 dark:text-gray-400 hover:bg-black/5 dark:hover:bg-white/5'
              }`}
            >
              <Globe className="w-3.5 h-3.5" />
              <span>从 URL 加载</span>
            </button>
          </div>

          <button
            onClick={onClose}
            className="p-1 text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-black/5 dark:hover:bg-white/10 rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {error && (
          <div className="mx-5 mt-3 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/50 px-3 py-2 text-xs text-rose-700 dark:text-rose-300 flex items-start space-x-1.5">
            <AlertCircle className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {mode === 'paste' ? (
          <div className="p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-gray-600 dark:text-gray-400">
                支持标准 JSON、JSONL、转义字符串 JSON，以及带注释/尾逗号的宽松 JSON
              </span>
              <button
                onClick={() => void handleReadClipboard()}
                className="flex items-center space-x-1 px-2 py-1 rounded-md bg-gray-100 dark:bg-[#2a2a30] hover:bg-gray-200 dark:hover:bg-[#35353d] text-gray-700 dark:text-gray-200 border border-gray-300 dark:border-[#3e3e48] text-[11px] flex-shrink-0 ml-2"
              >
                <ClipboardPaste className="w-3 h-3" />
                <span>读取剪贴板</span>
              </button>
            </div>
            <textarea
              autoFocus
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                  e.preventDefault()
                  handleSubmitPaste(false)
                }
              }}
              placeholder='在此粘贴 JSON 或 JSONL 内容... (按 ⌘/Ctrl + Enter 快速导入)'
              className="w-full h-52 p-3 rounded-xl font-mono text-xs bg-gray-50 dark:bg-[#161619] text-gray-900 dark:text-gray-100 border border-gray-300 dark:border-[#35353f] focus:outline-none focus:border-accent resize-none custom-scrollbar select-text"
            />
            <div className="flex items-center justify-end space-x-2 pt-1">
              <button
                onClick={() => handleSubmitPaste(true)}
                className="flex items-center space-x-1 px-3 py-2 rounded-lg bg-white dark:bg-[#2c2c32] hover:bg-gray-100 dark:hover:bg-[#383842] text-gray-700 dark:text-gray-200 border border-gray-300 dark:border-[#3e3e48]"
              >
                <Wrench className="w-3.5 h-3.5 text-emerald-500" />
                <span>智能修复并打开</span>
              </button>
              <button
                onClick={() => handleSubmitPaste(false)}
                style={{ backgroundColor: 'var(--accent-primary)' }}
                className="flex items-center space-x-1.5 px-4 py-2 rounded-lg text-white font-medium hover:opacity-90 shadow-sm"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>立即解析</span>
              </button>
            </div>
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void handleFetchUrl()
            }}
            className="p-5 space-y-4 text-xs"
          >
            <div>
              <label className="block text-gray-700 dark:text-gray-300 font-medium mb-1.5">
                远程 JSON / API 地址 (GET)
              </label>
              <input
                autoFocus
                type="url"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="https://api.github.com/repos/945967063/json-pro"
                className="w-full h-9 px-3 rounded-lg font-mono text-xs bg-gray-50 dark:bg-[#161619] text-gray-900 dark:text-gray-100 border border-gray-300 dark:border-[#35353f] focus:outline-none focus:border-accent select-text"
              />
            </div>

            <div>
              <label className="block text-gray-700 dark:text-gray-300 font-medium mb-1.5">
                Authorization 请求头 <span className="text-gray-400 font-normal">(可选)</span>
              </label>
              <input
                type="text"
                value={authHeader}
                onChange={(e) => setAuthHeader(e.target.value)}
                placeholder="Bearer your_token_here"
                className="w-full h-9 px-3 rounded-lg font-mono text-xs bg-gray-50 dark:bg-[#161619] text-gray-900 dark:text-gray-100 border border-gray-300 dark:border-[#35353f] focus:outline-none focus:border-accent select-text"
              />
            </div>

            <div className="flex items-center justify-end space-x-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="px-3 py-2 rounded-lg text-gray-600 dark:text-gray-400 hover:bg-black/5 dark:hover:bg-white/5"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={loading}
                style={{ backgroundColor: 'var(--accent-primary)' }}
                className="flex items-center space-x-1.5 px-4 py-2 rounded-lg text-white font-medium hover:opacity-90 shadow-sm disabled:opacity-50"
              >
                {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Globe className="w-3.5 h-3.5" />}
                <span>{loading ? '请求中...' : '获取并解析'}</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  )
}
