import { useEffect, useMemo, useState } from 'react'
import { X, Download, FolderOpen, Sparkles, Loader2, CheckCircle2, AlertCircle } from 'lucide-react'
import { getRecommendedJavaMajor } from '@shared/constants'
import type { CoreVersionOption, DownloadProgressEvent, ServerCoreType } from '@shared/types'
import { useAppStore } from '../store/useAppStore'

type Mode = 'download' | 'import'

export function CreateInstanceModal() {
  const {
    createModalOpen,
    setCreateModalOpen,
    systemInfo,
    javaRuntimes,
    refreshInstances,
    selectInstance,
    notify
  } = useAppStore()

  const [mode, setMode] = useState<Mode>('download')
  const [name, setName] = useState('我的生存伺服器')
  const [coreType, setCoreType] = useState<Exclude<ServerCoreType, 'custom'>>('paper')
  const [versions, setVersions] = useState<CoreVersionOption[]>([])
  const [loadingVersions, setLoadingVersions] = useState(false)
  const [mcVersion, setMcVersion] = useState('')
  const [directory, setDirectory] = useState('')
  const [scannedJars, setScannedJars] = useState<string[]>([])
  const [jarFile, setJarFile] = useState('server.jar')
  const [javaPath, setJavaPath] = useState('')
  const [minMemoryMb, setMinMemoryMb] = useState(2048)
  const [maxMemoryMb, setMaxMemoryMb] = useState(4096)
  const [port, setPort] = useState(25565)
  const [useAikarFlags, setUseAikarFlags] = useState(true)
  const [autoAcceptEula, setAutoAcceptEula] = useState(true)
  const [autoUpdateBedrock, setAutoUpdateBedrock] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [progress, setProgress] = useState<DownloadProgressEvent | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  // 預設目錄隨名稱更新（僅在下載模式且使用者未手動選其他路徑時）
  useEffect(() => {
    if (!createModalOpen) return
    if (mode === 'download' && systemInfo?.defaultServersDir) {
      const safeFolder = name.trim().replace(/[<>:"/\\|?*]+/g, '_') || 'mc-server'
      setDirectory(`${systemInfo.defaultServersDir}\\${safeFolder}`)
    }
  }, [createModalOpen, mode, name, systemInfo?.defaultServersDir])

  // 載入核心版本清單
  useEffect(() => {
    if (!createModalOpen || mode !== 'download') return
    let cancelled = false
    setLoadingVersions(true)
    setErrorMsg(null)

    window.mcApi.cores
      .listVersions(coreType)
      .then((list) => {
        if (cancelled) return
        setVersions(list)
        if (list.length > 0) {
          setMcVersion(list[0].version)
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setErrorMsg(`無法載入 ${coreType} 版本列表：${err instanceof Error ? err.message : String(err)}`)
          setVersions([])
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingVersions(false)
      })

    return () => {
      cancelled = true
    }
  }, [createModalOpen, mode, coreType])

  // 切換 Bedrock / Java 時自動調整預設埠號
  useEffect(() => {
    if (!createModalOpen || mode !== 'download') return
    if (coreType === 'bedrock' && port === 25565) {
      setPort(19132)
    } else if (coreType !== 'bedrock' && port === 19132) {
      setPort(25565)
    }
  }, [createModalOpen, mode, coreType, port])

  // 依 MC 版本自動挑選最合適的本機 Java
  const recommendedJavaMajor = useMemo(
    () => (mode === 'download' && mcVersion ? getRecommendedJavaMajor(mcVersion) : 21),
    [mode, mcVersion]
  )

  useEffect(() => {
    if (!createModalOpen || javaRuntimes.length === 0) return
    const exactOrHigher =
      javaRuntimes.find((j) => j.majorVersion === recommendedJavaMajor) ??
      javaRuntimes.find((j) => j.majorVersion >= recommendedJavaMajor) ??
      javaRuntimes[0]
    setJavaPath(exactOrHigher.path)
  }, [createModalOpen, recommendedJavaMajor, javaRuntimes])

  // 訂閱下載進度
  useEffect(() => {
    if (!createModalOpen) return
    const unsub = window.mcApi.cores.onDownloadProgress((evt) => {
      setProgress(evt)
    })
    return unsub
  }, [createModalOpen])

  if (!createModalOpen) return null

  const handleBrowseDirectory = async () => {
    const selected = await window.mcApi.system.selectDirectory()
    if (!selected) return
    setDirectory(selected)
    if (mode === 'import') {
      const jars = await window.mcApi.instances.scanJars(selected)
      setScannedJars(jars)
      if (jars.length > 0) {
        setJarFile(jars[0])
        if (jars[0].toLowerCase().startsWith('bedrock_server')) {
          setPort(19132)
        }
      }
      const folderName = selected.split(/[\\/]/).filter(Boolean).pop()
      if (folderName) setName(folderName)
    }
  }

  const handleBrowseJava = async () => {
    const customJava = await window.mcApi.system.selectJavaExe()
    if (customJava) {
      setJavaPath(customJava.path)
    } else {
      notify('error', '所選檔案不是有效的 Java 執行檔')
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setErrorMsg(null)

    const isBedrockSelected =
      (mode === 'download' && coreType === 'bedrock') ||
      (mode === 'import' && jarFile.toLowerCase().startsWith('bedrock_server'))

    if (!name.trim()) {
      setErrorMsg('請輸入伺服器名稱')
      return
    }
    if (!directory.trim()) {
      setErrorMsg('請選擇伺服器存放目錄')
      return
    }
    if (!isBedrockSelected && !javaPath.trim()) {
      setErrorMsg('請指定 Java 執行檔路徑')
      return
    }

    setSubmitting(true)
    try {
      let resolvedJar = jarFile
      let resolvedVersion = mcVersion || 'custom'
      let resolvedCore: ServerCoreType = mode === 'download' ? coreType : 'custom'
      let resolvedLaunchMode: 'jar' | 'args-file' | 'executable' = isBedrockSelected ? 'executable' : 'jar'
      let resolvedArgsFile: string | undefined

      if (mode === 'download') {
        if (!mcVersion) {
          throw new Error('請選擇 Minecraft 版本')
        }
        const taskId = `dl-${Date.now()}`
        const result = await window.mcApi.cores.download({
          taskId,
          coreType,
          mcVersion,
          targetDir: directory,
          javaPath: isBedrockSelected ? undefined : javaPath.trim()
        })
        resolvedJar = result.jarFile
        resolvedLaunchMode = result.launchMode
        resolvedArgsFile = result.argsFile
      } else {
        if (!resolvedJar.trim()) {
          throw new Error('請選擇或輸入伺服器核心檔名')
        }
        resolvedVersion = 'imported'
        const lower = resolvedJar.toLowerCase()
        if (lower.startsWith('bedrock_server')) {
          resolvedCore = 'bedrock'
          resolvedLaunchMode = 'executable'
        } else if (lower.includes('paper')) resolvedCore = 'paper'
        else if (lower.includes('fabric')) resolvedCore = 'fabric'
        else if (lower.includes('neoforge')) resolvedCore = 'neoforge'
        else if (lower.includes('forge')) resolvedCore = 'forge'
        else if (lower.includes('vanilla')) resolvedCore = 'vanilla'
      }

      const created = await window.mcApi.instances.create({
        name: name.trim(),
        directory: directory.trim(),
        coreType: resolvedCore,
        mcVersion: resolvedVersion,
        jarFile: resolvedJar,
        launchMode: resolvedLaunchMode,
        argsFile: resolvedArgsFile,
        javaPath: isBedrockSelected ? '' : javaPath.trim(),
        minMemoryMb,
        maxMemoryMb,
        useAikarFlags: isBedrockSelected ? false : useAikarFlags,
        port,
        autoAcceptEula: isBedrockSelected ? false : autoAcceptEula,
        autoUpdateBedrock: isBedrockSelected ? autoUpdateBedrock : false
      })

      await refreshInstances()
      await selectInstance(created.id)
      notify('success', `伺服器「${created.name}」建立完成！`)
      setProgress(null)
      setCreateModalOpen(false)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err))
    } finally {
      setSubmitting(false)
    }
  }

  const isBedrockMode =
    (mode === 'download' && coreType === 'bedrock') ||
    (mode === 'import' && jarFile.toLowerCase().startsWith('bedrock_server'))

  const totalMem = systemInfo?.totalMemoryMb ?? 16384
  const maxSelectableMem = Math.min(24576, Math.max(4096, Math.floor(totalMem / 1024) * 1024 - 2048))

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-zinc-800 px-6 py-4">
          <div className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-emerald-400" />
            <h2 className="text-base font-bold text-zinc-100">新增 / 匯入 Minecraft 伺服器</h2>
          </div>
          <button
            onClick={() => !submitting && setCreateModalOpen(false)}
            className="cursor-pointer rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Mode Switcher */}
        <div className="grid grid-cols-2 gap-2 border-b border-zinc-800/80 bg-zinc-950/50 p-3">
          <button
            type="button"
            onClick={() => {
              setMode('download')
              setErrorMsg(null)
            }}
            className={`flex cursor-pointer items-center justify-center gap-2 rounded-lg py-2 text-sm font-medium transition ${
              mode === 'download'
                ? 'bg-emerald-600/20 text-emerald-300 ring-1 ring-emerald-500/40'
                : 'text-zinc-400 hover:bg-zinc-800/60 hover:text-zinc-200'
            }`}
          >
            <Download className="h-4 w-4" />
            一鍵下載建立新服
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('import')
              setDirectory('')
              setScannedJars([])
              setErrorMsg(null)
            }}
            className={`flex cursor-pointer items-center justify-center gap-2 rounded-lg py-2 text-sm font-medium transition ${
              mode === 'import'
                ? 'bg-emerald-600/20 text-emerald-300 ring-1 ring-emerald-500/40'
                : 'text-zinc-400 hover:bg-zinc-800/60 hover:text-zinc-200'
            }`}
          >
            <FolderOpen className="h-4 w-4" />
            匯入既有伺服器資料夾
          </button>
        </div>

        {/* Form body */}
        <form onSubmit={handleSubmit} className="flex-1 space-y-4 overflow-y-auto p-6">
          {errorMsg && (
            <div className="flex items-start gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-300">伺服器名稱</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="例如：朋友生存服 1.21"
                className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 outline-none focus:border-emerald-500"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-300">伺服器埠號 (Port)</label>
              <input
                type="number"
                value={port}
                onChange={(e) => setPort(Number(e.target.value) || 25565)}
                className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 outline-none focus:border-emerald-500"
              />
            </div>
          </div>

          {mode === 'download' ? (
            <div className="space-y-4">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-zinc-300">伺服器核心</label>
                <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
                  {(['paper', 'fabric', 'forge', 'neoforge', 'vanilla', 'bedrock'] as const).map((type) => (
                    <button
                      key={type}
                      type="button"
                      onClick={() => setCoreType(type)}
                      className={`cursor-pointer rounded-lg border py-2 text-xs font-semibold capitalize transition ${
                        coreType === type
                          ? 'border-emerald-500 bg-emerald-500/15 text-emerald-300'
                          : 'border-zinc-700 bg-zinc-950 text-zinc-400 hover:border-zinc-600'
                      }`}
                    >
                      {type === 'neoforge' ? 'NeoForge' : type === 'bedrock' ? '基岩版' : type}
                    </button>
                  ))}
                </div>
                <p className="mt-1.5 text-[11px] text-zinc-500">
                  {coreType === 'paper' && '高效能 Java 插件服首選，相容 Spigot / Bukkit 插件'}
                  {coreType === 'fabric' && '輕量現代化 Java 模組服核心，免手動跑安裝器'}
                  {coreType === 'forge' && '經典大型 Java 模組服核心，自動執行官方安裝器並配置 @win_args.txt'}
                  {coreType === 'neoforge' && '新一代 Java 模組生態核心（1.20.4+），自動完成安裝'}
                  {coreType === 'vanilla' && 'Mojang 官方 Java 原版核心，純粹原味體驗'}
                  {coreType === 'bedrock' && '官方基岩版伺服器 (BDS) — 支援手機、主機與 Win10/11 跨平台連線，免安裝 Java！'}
                </p>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-zinc-300">
                  Minecraft 版本 {loadingVersions && <span className="text-zinc-500">(載入中...)</span>}
                </label>
                <select
                  value={mcVersion}
                  onChange={(e) => setMcVersion(e.target.value)}
                  disabled={loadingVersions || versions.length === 0}
                  className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 outline-none focus:border-emerald-500 disabled:opacity-50"
                >
                  {versions.map((v) => (
                    <option key={v.version} value={v.version}>
                      {v.version}
                      {v.loaderVersion ? ` (${coreType === 'bedrock' ? v.loaderVersion : `${coreType} ${v.loaderVersion}`})` : ''}
                    </option>
                  ))}
                </select>
                {mcVersion && coreType !== 'bedrock' && (
                  <p className="mt-1 text-[11px] text-zinc-500">
                    建議最低 Java 版本：Java {recommendedJavaMajor}+
                  </p>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-zinc-300">核心 .jar 檔案名稱</label>
                {scannedJars.length > 0 ? (
                  <select
                    value={jarFile}
                    onChange={(e) => setJarFile(e.target.value)}
                    className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 outline-none focus:border-emerald-500"
                  >
                    {scannedJars.map((j) => (
                      <option key={j} value={j}>
                        {j}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={jarFile}
                    onChange={(e) => setJarFile(e.target.value)}
                    placeholder="server.jar"
                    className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 outline-none focus:border-emerald-500"
                  />
                )}
              </div>
            </div>
          )}

          {/* Directory */}
          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-300">伺服器資料夾路徑</label>
            <div className="flex gap-2">
              <input
                type="text"
                value={directory}
                onChange={(e) => setDirectory(e.target.value)}
                placeholder="請選擇存放路徑"
                className="flex-1 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 font-mono text-xs text-zinc-200 outline-none focus:border-emerald-500"
              />
              <button
                type="button"
                onClick={() => void handleBrowseDirectory()}
                className="cursor-pointer rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-700"
              >
                瀏覽...
              </button>
            </div>
          </div>

          {/* Java & Memory (Java editions only) */}
          {isBedrockMode ? (
            <div className="space-y-2.5 rounded-xl border border-teal-500/30 bg-teal-500/10 p-4 text-xs text-teal-200">
              <p>
                基岩版伺服器（Bedrock Dedicated Server）為原生執行檔，由作業系統自動管理記憶體，<strong>無需安裝 Java 或設定 JVM 參數</strong>，預設使用 UDP 埠號 <code>19132</code>。
              </p>
              <label className="flex cursor-pointer items-center gap-2 font-medium text-teal-100">
                <input
                  type="checkbox"
                  checked={autoUpdateBedrock}
                  onChange={(e) => setAutoUpdateBedrock(e.target.checked)}
                  className="rounded accent-teal-500"
                />
                伺服器維持最新版（每次啟動前自動檢查並無損更新，保留存檔與設定）
              </label>
            </div>
          ) : (
            <>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-zinc-300">Java 執行環境</label>
                <div className="flex gap-2">
                  <select
                    value={javaPath}
                    onChange={(e) => setJavaPath(e.target.value)}
                    className="flex-1 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs text-zinc-200 outline-none focus:border-emerald-500"
                  >
                    {javaRuntimes.length === 0 && <option value="">未自動偵測到 Java，請手動指定</option>}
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
                    className="cursor-pointer rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-700"
                  >
                    指定 java.exe
                  </button>
                </div>
              </div>

              <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-4">
                <div className="mb-2 flex items-center justify-between text-xs">
                  <span className="font-medium text-zinc-300">最大記憶體分配 (-Xmx)</span>
                  <span className="font-mono font-semibold text-emerald-400">
                    {(maxMemoryMb / 1024).toFixed(1)} GB ({maxMemoryMb} MB)
                  </span>
                </div>
                <input
                  type="range"
                  min={1024}
                  max={maxSelectableMem}
                  step={512}
                  value={maxMemoryMb}
                  onChange={(e) => {
                    const val = Number(e.target.value)
                    setMaxMemoryMb(val)
                    setMinMemoryMb(Math.min(val, Math.max(1024, Math.floor(val / 2))))
                  }}
                  className="w-full accent-emerald-500"
                />
                <div className="mt-3 flex flex-wrap gap-5 text-xs text-zinc-300">
                  <label className="flex cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={useAikarFlags}
                      onChange={(e) => setUseAikarFlags(e.target.checked)}
                      className="rounded accent-emerald-500"
                    />
                    啟用 Aikar&apos;s Flags（G1GC 最佳化參數）
                  </label>
                  <label className="flex cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={autoAcceptEula}
                      onChange={(e) => setAutoAcceptEula(e.target.checked)}
                      className="rounded accent-emerald-500"
                    />
                    自動同意 Minecraft EULA
                  </label>
                </div>
              </div>
            </>
          )}

          {/* Progress bar */}
          {progress && submitting && (
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3">
              <div className="mb-1.5 flex items-center justify-between text-xs text-emerald-200">
                <span className="flex items-center gap-1.5">
                  {progress.stage === 'done' ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                  ) : (
                    <Loader2 className="h-4 w-4 animate-spin text-emerald-400" />
                  )}
                  {progress.message}
                </span>
                <span className="font-mono">{progress.percent}%</span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-zinc-800">
                <div
                  className="h-full bg-emerald-500 transition-all duration-150"
                  style={{ width: `${progress.percent}%` }}
                />
              </div>
            </div>
          )}

          {/* Footer actions */}
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={submitting}
              onClick={() => setCreateModalOpen(false)}
              className="cursor-pointer rounded-lg border border-zinc-700 px-4 py-2 text-sm text-zinc-300 hover:bg-zinc-800 disabled:opacity-50"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="flex cursor-pointer items-center gap-2 rounded-lg bg-emerald-600 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
            >
              {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
              {mode === 'download' ? '下載核心並建立' : '匯入伺服器'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
