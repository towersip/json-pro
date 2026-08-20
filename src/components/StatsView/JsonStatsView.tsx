import React from 'react'
import {
  FileText,
  Layers,
  Key,
  GitFork,
  Clock,
  PieChart,
  HardDrive,
  CheckCircle2,
  Database
} from 'lucide-react'
import { JsonStats } from '../../types'
import { formatFileSize } from '../../services/fileService'

interface JsonStatsViewProps {
  stats: JsonStats
  rawTextLength?: number
}

const TYPE_COLORS: Record<string, { bar: string; text: string; bg: string }> = {
  'Object (对象)': { bar: 'bg-blue-500', text: 'text-blue-600 dark:text-blue-400', bg: 'bg-blue-500/10' },
  'Array (数组)': { bar: 'bg-indigo-500', text: 'text-indigo-600 dark:text-indigo-400', bg: 'bg-indigo-500/10' },
  'String (字符串)': { bar: 'bg-amber-500', text: 'text-amber-600 dark:text-amber-400', bg: 'bg-amber-500/10' },
  'Number (数值)': { bar: 'bg-emerald-500', text: 'text-emerald-600 dark:text-emerald-400', bg: 'bg-emerald-500/10' },
  'Boolean (布尔)': { bar: 'bg-sky-500', text: 'text-sky-600 dark:text-sky-400', bg: 'bg-sky-500/10' },
  'Null (空值)': { bar: 'bg-purple-500', text: 'text-purple-600 dark:text-purple-400', bg: 'bg-purple-500/10' },
}

export const JsonStatsView: React.FC<JsonStatsViewProps> = ({ stats, rawTextLength = 0 }) => {
  const totalTypeItems = Object.values(stats.typeDistribution).reduce((a, b) => a + b, 0) || 1

  return (
    <div className="flex-1 overflow-auto bg-white dark:bg-[#18181b] p-6 text-gray-800 dark:text-gray-200 custom-scrollbar select-text transition-colors">
      <div className="max-w-5xl mx-auto space-y-6">
        {/* Header Title */}
        <div className="flex items-center justify-between border-b border-gray-200 dark:border-[#2d2d32] pb-4">
          <div>
            <h2 className="text-lg font-bold flex items-center space-x-2 text-gray-900 dark:text-white">
              <Database className="w-5 h-5 text-blue-500 dark:text-blue-400" />
              <span>数据特征与结构指标分析</span>
            </h2>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
              实时评估 JSON 内存占用、嵌套深度与字段类型分布
            </p>
          </div>
          <div className="flex items-center space-x-2 text-xs font-mono bg-gray-100 dark:bg-[#202024] px-3 py-1.5 rounded-lg border border-gray-200 dark:border-[#333338]">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <span>解析状态: 正常</span>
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
            </div>
            <div className="text-[11px] text-gray-400 dark:text-gray-500 mt-1">
              AST 树形节点
            </div>
          </div>

          <div className="bg-gray-50 dark:bg-[#202024] border border-gray-200 dark:border-[#2d2d32] rounded-xl p-4 flex flex-col justify-between shadow-xs">
            <div className="flex items-center justify-between text-gray-500 dark:text-gray-400 text-xs">
              <span>键名总量 (Keys)</span>
              <Key className="w-4 h-4 text-amber-500 dark:text-amber-400" />
            </div>
            <div className="text-xl font-bold text-gray-900 dark:text-white mt-2 font-mono">
              {stats.totalKeys.toLocaleString()}
            </div>
            <div className="text-[11px] text-gray-400 dark:text-gray-500 mt-1">
              独立属性数量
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
            <div className="text-[11px] text-gray-400 dark:text-gray-500 mt-1">
              对象/数组层级
            </div>
          </div>

          <div className="bg-gray-50 dark:bg-[#202024] border border-gray-200 dark:border-[#2d2d32] rounded-xl p-4 flex flex-col justify-between shadow-xs">
            <div className="flex items-center justify-between text-gray-500 dark:text-gray-400 text-xs">
              <span>解析耗时</span>
              <Clock className="w-4 h-4 text-emerald-500 dark:text-emerald-400" />
            </div>
            <div className="text-xl font-bold text-emerald-600 dark:text-emerald-400 mt-2 font-mono">
              {stats.parseTimeMs} ms
            </div>
            <div className="text-[11px] text-gray-400 dark:text-gray-500 mt-1">
              Web Worker 异步处理
            </div>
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
              总项数: {totalTypeItems.toLocaleString()}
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
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2 pt-2">
            {Object.entries(stats.typeDistribution).map(([typeName, count]) => {
              const pct = ((count / totalTypeItems) * 100).toFixed(1)
              const colorInfo = TYPE_COLORS[typeName] || { text: 'text-gray-500', bg: 'bg-gray-100 dark:bg-gray-500/10' }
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
                    <div className="text-[11px] text-gray-500 dark:text-gray-400 font-mono mt-0.5">
                      {pct}%
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        </div>

        {/* Top-Level Keys Preview */}
        {stats.topLevelKeys && stats.topLevelKeys.length > 0 && (
          <div className="bg-gray-50 dark:bg-[#202024] border border-gray-200 dark:border-[#2d2d32] rounded-xl p-5 shadow-xs">
            <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-3 flex items-center space-x-2">
              <Key className="w-4 h-4 text-amber-500 dark:text-amber-400" />
              <span>顶层字段概览 ({stats.topLevelKeys.length} 个)</span>
            </h3>
            <div className="flex flex-wrap gap-2">
              {stats.topLevelKeys.map((keyName, i) => (
                <div
                  key={i}
                  className="px-2.5 py-1 rounded-md bg-white dark:bg-[#18181b] border border-gray-200 dark:border-[#333338] text-xs font-mono text-blue-700 dark:text-[#9cdcfe] shadow-2xs"
                >
                  {keyName}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
