export type JsonValueType = 
  | 'string' 
  | 'number' 
  | 'boolean' 
  | 'null' 
  | 'object' 
  | 'array' 
  | 'chunk'

export interface VirtualTreeNode {
  id: string
  path: string
  key: string | number
  value: any
  type: JsonValueType
  depth: number
  childCount: number
  isExpanded: boolean
  isExpandable: boolean
  parentId: string | null
  rawStringPreview?: string
  isChunk?: boolean
  chunkRange?: [number, number]
  isMatched?: boolean
  matchType?: 'key' | 'value' | 'path'
  /** Byte-backed nodes are resolved on demand instead of holding the value. */
  range?: [number, number]
  childCountKnown?: boolean
}

export type ViewMode = 'tree' | 'table' | 'editor' | 'stats' | 'diff'

export interface JsonStats {
  fileSize: number
  totalNodes: number
  totalKeys: number
  maxDepth: number
  arrayCount: number
  objectCount: number
  stringCount: number
  numberCount: number
  booleanCount: number
  nullCount: number
  typeDistribution: Record<string, number>
  topLevelKeys: string[]
  parseTimeMs: number
}

export interface CandidateArray {
  key: string
  label: string
  count: number
}

export interface DiffStats {
  added: number
  removed: number
  modified: number
  unchanged: number
}

export interface TabItem {
  id: string
  title: string
  filePath?: string
  fileSize: number
  rawText: string
  flatNodes: VirtualTreeNode[]
  candidateArrays: CandidateArray[]
  tableRows: any[]
  tableColumns: string[]
  isJsonL: boolean
  viewMode: ViewMode
  searchQuery: string
  searchOptions: SearchOptions
  jsonPathQuery: string
  isFiltered: boolean
  matchCount?: number
  searchMatchCount?: number
  searchMatchIndex?: number
  stats: JsonStats
  isLoading: boolean
  loadingMessage?: string
  parseProgress: number // 0 - 100
  error?: string
  isDirty?: boolean
  diffResults?: DiffResult[]
  diffStats?: DiffStats
  diffTruncated?: boolean
  isDiffLoading?: boolean
  /** Files at or above the large-file threshold stay range-backed. */
  isLargeFile?: boolean
  largeSource?: LargeFileSource
}

export interface LargeFileSource {
  filePath?: string
  file?: File
  fileSize: number
  isJsonL: boolean
}

export interface SearchOptions {
  caseSensitive: boolean
  isRegex: boolean
  searchKeys: boolean
  searchValues: boolean
}

export interface TableColumn {
  key: string
  title: string
  type: JsonValueType
  visible: boolean
  width?: number
}

export interface DiffResult {
  path: string
  type: 'added' | 'removed' | 'modified' | 'unchanged'
  leftVal?: any
  rightVal?: any
  depth: number
}
