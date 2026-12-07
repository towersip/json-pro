import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  X,
  Copy,
  Check,
  Braces,
  Code,
  ExternalLink,
  Clock,
  KeyRound,
  Palette,
  FilePlus2,
  Loader2,
  AlertCircle,
} from 'lucide-react'
import { NodeCopyMode, VirtualTreeNode } from '../../types'
import { TypeBadge } from '../Common/TypeBadge'
import { analyzePrimitiveValue, toJsAccessorPath } from '../../services/jsonUtils'
import { copyTextToClipboard } from '../../services/fileService'
import { desktopApi } from '../../services/desktopApi'

interface NodeInspectorDrawerProps {
  node: VirtualTreeNode | null
  onClose: () => void
  onLoadNodeJson?: (node: VirtualTreeNode, mode: NodeCopyMode) => Promise<string>
  onOpenInNewTab?: (jsonText: string, title: string) => void
}

const MAX_DISPLAY_CHARS = 250_000

export const NodeInspectorDrawer: React.FC<NodeInspectorDrawerProps> = ({
  node,
  onClose,
  onLoadNodeJson,
  onOpenInNewTab,
}) => {
  const [content, setContent] = useState<string>('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)
  const [showEmbeddedFormatted, setShowEmbeddedFormatted] = useState(true)
  const loadNodeJsonRef = useRef(onLoadNodeJson)
  loadNodeJsonRef.current = onLoadNodeJson

  const isContainer = node ? node.type === 'object' || node.type === 'array' || node.type === 'chunk' : false

  const insights = useMemo(() => {
    if (!node || isContainer) return {}
    if (node.value !== undefined) {
      return analyzePrimitiveValue(node.value)
    }
    if (node.type === 'string' && content) {
      return analyzePrimitiveValue(content)
    }
    return {}
  }, [node, isContainer, content])

  useEffect(() => {
    if (!node) {
      setContent('')
      setError(null)
      return
    }
    setShowEmbeddedFormatted(true)

    if (!isContainer && node.value !== undefined) {
      setLoading(false)
      setError(null)
      setContent(String(node.value))
      return
    }

    if (node.isPlaceholder) {
      setLoading(false)
      setError('分页占位符不包含具体内容，请先展开该分页')
      setContent('')
      return
    }

    const loader = loadNodeJsonRef.current
    if (!loader) {
      setContent(node.rawStringPreview || '')
      return
    }

    let cancelled = false
    setLoading(true)
    setError(null)
    const loadMode: NodeCopyMode = isContainer ? 'formatted' : 'value'
    void loader(node, loadMode)
      .then((text) => {
        if (!cancelled) {
          setContent(text)
          setLoading(false)
        }
      })
      .catch((err: any) => {
        if (!cancelled) {
          setError(err?.message || '无法加载节点完整内容')
          setLoading(false)
        }
      })

    return () => {
      cancelled = true
    }
  }, [node?.id, node?.value, node?.isPlaceholder, node?.rawStringPreview, isContainer])

  if (!node) return null

  const jsPath = toJsAccessorPath(node.path)
  const isTruncatedForDisplay = content.length > MAX_DISPLAY_CHARS
  const displayedText = isTruncatedForDisplay
    ? `${content.slice(0, MAX_DISPLAY_CHARS)}\n\n... (已截断显示，共 ${content.length.toLocaleString()} 字符，点击“复制完整内容”可获取全部)`
    : content

  const doCopy = async (text: string, key: string) => {
    try {
      await copyTextToClipboard(text)
      setCopiedKey(key)
      setTimeout(() => setCopiedKey((curr) => (curr === key ? null : curr)), 1500)
    } catch (err: any) {
      setError(err?.message || '复制失败')
    }
  }

  const openExternal = (url: string) => {
    void desktopApi.openExternal(url)
  }

  return (
    <div className="w-[360px] max-w-[46vw] flex-shrink-0 border-l border-gray-200 dark:border-[#2d2d34] bg-gray-50 dark:bg-[#1c1c20] flex flex-col h-full select-text shadow-xl">
      {/* Header */}
      <div className="flex items-center justify-between px-3 py-2 border-b border-gray-200 dark:border-[#2d2d34] bg-gray-100 dark:bg-[#232328] select-none">
        <div className="flex items-center space-x-2 min-w-0">
          <Braces className="w-3.5 h-3.5 flex-shrink-0" style={{ color: 'var(--accent-primary)' }} />
          <span className="text-xs font-semibold text-gray-900 dark:text-gray-100 truncate">
            节点详情检查器
          </span>
          <TypeBadge type={node.type} count={isContainer ? node.childCount : undefined} />
        </div>
        <button
          onClick={onClose}
          title="关闭检查器 (Esc)"
          className="p-1 text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-black/5 dark:hover:bg-white/10 rounded"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Metadata & Quick Paths */}
      <div className="px-3 py-2.5 border-b border-gray-200 dark:border-[#2a2a30] space-y-2 text-[11px] bg-white/60 dark:bg-[#18181b]/50">
        <div className="flex items-center justify-between gap-2">
          <span className="text-gray-400 dark:text-gray-500 flex-shrink-0">键名:</span>
          <span className="font-mono font-semibold text-blue-700 dark:text-[#9cdcfe] truncate">
            {String(node.key)}
          </span>
        </div>

        <div className="space-y-1">
          <div className="flex items-center justify-between gap-1 bg-gray-100 dark:bg-[#222227] rounded px-2 py-1 border border-gray-200 dark:border-[#303038]">
            <span className="font-mono text-[10px] text-gray-600 dark:text-gray-300 truncate" title={node.path}>
              {node.path}
            </span>
            <button
              onClick={() => void doCopy(node.path, 'path')}
              className="flex-shrink-0 text-[10px] text-gray-500 hover:text-gray-900 dark:hover:text-white flex items-center space-x-0.5"
              title="复制 JSONPath"
            >
              {copiedKey === 'path' ? <Check className="w-3 h-3 text-emerald-500" /> : <Code className="w-3 h-3" />}
              <span>Path</span>
            </button>
          </div>

          <div className="flex items-center justify-between gap-1 bg-gray-100 dark:bg-[#222227] rounded px-2 py-1 border border-gray-200 dark:border-[#303038]">
            <span className="font-mono text-[10px] text-gray-600 dark:text-gray-300 truncate" title={jsPath}>
              {jsPath}
            </span>
            <button
              onClick={() => void doCopy(jsPath, 'jsPath')}
              className="flex-shrink-0 text-[10px] text-gray-500 hover:text-gray-900 dark:hover:text-white flex items-center space-x-0.5"
              title="复制 JS 访问表达式"
            >
              {copiedKey === 'jsPath' ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
              <span>JS</span>
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between text-[10px] text-gray-500 dark:text-gray-400 font-mono pt-0.5">
          <span>
            {node.type === 'string'
              ? `长度: ${(node.stringLength ?? content.length).toLocaleString()} 字符`
              : isContainer
              ? `子元素: ${node.childCountKnown === false ? '按需加载' : node.childCount.toLocaleString()}`
              : `类型: ${node.type}`}
          </span>
          <span>深度: L{node.depth}</span>
        </div>
      </div>

      {/* Smart Insights Section */}
      {(insights.timestampLocal || insights.url || insights.color || insights.jwt || insights.embeddedJson) && (
        <div className="px-3 py-2 border-b border-gray-200 dark:border-[#2a2a30] space-y-2 text-xs bg-indigo-50/40 dark:bg-indigo-950/15">
          {insights.timestampLocal && (
            <div className="flex items-start space-x-2 p-2 rounded-lg bg-white dark:bg-[#222227] border border-gray-200 dark:border-[#32323b]">
              <Clock className="w-3.5 h-3.5 text-sky-500 mt-0.5 flex-shrink-0" />
              <div className="min-w-0 flex-1 space-y-0.5 text-[11px]">
                <div className="font-semibold text-gray-800 dark:text-gray-200">
                  时间识别 ({insights.timestampUnit === 'seconds' ? 'Unix 秒' : insights.timestampUnit === 'milliseconds' ? 'Unix 毫秒' : 'ISO 8601'})
                </div>
                <div className="font-mono text-gray-600 dark:text-gray-300">本地: {insights.timestampLocal}</div>
                <div className="font-mono text-gray-500 dark:text-gray-400">UTC: {insights.timestampUtc}</div>
              </div>
            </div>
          )}

          {insights.color && (
            <div className="flex items-center justify-between p-2 rounded-lg bg-white dark:bg-[#222227] border border-gray-200 dark:border-[#32323b]">
              <div className="flex items-center space-x-2">
                <Palette className="w-3.5 h-3.5 text-rose-500" />
                <span className="text-[11px] font-semibold text-gray-800 dark:text-gray-200">颜色预览</span>
              </div>
              <div className="flex items-center space-x-2">
                <span
                  className="w-5 h-5 rounded border border-black/20 dark:border-white/20 shadow-xs"
                  style={{ backgroundColor: insights.color }}
                />
                <code className="text-[11px] font-mono text-gray-700 dark:text-gray-300">{insights.color}</code>
              </div>
            </div>
          )}

          {insights.url && (
            <div className="flex items-center justify-between p-2 rounded-lg bg-white dark:bg-[#222227] border border-gray-200 dark:border-[#32323b]">
              <span className="text-[11px] font-semibold text-gray-800 dark:text-gray-200 truncate mr-2">
                链接识别
              </span>
              <button
                onClick={() => openExternal(insights.url!)}
                className="flex items-center space-x-1 px-2 py-0.5 rounded text-[11px] font-medium text-white hover:opacity-90 flex-shrink-0"
                style={{ backgroundColor: 'var(--accent-primary)' }}
              >
                <ExternalLink className="w-3 h-3" />
                <span>浏览器打开</span>
              </button>
            </div>
          )}

          {insights.jwt && (
            <div className="p-2 rounded-lg bg-white dark:bg-[#222227] border border-gray-200 dark:border-[#32323b] space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="flex items-center space-x-1.5 text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>JWT Payload 自动解码</span>
                </span>
                {onOpenInNewTab && (
                  <button
                    onClick={() =>
                      onOpenInNewTab(JSON.stringify(insights.jwt, null, 2), `${String(node.key)}_jwt.json`)
                    }
                    className="text-[10px] text-blue-600 dark:text-blue-400 hover:underline flex items-center space-x-0.5"
                  >
                    <FilePlus2 className="w-3 h-3" />
                    <span>新标签打开</span>
                  </button>
                )}
              </div>
              <pre className="text-[10px] font-mono bg-gray-50 dark:bg-[#18181b] p-2 rounded overflow-x-auto max-h-36 text-gray-700 dark:text-gray-300">
                {JSON.stringify(insights.jwt.payload, null, 2)}
              </pre>
            </div>
          )}

          {insights.embeddedJson && (
            <div className="flex items-center justify-between p-2 rounded-lg bg-white dark:bg-[#222227] border border-emerald-200 dark:border-emerald-800/50">
              <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                检测到内嵌 JSON 字符串
              </span>
              <div className="flex items-center space-x-1">
                <button
                  onClick={() => setShowEmbeddedFormatted((v) => !v)}
                  className="px-1.5 py-0.5 rounded text-[10px] border border-gray-300 dark:border-[#3e3e48] text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-white/10"
                >
                  {showEmbeddedFormatted ? '看原串' : '看解析'}
                </button>
                {onOpenInNewTab && (
                  <button
                    onClick={() =>
                      onOpenInNewTab(insights.embeddedJson!, `${String(node.key)}_parsed.json`)
                    }
                    className="flex items-center space-x-1 px-1.5 py-0.5 rounded text-[10px] text-white"
                    style={{ backgroundColor: 'var(--accent-primary)' }}
                  >
                    <FilePlus2 className="w-2.5 h-2.5" />
                    <span>新标签打开</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Value Body */}
      <div className="flex-1 flex flex-col min-h-0">
        <div className="flex items-center justify-between px-3 py-1.5 border-b border-gray-200 dark:border-[#2a2a30] text-[11px] select-none">
          <span className="font-medium text-gray-500 dark:text-gray-400">
            {insights.embeddedJson && showEmbeddedFormatted ? '内嵌 JSON 格式化视图' : '完整值内容'}
          </span>
          <div className="flex items-center space-x-1">
            {isContainer && onOpenInNewTab && content && (
              <button
                onClick={() => onOpenInNewTab(content, `${String(node.key)}.json`)}
                className="px-1.5 py-0.5 rounded text-[10px] text-gray-600 dark:text-gray-300 hover:bg-black/5 dark:hover:bg-white/10 flex items-center space-x-0.5"
                title="作为独立文档在新标签页打开"
              >
                <FilePlus2 className="w-3 h-3" />
                <span>新标签</span>
              </button>
            )}
            <button
              onClick={() =>
                void doCopy(
                  insights.embeddedJson && showEmbeddedFormatted ? insights.embeddedJson : content,
                  'content'
                )
              }
              disabled={loading || !content}
              className="px-2 py-0.5 rounded bg-white dark:bg-[#2a2a30] border border-gray-300 dark:border-[#3e3e48] text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-[#35353d] flex items-center space-x-1 text-[10px] disabled:opacity-40"
            >
              {copiedKey === 'content' ? (
                <>
                  <Check className="w-3 h-3 text-emerald-500" />
                  <span className="text-emerald-600 dark:text-emerald-400">已复制</span>
                </>
              ) : (
                <>
                  <Copy className="w-3 h-3" />
                  <span>复制完整内容</span>
                </>
              )}
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-auto p-3 font-mono text-xs text-gray-800 dark:text-gray-200 custom-scrollbar bg-white dark:bg-[#161619]">
          {loading ? (
            <div className="flex items-center justify-center h-24 text-gray-400 space-x-2">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>正在加载节点内容...</span>
            </div>
          ) : error ? (
            <div className="flex items-start space-x-2 text-rose-600 dark:text-rose-400 text-xs">
              <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          ) : node.type === 'string' && content === '' ? (
            <div className="italic text-gray-400 dark:text-gray-500 select-none">(空字符串 &quot;&quot;)</div>
          ) : (
            <pre className="whitespace-pre-wrap break-all leading-relaxed">
              {insights.embeddedJson && showEmbeddedFormatted ? insights.embeddedJson : displayedText}
            </pre>
          )}
        </div>
      </div>
    </div>
  )
}
