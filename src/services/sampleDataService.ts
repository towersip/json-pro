export function generateSampleJson(sizeType: 'small' | 'medium' | 'large' | 'massive' | 'jsonl'): string {
  if (sizeType === 'small') {
    const data = {
      app: 'JSON Pro',
      version: '1.0.0 Rust',
      description: '全平台高性能大文件 JSON 查看器与多维分析套件',
      features: [
        'Rust 原生 1GB+ 磁盘流式扫描与搜索',
        '虚拟化高性能树形渲染 (Virtual Tree)',
        '大数组自动分页切片 (Array Chunking)',
        'JSONPath 毫秒级异步查询',
        '多维表格视图与 CSV 导出',
        '离线 Monaco 源码高亮编辑器',
        'GitHub Releases 版本检测与自动更新'
      ],
      systemInfo: {
        platforms: ['macOS', 'Windows', 'Web'],
        engine: 'Rust + Tauri v2 + React 18 + Web Worker',
        optimizedFor: 'Apple Silicon, Intel x64, Windows x64/ARM64'
      },
      sampleMetrics: {
        maxSupportedFileSize: '1GB+',
        fpsTarget: 60,
        renderEngine: 'TanStack Virtualized DOM'
      },
      authors: [
        { name: 'lileyi', role: 'Lead Architect', email: 'admin@lileyi.de', github: 'https://github.com/945967063' },
        { name: 'Antigravity AI', role: 'AI Pair Programmer', active: true }
      ]
    }
    return JSON.stringify(data, null, 2)
  }

  if (sizeType === 'medium') {
    // Approx 1MB dataset (2,000 products)
    const categories = ['Electronics', 'Home & Kitchen', 'Books', 'Clothing', 'Sports', 'Automotive']
    const tags = ['sale', 'popular', 'new', 'featured', 'prime', 'best-seller', 'discount']
    const products = []

    for (let i = 1; i <= 2000; i++) {
      products.push({
        id: `PROD-${10000 + i}`,
        sku: `SKU-${Math.random().toString(36).substring(2, 9).toUpperCase()}`,
        name: `Ultra Performance Device Model ${i}`,
        category: categories[i % categories.length],
        price: +(Math.random() * 800 + 19.9).toFixed(2),
        inStock: i % 7 !== 0,
        inventory: Math.floor(Math.random() * 500),
        rating: +(Math.random() * 2 + 3).toFixed(1),
        tags: [tags[i % tags.length], tags[(i + 2) % tags.length]],
        specifications: {
          weightGrams: Math.floor(Math.random() * 2000 + 100),
          dimensions: {
            widthMm: Math.floor(Math.random() * 300 + 50),
            heightMm: Math.floor(Math.random() * 400 + 100),
            depthMm: Math.floor(Math.random() * 50 + 10)
          },
          warrantyMonths: (i % 3 + 1) * 12,
          certifications: ['CE', 'FCC', 'RoHS']
        },
        salesHistory: [
          { month: '2026-01', units: Math.floor(Math.random() * 100) },
          { month: '2026-02', units: Math.floor(Math.random() * 120) },
          { month: '2026-03', units: Math.floor(Math.random() * 150) }
        ]
      })
    }

    return JSON.stringify({ total: products.length, timestamp: new Date().toISOString(), products }, null, 2)
  }

  if (sizeType === 'large') {
    // Approx 10MB dataset (15,000 user logs)
    const actions = ['USER_LOGIN', 'PAGE_VIEW', 'ITEM_CLICK', 'ADD_TO_CART', 'PURCHASE', 'SEARCH_QUERY', 'LOGOUT']
    const browsers = ['Safari 18.0', 'Chrome 128.0', 'Firefox 130.0', 'Edge 128.0']
    const cities = ['Beijing', 'Shanghai', 'Shenzhen', 'Hangzhou', 'Chengdu', 'Tokyo', 'San Francisco', 'London']
    const logs = []

    for (let i = 1; i <= 15000; i++) {
      logs.push({
        eventId: `evt_${Date.now()}_${i}`,
        userId: `usr_${Math.floor(i / 3) + 1}`,
        sessionId: `sess_${Math.random().toString(36).substring(2, 10)}`,
        action: actions[i % actions.length],
        timestamp: new Date(Date.now() - i * 15000).toISOString(),
        device: {
          os: i % 2 === 0 ? 'macOS' : 'iOS',
          browser: browsers[i % browsers.length],
          ipAddress: `192.168.${i % 255}.${(i * 3) % 255}`,
          geo: {
            city: cities[i % cities.length],
            latitude: +(30.0 + (i % 100) * 0.1).toFixed(4),
            longitude: +(110.0 + (i % 100) * 0.1).toFixed(4)
          }
        },
        payload: {
          durationMs: Math.floor(Math.random() * 3500 + 50),
          statusCode: i % 100 === 0 ? 500 : 200,
          responseBytes: Math.floor(Math.random() * 50000 + 500),
          isSuccess: i % 100 !== 0
        }
      })
    }

    return JSON.stringify({ count: logs.length, generatedAt: new Date().toISOString(), logs }, null, 2)
  }

  if (sizeType === 'massive') {
    // Approx 30MB+ dataset (50,000 items)
    const items = []
    for (let i = 1; i <= 50000; i++) {
      items.push({
        index: i,
        guid: `guid-${i}-${Math.random().toString(36).slice(2, 8)}`,
        isActive: i % 2 === 0,
        balance: +(Math.random() * 10000).toFixed(2),
        age: 20 + (i % 50),
        name: `User Sample Profile ${i}`,
        company: `Corporation ${i % 100}`,
        email: `user${i}@example.com`,
        phone: `+86 13800${String(i % 10000).padStart(4, '0')}`,
        address: `${i} Modern Tech Blvd, Suite ${i % 500}`,
        registered: new Date(Date.now() - i * 3600000).toISOString(),
        score: +(Math.random() * 100).toFixed(1)
      })
    }
    return JSON.stringify({ title: 'Massive Dataset Benchmark', size: items.length, items }, null, 2)
  }

  if (sizeType === 'jsonl') {
    // JSON Lines (JSONL) dataset
    const lines = []
    for (let i = 1; i <= 5000; i++) {
      lines.push(
        JSON.stringify({
          line: i,
          level: i % 50 === 0 ? 'ERROR' : i % 10 === 0 ? 'WARN' : 'INFO',
          timestamp: new Date(Date.now() - (5000 - i) * 2000).toISOString(),
          message: `Worker thread process event chunk #${i} completed successfully`,
          meta: {
            threadId: (i % 8) + 1,
            memoryUsageMb: +(50 + (i % 20) * 1.5).toFixed(1),
            cpuPercent: +(Math.random() * 40 + 5).toFixed(1)
          }
        })
      )
    }
    return lines.join('\n')
  }

  return '{}'
}
