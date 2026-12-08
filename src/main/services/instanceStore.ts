import { promises as fs } from 'fs'
import path from 'path'
import crypto from 'crypto'
import type { CreateInstanceInput, ServerInstance, UpdateInstanceInput } from '@shared/types'

export class InstanceStore {
  private readonly storeFile: string
  private readonly defaultServersDir: string
  private instances: ServerInstance[] = []

  constructor(userDataDir: string) {
    this.storeFile = path.join(userDataDir, 'instances.json')
    this.defaultServersDir = path.join(userDataDir, 'servers')
  }

  getDefaultServersDir(): string {
    return this.defaultServersDir
  }

  async load(): Promise<ServerInstance[]> {
    try {
      const raw = await fs.readFile(this.storeFile, 'utf-8')
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed)) {
        this.instances = parsed
      }
    } catch {
      this.instances = []
    }
    return this.getAll()
  }

  private async persist(): Promise<void> {
    await fs.mkdir(path.dirname(this.storeFile), { recursive: true })
    const tempFile = `${this.storeFile}.tmp`
    await fs.writeFile(tempFile, JSON.stringify(this.instances, null, 2), 'utf-8')
    await fs.rename(tempFile, this.storeFile)
  }

  getAll(): ServerInstance[] {
    return this.instances.map((item) => ({ ...item }))
  }

  getById(id: string): ServerInstance | undefined {
    const found = this.instances.find((item) => item.id === id)
    return found ? { ...found } : undefined
  }

  async create(input: CreateInstanceInput): Promise<ServerInstance> {
    const directory = path.resolve(input.directory)
    await fs.mkdir(directory, { recursive: true })

    const instance: ServerInstance = {
      id: crypto.randomUUID(),
      name: input.name.trim(),
      directory,
      coreType: input.coreType,
      mcVersion: input.mcVersion.trim() || 'custom',
      jarFile: input.jarFile.trim() || 'server.jar',
      launchMode: input.launchMode ?? 'jar',
      argsFile: input.argsFile?.trim() || undefined,
      javaPath: input.javaPath.trim(),
      minMemoryMb: Math.max(512, Math.round(input.minMemoryMb)),
      maxMemoryMb: Math.max(512, Math.round(input.maxMemoryMb)),
      useAikarFlags: Boolean(input.useAikarFlags),
      customJvmArgs: input.customJvmArgs ?? [],
      port: input.port ?? (input.coreType === 'bedrock' ? 19132 : 25565),
      autoAcceptEula: input.autoAcceptEula ?? true,
      autoUpdateBedrock: input.coreType === 'bedrock' ? (input.autoUpdateBedrock ?? true) : false,
      backupSchedule: {
        enabled: false,
        intervalMinutes: 60,
        maxBackups: 10
      },
      createdAt: new Date().toISOString()
    }

    if (instance.minMemoryMb > instance.maxMemoryMb) {
      instance.minMemoryMb = instance.maxMemoryMb
    }

    this.instances.push(instance)
    await this.persist()
    return { ...instance }
  }

  async update(input: UpdateInstanceInput): Promise<ServerInstance> {
    const index = this.instances.findIndex((item) => item.id === input.id)
    if (index === -1) {
      throw new Error(`找不到伺服器實例：${input.id}`)
    }

    const current = this.instances[index]
    const updated: ServerInstance = {
      ...current,
      name: input.name !== undefined ? input.name.trim() : current.name,
      jarFile: input.jarFile !== undefined ? input.jarFile.trim() : current.jarFile,
      launchMode: input.launchMode !== undefined ? input.launchMode : current.launchMode,
      argsFile: input.argsFile !== undefined ? input.argsFile.trim() || undefined : current.argsFile,
      mcVersion: input.mcVersion !== undefined ? input.mcVersion.trim() : current.mcVersion,
      javaPath: input.javaPath !== undefined ? input.javaPath.trim() : current.javaPath,
      minMemoryMb: input.minMemoryMb !== undefined ? Math.max(512, Math.round(input.minMemoryMb)) : current.minMemoryMb,
      maxMemoryMb: input.maxMemoryMb !== undefined ? Math.max(512, Math.round(input.maxMemoryMb)) : current.maxMemoryMb,
      useAikarFlags: input.useAikarFlags !== undefined ? input.useAikarFlags : current.useAikarFlags,
      customJvmArgs: input.customJvmArgs !== undefined ? input.customJvmArgs : current.customJvmArgs,
      port: input.port !== undefined ? input.port : current.port,
      autoUpdateBedrock:
        input.autoUpdateBedrock !== undefined ? input.autoUpdateBedrock : current.autoUpdateBedrock,
      backupSchedule: input.backupSchedule !== undefined ? input.backupSchedule : current.backupSchedule
    }

    if (updated.minMemoryMb > updated.maxMemoryMb) {
      updated.minMemoryMb = updated.maxMemoryMb
    }

    this.instances[index] = updated
    await this.persist()
    return { ...updated }
  }

  async markStarted(id: string): Promise<void> {
    const index = this.instances.findIndex((item) => item.id === id)
    if (index === -1) return
    this.instances[index] = {
      ...this.instances[index],
      lastStartedAt: new Date().toISOString()
    }
    await this.persist()
  }

  async remove(id: string, deleteFiles = false): Promise<void> {
    const index = this.instances.findIndex((item) => item.id === id)
    if (index === -1) return
    const [removed] = this.instances.splice(index, 1)
    await this.persist()

    if (deleteFiles && removed.directory) {
      await fs.rm(removed.directory, { recursive: true, force: true })
    }
  }
}

/**
 * 校驗目標路徑必須位於根目錄之內，防止路徑遍歷 (Path Traversal)
 */
export function resolveSafeChildPath(baseDir: string, relativeOrChild: string): string {
  const resolvedBase = path.resolve(baseDir)
  const resolvedTarget = path.resolve(resolvedBase, relativeOrChild)
  const rel = path.relative(resolvedBase, resolvedTarget)
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error('無效的檔案路徑：超出實例目錄安全邊界')
  }
  return resolvedTarget
}
