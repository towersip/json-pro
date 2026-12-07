import React, { useEffect, useRef, useState } from 'react'
import {
  Layers,
  Key,
  GitFork,
  Clock,
  PieChart,
  HardDrive,
  CheckCircle2,
  AlertCircle,
  Database,
  Code2,
  Copy,
  Check,
  Download,
  Loader2,
  Flame,
  ArrowUpRight,
  TableProperties,
  Info,
  Filter,
} from 'lucide-react'
import { JsonStats, SchemaLanguage } from '../../types'
import { copyTextToClipboard, formatFileSize, saveFile } from '../../services/fileService'

interface JsonStatsViewProps {
  tabId?: string
  tabTitle?: string
  stats: JsonStats
  parseVersion?: number
  isFiltered?: boolean
  jsonPathQuery?: string
  hasError?: boolean
  rawTextLength?: number
  onJumpToPath?: (path: string) => void
  onGenerateSchema?: (language: SchemaLanguage) => Promise<string>
}

const TYPE_COLORS: Record<string, { bar: string; text: string; bg: string }> = {
  'Object (对象)': { bar: 'bg-blue-500', text: 'text-blue-600 dark:text-blue-400', bg: 'bg-blue-500/10' },
  'Array (数组)': { bar: 'bg-indigo-500', text: 'text-indigo-600 dark:text-indigo-400', bg: 'bg-indigo-500/10' },
  'String (字符串)': { bar: 'bg-amber-500', text: 'text-amber-600 dark:text-amber-400', bg: 'bg-amber-500/10' },
  'Number (数值)': { bar: 'bg-emerald-500', text: 'text-emerald-600 dark:text-emerald-400', bg: 'bg-emerald-500/10' },
  'Boolean (布尔)': { bar: 'bg-sky-500', text: 'text-sky-600 dark:text-sky-400', bg: 'bg-sky-500/10' },
  'Null (空值)': { bar: 'bg-purple-500', text: 'text-purple-600 dark:text-purple-400', bg: 'bg-purple-500/10' },
}

const SCHEMA_TABS: { id: SchemaLanguage; label: string; ext: string }[] = [
  { id: 'typescript', label: 'TypeScript Interface', ext: 'd.ts' },
  { id: 'json-schema', label: 'JSON Schema (Draft-07)', ext: 'schema.json' },
  { id: 'go', label: 'Go Struct', ext: 'go' },
]

export const JsonStatsView: React.FC<JsonStatsViewProps> = ({
  tabId,
  tabTitle = 'model',
  stats,
  parseVersion = 0,
  isFiltered = false,
  jsonPathQuery = '',
  hasError = false,
  rawTextLength = 0,
  onJumpToPath,
  onGenerateSchema,
}) => {
  const [schemaLang, setSchemaLang] = useState<SchemaLanguage>('typescript')
  const [schemaCode, setSchemaCode] = useState<string>('')
  const [schemaLoading, setSchemaLoading] = useState(false)
  const [schemaError, setSchemaError] = useState<string | null>(null)
  const [copiedSchema, setCopiedSchema] = useState(false)
  const generateSchemaRef = useRef(onGenerateSchema)
  generateSchemaRef.current = onGenerateSchema

  const totalTypeItems = Object.values(stats.typeDistribution).reduce((a, b) => a + b, 0) || 1

  useEffect(() => {
    const generator = generateSchemaRef.current
    if (!generator) return
    if (hasError) {
      setSchemaCode('')
      setSchemaError('当前文档存在语法错误，请先在代码视图修正或点击上方「智能修复 JSON」')
      setSchemaLoading(false)
      return
    }
    let cancelled = false
    setSchemaLoading(true)
    setSchemaError(null)
    void generator(schemaLang)
      .then((code) => {
        if (!cancelled) {
          setSchemaCode(code)
          setSchemaLoading(false)
        }
      })
      .catch((err: any) => {
        if (!cancelled) {
          setSchemaError(err?.message || '生成类型定义失败')
          setSchemaLoading(false)
        }
      })
    return () => {
      cancelled = true
    }
  }, [tabId, parseVersion, isFiltered, jsonPathQuery, hasError, schemaLang])

  const handleCopySchema = async () => {
    if (!schemaCode) return
    await copyTextToClipboard(schemaCode)
    setCopiedSchema(true)
    setTimeout(() => setCopiedSchema(false), 1500)
  }

  const handleDownloadSchema = async () => {
    if (!schemaCode) return
    const meta = SCHEMA_TABS.find((t) => t.id === schemaLang)
    const base = tabTitle.replace(/\.[^/.]+$/, '') || 'model'
    await saveFile(schemaCode, `${base}.${meta?.ext || 'txt'}`)
  }

  return (
    <div className="flex-1 overflow-auto bg-white dark:bg-[#18181b] p-6 text-gray-800 dark:text-gray-200 custom-scrollbar select-text transition-colors h-full">
      <div className="max-w-5xl mx-auto space-y-6 pb-8">
        {/* Header Title */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-200 dark:border-[#2d2d32] pb-4">
          <div>
            <h2 className="text-lg font-bold flex items-center space-x-2 text-gray-900 dark:text-white">
              <Database className="w-5 h-5 text-blue-500 dark:text-blue-400" />
              <span>数据特征、结构剖析与类型推导</span>
            </h2>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
              评估文件体量、独立键分布、字段完整度、结构热点，并一键生成 TypeScript / JSON Schema / Go 类型定义
            </p>
          </div>
          <div className="flex items-center space-x-2">
            {stats.isSampled && (
              <div
                title="超大文档为保证毫秒级响应，统计与类型推导基于前 80,000 个节点抽样计算"
                className="flex items-center space-x-1 text-[11px] bg-amber-500/10 text-amber-700 dark:text-amber-300 px-2.5 py-1 rounded-lg border border-amber-500/25"
              >
                <Info className="w-3.5 h-3.5" />
                <span>已启用高速抽样统计</span>
              </div>
            )}
            {hasError ? (
              <div className="flex items-center space-x-2 text-xs font-mono bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-300 px-3 py-1.5 rounded-lg border border-rose-200 dark:border-rose-800/50">
                <AlertCircle className="w-4 h-4 text-rose-500" />
                <span>语法错误</span>
              </div>
            ) : (
              <div className="flex items-center space-x-2 text-xs font-mono bg-gray-100 dark:bg-[#202024] px-3 py-1.5 rounded-lg border border-gray-200 dark:border-[#333338]">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <span>解析正常</span>
              </div>
            )}
          </div>
        </div>

        {/* 5 Core Metric Cards */}
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          <div className="bg-gray-50 dark:bg-[#202024] border border-gray-200 dark:border-[#2d2d32] rounded-xl p-4 flex flex-col justify-between shadow-xs">
            <div className="flex items-center justify-between text-gray-500 dark:text-gray-400 text-xs">
              <span>文件大小</span>
              <HardDrive className="w-4 h-4 text-sky-500 dark:text-sky-400" />
            </div>
            <div className="text-xl font-bold text-gray-900 dark:text-white mt-2 font-mono">
              {formatFileSize(stats.fileSize || rawTextLength)}
            </div>
            <div className="text-[11px] text-gray-400 dark:text-gray-500 mt-1 font-mono">
              {(stats.fileSize || rawTextLength).toLocaleString()} 字节
            </div>
          </div>

          <div className="bg-gray-50 dark:bg-[#202024] border border-gray-200 dark:border-[#2d2d32] rounded-xl p-4 flex flex-col justify-between shadow-xs">
            <div className="flex items-center justify-between text-gray-500 dark:text-gray-400 text-xs">
              <span>节点总数</span>
              <Layers className="w-4 h-4 text-blue-500 dark:text-blue-400" />
            </div>
            <div className="text-xl font-bold text-gray-900 dark:text-white mt-2 font-mono">
              {stats.totalNodes.toLocaleString()}
              {stats.isSampled ? '+' : ''}
            </div>
            <div className="text-[11px] text-gray-400 dark:text-gray-500 mt-1">
              {stats.isSampled ? '抽样估算 AST 节点' : '完整 AST 树形节点'}
            </div>
          </div>

          <div className="bg-gray-50 dark:bg-[#202024] border border-gray-200 dark:border-[#2d2d32] rounded-xl p-4 flex flex-col justify-between shadow-xs">
            <div className="flex items-center justify-between text-gray-500 dark:text-gray-400 text-xs">
              <span>独立键名 (Unique)</span>
              <Key className="w-4 h-4 text-amber-500 dark:text-amber-400" />
            </div>
            <div className="text-xl font-bold text-gray-900 dark:text-white mt-2 font-mono">
              {(stats.uniqueKeys ?? stats.totalKeys).toLocaleString()}
            </div>
            <div className="text-[11px] text-gray-400 dark:text-gray-500 mt-1 font-mono">
              总键出现 {stats.totalKeys.toLocaleString()} 次
            </div>
          </div>

          <div className="bg-gray-50 dark:bg-[#202024] border border-gray-200 dark:border-[#2d2d32] rounded-xl p-4 flex flex-col justify-between shadow-xs">
            <div className="flex items-center justify-between text-gray-500 dark:text-gray-400 text-xs">
              <span>最大嵌套深度</span>
              <GitFork className="w-4 h-4 text-indigo-500 dark:text-indigo-400" />
            </div>
            <div className="text-xl font-bold text-gray-900 dark:text-white mt-2 font-mono">
              {stats.maxDepth} 层
            </div>
            {stats.deepestPath && stats.deepestPath !== '$' && onJumpToPath ? (
              <button
                onClick={() => onJumpToPath(stats.deepestPath!)}
                title={`点击在树形视图定位 ${stats.deepestPath}`}
                className="text-left text-[11px] text-blue-600 dark:text-blue-400 hover:underline mt-1 truncate font-mono"
              >
                定位最深节点 →
              </button>
            ) : (
              <div className="text-[11px] text-gray-400 dark:text-gray-500 mt-1">对象/数组层级</div>
            )}
          </div>

          <div className="bg-gray-50 dark:bg-[#202024] border border-gray-200 dark:border-[#2d2d32] rounded-xl p-4 flex flex-col justify-between shadow-xs">
            <div className="flex items-center justify-between text-gray-500 dark:text-gray-400 text-xs">
              <span>解析耗时</span>
              <Clock className="w-4 h-4 text-emerald-500 dark:text-emerald-400" />
            </div>
            <div className="text-xl font-bold text-emerald-600 dark:text-emerald-400 mt-2 font-mono">
              {stats.parseTimeMs} ms
            </div>
            <div className="text-[11px] text-gray-400 dark:text-gray-500 mt-1">Web Worker 异步处理</div>
          </div>
        </div>

        {/* Data Types Distribution Breakdown */}
        <div className="bg-gray-50 dark:bg-[#202024] border border-gray-200 dark:border-[#2d2d32] rounded-xl p-5 space-y-4 shadow-xs">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold flex items-center space-x-2 text-gray-900 dark:text-white">
              <PieChart className="w-4 h-4 text-indigo-500 dark:text-indigo-400" />
              <span>数据类型分布明细 (Type Breakdown)</span>
            </h3>
            <span className="text-xs text-gray-500 dark:text-gray-400 font-mono">
              已统计项数: {totalTypeItems.toLocaleString()}
            </span>
          </div>

          {/* Segmented Progress Bar */}
          <div className="h-3 w-full rounded-full bg-gray-200 dark:bg-[#18181b] overflow-hidden flex shadow-inner">
            {Object.entries(stats.typeDistribution).map(([typeName, count]) => {
              if (count === 0) return null
              const pct = (count / totalTypeItems) * 100
              const color = TYPE_COLORS[typeName]?.bar || 'bg-gray-400'
              return (
                <div
                  key={typeName}
                  style={{ width: `${pct}%` }}
                  title={`${typeName}: ${count} (${pct.toFixed(1)}%)`}
                  className={`h-full ${color} transition-all duration-500`}
                />
              )
            })}
          </div>

          {/* Type Distribution Grid Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2 pt-1">
            {Object.entries(stats.typeDistribution).map(([typeName, count]) => {
              const pct = ((count / totalTypeItems) * 100).toFixed(1)
              const colorInfo = TYPE_COLORS[typeName] || {
                text: 'text-gray-500',
                bg: 'bg-gray-100 dark:bg-gray-500/10',
              }
              return (
                <div
                  key={typeName}
                  className={`p-3 rounded-lg border border-gray-200 dark:border-[#2e2e34] ${colorInfo.bg} flex flex-col justify-between`}
                >
                  <span className={`text-xs font-medium ${colorInfo.text}`}>{typeName}</span>
                  <div className="mt-2">
                    <div className="text-lg font-bold font-mono text-gray-900 dark:text-white">
                      {count.toLocaleString()}
                    </div>
                    <div className="text-[11px] text-gray-500 dark:text-gray-400 font-mono mt-0.5">{pct}%</div>
                  </div>
                </div>
              )
            })}
          </div>
        </div>

        {/* Top-Level Keys & Hotspots */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {stats.topLevelKeys && stats.topLevelKeys.length > 0 && (
            <div className="bg-gray-50 dark:bg-[#202024] border border-gray-200 dark:border-[#2d2d32] rounded-xl p-5 shadow-xs">
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-3 flex items-center justify-between">
                <span className="flex items-center space-x-2">
                  <Key className="w-4 h-4 text-amber-500 dark:text-amber-400" />
                  <span>顶层字段概览 ({stats.topLevelKeys.length} 个)</span>
                </span>
                {onJumpToPath && (
                  <span className="text-[10px] text-gray-400 font-normal">点击跳转树形节点</span>
                )}
              </h3>
              <div className="flex flex-wrap gap-2">
                {stats.topLevelKeys.map((keyName, i) => {
                  const keyPath = /^[A-Za-z_$][\w$]*$/.test(keyName)
                    ? `$.${keyName}`
                    : `$[${JSON.stringify(keyName)}]`
                  return (
                    <button
                      key={i}
                      onClick={() => onJumpToPath?.(keyPath)}
                      className="px-2.5 py-1 rounded-md bg-white dark:bg-[#18181b] hover:border-blue-500/60 border border-gray-200 dark:border-[#333338] text-xs font-mono text-blue-700 dark:text-[#9cdcfe] shadow-2xs transition-colors flex items-center space-x-1"
                    >
                      <span>{keyName}</span>
                      {onJumpToPath && <ArrowUpRight className="w-3 h-3 opacity-50" />}
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          {stats.hotspots && stats.hotspots.length > 0 && (
            <div className="bg-gray-50 dark:bg-[#202024] border border-gray-200 dark:border-[#2d2d32] rounded-xl p-5 shadow-xs">
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-3 flex items-center space-x-2">
                <Flame className="w-4 h-4 text-rose-500" />
                <span>结构热点路径 (Hotspots)</span>
              </h3>
              <div className="space-y-1.5">
                {stats.hotspots.map((spot, idx) => (
                  <button
                    key={`${spot.path}-${idx}`}
                    onClick={() => onJumpToPath?.(spot.path)}
                    className="w-full flex items-center justify-between px-3 py-2 rounded-lg bg-white dark:bg-[#18181b] hover:bg-blue-50/50 dark:hover:bg-[#26262c] border border-gray-200 dark:border-[#303038] text-xs transition-colors"
                  >
                    <span className="font-mono text-gray-800 dark:text-gray-200 truncate mr-3" title={spot.path}>
                      {spot.path}
                    </span>
                    <span className="flex items-center space-x-1.5 flex-shrink-0">
                      <span
                        className={`text-[10px] px-1.5 py-0.5 rounded font-mono ${
                          spot.type === 'array'
                            ? 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300'
                            : spot.type === 'depth'
                            ? 'bg-rose-500/15 text-rose-600 dark:text-rose-300'
                            : 'bg-blue-500/15 text-blue-600 dark:text-blue-300'
                        }`}
                      >
                        {spot.label}
                      </span>
                      <ArrowUpRight className="w-3 h-3 text-gray-400" />
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Field Schema Profile Table */}
        {stats.fieldProfiles && stats.fieldProfiles.length > 0 && (
          <div className="bg-gray-50 dark:bg-[#202024] border border-gray-200 dark:border-[#2d2d32] rounded-xl p-5 shadow-xs space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white flex items-center space-x-2">
                <TableProperties className="w-4 h-4 text-emerald-500" />
                <span>字段画像与完整度分析 (Field Profile)</span>
              </h3>
              <span className="text-[11px] text-gray-500 dark:text-gray-400 font-mono">
                分析样本: {stats.fieldProfiles[0]?.totalCount.toLocaleString()} 条记录 · {stats.fieldProfiles.length} 个字段
              </span>
            </div>

            <div className="overflow-x-auto rounded-lg border border-gray-200 dark:border-[#303038] bg-white dark:bg-[#18181b]">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-gray-100 dark:bg-[#232328] text-gray-600 dark:text-gray-400 border-b border-gray-200 dark:border-[#303038]">
                    <th className="py-2 px-3 font-semibold">字段名</th>
                    <th className="py-2 px-3 font-semibold">推断类型</th>
                    <th className="py-2 px-3 font-semibold w-40">字段出现率</th>
                    <th className="py-2 px-3 font-semibold">示例值</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-[#26262c] font-mono">
                  {stats.fieldProfiles.map((fp) => (
                    <tr key={fp.name} className="hover:bg-gray-50 dark:hover:bg-[#1f1f24]">
                      <td className="py-2 px-3 font-semibold text-blue-700 dark:text-[#9cdcfe]">{fp.name}</td>
                      <td className="py-2 px-3">
                        <div className="flex flex-wrap gap-1">
                          {fp.types.map((t) => (
                            <span
                              key={t}
                              className="px-1.5 py-0.5 rounded text-[10px] bg-gray-100 dark:bg-[#2a2a32] text-gray-700 dark:text-gray-300 border border-gray-200 dark:border-[#383842]"
                            >
                              {t}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="py-2 px-3">
                        <div className="flex items-center space-x-2">
                          <div className="flex-1 h-1.5 rounded-full bg-gray-200 dark:bg-[#2a2a32] overflow-hidden">
                            <div
                              style={{ width: `${fp.presenceRate}%` }}
                              className={`h-full rounded-full ${
                                fp.presenceRate === 100
                                  ? 'bg-emerald-500'
                                  : fp.presenceRate >= 70
                                  ? 'bg-amber-500'
                                  : 'bg-rose-500'
                              }`}
                            />
                          </div>
                          <span className="text-[11px] text-gray-600 dark:text-gray-400 w-9 text-right">
                            {fp.presenceRate}%
                          </span>
                        </div>
                      </td>
                      <td className="py-2 px-3 text-gray-600 dark:text-gray-400 max-w-xs truncate" title={fp.sampleValue}>
                        {fp.sampleValue}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Code / Schema Generator */}
        {onGenerateSchema && (
          <div className="bg-gray-50 dark:bg-[#202024] border border-gray-200 dark:border-[#2d2d32] rounded-xl p-5 shadow-xs space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center space-x-2">
                <Code2 className="w-4 h-4" style={{ color: 'var(--accent-primary)' }} />
                <h3 className="text-sm font-semibold text-gray-900 dark:text-white">
                  智能类型与 Schema 自动生成
                </h3>
                {isFiltered && jsonPathQuery && (
                  <span
                    title={`基于当前 JSONPath 过滤结果 (${jsonPathQuery}) 推导`}
                    className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-md text-[10px] font-mono border"
                    style={{
                      backgroundColor: 'var(--accent-subtle)',
                      color: 'var(--accent-primary)',
                      borderColor: 'var(--accent-border)',
                    }}
                  >
                    <Filter className="w-2.5 h-2.5" />
                    <span>基于过滤结果</span>
                  </span>
                )}
              </div>

              <div className="flex items-center space-x-2">
                <div className="flex items-center bg-gray-200/70 dark:bg-[#18181b] p-0.5 rounded-lg border border-gray-300 dark:border-[#33333a]">
                  {SCHEMA_TABS.map((t) => (
                    <button
                      key={t.id}
                      onClick={() => setSchemaLang(t.id)}
                      style={{
                        backgroundColor: schemaLang === t.id ? 'var(--accent-primary)' : undefined,
                        color: schemaLang === t.id ? '#ffffff' : undefined,
                      }}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                        schemaLang === t.id
                          ? 'shadow-xs'
                          : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>

                <button
                  onClick={() => void handleCopySchema()}
                  disabled={schemaLoading || !schemaCode}
                  className="flex items-center space-x-1 px-2.5 py-1 rounded-lg bg-white dark:bg-[#2a2a30] hover:bg-gray-100 dark:hover:bg-[#35353d] text-xs text-gray-700 dark:text-gray-200 border border-gray-300 dark:border-[#3e3e48] disabled:opacity-40"
                >
                  {copiedSchema ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-500" />
                      <span className="text-emerald-600 dark:text-emerald-400">已复制</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5 text-gray-500" />
                      <span>复制</span>
                    </>
                  )}
                </button>

                <button
                  onClick={() => void handleDownloadSchema()}
                  disabled={schemaLoading || !schemaCode}
                  className="flex items-center space-x-1 px-2.5 py-1 rounded-lg bg-white dark:bg-[#2a2a30] hover:bg-gray-100 dark:hover:bg-[#35353d] text-xs text-gray-700 dark:text-gray-200 border border-gray-300 dark:border-[#3e3e48] disabled:opacity-40"
                >
                  <Download className="w-3.5 h-3.5 text-emerald-500" />
                  <span>导出</span>
                </button>
              </div>
            </div>

            <div className="rounded-xl border border-gray-200 dark:border-[#303038] bg-white dark:bg-[#141417] overflow-hidden">
              {schemaLoading ? (
                <div className="flex items-center justify-center py-10 text-xs text-gray-400 space-x-2">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>正在 Worker 线程中推导结构定义...</span>
                </div>
              ) : schemaError ? (
                <div className="p-4 text-xs text-rose-500">{schemaError}</div>
              ) : (
                <pre className="p-4 text-xs font-mono text-gray-800 dark:text-gray-200 overflow-auto max-h-96 custom-scrollbar leading-relaxed">
                  {schemaCode}
                </pre>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
