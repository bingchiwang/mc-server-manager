import { useEffect, useState } from 'react'
import { FolderOpen, Package, Plus, Trash2, Upload, Power, Search, Download, Store, Loader2, Check } from 'lucide-react'
import type { AddonItem, ModrinthSearchHit, ServerInstance } from '@shared/types'
import { useAppStore } from '../store/useAppStore'

type AddonKind = 'mod' | 'plugin'
type SubView = 'installed' | 'store'

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

function formatDownloads(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`
  return String(n)
}

function defaultKindForInstance(instance: ServerInstance): AddonKind {
  if (instance.coreType === 'fabric' || instance.coreType === 'forge' || instance.coreType === 'neoforge') {
    return 'mod'
  }
  return 'plugin'
}

export function AddonsTab({ instance }: { instance: ServerInstance }) {
  const { notify } = useAppStore()
  const [subView, setSubView] = useState<SubView>('installed')
  const [kind, setKind] = useState<AddonKind>(defaultKindForInstance(instance))
  const [items, setItems] = useState<AddonItem[]>([])
  const [loading, setLoading] = useState(true)
  const [dragging, setDragging] = useState(false)

  // Modrinth store state
  const [query, setQuery] = useState('')
  const [filterByVersion, setFilterByVersion] = useState(true)
  const [searching, setSearching] = useState(false)
  const [hits, setHits] = useState<ModrinthSearchHit[]>([])
  const [installingId, setInstallingId] = useState<string | null>(null)
  const [installedProjectIds, setInstalledProjectIds] = useState<Set<string>>(new Set())

  useEffect(() => {
    setKind(defaultKindForInstance(instance))
    setHits([])
    setInstalledProjectIds(new Set())
  }, [instance.id, instance.coreType])

  const loadAddons = async (targetKind: AddonKind = kind) => {
    setLoading(true)
    try {
      const list = await window.mcApi.addons.list(instance.id, targetKind)
      setItems(list)
    } catch (err) {
      notify('error', err instanceof Error ? err.message : String(err))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadAddons(kind)
  }, [instance.id, kind])

  const runModrinthSearch = async (searchQuery = query, useVersionFilter = filterByVersion, targetKind = kind) => {
    setSearching(true)
    try {
      const res = await window.mcApi.modrinth.search({
        instanceId: instance.id,
        query: searchQuery,
        kind: targetKind,
        filterByVersion: useVersionFilter,
        limit: 20
      })
      setHits(res.hits)
    } catch (err) {
      notify('error', err instanceof Error ? err.message : String(err))
    } finally {
      setSearching(false)
    }
  }

  useEffect(() => {
    if (subView === 'store') {
      void runModrinthSearch(query, filterByVersion, kind)
    }
  }, [subView, kind, filterByVersion, instance.id])

  const handleInstallFromDialog = async () => {
    const paths = await window.mcApi.system.selectFiles([{ name: 'Minecraft 模組/插件 (.jar)', extensions: ['jar'] }])
    if (paths.length === 0) return
    try {
      const next = await window.mcApi.addons.install(instance.id, kind, paths)
      setItems(next)
      notify('success', `已安裝 ${paths.length} 個 ${kind === 'mod' ? '模組' : '插件'}（重啟伺服器後生效）`)
    } catch (err) {
      notify('error', err instanceof Error ? err.message : String(err))
    }
  }

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    setDragging(false)
    if (subView !== 'installed') return
    const files = Array.from(e.dataTransfer.files)
    const jarPaths = files
      .map((f) => window.mcApi.getPathForFile(f))
      .filter((p) => p && p.toLowerCase().endsWith('.jar'))

    if (jarPaths.length === 0) {
      notify('error', '請拖曳 .jar 格式的模組或插件檔案')
      return
    }
    try {
      const next = await window.mcApi.addons.install(instance.id, kind, jarPaths)
      setItems(next)
      notify('success', `已拖曳安裝 ${jarPaths.length} 個檔案（重啟伺服器後生效）`)
    } catch (err) {
      notify('error', err instanceof Error ? err.message : String(err))
    }
  }

  const handleToggle = async (item: AddonItem) => {
    try {
      const next = await window.mcApi.addons.toggle(instance.id, kind, item.fileName)
      setItems(next)
      notify('info', `${item.displayName} 已${item.enabled ? '停用' : '啟用'}（重啟生效）`)
    } catch (err) {
      notify('error', err instanceof Error ? err.message : String(err))
    }
  }

  const handleDelete = async (item: AddonItem) => {
    if (!window.confirm(`確定要刪除「${item.displayName}」(${item.fileName}) 嗎？`)) return
    try {
      const next = await window.mcApi.addons.delete(instance.id, kind, item.fileName)
      setItems(next)
      notify('success', `已刪除 ${item.displayName}`)
    } catch (err) {
      notify('error', err instanceof Error ? err.message : String(err))
    }
  }

  const handleQuickInstallModrinth = async (hit: ModrinthSearchHit) => {
    setInstallingId(hit.projectId)
    try {
      const versions = await window.mcApi.modrinth.versions({
        instanceId: instance.id,
        projectId: hit.projectId,
        kind,
        filterByVersion
      })
      if (versions.length === 0) {
        throw new Error(`找不到適用於 ${instance.coreType} ${instance.mcVersion} 的相容檔案`)
      }
      const best = versions[0]
      const fileName = await window.mcApi.modrinth.install({
        instanceId: instance.id,
        kind,
        downloadUrl: best.downloadUrl,
        fileName: best.fileName
      })
      setInstalledProjectIds((prev) => new Set(prev).add(hit.projectId))
      await loadAddons(kind)
      notify('success', `已從 Modrinth 安裝 ${hit.title} (${fileName})，重啟伺服器生效`)
    } catch (err) {
      notify('error', err instanceof Error ? err.message : String(err))
    } finally {
      setInstallingId(null)
    }
  }

  const folderName = kind === 'mod' ? 'mods' : 'plugins'

  if (instance.coreType === 'bedrock') {
    return (
      <div className="space-y-4">
        <div className="rounded-xl border border-teal-500/30 bg-teal-500/10 p-5">
          <h3 className="text-sm font-semibold text-teal-200">基岩版附加包 (Behavior Packs / Resource Packs)</h3>
          <p className="mt-1.5 text-xs leading-relaxed text-teal-100/80">
            基岩版不使用 Java 版 <code>.jar</code> 插件或 Modrinth 模組，而是使用行為包與資源包資料夾。你可以點擊下方按鈕快速開啟對應目錄，並於世界資料夾內設定{' '}
            <code>world_behavior_packs.json</code> / <code>world_resource_packs.json</code>（亦可直接切換至「檔案管理」分頁編輯）。
          </p>
          <div className="mt-4 flex flex-wrap gap-2.5">
            <button
              onClick={() => void window.mcApi.system.openFolder(`${instance.directory}\\behavior_packs`)}
              className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-teal-500/40 bg-zinc-900 px-3.5 py-2 text-xs font-medium text-teal-200 hover:bg-zinc-800"
            >
              <FolderOpen className="h-3.5 w-3.5" />
              開啟 behavior_packs
            </button>
            <button
              onClick={() => void window.mcApi.system.openFolder(`${instance.directory}\\resource_packs`)}
              className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-teal-500/40 bg-zinc-900 px-3.5 py-2 text-xs font-medium text-teal-200 hover:bg-zinc-800"
            >
              <FolderOpen className="h-3.5 w-3.5" />
              開啟 resource_packs
            </button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div
      onDragOver={(e) => {
        if (subView !== 'installed') return
        e.preventDefault()
        setDragging(true)
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => void handleDrop(e)}
      className="space-y-4"
    >
      {/* Top toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-900/70 p-3">
        <div className="flex flex-wrap items-center gap-2">
          {/* Sub-view switch */}
          <div className="flex rounded-lg border border-zinc-800 bg-zinc-950 p-0.5">
            <button
              onClick={() => setSubView('installed')}
              className={`flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition ${
                subView === 'installed' ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Package className="h-3.5 w-3.5" />
              已安裝 ({items.length})
            </button>
            <button
              onClick={() => setSubView('store')}
              className={`flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition ${
                subView === 'store' ? 'bg-emerald-600 text-white' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Store className="h-3.5 w-3.5" />
              Modrinth 線上商店
            </button>
          </div>

          <div className="h-5 w-px bg-zinc-800" />

          {/* Mod vs Plugin */}
          <div className="flex items-center gap-1">
            <button
              onClick={() => setKind('plugin')}
              className={`cursor-pointer rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                kind === 'plugin' ? 'bg-sky-600/20 text-sky-300 ring-1 ring-sky-500/40' : 'bg-zinc-800 text-zinc-400'
              }`}
            >
              插件 (plugins)
            </button>
            <button
              onClick={() => setKind('mod')}
              className={`cursor-pointer rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                kind === 'mod' ? 'bg-amber-600/20 text-amber-300 ring-1 ring-amber-500/40' : 'bg-zinc-800 text-zinc-400'
              }`}
            >
              模組 (mods)
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => void window.mcApi.system.openFolder(`${instance.directory}\\${folderName}`)}
            className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-xs text-zinc-200 hover:bg-zinc-700"
          >
            <FolderOpen className="h-3.5 w-3.5" />
            開啟資料夾
          </button>
          {subView === 'installed' && (
            <button
              onClick={() => void handleInstallFromDialog()}
              className="flex cursor-pointer items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
            >
              <Plus className="h-3.5 w-3.5" />
              匯入 .jar
            </button>
          )}
        </div>
      </div>

      {subView === 'installed' ? (
        <>
          {/* Dropzone */}
          <div
            className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-5 text-center transition ${
              dragging
                ? 'border-emerald-400 bg-emerald-500/10 text-emerald-200'
                : 'border-zinc-800 bg-zinc-900/40 text-zinc-400'
            }`}
          >
            <Upload className="mb-1.5 h-5 w-5 text-emerald-400" />
            <p className="text-xs font-medium">
              拖曳 <code>.jar</code> 檔案到此處安裝到 <code>{folderName}/</code>，或切換上方「Modrinth 線上商店」一鍵下載
            </p>
          </div>

          {loading ? (
            <div className="py-10 text-center text-sm text-zinc-500">正在掃描 {folderName} 目錄...</div>
          ) : items.length === 0 ? (
            <div className="rounded-xl border border-zinc-800 bg-zinc-900/50 py-12 text-center text-xs text-zinc-500">
              目前 <code>{folderName}/</code> 內尚無任何檔案。
            </div>
          ) : (
            <div className="space-y-2">
              {items.map((item) => (
                <div
                  key={item.fileName}
                  className={`flex items-center justify-between gap-4 rounded-xl border p-4 transition ${
                    item.enabled
                      ? 'border-zinc-800 bg-zinc-900/70'
                      : 'border-zinc-800/60 bg-zinc-950/60 opacity-65'
                  }`}
                >
                  <div className="flex min-w-0 items-start gap-3">
                    <div
                      className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                        item.enabled ? 'bg-emerald-500/15 text-emerald-400' : 'bg-zinc-800 text-zinc-500'
                      }`}
                    >
                      <Package className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-sm font-semibold text-zinc-100">{item.displayName}</span>
                        {item.version && (
                          <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-zinc-300">
                            v{item.version}
                          </span>
                        )}
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                            item.enabled ? 'bg-emerald-500/15 text-emerald-300' : 'bg-zinc-800 text-zinc-400'
                          }`}
                        >
                          {item.enabled ? '已啟用' : '已停用'}
                        </span>
                      </div>
                      {item.description && (
                        <p className="mt-0.5 line-clamp-1 text-xs text-zinc-400">{item.description}</p>
                      )}
                      <p className="mt-1 font-mono text-[11px] text-zinc-500">
                        {item.fileName} · {formatSize(item.sizeBytes)}
                      </p>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      onClick={() => void handleToggle(item)}
                      className={`flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                        item.enabled
                          ? 'border-amber-500/30 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20'
                          : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                      }`}
                    >
                      <Power className="h-3.5 w-3.5" />
                      {item.enabled ? '停用' : '啟用'}
                    </button>
                    <button
                      onClick={() => void handleDelete(item)}
                      title="刪除檔案"
                      className="cursor-pointer rounded-lg border border-zinc-800 bg-zinc-900 p-2 text-zinc-400 hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      ) : (
        /* Modrinth Store view */
        <div className="space-y-4">
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void runModrinthSearch(query, filterByVersion, kind)
            }}
            className="flex flex-wrap items-center gap-2.5 rounded-xl border border-zinc-800 bg-zinc-900/70 p-3"
          >
            <div className="relative min-w-56 flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-zinc-500" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={`搜尋 Modrinth ${kind === 'mod' ? '模組' : '插件'}（例如：EssentialsX、Lithium、Create、LuckPerms）`}
                className="w-full rounded-lg border border-zinc-700 bg-zinc-950 py-2 pr-3 pl-9 text-xs text-zinc-100 outline-none focus:border-emerald-500"
              />
            </div>

            <label className="flex cursor-pointer items-center gap-1.5 text-xs text-zinc-300">
              <input
                type="checkbox"
                checked={filterByVersion}
                onChange={(e) => setFilterByVersion(e.target.checked)}
                className="rounded accent-emerald-500"
              />
              僅顯示 {instance.mcVersion} 相容版
            </label>

            <button
              type="submit"
              disabled={searching}
              className="flex cursor-pointer items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
            >
              {searching ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
              搜尋
            </button>
          </form>

          {searching ? (
            <div className="flex items-center justify-center gap-2 py-14 text-sm text-zinc-400">
              <Loader2 className="h-4 w-4 animate-spin text-emerald-400" />
              正在向 Modrinth 查詢熱門與相容資源...
            </div>
          ) : hits.length === 0 ? (
            <div className="rounded-xl border border-zinc-800 bg-zinc-900/50 py-12 text-center text-xs text-zinc-500">
              找不到符合條件的資源，可嘗試更換關鍵字或取消勾選版本篩選。
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {hits.map((hit) => {
                const isInstalling = installingId === hit.projectId
                const isJustInstalled = installedProjectIds.has(hit.projectId)
                return (
                  <div
                    key={hit.projectId}
                    className="flex items-start justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-900/70 p-4"
                  >
                    <div className="flex min-w-0 items-start gap-3">
                      {hit.iconUrl ? (
                        <img
                          src={hit.iconUrl}
                          alt={hit.title}
                          className="h-11 w-11 shrink-0 rounded-lg border border-zinc-800 bg-zinc-950 object-cover"
                        />
                      ) : (
                        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-zinc-800 text-zinc-400">
                          <Package className="h-5 w-5" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <h4 className="truncate text-sm font-semibold text-zinc-100">{hit.title}</h4>
                          <span className="shrink-0 text-[11px] text-zinc-500">by {hit.author}</span>
                        </div>
                        <p className="mt-1 line-clamp-2 text-xs text-zinc-400">{hit.description}</p>
                        <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-zinc-500">
                          <span>下載 {formatDownloads(hit.downloads)}</span>
                          {hit.categories.slice(0, 3).map((cat) => (
                            <span key={cat} className="rounded bg-zinc-800/80 px-1.5 py-0.5 text-[10px] text-zinc-400">
                              {cat}
                            </span>
                          ))}
                        </div>
                      </div>
                    </div>

                    <button
                      disabled={isInstalling}
                      onClick={() => void handleQuickInstallModrinth(hit)}
                      className={`flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition disabled:opacity-50 ${
                        isJustInstalled
                          ? 'border border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                          : 'bg-emerald-600 text-white hover:bg-emerald-500'
                      }`}
                    >
                      {isInstalling ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : isJustInstalled ? (
                        <Check className="h-3.5 w-3.5" />
                      ) : (
                        <Download className="h-3.5 w-3.5" />
                      )}
                      {isInstalling ? '安裝中' : isJustInstalled ? '已安裝' : '安裝'}
                    </button>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
