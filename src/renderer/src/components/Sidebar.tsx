import { Plus, Server, Cpu, RefreshCw } from 'lucide-react'
import type { ServerStatus } from '@shared/types'
import { useAppStore } from '../store/useAppStore'

const STATUS_DOT: Record<ServerStatus, string> = {
  running: 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.7)]',
  starting: 'bg-amber-400 animate-pulse',
  stopping: 'bg-orange-400 animate-pulse',
  crashed: 'bg-rose-500',
  stopped: 'bg-zinc-600'
}

const STATUS_LABEL: Record<ServerStatus, string> = {
  running: '運行中',
  starting: '啟動中',
  stopping: '停止中',
  crashed: '異常結束',
  stopped: '已停止'
}

const CORE_BADGE: Record<string, string> = {
  paper: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
  fabric: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  forge: 'bg-orange-500/15 text-orange-300 border-orange-500/30',
  neoforge: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
  bedrock: 'bg-teal-500/15 text-teal-300 border-teal-500/30',
  vanilla: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  custom: 'bg-zinc-700/40 text-zinc-300 border-zinc-600/40'
}

export function Sidebar() {
  const {
    instances,
    selectedInstanceId,
    statuses,
    metricsByInstance,
    javaRuntimes,
    selectInstance,
    setCreateModalOpen,
    refreshJava,
    notify
  } = useAppStore()

  const handleRefreshJava = async () => {
    await refreshJava()
    notify('info', `重新掃描完成，偵測到 ${useAppStore.getState().javaRuntimes.length} 個 Java 環境`)
  }

  return (
    <aside className="flex h-full w-68 shrink-0 flex-col border-r border-zinc-800/80 bg-zinc-900/60">
      {/* Brand header */}
      <div className="flex items-center gap-3 border-b border-zinc-800/80 px-4 py-4">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-500/15 ring-1 ring-emerald-500/30">
          <Server className="h-5 w-5 text-emerald-400" />
        </div>
        <div className="min-w-0">
          <h1 className="truncate text-sm font-bold tracking-tight text-zinc-100">MC Server Manager</h1>
          <p className="text-[11px] text-zinc-400">本機伺服器管理中心</p>
        </div>
      </div>

      {/* Add button */}
      <div className="p-3">
        <button
          onClick={() => setCreateModalOpen(true)}
          className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-emerald-600 px-3 py-2 text-sm font-medium text-white transition hover:bg-emerald-500 active:scale-[0.99]"
        >
          <Plus className="h-4 w-4" />
          新增 / 匯入伺服器
        </button>
      </div>

      {/* Instance list */}
      <div className="flex-1 space-y-1.5 overflow-y-auto px-3 pb-3">
        <div className="px-1 pb-1 text-[11px] font-semibold tracking-wider text-zinc-500 uppercase">
          伺服器實例 ({instances.length})
        </div>

        {instances.length === 0 ? (
          <div className="rounded-lg border border-dashed border-zinc-800 px-3 py-6 text-center text-xs text-zinc-500">
            尚未建立伺服器，點擊上方按鈕開始。
          </div>
        ) : (
          instances.map((inst) => {
            const status = statuses[inst.id]?.status ?? 'stopped'
            const isSelected = inst.id === selectedInstanceId
            const metricsList = metricsByInstance[inst.id]
            const latestMetric = metricsList?.[metricsList.length - 1]

            return (
              <button
                key={inst.id}
                onClick={() => void selectInstance(inst.id)}
                className={`group w-full cursor-pointer rounded-xl border p-3 text-left transition ${
                  isSelected
                    ? 'border-emerald-500/40 bg-emerald-500/10'
                    : 'border-zinc-800/80 bg-zinc-900/50 hover:border-zinc-700 hover:bg-zinc-800/60'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${STATUS_DOT[status]}`} />
                    <span className="truncate text-sm font-semibold text-zinc-100">{inst.name}</span>
                  </div>
                  <span
                    className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-medium uppercase ${
                      CORE_BADGE[inst.coreType] ?? CORE_BADGE.custom
                    }`}
                  >
                    {inst.coreType}
                  </span>
                </div>

                <div className="mt-2 flex items-center justify-between text-[11px] text-zinc-400">
                  <span>
                    {inst.mcVersion} · :{inst.port}
                  </span>
                  <span>
                    {status === 'running' && latestMetric
                      ? `${latestMetric.playersOnline}/${latestMetric.playersMax} 人`
                      : STATUS_LABEL[status]}
                  </span>
                </div>
              </button>
            )
          })
        )}
      </div>

      {/* Footer Java summary */}
      <div className="border-t border-zinc-800/80 px-3 py-2.5 text-xs text-zinc-400">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5">
            <Cpu className="h-3.5 w-3.5 text-zinc-500" />
            已偵測 Java：{javaRuntimes.length} 個
          </span>
          <button
            onClick={() => void handleRefreshJava()}
            title="重新掃描本機 Java"
            className="cursor-pointer rounded p-1 text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-200"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </aside>
  )
}
