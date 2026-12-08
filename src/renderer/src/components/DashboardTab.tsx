import { useEffect, useState } from 'react'
import {
  Activity,
  Cpu,
  FolderOpen,
  HardDrive,
  Network,
  Users,
  Clock,
  Zap,
  Copy,
  Check,
  RefreshCw,
  Globe,
  Wifi,
  Laptop,
  ArrowUpCircle,
  Loader2,
  CheckCircle2
} from 'lucide-react'
import type {
  BedrockUpdateStatus,
  DownloadProgressEvent,
  InstanceMetrics,
  NetworkAddressInfo,
  ServerInstance
} from '@shared/types'
import { useAppStore } from '../store/useAppStore'
import { PlayitCard } from './PlayitCard'

function MiniSparkline({ values, color, maxVal }: { values: number[]; color: string; maxVal: number }) {
  if (values.length < 2) {
    return <div className="h-12 w-full rounded bg-zinc-950/60" />
  }
  const width = 220
  const height = 48
  const safeMax = Math.max(1, maxVal)
  const points = values
    .map((v, i) => {
      const x = (i / (values.length - 1)) * width
      const y = height - Math.min(1, Math.max(0, v / safeMax)) * (height - 6) - 3
      return `${x.toFixed(1)},${y.toFixed(1)}`
    })
    .join(' ')

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="h-12 w-full overflow-visible">
      <polyline fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" points={points} />
    </svg>
  )
}

export function DashboardTab({ instance }: { instance: ServerInstance }) {
  const { statuses, metricsByInstance, setActiveTab, refreshInstances, notify } = useAppStore()
  const runtime = statuses[instance.id]
  const status = runtime?.status ?? 'stopped'
  const history: InstanceMetrics[] = metricsByInstance[instance.id] ?? []
  const latest = history[history.length - 1]
  const isRunning = status === 'running' || status === 'starting'
  const isStopped = status === 'stopped' || status === 'crashed'
  const isBedrock = instance.coreType === 'bedrock' || instance.launchMode === 'executable'

  const [netInfo, setNetInfo] = useState<NetworkAddressInfo | null>(null)
  const [loadingNet, setLoadingNet] = useState(false)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)

  // Bedrock update state
  const [updateStatus, setUpdateStatus] = useState<BedrockUpdateStatus | null>(null)
  const [checkingUpdate, setCheckingUpdate] = useState(false)
  const [updatingBedrock, setUpdatingBedrock] = useState(false)
  const [updateProgress, setUpdateProgress] = useState<DownloadProgressEvent | null>(null)

  const loadNetworkInfo = async (force = false) => {
    setLoadingNet(true)
    try {
      const info = await window.mcApi.system.getNetworkInfo(force)
      setNetInfo(info)
    } catch {
      // ignore
    } finally {
      setLoadingNet(false)
    }
  }

  const checkBedrockLatest = async (silent = false) => {
    if (instance.coreType !== 'bedrock') return
    setCheckingUpdate(true)
    try {
      const res = await window.mcApi.bedrock.checkUpdate(instance.id)
      setUpdateStatus(res)
      if (!silent) {
        notify(
          res.updateAvailable ? 'info' : 'success',
          res.updateAvailable
            ? `偵測到基岩版新版本：${res.latestVersion}（目前 ${res.currentVersion}）`
            : `基岩版已是官方最新版（${res.latestVersion}）`
        )
      }
    } catch (err) {
      if (!silent) {
        notify('error', err instanceof Error ? err.message : String(err))
      }
    } finally {
      setCheckingUpdate(false)
    }
  }

  useEffect(() => {
    void loadNetworkInfo(false)
  }, [])

  useEffect(() => {
    setUpdateStatus(null)
    if (instance.coreType === 'bedrock') {
      void checkBedrockLatest(true)
    }
  }, [instance.id, instance.coreType, instance.mcVersion])

  useEffect(() => {
    if (!updatingBedrock) return
    return window.mcApi.cores.onDownloadProgress((evt) => {
      setUpdateProgress(evt)
    })
  }, [updatingBedrock])

  const copyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value)
      setCopiedKey(key)
      notify('success', `已複製連線位址：${value}`)
      setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev))
      }, 1800)
    } catch {
      notify('error', '無法寫入剪貼簿')
    }
  }

  const handleToggleAutoUpdate = async (enabled: boolean) => {
    try {
      await window.mcApi.instances.update({
        id: instance.id,
        autoUpdateBedrock: enabled
      })
      await refreshInstances()
      notify('success', enabled ? '已開啟基岩版「啟動前自動維持最新版」' : '已關閉基岩版自動更新')
    } catch (err) {
      notify('error', err instanceof Error ? err.message : String(err))
    }
  }

  const handleManualBedrockUpdate = async () => {
    if (!isStopped) {
      notify('error', '請先停止伺服器後再執行更新')
      return
    }
    setUpdatingBedrock(true)
    setUpdateProgress(null)
    try {
      const updated = await window.mcApi.bedrock.update(instance.id)
      await refreshInstances()
      setUpdateStatus({
        currentVersion: updated.mcVersion,
        latestVersion: updated.mcVersion,
        updateAvailable: false,
        channel: updated.mcVersion.toLowerCase().includes('preview') ? 'preview' : 'release'
      })
      notify('success', `基岩版已成功更新至最新版 ${updated.mcVersion}（存檔與設定皆完整保留）！`)
    } catch (err) {
      notify('error', err instanceof Error ? err.message : String(err))
    } finally {
      setUpdatingBedrock(false)
      setUpdateProgress(null)
    }
  }

  const cpuSeries = history.map((m) => m.cpuPercent)
  const memSeries = history.map((m) => m.memoryMb)

  const formatAddr = (host: string): string => `${host}:${instance.port}`
  const primaryLan = netInfo?.lanAddresses[0]
  const extraLans = netInfo?.lanAddresses.slice(1) ?? []
  const protocolLabel = isBedrock ? 'UDP' : 'TCP'

  return (
    <div className="space-y-5">
      {/* Bedrock Keep-Up-To-Date banner */}
      {instance.coreType === 'bedrock' && (
        <div className="rounded-xl border border-teal-500/30 bg-teal-500/10 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-teal-500/20 text-teal-300">
                {updateStatus?.updateAvailable ? (
                  <ArrowUpCircle className="h-5 w-5" />
                ) : (
                  <CheckCircle2 className="h-5 w-5" />
                )}
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-semibold text-teal-100">基岩版版本維持最新</h3>
                  <span className="rounded bg-zinc-900/80 px-2 py-0.5 font-mono text-[11px] text-teal-200">
                    目前：{instance.mcVersion}
                  </span>
                  {updateStatus && (
                    <span
                      className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                        updateStatus.updateAvailable
                          ? 'bg-amber-500/20 text-amber-200'
                          : 'bg-emerald-500/20 text-emerald-200'
                      }`}
                    >
                      {updateStatus.updateAvailable
                        ? `有新版本：${updateStatus.latestVersion}`
                        : '已是官方最新版'}
                    </span>
                  )}
                </div>
                <p className="mt-1 text-xs text-teal-100/75">
                  更新時自動保留世界存檔（<code>worlds/</code>）、<code>server.properties</code>、<code>allowlist.json</code> 與 <code>permissions.json</code>。
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-teal-500/30 bg-zinc-950/60 px-3 py-1.5 text-xs text-teal-100">
                <input
                  type="checkbox"
                  checked={Boolean(instance.autoUpdateBedrock)}
                  onChange={(e) => void handleToggleAutoUpdate(e.target.checked)}
                  className="rounded accent-teal-500"
                />
                啟動前自動維持最新版
              </label>

              <button
                disabled={checkingUpdate || updatingBedrock}
                onClick={() => void checkBedrockLatest(false)}
                className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-teal-500/40 bg-zinc-900/80 px-3 py-1.5 text-xs font-medium text-teal-200 hover:bg-zinc-800 disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${checkingUpdate ? 'animate-spin' : ''}`} />
                檢查更新
              </button>

              {updateStatus?.updateAvailable && (
                <button
                  disabled={!isStopped || updatingBedrock}
                  onClick={() => void handleManualBedrockUpdate()}
                  title={isStopped ? '立即更新至官方最新版' : '請先停止伺服器再執行更新'}
                  className="flex cursor-pointer items-center gap-1.5 rounded-lg bg-teal-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-500 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {updatingBedrock ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <ArrowUpCircle className="h-3.5 w-3.5" />
                  )}
                  {updatingBedrock ? '更新中...' : `立即更新至 ${updateStatus.latestVersion}`}
                </button>
              )}
            </div>
          </div>

          {updatingBedrock && updateProgress && (
            <div className="mt-3 rounded-lg border border-teal-500/30 bg-zinc-950/70 p-2.5">
              <div className="mb-1 flex justify-between text-[11px] text-teal-200">
                <span>{updateProgress.message}</span>
                <span className="font-mono">{updateProgress.percent}%</span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-zinc-800">
                <div
                  className="h-full bg-teal-400 transition-all duration-150"
                  style={{ width: `${updateProgress.percent}%` }}
                />
              </div>
            </div>
          )}
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-4">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>在線玩家</span>
            <Users className="h-4 w-4 text-emerald-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span className="text-2xl font-bold text-zinc-100">
              {isRunning && latest ? latest.playersOnline : 0}
            </span>
            <span className="text-sm text-zinc-500">
              / {isRunning && latest && latest.playersMax > 0 ? latest.playersMax : '—'}
            </span>
          </div>
          <p className="mt-2 truncate text-[11px] text-zinc-500">
            {isRunning && latest?.latencyMs !== null && latest?.latencyMs !== undefined
              ? `本機延遲 ${latest.latencyMs} ms`
              : '伺服器未回應狀態查詢'}
          </p>
        </div>

        <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-4">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>CPU 使用率</span>
            <Cpu className="h-4 w-4 text-sky-400" />
          </div>
          <div className="mt-2 text-2xl font-bold text-zinc-100">
            {isRunning && latest ? `${latest.cpuPercent.toFixed(1)}%` : '0.0%'}
          </div>
          <div className="mt-2">
            <MiniSparkline values={isRunning ? cpuSeries : []} color="#38bdf8" maxVal={100} />
          </div>
        </div>

        <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-4">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>記憶體佔用</span>
            <HardDrive className="h-4 w-4 text-violet-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span className="text-2xl font-bold text-zinc-100">
              {isRunning && latest ? `${latest.memoryMb} MB` : '0 MB'}
            </span>
            {!isBedrock && <span className="text-xs text-zinc-500">/ {instance.maxMemoryMb} MB</span>}
          </div>
          <div className="mt-2">
            <MiniSparkline
              values={isRunning ? memSeries : []}
              color="#a78bfa"
              maxVal={isBedrock ? Math.max(1024, ...(memSeries.length ? memSeries : [1024])) : instance.maxMemoryMb}
            />
          </div>
        </div>

        <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-4">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>連線埠與進程</span>
            <Network className="h-4 w-4 text-amber-400" />
          </div>
          <div className="mt-2 font-mono text-lg font-bold text-zinc-100">
            {protocolLabel} :{instance.port}
          </div>
          <p className="mt-2 truncate text-[11px] text-zinc-500">
            {runtime?.pid ? `進程 PID: ${runtime.pid}` : '尚未啟動進程'}
          </p>
        </div>
      </div>

      {/* Connection Addresses Card (Local + LAN + Public IP with one-click copy) */}
      <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
              <Globe className="h-4 w-4 text-emerald-400" />
              伺服器連線位址（點擊快速複製）
            </h3>
            <p className="mt-0.5 text-[11px] text-zinc-400">
              外網朋友連線需於路由器設定埠轉發 <code>{protocolLabel} {instance.port}</code>（或改用 Radmin VPN / ZeroTier / Tailscale）
            </p>
          </div>
          <button
            disabled={loadingNet}
            onClick={() => void loadNetworkInfo(true)}
            className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-800/80 px-2.5 py-1.5 text-xs text-zinc-200 hover:bg-zinc-700 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingNet ? 'animate-spin' : ''}`} />
            重新偵測 IP
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {/* Localhost */}
          <div className="flex items-center justify-between gap-2 rounded-lg border border-zinc-800/80 bg-zinc-950/60 p-3">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-[11px] text-zinc-400">
                <Laptop className="h-3.5 w-3.5 text-zinc-400" />
                本機自己連線
              </div>
              <div className="mt-1 truncate font-mono text-sm font-semibold text-zinc-100">
                {isBedrock ? `127.0.0.1:${instance.port}` : formatAddr('localhost')}
              </div>
            </div>
            <button
              onClick={() =>
                void copyText('local', isBedrock ? `127.0.0.1:${instance.port}` : formatAddr('localhost'))
              }
              title="複製位址"
              className="shrink-0 cursor-pointer rounded-lg border border-zinc-700 bg-zinc-800 p-2 text-zinc-300 hover:border-emerald-500/40 hover:text-emerald-300"
            >
              {copiedKey === 'local' ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
            </button>
          </div>

          {/* LAN IP */}
          <div className="flex items-center justify-between gap-2 rounded-lg border border-zinc-800/80 bg-zinc-950/60 p-3">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-[11px] text-zinc-400">
                <Wifi className="h-3.5 w-3.5 text-sky-400" />
                區網連線 {primaryLan ? `(${primaryLan.name})` : '(同 Wi-Fi)'}
              </div>
              <div className="mt-1 truncate font-mono text-sm font-semibold text-sky-300">
                {primaryLan ? formatAddr(primaryLan.address) : loadingNet ? '偵測中...' : '未偵測到區網 IP'}
              </div>
            </div>
            {primaryLan && (
              <button
                onClick={() => void copyText('lan', formatAddr(primaryLan.address))}
                title="複製區網位址"
                className="shrink-0 cursor-pointer rounded-lg border border-zinc-700 bg-zinc-800 p-2 text-zinc-300 hover:border-sky-500/40 hover:text-sky-300"
              >
                {copiedKey === 'lan' ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
              </button>
            )}
          </div>

          {/* Public IP */}
          <div className="flex items-center justify-between gap-2 rounded-lg border border-zinc-800/80 bg-zinc-950/60 p-3">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-[11px] text-zinc-400">
                <Globe className="h-3.5 w-3.5 text-emerald-400" />
                外網連線（公網 IP）
              </div>
              <div className="mt-1 truncate font-mono text-sm font-semibold text-emerald-300">
                {netInfo?.publicIp
                  ? formatAddr(netInfo.publicIp)
                  : loadingNet
                    ? '查詢中...'
                    : '無法取得公網 IP'}
              </div>
            </div>
            {netInfo?.publicIp && (
              <button
                onClick={() => void copyText('public', formatAddr(netInfo.publicIp!))}
                title="複製外網位址"
                className="shrink-0 cursor-pointer rounded-lg border border-zinc-700 bg-zinc-800 p-2 text-zinc-300 hover:border-emerald-500/40 hover:text-emerald-300"
              >
                {copiedKey === 'public' ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
              </button>
            )}
          </div>
        </div>

        {/* Extra LAN / Virtual VPN interfaces (e.g. ZeroTier / Radmin / Tailscale) */}
        {extraLans.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-zinc-800/70 pt-3 text-[11px]">
            <span className="text-zinc-500">其他網路介面（含虛擬區網 / VPN）：</span>
            {extraLans.map((nic) => {
              const full = formatAddr(nic.address)
              const k = `nic-${nic.address}`
              return (
                <button
                  key={k}
                  onClick={() => void copyText(k, full)}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-zinc-800 bg-zinc-950/80 px-2.5 py-1 font-mono text-zinc-300 transition hover:border-emerald-500/40 hover:text-emerald-300"
                >
                  <span className="font-sans text-zinc-500">{nic.name}:</span>
                  <span>{full}</span>
                  {copiedKey === k ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3 text-zinc-500" />}
                </button>
              )
            })}
          </div>
        )}
      </div>

      {/* playit.gg Tunnel Card */}
      <PlayitCard instance={instance} />

      {/* Details & Online players */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-5 lg:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
              <Activity className="h-4 w-4 text-emerald-400" />
              實例配置摘要
            </h3>
            <button
              onClick={() => void window.mcApi.system.openFolder(instance.directory)}
              className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-800/80 px-2.5 py-1.5 text-xs text-zinc-200 hover:bg-zinc-700"
            >
              <FolderOpen className="h-3.5 w-3.5" />
              開啟資料夾
            </button>
          </div>

          <dl className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
            <div className="rounded-lg border border-zinc-800/80 bg-zinc-950/60 p-3">
              <dt className="text-zinc-500">核心與版本</dt>
              <dd className="mt-1 font-medium text-zinc-200 uppercase">
                {instance.coreType} · {instance.mcVersion}
              </dd>
            </div>
            <div className="rounded-lg border border-zinc-800/80 bg-zinc-950/60 p-3">
              <dt className="text-zinc-500">核心啟動方式</dt>
              <dd className="mt-1 truncate font-mono text-zinc-200">
                {instance.launchMode === 'args-file' && instance.argsFile
                  ? `@${instance.argsFile}`
                  : instance.jarFile}
              </dd>
            </div>
            <div className="rounded-lg border border-zinc-800/80 bg-zinc-950/60 p-3">
              <dt className="text-zinc-500">{isBedrock ? '執行環境' : 'JVM 記憶體與優化'}</dt>
              <dd className="mt-1 flex items-center gap-2 font-medium text-zinc-200">
                {isBedrock ? (
                  <span className="rounded bg-teal-500/15 px-1.5 py-0.5 text-[11px] text-teal-300">
                    原生執行檔（免 Java）
                  </span>
                ) : (
                  <>
                    <span>
                      {instance.minMemoryMb}MB – {instance.maxMemoryMb}MB
                    </span>
                    {instance.useAikarFlags && (
                      <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-300">
                        <Zap className="h-3 w-3" /> Aikar&apos;s Flags
                      </span>
                    )}
                  </>
                )}
              </dd>
            </div>
            <div className="rounded-lg border border-zinc-800/80 bg-zinc-950/60 p-3">
              <dt className="text-zinc-500">定時備份排程</dt>
              <dd className="mt-1 flex items-center gap-1.5 font-medium text-zinc-200">
                <Clock className="h-3.5 w-3.5 text-zinc-400" />
                {instance.backupSchedule.enabled
                  ? `每 ${instance.backupSchedule.intervalMinutes} 分鐘（保留 ${instance.backupSchedule.maxBackups} 份）`
                  : '未啟用'}
              </dd>
            </div>
            <div className="rounded-lg border border-zinc-800/80 bg-zinc-950/60 p-3 sm:col-span-2">
              <dt className="text-zinc-500">實例目錄</dt>
              <dd className="mt-1 truncate font-mono text-zinc-300">{instance.directory}</dd>
            </div>
            {!isBedrock && (
              <div className="rounded-lg border border-zinc-800/80 bg-zinc-950/60 p-3 sm:col-span-2">
                <dt className="text-zinc-500">Java 路徑</dt>
                <dd className="mt-1 truncate font-mono text-zinc-300">{instance.javaPath}</dd>
              </div>
            )}
          </dl>
        </div>

        {/* Online players card */}
        <div className="flex flex-col rounded-xl border border-zinc-800 bg-zinc-900/70 p-5">
          <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-zinc-100">
            <Users className="h-4 w-4 text-emerald-400" />
            目前在線玩家
          </h3>
          {isRunning && latest && latest.playerSample.length > 0 ? (
            <ul className="flex-1 space-y-2">
              {latest.playerSample.map((player) => (
                <li
                  key={player}
                  className="flex items-center gap-2.5 rounded-lg border border-zinc-800 bg-zinc-950/60 px-3 py-2 text-xs font-medium text-zinc-200"
                >
                  <span className="h-2 w-2 rounded-full bg-emerald-400" />
                  {player}
                </li>
              ))}
            </ul>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center rounded-lg border border-dashed border-zinc-800 p-4 text-center text-xs text-zinc-500">
              {isRunning
                ? isBedrock
                  ? `目前在線 ${latest?.playersOnline ?? 0} 人（詳見終端機 list 指令）`
                  : '目前沒有玩家在線'
                : '啟動伺服器後將自動顯示在線玩家'}
            </div>
          )}

          <button
            onClick={() => setActiveTab('console')}
            className="mt-4 w-full cursor-pointer rounded-lg border border-zinc-700 bg-zinc-800/80 py-2 text-xs font-medium text-zinc-200 transition hover:bg-zinc-700"
          >
            前往即時終端機
          </button>
        </div>
      </div>
    </div>
  )
}
