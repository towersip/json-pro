import { SchemaLanguage } from '../types'

interface InferredType {
  kind: 'primitive' | 'object' | 'array' | 'union' | 'any'
  primitive?: 'string' | 'number' | 'integer' | 'boolean' | 'null'
  properties?: Map<string, { type: InferredType; optional: boolean }>
  elementType?: InferredType
  variants?: InferredType[]
}

const MAX_SAMPLE_ITEMS = 120
const MAX_SCHEMA_DEPTH = 10

function isInteger(n: number): boolean {
  return Number.isInteger(n)
}

function mergeTypes(a: InferredType, b: InferredType): InferredType {
  if (a.kind === 'any') return b
  if (b.kind === 'any') return a

  if (a.kind === 'primitive' && b.kind === 'primitive') {
    if (a.primitive === b.primitive) return a
    if ((a.primitive === 'integer' && b.primitive === 'number') || (a.primitive === 'number' && b.primitive === 'integer')) {
      return { kind: 'primitive', primitive: 'number' }
    }
    return { kind: 'union', variants: [a, b] }
  }

  if (a.kind === 'object' && b.kind === 'object') {
    const mergedProps = new Map<string, { type: InferredType; optional: boolean }>()
    const aProps = a.properties || new Map()
    const bProps = b.properties || new Map()

    for (const [k, v] of aProps.entries()) {
      if (bProps.has(k)) {
        const bv = bProps.get(k)!
        mergedProps.set(k, {
          type: mergeTypes(v.type, bv.type),
          optional: v.optional || bv.optional,
        })
      } else {
        mergedProps.set(k, { type: v.type, optional: true })
      }
    }

    for (const [k, bv] of bProps.entries()) {
      if (!aProps.has(k)) {
        mergedProps.set(k, { type: bv.type, optional: true })
      }
    }

    return { kind: 'object', properties: mergedProps }
  }

  if (a.kind === 'array' && b.kind === 'array') {
    return {
      kind: 'array',
      elementType: mergeTypes(a.elementType || { kind: 'any' }, b.elementType || { kind: 'any' }),
    }
  }

  // Flatten unions
  const listA = a.kind === 'union' ? a.variants || [] : [a]
  const listB = b.kind === 'union' ? b.variants || [] : [b]
  const combined: InferredType[] = [...listA]

  for (const item of listB) {
    let merged = false
    for (let i = 0; i < combined.length; i++) {
      const existing = combined[i]
      if (existing.kind === item.kind) {
        if (existing.kind === 'primitive') {
          if (existing.primitive === item.primitive) {
            merged = true
            break
          }
          if (
            (existing.primitive === 'integer' && item.primitive === 'number') ||
            (existing.primitive === 'number' && item.primitive === 'integer')
          ) {
            combined[i] = { kind: 'primitive', primitive: 'number' }
            merged = true
            break
          }
        } else if (existing.kind === 'object' || existing.kind === 'array') {
          combined[i] = mergeTypes(existing, item)
          merged = true
          break
        }
      }
    }
    if (!merged) combined.push(item)
  }

  if (combined.length === 1) return combined[0]
  return { kind: 'union', variants: combined }
}

function inferType(value: unknown, depth = 0): InferredType {
  if (depth > MAX_SCHEMA_DEPTH) return { kind: 'any' }
  if (value === null || value === undefined) return { kind: 'primitive', primitive: 'null' }
  if (typeof value === 'string') return { kind: 'primitive', primitive: 'string' }
  if (typeof value === 'boolean') return { kind: 'primitive', primitive: 'boolean' }
  if (typeof value === 'number') {
    return { kind: 'primitive', primitive: isInteger(value) ? 'integer' : 'number' }
  }

  if (Array.isArray(value)) {
    if (value.length === 0) {
      return { kind: 'array', elementType: { kind: 'any' } }
    }
    const sampleCount = Math.min(value.length, MAX_SAMPLE_ITEMS)
    let elemType: InferredType = inferType(value[0], depth + 1)
    for (let i = 1; i < sampleCount; i++) {
      elemType = mergeTypes(elemType, inferType(value[i], depth + 1))
    }
    return { kind: 'array', elementType: elemType }
  }

  if (typeof value === 'object') {
    const props = new Map<string, { type: InferredType; optional: boolean }>()
    const entries = Object.entries(value as Record<string, unknown>).slice(0, 120)
    for (const [key, val] of entries) {
      props.set(key, { type: inferType(val, depth + 1), optional: false })
    }
    return { kind: 'object', properties: props }
  }

  return { kind: 'any' }
}

function toPascalCase(name: string): string {
  const cleaned = name
    .replace(/[^A-Za-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join('')
  if (!cleaned) return 'Item'
  return /^\d/.test(cleaned) ? `Item${cleaned}` : cleaned
}

function formatTsKey(key: string): string {
  return /^[A-Za-z_$][\w$]*$/.test(key) ? key : JSON.stringify(key)
}

function generateTypeScript(rootType: InferredType, rootName = 'Root'): string {
  const definitions: string[] = []
  const usedNames = new Set<string>()

  const claimName = (preferred: string): string => {
    let base = toPascalCase(preferred)
    if (!usedNames.has(base)) {
      usedNames.add(base)
      return base
    }
    let idx = 2
    while (usedNames.has(`${base}${idx}`)) idx++
    const next = `${base}${idx}`
    usedNames.add(next)
    return next
  }

  const renderType = (node: InferredType, hintName: string): string => {
    if (node.kind === 'any') return 'unknown'
    if (node.kind === 'primitive') {
      if (node.primitive === 'integer') return 'number'
      return node.primitive || 'unknown'
    }
    if (node.kind === 'union') {
      const parts = (node.variants || []).map((v) => renderType(v, hintName))
      return Array.from(new Set(parts)).join(' | ') || 'unknown'
    }
    if (node.kind === 'array') {
      const singularHint = hintName.endsWith('s') && hintName.length > 2 ? hintName.slice(0, -1) : `${hintName}Item`
      const inner = renderType(node.elementType || { kind: 'any' }, singularHint)
      return inner.includes(' | ') ? `(${inner})[]` : `${inner}[]`
    }
    if (node.kind === 'object') {
      const props = node.properties || new Map()
      if (props.size === 0) return 'Record<string, unknown>'
      const ifaceName = claimName(hintName)
      const lines: string[] = []
      for (const [k, info] of props.entries()) {
        const propType = renderType(info.type, k)
        lines.push(`  ${formatTsKey(k)}${info.optional ? '?' : ''}: ${propType};`)
      }
      definitions.push(`export interface ${ifaceName} {\n${lines.join('\n')}\n}`)
      return ifaceName
    }
    return 'unknown'
  }

  const needsRootAlias = rootType.kind !== 'object' || (rootType.properties?.size ?? 0) === 0
  const reservedRootAlias = needsRootAlias ? claimName(rootName) : null
  const rootExpr = renderType(rootType, rootName)
  if (reservedRootAlias) {
    definitions.push(`export type ${reservedRootAlias} = ${rootExpr};`)
  }
  return definitions.reverse().join('\n\n')
}

function toJsonSchemaNode(node: InferredType): Record<string, unknown> {
  if (node.kind === 'any') return {}
  if (node.kind === 'primitive') {
    return { type: node.primitive || 'string' }
  }
  if (node.kind === 'array') {
    return {
      type: 'array',
      items: toJsonSchemaNode(node.elementType || { kind: 'any' }),
    }
  }
  if (node.kind === 'object') {
    const props = node.properties || new Map()
    const properties: Record<string, unknown> = {}
    const required: string[] = []
    for (const [k, info] of props.entries()) {
      properties[k] = toJsonSchemaNode(info.type)
      if (!info.optional) required.push(k)
    }
    const schema: Record<string, unknown> = {
      type: 'object',
      properties,
    }
    if (required.length > 0) schema.required = required
    return schema
  }
  if (node.kind === 'union') {
    const variants = node.variants || []
    const allPrimitive = variants.every((v) => v.kind === 'primitive')
    if (allPrimitive) {
      return { type: Array.from(new Set(variants.map((v) => v.primitive))) }
    }
    return { anyOf: variants.map((v) => toJsonSchemaNode(v)) }
  }
  return {}
}

function generateJsonSchema(rootType: InferredType, title = 'Root'): string {
  const schema = {
    $schema: 'http://json-schema.org/draft-07/schema#',
    title,
    ...toJsonSchemaNode(rootType),
  }
  return JSON.stringify(schema, null, 2)
}

function generateGoStruct(rootType: InferredType, rootName = 'Root'): string {
  const definitions: string[] = []
  const usedNames = new Set<string>()

  const claimName = (preferred: string): string => {
    let base = toPascalCase(preferred)
    if (!usedNames.has(base)) {
      usedNames.add(base)
      return base
    }
    let idx = 2
    while (usedNames.has(`${base}${idx}`)) idx++
    const next = `${base}${idx}`
    usedNames.add(next)
    return next
  }

  const renderGoType = (node: InferredType, hintName: string): string => {
    if (node.kind === 'any') return 'any'
    if (node.kind === 'primitive') {
      switch (node.primitive) {
        case 'string':
          return 'string'
        case 'integer':
          return 'int64'
        case 'number':
          return 'float64'
        case 'boolean':
          return 'bool'
        case 'null':
          return 'any'
        default:
          return 'any'
      }
    }
    if (node.kind === 'union') {
      const nonNull = (node.variants || []).filter((v) => !(v.kind === 'primitive' && v.primitive === 'null'))
      if (nonNull.length === 1) {
        const inner = renderGoType(nonNull[0], hintName)
        return inner === 'any' || inner.startsWith('[]') || inner.startsWith('map[') ? inner : `*${inner}`
      }
      return 'any'
    }
    if (node.kind === 'array') {
      const singularHint = hintName.endsWith('s') && hintName.length > 2 ? hintName.slice(0, -1) : `${hintName}Item`
      return `[]${renderGoType(node.elementType || { kind: 'any' }, singularHint)}`
    }
    if (node.kind === 'object') {
      const props = node.properties || new Map()
      if (props.size === 0) return 'map[string]any'
      const structName = claimName(hintName)
      const lines: string[] = []
      const usedFields = new Set<string>()
      for (const [k, info] of props.entries()) {
        let fieldName = toPascalCase(k)
        if (usedFields.has(fieldName)) {
          let i = 2
          while (usedFields.has(`${fieldName}${i}`)) i++
          fieldName = `${fieldName}${i}`
        }
        usedFields.add(fieldName)
        const goType = renderGoType(info.type, k)
        const omitempty = info.optional ? ',omitempty' : ''
        const safeTagKey = k.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/`/g, '')
        lines.push(`\t${fieldName} ${goType} \`json:"${safeTagKey}${omitempty}"\``)
      }
      definitions.push(`type ${structName} struct {\n${lines.join('\n')}\n}`)
      return structName
    }
    return 'any'
  }

  const needsRootAlias = rootType.kind !== 'object' || (rootType.properties?.size ?? 0) === 0
  const reservedRootAlias = needsRootAlias ? claimName(rootName) : null
  const rootExpr = renderGoType(rootType, rootName)
  if (reservedRootAlias) {
    definitions.push(`type ${reservedRootAlias} ${rootExpr}`)
  }
  return `package model\n\n${definitions.reverse().join('\n\n')}`
}

export function generateSchemaCode(
  data: unknown,
  language: SchemaLanguage,
  rootName = 'Root'
): string {
  const inferred = inferType(data, 0)
  switch (language) {
    case 'typescript':
      return generateTypeScript(inferred, rootName)
    case 'json-schema':
      return generateJsonSchema(inferred, rootName)
    case 'go':
      return generateGoStruct(inferred, rootName)
  }
}
