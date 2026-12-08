import { createWriteStream, promises as fs } from 'fs'
import path from 'path'
import { spawn } from 'child_process'
import { pipeline } from 'stream/promises'
import { Readable } from 'stream'
import AdmZip from 'adm-zip'
import type {
  BedrockUpdateStatus,
  CoreInstallResult,
  CoreVersionOption,
  DownloadProgressEvent,
  ServerCoreType,
  ServerInstance
} from '@shared/types'

const USER_AGENT = 'mc-server-manager/0.2.0 (https://github.com/bingchiwang/mc-server-manager)'
const BEDROCK_BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

interface BedrockLinkEntry {
  downloadType: string
  downloadUrl: string
}

interface BedrockLinksResponse {
  result?: {
    links?: BedrockLinkEntry[]
  }
}

export function extractBedrockVersionFromUrl(url: string): string {
  const match = url.match(/bedrock-server-([\d.]+)\.zip/i)
  return match?.[1] ?? 'latest'
}

async function fetchBedrockLinks(): Promise<BedrockLinkEntry[]> {
  const res = await fetch('https://net-secondary.web.minecraft-services.net/api/v1.0/download/links', {
    headers: { 'User-Agent': BEDROCK_BROWSER_UA }
  })
  if (!res.ok) {
    throw new Error(`無法查詢基岩版官方下載連結 (HTTP ${res.status})`)
  }
  const data = (await res.json()) as BedrockLinksResponse
  return data.result?.links ?? []
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT }
  })
  if (!res.ok) {
    throw new Error(`API 請求失敗 (${res.status})：${url}`)
  }
  return (await res.json()) as T
}

function compareSemverDesc(a: string, b: string): number {
  const pa = a.split(/[.-]/).map((s) => Number(s))
  const pb = b.split(/[.-]/).map((s) => Number(s))
  const len = Math.max(pa.length, pb.length)
  for (let i = 0; i < len; i++) {
    const na = Number.isFinite(pa[i]) ? pa[i] : 0
    const nb = Number.isFinite(pb[i]) ? pb[i] : 0
    if (na !== nb) return nb - na
  }
  return b.localeCompare(a)
}

/**
 * 解析 NeoForge 版本號對應的 Minecraft 版本
 * 例：21.1.119 → 1.21.1，21.4.80-beta → 1.21.4，20.4.237 → 1.20.4
 */
export function inferMcVersionFromNeoForge(neoVersion: string): string | null {
  const match = neoVersion.match(/^(\d+)\.(\d+)\.(\d+)/)
  if (!match) return null
  const minor = Number(match[1])
  const patch = Number(match[2])
  if (minor < 20) return null
  return patch === 0 ? `1.${minor}` : `1.${minor}.${patch}`
}

export async function listCoreVersions(coreType: Exclude<ServerCoreType, 'custom'>): Promise<CoreVersionOption[]> {
  if (coreType === 'vanilla') {
    interface MojangManifest {
      versions: { id: string; type: string; releaseTime: string }[]
    }
    const data = await fetchJson<MojangManifest>('https://piston-meta.mojang.com/mc/game/version_manifest_v2.json')
    return data.versions
      .filter((v) => v.type === 'release')
      .slice(0, 60)
      .map((v) => ({
        version: v.id,
        type: 'release',
        releaseTime: v.releaseTime
      }))
  }

  if (coreType === 'paper') {
    interface PaperFillV3Project {
      versions: Record<string, string[]>
    }
    const data = await fetchJson<PaperFillV3Project>('https://fill.papermc.io/v3/projects/paper')
    const allVersions = Object.values(data.versions).flat()
    const stableVersions = allVersions.filter((v) => !/(?:-rc|-pre|-snapshot|-alpha|-beta)/i.test(v))
    const list = stableVersions.length > 0 ? stableVersions : allVersions
    return list.slice(0, 60).map((v) => ({
      version: v,
      type: 'release'
    }))
  }

  if (coreType === 'fabric') {
    interface FabricGameVersion {
      version: string
      stable: boolean
    }
    const data = await fetchJson<FabricGameVersion[]>('https://meta.fabricmc.net/v2/versions/game')
    return data
      .filter((v) => v.stable)
      .slice(0, 60)
      .map((v) => ({
        version: v.version,
        type: 'stable'
      }))
  }

  if (coreType === 'forge') {
    interface ForgePromotions {
      promos: Record<string, string>
    }
    const data = await fetchJson<ForgePromotions>(
      'https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json'
    )
    const byMcVersion = new Map<string, string>()
    for (const [key, forgeVer] of Object.entries(data.promos)) {
      const m = key.match(/^(\d+\.\d+(?:\.\d+)?)-(recommended|latest)$/)
      if (!m) continue
      const mcVer = m[1]
      const channel = m[2]
      // 優先使用 recommended，否則 fallback latest
      if (channel === 'recommended' || !byMcVersion.has(mcVer)) {
        byMcVersion.set(mcVer, forgeVer)
      }
    }
    return Array.from(byMcVersion.entries())
      .sort(([a], [b]) => compareSemverDesc(a, b))
      .slice(0, 50)
      .map(([mcVer, forgeVer]) => ({
        version: mcVer,
        type: 'release',
        loaderVersion: forgeVer
      }))
  }

  if (coreType === 'neoforge') {
    interface NeoForgeMavenVersions {
      versions: string[]
    }
    const data = await fetchJson<NeoForgeMavenVersions>(
      'https://maven.neoforged.net/api/maven/versions/releases/net/neoforged/neoforge'
    )
    const byMcVersion = new Map<string, string>()
    for (const neoVer of data.versions) {
      if (neoVer.includes('alpha') || neoVer.includes('snapshot')) continue
      const mcVer = inferMcVersionFromNeoForge(neoVer)
      if (!mcVer) continue
      // Maven 陣列由舊到新，後面覆蓋前面即為該 MC 版本最新 NeoForge
      byMcVersion.set(mcVer, neoVer)
    }
    return Array.from(byMcVersion.entries())
      .sort(([a], [b]) => compareSemverDesc(a, b))
      .slice(0, 40)
      .map(([mcVer, neoVer]) => ({
        version: mcVer,
        type: 'release',
        loaderVersion: neoVer
      }))
  }

  if (coreType === 'bedrock') {
    const links = await fetchBedrockLinks()
    const isWin = process.platform === 'win32'
    const stableType = isWin ? 'serverBedrockWindows' : 'serverBedrockLinux'
    const previewType = isWin ? 'serverBedrockPreviewWindows' : 'serverBedrockPreviewLinux'

    const options: CoreVersionOption[] = []
    const stableLink = links.find((l) => l.downloadType === stableType)
    if (stableLink) {
      options.push({
        version: extractBedrockVersionFromUrl(stableLink.downloadUrl),
        type: 'release',
        loaderVersion: '正式版'
      })
    }
    const previewLink = links.find((l) => l.downloadType === previewType)
    if (previewLink) {
      options.push({
        version: `${extractBedrockVersionFromUrl(previewLink.downloadUrl)}-preview`,
        type: 'snapshot',
        loaderVersion: '預覽版 Preview'
      })
    }
    return options
  }

  return []
}

async function resolveDownloadInfo(
  coreType: Exclude<ServerCoreType, 'custom'>,
  mcVersion: string
): Promise<{ url: string; fileName: string; isInstaller?: boolean; isBedrockZip?: boolean; loaderVersion?: string }> {
  if (coreType === 'vanilla') {
    interface MojangManifest {
      versions: { id: string; url: string }[]
    }
    const manifest = await fetchJson<MojangManifest>('https://piston-meta.mojang.com/mc/game/version_manifest_v2.json')
    const entry = manifest.versions.find((v) => v.id === mcVersion)
    if (!entry) throw new Error(`找不到 Vanilla 版本：${mcVersion}`)

    interface MojangVersionMeta {
      downloads?: { server?: { url: string } }
    }
    const meta = await fetchJson<MojangVersionMeta>(entry.url)
    const serverUrl = meta.downloads?.server?.url
    if (!serverUrl) throw new Error(`Vanilla ${mcVersion} 沒有提供伺服器端檔案`)

    return {
      url: serverUrl,
      fileName: `vanilla-${mcVersion}.jar`
    }
  }

  if (coreType === 'paper') {
    interface PaperFillV3Download {
      name: string
      url: string
    }
    interface PaperFillV3Build {
      id: number
      channel?: string
      downloads?: Record<string, PaperFillV3Download>
    }
    const builds = await fetchJson<PaperFillV3Build[]>(
      `https://fill.papermc.io/v3/projects/paper/versions/${encodeURIComponent(mcVersion)}/builds`
    )
    if (!Array.isArray(builds) || builds.length === 0) {
      throw new Error(`Paper ${mcVersion} 找不到可用建置`)
    }
    const preferred =
      builds.find((b) => b.channel === 'STABLE' || b.channel === 'DEFAULT') ?? builds[0]
    const download =
      preferred.downloads?.['server:default'] ??
      (preferred.downloads ? Object.values(preferred.downloads)[0] : undefined)
    if (!download?.url || !download?.name) {
      throw new Error(`Paper ${mcVersion} (build #${preferred.id}) 找不到下載連結`)
    }
    return {
      url: download.url,
      fileName: download.name
    }
  }

  if (coreType === 'fabric') {
    interface FabricLoaderEntry {
      loader: { version: string; stable: boolean }
    }
    interface FabricInstallerEntry {
      version: string
      stable: boolean
    }
    const [loaders, installers] = await Promise.all([
      fetchJson<FabricLoaderEntry[]>(
        `https://meta.fabricmc.net/v2/versions/loader/${encodeURIComponent(mcVersion)}`
      ),
      fetchJson<FabricInstallerEntry[]>('https://meta.fabricmc.net/v2/versions/installer')
    ])

    const loader = loaders.find((l) => l.loader.stable) ?? loaders[0]
    const installer = installers.find((i) => i.stable) ?? installers[0]
    if (!loader || !installer) {
      throw new Error(`Fabric ${mcVersion} 找不到可用的 Loader 或 Installer`)
    }

    const loaderVer = loader.loader.version
    const installerVer = installer.version
    return {
      url: `https://meta.fabricmc.net/v2/versions/loader/${encodeURIComponent(mcVersion)}/${encodeURIComponent(loaderVer)}/${encodeURIComponent(installerVer)}/server/jar`,
      fileName: `fabric-server-mc.${mcVersion}-loader.${loaderVer}.jar`,
      loaderVersion: loaderVer
    }
  }

  if (coreType === 'forge') {
    const versions = await listCoreVersions('forge')
    const matched = versions.find((v) => v.version === mcVersion)
    if (!matched?.loaderVersion) {
      throw new Error(`找不到 Forge ${mcVersion} 對應的安裝器版本`)
    }
    const fullVer = `${mcVersion}-${matched.loaderVersion}`
    const fileName = `forge-${fullVer}-installer.jar`
    return {
      url: `https://maven.minecraftforge.net/net/minecraftforge/forge/${encodeURIComponent(fullVer)}/${encodeURIComponent(fileName)}`,
      fileName,
      isInstaller: true,
      loaderVersion: matched.loaderVersion
    }
  }

  if (coreType === 'neoforge') {
    const versions = await listCoreVersions('neoforge')
    const matched = versions.find((v) => v.version === mcVersion)
    if (!matched?.loaderVersion) {
      throw new Error(`找不到 NeoForge ${mcVersion} 對應的安裝器版本`)
    }
    const neoVer = matched.loaderVersion
    const fileName = `neoforge-${neoVer}-installer.jar`
    return {
      url: `https://maven.neoforged.net/releases/net/neoforged/neoforge/${encodeURIComponent(neoVer)}/${encodeURIComponent(fileName)}`,
      fileName,
      isInstaller: true,
      loaderVersion: neoVer
    }
  }

  if (coreType === 'bedrock') {
    const links = await fetchBedrockLinks()
    const isWin = process.platform === 'win32'
    const isPreview = mcVersion.toLowerCase().includes('preview')
    const targetType = isWin
      ? isPreview
        ? 'serverBedrockPreviewWindows'
        : 'serverBedrockWindows'
      : isPreview
        ? 'serverBedrockPreviewLinux'
        : 'serverBedrockLinux'

    const matched = links.find((l) => l.downloadType === targetType)
    if (!matched?.downloadUrl) {
      throw new Error(`找不到基岩版 ${mcVersion} 的官方下載連結`)
    }
    const fileName = path.basename(new URL(matched.downloadUrl).pathname) || `bedrock-server-${mcVersion}.zip`
    return {
      url: matched.downloadUrl,
      fileName,
      isBedrockZip: true
    }
  }

  throw new Error(`不支援的核心類型：${coreType}`)
}

async function runInstallerJar(
  javaPath: string,
  installerPath: string,
  targetDir: string,
  onOutput?: (line: string) => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(javaPath, ['-jar', installerPath, '--installServer'], {
      cwd: targetDir,
      windowsHide: true,
      stdio: 'pipe'
    })

    let stderrTail = ''
    child.stdout.on('data', (chunk: Buffer) => {
      const lines = chunk.toString('utf-8').split(/\r?\n/).filter(Boolean)
      const last = lines[lines.length - 1]
      if (last) onOutput?.(last)
    })

    child.stderr.on('data', (chunk: Buffer) => {
      stderrTail += chunk.toString('utf-8')
      if (stderrTail.length > 2000) stderrTail = stderrTail.slice(-2000)
    })

    child.on('error', (err) => reject(new Error(`無法啟動安裝器 Java 進程：${err.message}`)))
    child.on('close', (code) => {
      if (code === 0) {
        resolve()
      } else {
        reject(new Error(`核心安裝器執行失敗（結束碼 ${code}）：${stderrTail.trim().slice(-300)}`))
      }
    })
  })
}

async function findArgsFileRelative(targetDir: string): Promise<string | null> {
  const argsFileName = process.platform === 'win32' ? 'win_args.txt' : 'unix_args.txt'
  const librariesRoot = path.join(targetDir, 'libraries')

  async function walk(dir: string, depth: number): Promise<string | null> {
    if (depth > 6) return null
    let entries
    try {
      entries = await fs.readdir(dir, { withFileTypes: true })
    } catch {
      return null
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name)
      if (entry.isFile() && entry.name === argsFileName) {
        return path.relative(targetDir, full).replace(/\\/g, '/')
      }
      if (entry.isDirectory()) {
        const found = await walk(full, depth + 1)
        if (found) return found
      }
    }
    return null
  }

  return walk(librariesRoot, 0)
}

export async function downloadServerCore(
  params: {
    taskId: string
    coreType: Exclude<ServerCoreType, 'custom'>
    mcVersion: string
    targetDir: string
    javaPath?: string
  },
  onProgress?: (event: DownloadProgressEvent) => void
): Promise<CoreInstallResult> {
  const { taskId, coreType, mcVersion, targetDir, javaPath } = params
  onProgress?.({
    taskId,
    stage: 'resolving',
    percent: 0,
    message: `正在查詢 ${coreType} ${mcVersion} 最新檔案...`
  })

  try {
    const info = await resolveDownloadInfo(coreType, mcVersion)
    await fs.mkdir(targetDir, { recursive: true })

    const finalPath = path.join(targetDir, info.fileName)
    const tempPath = `${finalPath}.downloading`

    const res = await fetch(info.url, {
      headers: { 'User-Agent': info.isBedrockZip ? BEDROCK_BROWSER_UA : USER_AGENT }
    })
    if (!res.ok || !res.body) {
      throw new Error(`下載失敗 (HTTP ${res.status})`)
    }

    const totalBytes = Number(res.headers.get('content-length') ?? 0)
    let downloadedBytes = 0
    let lastReportAt = 0

    const nodeStream = Readable.fromWeb(res.body as unknown as import('stream/web').ReadableStream)
    nodeStream.on('data', (chunk: Buffer) => {
      downloadedBytes += chunk.length
      const now = Date.now()
      if (now - lastReportAt >= 120) {
        lastReportAt = now
        const maxPct = info.isInstaller || info.isBedrockZip ? 75 : 99
        const percent = totalBytes > 0 ? Math.min(maxPct, Math.round((downloadedBytes / totalBytes) * maxPct)) : 35
        onProgress?.({
          taskId,
          stage: 'downloading',
          percent,
          downloadedBytes,
          totalBytes,
          message: `正在下載 ${info.fileName}...`
        })
      }
    })

    const fileStream = createWriteStream(tempPath)
    await pipeline(nodeStream, fileStream)
    await fs.rename(tempPath, finalPath)

    // 基岩版官方封裝為 zip，下載後安全解壓並清理壓縮檔
    if (info.isBedrockZip) {
      onProgress?.({
        taskId,
        stage: 'installing',
        percent: 85,
        message: '正在解壓縮基岩版伺服器檔案...'
      })

      const zip = new AdmZip(finalPath)
      const preserveIfExists = new Set(['server.properties', 'allowlist.json', 'permissions.json'])
      const resolvedRoot = path.resolve(targetDir)

      for (const entry of zip.getEntries()) {
        const normalized = entry.entryName.replace(/\\/g, '/')
        if (normalized.includes('..') || path.isAbsolute(normalized)) {
          throw new Error('壓縮檔包含不安全路徑，已中止解壓縮')
        }
        const outPath = path.resolve(resolvedRoot, normalized)
        const rel = path.relative(resolvedRoot, outPath)
        if (rel.startsWith('..') || path.isAbsolute(rel)) {
          throw new Error('壓縮檔路徑超出目標資料夾邊界')
        }

        if (entry.isDirectory) {
          await fs.mkdir(outPath, { recursive: true })
          continue
        }

        if (preserveIfExists.has(normalized.toLowerCase())) {
          try {
            await fs.access(outPath)
            continue
          } catch {
            // file doesn't exist yet, extract normally
          }
        }

        await fs.mkdir(path.dirname(outPath), { recursive: true })
        await fs.writeFile(outPath, entry.getData())
      }

      await fs.rm(finalPath, { force: true }).catch(() => undefined)

      const exeName = process.platform === 'win32' ? 'bedrock_server.exe' : 'bedrock_server'
      const exePath = path.join(targetDir, exeName)
      try {
        await fs.access(exePath)
      } catch {
        throw new Error(`解壓縮完成，但找不到基岩版執行檔：${exeName}`)
      }
      if (process.platform !== 'win32') {
        await fs.chmod(exePath, 0o755).catch(() => undefined)
      }

      onProgress?.({
        taskId,
        stage: 'done',
        percent: 100,
        message: `基岩版 ${mcVersion} 安裝完成：${exeName}`
      })

      return {
        jarFile: exeName,
        fullPath: exePath,
        launchMode: 'executable'
      }
    }

    // Forge / NeoForge 需執行 --installServer 產生 libraries 與 args 檔
    if (info.isInstaller) {
      if (!javaPath) {
        throw new Error(`安裝 ${coreType} 需要有效的 Java 執行檔路徑`)
      }

      onProgress?.({
        taskId,
        stage: 'installing',
        percent: 65,
        message: `正在執行 ${coreType} 伺服器安裝器（約需 30–90 秒，請稍候）...`
      })

      await runInstallerJar(javaPath, finalPath, targetDir, (line) => {
        onProgress?.({
          taskId,
          stage: 'installing',
          percent: 80,
          message: `安裝中：${line.slice(0, 72)}`
        })
      })

      // 清理安裝器與其 log，保持目錄整潔
      await fs.rm(finalPath, { force: true }).catch(() => undefined)
      await fs.rm(`${finalPath}.log`, { force: true }).catch(() => undefined)

      const argsRel = await findArgsFileRelative(targetDir)
      if (argsRel) {
        onProgress?.({
          taskId,
          stage: 'done',
          percent: 100,
          message: `${coreType} ${mcVersion} 安裝完成（args 啟動模式）`
        })
        return {
          jarFile: info.fileName,
          fullPath: path.join(targetDir, argsRel),
          launchMode: 'args-file',
          argsFile: argsRel
        }
      }

      // 舊版 Forge (1.16.5 以下) 會直接在根目錄產生 forge-*.jar
      const rootEntries = await fs.readdir(targetDir)
      const legacyJar = rootEntries.find(
        (name) =>
          name.toLowerCase().endsWith('.jar') &&
          !name.toLowerCase().includes('installer') &&
          (name.toLowerCase().startsWith('forge') || name.toLowerCase().startsWith('minecraft_server'))
      )
      if (!legacyJar) {
        throw new Error(`安裝器執行完畢，但找不到 ${coreType} 的啟動參數檔或核心 jar`)
      }

      onProgress?.({
        taskId,
        stage: 'done',
        percent: 100,
        message: `${coreType} ${mcVersion} 安裝完成：${legacyJar}`
      })
      return {
        jarFile: legacyJar,
        fullPath: path.join(targetDir, legacyJar),
        launchMode: 'jar'
      }
    }

    onProgress?.({
      taskId,
      stage: 'done',
      percent: 100,
      downloadedBytes,
      totalBytes: totalBytes || downloadedBytes,
      message: `下載完成：${info.fileName}`
    })

    return {
      jarFile: info.fileName,
      fullPath: finalPath,
      launchMode: 'jar'
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    onProgress?.({
      taskId,
      stage: 'error',
      percent: 0,
      message
    })
    throw err
  }
}

export async function checkBedrockUpdate(instance: ServerInstance): Promise<BedrockUpdateStatus> {
  const isPreview = instance.mcVersion.toLowerCase().includes('preview')
  const versions = await listCoreVersions('bedrock')
  const matched =
    versions.find((v) => (isPreview ? v.type === 'snapshot' : v.type === 'release')) ?? versions[0]
  if (!matched) {
    throw new Error('無法取得基岩版官方最新版本資訊')
  }

  return {
    currentVersion: instance.mcVersion,
    latestVersion: matched.version,
    updateAvailable: instance.mcVersion.trim() !== matched.version.trim(),
    channel: isPreview ? 'preview' : 'release'
  }
}

export async function updateBedrockInstance(
  instance: ServerInstance,
  targetVersion: string,
  onProgress?: (event: DownloadProgressEvent) => void
): Promise<{ version: string; jarFile: string }> {
  const taskId = `bedrock-update-${instance.id}-${Date.now()}`
  const result = await downloadServerCore(
    {
      taskId,
      coreType: 'bedrock',
      mcVersion: targetVersion,
      targetDir: instance.directory
    },
    onProgress
  )
  return {
    version: targetVersion,
    jarFile: result.jarFile
  }
}
