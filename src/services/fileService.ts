export function formatFileSize(bytes: number): string {
  if (bytes === 0) return '0 B'
  const k = 1024
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB']
  const i = Math.floor(Math.log(bytes) / Math.log(k))
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i]
}

export async function openFile(): Promise<{ fileName: string; content: string; filePath?: string; size: number; isJsonL: boolean } | null> {
  // If running in Electron
  if (window.electronAPI) {
    const dialogRes = await window.electronAPI.openFileDialog()
    if (dialogRes.canceled || dialogRes.filePaths.length === 0) {
      return null
    }
    const filePath = dialogRes.filePaths[0]
    const fileName = filePath.split('/').pop() || 'file.json'
    const isJsonL = fileName.endsWith('.jsonl') || fileName.endsWith('.ndjson')

    const fileRes = await window.electronAPI.readFile(filePath)
    if (!fileRes.success || fileRes.content === undefined) {
      throw new Error(fileRes.error || '无法读取文件')
    }

    return {
      fileName,
      filePath,
      content: fileRes.content,
      size: fileRes.size || fileRes.content.length,
      isJsonL,
    }
  }

  // Browser fallback using input[type="file"]
  return new Promise((resolve, reject) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = '.json,.jsonl,.txt,.ndjson,.geojson'
    input.onchange = async (e: any) => {
      const file = e.target.files?.[0]
      if (!file) {
        resolve(null)
        return
      }
      const isJsonL = file.name.endsWith('.jsonl') || file.name.endsWith('.ndjson')
      const reader = new FileReader()
      reader.onload = (event) => {
        const content = event.target?.result as string
        resolve({
          fileName: file.name,
          content,
          size: file.size,
          isJsonL,
        })
      }
      reader.onerror = () => reject(new Error('文件读取失败'))
      reader.readAsText(file)
    }
    input.click()
  })
}

export async function saveFile(content: string, defaultName = 'export.json'): Promise<boolean> {
  if (window.electronAPI) {
    const dialogRes = await window.electronAPI.saveFileDialog(defaultName)
    if (dialogRes.canceled || !dialogRes.filePath) {
      return false
    }
    const saveRes = await window.electronAPI.saveFile(dialogRes.filePath, content)
    return saveRes.success
  }

  // Browser download fallback
  const blob = new Blob([content], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = defaultName
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
  return true
}

export function exportToCsv(data: any[]): string {
  if (!Array.isArray(data) || data.length === 0) return ''
  
  // Extract all unique column headers
  const headers = Array.from(
    new Set(
      data.reduce((acc: string[], item: any) => {
        if (item && typeof item === 'object') {
          return acc.concat(Object.keys(item))
        }
        return acc
      }, [])
    )
  )

  const rows = [headers.join(',')]

  for (const item of data) {
    const row = headers.map((header) => {
      let val = item?.[header]
      if (val === undefined || val === null) return '""'
      if (typeof val === 'object') val = JSON.stringify(val)
      const str = String(val).replace(/"/g, '""')
      return `"${str}"`
    })
    rows.push(row.join(','))
  }

  return rows.join('\n')
}

export function formatJson(jsonString: string, indent = 2): string {
  try {
    const parsed = JSON.parse(jsonString)
    return JSON.stringify(parsed, null, indent)
  } catch {
    return jsonString
  }
}

export function minifyJson(jsonString: string): string {
  try {
    const parsed = JSON.parse(jsonString)
    return JSON.stringify(parsed)
  } catch {
    return jsonString
  }
}
