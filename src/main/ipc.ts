import { BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { promises as fs } from 'fs'
import path from 'path'
import os from 'os'
import { parseProperties, serializeProperties } from '@shared/properties'
import type {
  CreateInstanceInput,
  DownloadProgressEvent,
  ServerCoreType,
  UpdateInstanceInput
} from '@shared/types'
import { InstanceStore, resolveSafeChildPath } from './services/instanceStore'
import { detectJavaRuntimes, inspectJavaBinary } from './services/javaDetector'
import { ProcessManager } from './services/processManager'
import {
  checkBedrockUpdate,
  downloadServerCore,
  listCoreVersions,
  updateBedrockInstance
} from './services/coreDownloader'
import { BackupService } from './services/backupService'
import { deleteAddon, installAddonFiles, listAddons, toggleAddon, type AddonKind } from './services/addonManager'
import { StatusMonitor } from './services/statusMonitor'
import { getNetworkAddressInfo } from './services/networkService'
import type { PlayitService } from './services/playitService'
import { getModrinthVersions, installModrinthFile, searchModrinth } from './services/modrinthService'
import { PlayerService } from './services/playerService'
import {
  createInstanceFolder,
  deleteInstancePath,
  listInstanceFiles,
  readInstanceTextFile,
  renameInstancePath,
  writeInstanceTextFile
} from './services/fileService'

export interface AppServices {
  instanceStore: InstanceStore
  processManager: ProcessManager
  backupService: BackupService
  statusMonitor: StatusMonitor
  playitService: PlayitService
}

function broadcastToWindows(channel: string, payload: unknown): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) {
      win.webContents.send(channel, payload)
    }
  }
}

export function registerIpcHandlers(services: AppServices): void {
  const { instanceStore, processManager, backupService, statusMonitor, playitService } = services
  const playerService = new PlayerService(processManager)

  playitService.on('state', (state) => {
    broadcastToWindows('playit:state', state)
  })

  processManager.on('log', (entry) => {
    broadcastToWindows('server:log', entry)
  })

  processManager.on('status', (event) => {
    if (event.status === 'stopped' || event.status === 'crashed') {
      statusMonitor.clearPid(event.pid)
    }
    broadcastToWindows('server:status', event)
  })

  // System info & dialogs
  ipcMain.handle('system:info', () => ({
    platform: process.platform,
    totalMemoryMb: Math.round(os.totalmem() / (1024 * 1024)),
    cpuCount: os.cpus().length,
    defaultServersDir: instanceStore.getDefaultServersDir()
  }))

  ipcMain.handle('system:selectDirectory', async () => {
    const result = await dialog.showOpenDialog({
      properties: ['openDirectory', 'createDirectory']
    })
    return result.canceled ? null : (result.filePaths[0] ?? null)
  })

  ipcMain.handle('system:selectFiles', async (_event, filters?: { name: string; extensions: string[] }[]) => {
    const result = await dialog.showOpenDialog({
      properties: ['openFile', 'multiSelections'],
      filters: filters ?? [{ name: 'JAR 檔案', extensions: ['jar'] }]
    })
    return result.canceled ? [] : result.filePaths
  })

  ipcMain.handle('system:selectJavaExe', async () => {
    const result = await dialog.showOpenDialog({
      properties: ['openFile'],
      filters:
        process.platform === 'win32'
          ? [{ name: 'Java 執行檔', extensions: ['exe'] }]
          : [{ name: '所有檔案', extensions: ['*'] }]
    })
    if (result.canceled || !result.filePaths[0]) return null
    return inspectJavaBinary(result.filePaths[0])
  })

  ipcMain.handle('system:openFolder', async (_event, folderPath: string) => {
    await shell.openPath(folderPath)
  })

  ipcMain.handle('system:openExternal', async (_event, rawUrl: string) => {
    const parsed = new URL(rawUrl)
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw new Error('僅允許開啟 HTTP / HTTPS 網址')
    }
    await shell.openExternal(parsed.toString())
  })

  ipcMain.handle('system:networkInfo', async (_event, forceRefresh?: boolean) => {
    return getNetworkAddressInfo(Boolean(forceRefresh))
  })

  // playit.gg tunnel
  ipcMain.handle('playit:getState', () => playitService.getState())
  ipcMain.handle('playit:start', () => playitService.start())
  ipcMain.handle('playit:stop', () => playitService.stop())
  ipcMain.handle('playit:resetSecret', () => playitService.resetSecret())

  // Java detection
  ipcMain.handle('java:detect', () => detectJavaRuntimes())

  // Instances
  ipcMain.handle('instances:list', () => instanceStore.getAll())

  ipcMain.handle('instances:create', async (_event, input: CreateInstanceInput) => {
    const created = await instanceStore.create(input)
    // 基岩版新建時預設設為 transport=raknet（相容 playit.gg 與單一 UDP 埠轉發）並同步埠號
    if (created.coreType === 'bedrock') {
      const propsPath = resolveSafeChildPath(created.directory, 'server.properties')
      try {
        const raw = await fs.readFile(propsPath, 'utf-8')
        const updates: Record<string, string> = {
          transport: 'raknet'
        }
        if (created.port !== 19132) {
          updates['server-port'] = String(created.port)
        }
        await fs.writeFile(propsPath, serializeProperties(raw, updates), 'utf-8')
      } catch {
        // ignore if server.properties doesn't exist yet
      }
    }
    backupService.syncSchedule(created, () => instanceStore.getById(created.id))
    return created
  })

  ipcMain.handle('instances:update', async (_event, input: UpdateInstanceInput) => {
    const updated = await instanceStore.update(input)
    backupService.syncSchedule(updated, () => instanceStore.getById(updated.id))
    return updated
  })

  ipcMain.handle('instances:delete', async (_event, id: string, deleteFiles: boolean) => {
    const status = processManager.getStatus(id).status
    if (status !== 'stopped' && status !== 'crashed') {
      throw new Error('請先停止伺服器再刪除實例')
    }
    backupService.clearSchedule(id)
    await instanceStore.remove(id, deleteFiles)
  })

  ipcMain.handle('instances:scanJars', async (_event, directory: string) => {
    try {
      const entries = await fs.readdir(directory, { withFileTypes: true })
      return entries
        .filter((e) => {
          if (!e.isFile()) return false
          const lower = e.name.toLowerCase()
          return lower.endsWith('.jar') || lower === 'bedrock_server.exe' || lower === 'bedrock_server'
        })
        .map((e) => e.name)
    } catch {
      return []
    }
  })

  // Process control
  ipcMain.handle('server:statuses', () => processManager.getAllStatuses())

  ipcMain.handle('server:logs', (_event, instanceId: string) => processManager.getLogs(instanceId))

  ipcMain.handle('server:clearLogs', (_event, instanceId: string) => {
    processManager.clearLogs(instanceId)
  })

  ipcMain.handle('server:start', async (_event, instanceId: string) => {
    let instance = instanceStore.getById(instanceId)
    if (!instance) throw new Error('找不到伺服器實例')

    // 基岩版啟用「維持最新版」時，開服前先自動檢查並無損更新核心
    if (instance.coreType === 'bedrock' && instance.autoUpdateBedrock) {
      processManager.appendSystemLog(instanceId, '[系統] 正在檢查基岩版官方最新版本...')
      try {
        const updateInfo = await checkBedrockUpdate(instance)
        if (updateInfo.updateAvailable) {
          processManager.appendSystemLog(
            instanceId,
            `[系統] 偵測到基岩版新版本 ${updateInfo.latestVersion}（目前 ${updateInfo.currentVersion}），正在自動更新並保留存檔與設定...`
          )
          const updated = await updateBedrockInstance(instance, updateInfo.latestVersion, (progress) => {
            broadcastToWindows('cores:downloadProgress', progress)
          })
          instance = await instanceStore.update({
            id: instance.id,
            mcVersion: updated.version,
            jarFile: updated.jarFile,
            launchMode: 'executable'
          })
          processManager.appendSystemLog(
            instanceId,
            `[系統] 基岩版已自動更新至 ${updated.version}，繼續啟動伺服器。`
          )
        } else {
          processManager.appendSystemLog(
            instanceId,
            `[系統] 基岩版目前為官方最新版（${updateInfo.latestVersion}）。`
          )
        }
      } catch (err) {
        processManager.appendSystemLog(
          instanceId,
          `[系統警告] 自動檢查更新失敗，將以本機既有版本啟動：${err instanceof Error ? err.message : String(err)}`
        )
      }
    }

    await processManager.start(instance)
    await instanceStore.markStarted(instanceId)
  })

  ipcMain.handle('server:stop', async (_event, instanceId: string) => {
    await processManager.stop(instanceId)
  })

  ipcMain.handle('server:kill', async (_event, instanceId: string) => {
    await processManager.kill(instanceId)
  })

  ipcMain.handle('server:command', (_event, instanceId: string, command: string) => {
    processManager.sendCommand(instanceId, command)
  })

  // Core downloader
  ipcMain.handle('cores:versions', async (_event, coreType: Exclude<ServerCoreType, 'custom'>) => {
    return listCoreVersions(coreType)
  })

  ipcMain.handle(
    'cores:download',
    async (
      _event,
      params: {
        taskId: string
        coreType: Exclude<ServerCoreType, 'custom'>
        mcVersion: string
        targetDir: string
        javaPath?: string
      }
    ) => {
      return downloadServerCore(params, (progress: DownloadProgressEvent) => {
        broadcastToWindows('cores:downloadProgress', progress)
      })
    }
  )

  // Bedrock auto-update & manual update
  ipcMain.handle('bedrock:checkUpdate', async (_event, instanceId: string) => {
    const instance = instanceStore.getById(instanceId)
    if (!instance) throw new Error('找不到伺服器實例')
    if (instance.coreType !== 'bedrock') throw new Error('此功能僅適用於基岩版伺服器')
    return checkBedrockUpdate(instance)
  })

  ipcMain.handle('bedrock:update', async (_event, instanceId: string) => {
    const instance = instanceStore.getById(instanceId)
    if (!instance) throw new Error('找不到伺服器實例')
    if (instance.coreType !== 'bedrock') throw new Error('此功能僅適用於基岩版伺服器')

    const status = processManager.getStatus(instanceId).status
    if (status !== 'stopped' && status !== 'crashed') {
      throw new Error('請先停止伺服器再執行版本更新')
    }

    const updateInfo = await checkBedrockUpdate(instance)
    const result = await updateBedrockInstance(instance, updateInfo.latestVersion, (progress) => {
      broadcastToWindows('cores:downloadProgress', progress)
    })
    return instanceStore.update({
      id: instance.id,
      mcVersion: result.version,
      jarFile: result.jarFile,
      launchMode: 'executable'
    })
  })

  // server.properties
  ipcMain.handle('properties:read', async (_event, instanceId: string) => {
    const instance = instanceStore.getById(instanceId)
    if (!instance) throw new Error('找不到伺服器實例')
    const propsPath = resolveSafeChildPath(instance.directory, 'server.properties')
    try {
      const raw = await fs.readFile(propsPath, 'utf-8')
      return { exists: true, values: parseProperties(raw) }
    } catch {
      return { exists: false, values: { 'server-port': String(instance.port) } }
    }
  })

  ipcMain.handle(
    'properties:write',
    async (_event, instanceId: string, updates: Record<string, string>) => {
      const instance = instanceStore.getById(instanceId)
      if (!instance) throw new Error('找不到伺服器實例')
      const propsPath = resolveSafeChildPath(instance.directory, 'server.properties')
      let original = ''
      try {
        original = await fs.readFile(propsPath, 'utf-8')
      } catch {
        // create new file if missing
      }
      const nextContent = serializeProperties(original, updates)
      await fs.writeFile(propsPath, nextContent, 'utf-8')

      // 若埠號有異動，同步更新實例紀錄供監控查詢使用
      if (updates['server-port']) {
        const parsedPort = Number(updates['server-port'])
        if (Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort <= 65535 && parsedPort !== instance.port) {
          await instanceStore.update({ id: instance.id, port: parsedPort })
        }
      }
      return parseProperties(nextContent)
    }
  )

  // Backups
  ipcMain.handle('backups:list', async (_event, instanceId: string) => {
    const instance = instanceStore.getById(instanceId)
    if (!instance) throw new Error('找不到伺服器實例')
    return backupService.listBackups(instance)
  })

  ipcMain.handle('backups:create', async (_event, instanceId: string, note?: string) => {
    const instance = instanceStore.getById(instanceId)
    if (!instance) throw new Error('找不到伺服器實例')
    return backupService.createBackup(instance, { note, type: 'manual' })
  })

  ipcMain.handle('backups:restore', async (_event, instanceId: string, backupId: string) => {
    const instance = instanceStore.getById(instanceId)
    if (!instance) throw new Error('找不到伺服器實例')
    await backupService.restoreBackup(instance, backupId)
  })

  ipcMain.handle('backups:delete', async (_event, instanceId: string, backupId: string) => {
    const instance = instanceStore.getById(instanceId)
    if (!instance) throw new Error('找不到伺服器實例')
    await backupService.deleteBackup(instance, backupId)
  })

  // Addons (mods / plugins)
  ipcMain.handle('addons:list', async (_event, instanceId: string, kind: AddonKind) => {
    const instance = instanceStore.getById(instanceId)
    if (!instance) throw new Error('找不到伺服器實例')
    return listAddons(instance, kind)
  })

  ipcMain.handle('addons:install', async (_event, instanceId: string, kind: AddonKind, sourcePaths: string[]) => {
    const instance = instanceStore.getById(instanceId)
    if (!instance) throw new Error('找不到伺服器實例')
    return installAddonFiles(instance, kind, sourcePaths)
  })

  ipcMain.handle('addons:toggle', async (_event, instanceId: string, kind: AddonKind, fileName: string) => {
    const instance = instanceStore.getById(instanceId)
    if (!instance) throw new Error('找不到伺服器實例')
    return toggleAddon(instance, kind, fileName)
  })

  ipcMain.handle('addons:delete', async (_event, instanceId: string, kind: AddonKind, fileName: string) => {
    const instance = instanceStore.getById(instanceId)
    if (!instance) throw new Error('找不到伺服器實例')
    return deleteAddon(instance, kind, fileName)
  })

  // Modrinth store
  ipcMain.handle(
    'modrinth:search',
    async (
      _event,
      params: {
        instanceId: string
        query: string
        kind: AddonKind
        filterByVersion?: boolean
        limit?: number
        offset?: number
      }
    ) => {
      const instance = instanceStore.getById(params.instanceId)
      if (!instance) throw new Error('找不到伺服器實例')
      return searchModrinth({
        query: params.query,
        coreType: instance.coreType,
        mcVersion: instance.mcVersion,
        kind: params.kind,
        filterByVersion: params.filterByVersion,
        limit: params.limit,
        offset: params.offset
      })
    }
  )

  ipcMain.handle(
    'modrinth:versions',
    async (
      _event,
      params: {
        instanceId: string
        projectId: string
        kind: AddonKind
        filterByVersion?: boolean
      }
    ) => {
      const instance = instanceStore.getById(params.instanceId)
      if (!instance) throw new Error('找不到伺服器實例')
      return getModrinthVersions({
        projectId: params.projectId,
        coreType: instance.coreType,
        mcVersion: instance.mcVersion,
        kind: params.kind,
        filterByVersion: params.filterByVersion
      })
    }
  )

  ipcMain.handle(
    'modrinth:install',
    async (
      _event,
      params: {
        instanceId: string
        kind: AddonKind
        downloadUrl: string
        fileName: string
      }
    ) => {
      const instance = instanceStore.getById(params.instanceId)
      if (!instance) throw new Error('找不到伺服器實例')
      return installModrinthFile({
        instance,
        kind: params.kind,
        downloadUrl: params.downloadUrl,
        fileName: params.fileName
      })
    }
  )

  // Players management
  ipcMain.handle('players:getState', async (_event, instanceId: string) => {
    const instance = instanceStore.getById(instanceId)
    if (!instance) throw new Error('找不到伺服器實例')
    return playerService.getState(instance)
  })

  ipcMain.handle('players:setWhitelistEnabled', async (_event, instanceId: string, enabled: boolean) => {
    const instance = instanceStore.getById(instanceId)
    if (!instance) throw new Error('找不到伺服器實例')
    return playerService.setWhitelistEnabled(instance, enabled)
  })

  ipcMain.handle('players:addOp', async (_event, instanceId: string, playerName: string) => {
    const instance = instanceStore.getById(instanceId)
    if (!instance) throw new Error('找不到伺服器實例')
    return playerService.addOp(instance, playerName)
  })

  ipcMain.handle('players:removeOp', async (_event, instanceId: string, playerName: string) => {
    const instance = instanceStore.getById(instanceId)
    if (!instance) throw new Error('找不到伺服器實例')
    return playerService.removeOp(instance, playerName)
  })

  ipcMain.handle('players:addWhitelist', async (_event, instanceId: string, playerName: string) => {
    const instance = instanceStore.getById(instanceId)
    if (!instance) throw new Error('找不到伺服器實例')
    return playerService.addWhitelist(instance, playerName)
  })

  ipcMain.handle('players:removeWhitelist', async (_event, instanceId: string, playerName: string) => {
    const instance = instanceStore.getById(instanceId)
    if (!instance) throw new Error('找不到伺服器實例')
    return playerService.removeWhitelist(instance, playerName)
  })

  ipcMain.handle('players:ban', async (_event, instanceId: string, playerName: string, reason?: string) => {
    const instance = instanceStore.getById(instanceId)
    if (!instance) throw new Error('找不到伺服器實例')
    return playerService.banPlayer(instance, playerName, reason)
  })

  ipcMain.handle('players:pardon', async (_event, instanceId: string, playerName: string) => {
    const instance = instanceStore.getById(instanceId)
    if (!instance) throw new Error('找不到伺服器實例')
    return playerService.pardonPlayer(instance, playerName)
  })

  ipcMain.handle('players:kick', async (_event, instanceId: string, playerName: string, reason?: string) => {
    const instance = instanceStore.getById(instanceId)
    if (!instance) throw new Error('找不到伺服器實例')
    return playerService.kickPlayer(instance, playerName, reason)
  })

  // File manager
  ipcMain.handle('files:list', async (_event, instanceId: string, relativeDir?: string) => {
    const instance = instanceStore.getById(instanceId)
    if (!instance) throw new Error('找不到伺服器實例')
    return listInstanceFiles(instance, relativeDir ?? '')
  })

  ipcMain.handle('files:readText', async (_event, instanceId: string, relativePath: string) => {
    const instance = instanceStore.getById(instanceId)
    if (!instance) throw new Error('找不到伺服器實例')
    return readInstanceTextFile(instance, relativePath)
  })

  ipcMain.handle('files:writeText', async (_event, instanceId: string, relativePath: string, content: string) => {
    const instance = instanceStore.getById(instanceId)
    if (!instance) throw new Error('找不到伺服器實例')
    return writeInstanceTextFile(instance, relativePath, content)
  })

  ipcMain.handle('files:mkdir', async (_event, instanceId: string, relativePath: string) => {
    const instance = instanceStore.getById(instanceId)
    if (!instance) throw new Error('找不到伺服器實例')
    return createInstanceFolder(instance, relativePath)
  })

  ipcMain.handle('files:rename', async (_event, instanceId: string, oldRelativePath: string, newName: string) => {
    const instance = instanceStore.getById(instanceId)
    if (!instance) throw new Error('找不到伺服器實例')
    return renameInstancePath(instance, oldRelativePath, newName)
  })

  ipcMain.handle('files:delete', async (_event, instanceId: string, relativePath: string) => {
    const instance = instanceStore.getById(instanceId)
    if (!instance) throw new Error('找不到伺服器實例')
    return deleteInstancePath(instance, relativePath)
  })
}
