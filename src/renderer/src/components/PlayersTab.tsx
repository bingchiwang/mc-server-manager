import { useEffect, useState } from 'react'
import { Crown, ShieldCheck, Ban, Users, UserPlus, Trash2, LogOut, RefreshCw } from 'lucide-react'
import type { PlayersState, ServerInstance } from '@shared/types'
import { useAppStore } from '../store/useAppStore'

export function PlayersTab({ instance }: { instance: ServerInstance }) {
  const { statuses, metricsByInstance, notify } = useAppStore()
  const status = statuses[instance.id]?.status ?? 'stopped'
  const isRunning = status === 'running'
  const metrics = metricsByInstance[instance.id]
  const onlinePlayers = isRunning ? (metrics?.[metrics.length - 1]?.playerSample ?? []) : []

  const [state, setState] = useState<PlayersState>({
    ops: [],
    whitelist: [],
    banned: [],
    whitelistEnabled: false
  })
  const [loading, setLoading] = useState(true)
  const [opInput, setOpInput] = useState('')
  const [wlInput, setWlInput] = useState('')
  const [banInput, setBanInput] = useState('')
  const [banReason, setBanReason] = useState('')

  const loadPlayers = async () => {
    setLoading(true)
    try {
      const next = await window.mcApi.players.getState(instance.id)
      setState(next)
    } catch (err) {
      notify('error', err instanceof Error ? err.message : String(err))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadPlayers()
  }, [instance.id])

  const runAction = async (fn: () => Promise<PlayersState>, successMsg: string) => {
    try {
      const next = await fn()
      setState(next)
      notify('success', successMsg)
    } catch (err) {
      notify('error', err instanceof Error ? err.message : String(err))
    }
  }

  const handleKick = async (playerName: string) => {
    try {
      await window.mcApi.players.kick(instance.id, playerName, '管理員踢出')
      notify('info', `已送出踢出指令：${playerName}`)
    } catch (err) {
      notify('error', err instanceof Error ? err.message : String(err))
    }
  }

  return (
    <div className="space-y-4">
      {/* Online players bar */}
      <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-4">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
            <Users className="h-4 w-4 text-emerald-400" />
            目前在線玩家 ({onlinePlayers.length})
          </h3>
          <button
            onClick={() => void loadPlayers()}
            className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-800 px-2.5 py-1 text-xs text-zinc-300 hover:bg-zinc-700"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            重新整理名單
          </button>
        </div>

        {onlinePlayers.length === 0 ? (
          <div className="rounded-lg border border-dashed border-zinc-800 py-5 text-center text-xs text-zinc-500">
            {isRunning ? '目前沒有玩家在線（伺服器狀態查詢每 3 秒更新）' : '伺服器尚未啟動；下方仍可離線預先管理 OP、白名單與封鎖名單。'}
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            {onlinePlayers.map((name) => (
              <div
                key={name}
                className="flex items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-950/70 px-3 py-2 text-xs"
              >
                <span className="h-2 w-2 rounded-full bg-emerald-400" />
                <span className="font-semibold text-zinc-100">{name}</span>
                <button
                  onClick={() =>
                    void runAction(() => window.mcApi.players.addOp(instance.id, name), `已設為管理員：${name}`)
                  }
                  title="設為 OP"
                  className="cursor-pointer rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-300 hover:bg-amber-500/25"
                >
                  OP
                </button>
                <button
                  onClick={() => void handleKick(name)}
                  title="踢出伺服器"
                  className="cursor-pointer rounded bg-zinc-800 p-1 text-zinc-300 hover:bg-zinc-700"
                >
                  <LogOut className="h-3 w-3" />
                </button>
                <button
                  onClick={() =>
                    void runAction(() => window.mcApi.players.ban(instance.id, name), `已封鎖玩家：${name}`)
                  }
                  title="封鎖玩家"
                  className="cursor-pointer rounded bg-rose-500/15 p-1 text-rose-300 hover:bg-rose-500/25"
                >
                  <Ban className="h-3 w-3" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {loading ? (
        <div className="py-10 text-center text-xs text-zinc-500">讀取玩家名單中...</div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          {/* OP List */}
          <div className="flex flex-col rounded-xl border border-zinc-800 bg-zinc-900/70 p-4">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
              <Crown className="h-4 w-4 text-amber-400" />
              管理員 OP ({state.ops.length})
            </h3>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                if (!opInput.trim()) return
                const name = opInput.trim()
                setOpInput('')
                void runAction(() => window.mcApi.players.addOp(instance.id, name), `已新增管理員：${name}`)
              }}
              className="mt-3 flex gap-1.5"
            >
              <input
                type="text"
                value={opInput}
                onChange={(e) => setOpInput(e.target.value)}
                placeholder="輸入玩家 ID"
                className="min-w-0 flex-1 rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 outline-none focus:border-emerald-500"
              />
              <button
                type="submit"
                className="flex cursor-pointer items-center gap-1 rounded-lg bg-amber-600/80 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-amber-500"
              >
                <UserPlus className="h-3.5 w-3.5" />
                新增
              </button>
            </form>

            <div className="mt-3 flex-1 space-y-1.5">
              {state.ops.length === 0 ? (
                <p className="py-6 text-center text-xs text-zinc-500">尚無管理員</p>
              ) : (
                state.ops.map((entry) => (
                  <div
                    key={entry.uuid || entry.name}
                    className="flex items-center justify-between rounded-lg border border-zinc-800/80 bg-zinc-950/60 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-medium text-zinc-100">{entry.name}</div>
                      <div className="text-[10px] text-zinc-500">權限等級 {entry.level}</div>
                    </div>
                    <button
                      onClick={() =>
                        void runAction(
                          () => window.mcApi.players.removeOp(instance.id, entry.name),
                          `已撤銷管理員：${entry.name}`
                        )
                      }
                      className="cursor-pointer rounded p-1 text-zinc-400 hover:bg-rose-500/15 hover:text-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Whitelist */}
          <div className="flex flex-col rounded-xl border border-zinc-800 bg-zinc-900/70 p-4">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
                <ShieldCheck className="h-4 w-4 text-emerald-400" />
                白名單 ({state.whitelist.length})
              </h3>
              <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-zinc-300">
                <input
                  type="checkbox"
                  checked={state.whitelistEnabled}
                  onChange={(e) =>
                    void runAction(
                      () => window.mcApi.players.setWhitelistEnabled(instance.id, e.target.checked),
                      e.target.checked ? '已啟用白名單保護' : '已關閉白名單保護'
                    )
                  }
                  className="rounded accent-emerald-500"
                />
                {state.whitelistEnabled ? '已開啟' : '未開啟'}
              </label>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault()
                if (!wlInput.trim()) return
                const name = wlInput.trim()
                setWlInput('')
                void runAction(() => window.mcApi.players.addWhitelist(instance.id, name), `已加入白名單：${name}`)
              }}
              className="mt-3 flex gap-1.5"
            >
              <input
                type="text"
                value={wlInput}
                onChange={(e) => setWlInput(e.target.value)}
                placeholder="輸入玩家 ID"
                className="min-w-0 flex-1 rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 outline-none focus:border-emerald-500"
              />
              <button
                type="submit"
                className="flex cursor-pointer items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-emerald-500"
              >
                <UserPlus className="h-3.5 w-3.5" />
                加入
              </button>
            </form>

            <div className="mt-3 flex-1 space-y-1.5">
              {state.whitelist.length === 0 ? (
                <p className="py-6 text-center text-xs text-zinc-500">白名單目前為空</p>
              ) : (
                state.whitelist.map((entry) => (
                  <div
                    key={entry.uuid || entry.name}
                    className="flex items-center justify-between rounded-lg border border-zinc-800/80 bg-zinc-950/60 px-3 py-2 text-xs"
                  >
                    <span className="truncate font-medium text-zinc-100">{entry.name}</span>
                    <button
                      onClick={() =>
                        void runAction(
                          () => window.mcApi.players.removeWhitelist(instance.id, entry.name),
                          `已移出白名單：${entry.name}`
                        )
                      }
                      className="cursor-pointer rounded p-1 text-zinc-400 hover:bg-rose-500/15 hover:text-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Banned players */}
          <div className="flex flex-col rounded-xl border border-zinc-800 bg-zinc-900/70 p-4">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
              <Ban className="h-4 w-4 text-rose-400" />
              封鎖名單 ({state.banned.length})
            </h3>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                if (!banInput.trim()) return
                const name = banInput.trim()
                const reason = banReason.trim()
                setBanInput('')
                setBanReason('')
                void runAction(() => window.mcApi.players.ban(instance.id, name, reason), `已封鎖玩家：${name}`)
              }}
              className="mt-3 space-y-1.5"
            >
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={banInput}
                  onChange={(e) => setBanInput(e.target.value)}
                  placeholder="輸入玩家 ID"
                  className="min-w-0 flex-1 rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 outline-none focus:border-emerald-500"
                />
                <button
                  type="submit"
                  className="flex cursor-pointer items-center gap-1 rounded-lg bg-rose-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-rose-500"
                >
                  封鎖
                </button>
              </div>
              <input
                type="text"
                value={banReason}
                onChange={(e) => setBanReason(e.target.value)}
                placeholder="封鎖原因（選填）"
                className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1 text-[11px] text-zinc-300 outline-none focus:border-rose-500/60"
              />
            </form>

            <div className="mt-3 flex-1 space-y-1.5">
              {state.banned.length === 0 ? (
                <p className="py-6 text-center text-xs text-zinc-500">目前無封鎖紀錄</p>
              ) : (
                state.banned.map((entry) => (
                  <div
                    key={entry.uuid || entry.name}
                    className="flex items-center justify-between gap-2 rounded-lg border border-zinc-800/80 bg-zinc-950/60 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-medium text-zinc-100">{entry.name}</div>
                      <div className="truncate text-[10px] text-zinc-500">{entry.reason}</div>
                    </div>
                    <button
                      onClick={() =>
                        void runAction(
                          () => window.mcApi.players.pardon(instance.id, entry.name),
                          `已解除封鎖：${entry.name}`
                        )
                      }
                      className="shrink-0 cursor-pointer rounded bg-zinc-800 px-2 py-1 text-[10px] text-zinc-200 hover:bg-emerald-600/30 hover:text-emerald-300"
                    >
                      解封
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
