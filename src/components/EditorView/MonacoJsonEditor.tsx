import React, { useState, useRef } from 'react'
import Editor from '@monaco-editor/react'
import {
  AlignLeft,
  Minimize2,
  Copy,
  Check,
  AlertCircle,
  Zap
} from 'lucide-react'
import { formatJson, minifyJson } from '../../services/fileService'

interface MonacoJsonEditorProps {
  value: string
  onChange: (val: string) => void
  onFormat: () => void
  readOnly?: boolean
  fileSize?: number
  theme?: 'dark' | 'light'
}

export const MonacoJsonEditor: React.FC<MonacoJsonEditorProps> = ({
  value,
  onChange,
  onFormat,
  readOnly = false,
  fileSize = 0,
  theme = 'dark',
}) => {
  const [copied, setCopied] = useState(false)
  const [forceLoadLargeEditor, setForceLoadLargeEditor] = useState(false)
  const editorRef = useRef<any>(null)

  const isVeryLargeFile = fileSize > 10 * 1024 * 1024 // 10MB threshold

  const handleEditorDidMount = (editor: any) => {
    editorRef.current = editor
  }

  const handleFormat = () => {
    try {
      const formatted = formatJson(value)
      onChange(formatted)
    } catch {
      // Ignored
    }
  }

  const handleMinify = () => {
    try {
      const minified = minifyJson(value)
      onChange(minified)
    } catch {
      // Ignored
    }
  }

  const handleCopyAll = () => {
    navigator.clipboard.writeText(value)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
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
            当前文件体积为 <strong className="text-amber-600 dark:text-amber-300">{(fileSize / 1024 / 1024).toFixed(2)} MB</strong>。Monaco 源码编辑器直接载入超大文件可能导致浏览器内存暴增。
          </p>
          <p className="text-xs text-blue-600 dark:text-blue-400 font-medium">
            💡 推荐使用 <strong>🌲 树形视图</strong> 或 <strong>📊 表格视图</strong>，享有 60fps 虚拟滚动极速体验。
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
            onClick={handleCopyAll}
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
      <div className="flex items-center justify-between px-3 py-1.5 bg-gray-100 dark:bg-[#252528] border-b border-gray-300 dark:border-[#333338] text-xs">
        <div className="flex items-center space-x-2">
          <button
            onClick={handleFormat}
            className="flex items-center space-x-1 px-2.5 py-1 rounded bg-white dark:bg-[#323238] hover:bg-gray-50 dark:hover:bg-[#3e3e46] text-gray-800 dark:text-gray-200 border border-gray-300 dark:border-[#404048] transition-colors shadow-xs"
          >
            <AlignLeft className="w-3.5 h-3.5 text-blue-500 dark:text-blue-400" />
            <span>格式化 (Format)</span>
          </button>

          <button
            onClick={handleMinify}
            className="flex items-center space-x-1 px-2.5 py-1 rounded bg-white dark:bg-[#323238] hover:bg-gray-50 dark:hover:bg-[#3e3e46] text-gray-800 dark:text-gray-200 border border-gray-300 dark:border-[#404048] transition-colors shadow-xs"
          >
            <Minimize2 className="w-3.5 h-3.5 text-amber-500 dark:text-amber-400" />
            <span>压缩 (Minify)</span>
          </button>
        </div>

        <div className="flex items-center space-x-2">
          <button
            onClick={handleCopyAll}
            className="flex items-center space-x-1 px-2.5 py-1 rounded bg-white dark:bg-[#323238] hover:bg-gray-50 dark:hover:bg-[#3e3e46] text-gray-800 dark:text-gray-200 border border-gray-300 dark:border-[#404048] transition-colors shadow-xs"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span className="text-emerald-600 dark:text-emerald-400 font-medium">已复制</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5 text-gray-400" />
                <span>复制全文</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Monaco Editor Canvas */}
      <div className="flex-1 overflow-hidden">
        <Editor
          height="100%"
          defaultLanguage="json"
          theme={theme === 'dark' ? 'vs-dark' : 'vs'}
          value={value}
          onChange={(val) => onChange(val || '')}
          onMount={handleEditorDidMount}
          options={{
            readOnly,
            fontSize: 13,
            fontFamily: '"JetBrains Mono", "Fira Code", "SF Mono", Menlo, monospace',
            minimap: { enabled: true },
            scrollBeyondLastLine: false,
            automaticLayout: true,
            tabSize: 2,
            formatOnPaste: true,
            bracketPairColorization: { enabled: true },
            lineNumbersMinChars: 4,
            wordWrap: 'on',
            folding: true,
          }}
        />
      </div>
    </div>
  )
}
