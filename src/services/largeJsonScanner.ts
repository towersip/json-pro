/**
 * Range-backed JSON inspection primitives.
 *
 * The scanner deliberately never builds a document-wide JavaScript value. It
 * only reads small byte windows and returns offsets for the requested level.
 * Browser File API fallback implementation matching the native Rust engine in
 * `src-tauri/src/large_json.rs` so large-file contracts stay identical across Desktop and Web.
 */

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

export interface LargeJsonRangeReader {
  size: number
  read: (start: number, length: number) => Promise<Uint8Array>
}

export interface LargeJsonInspectOptions {
  start: number
  end: number
  offset?: number
  limit?: number
  isJsonL?: boolean
  rootPath?: string
  rootKey?: string | number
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

const SCAN_CHUNK_SIZE = 4 * 1024 * 1024
const MAX_PREVIEW_BYTES = 1024
const MAX_DECODED_STRING_BYTES = 2 * 1024 * 1024
const MAX_TABLE_ROW_BYTES = 16 * 1024 * 1024

function isWhitespace(byte: number | undefined): boolean {
  return byte === 0x20 || byte === 0x09 || byte === 0x0a || byte === 0x0d
}

function isContainer(type: LargeJsonValueType): type is 'object' | 'array' {
  return type === 'object' || type === 'array'
}

function pathForKey(parentPath: string, key: string | number): string {
  if (typeof key === 'number') return `${parentPath}[${key}]`
  if (/^[A-Za-z_$][\w$]*$/.test(key)) {
    return parentPath === '$' ? `$.${key}` : `${parentPath}.${key}`
  }
  return `${parentPath}[${JSON.stringify(key)}]`
}

function valueTypeFromByte(byte: number | undefined): LargeJsonValueType {
  if (byte === 0x7b) return 'object'
  if (byte === 0x5b) return 'array'
  if (byte === 0x22) return 'string'
  if (byte === 0x74 || byte === 0x66) return 'boolean'
  if (byte === 0x6e) return 'null'
  if (byte === 0x2d || (byte !== undefined && byte >= 0x30 && byte <= 0x39)) return 'number'
  throw new Error('JSON 结构无效：无法识别值类型')
}

function truncateText(value: string, maxLength = 180): string {
  return value.length > maxLength ? `${value.slice(0, maxLength)}…` : value
}

class CachedByteReader {
  private readonly source: LargeJsonRangeReader
  private cacheStart = -1
  private cacheEnd = -1
  private cache: Uint8Array<ArrayBufferLike> = new Uint8Array(0)

  constructor(source: LargeJsonRangeReader) {
    this.source = source
  }

  async ensure(position: number): Promise<void> {
    if (position < 0 || position >= this.source.size) return
    if (position >= this.cacheStart && position < this.cacheEnd) return

    const length = Math.min(SCAN_CHUNK_SIZE, this.source.size - position)
    const data = await this.source.read(position, length)
    if (!data || data.length === 0) {
      throw new Error(`无法读取文件字节 ${position}`)
    }
    this.cacheStart = position
    this.cache = data
    this.cacheEnd = position + data.length
  }

  byteSync(position: number): number | undefined {
    if (position < this.cacheStart || position >= this.cacheEnd) return undefined
    return this.cache[position - this.cacheStart]
  }

  has(position: number): boolean {
    return position >= this.cacheStart && position < this.cacheEnd
  }

  async byte(position: number): Promise<number | undefined> {
    await this.ensure(position)
    return this.byteSync(position)
  }

  async text(start: number, end: number): Promise<string> {
    if (end <= start) return ''
    const data = await this.source.read(start, end - start)
    return new TextDecoder('utf-8', { fatal: false }).decode(data)
  }

  async skipWhitespace(position: number, end: number): Promise<number> {
    let cursor = position
    while (cursor < end) {
      if (!this.has(cursor)) await this.ensure(cursor)
      const byte = this.byteSync(cursor)
      if (!isWhitespace(byte)) break
      cursor++
    }
    return cursor
  }

  async trimWhitespaceEnd(start: number, end: number): Promise<number> {
    let cursor = end
    while (cursor > start) {
      if (!this.has(cursor - 1)) await this.ensure(cursor - 1)
      const byte = this.byteSync(cursor - 1)
      if (!isWhitespace(byte)) break
      cursor--
    }
    return cursor
  }

  async scanStringEnd(start: number, end: number): Promise<number> {
    if (!this.has(start)) await this.ensure(start)
    if (this.byteSync(start) !== 0x22) {
      throw new Error('JSON 结构无效：字符串必须以引号开始')
    }

    let cursor = start + 1
    while (cursor < end) {
      if (!this.has(cursor)) await this.ensure(cursor)
      const byte = this.byteSync(cursor)
      if (byte === 0x5c) {
        cursor += 2
        continue
      }
      if (byte === 0x22) return cursor + 1
      cursor++
    }
    throw new Error('JSON 结构无效：字符串未闭合')
  }

  async scanValueEnd(start: number, end: number): Promise<number> {
    const valueStart = await this.skipWhitespace(start, end)
    if (!this.has(valueStart)) await this.ensure(valueStart)
    const firstByte = this.byteSync(valueStart)
    const type = valueTypeFromByte(firstByte)

    if (type === 'string') return this.scanStringEnd(valueStart, end)

    if (!isContainer(type)) {
      let cursor = valueStart
      while (cursor < end) {
        if (!this.has(cursor)) await this.ensure(cursor)
        const byte = this.byteSync(cursor)
        if (isWhitespace(byte) || byte === 0x2c || byte === 0x5d || byte === 0x7d) break
        cursor++
      }
      return cursor
    }

    const stack: number[] = [firstByte === 0x7b ? 0x7d : 0x5d]
    let cursor = valueStart + 1
    while (cursor < end) {
      if (!this.has(cursor)) await this.ensure(cursor)
      const byte = this.byteSync(cursor)
      if (byte === 0x22) {
        cursor = await this.scanStringEnd(cursor, end)
        continue
      }
      if (byte === 0x7b || byte === 0x5b) {
        stack.push(byte === 0x7b ? 0x7d : 0x5d)
      } else if (byte === 0x7d || byte === 0x5d) {
        if (stack[stack.length - 1] !== byte) {
          throw new Error('JSON 结构无效：对象和数组未正确嵌套')
        }
        stack.pop()
        if (stack.length === 0) return cursor + 1
      }
      cursor++
    }
    throw new Error('JSON 结构无效：容器未闭合')
  }

  async makeNode(
    key: string | number,
    path: string,
    start: number,
    end: number,
    childCount?: number
  ): Promise<LargeJsonNode> {
    const valueStart = await this.skipWhitespace(start, end)
    const valueEnd = await this.trimWhitespaceEnd(valueStart, end)
    if (!this.has(valueStart)) await this.ensure(valueStart)
    const type = valueTypeFromByte(this.byteSync(valueStart))
    const node: LargeJsonNode = {
      key,
      path,
      type,
      start: valueStart,
      end: valueEnd,
      size: Math.max(0, valueEnd - valueStart),
      childCount,
      isExpandable: isContainer(type),
    }

    if (type === 'string') {
      if (node.size <= MAX_DECODED_STRING_BYTES) {
        const raw = await this.text(valueStart, valueEnd)
        try {
          const value = JSON.parse(raw)
          if (typeof value === 'string') {
            node.value = value.length <= 4096 ? value : undefined
            node.preview = JSON.stringify(truncateText(value))
          }
        } catch {
          throw new Error('JSON 结构无效：字符串内容无法解析')
        }
      }
      if (!node.preview) {
        node.preview = `"… (${node.size.toLocaleString()} B 字符串)"`
      }
    } else if (type === 'number' || type === 'boolean' || type === 'null') {
      const raw = await this.text(valueStart, valueEnd)
      try {
        const value = JSON.parse(raw)
        node.value = value
        node.preview = String(value)
      } catch {
        throw new Error('JSON 结构无效：基础值无法解析')
      }
    }

    return node
  }

  async listChildren(
    type: 'object' | 'array',
    start: number,
    end: number,
    offset: number,
    limit: number,
    parentPath: string
  ): Promise<{ children: LargeJsonNode[]; totalChildren: number; totalChildrenKnown: boolean; hasMore: boolean }> {
    if (!this.has(start)) await this.ensure(start)
    const open = this.byteSync(start)
    const close = type === 'object' ? 0x7d : 0x5d
    if (open !== (type === 'object' ? 0x7b : 0x5b)) {
      throw new Error('JSON 结构无效：容器起始位置错误')
    }

    const children: LargeJsonNode[] = []
    let cursor = start + 1
    let index = 0
    let totalChildrenKnown = false
    let hasMore = false

    while (cursor < end) {
      cursor = await this.skipWhitespace(cursor, end)
      if (!this.has(cursor)) await this.ensure(cursor)
      const current = this.byteSync(cursor)
      if (current === close) {
        totalChildrenKnown = true
        break
      }
      if (current === undefined) throw new Error('JSON 结构无效：容器未闭合')

      let key: string | number = index
      if (type === 'object') {
        if (current !== 0x22) throw new Error('JSON 结构无效：对象键必须是字符串')
        const keyStart = cursor
        const keyEnd = await this.scanStringEnd(cursor, end)
        const rawKey = await this.text(keyStart, keyEnd)
        try {
          key = JSON.parse(rawKey)
        } catch {
          throw new Error('JSON 结构无效：对象键无法解析')
        }
        cursor = await this.skipWhitespace(keyEnd, end)
        if (!this.has(cursor)) await this.ensure(cursor)
        if (this.byteSync(cursor) !== 0x3a) throw new Error('JSON 结构无效：对象键后缺少冒号')
        cursor++
      }

      const valueStart = await this.skipWhitespace(cursor, end)
      const valueEnd = await this.scanValueEnd(valueStart, end)
      if (index >= offset && index < offset + limit) {
        const childPath = pathForKey(parentPath, key)
        children.push(await this.makeNode(key, childPath, valueStart, valueEnd))
      }
      index++
      cursor = await this.skipWhitespace(valueEnd, end)
      if (!this.has(cursor)) await this.ensure(cursor)
      const delimiter = this.byteSync(cursor)
      if (delimiter === 0x2c) {
        cursor++
        if (index >= offset + limit) {
          const next = await this.skipWhitespace(cursor, end)
          if (!this.has(next)) await this.ensure(next)
          if (this.byteSync(next) === close) {
            throw new Error('JSON 结构无效：容器末尾不允许逗号')
          }
          hasMore = true
          return { children, totalChildren: index, totalChildrenKnown: false, hasMore }
        }
        continue
      }
      if (delimiter === close) {
        totalChildrenKnown = true
        break
      }
      throw new Error('JSON 结构无效：元素之间缺少逗号')
    }

    if (!this.has(cursor)) await this.ensure(cursor)
    if (this.byteSync(cursor) !== close) {
      throw new Error('JSON 结构无效：容器未闭合')
    }
    return { children, totalChildren: index, totalChildrenKnown, hasMore }
  }
}

async function inspectJsonLinesRoot(
  scanner: CachedByteReader,
  _source: LargeJsonRangeReader,
  start: number,
  end: number,
  offset: number,
  limit: number
): Promise<LargeJsonInspectResult> {
  const children: LargeJsonNode[] = []
  let cursor = start
  let index = 0

  let totalChildrenKnown = false
  let hasMore = false

  while (cursor < end) {
    let lineEnd = cursor
    while (lineEnd < end) {
      if (!scanner.has(lineEnd)) await scanner.ensure(lineEnd)
      if (scanner.byteSync(lineEnd) === 0x0a) break
      lineEnd++
    }
    const contentEnd = await scanner.trimWhitespaceEnd(cursor, lineEnd)
    const contentStart = await scanner.skipWhitespace(cursor, contentEnd)
    if (contentStart < contentEnd) {
      if (!scanner.has(contentStart)) await scanner.ensure(contentStart)
      let isValidLine = true
      try {
        const valueEnd = await scanner.scanValueEnd(contentStart, contentEnd)
        if ((await scanner.skipWhitespace(valueEnd, contentEnd)) !== contentEnd) {
          isValidLine = false
        }
      } catch {
        isValidLine = false
      }
      if (index >= offset && index < offset + limit) {
        if (isValidLine) {
          try {
            children.push(await scanner.makeNode(index, `$[${index}]`, contentStart, contentEnd))
          } catch {
            const rawSnippet = await scanner.text(contentStart, Math.min(contentEnd, contentStart + 240))
            children.push({
              key: index,
              path: `$[${index}]`,
              type: 'string',
              start: contentStart,
              end: contentEnd,
              size: Math.max(0, contentEnd - contentStart),
              value: rawSnippet,
              preview: `"[解析失败行] ${truncateText(rawSnippet, 140)}"`,
              isExpandable: false,
            })
          }
        } else {
          const rawSnippet = await scanner.text(contentStart, Math.min(contentEnd, contentStart + 240))
          children.push({
            key: index,
            path: `$[${index}]`,
            type: 'string',
            start: contentStart,
            end: contentEnd,
            size: Math.max(0, contentEnd - contentStart),
            value: rawSnippet,
            preview: `"[解析失败行] ${truncateText(rawSnippet, 140)}"`,
            isExpandable: false,
          })
        }
      }
      index++
      if (index >= offset + limit) {
        const nextCursor = lineEnd < end ? lineEnd + 1 : end
        let probe = nextCursor
        while (probe < end) {
          let nextLineEnd = probe
          while (nextLineEnd < end) {
            if (!scanner.has(nextLineEnd)) await scanner.ensure(nextLineEnd)
            if (scanner.byteSync(nextLineEnd) === 0x0a) break
            nextLineEnd++
          }
          const nextEnd = await scanner.trimWhitespaceEnd(probe, nextLineEnd)
          const nextStart = await scanner.skipWhitespace(probe, nextEnd)
          if (nextStart < nextEnd) {
            hasMore = true
            break
          }
          probe = nextLineEnd < end ? nextLineEnd + 1 : end
        }
        if (hasMore) break
        totalChildrenKnown = true
        cursor = end
        break
      }
    }
    cursor = lineEnd < end ? lineEnd + 1 : end
  }

  const root: LargeJsonNode = {
    key: 'root',
    path: '$',
    type: 'array',
    start,
    end,
    size: Math.max(0, end - start),
    childCount: totalChildrenKnown ? index : undefined,
    isExpandable: index > 0 || hasMore,
  }
  return {
    root,
    children,
    totalChildren: index,
    totalChildrenKnown,
    offset,
    limit,
    hasMore,
  }
}

export async function inspectJsonRange(
  source: LargeJsonRangeReader,
  options: LargeJsonInspectOptions
): Promise<LargeJsonInspectResult> {
  if (!Number.isSafeInteger(options.start) || !Number.isSafeInteger(options.end)) {
    throw new Error('JSON 范围参数无效')
  }
  if (options.start < 0 || options.end <= options.start || options.end > source.size) {
    throw new Error('JSON 范围超出文件边界')
  }

  const offset = Math.max(0, Math.floor(options.offset ?? 0))
  const limit = Math.min(500, Math.max(1, Math.floor(options.limit ?? 200)))
  const scanner = new CachedByteReader(source)

  if (options.isJsonL) {
    return inspectJsonLinesRoot(scanner, source, options.start, options.end, offset, limit)
  }

  const valueStart = await scanner.skipWhitespace(options.start, options.end)
  if (!scanner.has(valueStart)) await scanner.ensure(valueStart)
  const type = valueTypeFromByte(scanner.byteSync(valueStart))
  const rootPath = options.rootPath || '$'
  const rootKey = options.rootKey ?? 'root'
  let valueEnd = options.end
  let children: LargeJsonNode[] = []
  let totalChildren = 0
  let totalChildrenKnown = true
  let hasMore = false
  if (isContainer(type)) {
    const result = await scanner.listChildren(type, valueStart, options.end, offset, limit, rootPath)
    children = result.children
    totalChildren = result.totalChildren
    totalChildrenKnown = result.totalChildrenKnown
    hasMore = result.hasMore
  } else {
    valueEnd = await scanner.scanValueEnd(valueStart, options.end)
    const trailing = await scanner.skipWhitespace(valueEnd, options.end)
    if (trailing !== options.end) {
      throw new Error('JSON 结构无效：根值后存在多余内容')
    }
  }

  const root = await scanner.makeNode(
    rootKey,
    rootPath,
    valueStart,
    valueEnd,
    isContainer(type) && totalChildrenKnown ? totalChildren : undefined
  )
  root.isExpandable = isContainer(type) && (totalChildren > 0 || hasMore)

  return {
    root,
    children,
    totalChildren,
    totalChildrenKnown,
    offset,
    limit,
    hasMore,
  }
}

export async function readJsonRows(
  source: LargeJsonRangeReader,
  options: LargeJsonInspectOptions
): Promise<LargeJsonRowsResult> {
  const inspected = await inspectJsonRange(source, options)
  const rows: any[] = []
  const columnSet = new Set<string>()

  for (const child of inspected.children) {
    if (child.size > MAX_TABLE_ROW_BYTES) {
      rows.push({ __large_value: true, __bytes: child.size, __path: child.path })
      columnSet.add('__large_value')
      columnSet.add('__bytes')
      columnSet.add('__path')
      continue
    }
    const raw = new TextDecoder('utf-8', { fatal: false }).decode(await source.read(child.start, child.size))
    try {
      const value = JSON.parse(raw)
      rows.push(value)
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        Object.keys(value).forEach((key) => columnSet.add(key))
      }
    } catch {
      rows.push({ __raw_value: raw.slice(0, 4096), __parse_error: true })
      columnSet.add('__raw_value')
      columnSet.add('__parse_error')
    }
  }

  if (columnSet.size === 0) columnSet.add('value')
  return {
    rows,
    columns: Array.from(columnSet),
    totalRows: inspected.totalChildren,
    totalRowsKnown: inspected.totalChildrenKnown,
  }
}

/**
 * Streaming chunked text/regex search over a range-backed large file.
 * Keeps memory bounded to ~4MB per chunk while supporting 1GB+ files.
 */
export async function searchLargeJsonText(
  source: LargeJsonRangeReader,
  query: string,
  options: {
    caseSensitive?: boolean
    isRegex?: boolean
    maxMatches?: number
    maxScanBytes?: number
  } = {}
): Promise<LargeJsonSearchResult> {
  const trimmed = query.trim()
  if (!trimmed) {
    return { matches: [], scannedBytes: 0, truncated: false }
  }

  const maxMatches = Math.min(500, Math.max(1, options.maxMatches ?? 200))
  const maxScanBytes = Math.min(source.size, options.maxScanBytes ?? source.size)
  const flags = options.caseSensitive ? 'g' : 'gi'
  let regex: RegExp
  try {
    const pattern = options.isRegex
      ? trimmed
      : trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    regex = new RegExp(pattern, flags)
  } catch {
    throw new Error('正则表达式语法无效')
  }

  const matches: LargeJsonSearchMatch[] = []
  const chunkSize = SCAN_CHUNK_SIZE
  const overlap = Math.min(1024, Math.max(128, trimmed.length * 4))
  const decoder = new TextDecoder('utf-8', { fatal: false })
  const encoder = new TextEncoder()

  let position = 0
  let lineCountBeforeChunk = 1
  let truncated = false
  const seenOffsets = new Set<number>()

  while (position < maxScanBytes && matches.length < maxMatches) {
    const readLen = Math.min(chunkSize, maxScanBytes - position)
    const bytes = await source.read(position, readLen)
    if (!bytes || bytes.length === 0) break

    const text = decoder.decode(bytes)
    regex.lastIndex = 0
    let match: RegExpExecArray | null

    // Track line numbers incrementally within this chunk
    let lastCheckedCharIdx = 0
    let currentLine = lineCountBeforeChunk

    while ((match = regex.exec(text)) !== null) {
      if (match[0].length === 0) {
        regex.lastIndex++
        continue
      }

      const charIndex = match.index
      for (let i = lastCheckedCharIdx; i < charIndex; i++) {
        if (text.charCodeAt(i) === 10) currentLine++
      }
      lastCheckedCharIdx = charIndex

      // Approximate byte offset accurately for ASCII/UTF-8 prefix
      const prefixBytes = encoder.encode(text.slice(0, charIndex)).length
      const byteOffset = position + prefixBytes

      if (!seenOffsets.has(byteOffset)) {
        seenOffsets.add(byteOffset)
        const snippetStart = Math.max(0, charIndex - 48)
        const snippetEnd = Math.min(text.length, charIndex + match[0].length + 72)
        const snippet = text
          .slice(snippetStart, snippetEnd)
          .replace(/\r?\n/g, ' ')
          .replace(/\s+/g, ' ')
          .trim()

        matches.push({
          offset: byteOffset,
          length: encoder.encode(match[0]).length,
          lineNumber: currentLine,
          snippet: `${snippetStart > 0 ? '…' : ''}${snippet}${snippetEnd < text.length ? '…' : ''}`,
        })

        if (matches.length >= maxMatches) {
          truncated = true
          break
        }
      }
    }

    if (position + bytes.length >= maxScanBytes) {
      position = maxScanBytes
      break
    }

    const advance = Math.max(1, bytes.length - overlap)
    // Count newlines in the non-overlapping part we're advancing past
    for (let i = 0; i < advance; i++) {
      if (bytes[i] === 0x0a) lineCountBeforeChunk++
    }
    position += advance
  }

  return {
    matches,
    scannedBytes: position,
    truncated: truncated || position < source.size,
  }
}
