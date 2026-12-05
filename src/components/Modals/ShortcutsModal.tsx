import React, { useEffect } from 'react'
import { X, Keyboard } from 'lucide-react'

interface ShortcutsModalProps {
  isOpen: boolean
  onClose: () => void
}

export const ShortcutsModal: React.FC<ShortcutsModalProps> = ({ isOpen, onClose }) => {
  useEffect(() => {
    if (!isOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [isOpen, onClose])

  if (!isOpen) return null

  const isMac =
    typeof window !== 'undefined' &&
    (!!window.electronAPI?.isMac || /Mac|Macintosh|Apple/i.test(navigator.userAgent || ''))
  const mod = isMac ? '⌘' : 'Ctrl+'

  const groups = [
    {
      title: '文件与标签',
      items: [
        { keys: `${mod}O`, desc: '打开本地文件（支持多选）' },
        { keys: `${mod}Shift+V`, desc: '一键从剪贴板粘贴解析 JSON' },
        { keys: `${mod}T`, desc: '新建空白标签页' },
        { keys: `${mod}S`, desc: '保存当前文档（编辑后直接写回）' },
        { keys: `${mod}Shift+S`, desc: '另存为文件' },
        { keys: `${mod}E`, desc: '打开导出弹窗 (JSON / CSV / JSONL)' },
        { keys: `${mod}W`, desc: '关闭当前标签页（也支持鼠标中键点击标签）' },
      ],
    },
    {
      title: '视图与查询',
      items: [
        { keys: `${mod}1 ~ 4`, desc: '快速切换 树形 / 表格 / 代码 / 统计 视图' },
        { keys: `${mod}F`, desc: '聚焦搜索栏（代码视图下触发 Monaco 内置查找）' },
        { keys: 'Enter / Shift+Enter', desc: '在搜索匹配项间跳转下一处 / 上一处' },
        { keys: `${mod}/`, desc: '打开 / 关闭本快捷键指南' },
      ],
    },
    {
      title: '树形视图键盘导航',
      items: [
        { keys: '↑ / ↓', desc: '上下移动选中节点' },
        { keys: '→ / ←', desc: '展开 / 折叠节点，或跳转父/子节点' },
        { keys: 'Space / 双击节点', desc: '开关右侧「节点详情检查器」（看长文本/内嵌JSON/JWT/时间戳）' },
        { keys: `${mod}C`, desc: '快速复制当前选中节点的值或子级 JSON' },
      ],
    },
  ]

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 select-none"
    >
      <div className="w-full max-w-lg bg-white dark:bg-[#202024] border border-gray-200 dark:border-[#383840] rounded-2xl shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-200 dark:border-[#2d2d32] bg-gray-50 dark:bg-[#242428]">
          <div className="flex items-center space-x-2">
            <Keyboard className="w-5 h-5" style={{ color: 'var(--accent-primary)' }} />
            <h3 className="text-sm font-bold text-gray-900 dark:text-white">键盘快捷键指南</h3>
          </div>
          <button
            onClick={onClose}
            className="p-1 text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-black/5 dark:hover:bg-white/10 rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5 max-h-[75vh] overflow-y-auto custom-scrollbar text-xs">
          {groups.map((group) => (
            <div key={group.title} className="space-y-2">
              <h4 className="text-[11px] font-semibold uppercase tracking-wider text-gray-400 dark:text-gray-500">
                {group.title}
              </h4>
              <div className="space-y-1.5">
                {group.items.map((item) => (
                  <div
                    key={item.keys}
                    className="flex items-center justify-between py-1.5 px-2.5 rounded-lg bg-gray-50 dark:bg-[#18181b] border border-gray-200/80 dark:border-[#2c2c34]"
                  >
                    <span className="text-gray-700 dark:text-gray-300">{item.desc}</span>
                    <kbd className="ml-3 px-2 py-0.5 rounded bg-white dark:bg-[#282830] border border-gray-300 dark:border-[#3f3f4a] font-mono text-[11px] font-semibold text-gray-800 dark:text-gray-200 flex-shrink-0">
                      {item.keys}
                    </kbd>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
