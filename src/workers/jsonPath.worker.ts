import { JSONPath } from 'jsonpath-plus'
import { buildFlatNodes } from './jsonParser.worker'

self.onmessage = (e: MessageEvent) => {
  const { type, payload } = e.data

  if (type === 'EXECUTE_JSONPATH') {
    const { json, path, requestId } = payload
    const startTime = performance.now()

    try {
      if (!path || path.trim() === '' || path.trim() === '$') {
        self.postMessage({
          type: 'JSONPATH_SUCCESS',
          requestId,
          payload: {
            result: json,
            flatNodes: buildFlatNodes(json, new Set(['$']), 1),
            matchCount: Array.isArray(json) ? json.length : 1,
            timeMs: Math.round(performance.now() - startTime),
            path,
          },
        })
        return
      }

      const result = JSONPath({
        path: path.trim(),
        json,
      })

      const matchCount = Array.isArray(result) ? result.length : (result !== undefined ? 1 : 0)
      const flatNodes = buildFlatNodes(result, new Set(['$']), 1)
      const timeMs = Math.round(performance.now() - startTime)

      self.postMessage({
        type: 'JSONPATH_SUCCESS',
        requestId,
        payload: {
          result,
          flatNodes,
          matchCount,
          timeMs,
          path,
        },
      })
    } catch (err: any) {
      self.postMessage({
        type: 'JSONPATH_ERROR',
        requestId,
        payload: {
          error: err?.message || 'JSONPath 语法错误',
          path,
        },
      })
    }
  }
}
