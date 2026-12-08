import { useEffect, useState } from 'react'
import { Save, Trash2, Zap, AlertTriangle } from 'lucide-react'
import type { ServerInstance } from '@shared/types'
import { useAppStore } from '../store/useAppStore'

export function JvmSettingsTab({ instance }: { instance: ServerInstance }) {
  const { javaRuntimes, systemInfo, statuses, refreshInstances, notify } = useAppStore()
  const status = statuses[instance.id]?.status ?? 'stopped'
  const isStopped = status === 'stopped' || status === 'crashed'

  const [name, setName] = useState(instance.name)
  const [jarFile, setJarFile] = useState(instance.jarFile)
  const [availableJars, setAvailableJars] = useState<string[]>([])
  const [javaPath, setJavaPath] = useState(instance.javaPath)
  const [minMemoryMb, setMinMemoryMb] = useState(instance.minMemoryMb)
  const [maxMemoryMb, setMaxMemoryMb] = useState(instance.maxMemoryMb)
  const [useAikarFlags, setUseAikarFlags] = useState(instance.useAikarFlags)
  const [autoUpdateBedrock, setAutoUpdateBedrock] = useState(Boolean(instance.autoUpdateBedrock))
  const [customJvmArgsText, setCustomJvmArgsText] = useState(instance.customJvmArgs.join(' '))
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    setName(instance.name)
    setJarFile(instance.jarFile)
    setJavaPath(instance.javaPath)
    setMinMemoryMb(instance.minMemoryMb)
    setMaxMemoryMb(instance.maxMemoryMb)
    setUseAikarFlags(instance.useAikarFlags)
    setAutoUpdateBedrock(Boolean(instance.autoUpdateBedrock))
    setCustomJvmArgsText(instance.customJvmArgs.join(' '))

    window.mcApi.instances.scanJars(instance.directory).then(setAvailableJars).catch(() => setAvailableJars([]))
  }, [instance])

  const handleBrowseJava = async () => {
    const picked = await window.mcApi.system.selectJavaExe()
    if (picked) {
      setJavaPath(picked.path)
      notify('info', `已指定 Java ${picked.majorVersion} (${picked.version})`)
    }
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    try {
      await window.mcApi.instances.update({
        id: instance.id,
        name: name.trim() || instance.name,
        jarFile: jarFile.trim() || instance.jarFile,
        javaPath: javaPath.trim(),
        minMemoryMb,
        maxMemoryMb,
        useAikarFlags,
        autoUpdateBedrock: instance.coreType === 'bedrock' ? autoUpdateBedrock : false,
        customJvmArgs: customJvmArgsText
          .split(/\s+/)
          .map((s) => s.trim())
          .filter(Boolean)
      })
      await refreshInstances()
      notify('success', '啟動與實例設定已儲存（下次啟動時生效）')
    } catch (err) {
      notify('error', err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (deleteFiles: boolean) => {
    if (!isStopped) {
      notify('error', '請先停止伺服器再刪除實例')
      return
    }
    const msg = deleteFiles
      ? `確定要徹底刪除「${instance.name}」並移除磁碟上的所有檔案與世界存檔嗎？此操作無法復原！`
      : `確定要從管理清單中移除「${instance.name}」嗎？（磁碟檔案將會保留）`
    if (!window.confirm(msg)) return

    try {
      await window.mcApi.instances.delete(instance.id, deleteFiles)
      await refreshInstances()
      notify('success', `已移除實例「${instance.name}」`)
    } catch (err) {
      notify('error', err instanceof Error ? err.message : String(err))
    }
  }

  const isBedrock = instance.coreType === 'bedrock' || instance.launchMode === 'executable'
  const totalMem = systemInfo?.totalMemoryMb ?? 16384
  const maxSelectableMem = Math.min(24576, Math.max(4096, Math.floor(totalMem / 1024) * 1024 - 2048))

  return (
    <div className="space-y-5">
      <form onSubmit={handleSave} className="space-y-4 rounded-xl border border-zinc-800 bg-zinc-900/70 p-5">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-300">伺服器名稱</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 outline-none focus:border-emerald-500"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-300">核心 .jar 檔名</label>
            {availableJars.length > 0 ? (
              <select
                value={jarFile}
                onChange={(e) => setJarFile(e.target.value)}
                className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 outline-none focus:border-emerald-500"
              >
                {availableJars.map((jar) => (
                  <option key={jar} value={jar}>
                    {jar}
                  </option>
                ))}
                {!availableJars.includes(jarFile) && <option value={jarFile}>{jarFile}</option>}
              </select>
            ) : (
              <input
                type="text"
                value={jarFile}
                onChange={(e) => setJarFile(e.target.value)}
                className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 outline-none focus:border-emerald-500"
              />
            )}
          </div>
        </div>

        {isBedrock ? (
          <div className="space-y-3 rounded-xl border border-teal-500/30 bg-teal-500/10 p-4 text-xs text-teal-200">
            <p>
              此實例為基岩版原生伺服器執行檔（<code>{jarFile}</code>），無需配置 Java 路徑或 JVM 記憶體參數。
            </p>
            <label className="flex cursor-pointer items-center gap-2 font-medium text-teal-100">
              <input
                type="checkbox"
                checked={autoUpdateBedrock}
                onChange={(e) => setAutoUpdateBedrock(e.target.checked)}
                className="rounded accent-teal-500"
              />
              開服前自動檢查並維持官方最新版（自動保留世界與設定檔）
            </label>
          </div>
        ) : (
          <>
            {/* Java path */}
            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-300">Java 執行檔</label>
              <div className="flex gap-2">
                <select
                  value={javaPath}
                  onChange={(e) => setJavaPath(e.target.value)}
                  className="flex-1 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs text-zinc-200 outline-none focus:border-emerald-500"
                >
                  {javaRuntimes.map((j) => (
                    <option key={j.path} value={j.path}>
                      Java {j.majorVersion} ({j.version}){j.vendor ? ` - ${j.vendor}` : ''} — {j.path}
                    </option>
                  ))}
                  {javaPath && !javaRuntimes.some((j) => j.path === javaPath) && (
                    <option value={javaPath}>自訂：{javaPath}</option>
                  )}
                </select>
                <button
                  type="button"
                  onClick={() => void handleBrowseJava()}
                  className="cursor-pointer rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-2 text-xs text-zinc-200 hover:bg-zinc-700"
                >
                  手動指定
                </button>
              </div>
            </div>

            {/* Memory sliders */}
            <div className="grid grid-cols-1 gap-4 rounded-xl border border-zinc-800 bg-zinc-950/60 p-4 md:grid-cols-2">
              <div>
                <div className="mb-1.5 flex justify-between text-xs">
                  <span className="text-zinc-300">最小記憶體 (-Xms)</span>
                  <span className="font-mono text-emerald-400">{minMemoryMb} MB</span>
                </div>
                <input
                  type="range"
                  min={512}
                  max={maxMemoryMb}
                  step={512}
                  value={minMemoryMb}
                  onChange={(e) => setMinMemoryMb(Number(e.target.value))}
                  className="w-full accent-emerald-500"
                />
              </div>

              <div>
                <div className="mb-1.5 flex justify-between text-xs">
                  <span className="text-zinc-300">最大記憶體 (-Xmx)</span>
                  <span className="font-mono text-emerald-400">{maxMemoryMb} MB</span>
                </div>
                <input
                  type="range"
                  min={1024}
                  max={maxSelectableMem}
                  step={512}
                  value={maxMemoryMb}
                  onChange={(e) => {
                    const next = Number(e.target.value)
                    setMaxMemoryMb(next)
                    if (minMemoryMb > next) setMinMemoryMb(next)
                  }}
                  className="w-full accent-emerald-500"
                />
              </div>
            </div>

            {/* Aikar's Flags */}
            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-zinc-800 bg-zinc-950/50 p-3.5">
              <input
                type="checkbox"
                checked={useAikarFlags}
                onChange={(e) => setUseAikarFlags(e.target.checked)}
                className="mt-0.5 rounded accent-emerald-500"
              />
              <div>
                <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-200">
                  <Zap className="h-3.5 w-3.5 text-emerald-400" />
                  啟用 Aikar&apos;s Flags (G1GC 最佳化)
                </div>
                <p className="mt-0.5 text-[11px] text-zinc-400">
                  自動套用社群推薦的垃圾回收參數，顯著降低大型多人伺服器停頓與掉 TPS 現象。
                </p>
              </div>
            </label>

            {/* Custom JVM args */}
            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-300">額外自訂 JVM 參數（以空白分隔）</label>
              <input
                type="text"
                value={customJvmArgsText}
                onChange={(e) => setCustomJvmArgsText(e.target.value)}
                placeholder="例如：-Dpaper.playerconnection.keepalive=60"
                className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 font-mono text-xs text-zinc-200 outline-none focus:border-emerald-500"
              />
            </div>
          </>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="flex cursor-pointer items-center gap-1.5 rounded-lg bg-emerald-600 px-5 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? '儲存中...' : '儲存設定'}
          </button>
        </div>
      </form>

      {/* Danger zone */}
      <div className="rounded-xl border border-rose-500/30 bg-rose-500/5 p-5">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-rose-300">
          <AlertTriangle className="h-4 w-4" />
          危險操作區
        </h3>
        <p className="mt-1 text-xs text-zinc-400">
          移除實例前請確認伺服器已停止。你可以選擇僅移出清單，或連同硬碟上的世界檔案一併刪除。
        </p>
        <div className="mt-4 flex flex-wrap gap-2.5">
          <button
            disabled={!isStopped}
            onClick={() => void handleDelete(false)}
            className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3.5 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Trash2 className="h-3.5 w-3.5" />
            僅從清單移除（保留檔案）
          </button>
          <button
            disabled={!isStopped}
            onClick={() => void handleDelete(true)}
            className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-600/20 px-3.5 py-2 text-xs font-semibold text-rose-300 hover:bg-rose-600/30 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Trash2 className="h-3.5 w-3.5" />
            徹底刪除實例與所有檔案
          </button>
        </div>
      </div>
    </div>
  )
}
