import { execFile } from 'child_process'
import { promises as fs } from 'fs'
import path from 'path'
import os from 'os'
import type { JavaRuntime } from '@shared/types'

const JAVA_EXE = process.platform === 'win32' ? 'java.exe' : 'java'

function parseJavaVersionOutput(output: string): { version: string; majorVersion: number; vendor?: string } | null {
  const versionMatch = output.match(/version\s+"([^"]+)"/i)
  if (!versionMatch) return null

  const version = versionMatch[1]
  let majorVersion = 0
  if (version.startsWith('1.')) {
    const parts = version.split('.')
    majorVersion = Number(parts[1] ?? 0)
  } else {
    const parts = version.split(/[._-]/g)
    majorVersion = Number(parts[0] ?? 0)
  }

  if (!Number.isFinite(majorVersion) || majorVersion <= 0) {
    return null
  }

  let vendor: string | undefined
  const lower = output.toLowerCase()
  if (lower.includes('temurin') || lower.includes('adoptium')) vendor = 'Eclipse Temurin'
  else if (lower.includes('zulu')) vendor = 'Azul Zulu'
  else if (lower.includes('corretto')) vendor = 'Amazon Corretto'
  else if (lower.includes('microsoft')) vendor = 'Microsoft OpenJDK'
  else if (lower.includes('graalvm')) vendor = 'GraalVM'
  else if (lower.includes('hotspot') || lower.includes('oracle')) vendor = 'Oracle / OpenJDK'

  return { version, majorVersion, vendor }
}

export async function inspectJavaBinary(javaPath: string): Promise<JavaRuntime | null> {
  return new Promise((resolve) => {
    execFile(javaPath, ['-version'], { timeout: 5000, windowsHide: true }, (error, stdout, stderr) => {
      if (error) {
        resolve(null)
        return
      }
      const combined = `${stdout}\n${stderr}`
      const parsed = parseJavaVersionOutput(combined)
      if (!parsed) {
        resolve(null)
        return
      }
      resolve({
        path: path.resolve(javaPath),
        version: parsed.version,
        majorVersion: parsed.majorVersion,
        vendor: parsed.vendor
      })
    })
  })
}

async function scanDirectoryForJava(rootDir: string, maxDepth = 3): Promise<string[]> {
  const found: string[] = []
  async function walk(dir: string, depth: number): Promise<void> {
    if (depth > maxDepth) return
    let entries
    try {
      entries = await fs.readdir(dir, { withFileTypes: true })
    } catch {
      return
    }

    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        if (entry.name.toLowerCase() === 'bin') {
          const candidate = path.join(fullPath, JAVA_EXE)
          try {
            await fs.access(candidate)
            found.push(candidate)
          } catch {
            // ignore
          }
        } else {
          await walk(fullPath, depth + 1)
        }
      }
    }
  }
  await walk(rootDir, 0)
  return found
}

export async function detectJavaRuntimes(): Promise<JavaRuntime[]> {
  const candidatePaths = new Set<string>()

  if (process.env.JAVA_HOME) {
    candidatePaths.add(path.join(process.env.JAVA_HOME, 'bin', JAVA_EXE))
  }

  // PATH 中的 java
  const pathEnv = process.env.PATH ?? ''
  for (const dir of pathEnv.split(path.delimiter)) {
    if (!dir) continue
    const candidate = path.join(dir, JAVA_EXE)
    try {
      await fs.access(candidate)
      candidatePaths.add(candidate)
    } catch {
      // ignore
    }
  }

  // Windows 常見 JDK 安裝目錄
  const searchRoots: string[] = []
  if (process.platform === 'win32') {
    const pf = process.env['ProgramFiles'] ?? 'C:\\Program Files'
    const pf86 = process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)'
    const localAppData = process.env['LOCALAPPDATA'] ?? path.join(os.homedir(), 'AppData', 'Local')
    searchRoots.push(
      path.join(pf, 'Java'),
      path.join(pf, 'Eclipse Adoptium'),
      path.join(pf, 'AdoptOpenJDK'),
      path.join(pf, 'Zulu'),
      path.join(pf, 'Amazon Corretto'),
      path.join(pf, 'Microsoft'),
      path.join(pf, 'BellSoft'),
      path.join(pf, 'Semeru'),
      path.join(pf86, 'Java'),
      path.join(localAppData, 'Programs', 'Eclipse Adoptium'),
      path.join(os.homedir(), '.jdks')
    )
  } else {
    searchRoots.push('/usr/lib/jvm', '/Library/Java/JavaVirtualMachines', path.join(os.homedir(), '.sdkman', 'candidates', 'java'))
  }

  const scanResults = await Promise.all(searchRoots.map((root) => scanDirectoryForJava(root, 3)))
  for (const list of scanResults) {
    for (const p of list) {
      candidatePaths.add(p)
    }
  }

  const inspected = await Promise.all(Array.from(candidatePaths).map((p) => inspectJavaBinary(p)))
  const deduped = new Map<string, JavaRuntime>()

  for (const item of inspected) {
    if (!item) continue
    const normalizedKey = process.platform === 'win32' ? item.path.toLowerCase() : item.path
    if (!deduped.has(normalizedKey)) {
      deduped.set(normalizedKey, item)
    }
  }

  return Array.from(deduped.values()).sort((a, b) => {
    if (b.majorVersion !== a.majorVersion) return b.majorVersion - a.majorVersion
    return b.version.localeCompare(a.version)
  })
}
