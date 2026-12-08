import { useState } from 'react'
import {
  Radio,
  Play,
  Square,
  ExternalLink,
  Copy,
  Check,
  Loader2,
  KeyRound,
  ChevronDown,
  ChevronUp,
  AlertCircle
} from 'lucide-react'
import type { PlayitStatus, ServerInstance } from '@shared/types'
import { useAppStore } from '../store/useAppStore'

const STATUS_BADGE: Record<PlayitStatus, { label: string; cls: string }> = {
  stopped: { label: '未啟動', cls: 'bg-zinc-800 text-zinc-400' },
  downloading: { label: '下載代理中', cls: 'bg-sky-500/15 text-sky-300' },
  starting: { label: '連線中...', cls: 'bg-amber-500/15 text-amber-300' },
  waiting_claim: { label: '等待瀏覽器配對', cls: 'bg-amber-500/20 text-amber-200 animate-pulse' },
  running: { label: '穿透運行中', cls: 'bg-emerald-500/15 text-emerald-300' },
  error: { label: '發生錯誤', cls: 'bg-rose-500/15 text-rose-300' }
}

export function PlayitCard({ instance }: { instance: ServerInstance }) {
  const { playitState, setPlayitState, notify } = useAppStore()
  const [busy, setBusy] = useState(false)
  const [showLogs, setShowLogs] = useState(false)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)

  const isBedrock = instance.coreType === 'bedrock' || instance.launchMode === 'executable'
  const isActive =
    playitState.status === 'downloading' ||
    playitState.status === 'starting' ||
    playitState.status === 'waiting_claim' ||
    playitState.status === 'running'
  const badge = STATUS_BADGE[playitState.status]

  const copyValue = async (key: string, val: string, label: string) => {
    try {
      await navigator.clipboard.writeText(val)
      setCopiedKey(key)
      notify('success', `已複製${label}：${val}`)
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800)
    } catch {
      notify('error', '無法寫入剪貼簿')
    }
  }

  const handleStart = async () => {
    setBusy(true)
    try {
      const next = await window.mcApi.playit.start()
      setPlayitState(next)
    } catch (err) {
      notify('error', err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  const handleStop = async () => {
    setBusy(true)
    try {
      const next = await window.mcApi.playit.stop()
      setPlayitState(next)
      notify('info', '已停止 playit.gg 外網穿透')
    } catch (err) {
      notify('error', err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  const handleResetSecret = async () => {
    if (!window.confirm('確定要清除目前本機的 playit.gg 帳號綁定金鑰並重新配對嗎？')) return
    setBusy(true)
    try {
      const next = await window.mcApi.playit.resetSecret()
      setPlayitState(next)
      notify('info', '已重設 playit.gg 配對金鑰，請重新啟動並配對')
    } catch (err) {
      notify('error', err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  const openUrl = (url: string) => {
    void window.mcApi.system.openExternal(url).catch((err) => {
      notify('error', err instanceof Error ? err.message : String(err))
    })
  }

  return (
    <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/5 p-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Radio className="h-4 w-4 text-indigo-400" />
            <h3 className="text-sm font-semibold text-zinc-100">playit.gg 免設路由器外網穿透</h3>
            <span className={`rounded px-2 py-0.5 text-[11px] font-medium ${badge.cls}`}>{badge.label}</span>
            {playitState.version && (
              <span className="rounded bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
                {playitState.version}
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-zinc-400">
            無視 TP-Link Deco / 雙層 NAT / 社區網路限制，免費產生公開外網位址，朋友（含手機基岩版）免裝任何軟體即可直連。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!isActive ? (
            <button
              disabled={busy}
              onClick={() => void handleStart()}
              className="flex cursor-pointer items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-indigo-500 disabled:opacity-50"
            >
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5 fill-current" />}
              {playitState.installed ? '啟動外網穿透' : '自動下載並啟動穿透'}
            </button>
          ) : (
            <button
              disabled={busy}
              onClick={() => void handleStop()}
              className="flex cursor-pointer items-center gap-1.5 rounded-lg bg-rose-600/80 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-rose-500 disabled:opacity-50"
            >
              <Square className="h-3.5 w-3.5 fill-current" />
              停止穿透
            </button>
          )}

          <button
            onClick={() => openUrl('https://playit.gg/account/tunnels')}
            className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900/80 px-3 py-2 text-xs text-zinc-200 hover:bg-zinc-800"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            管理通道
          </button>

          <button
            disabled={busy}
            onClick={() => void handleResetSecret()}
            title="重設本機配對金鑰"
            className="cursor-pointer rounded-lg border border-zinc-800 bg-zinc-900/80 p-2 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 disabled:opacity-50"
          >
            <KeyRound className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Download progress */}
      {playitState.status === 'downloading' && (
        <div className="mt-4 rounded-lg border border-sky-500/30 bg-zinc-950/70 p-3">
          <div className="mb-1.5 flex items-center justify-between text-xs text-sky-200">
            <span className="flex items-center gap-1.5">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              正在從 GitHub 下載官方數位簽章版 playit-agent...
            </span>
            <span className="font-mono">{playitState.downloadPercent ?? 0}%</span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-zinc-800">
            <div
              className="h-full bg-sky-400 transition-all duration-150"
              style={{ width: `${playitState.downloadPercent ?? 0}%` }}
            />
          </div>
        </div>
      )}

      {/* Error alert */}
      {playitState.error && (
        <div className="mt-4 flex items-start gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
          <span>{playitState.error}</span>
        </div>
      )}

      {/* First-time claim banner */}
      {playitState.claimUrl && (
        <div className="mt-4 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h4 className="text-xs font-bold text-amber-200">首次使用請完成免費配對（僅需設定一次）</h4>
              <p className="mt-1 text-xs text-amber-100/80">
                點擊右側按鈕在瀏覽器登入／註冊免費 playit.gg 帳號並按下 <strong>Create Agent</strong>，接著新增一條{' '}
                <strong>{isBedrock ? `Minecraft Bedrock (UDP → 本機 ${instance.port})` : `Minecraft Java (TCP → 本機 ${instance.port})`}</strong>{' '}
                通道，完成後下方將自動顯示外網位址！
              </p>
              <p className="mt-1.5 truncate font-mono text-[11px] text-amber-300/90">{playitState.claimUrl}</p>
            </div>
            <button
              onClick={() => openUrl(playitState.claimUrl!)}
              className="flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg bg-amber-500 px-4 py-2 text-xs font-bold text-zinc-950 hover:bg-amber-400"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              前往瀏覽器配對
            </button>
          </div>
        </div>
      )}

      {/* Detected tunnels list */}
      {playitState.tunnels.length > 0 && (
        <div className="mt-4 space-y-2.5">
          <div className="text-xs font-semibold text-indigo-200">已分配的外網穿透位址（直接分享給朋友）：</div>
          {playitState.tunnels.map((tunnel) => {
            const matchesThisPort = tunnel.localPort === instance.port
            return (
              <div
                key={tunnel.address}
                className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3 ${
                  matchesThisPort
                    ? 'border-emerald-500/40 bg-emerald-500/10'
                    : 'border-zinc-800 bg-zinc-950/70'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-sm font-bold text-emerald-300">{tunnel.address}</span>
                    {matchesThisPort && (
                      <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-200">
                        對應此伺服器 :{instance.port}
                      </span>
                    )}
                    {tunnel.localPort && !matchesThisPort && (
                      <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
                        本機 :{tunnel.localPort}
                      </span>
                    )}
                  </div>
                  {isBedrock && tunnel.port && (
                    <p className="mt-1 text-[11px] text-zinc-400">
                      手機／基岩版填法：伺服器位址填 <code className="text-zinc-200">{tunnel.host}</code>，連接埠填{' '}
                      <code className="text-zinc-200">{tunnel.port}</code>
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {isBedrock && tunnel.port ? (
                    <>
                      <button
                        onClick={() => void copyValue(`h-${tunnel.address}`, tunnel.host, '伺服器位址')}
                        className="flex cursor-pointer items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-[11px] font-medium text-zinc-200 hover:border-emerald-500/40 hover:text-emerald-300"
                      >
                        {copiedKey === `h-${tunnel.address}` ? (
                          <Check className="h-3.5 w-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        複製位址
                      </button>
                      <button
                        onClick={() => void copyValue(`p-${tunnel.address}`, String(tunnel.port), '連接埠')}
                        className="flex cursor-pointer items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-[11px] font-medium text-zinc-200 hover:border-emerald-500/40 hover:text-emerald-300"
                      >
                        {copiedKey === `p-${tunnel.address}` ? (
                          <Check className="h-3.5 w-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        複製埠號 ({tunnel.port})
                      </button>
                    </>
                  ) : (
                    <button
                      onClick={() => void copyValue(`a-${tunnel.address}`, tunnel.address, '穿透位址')}
                      className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:border-emerald-500/40 hover:text-emerald-300"
                    >
                      {copiedKey === `a-${tunnel.address}` ? (
                        <Check className="h-3.5 w-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      複製位址
                    </button>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* Running but no tunnel parsed yet */}
      {playitState.status === 'running' && playitState.tunnels.length === 0 && (
        <div className="mt-4 rounded-lg border border-zinc-800 bg-zinc-950/60 p-3 text-xs text-zinc-300">
          代理已連線成功！如果你尚未在 playit.gg 建立通道，請點擊右上角「<strong>管理通道</strong>」→{' '}
          <strong>Add Tunnel</strong> → 選擇{' '}
          <strong>{isBedrock ? `Minecraft Bedrock (UDP，本機埠號 ${instance.port})` : `Minecraft Java (TCP，本機埠號 ${instance.port})`}</strong>
          ，建立後系統會自動抓取並顯示外網位址。
        </div>
      )}

      {/* Collapsible logs */}
      {playitState.logs.length > 0 && (
        <div className="mt-3 border-t border-zinc-800/70 pt-2.5">
          <button
            onClick={() => setShowLogs((v) => !v)}
            className="flex cursor-pointer items-center gap-1 text-[11px] text-zinc-400 hover:text-zinc-200"
          >
            {showLogs ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            {showLogs ? '隱藏 playit.gg 代理日誌' : `檢視 playit.gg 代理日誌 (${playitState.logs.length} 行)`}
          </button>
          {showLogs && (
            <div className="mt-2 max-h-44 overflow-y-auto rounded-lg border border-zinc-800 bg-zinc-950 p-3 font-mono text-[11px] leading-relaxed text-zinc-300">
              {playitState.logs.map((line, i) => (
                <div key={i} className="break-all whitespace-pre-wrap">
                  {line}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
