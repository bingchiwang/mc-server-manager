import { createWriteStream, promises as fs } from 'fs'
import path from 'path'
import crypto from 'crypto'
import archiver from 'archiver'
import AdmZip from 'adm-zip'
import { parseProperties } from '@shared/properties'
import type { BackupEntry, ServerInstance } from '@shared/types'
import { resolveSafeChildPath } from './instanceStore'
import type { ProcessManager } from './processManager'

const BACKUP_FOLDER_NAME = '.backups'
const BACKUP_META_FILE = 'index.json'

export class BackupService {
  private readonly timers = new Map<string, NodeJS.Timeout>()

  constructor(private readonly processManager: ProcessManager) {}

  private getBackupDir(instance: ServerInstance): string {
    return path.join(instance.directory, BACKUP_FOLDER_NAME)
  }

  private async readIndex(instance: ServerInstance): Promise<BackupEntry[]> {
    const metaPath = path.join(this.getBackupDir(instance), BACKUP_META_FILE)
    try {
      const raw = await fs.readFile(metaPath, 'utf-8')
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed)) {
        // 僅回傳實體檔案仍存在的備份項目
        const valid: BackupEntry[] = []
        for (const entry of parsed as BackupEntry[]) {
          try {
            await fs.access(entry.filePath)
            valid.push(entry)
          } catch {
            // file was manually removed
          }
        }
        return valid.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      }
    } catch {
      // no index yet
    }
    return []
  }

  private async writeIndex(instance: ServerInstance, entries: BackupEntry[]): Promise<void> {
    const backupDir = this.getBackupDir(instance)
    await fs.mkdir(backupDir, { recursive: true })
    const metaPath = path.join(backupDir, BACKUP_META_FILE)
    await fs.writeFile(metaPath, JSON.stringify(entries, null, 2), 'utf-8')
  }

  async listBackups(instance: ServerInstance): Promise<BackupEntry[]> {
    return this.readIndex(instance)
  }

  private async resolveWorldDirs(instance: ServerInstance): Promise<string[]> {
    const isBedrock = instance.coreType === 'bedrock'
    let levelName = isBedrock ? 'Bedrock level' : 'world'
    try {
      const propsRaw = await fs.readFile(path.join(instance.directory, 'server.properties'), 'utf-8')
      const props = parseProperties(propsRaw)
      if (props['level-name']) {
        levelName = props['level-name']
      }
    } catch {
      // fallback to default world name
    }

    if (isBedrock) {
      const specificWorld = path.join('worlds', levelName)
      try {
        const stat = await fs.stat(resolveSafeChildPath(instance.directory, specificWorld))
        if (stat.isDirectory()) return [specificWorld.replace(/\\/g, '/')]
      } catch {
        // fallback to entire worlds folder if present
      }
      try {
        const stat = await fs.stat(resolveSafeChildPath(instance.directory, 'worlds'))
        if (stat.isDirectory()) return ['worlds']
      } catch {
        return []
      }
      return []
    }

    const candidates = [levelName, `${levelName}_nether`, `${levelName}_the_end`]
    const existing: string[] = []
    for (const dirName of candidates) {
      const fullPath = resolveSafeChildPath(instance.directory, dirName)
      try {
        const stat = await fs.stat(fullPath)
        if (stat.isDirectory()) {
          existing.push(dirName)
        }
      } catch {
        // ignore missing dimension folders
      }
    }
    return existing
  }

  async createBackup(
    instance: ServerInstance,
    options: { note?: string; type?: BackupEntry['type'] } = {}
  ): Promise<BackupEntry> {
    const worldDirs = await this.resolveWorldDirs(instance)
    if (worldDirs.length === 0) {
      throw new Error('找不到世界存檔資料夾（請至少啟動過一次伺服器生成世界）')
    }

    const backupDir = this.getBackupDir(instance)
    await fs.mkdir(backupDir, { recursive: true })

    const now = new Date()
    const stamp = [
      now.getFullYear(),
      String(now.getMonth() + 1).padStart(2, '0'),
      String(now.getDate()).padStart(2, '0'),
      '-',
      String(now.getHours()).padStart(2, '0'),
      String(now.getMinutes()).padStart(2, '0'),
      String(now.getSeconds()).padStart(2, '0')
    ].join('')
    const fileName = `backup-${stamp}.zip`
    const filePath = path.join(backupDir, fileName)

    const status = this.processManager.getStatus(instance.id).status
    const isRunning = status === 'running'
    const isBedrock = instance.coreType === 'bedrock'

    if (isRunning) {
      try {
        if (isBedrock) {
          this.processManager.sendCommand(instance.id, 'save hold')
          await new Promise((r) => setTimeout(r, 500))
          const readyPromise = this.processManager.waitForLogMatch(
            instance.id,
            /Data saved\. Files are now ready to be copied\./i,
            8000
          )
          this.processManager.sendCommand(instance.id, 'save query')
          await readyPromise
        } else {
          this.processManager.sendCommand(instance.id, 'save-off')
          const savedPromise = this.processManager.waitForLogMatch(
            instance.id,
            /Saved the game|Saved the world/i,
            10000
          )
          this.processManager.sendCommand(instance.id, 'save-all flush')
          await savedPromise
        }
      } catch {
        // proceed even if command wait fails
      }
    }

    try {
      await new Promise<void>((resolve, reject) => {
        const output = createWriteStream(filePath)
        const archive = archiver('zip', { zlib: { level: 6 } })

        output.on('close', () => resolve())
        archive.on('error', (err) => reject(err))
        archive.pipe(output)

        for (const dirName of worldDirs) {
          archive.directory(resolveSafeChildPath(instance.directory, dirName), dirName)
        }

        // 一併保存 server.properties（存在時）
        const propsPath = path.join(instance.directory, 'server.properties')
        archive.file(propsPath, { name: 'server.properties' })

        void archive.finalize()
      })
    } finally {
      if (isRunning) {
        try {
          this.processManager.sendCommand(instance.id, isBedrock ? 'save resume' : 'save-on')
        } catch {
          // ignore
        }
      }
    }

    const stat = await fs.stat(filePath)
    const entry: BackupEntry = {
      id: crypto.randomUUID(),
      instanceId: instance.id,
      fileName,
      filePath,
      sizeBytes: stat.size,
      createdAt: now.toISOString(),
      note: options.note?.trim() || undefined,
      type: options.type ?? 'manual'
    }

    const existing = await this.readIndex(instance)
    const nextList = [entry, ...existing]

    // 自動備份超過保留上限時清理最舊的自動備份
    const maxBackups = Math.max(1, instance.backupSchedule.maxBackups || 10)
    if (options.type === 'scheduled') {
      const scheduledEntries = nextList.filter((item) => item.type === 'scheduled')
      if (scheduledEntries.length > maxBackups) {
        const toDelete = scheduledEntries.slice(maxBackups)
        for (const old of toDelete) {
          await fs.rm(old.filePath, { force: true }).catch(() => undefined)
        }
        const deleteIds = new Set(toDelete.map((d) => d.id))
        const pruned = nextList.filter((item) => !deleteIds.has(item.id))
        await this.writeIndex(instance, pruned)
        return entry
      }
    }

    await this.writeIndex(instance, nextList)
    return entry
  }

  async restoreBackup(instance: ServerInstance, backupId: string): Promise<void> {
    const status = this.processManager.getStatus(instance.id).status
    if (status !== 'stopped' && status !== 'crashed') {
      throw new Error('請先停止伺服器後再執行還原操作')
    }

    const list = await this.readIndex(instance)
    const target = list.find((item) => item.id === backupId)
    if (!target) {
      throw new Error('找不到指定的備份紀錄')
    }

    // 還原前先自動做一次防呆備份
    try {
      await this.createBackup(instance, {
        note: `還原前自動快照 (${target.fileName})`,
        type: 'pre-restore'
      })
    } catch {
      // 如果目前還沒有世界檔案則略過
    }

    const zip = new AdmZip(target.filePath)
    const topLevelDirs = new Set<string>()
    for (const entry of zip.getEntries()) {
      const normalized = entry.entryName.replace(/\\/g, '/')
      if (normalized.includes('..') || path.isAbsolute(normalized)) {
        throw new Error('備份壓縮檔包含不安全路徑，已拒絕還原')
      }
      const firstSegment = normalized.split('/')[0]
      if (firstSegment && entry.isDirectory) {
        topLevelDirs.add(firstSegment)
      }
    }

    for (const dirName of topLevelDirs) {
      const safeDir = resolveSafeChildPath(instance.directory, dirName)
      await fs.rm(safeDir, { recursive: true, force: true })
    }

    zip.extractAllTo(instance.directory, true)
  }

  async deleteBackup(instance: ServerInstance, backupId: string): Promise<void> {
    const list = await this.readIndex(instance)
    const target = list.find((item) => item.id === backupId)
    if (!target) return

    await fs.rm(target.filePath, { force: true }).catch(() => undefined)
    await this.writeIndex(
      instance,
      list.filter((item) => item.id !== backupId)
    )
  }

  syncSchedule(instance: ServerInstance, getLatestInstance: () => ServerInstance | undefined): void {
    this.clearSchedule(instance.id)
    if (!instance.backupSchedule.enabled) return

    const minutes = Math.max(5, instance.backupSchedule.intervalMinutes || 60)
    const intervalMs = minutes * 60 * 1000

    const timer = setInterval(async () => {
      const latest = getLatestInstance()
      if (!latest || !latest.backupSchedule.enabled) {
        this.clearSchedule(instance.id)
        return
      }
      const status = this.processManager.getStatus(latest.id).status
      if (status !== 'running') return

      try {
        await this.createBackup(latest, {
          note: '定時自動備份',
          type: 'scheduled'
        })
      } catch {
        // 錯誤不中斷主程式
      }
    }, intervalMs)

    this.timers.set(instance.id, timer)
  }

  clearSchedule(instanceId: string): void {
    const existing = this.timers.get(instanceId)
    if (existing) {
      clearInterval(existing)
      this.timers.delete(instanceId)
    }
  }

  clearAllSchedules(): void {
    for (const timer of this.timers.values()) {
      clearInterval(timer)
    }
    this.timers.clear()
  }
}
