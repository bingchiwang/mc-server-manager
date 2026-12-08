import { promises as fs } from 'fs'
import crypto from 'crypto'
import { parseProperties, serializeProperties } from '@shared/properties'
import type {
  BannedPlayerEntry,
  OpEntry,
  PlayersState,
  ServerInstance,
  WhitelistEntry
} from '@shared/types'
import { resolveSafeChildPath } from './instanceStore'
import type { ProcessManager } from './processManager'

async function readJsonArray<T>(filePath: string): Promise<T[]> {
  try {
    const raw = await fs.readFile(filePath, 'utf-8')
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as T[]) : []
  } catch {
    return []
  }
}

async function writeJsonArray(filePath: string, data: unknown[]): Promise<void> {
  const tempPath = `${filePath}.tmp`
  await fs.writeFile(tempPath, JSON.stringify(data, null, 2), 'utf-8')
  await fs.rename(tempPath, filePath)
}

function formatDashedUuid(hex32: string): string {
  const clean = hex32.replace(/-/g, '').toLowerCase()
  return `${clean.slice(0, 8)}-${clean.slice(8, 12)}-${clean.slice(12, 16)}-${clean.slice(16, 20)}-${clean.slice(20, 32)}`
}

/**
 * 產生標準 Minecraft 離線模式 UUID v3（OfflinePlayer:<name>）
 */
export function buildOfflineUuid(playerName: string): string {
  const md5 = crypto.createHash('md5').update(`OfflinePlayer:${playerName}`).digest()
  md5[6] = (md5[6] & 0x0f) | 0x30
  md5[8] = (md5[8] & 0x3f) | 0x80
  return formatDashedUuid(md5.toString('hex'))
}

async function lookupPlayerProfile(playerName: string): Promise<{ uuid: string; name: string }> {
  const cleanName = playerName.trim()
  try {
    const res = await fetch(`https://api.mojang.com/users/profiles/minecraft/${encodeURIComponent(cleanName)}`, {
      headers: { 'User-Agent': 'MC-Server-Manager/0.2.0' }
    })
    if (res.ok) {
      const data = (await res.json()) as { id?: string; name?: string }
      if (data.id && data.id.length === 32) {
        return {
          uuid: formatDashedUuid(data.id),
          name: data.name || cleanName
        }
      }
    }
  } catch {
    // 離線或查無正版帳號時退回離線 UUID
  }
  return {
    uuid: buildOfflineUuid(cleanName),
    name: cleanName
  }
}

function sanitizePlayerName(name: string): string {
  const trimmed = name.trim()
  if (!/^[a-zA-Z0-9_]{1,32}$/.test(trimmed)) {
    throw new Error('玩家名稱格式無效（僅允許英數字與底線）')
  }
  return trimmed
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export class PlayerService {
  constructor(private readonly processManager: ProcessManager) {}

  private isServerRunning(instanceId: string): boolean {
    return this.processManager.getStatus(instanceId).status === 'running'
  }

  async getState(instance: ServerInstance): Promise<PlayersState> {
    const propsPath = resolveSafeChildPath(instance.directory, 'server.properties')
    const isBedrock = instance.coreType === 'bedrock'

    if (isBedrock) {
      interface BedrockAllowEntry {
        name: string
        xuid?: string
        ignoresPlayerLimit?: boolean
      }
      interface BedrockPermEntry {
        permission: string
        xuid: string
      }
      const allowlistPath = resolveSafeChildPath(instance.directory, 'allowlist.json')
      const permsPath = resolveSafeChildPath(instance.directory, 'permissions.json')

      const [allowlist, perms] = await Promise.all([
        readJsonArray<BedrockAllowEntry>(allowlistPath),
        readJsonArray<BedrockPermEntry>(permsPath)
      ])

      const xuidToName = new Map(allowlist.filter((a) => a.xuid).map((a) => [a.xuid!, a.name]))
      const ops: OpEntry[] = perms
        .filter((p) => p.permission === 'operator')
        .map((p) => ({
          uuid: p.xuid,
          name: xuidToName.get(p.xuid) ?? `XUID:${p.xuid}`,
          level: 4,
          bypassesPlayerLimit: false
        }))

      const whitelist: WhitelistEntry[] = allowlist.map((a) => ({
        uuid: a.xuid || a.name,
        name: a.name
      }))

      let whitelistEnabled = false
      try {
        const propsRaw = await fs.readFile(propsPath, 'utf-8')
        const props = parseProperties(propsRaw)
        whitelistEnabled = props['allow-list'] === 'true'
      } catch {
        // default false
      }

      return { ops, whitelist, banned: [], whitelistEnabled }
    }

    const opsPath = resolveSafeChildPath(instance.directory, 'ops.json')
    const whitelistPath = resolveSafeChildPath(instance.directory, 'whitelist.json')
    const bannedPath = resolveSafeChildPath(instance.directory, 'banned-players.json')

    const [ops, whitelist, banned] = await Promise.all([
      readJsonArray<OpEntry>(opsPath),
      readJsonArray<WhitelistEntry>(whitelistPath),
      readJsonArray<BannedPlayerEntry>(bannedPath)
    ])

    let whitelistEnabled = false
    try {
      const propsRaw = await fs.readFile(propsPath, 'utf-8')
      const props = parseProperties(propsRaw)
      whitelistEnabled = props['white-list'] === 'true'
    } catch {
      // default false
    }

    return { ops, whitelist, banned, whitelistEnabled }
  }

  async setWhitelistEnabled(instance: ServerInstance, enabled: boolean): Promise<PlayersState> {
    const isBedrock = instance.coreType === 'bedrock'
    if (this.isServerRunning(instance.id) && !isBedrock) {
      this.processManager.sendCommand(instance.id, enabled ? 'whitelist on' : 'whitelist off')
      await sleep(300)
    }

    const propsPath = resolveSafeChildPath(instance.directory, 'server.properties')
    let original = ''
    try {
      original = await fs.readFile(propsPath, 'utf-8')
    } catch {
      // create if missing
    }
    const key = isBedrock ? 'allow-list' : 'white-list'
    const next = serializeProperties(original, { [key]: enabled ? 'true' : 'false' })
    await fs.writeFile(propsPath, next, 'utf-8')
    return this.getState(instance)
  }

  async addOp(instance: ServerInstance, playerName: string): Promise<PlayersState> {
    const clean = sanitizePlayerName(playerName)
    if (this.isServerRunning(instance.id)) {
      this.processManager.sendCommand(instance.id, `op ${clean}`)
      await sleep(400)
      return this.getState(instance)
    }

    if (instance.coreType === 'bedrock') {
      throw new Error('基岩版需於伺服器啟動後透過 op 指令授予玩家管理員權限（系統會自動寫入 XUID）')
    }

    const opsPath = resolveSafeChildPath(instance.directory, 'ops.json')
    const list = await readJsonArray<OpEntry>(opsPath)
    if (!list.some((item) => item.name.toLowerCase() === clean.toLowerCase())) {
      const profile = await lookupPlayerProfile(clean)
      list.push({
        uuid: profile.uuid,
        name: profile.name,
        level: 4,
        bypassesPlayerLimit: false
      })
      await writeJsonArray(opsPath, list)
    }
    return this.getState(instance)
  }

  async removeOp(instance: ServerInstance, playerName: string): Promise<PlayersState> {
    const clean = sanitizePlayerName(playerName)
    if (this.isServerRunning(instance.id)) {
      this.processManager.sendCommand(instance.id, `deop ${clean}`)
      await sleep(400)
      return this.getState(instance)
    }

    if (instance.coreType === 'bedrock') {
      throw new Error('基岩版請於伺服器啟動後執行 deop 指令移除管理員')
    }

    const opsPath = resolveSafeChildPath(instance.directory, 'ops.json')
    const list = await readJsonArray<OpEntry>(opsPath)
    const next = list.filter((item) => item.name.toLowerCase() !== clean.toLowerCase())
    await writeJsonArray(opsPath, next)
    return this.getState(instance)
  }

  async addWhitelist(instance: ServerInstance, playerName: string): Promise<PlayersState> {
    const clean = sanitizePlayerName(playerName)
    if (instance.coreType === 'bedrock') {
      if (this.isServerRunning(instance.id)) {
        this.processManager.sendCommand(instance.id, `allowlist add ${clean}`)
        await sleep(400)
        return this.getState(instance)
      }
      const allowlistPath = resolveSafeChildPath(instance.directory, 'allowlist.json')
      const list = await readJsonArray<{ ignoresPlayerLimit: boolean; name: string }>(allowlistPath)
      if (!list.some((item) => item.name.toLowerCase() === clean.toLowerCase())) {
        list.push({ ignoresPlayerLimit: false, name: clean })
        await writeJsonArray(allowlistPath, list)
      }
      return this.getState(instance)
    }

    if (this.isServerRunning(instance.id)) {
      this.processManager.sendCommand(instance.id, `whitelist add ${clean}`)
      await sleep(400)
      return this.getState(instance)
    }

    const whitelistPath = resolveSafeChildPath(instance.directory, 'whitelist.json')
    const list = await readJsonArray<WhitelistEntry>(whitelistPath)
    if (!list.some((item) => item.name.toLowerCase() === clean.toLowerCase())) {
      const profile = await lookupPlayerProfile(clean)
      list.push({
        uuid: profile.uuid,
        name: profile.name
      })
      await writeJsonArray(whitelistPath, list)
    }
    return this.getState(instance)
  }

  async removeWhitelist(instance: ServerInstance, playerName: string): Promise<PlayersState> {
    const clean = sanitizePlayerName(playerName)
    if (instance.coreType === 'bedrock') {
      if (this.isServerRunning(instance.id)) {
        this.processManager.sendCommand(instance.id, `allowlist remove ${clean}`)
        await sleep(400)
        return this.getState(instance)
      }
      const allowlistPath = resolveSafeChildPath(instance.directory, 'allowlist.json')
      const list = await readJsonArray<{ ignoresPlayerLimit: boolean; name: string }>(allowlistPath)
      const next = list.filter((item) => item.name.toLowerCase() !== clean.toLowerCase())
      await writeJsonArray(allowlistPath, next)
      return this.getState(instance)
    }

    if (this.isServerRunning(instance.id)) {
      this.processManager.sendCommand(instance.id, `whitelist remove ${clean}`)
      await sleep(400)
      return this.getState(instance)
    }

    const whitelistPath = resolveSafeChildPath(instance.directory, 'whitelist.json')
    const list = await readJsonArray<WhitelistEntry>(whitelistPath)
    const next = list.filter((item) => item.name.toLowerCase() !== clean.toLowerCase())
    await writeJsonArray(whitelistPath, next)
    return this.getState(instance)
  }

  async banPlayer(instance: ServerInstance, playerName: string, reason?: string): Promise<PlayersState> {
    const clean = sanitizePlayerName(playerName)
    const cleanReason = reason?.replace(/[\r\n]+/g, ' ').trim() || '管理員封鎖'
    if (this.isServerRunning(instance.id)) {
      this.processManager.sendCommand(instance.id, `ban ${clean} ${cleanReason}`)
      await sleep(400)
      return this.getState(instance)
    }

    const bannedPath = resolveSafeChildPath(instance.directory, 'banned-players.json')
    const list = await readJsonArray<BannedPlayerEntry>(bannedPath)
    if (!list.some((item) => item.name.toLowerCase() === clean.toLowerCase())) {
      const profile = await lookupPlayerProfile(clean)
      list.push({
        uuid: profile.uuid,
        name: profile.name,
        created: new Date().toISOString(),
        source: 'MC Server Manager',
        expires: 'forever',
        reason: cleanReason
      })
      await writeJsonArray(bannedPath, list)
    }
    return this.getState(instance)
  }

  async pardonPlayer(instance: ServerInstance, playerName: string): Promise<PlayersState> {
    const clean = sanitizePlayerName(playerName)
    if (this.isServerRunning(instance.id)) {
      this.processManager.sendCommand(instance.id, `pardon ${clean}`)
      await sleep(400)
      return this.getState(instance)
    }

    const bannedPath = resolveSafeChildPath(instance.directory, 'banned-players.json')
    const list = await readJsonArray<BannedPlayerEntry>(bannedPath)
    const next = list.filter((item) => item.name.toLowerCase() !== clean.toLowerCase())
    await writeJsonArray(bannedPath, next)
    return this.getState(instance)
  }

  async kickPlayer(instance: ServerInstance, playerName: string, reason?: string): Promise<void> {
    const clean = sanitizePlayerName(playerName)
    if (!this.isServerRunning(instance.id)) {
      throw new Error('伺服器未運行，無法踢出玩家')
    }
    const cleanReason = reason?.replace(/[\r\n]+/g, ' ').trim() || '管理員踢出'
    this.processManager.sendCommand(instance.id, `kick ${clean} ${cleanReason}`)
  }
}
