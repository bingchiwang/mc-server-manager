import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type {
  AddonItem,
  BackupEntry,
  BedrockUpdateStatus,
  ConsoleLogEntry,
  CoreInstallResult,
  CoreVersionOption,
  CreateInstanceInput,
  DownloadProgressEvent,
  FileEntry,
  InstanceMetrics,
  JavaRuntime,
  ModrinthSearchHit,
  ModrinthVersionFile,
  NetworkAddressInfo,
  PlayersState,
  PlayitState,
  RuntimeStatusEvent,
  ServerCoreType,
  ServerInstance,
  UpdateInstanceInput
} from '@shared/types'

export type AddonKind = 'mod' | 'plugin'

const mcApi = {
  getPathForFile: (file: File): string => webUtils.getPathForFile(file),

  system: {
    getInfo: (): Promise<{
      platform: string
      totalMemoryMb: number
      cpuCount: number
      defaultServersDir: string
    }> => ipcRenderer.invoke('system:info'),
    selectDirectory: (): Promise<string | null> => ipcRenderer.invoke('system:selectDirectory'),
    selectFiles: (filters?: { name: string; extensions: string[] }[]): Promise<string[]> =>
      ipcRenderer.invoke('system:selectFiles', filters),
    selectJavaExe: (): Promise<JavaRuntime | null> => ipcRenderer.invoke('system:selectJavaExe'),
    openFolder: (folderPath: string): Promise<void> => ipcRenderer.invoke('system:openFolder', folderPath),
    openExternal: (url: string): Promise<void> => ipcRenderer.invoke('system:openExternal', url),
    getNetworkInfo: (forceRefresh?: boolean): Promise<NetworkAddressInfo> =>
      ipcRenderer.invoke('system:networkInfo', forceRefresh)
  },

  playit: {
    getState: (): Promise<PlayitState> => ipcRenderer.invoke('playit:getState'),
    start: (): Promise<PlayitState> => ipcRenderer.invoke('playit:start'),
    stop: (): Promise<PlayitState> => ipcRenderer.invoke('playit:stop'),
    resetSecret: (): Promise<PlayitState> => ipcRenderer.invoke('playit:resetSecret'),
    onState: (listener: (state: PlayitState) => void): (() => void) => {
      const handler = (_event: Electron.IpcRendererEvent, state: PlayitState): void => listener(state)
      ipcRenderer.on('playit:state', handler)
      return () => ipcRenderer.removeListener('playit:state', handler)
    }
  },

  java: {
    detect: (): Promise<JavaRuntime[]> => ipcRenderer.invoke('java:detect')
  },

  instances: {
    list: (): Promise<ServerInstance[]> => ipcRenderer.invoke('instances:list'),
    create: (input: CreateInstanceInput): Promise<ServerInstance> => ipcRenderer.invoke('instances:create', input),
    update: (input: UpdateInstanceInput): Promise<ServerInstance> => ipcRenderer.invoke('instances:update', input),
    delete: (id: string, deleteFiles: boolean): Promise<void> =>
      ipcRenderer.invoke('instances:delete', id, deleteFiles),
    scanJars: (directory: string): Promise<string[]> => ipcRenderer.invoke('instances:scanJars', directory)
  },

  server: {
    getStatuses: (): Promise<Record<string, RuntimeStatusEvent>> => ipcRenderer.invoke('server:statuses'),
    getLogs: (instanceId: string): Promise<ConsoleLogEntry[]> => ipcRenderer.invoke('server:logs', instanceId),
    clearLogs: (instanceId: string): Promise<void> => ipcRenderer.invoke('server:clearLogs', instanceId),
    start: (instanceId: string): Promise<void> => ipcRenderer.invoke('server:start', instanceId),
    stop: (instanceId: string): Promise<void> => ipcRenderer.invoke('server:stop', instanceId),
    kill: (instanceId: string): Promise<void> => ipcRenderer.invoke('server:kill', instanceId),
    sendCommand: (instanceId: string, command: string): Promise<void> =>
      ipcRenderer.invoke('server:command', instanceId, command),

    onLog: (listener: (entry: ConsoleLogEntry) => void): (() => void) => {
      const handler = (_event: Electron.IpcRendererEvent, entry: ConsoleLogEntry): void => listener(entry)
      ipcRenderer.on('server:log', handler)
      return () => ipcRenderer.removeListener('server:log', handler)
    },
    onStatus: (listener: (status: RuntimeStatusEvent) => void): (() => void) => {
      const handler = (_event: Electron.IpcRendererEvent, status: RuntimeStatusEvent): void => listener(status)
      ipcRenderer.on('server:status', handler)
      return () => ipcRenderer.removeListener('server:status', handler)
    },
    onMetrics: (listener: (metrics: InstanceMetrics) => void): (() => void) => {
      const handler = (_event: Electron.IpcRendererEvent, metrics: InstanceMetrics): void => listener(metrics)
      ipcRenderer.on('server:metrics', handler)
      return () => ipcRenderer.removeListener('server:metrics', handler)
    }
  },

  cores: {
    listVersions: (coreType: Exclude<ServerCoreType, 'custom'>): Promise<CoreVersionOption[]> =>
      ipcRenderer.invoke('cores:versions', coreType),
    download: (params: {
      taskId: string
      coreType: Exclude<ServerCoreType, 'custom'>
      mcVersion: string
      targetDir: string
      javaPath?: string
    }): Promise<CoreInstallResult> => ipcRenderer.invoke('cores:download', params),
    onDownloadProgress: (listener: (event: DownloadProgressEvent) => void): (() => void) => {
      const handler = (_event: Electron.IpcRendererEvent, progress: DownloadProgressEvent): void =>
        listener(progress)
      ipcRenderer.on('cores:downloadProgress', handler)
      return () => ipcRenderer.removeListener('cores:downloadProgress', handler)
    }
  },

  bedrock: {
    checkUpdate: (instanceId: string): Promise<BedrockUpdateStatus> =>
      ipcRenderer.invoke('bedrock:checkUpdate', instanceId),
    update: (instanceId: string): Promise<ServerInstance> => ipcRenderer.invoke('bedrock:update', instanceId)
  },

  properties: {
    read: (instanceId: string): Promise<{ exists: boolean; values: Record<string, string> }> =>
      ipcRenderer.invoke('properties:read', instanceId),
    write: (instanceId: string, updates: Record<string, string>): Promise<Record<string, string>> =>
      ipcRenderer.invoke('properties:write', instanceId, updates)
  },

  backups: {
    list: (instanceId: string): Promise<BackupEntry[]> => ipcRenderer.invoke('backups:list', instanceId),
    create: (instanceId: string, note?: string): Promise<BackupEntry> =>
      ipcRenderer.invoke('backups:create', instanceId, note),
    restore: (instanceId: string, backupId: string): Promise<void> =>
      ipcRenderer.invoke('backups:restore', instanceId, backupId),
    delete: (instanceId: string, backupId: string): Promise<void> =>
      ipcRenderer.invoke('backups:delete', instanceId, backupId)
  },

  addons: {
    list: (instanceId: string, kind: AddonKind): Promise<AddonItem[]> =>
      ipcRenderer.invoke('addons:list', instanceId, kind),
    install: (instanceId: string, kind: AddonKind, sourcePaths: string[]): Promise<AddonItem[]> =>
      ipcRenderer.invoke('addons:install', instanceId, kind, sourcePaths),
    toggle: (instanceId: string, kind: AddonKind, fileName: string): Promise<AddonItem[]> =>
      ipcRenderer.invoke('addons:toggle', instanceId, kind, fileName),
    delete: (instanceId: string, kind: AddonKind, fileName: string): Promise<AddonItem[]> =>
      ipcRenderer.invoke('addons:delete', instanceId, kind, fileName)
  },

  modrinth: {
    search: (params: {
      instanceId: string
      query: string
      kind: AddonKind
      filterByVersion?: boolean
      limit?: number
      offset?: number
    }): Promise<{ hits: ModrinthSearchHit[]; totalHits: number }> => ipcRenderer.invoke('modrinth:search', params),
    versions: (params: {
      instanceId: string
      projectId: string
      kind: AddonKind
      filterByVersion?: boolean
    }): Promise<ModrinthVersionFile[]> => ipcRenderer.invoke('modrinth:versions', params),
    install: (params: {
      instanceId: string
      kind: AddonKind
      downloadUrl: string
      fileName: string
    }): Promise<string> => ipcRenderer.invoke('modrinth:install', params)
  },

  players: {
    getState: (instanceId: string): Promise<PlayersState> => ipcRenderer.invoke('players:getState', instanceId),
    setWhitelistEnabled: (instanceId: string, enabled: boolean): Promise<PlayersState> =>
      ipcRenderer.invoke('players:setWhitelistEnabled', instanceId, enabled),
    addOp: (instanceId: string, playerName: string): Promise<PlayersState> =>
      ipcRenderer.invoke('players:addOp', instanceId, playerName),
    removeOp: (instanceId: string, playerName: string): Promise<PlayersState> =>
      ipcRenderer.invoke('players:removeOp', instanceId, playerName),
    addWhitelist: (instanceId: string, playerName: string): Promise<PlayersState> =>
      ipcRenderer.invoke('players:addWhitelist', instanceId, playerName),
    removeWhitelist: (instanceId: string, playerName: string): Promise<PlayersState> =>
      ipcRenderer.invoke('players:removeWhitelist', instanceId, playerName),
    ban: (instanceId: string, playerName: string, reason?: string): Promise<PlayersState> =>
      ipcRenderer.invoke('players:ban', instanceId, playerName, reason),
    pardon: (instanceId: string, playerName: string): Promise<PlayersState> =>
      ipcRenderer.invoke('players:pardon', instanceId, playerName),
    kick: (instanceId: string, playerName: string, reason?: string): Promise<void> =>
      ipcRenderer.invoke('players:kick', instanceId, playerName, reason)
  },

  files: {
    list: (instanceId: string, relativeDir?: string): Promise<FileEntry[]> =>
      ipcRenderer.invoke('files:list', instanceId, relativeDir),
    readText: (instanceId: string, relativePath: string): Promise<{ content: string; sizeBytes: number }> =>
      ipcRenderer.invoke('files:readText', instanceId, relativePath),
    writeText: (instanceId: string, relativePath: string, content: string): Promise<void> =>
      ipcRenderer.invoke('files:writeText', instanceId, relativePath, content),
    mkdir: (instanceId: string, relativePath: string): Promise<void> =>
      ipcRenderer.invoke('files:mkdir', instanceId, relativePath),
    rename: (instanceId: string, oldRelativePath: string, newName: string): Promise<void> =>
      ipcRenderer.invoke('files:rename', instanceId, oldRelativePath, newName),
    delete: (instanceId: string, relativePath: string): Promise<void> =>
      ipcRenderer.invoke('files:delete', instanceId, relativePath)
  }
}

export type McApi = typeof mcApi

contextBridge.exposeInMainWorld('mcApi', mcApi)
