import { ParseErrorDetail } from '../types'

/**
 * Strip UTF-8 BOM if present.
 */
export function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
}

/**
 * Convert a character offset in a string to 1-based line and column numbers.
 */
export function offsetToLineColumn(text: string, position: number): { line: number; column: number; snippet: string } {
  const clamped = Math.max(0, Math.min(position, text.length))
  let line = 1
  let lastNewline = -1
  for (let i = 0; i < clamped; i++) {
    if (text.charCodeAt(i) === 10) {
      line++
      lastNewline = i
    }
  }
  const column = clamped - lastNewline
  const lineStart = lastNewline + 1
  let lineEnd = text.indexOf('\n', lineStart)
  if (lineEnd === -1) lineEnd = text.length
  const rawLine = text.slice(lineStart, Math.min(lineEnd, lineStart + 140)).replace(/\r$/, '')
  return { line, column, snippet: rawLine }
}

/**
 * Lightweight recursive-descent JSON syntax checker that returns the exact
 * character offset of the first syntax violation (used when V8 omits position info).
 */
function findJsonSyntaxErrorOffset(text: string): number | null {
  const len = text.length
  let pos = 0

  const skipWs = () => {
    while (pos < len) {
      const c = text.charCodeAt(pos)
      if (c === 32 || c === 9 || c === 10 || c === 13) pos++
      else break
    }
  }

  const parseString = (): number | null => {
    if (text.charCodeAt(pos) !== 34) return pos
    pos++
    while (pos < len) {
      const c = text.charCodeAt(pos)
      if (c === 92) {
        pos++
        if (pos >= len) return pos
        const esc = text[pos]
        if (esc === 'u') {
          if (!/^[0-9a-fA-F]{4}$/.test(text.slice(pos + 1, pos + 5))) return pos
          pos += 5
        } else if ('"\\/bfnrt'.includes(esc)) {
          pos++
        } else {
          return pos
        }
        continue
      }
      if (c === 34) {
        pos++
        return null
      }
      if (c < 0x20) return pos
      pos++
    }
    return len
  }

  const parseValue = (depth: number): number | null => {
    if (depth > 512) return pos
    skipWs()
    if (pos >= len) return pos
    const ch = text[pos]

    if (ch === '{') {
      pos++
      skipWs()
      if (pos < len && text[pos] === '}') {
        pos++
        return null
      }
      while (pos < len) {
        skipWs()
        if (text[pos] !== '"') return pos
        const keyErr = parseString()
        if (keyErr !== null) return keyErr
        skipWs()
        if (text[pos] !== ':') return pos
        pos++
        const valErr = parseValue(depth + 1)
        if (valErr !== null) return valErr
        skipWs()
        if (text[pos] === ',') {
          pos++
          continue
        }
        if (text[pos] === '}') {
          pos++
          return null
        }
        return pos
      }
      return len
    }

    if (ch === '[') {
      pos++
      skipWs()
      if (pos < len && text[pos] === ']') {
        pos++
        return null
      }
      while (pos < len) {
        const valErr = parseValue(depth + 1)
        if (valErr !== null) return valErr
        skipWs()
        if (text[pos] === ',') {
          pos++
          continue
        }
        if (text[pos] === ']') {
          pos++
          return null
        }
        return pos
      }
      return len
    }

    if (ch === '"') return parseString()

    if (ch === 't') {
      if (text.startsWith('true', pos)) {
        pos += 4
        return null
      }
      return pos
    }
    if (ch === 'f') {
      if (text.startsWith('false', pos)) {
        pos += 5
        return null
      }
      return pos
    }
    if (ch === 'n') {
      if (text.startsWith('null', pos)) {
        pos += 4
        return null
      }
      return pos
    }

    if (ch === '-' || (ch >= '0' && ch <= '9')) {
      const match = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(text.slice(pos))
      if (!match) return pos
      pos += match[0].length
      return null
    }

    return pos
  }

  const err = parseValue(0)
  if (err !== null) return err
  skipWs()
  if (pos < len) return pos
  return null
}

/**
 * Extract structured line/column/position info from a V8 / SpiderMonkey / JSC JSON.parse SyntaxError.
 */
export function parseJsonErrorDetail(rawText: string, err: unknown): ParseErrorDetail {
  const message = err instanceof Error ? err.message : String(err || 'JSON 解析失败')
  const cleanText = stripBom(rawText)

  // V8 modern format: "... (line 12 column 5)"
  const lineColMatch = /\(line\s+(\d+)\s+column\s+(\d+)\)/i.exec(message)
  if (lineColMatch) {
    const line = Number(lineColMatch[1])
    const column = Number(lineColMatch[2])
    const lines = cleanText.split('\n')
    const snippet = (lines[line - 1] || '').slice(0, 140).replace(/\r$/, '')
    return {
      message,
      line,
      column,
      snippet,
      canTryJsonL: looksLikeJsonLines(cleanText),
      canTryRepair: true,
    }
  }

  // V8 classic format: "... at position 1234"
  const posMatch = /position\s+(\d+)/i.exec(message)
  if (posMatch) {
    const position = Number(posMatch[1])
    const loc = offsetToLineColumn(cleanText, position)
    return {
      message,
      line: loc.line,
      column: loc.column,
      position,
      snippet: loc.snippet,
      canTryJsonL: looksLikeJsonLines(cleanText),
      canTryRepair: true,
    }
  }

  // Fallback exact syntax scanner for V8 11+ / Chromium 132+ messages that omit position
  if (cleanText.length <= 5 * 1024 * 1024) {
    const detectedPos = findJsonSyntaxErrorOffset(cleanText)
    if (detectedPos !== null) {
      const loc = offsetToLineColumn(cleanText, detectedPos)
      return {
        message,
        line: loc.line,
        column: loc.column,
        position: detectedPos,
        snippet: loc.snippet,
        canTryJsonL: looksLikeJsonLines(cleanText),
        canTryRepair: true,
      }
    }
  }

  return {
    message,
    canTryJsonL: looksLikeJsonLines(cleanText),
    canTryRepair: true,
  }
}

/**
 * Heuristic check: does the text look like JSON Lines (NDJSON)?
 * Checks the first several non-empty lines to see if at least 2 valid JSON lines exist.
 */
export function looksLikeJsonLines(rawText: string): boolean {
  const text = stripBom(rawText)
  let start = 0
  const len = text.length
  let validLines = 0
  let checkedLines = 0

  while (start < len && checkedLines < 8) {
    let nextNewline = text.indexOf('\n', start)
    if (nextNewline === -1) nextNewline = len
    const line = text.slice(start, nextNewline).trim()
    start = nextNewline + 1
    if (!line) continue

    checkedLines++
    try {
      JSON.parse(line)
      validLines++
    } catch {
      return false
    }
  }

  return checkedLines >= 2 && validLines === checkedLines
}

/**
 * Try to unwrap a double-encoded JSON string like `"{\"a\":1}"` into `{"a":1}`.
 */
export function tryUnwrapEscapedJson(rawText: string): string | null {
  const trimmed = stripBom(rawText).trim()
  if (!trimmed) return null

  // Case 1: Valid JSON string literal whose content is itself JSON
  if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
    try {
      const unwrapped = JSON.parse(trimmed)
      if (typeof unwrapped === 'string') {
        const inner = unwrapped.trim()
        if ((inner.startsWith('{') && inner.endsWith('}')) || (inner.startsWith('[') && inner.endsWith(']'))) {
          const parsed = JSON.parse(inner)
          return JSON.stringify(parsed, null, 2)
        }
      }
    } catch {
      // Fall through
    }
  }

  // Case 2: Raw escaped JSON without outer quotes: {\"a\": 1}
  if ((trimmed.startsWith('{\\"') || trimmed.startsWith('[{\\"')) && trimmed.includes('\\"')) {
    try {
      // Treat the raw escaped payload as a JSON string body directly (escaping raw newlines/CRs if any)
      const normalizedBody = trimmed.replace(/\r/g, '\\r').replace(/\n/g, '\\n')
      const unescaped = JSON.parse(`"${normalizedBody}"`)
      if (typeof unescaped === 'string') {
        const parsed = JSON.parse(unescaped)
        return JSON.stringify(parsed, null, 2)
      }
    } catch {
      try {
        const direct = trimmed.replace(/\\"/g, '"').replace(/\\\\/g, '\\')
        const parsed = JSON.parse(direct)
        return JSON.stringify(parsed, null, 2)
      } catch {
        // Ignore
      }
    }
  }

  return null
}

/**
 * Relaxed JSON repair engine:
 * - Strips UTF-8 BOM
 * - Unwraps escaped JSON string if applicable
 * - Strips // and /* *\/ comments outside strings
 * - Converts single-quoted strings to double-quoted strings
 * - Quotes unquoted object keys
 * - Converts Python True/False/None & JS undefined/NaN/Infinity outside strings
 * - Removes trailing commas before } or ]
 */
export function repairJsonString(rawText: string, indent: string | number = 2): {
  success: boolean
  repaired?: string
  changes: string[]
  error?: string
} {
  const changes: string[] = []
  let text = stripBom(rawText)
  if (text.length !== rawText.length) {
    changes.push('移除 UTF-8 BOM')
  }

  const trimmed = text.trim()
  if (!trimmed) {
    return { success: false, changes, error: '内容为空，无法修复' }
  }

  // Check escaped JSON first
  const unwrapped = tryUnwrapEscapedJson(trimmed)
  if (unwrapped !== null) {
    try {
      const parsed = JSON.parse(unwrapped)
      changes.push('解包转义 JSON 字符串')
      return {
        success: true,
        repaired: JSON.stringify(parsed, null, indent),
        changes,
      }
    } catch {
      // continue standard repair
    }
  }

  // Token-aware pass: strip comments, normalize single-quoted strings, replace Python/JS literals
  let out = ''
  let i = 0
  const n = trimmed.length
  let strippedComments = false
  let normalizedQuotes = false
  let replacedLiterals = false

  while (i < n) {
    const ch = trimmed[i]

    // Double-quoted string: copy verbatim (handling escapes)
    if (ch === '"') {
      out += ch
      i++
      while (i < n) {
        const sc = trimmed[i]
        if (sc === '\\') {
          out += sc
          if (i + 1 < n) {
            out += trimmed[i + 1]
            i += 2
          } else {
            i++
          }
          continue
        }
        if (sc === '\n') {
          out += '\\n'
          i++
          continue
        }
        if (sc === '\r') {
          i++
          continue
        }
        if (sc === '\t') {
          out += '\\t'
          i++
          continue
        }
        out += sc
        i++
        if (sc === '"') break
      }
      continue
    }

    // Single-quoted string -> double-quoted string
    if (ch === "'") {
      normalizedQuotes = true
      out += '"'
      i++
      while (i < n) {
        const sc = trimmed[i]
        if (sc === '\\') {
          if (i + 1 < n) {
            const next = trimmed[i + 1]
            if (next === "'") {
              out += "'"
            } else {
              out += '\\' + next
            }
            i += 2
          } else {
            i++
          }
          continue
        }
        if (sc === '"') {
          out += '\\"'
          i++
          continue
        }
        if (sc === '\n') {
          out += '\\n'
          i++
          continue
        }
        if (sc === '\r') {
          i++
          continue
        }
        if (sc === '\t') {
          out += '\\t'
          i++
          continue
        }
        if (sc === "'") {
          out += '"'
          i++
          break
        }
        out += sc
        i++
      }
      continue
    }

    // Single-line comment //
    if (ch === '/' && trimmed[i + 1] === '/') {
      strippedComments = true
      i += 2
      while (i < n && trimmed[i] !== '\n') i++
      continue
    }

    // Multi-line comment /* ... */
    if (ch === '/' && trimmed[i + 1] === '*') {
      strippedComments = true
      i += 2
      while (i < n && !(trimmed[i] === '*' && trimmed[i + 1] === '/')) i++
      i += 2
      continue
    }

    // Signed special JS/Python numeric literals: -Infinity, +Infinity, -NaN
    if ((ch === '-' || ch === '+') && (trimmed.startsWith('Infinity', i + 1) || trimmed.startsWith('NaN', i + 1))) {
      const litLen = trimmed.startsWith('Infinity', i + 1) ? 8 : 3
      const after = trimmed[i + 1 + litLen]
      if (!after || !/[A-Za-z0-9_$]/.test(after)) {
        out += 'null'
        replacedLiterals = true
        i += 1 + litLen
        continue
      }
    }

    // Identifiers outside strings: True/False/None/undefined/NaN/Infinity or unquoted keys
    if (/[A-Za-z_$]/.test(ch)) {
      const start = i
      while (i < n && /[A-Za-z0-9_$-]/.test(trimmed[i])) i++
      const word = trimmed.slice(start, i)

      // Look ahead past whitespace to see if this is an unquoted object key (followed by ':')
      let look = i
      while (look < n && /\s/.test(trimmed[look])) look++
      if (trimmed[look] === ':') {
        out += JSON.stringify(word)
        normalizedQuotes = true
        continue
      }

      if (word === 'True') {
        out += 'true'
        replacedLiterals = true
      } else if (word === 'False') {
        out += 'false'
        replacedLiterals = true
      } else if (word === 'None' || word === 'undefined' || word === 'NaN' || word === 'Infinity') {
        out += 'null'
        replacedLiterals = true
      } else {
        out += word
      }
      continue
    }

    out += ch
    i++
  }

  if (strippedComments) changes.push('移除注释')
  if (normalizedQuotes) changes.push('规范键名与引号')
  if (replacedLiterals) changes.push('替换 Python/JS 特殊字面量')

  // Strip optional trailing semicolon (e.g. JS object literal pasted with `;`)
  const withoutTrailingSemicolon = out.replace(/;\s*$/, '')
  if (withoutTrailingSemicolon !== out) {
    changes.push('移除末尾分号')
    out = withoutTrailingSemicolon
  }

  // Remove trailing commas outside strings: , followed by whitespace and } or ]
  const withoutTrailingCommas = removeTrailingCommas(out)
  if (withoutTrailingCommas !== out) {
    changes.push('移除尾部多余逗号')
    out = withoutTrailingCommas
  }

  try {
    const parsed = JSON.parse(out)
    return {
      success: true,
      repaired: JSON.stringify(parsed, null, indent),
      changes: changes.length > 0 ? changes : ['格式化修正'],
    }
  } catch (err: any) {
    return {
      success: false,
      changes,
      error: err?.message || '自动修复失败，请检查 JSON 语法结构',
    }
  }
}

function removeTrailingCommas(text: string): string {
  let result = ''
  let i = 0
  const n = text.length
  while (i < n) {
    const ch = text[i]
    if (ch === '"') {
      result += ch
      i++
      while (i < n) {
        const sc = text[i]
        result += sc
        if (sc === '\\' && i + 1 < n) {
          result += text[i + 1]
          i += 2
          continue
        }
        i++
        if (sc === '"') break
      }
      continue
    }
    if (ch === ',') {
      let look = i + 1
      while (look < n && /\s/.test(text[look])) look++
      if (text[look] === '}' || text[look] === ']') {
        i++
        continue
      }
    }
    result += ch
    i++
  }
  return result
}

/**
 * Recursively sort all object keys alphabetically (asc or desc).
 */
export function sortObjectKeysDeep<T>(value: T, direction: 'asc' | 'desc' = 'asc'): T {
  if (Array.isArray(value)) {
    return value.map((item) => sortObjectKeysDeep(item, direction)) as unknown as T
  }
  if (value !== null && typeof value === 'object') {
    const keys = Object.keys(value as Record<string, unknown>).sort((a, b) =>
      direction === 'asc' ? a.localeCompare(b) : b.localeCompare(a)
    )
    const sorted: Record<string, unknown> = {}
    for (const k of keys) {
      sorted[k] = sortObjectKeysDeep((value as Record<string, unknown>)[k], direction)
    }
    return sorted as T
  }
  return value
}

/**
 * Format JSON or JSONL cleanly with configurable indent.
 */
export function formatJsonOrJsonL(
  rawText: string,
  isJsonL: boolean,
  indent: string | number = 2
): { ok: boolean; text: string; error?: string } {
  const clean = stripBom(rawText)
  if (isJsonL) {
    const lines = clean.split(/\r?\n/)
    const formattedLines: string[] = []
    let errorCount = 0
    for (const line of lines) {
      const trimmed = line.trim()
      if (!trimmed) continue
      try {
        // For JSONL, canonical single-line JSON per record preserves JSONL validity
        formattedLines.push(JSON.stringify(JSON.parse(trimmed)))
      } catch {
        errorCount++
        formattedLines.push(trimmed)
      }
    }
    return {
      ok: errorCount === 0,
      text: formattedLines.join('\n'),
      error: errorCount > 0 ? `有 ${errorCount} 行无法解析，已保留原文` : undefined,
    }
  }

  try {
    const parsed = JSON.parse(clean)
    return { ok: true, text: JSON.stringify(parsed, null, indent) }
  } catch (err) {
    const detail = parseJsonErrorDetail(clean, err)
    return {
      ok: false,
      text: rawText,
      error: detail.line ? `第 ${detail.line} 行第 ${detail.column} 列语法错误: ${detail.message}` : detail.message,
    }
  }
}

/**
 * Minify JSON or JSONL cleanly.
 */
export function minifyJsonOrJsonL(
  rawText: string,
  isJsonL: boolean
): { ok: boolean; text: string; error?: string } {
  const clean = stripBom(rawText)
  if (isJsonL) {
    return formatJsonOrJsonL(clean, true, 0)
  }
  try {
    const parsed = JSON.parse(clean)
    return { ok: true, text: JSON.stringify(parsed) }
  } catch (err) {
    const detail = parseJsonErrorDetail(clean, err)
    return {
      ok: false,
      text: rawText,
      error: detail.line ? `第 ${detail.line} 行第 ${detail.column} 列语法错误: ${detail.message}` : detail.message,
    }
  }
}

/**
 * Sort keys for JSON or JSONL text.
 */
export function sortJsonTextKeys(
  rawText: string,
  isJsonL: boolean,
  direction: 'asc' | 'desc' = 'asc',
  indent: string | number = 2
): { ok: boolean; text: string; error?: string } {
  const clean = stripBom(rawText)
  if (isJsonL) {
    const lines = clean.split(/\r?\n/)
    const out: string[] = []
    let errorCount = 0
    for (const line of lines) {
      const trimmed = line.trim()
      if (!trimmed) continue
      try {
        const parsed = JSON.parse(trimmed)
        out.push(JSON.stringify(sortObjectKeysDeep(parsed, direction)))
      } catch {
        errorCount++
        out.push(trimmed)
      }
    }
    return {
      ok: errorCount === 0,
      text: out.join('\n'),
      error: errorCount > 0 ? `有 ${errorCount} 行无法解析，已保留原文` : undefined,
    }
  }

  try {
    const parsed = JSON.parse(clean)
    const sorted = sortObjectKeysDeep(parsed, direction)
    return { ok: true, text: JSON.stringify(sorted, null, indent) }
  } catch (err) {
    const detail = parseJsonErrorDetail(clean, err)
    return { ok: false, text: rawText, error: detail.message }
  }
}

/**
 * Escape JSON text into a JSON string literal, or unescape a JSON string literal back to raw JSON.
 */
export function escapeJsonText(rawText: string): string {
  return JSON.stringify(rawText)
}

export function unescapeJsonText(rawText: string): { ok: boolean; text: string; error?: string } {
  const unwrapped = tryUnwrapEscapedJson(rawText)
  if (unwrapped !== null) {
    return { ok: true, text: unwrapped }
  }
  const trimmed = rawText.trim()
  if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
    try {
      const parsed = JSON.parse(trimmed)
      if (typeof parsed === 'string') {
        return { ok: true, text: parsed }
      }
    } catch {
      // fall through
    }
  }
  return { ok: false, text: rawText, error: '当前内容不是可去转义的 JSON 字符串' }
}

/**
 * Convert a JSONPath like `$.users[0]["first-name"]` to a JS accessor like `data.users[0]["first-name"]`.
 */
export function toJsAccessorPath(jsonPath: string, rootVar = 'data'): string {
  if (!jsonPath || jsonPath === '$') return rootVar
  const chunkMatch = /^(.*)\[(\d+)\.\.(\d+)\]$/.exec(jsonPath)
  if (chunkMatch) {
    const base = toJsAccessorPath(chunkMatch[1] || '$', rootVar)
    const start = Number(chunkMatch[2])
    const end = Number(chunkMatch[3]) + 1
    return `${base}.slice(${start}, ${end})`
  }
  return jsonPath.replace(/^\$/, rootVar)
}

/**
 * Flatten a single nested object into dot-separated keys (up to maxDepth).
 */
export function flattenObjectRow(
  row: any,
  maxDepth = 3
): Record<string, any> {
  if (row === null || typeof row !== 'object' || Array.isArray(row)) {
    return { value: row }
  }
  const result: Record<string, any> = {}

  const visit = (obj: Record<string, any>, prefix: string, depth: number) => {
    for (const [key, val] of Object.entries(obj)) {
      const fullKey = prefix ? `${prefix}.${key}` : key
      if (
        depth < maxDepth &&
        val !== null &&
        typeof val === 'object' &&
        !Array.isArray(val) &&
        Object.keys(val).length > 0 &&
        Object.keys(val).length <= 30
      ) {
        visit(val, fullKey, depth + 1)
      } else {
        result[fullKey] = val
      }
    }
  }

  visit(row, '', 0)
  return result
}

export interface SmartValueInsights {
  embeddedJson?: string
  timestampLocal?: string
  timestampUtc?: string
  timestampUnit?: 'seconds' | 'milliseconds' | 'iso'
  url?: string
  color?: string
  jwt?: { header: Record<string, unknown>; payload: Record<string, unknown> }
}

function decodeBase64Url(segment: string): string | null {
  try {
    const padded = segment.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(segment.length / 4) * 4, '=')
    const binary = atob(padded)
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0))
    return new TextDecoder('utf-8').decode(bytes)
  } catch {
    return null
  }
}

/**
 * Inspect a primitive value and detect useful developer semantics:
 * embedded JSON string, Unix/ISO timestamps, URLs, CSS colors, and JWT tokens.
 */
export function analyzePrimitiveValue(value: unknown): SmartValueInsights {
  const insights: SmartValueInsights = {}

  if (typeof value === 'number' && Number.isFinite(value)) {
    // 10-digit Unix seconds (2001 ~ 2100)
    if (value >= 1_000_000_000 && value <= 4_102_444_800 && Number.isInteger(value)) {
      const date = new Date(value * 1000)
      if (!Number.isNaN(date.getTime())) {
        insights.timestampLocal = date.toLocaleString()
        insights.timestampUtc = date.toISOString()
        insights.timestampUnit = 'seconds'
      }
    } else if (value >= 1_000_000_000_000 && value <= 4_102_444_800_000 && Number.isInteger(value)) {
      // 13-digit Unix milliseconds
      const date = new Date(value)
      if (!Number.isNaN(date.getTime())) {
        insights.timestampLocal = date.toLocaleString()
        insights.timestampUtc = date.toISOString()
        insights.timestampUnit = 'milliseconds'
      }
    }
    return insights
  }

  if (typeof value !== 'string') return insights
  const trimmed = value.trim()
  if (!trimmed) return insights

  // Embedded JSON string
  if (
    trimmed.length >= 2 &&
    trimmed.length <= 2 * 1024 * 1024 &&
    ((trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']')))
  ) {
    try {
      const parsed = JSON.parse(trimmed)
      if (parsed !== null && typeof parsed === 'object') {
        insights.embeddedJson = JSON.stringify(parsed, null, 2)
      }
    } catch {
      // not valid JSON
    }
  }

  // URL detection
  if (/^https?:\/\/[^\s]+$/i.test(trimmed)) {
    insights.url = trimmed
  }

  // Hex / RGB color detection
  if (
    /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(trimmed) ||
    /^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\)$/i.test(trimmed)
  ) {
    insights.color = trimmed
  }

  // ISO 8601 date string
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?$/.test(trimmed)) {
    const date = new Date(trimmed)
    if (!Number.isNaN(date.getTime())) {
      insights.timestampLocal = date.toLocaleString()
      insights.timestampUtc = date.toISOString()
      insights.timestampUnit = 'iso'
    }
  }

  // JWT detection
  if (/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(trimmed)) {
    const parts = trimmed.split('.')
    const headerRaw = decodeBase64Url(parts[0])
    const payloadRaw = decodeBase64Url(parts[1])
    if (headerRaw && payloadRaw) {
      try {
        const header = JSON.parse(headerRaw)
        const payload = JSON.parse(payloadRaw)
        if (
          header &&
          typeof header === 'object' &&
          !Array.isArray(header) &&
          payload &&
          typeof payload === 'object' &&
          !Array.isArray(payload)
        ) {
          insights.jwt = { header, payload }
        }
      } catch {
        // not JWT
      }
    }
  }

  return insights
}
