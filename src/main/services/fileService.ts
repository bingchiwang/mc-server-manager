import { promises as fs } from 'fs'
import path from 'path'
import type { FileEntry, ServerInstance } from '@shared/types'
import { resolveSafeChildPath } from './instanceStore'

const MAX_EDITABLE_BYTES = 2 * 1024 * 1024 // 2 MB

export async function listInstanceFiles(instance: ServerInstance, relativeDir = ''): Promise<FileEntry[]> {
  const targetDir = resolveSafeChildPath(instance.directory, relativeDir)
  const dirents = await fs.readdir(targetDir, { withFileTypes: true })
  const entries: FileEntry[] = []

  for (const dirent of dirents) {
    const fullPath = path.join(targetDir, dirent.name)
    try {
      const stat = await fs.stat(fullPath)
      const rel = path.relative(instance.directory, fullPath).replace(/\\/g, '/')
      entries.push({
        name: dirent.name,
        relativePath: rel,
        isDirectory: dirent.isDirectory(),
        sizeBytes: dirent.isDirectory() ? 0 : stat.size,
        modifiedAt: stat.mtime.toISOString()
      })
    } catch {
      // skip inaccessible entries
    }
  }

  return entries.sort((a, b) => {
    if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1
    return a.name.localeCompare(b.name)
  })
}

export async function readInstanceTextFile(
  instance: ServerInstance,
  relativePath: string
): Promise<{ content: string; sizeBytes: number }> {
  const targetPath = resolveSafeChildPath(instance.directory, relativePath)
  const stat = await fs.stat(targetPath)
  if (stat.isDirectory()) {
    throw new Error('無法以文字編輯器開啟資料夾')
  }
  if (stat.size > MAX_EDITABLE_BYTES) {
    throw new Error('檔案超過 2 MB，不建議於內建編輯器直接開啟')
  }

  const buf = await fs.readFile(targetPath)
  // 簡易二進位檔案檢查（前 4KB 含 NUL byte 視為二進位）
  const sampleLen = Math.min(buf.length, 4096)
  for (let i = 0; i < sampleLen; i++) {
    if (buf[i] === 0) {
      throw new Error('此檔案為二進位格式（非純文字），無法於編輯器開啟')
    }
  }

  return {
    content: buf.toString('utf-8'),
    sizeBytes: stat.size
  }
}

export async function writeInstanceTextFile(
  instance: ServerInstance,
  relativePath: string,
  content: string
): Promise<void> {
  const targetPath = resolveSafeChildPath(instance.directory, relativePath)
  await fs.writeFile(targetPath, content, 'utf-8')
}

export async function createInstanceFolder(instance: ServerInstance, relativePath: string): Promise<void> {
  const targetPath = resolveSafeChildPath(instance.directory, relativePath)
  await fs.mkdir(targetPath, { recursive: true })
}

export async function renameInstancePath(
  instance: ServerInstance,
  oldRelativePath: string,
  newName: string
): Promise<void> {
  if (!newName.trim() || newName.includes('/') || newName.includes('\\')) {
    throw new Error('無效的新名稱')
  }
  const oldFull = resolveSafeChildPath(instance.directory, oldRelativePath)
  const parentDir = path.dirname(oldFull)
  const newFull = resolveSafeChildPath(instance.directory, path.relative(instance.directory, path.join(parentDir, newName.trim())))
  await fs.rename(oldFull, newFull)
}

export async function deleteInstancePath(instance: ServerInstance, relativePath: string): Promise<void> {
  if (!relativePath || relativePath === '.' || relativePath === '/') {
    throw new Error('禁止刪除實例根目錄')
  }
  const targetPath = resolveSafeChildPath(instance.directory, relativePath)
  await fs.rm(targetPath, { recursive: true, force: true })
}
