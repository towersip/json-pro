'use strict'

const crypto = require('node:crypto')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { app, dialog } = require('electron')
const { pathToFileURL } = require('node:url')

// Replaced with a per-build key by scripts/protect-app.mjs.
const PAYLOAD_KEY = Buffer.from('__PAYLOAD_KEY__', 'base64')
const PAYLOAD_FILE = 'app-core.asar.enc'
const RUNTIME_DIR_NAME = 'json-pro-runtime'

// The encrypted main bundle is loaded asynchronously. Capture macOS Finder
// open-file events immediately so the first file-open action is not lost
// before the real main process has registered its listener.
const pendingOpenFiles = []
globalThis.__JSON_PRO_PENDING_OPEN_FILES = pendingOpenFiles
app.on('open-file', (event, filePath) => {
  event.preventDefault()
  if (!globalThis.__JSON_PRO_MAIN_LOADED && typeof filePath === 'string') {
    pendingOpenFiles.push(filePath)
  }
})

function decryptPayload(encryptedPayload) {
  if (encryptedPayload.subarray(0, 4).toString('ascii') !== 'JPA1') {
    throw new Error('应用载荷格式无效')
  }

  const iv = encryptedPayload.subarray(4, 16)
  const authTag = encryptedPayload.subarray(16, 32)
  const ciphertext = encryptedPayload.subarray(32)
  const decipher = crypto.createDecipheriv('aes-256-gcm', PAYLOAD_KEY, iv)
  decipher.setAuthTag(authTag)
  return Buffer.concat([decipher.update(ciphertext), decipher.final()])
}

async function loadProtectedApplication() {
  const encryptedPath = path.join(process.resourcesPath, PAYLOAD_FILE)
  const encryptedPayload = await fs.readFile(encryptedPath)
  const payloadHash = crypto.createHash('sha256').update(encryptedPayload).digest('hex').slice(0, 16)
  const runtimeDir = path.join(os.tmpdir(), RUNTIME_DIR_NAME, `${payloadHash}-${process.pid}`)
  const runtimeArchive = path.join(runtimeDir, 'app-core.asar')

  await fs.mkdir(runtimeDir, { recursive: true })
  const decryptedPayload = decryptPayload(encryptedPayload)
  await fs.writeFile(runtimeArchive, decryptedPayload, { flag: 'wx' })

  // The actual main process remains an ESM bundle. Loading it from the
  // decrypted ASAR keeps the installed app.asar limited to this bootstrap.
  await import(pathToFileURL(path.join(runtimeArchive, 'dist-electron/main.js')).href)

  // Best-effort cleanup. A subsequent launch also gets a new PID-specific
  // directory, so an interrupted process cannot overwrite a live runtime.
  app.once('will-quit', () => {
    fs.rm(runtimeDir, { recursive: true, force: true }).catch(() => {})
  })
}

loadProtectedApplication().catch((error) => {
  const message = error instanceof Error ? error.message : String(error)
  if (app.isReady()) {
    dialog.showErrorBox('JSON Pro 启动失败', `无法加载加密应用载荷：${message}`)
  }
  app.exit(1)
})
