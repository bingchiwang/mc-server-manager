import { Activity, Cpu, FolderOpen, HardDrive, Network, Users, Clock, Zap } from 'lucide-react'
import type { InstanceMetrics, ServerInstance } from '@shared/types'
import { useAppStore } from '../store/useAppStore'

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
  const { statuses, metricsByInstance, setActiveTab } = useAppStore()
  const runtime = statuses[instance.id]
  const status = runtime?.status ?? 'stopped'
  const history: InstanceMetrics[] = metricsByInstance[instance.id] ?? []
  const latest = history[history.length - 1]
  const isRunning = status === 'running' || status === 'starting'

  const isBedrock = instance.coreType === 'bedrock' || instance.launchMode === 'executable'
  const cpuSeries = history.map((m) => m.cpuPercent)
  const memSeries = history.map((m) => m.memoryMb)

  return (
    <div className="space-y-5">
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
            <span className="text-xs text-zinc-500">/ {instance.maxMemoryMb} MB</span>
          </div>
          <div className="mt-2">
            <MiniSparkline values={isRunning ? memSeries : []} color="#a78bfa" maxVal={instance.maxMemoryMb} />
          </div>
        </div>

        <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-4">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>連線位址</span>
            <Network className="h-4 w-4 text-amber-400" />
          </div>
          <div className="mt-2 font-mono text-lg font-bold text-zinc-100">
            localhost:{instance.port}
          </div>
          <p className="mt-2 truncate text-[11px] text-zinc-500">
            {isBedrock ? 'UDP 協議 · ' : 'TCP 協議 · '}
            {runtime?.pid ? `進程 PID: ${runtime.pid}` : '尚未啟動進程'}
          </p>
        </div>
      </div>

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
              {isRunning ? '目前沒有玩家在線' : '啟動伺服器後將自動顯示在線玩家'}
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
