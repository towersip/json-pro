import React from 'react'
import { JsonValueType } from '../../types'

interface TypeBadgeProps {
  type: JsonValueType
  count?: number | string
  className?: string
}

export const TypeBadge: React.FC<TypeBadgeProps> = ({ type, count, className = '' }) => {
  switch (type) {
    case 'string':
      return (
        <span className={`text-[11px] px-1.5 py-0.5 rounded font-mono bg-amber-500/10 text-amber-400 border border-amber-500/20 ${className}`}>
          str
        </span>
      )
    case 'number':
      return (
        <span className={`text-[11px] px-1.5 py-0.5 rounded font-mono bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 ${className}`}>
          num
        </span>
      )
    case 'boolean':
      return (
        <span className={`text-[11px] px-1.5 py-0.5 rounded font-mono bg-sky-500/10 text-sky-400 border border-sky-500/20 ${className}`}>
          bool
        </span>
      )
    case 'null':
      return (
        <span className={`text-[11px] px-1.5 py-0.5 rounded font-mono bg-purple-500/10 text-purple-400 border border-purple-500/20 ${className}`}>
          null
        </span>
      )
    case 'object':
      return (
        <span className={`text-[11px] px-1.5 py-0.5 rounded font-mono bg-blue-500/15 text-blue-400 border border-blue-500/30 ${className}`}>
          {count !== undefined ? `{${count}}` : '{}'}
        </span>
      )
    case 'array':
      return (
        <span className={`text-[11px] px-1.5 py-0.5 rounded font-mono bg-indigo-500/15 text-indigo-400 border border-indigo-500/30 ${className}`}>
          {count !== undefined ? `[${count}]` : '[]'}
        </span>
      )
    case 'chunk':
      return (
        <span className={`text-[11px] px-1.5 py-0.5 rounded font-mono bg-teal-500/15 text-teal-300 border border-teal-500/30 font-medium ${className}`}>
          chunk ({count})
        </span>
      )
    default:
      return null
  }
}
