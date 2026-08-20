import React, { useState, useEffect, useCallback } from 'react'
import { GripVertical } from 'lucide-react'

interface SplitDividerProps {
  onResize: (ratio: number) => void
  onReset: () => void
}

export const SplitDividerComponent: React.FC<SplitDividerProps> = ({ onResize, onReset }) => {
  const [isDragging, setIsDragging] = useState(false)

  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault()
    setIsDragging(true)
  }, [])

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isDragging) return
      const totalWidth = window.innerWidth
      if (totalWidth <= 0) return
      const ratio = Math.max(0.2, Math.min(0.8, e.clientX / totalWidth))
      onResize(ratio)
    }

    const handleMouseUp = () => {
      setIsDragging(false)
    }

    if (isDragging) {
      window.addEventListener('mousemove', handleMouseMove)
      window.addEventListener('mouseup', handleMouseUp)
      document.body.style.cursor = 'col-resize'
    }

    return () => {
      window.removeEventListener('mousemove', handleMouseMove)
      window.removeEventListener('mouseup', handleMouseUp)
      document.body.style.cursor = 'default'
    }
  }, [isDragging, onResize])

  return (
    <div
      onMouseDown={handleMouseDown}
      onDoubleClick={onReset}
      title="拖拽调节分屏比例，双击恢复 1:1"
      className="relative w-2 hover:w-2.5 group cursor-col-resize flex items-center justify-center bg-gray-200 dark:bg-[#2d2d32] hover:bg-accent transition-all z-20 select-none flex-shrink-0"
    >
      <div className="absolute inset-y-0 w-[1px] bg-gray-300 dark:bg-[#383840] group-hover:opacity-0" />
      <div className="w-3.5 h-6 rounded flex items-center justify-center bg-gray-300 dark:bg-[#383840] group-hover:bg-accent text-gray-600 dark:text-gray-300 group-hover:text-white shadow-xs transition-colors">
        <GripVertical className="w-2.5 h-2.5" />
      </div>
    </div>
  )
}

export const SplitDivider = React.memo(SplitDividerComponent)
