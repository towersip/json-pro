import React, { useState, useRef, useEffect, useMemo, forwardRef, useImperativeHandle } from 'react'
import * as monaco from 'monaco-editor/esm/vs/editor/edcore.main.js'
import 'monaco-editor/esm/vs/language/json/monaco.contribution.js'
import Editor, { loader } from '@monaco-editor/react'
import editorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker'
import jsonWorker from 'monaco-editor/esm/vs/language/json/json.worker?worker'
import {
  AlignLeft,
  Minimize2,
  Copy,
  Check,
  AlertCircle,
  CheckCircle2,
  Zap,
  ArrowDownAZ,
  Wrench,
  WrapText,
  Save,
  RefreshCw,
  Quote,
  FoldVertical,
  UnfoldVertical,
} from 'lucide-react'
import { copyTextToClipboard } from '../../services/fileService'
import {
  escapeJsonText,
  formatJsonOrJsonL,
  minifyJsonOrJsonL,
  parseJsonErrorDetail,
  repairJsonString,
  sortJsonTextKeys,
  stripBom,
  unescapeJsonText,
} from '../../services/jsonUtils'

// Configure offline local Monaco workers (eliminates CDN dependency in desktop & offline networks)
const monacoGlobal = self as typeof self & {
  MonacoEnvironment?: {
    getWorker: (_workerId: string, label: string) => Worker
  }
  __JSON_PRO_MONACO_READY__?: boolean
}

if (!monacoGlobal.__JSON_PRO_MONACO_READY__) {
  monacoGlobal.MonacoEnvironment = {
    getWorker(_workerId: string, label: string) {
      if (label === 'json') {
        return new jsonWorker()
      }
      return new editorWorker()
    },
  }
  loader.config({ monaco })
  monacoGlobal.__JSON_PRO_MONACO_READY__ = true
}

export interface MonacoEditorHandle {
  openFind: () => void
}

interface MonacoJsonEditorProps {
  tabId: string
  value: string
  isJsonL?: boolean
  isDirty?: boolean
  canSaveDirect?: boolean
  cursorTarget?: { line: number; column: number; nonce: number }
  onChange: (val: string) => void
  onApply: () => void
  onSave?: () => void
  onNotify?: (type: 'success' | 'error' | 'info' | 'warning', text: string) => void
  readOnly?: boolean
  fileSize?: number
  theme?: 'dark' | 'light'
}

type IndentOption = '2' | '4' | 'tab'

interface ValidationResult {
  valid: boolean
  line?: number
  column?: number
  message?: string
}

function validateJsonContent(raw: string, isJsonL: boolean): ValidationResult {
  if (raw.length > 25 * 1024 * 1024) {
    return { valid: true }
  }
  const clean = stripBom(raw)
  if (!clean.trim()) {
    return { valid: false, line: 1, column: 1, message: '内容为空' }
  }
  if (isJsonL) {
    const lines = clean.split(/\r?\n/)
    for (let i = 0; i < lines.length; i++) {
      const trimmed = lines[i].trim()
      if (!trimmed) continue
      try {
        JSON.parse(trimmed)
      } catch {
        return {
          valid: false,
          line: i + 1,
          column: 1,
          message: `第 ${i + 1} 行 JSONL 格式错误`,
        }
      }
    }
    return { valid: true }
  }
  try {
    JSON.parse(clean)
    return { valid: true }
  } catch (err) {
    const detail = parseJsonErrorDetail(clean, err)
    return {
      valid: false,
      line: detail.line,
      column: detail.column,
      message: detail.line ? `第 ${detail.line} 行 第 ${detail.column} 列语法错误` : detail.message,
    }
  }
}

export const MonacoJsonEditor = forwardRef<MonacoEditorHandle, MonacoJsonEditorProps>(({
  tabId,
  value,
  isJsonL = false,
  isDirty = false,
  canSaveDirect = false,
  cursorTarget,
  onChange,
  onApply,
  onSave,
  onNotify,
  readOnly = false,
  fileSize = 0,
  theme = 'dark',
}, ref) => {
  const [copied, setCopied] = useState(false)
  const [forceLoadLargeEditor, setForceLoadLargeEditor] = useState(false)
  const [indentMode, setIndentMode] = useState<IndentOption>('2')
  const [wordWrap, setWordWrap] = useState(true)
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc')
  const [validationState, setValidationState] = useState<ValidationResult>(() =>
    value.length <= 512 * 1024 ? validateJsonContent(value, isJsonL) : { valid: true }
  )

  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null)
  const isVeryLargeFile = fileSize > 10 * 1024 * 1024 // 10MB threshold

  useImperativeHandle(
    ref,
    () => ({
      openFind: () => {
        editorRef.current?.focus()
        void editorRef.current?.getAction('actions.find')?.run()
      },
    }),
    []
  )

  // Reset force-load state whenever switching to another tab
  useEffect(() => {
    setForceLoadLargeEditor(false)
  }, [tabId])

  // Syntax validation status indicator (immediate for small docs on mount/switch, debounced while typing)
  useEffect(() => {
    if (value.length > 25 * 1024 * 1024) {
      setValidationState({ valid: true })
      return
    }
    const delay = value.length <= 128 * 1024 ? 120 : 260
    const timer = setTimeout(() => {
      setValidationState(validateJsonContent(value, isJsonL))
    }, delay)

    return () => clearTimeout(timer)
  }, [value, isJsonL])

  const revealPosition = (line: number, column = 1) => {
    const editor = editorRef.current
    if (!editor) return
    editor.revealPositionInCenter({ lineNumber: line, column })
    editor.setPosition({ lineNumber: line, column })
    editor.focus()
  }

  // Respond to external error jump targets (e.g. clicking "前往编辑器定位错误" from Error Banner)
  useEffect(() => {
    if (cursorTarget && editorRef.current) {
      revealPosition(cursorTarget.line, cursorTarget.column)
    }
  }, [cursorTarget])

  const indentValue = useMemo<string | number>(
    () => (indentMode === 'tab' ? '\t' : Number(indentMode)),
    [indentMode]
  )

  const handleEditorDidMount = (editor: monaco.editor.IStandaloneCodeEditor) => {
    editorRef.current = editor
    if (cursorTarget) {
      setTimeout(() => revealPosition(cursorTarget.line, cursorTarget.column), 60)
    }
  }

  const handleFormat = () => {
    const res = formatJsonOrJsonL(value, isJsonL, indentValue)
    if (res.ok) {
      if (res.text !== value) {
        onChange(res.text)
        onNotify?.('success', isJsonL ? '已规范化全部 JSONL 记录' : 'JSON 格式化完成')
      } else {
        onNotify?.('info', '当前内容已是规范格式')
      }
    } else {
      onNotify?.('error', res.error || '格式化失败：请先修正 JSON 语法错误或使用“智能修复”')
    }
  }

  const handleMinify = () => {
    const res = minifyJsonOrJsonL(value, isJsonL)
    if (res.ok) {
      if (res.text !== value) {
        onChange(res.text)
        onNotify?.('success', 'JSON 压缩完成')
      } else {
        onNotify?.('info', '当前内容已是紧凑格式')
      }
    } else {
      onNotify?.('error', res.error || '压缩失败：当前 JSON 存在语法错误')
    }
  }

  const handleSortKeys = () => {
    const res = sortJsonTextKeys(value, isJsonL, sortDirection, indentValue)
    if (res.ok) {
      if (res.text !== value) {
        onChange(res.text)
      }
      const label = sortDirection === 'asc' ? 'A→Z 升序' : 'Z→A 降序'
      setSortDirection((d) => (d === 'asc' ? 'desc' : 'asc'))
      onNotify?.('success', `已递归按键名 ${label} 排序`)
    } else {
      onNotify?.('error', res.error || '排序失败：请先确保 JSON 语法有效')
    }
  }

  const handleRepair = () => {
    const res = repairJsonString(value, indentValue)
    if (res.success && res.repaired !== undefined) {
      if (res.repaired !== value) {
        onChange(res.repaired)
      }
      onNotify?.('success', `智能修复成功（${res.changes.join('、')}）`)
    } else {
      onNotify?.('error', res.error || '自动修复失败，请手动检查语法')
    }
  }

  const handleToggleEscape = () => {
    const unescaped = unescapeJsonText(value)
    if (unescaped.ok) {
      onChange(unescaped.text)
      let isValidJson = false
      try {
        JSON.parse(unescaped.text)
        isValidJson = true
      } catch {
        isValidJson = false
      }
      onNotify?.('success', isValidJson ? '已去转义为标准 JSON' : '已去转义字符串内容')
      return
    }
    const escaped = escapeJsonText(value)
    onChange(escaped)
    onNotify?.('info', '已转义为 JSON 字符串字面量')
  }

  const handleCopyAll = async () => {
    try {
      await copyTextToClipboard(value)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch (err: any) {
      onNotify?.('error', err?.message || '复制失败')
    }
  }

  if (isVeryLargeFile && !forceLoadLargeEditor) {
    return (
      <div className="flex flex-col items-center justify-center h-full bg-gray-50 dark:bg-[#1e1e1e] p-8 text-center select-none space-y-4 transition-colors">
        <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/20 text-amber-500">
          <AlertCircle className="w-12 h-12" />
        </div>
        <div className="max-w-md space-y-2">
          <h3 className="text-base font-bold text-gray-900 dark:text-white">大文件保护机制已生效</h3>
          <p className="text-xs text-gray-600 dark:text-gray-400 leading-relaxed">
            当前文件体积为{' '}
            <strong className="text-amber-600 dark:text-amber-300">
              {(fileSize / 1024 / 1024).toFixed(2)} MB
            </strong>
            。Monaco 源码编辑器直接载入超大文件可能导致内存占用显著升高。
          </p>
          <p className="text-xs text-blue-600 dark:text-blue-400 font-medium">
            💡 推荐使用 <strong>🌲 树形视图</strong> 或 <strong>📊 表格视图</strong>，享有 60fps 虚拟滚动体验。
          </p>
        </div>
        <div className="pt-2 flex items-center space-x-3">
          <button
            onClick={() => setForceLoadLargeEditor(true)}
            className="px-4 py-2 bg-white dark:bg-[#2d2d32] hover:bg-gray-100 dark:hover:bg-[#383840] border border-gray-300 dark:border-[#444450] text-gray-800 dark:text-gray-200 text-xs font-medium rounded-xl transition-colors flex items-center space-x-1.5 shadow-xs"
          >
            <Zap className="w-3.5 h-3.5 text-amber-500" />
            <span>强制在代码编辑器中载入全文</span>
          </button>
          <button
            onClick={() => void handleCopyAll()}
            className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium rounded-xl transition-colors flex items-center space-x-1.5 shadow-sm"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-300" />
                <span>已复制全文</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                <span>复制全文</span>
              </>
            )}
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="flex flex-col h-full bg-white dark:bg-[#1e1e1e] overflow-hidden transition-colors">
      {/* Editor Control Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 bg-gray-100 dark:bg-[#252528] border-b border-gray-300 dark:border-[#333338] text-xs select-none">
        <div className="flex flex-wrap items-center gap-1.5">
          {/* Format + Indent selector */}
          <div className="flex items-center rounded overflow-hidden border border-gray-300 dark:border-[#404048] bg-white dark:bg-[#323238] shadow-xs">
            <button
              onClick={handleFormat}
              disabled={readOnly}
              className="flex items-center space-x-1 px-2 py-1 hover:bg-gray-50 dark:hover:bg-[#3e3e46] text-gray-800 dark:text-gray-200 transition-colors"
              title="格式化 JSON / 规范化 JSONL"
            >
              <AlignLeft className="w-3.5 h-3.5 text-blue-500 dark:text-blue-400" />
              <span>格式化</span>
            </button>
            {!isJsonL && (
              <select
                value={indentMode}
                onChange={(e) => setIndentMode(e.target.value as IndentOption)}
                title="缩进风格"
                className="border-l border-gray-300 dark:border-[#404048] bg-gray-50 dark:bg-[#2a2a30] text-gray-600 dark:text-gray-300 px-1.5 py-1 text-[11px] font-mono focus:outline-none cursor-pointer"
              >
                <option value="2">2空</option>
                <option value="4">4空</option>
                <option value="tab">Tab</option>
              </select>
            )}
          </div>

          <button
            onClick={handleMinify}
            disabled={readOnly}
            className="flex items-center space-x-1 px-2 py-1 rounded bg-white dark:bg-[#323238] hover:bg-gray-50 dark:hover:bg-[#3e3e46] text-gray-800 dark:text-gray-200 border border-gray-300 dark:border-[#404048] transition-colors shadow-xs"
            title="紧凑压缩为单行"
          >
            <Minimize2 className="w-3.5 h-3.5 text-amber-500 dark:text-amber-400" />
            <span>压缩</span>
          </button>

          <button
            onClick={handleSortKeys}
            disabled={readOnly}
            className="flex items-center space-x-1 px-2 py-1 rounded bg-white dark:bg-[#323238] hover:bg-gray-50 dark:hover:bg-[#3e3e46] text-gray-800 dark:text-gray-200 border border-gray-300 dark:border-[#404048] transition-colors shadow-xs"
            title={`递归按键名排序 (${sortDirection === 'asc' ? 'A→Z' : 'Z→A'})`}
          >
            <ArrowDownAZ className="w-3.5 h-3.5 text-indigo-500 dark:text-indigo-400" />
            <span>键排序</span>
          </button>

          {!isJsonL && (
            <>
              <button
                onClick={handleRepair}
                disabled={readOnly}
                className="flex items-center space-x-1 px-2 py-1 rounded bg-white dark:bg-[#323238] hover:bg-gray-50 dark:hover:bg-[#3e3e46] text-gray-800 dark:text-gray-200 border border-gray-300 dark:border-[#404048] transition-colors shadow-xs"
                title="智能修复：移除注释/尾逗号、修复单引号与无引号键名、解包转义 JSON、转换 Python True/False/None"
              >
                <Wrench className="w-3.5 h-3.5 text-emerald-500 dark:text-emerald-400" />
                <span>智能修复</span>
              </button>

              <button
                onClick={handleToggleEscape}
                disabled={readOnly}
                className="flex items-center space-x-1 px-2 py-1 rounded bg-white dark:bg-[#323238] hover:bg-gray-50 dark:hover:bg-[#3e3e46] text-gray-800 dark:text-gray-200 border border-gray-300 dark:border-[#404048] transition-colors shadow-xs"
                title="转义为字符串或去转义还原为 JSON"
              >
                <Quote className="w-3.5 h-3.5 text-purple-500 dark:text-purple-400" />
                <span>转义/还原</span>
              </button>
            </>
          )}

          <div className="w-[1px] h-4 bg-gray-300 dark:bg-[#3e3e46] mx-0.5 hidden sm:block" />

          <button
            onClick={() => setWordWrap((w) => !w)}
            style={{
              backgroundColor: wordWrap ? 'var(--accent-subtle)' : undefined,
              color: wordWrap ? 'var(--accent-primary)' : undefined,
              borderColor: wordWrap ? 'var(--accent-border)' : undefined,
            }}
            className="p-1.5 rounded bg-white dark:bg-[#323238] hover:bg-gray-50 dark:hover:bg-[#3e3e46] text-gray-600 dark:text-gray-300 border border-gray-300 dark:border-[#404048]"
            title={wordWrap ? '关闭自动换行' : '开启自动换行'}
          >
            <WrapText className="w-3.5 h-3.5" />
          </button>

          <button
            onClick={() => editorRef.current?.getAction('editor.foldAll')?.run()}
            className="p-1.5 rounded bg-white dark:bg-[#323238] hover:bg-gray-50 dark:hover:bg-[#3e3e46] text-gray-600 dark:text-gray-300 border border-gray-300 dark:border-[#404048]"
            title="全部折叠代码块"
          >
            <FoldVertical className="w-3.5 h-3.5" />
          </button>

          <button
            onClick={() => editorRef.current?.getAction('editor.unfoldAll')?.run()}
            className="p-1.5 rounded bg-white dark:bg-[#323238] hover:bg-gray-50 dark:hover:bg-[#3e3e46] text-gray-600 dark:text-gray-300 border border-gray-300 dark:border-[#404048]"
            title="全部展开代码块"
          >
            <UnfoldVertical className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Right: Live validation status + Sync/Save + Copy */}
        <div className="flex items-center gap-1.5">
          {validationState.valid ? (
            <span className="flex items-center space-x-1 px-2 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/20 text-emerald-700 dark:text-emerald-400 text-[11px] font-medium">
              <CheckCircle2 className="w-3 h-3" />
              <span>{isJsonL ? 'JSONL 有效' : 'JSON 有效'}</span>
            </span>
          ) : (
            <button
              onClick={() => {
                if (validationState.line) {
                  revealPosition(validationState.line, validationState.column || 1)
                }
              }}
              title="点击跳转到错误位置"
              className="flex items-center space-x-1 px-2 py-0.5 rounded bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-300 text-[11px] font-medium hover:bg-rose-500/20 max-w-[240px]"
            >
              <AlertCircle className="w-3 h-3 flex-shrink-0" />
              <span className="truncate">{validationState.message || '语法错误'}</span>
            </button>
          )}

          {isDirty && (
            <button
              onClick={onApply}
              className="flex items-center space-x-1 px-2 py-1 rounded text-white text-[11px] font-medium shadow-xs hover:opacity-90"
              style={{ backgroundColor: 'var(--accent-primary)' }}
              title="立即重新解析并同步到树形/表格/统计视图"
            >
              <RefreshCw className="w-3 h-3" />
              <span>同步视图</span>
            </button>
          )}

          {onSave && (
            <button
              onClick={onSave}
              className="flex items-center space-x-1 px-2 py-1 rounded bg-white dark:bg-[#323238] hover:bg-gray-50 dark:hover:bg-[#3e3e46] text-gray-800 dark:text-gray-200 border border-gray-300 dark:border-[#404048] shadow-xs"
              title={canSaveDirect ? '保存到原文件 (⌘S)' : '另存为文件 (⌘S)'}
            >
              <Save className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>{canSaveDirect ? '保存' : '另存'}</span>
            </button>
          )}

          <button
            onClick={() => void handleCopyAll()}
            className="flex items-center space-x-1 px-2 py-1 rounded bg-white dark:bg-[#323238] hover:bg-gray-50 dark:hover:bg-[#3e3e46] text-gray-800 dark:text-gray-200 border border-gray-300 dark:border-[#404048] transition-colors shadow-xs"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span className="text-emerald-600 dark:text-emerald-400 font-medium">已复制</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5 text-gray-400" />
                <span>复制</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Monaco Editor Canvas */}
      <div className="flex-1 overflow-hidden">
        <Editor
          key={tabId}
          height="100%"
          language={isJsonL ? 'plaintext' : 'json'}
          theme={theme === 'dark' ? 'vs-dark' : 'vs'}
          value={value}
          onChange={(val) => onChange(val ?? '')}
          onMount={handleEditorDidMount}
          options={{
            readOnly,
            fontSize: 13,
            fontFamily: '"JetBrains Mono", "Fira Code", "SF Mono", Menlo, monospace',
            minimap: { enabled: true },
            scrollBeyondLastLine: false,
            automaticLayout: true,
            tabSize: indentMode === '4' ? 4 : 2,
            insertSpaces: indentMode !== 'tab',
            formatOnPaste: !isJsonL,
            bracketPairColorization: { enabled: true },
            lineNumbersMinChars: 4,
            wordWrap: wordWrap ? 'on' : 'off',
            folding: true,
          }}
        />
      </div>
    </div>
  )
})

MonacoJsonEditor.displayName = 'MonacoJsonEditor'
