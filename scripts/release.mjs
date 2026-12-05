#!/usr/bin/env node
/**
 * Synchronize release version across package.json, src-tauri/Cargo.toml,
 * and src-tauri/tauri.conf.json.
 *
 * Usage:
 *   npm run release:bump -- 1.0.1
 */

import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const rootDir = path.resolve(fileURLToPath(new URL('..', import.meta.url)))
const rawArg = process.argv[2]?.trim()

if (!rawArg) {
  console.error('用法: npm run release:bump -- <semver 版本号，例如 1.0.1>')
  process.exit(1)
}

const nextVersion = rawArg.replace(/^v/i, '')
if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(nextVersion)) {
  console.error(`无效的 SemVer 版本号: "${rawArg}"（示例：1.0.1 或 1.2.0-beta.1）`)
  process.exit(1)
}

async function updateJsonFile(relPath) {
  const fullPath = path.join(rootDir, relPath)
  const text = await fs.readFile(fullPath, 'utf8')
  const json = JSON.parse(text)
  const prev = json.version
  json.version = nextVersion
  await fs.writeFile(fullPath, `${JSON.stringify(json, null, 2)}\n`, 'utf8')
  return prev
}

async function updateCargoToml(relPath) {
  const fullPath = path.join(rootDir, relPath)
  const text = await fs.readFile(fullPath, 'utf8')
  let prev = 'unknown'
  const updated = text.replace(
    /(\[package\][\s\S]*?^version\s*=\s*")([^"]+)(")/m,
    (_m, prefix, oldVer, suffix) => {
      prev = oldVer
      return `${prefix}${nextVersion}${suffix}`
    }
  )
  if (prev === 'unknown') {
    throw new Error(`无法在 ${relPath} 中定位 [package] version 字段`)
  }
  await fs.writeFile(fullPath, updated, 'utf8')
  return prev
}

const prevPkg = await updateJsonFile('package.json')
const prevTauri = await updateJsonFile('src-tauri/tauri.conf.json')
const prevCargo = await updateCargoToml('src-tauri/Cargo.toml')

console.log(`✅ 版本号已同步更新至 ${nextVersion}:`)
console.log(`   - package.json:            ${prevPkg} -> ${nextVersion}`)
console.log(`   - src-tauri/tauri.conf.json: ${prevTauri} -> ${nextVersion}`)
console.log(`   - src-tauri/Cargo.toml:      ${prevCargo} -> ${nextVersion}`)
console.log('')
console.log('接下来执行以下命令即可触发 GitHub Actions 自动打包 macOS & Windows 并发布更新:')
console.log(`   git add package.json src-tauri/Cargo.toml src-tauri/tauri.conf.json src-tauri/Cargo.lock`)
console.log(`   git commit -m "chore(release): v${nextVersion}"`)
console.log(`   git tag v${nextVersion}`)
console.log(`   git push origin main --tags`)
