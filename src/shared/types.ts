export type ServerCoreType = 'vanilla' | 'paper' | 'fabric' | 'forge' | 'neoforge' | 'bedrock' | 'custom'

export type ServerLaunchMode = 'jar' | 'args-file' | 'executable'

export type ServerStatus = 'stopped' | 'starting' | 'running' | 'stopping' | 'crashed'

export interface JavaRuntime {
  path: string
  version: string
  majorVersion: number
  vendor?: string
}

export interface BackupSchedule {
  enabled: boolean
  intervalMinutes: number
  maxBackups: number
}

export interface ServerInstance {
  id: string
  name: string
  directory: string
  coreType: ServerCoreType
  mcVersion: string
  jarFile: string
  launchMode?: ServerLaunchMode
  argsFile?: string
  javaPath: string
  minMemoryMb: number
  maxMemoryMb: number
  useAikarFlags: boolean
  customJvmArgs: string[]
  port: number
  autoAcceptEula: boolean
  autoUpdateBedrock?: boolean
  backupSchedule: BackupSchedule
  createdAt: string
  lastStartedAt?: string
}

export interface CreateInstanceInput {
  name: string
  directory: string
  coreType: ServerCoreType
  mcVersion: string
  jarFile: string
  launchMode?: ServerLaunchMode
  argsFile?: string
  javaPath: string
  minMemoryMb: number
  maxMemoryMb: number
  useAikarFlags: boolean
  customJvmArgs?: string[]
  port?: number
  autoAcceptEula?: boolean
  autoUpdateBedrock?: boolean
}

export interface UpdateInstanceInput {
  id: string
  name?: string
  jarFile?: string
  launchMode?: ServerLaunchMode
  argsFile?: string
  mcVersion?: string
  javaPath?: string
  minMemoryMb?: number
  maxMemoryMb?: number
  useAikarFlags?: boolean
  customJvmArgs?: string[]
  port?: number
  autoUpdateBedrock?: boolean
  backupSchedule?: BackupSchedule
}

export interface NetworkAddressInfo {
  lanAddresses: { name: string; address: string }[]
  publicIp: string | null
  fetchedAt: number
}

export interface BedrockUpdateStatus {
  currentVersion: string
  latestVersion: string
  updateAvailable: boolean
  channel: 'release' | 'preview'
}

export type PlayitStatus = 'stopped' | 'downloading' | 'starting' | 'waiting_claim' | 'running' | 'error'

export interface PlayitTunnelInfo {
  address: string
  host: string
  port?: number
  localPort?: number
  rawLine: string
}

export interface PlayitState {
  installed: boolean
  version?: string
  status: PlayitStatus
  downloadPercent?: number
  claimUrl?: string
  tunnels: PlayitTunnelInfo[]
  logs: string[]
  error?: string
  pid?: number
}

export interface ConsoleLogEntry {
  id: number
  instanceId: string
  timestamp: number
  stream: 'stdout' | 'stderr' | 'system'
  text: string
}

export interface RuntimeStatusEvent {
  instanceId: string
  status: ServerStatus
  pid?: number
  exitCode?: number | null
  error?: string
}

export interface InstanceMetrics {
  instanceId: string
  timestamp: number
  cpuPercent: number
  memoryMb: number
  playersOnline: number
  playersMax: number
  playerSample: string[]
  latencyMs: number | null
  motd?: string
  versionName?: string
}

export interface CoreVersionOption {
  version: string
  type: 'release' | 'snapshot' | 'stable'
  releaseTime?: string
  loaderVersion?: string
}

export interface DownloadProgressEvent {
  taskId: string
  stage: 'resolving' | 'downloading' | 'installing' | 'done' | 'error'
  percent: number
  downloadedBytes?: number
  totalBytes?: number
  message?: string
}

export interface CoreInstallResult {
  jarFile: string
  fullPath: string
  launchMode: ServerLaunchMode
  argsFile?: string
}

export interface BackupEntry {
  id: string
  instanceId: string
  fileName: string
  filePath: string
  sizeBytes: number
  createdAt: string
  note?: string
  type: 'manual' | 'scheduled' | 'pre-restore'
}

export interface AddonItem {
  fileName: string
  filePath: string
  enabled: boolean
  sizeBytes: number
  modifiedAt: string
  kind: 'mod' | 'plugin'
  displayName: string
  version?: string
  description?: string
}

export interface ModrinthSearchHit {
  projectId: string
  slug: string
  title: string
  description: string
  author: string
  downloads: number
  iconUrl?: string
  categories: string[]
  latestVersion?: string
  projectType: string
}

export interface ModrinthVersionFile {
  id: string
  name: string
  versionNumber: string
  gameVersions: string[]
  loaders: string[]
  fileName: string
  downloadUrl: string
  sizeBytes: number
  datePublished: string
}

export interface OpEntry {
  uuid: string
  name: string
  level: number
  bypassesPlayerLimit: boolean
}

export interface WhitelistEntry {
  uuid: string
  name: string
}

export interface BannedPlayerEntry {
  uuid: string
  name: string
  created: string
  source: string
  expires: string
  reason: string
}

export interface PlayersState {
  ops: OpEntry[]
  whitelist: WhitelistEntry[]
  banned: BannedPlayerEntry[]
  whitelistEnabled: boolean
}

export interface FileEntry {
  name: string
  relativePath: string
  isDirectory: boolean
  sizeBytes: number
  modifiedAt: string
}

export interface ServerPropertySchema {
  key: string
  label: string
  description: string
  type: 'text' | 'number' | 'boolean' | 'select'
  category: 'basic' | 'gameplay' | 'world' | 'network'
  options?: { value: string; label: string }[]
  defaultValue: string
}
