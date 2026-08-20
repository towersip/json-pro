import { DiffResult } from '../types'

function getObjectPath(currentPath: string, key: string): string {
  if (/^[A-Za-z_$][\w$]*$/.test(key)) {
    return currentPath === '$' ? `$.${key}` : `${currentPath}.${key}`
  }
  return `${currentPath}[${JSON.stringify(key)}]`
}

export function computeJsonDiff(left: any, right: any): DiffResult[] {
  const results: DiffResult[] = []

  function compare(l: any, r: any, currentPath: string, depth: number) {
    if (l === r) {
      results.push({
        path: currentPath,
        type: 'unchanged',
        leftVal: l,
        rightVal: r,
        depth,
      })
      return
    }

    if (l === undefined && r !== undefined) {
      results.push({
        path: currentPath,
        type: 'added',
        rightVal: r,
        depth,
      })
      return
    }

    if (l !== undefined && r === undefined) {
      results.push({
        path: currentPath,
        type: 'removed',
        leftVal: l,
        depth,
      })
      return
    }

    const typeL = typeof l
    const typeR = typeof r

    if (typeL !== typeR || l === null || r === null || typeL !== 'object') {
      results.push({
        path: currentPath,
        type: 'modified',
        leftVal: l,
        rightVal: r,
        depth,
      })
      return
    }

    // Both are objects / arrays
    const isArrayL = Array.isArray(l)
    const isArrayR = Array.isArray(r)

    if (isArrayL !== isArrayR) {
      results.push({
        path: currentPath,
        type: 'modified',
        leftVal: l,
        rightVal: r,
        depth,
      })
      return
    }

    if (isArrayL) {
      const maxLen = Math.max(l.length, r.length)
      for (let i = 0; i < maxLen; i++) {
        const itemPath = `${currentPath}[${i}]`
        compare(l[i], r[i], itemPath, depth + 1)
      }
    } else {
      const allKeys = Array.from(new Set([...Object.keys(l), ...Object.keys(r)]))
      for (const k of allKeys) {
        const itemPath = getObjectPath(currentPath, k)
        compare(l[k], r[k], itemPath, depth + 1)
      }
    }
  }

  compare(left, right, '$', 0)
  return results
}
