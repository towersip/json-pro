import { createCipheriv, randomBytes } from 'node:crypto'
import { cp, mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createPackage } from '@electron/asar'

const projectRoot = path.resolve(fileURLToPath(new URL('..', import.meta.url)))
const outputDir = path.join(projectRoot, 'protected')
const stagingDir = await mkdtemp(path.join(os.tmpdir(), 'json-pro-protected-'))
const innerArchive = path.join(stagingDir, 'app-core.asar')

try {
  await mkdir(outputDir, { recursive: true })
  await rm(path.join(outputDir, 'app-core.asar.enc'), { force: true })
  await rm(path.join(outputDir, 'bootstrap.cjs'), { force: true })

  // Keep only production bundles in the encrypted archive. The renderer and
  // main/preload bundles are already self-contained after Vite builds them.
  await cp(path.join(projectRoot, 'dist'), path.join(stagingDir, 'dist'), { recursive: true })
  await cp(path.join(projectRoot, 'dist-electron'), path.join(stagingDir, 'dist-electron'), { recursive: true })
  await writeFile(
    path.join(stagingDir, 'package.json'),
    JSON.stringify({ type: 'module' }, null, 2),
    'utf8'
  )

  await createPackage(stagingDir, innerArchive)
  const plaintext = await readFile(innerArchive)
  const key = randomBytes(32)
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()])
  const authTag = cipher.getAuthTag()
  const encryptedPayload = Buffer.concat([
    Buffer.from('JPA1'),
    iv,
    authTag,
    ciphertext,
  ])

  const bootstrapTemplate = await readFile(path.join(projectRoot, 'electron/bootstrap.cjs'), 'utf8')
  const bootstrap = bootstrapTemplate.replace('__PAYLOAD_KEY__', key.toString('base64'))
  await writeFile(path.join(outputDir, 'bootstrap.cjs'), bootstrap, 'utf8')
  await writeFile(path.join(outputDir, 'app-core.asar.enc'), encryptedPayload)

  console.log(`Protected application payload generated (${Math.round(encryptedPayload.length / 1024)} KB).`)
} finally {
  await rm(stagingDir, { recursive: true, force: true })
}
