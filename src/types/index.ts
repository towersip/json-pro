export type JsonValueType =
  | 'string'
  | 'number'
  | 'boolean'
  | 'null'
  | 'object'
  | 'array'
  | 'chunk'

export type NodeCopyMode = 'formatted' | 'minified' | 'wrapped' | 'value'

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
  stringLength?: number
  isChunk?: boolean
  isPlaceholder?: boolean
  chunkRange?: [number, number]
  isMatched?: boolean
  matchType?: 'key' | 'value' | 'both' | 'path'
  /** Byte-backed nodes are resolved on demand instead of holding the value. */
  range?: [number, number]
  childCountKnown?: boolean
}

export type ViewMode = 'tree' | 'table' | 'editor' | 'stats'

export interface FieldProfile {
  name: string
  types: string[]
  presentCount: number
  nonNullCount: number
  totalCount: number
  presenceRate: number
  sampleValue: string
}

export interface DataHotspot {
  path: string
  type: 'array' | 'object' | 'depth'
  size: number
  label: string
}

export interface JsonStats {
  fileSize: number
  totalNodes: number
  totalKeys: number
  uniqueKeys: number
  maxDepth: number
  deepestPath?: string
  isSampled?: boolean
  arrayCount: number
  objectCount: number
  stringCount: number
  numberCount: number
  booleanCount: number
  nullCount: number
  typeDistribution: Record<string, number>
  topLevelKeys: string[]
  fieldProfiles?: FieldProfile[]
  hotspots?: DataHotspot[]
  parseTimeMs: number
}

export interface CandidateArray {
  key: string
  path: string
  label: string
  count: number
  isObjectArray?: boolean
}

export interface ParseErrorDetail {
  message: string
  line?: number
  column?: number
  position?: number
  snippet?: string
  canTryJsonL?: boolean
  canTryRepair?: boolean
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
  tableTotalRows: number
  tablePage: number
  tablePageSize: number
  tableArrayKey: string
  isJsonL: boolean
  autoDetectedJsonL?: boolean
  viewMode: ViewMode
  searchQuery: string
  searchOptions: SearchOptions
  jsonPathQuery: string
  jsonPathTimeMs?: number
  isFiltered: boolean
  matchCount?: number
  searchMatchCount?: number
  searchVisibleMatchCount?: number
  searchMatchIndex?: number
  stats: JsonStats
  isLoading: boolean
  loadingMessage?: string
  parseProgress: number // 0 - 100
  error?: string
  parseErrorDetail?: ParseErrorDetail
  isDirty?: boolean
  /** Monotonic counter incremented on every parse or JSONPath result for reliable downstream sync. */
  parseVersion?: number
  /** Monotonic reload nonce for range-backed large files. */
  reloadNonce?: number
  /** Jump target when switching to editor after a parse error. */
  editorCursorTarget?: { line: number; column: number; nonce: number }
  /** Files at or above the large-file threshold stay range-backed. */
  isLargeFile?: boolean
  largeSource?: LargeFileSource
}

export interface LargeFileSource {
  filePath: string
  fileSize: number
  isJsonL: boolean
}

export interface SearchOptions {
  caseSensitive: boolean
  isRegex: boolean
  searchKeys: boolean
  searchValues: boolean
  filterOnlyMatches?: boolean
}

export interface TableColumn {
  key: string
  title: string
  type: JsonValueType
  visible: boolean
  width?: number
}

export interface RecentFileItem {
  filePath: string
  fileName: string
  fileSize: number
  lastOpened: number
  isJsonL?: boolean
}

export interface ToastMessage {
  id: string
  type: 'success' | 'error' | 'info' | 'warning'
  text: string
  actionLabel?: string
  onAction?: () => void
}

export type SchemaLanguage = 'typescript' | 'json-schema' | 'go'

export type LargeJsonValueType = 'object' | 'array' | 'string' | 'number' | 'boolean' | 'null'

export interface LargeJsonNode {
  key: string | number
  path: string
  type: LargeJsonValueType
  start: number
  end: number
  size: number
  childCount?: number
  value?: string | number | boolean | null
  preview?: string
  isExpandable: boolean
}

export interface LargeJsonInspectResult {
  root: LargeJsonNode
  children: LargeJsonNode[]
  totalChildren: number
  totalChildrenKnown: boolean
  offset: number
  limit: number
  hasMore: boolean
}

export interface LargeJsonRowsResult {
  rows: any[]
  columns: string[]
  totalRows: number
  totalRowsKnown: boolean
}

export interface LargeJsonSearchMatch {
  offset: number
  length: number
  lineNumber: number
  snippet: string
}

export interface LargeJsonSearchResult {
  matches: LargeJsonSearchMatch[]
  scannedBytes: number
  truncated: boolean
}
