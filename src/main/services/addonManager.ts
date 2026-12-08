import { promises as fs } from 'fs'
import path from 'path'
import AdmZip from 'adm-zip'
import type { AddonItem, ServerInstance } from '@shared/types'
import { resolveSafeChildPath } from './instanceStore'

export type AddonKind = 'mod' | 'plugin'

export function getDefaultAddonKind(instance: ServerInstance): AddonKind {
  if (instance.coreType === 'fabric' || instance.coreType === 'forge' || instance.coreType === 'neoforge') {
    return 'mod'
  }
  return 'plugin'
}

function getAddonFolderName(kind: AddonKind): string {
  return kind === 'mod' ? 'mods' : 'plugins'
}

function parseSimpleYamlField(content: string, field: string): string | undefined {
  const regex = new RegExp(`^${field}\\s*:\\s*["']?([^"'\\r\\n#]+)["']?`, 'm')
  const match = content.match(regex)
  return match?.[1]?.trim()
}

function parseSimpleTomlField(content: string, field: string): string | undefined {
  const regex = new RegExp(`^\\s*${field}\\s*=\\s*["']([^"'\\r\\n]+)["']`, 'm')
  const match = content.match(regex)
  return match?.[1]?.trim()
}

function inspectJarMetadata(jarPath: string, kind: AddonKind): { displayName?: string; version?: string; description?: string } {
  try {
    const zip = new AdmZip(jarPath)

    if (kind === 'mod') {
      const fabricEntry = zip.getEntry('fabric.mod.json')
      if (fabricEntry) {
        const parsed = JSON.parse(fabricEntry.getData().toString('utf-8')) as {
          name?: string
          id?: string
          version?: string
          description?: string
        }
        return {
          displayName: parsed.name || parsed.id,
          version: parsed.version,
          description: parsed.description
        }
      }

      const tomlEntry = zip.getEntry('META-INF/neoforge.mods.toml') ?? zip.getEntry('META-INF/mods.toml')
      if (tomlEntry) {
        const tomlText = tomlEntry.getData().toString('utf-8')
        const rawVer = parseSimpleTomlField(tomlText, 'version')
        return {
          displayName: parseSimpleTomlField(tomlText, 'displayName') || parseSimpleTomlField(tomlText, 'modId'),
          version: rawVer && !rawVer.includes('${') ? rawVer : undefined,
          description: parseSimpleTomlField(tomlText, 'description')
        }
      }
    }

    const pluginEntry = zip.getEntry('paper-plugin.yml') ?? zip.getEntry('plugin.yml')
    if (pluginEntry) {
      const yamlText = pluginEntry.getData().toString('utf-8')
      return {
        displayName: parseSimpleYamlField(yamlText, 'name'),
        version: parseSimpleYamlField(yamlText, 'version'),
        description: parseSimpleYamlField(yamlText, 'description')
      }
    }
  } catch {
    // 無法解析 metadata 時退回檔名顯示
  }
  return {}
}

export async function listAddons(instance: ServerInstance, kind: AddonKind): Promise<AddonItem[]> {
  const dir = resolveSafeChildPath(instance.directory, getAddonFolderName(kind))
  let entries
  try {
    entries = await fs.readdir(dir, { withFileTypes: true })
  } catch {
    return []
  }

  const items: AddonItem[] = []
  for (const entry of entries) {
    if (!entry.isFile()) continue
    const lower = entry.name.toLowerCase()
    const isEnabled = lower.endsWith('.jar')
    const isDisabled = lower.endsWith('.jar.disabled')
    if (!isEnabled && !isDisabled) continue

    const fullPath = path.join(dir, entry.name)
    const stat = await fs.stat(fullPath)
    const meta = inspectJarMetadata(fullPath, kind)
    const fallbackName = entry.name.replace(/\.jar(\.disabled)?$/i, '')

    items.push({
      fileName: entry.name,
      filePath: fullPath,
      enabled: isEnabled,
      sizeBytes: stat.size,
      modifiedAt: stat.mtime.toISOString(),
      kind,
      displayName: meta.displayName || fallbackName,
      version: meta.version,
      description: meta.description
    })
  }

  return items.sort((a, b) => a.displayName.localeCompare(b.displayName))
}

export async function installAddonFiles(
  instance: ServerInstance,
  kind: AddonKind,
  sourcePaths: string[]
): Promise<AddonItem[]> {
  const dir = resolveSafeChildPath(instance.directory, getAddonFolderName(kind))
  await fs.mkdir(dir, { recursive: true })

  for (const src of sourcePaths) {
    const baseName = path.basename(src)
    if (!baseName.toLowerCase().endsWith('.jar')) {
      continue
    }
    const dest = resolveSafeChildPath(dir, baseName)
    await fs.copyFile(src, dest)
  }

  return listAddons(instance, kind)
}

export async function toggleAddon(
  instance: ServerInstance,
  kind: AddonKind,
  fileName: string
): Promise<AddonItem[]> {
  const dir = resolveSafeChildPath(instance.directory, getAddonFolderName(kind))
  const currentPath = resolveSafeChildPath(dir, fileName)

  let nextName: string
  if (fileName.toLowerCase().endsWith('.jar.disabled')) {
    nextName = fileName.slice(0, -'.disabled'.length)
  } else if (fileName.toLowerCase().endsWith('.jar')) {
    nextName = `${fileName}.disabled`
  } else {
    throw new Error('僅支援切換 .jar 檔案狀態')
  }

  const nextPath = resolveSafeChildPath(dir, nextName)
  await fs.rename(currentPath, nextPath)
  return listAddons(instance, kind)
}

export async function deleteAddon(
  instance: ServerInstance,
  kind: AddonKind,
  fileName: string
): Promise<AddonItem[]> {
  const dir = resolveSafeChildPath(instance.directory, getAddonFolderName(kind))
  const targetPath = resolveSafeChildPath(dir, fileName)
  await fs.rm(targetPath, { force: true })
  return listAddons(instance, kind)
}
