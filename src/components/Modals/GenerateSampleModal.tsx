import React from 'react'
import {
  X,
  Sparkles,
  Zap,
  Flame,
  FileSpreadsheet,
  CheckCircle2,
  FileCode
} from 'lucide-react'
import { generateSampleJson } from '../../services/sampleDataService'

interface GenerateSampleModalProps {
  isOpen: boolean
  onClose: () => void
  onSelectSample: (jsonText: string, title: string, isJsonL?: boolean) => void
}

export const GenerateSampleModal: React.FC<GenerateSampleModalProps> = ({
  isOpen,
  onClose,
  onSelectSample,
}) => {
  if (!isOpen) return null

  const samples = [
    {
      id: 'small',
      title: '标准示例 (Small, ~10KB)',
      desc: '包含应用配置、系统规格、作者信息与功能清单的基础嵌套结构。',
      icon: <Sparkles className="w-5 h-5 text-sky-400" />,
      tag: '即时秒开',
      sizeType: 'small' as const,
      isJsonL: false,
    },
    {
      id: 'medium',
      title: '电商商品库 (Medium, ~1MB)',
      desc: '2,000+ 真实商品信息，涵盖 SKU、价格、规格参数、多级标签与月度销量。',
      icon: <Zap className="w-5 h-5 text-blue-400" />,
      tag: '2,000 项',
      sizeType: 'medium' as const,
      isJsonL: false,
    },
    {
      id: 'large',
      title: '大文件埋点日志 (Large, ~10MB)',
      desc: '15,000+ 条高频用户行为埋点记录，包含地理经纬度、会话、设备指标与性能耗时。',
      icon: <Flame className="w-5 h-5 text-amber-400" />,
      tag: '15,000 记录',
      sizeType: 'large' as const,
      isJsonL: false,
    },
    {
      id: 'massive',
      title: '极限性能压测 (Massive, ~30MB+)',
      desc: '50,000+ 条高密度企业数据，用于检验虚拟化树形渲染与异步 Worker 极限性能。',
      icon: <FileSpreadsheet className="w-5 h-5 text-rose-400" />,
      tag: '50,000 项',
      sizeType: 'massive' as const,
      isJsonL: false,
    },
    {
      id: 'jsonl',
      title: 'JSON Lines 大模型/日志格式 (JSONL)',
      desc: '5,000 行逐行存储的 JSONL 格式日志，支持大模型数据集与服务端流水分析。',
      icon: <FileCode className="w-5 h-5 text-emerald-400" />,
      tag: 'JSONL 格式',
      sizeType: 'jsonl' as const,
      isJsonL: true,
    },
  ]

  const handleChoose = (item: typeof samples[0]) => {
    const text = generateSampleJson(item.sizeType)
    onSelectSample(text, `${item.title.split(' ')[0]}.json`, item.isJsonL)
    onClose()
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 select-none">
      <div className="w-full max-w-xl bg-[#202024] border border-[#383840] rounded-2xl shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Modal Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#2d2d32] bg-[#242428]">
          <div className="flex items-center space-x-2">
            <Sparkles className="w-5 h-5 text-blue-400" />
            <h3 className="text-sm font-bold text-white">选择测试与基准数据集 (Sample Datasets)</h3>
          </div>
          <button
            onClick={onClose}
            className="p-1 text-gray-400 hover:text-gray-200 hover:bg-white/10 rounded-lg transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* List of samples */}
        <div className="p-4 space-y-2.5 max-h-[70vh] overflow-y-auto custom-scrollbar">
          {samples.map((item) => (
            <div
              key={item.id}
              onClick={() => handleChoose(item)}
              className="group p-3.5 rounded-xl bg-[#18181b] hover:bg-[#28282e] border border-[#2d2d32] hover:border-blue-500/40 cursor-pointer transition-all flex items-start space-x-3.5"
            >
              <div className="p-2.5 rounded-lg bg-[#242428] group-hover:bg-[#2f2f35] transition-colors flex-shrink-0">
                {item.icon}
              </div>
              <div className="flex-1">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold text-gray-200 group-hover:text-blue-300 transition-colors">
                    {item.title}
                  </h4>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-white/5 text-gray-400 group-hover:bg-blue-600/20 group-hover:text-blue-300">
                    {item.tag}
                  </span>
                </div>
                <p className="text-[11px] text-gray-400 mt-1 leading-relaxed">
                  {item.desc}
                </p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
