import { createWriteStream, promises as fs } from 'fs'
import path from 'path'
import { pipeline } from 'stream/promises'
import { Readable } from 'stream'
import type { ModrinthSearchHit, ModrinthVersionFile, ServerCoreType, ServerInstance } from '@shared/types'
import { resolveSafeChildPath } from './instanceStore'
import type { AddonKind } from './addonManager'

const MODRINTH_API = 'https://api.modrinth.com/v2'
const USER_AGENT = 'MC-Server-Manager/0.2.0 (Desktop)'

function getModrinthLoaders(coreType: ServerCoreType, kind: AddonKind): string[] {
  if (kind === 'plugin') {
    return ['paper', 'spigot', 'bukkit', 'purpur']
  }
  if (coreType === 'fabric') return ['fabric']
  if (coreType === 'forge') return ['forge']
  if (coreType === 'neoforge') return ['neoforge']
  return ['fabric', 'forge', 'neoforge']
}

function isConcreteMcVersion(mcVersion: string): boolean {
  return /^\d+\.\d+(?:\.\d+)?$/.test(mcVersion.trim())
}

export async function searchModrinth(params: {
  query: string
  coreType: ServerCoreType
  mcVersion: string
  kind: AddonKind
  limit?: number
  offset?: number
  filterByVersion?: boolean
}): Promise<{ hits: ModrinthSearchHit[]; totalHits: number }> {
  const facets: string[][] = []
  facets.push([`project_type:${params.kind === 'plugin' ? 'plugin' : 'mod'}`])

  const loaders = getModrinthLoaders(params.coreType, params.kind)
  if (loaders.length > 0) {
    facets.push(loaders.map((l) => `categories:${l}`))
  }

  if (params.filterByVersion !== false && isConcreteMcVersion(params.mcVersion)) {
    facets.push([`versions:${params.mcVersion.trim()}`])
  }

  const url = new URL(`${MODRINTH_API}/search`)
  url.searchParams.set('query', params.query.trim())
  url.searchParams.set('facets', JSON.stringify(facets))
  url.searchParams.set('limit', String(params.limit ?? 20))
  url.searchParams.set('offset', String(params.offset ?? 0))

  const res = await fetch(url.toString(), {
    headers: { 'User-Agent': USER_AGENT }
  })
  if (!res.ok) {
    throw new Error(`Modrinth 搜尋失敗 (HTTP ${res.status})`)
  }

  interface RawSearchResponse {
    total_hits: number
    hits: {
      project_id: string
      slug: string
      title: string
      description: string
      author: string
      downloads: number
      icon_url?: string
      categories?: string[]
      latest_version?: string
      project_type: string
    }[]
  }

  const data = (await res.json()) as RawSearchResponse
  return {
    totalHits: data.total_hits,
    hits: data.hits.map((h) => ({
      projectId: h.project_id,
      slug: h.slug,
      title: h.title,
      description: h.description,
      author: h.author,
      downloads: h.downloads,
      iconUrl: h.icon_url || undefined,
      categories: h.categories ?? [],
      latestVersion: h.latest_version,
      projectType: h.project_type
    }))
  }
}

export async function getModrinthVersions(params: {
  projectId: string
  coreType: ServerCoreType
  mcVersion: string
  kind: AddonKind
  filterByVersion?: boolean
}): Promise<ModrinthVersionFile[]> {
  const url = new URL(`${MODRINTH_API}/project/${encodeURIComponent(params.projectId)}/version`)
  const loaders = getModrinthLoaders(params.coreType, params.kind)
  if (loaders.length > 0) {
    url.searchParams.set('loaders', JSON.stringify(loaders))
  }
  if (params.filterByVersion !== false && isConcreteMcVersion(params.mcVersion)) {
    url.searchParams.set('game_versions', JSON.stringify([params.mcVersion.trim()]))
  }

  const res = await fetch(url.toString(), {
    headers: { 'User-Agent': USER_AGENT }
  })
  if (!res.ok) {
    throw new Error(`無法取得版本列表 (HTTP ${res.status})`)
  }

  interface RawVersion {
    id: string
    name: string
    version_number: string
    game_versions: string[]
    loaders: string[]
    date_published: string
    files: {
      url: string
      filename: string
      primary: boolean
      size: number
    }[]
  }

  const versions = (await res.json()) as RawVersion[]
  const results: ModrinthVersionFile[] = []
  for (const v of versions.slice(0, 20)) {
    const file = v.files.find((f) => f.primary) ?? v.files[0]
    if (!file) continue
    results.push({
      id: v.id,
      name: v.name,
      versionNumber: v.version_number,
      gameVersions: v.game_versions,
      loaders: v.loaders,
      fileName: file.filename,
      downloadUrl: file.url,
      sizeBytes: file.size,
      datePublished: v.date_published
    })
  }
  return results
}

export async function installModrinthFile(params: {
  instance: ServerInstance
  kind: AddonKind
  downloadUrl: string
  fileName: string
}): Promise<string> {
  const safeName = path.basename(params.fileName)
  if (!safeName.toLowerCase().endsWith('.jar')) {
    throw new Error('僅允許安裝 .jar 檔案')
  }

  const parsedUrl = new URL(params.downloadUrl)
  if (parsedUrl.protocol !== 'https:' || !parsedUrl.hostname.endsWith('modrinth.com')) {
    throw new Error('拒絕從非 Modrinth 官方網域下載檔案')
  }

  const folderName = params.kind === 'mod' ? 'mods' : 'plugins'
  const targetDir = resolveSafeChildPath(params.instance.directory, folderName)
  await fs.mkdir(targetDir, { recursive: true })

  const finalPath = resolveSafeChildPath(targetDir, safeName)
  const tempPath = `${finalPath}.downloading`

  const res = await fetch(params.downloadUrl, {
    headers: { 'User-Agent': USER_AGENT }
  })
  if (!res.ok || !res.body) {
    throw new Error(`下載失敗 (HTTP ${res.status})`)
  }

  const nodeStream = Readable.fromWeb(res.body as unknown as import('stream/web').ReadableStream)
  await pipeline(nodeStream, createWriteStream(tempPath))
  await fs.rename(tempPath, finalPath)

  return safeName
}
