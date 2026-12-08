import { useEffect, useState } from 'react'
import { Archive, Clock, RotateCcw, Trash2, Loader2, Save } from 'lucide-react'
import type { BackupEntry, ServerInstance } from '@shared/types'
import { useAppStore } from '../store/useAppStore'

function formatSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

const TYPE_BADGE: Record<BackupEntry['type'], { label: string; cls: string }> = {
  manual: { label: '手動', cls: 'bg-sky-500/15 text-sky-300' },
  scheduled: { label: '定時', cls: 'bg-emerald-500/15 text-emerald-300' },
  'pre-restore': { label: '還原前快照', cls: 'bg-amber-500/15 text-amber-300' }
}

export function BackupsTab({ instance }: { instance: ServerInstance }) {
  const { statuses, refreshInstances, notify } = useAppStore()
  const status = statuses[instance.id]?.status ?? 'stopped'
  const isStopped = status === 'stopped' || status === 'crashed'

  const [backups, setBackups] = useState<BackupEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [creating, setCreating] = useState(false)
  const [restoringId, setRestoringId] = useState<string | null>(null)
  const [note, setNote] = useState('')

  const [schedEnabled, setSchedEnabled] = useState(instance.backupSchedule.enabled)
  const [intervalMinutes, setIntervalMinutes] = useState(instance.backupSchedule.intervalMinutes)
  const [maxBackups, setMaxBackups] = useState(instance.backupSchedule.maxBackups)

  useEffect(() => {
    setSchedEnabled(instance.backupSchedule.enabled)
    setIntervalMinutes(instance.backupSchedule.intervalMinutes)
    setMaxBackups(instance.backupSchedule.maxBackups)
  }, [instance.id, instance.backupSchedule])

  const loadBackups = async () => {
    setLoading(true)
    try {
      const list = await window.mcApi.backups.list(instance.id)
      setBackups(list)
    } catch (err) {
      notify('error', err instanceof Error ? err.message : String(err))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadBackups()
  }, [instance.id])

  const handleCreateBackup = async () => {
    setCreating(true)
    try {
      await window.mcApi.backups.create(instance.id, note)
      setNote('')
      await loadBackups()
      notify('success', '世界備份建立成功！')
    } catch (err) {
      notify('error', err instanceof Error ? err.message : String(err))
    } finally {
      setCreating(false)
    }
  }

  const handleSaveSchedule = async () => {
    try {
      await window.mcApi.instances.update({
        id: instance.id,
        backupSchedule: {
          enabled: schedEnabled,
          intervalMinutes: Math.max(5, intervalMinutes),
          maxBackups: Math.max(1, maxBackups)
        }
      })
      await refreshInstances()
      notify('success', '定時備份排程設定已更新')
    } catch (err) {
      notify('error', err instanceof Error ? err.message : String(err))
    }
  }

  const handleRestore = async (entry: BackupEntry) => {
    if (!isStopped) {
      notify('error', '請先停止伺服器後再執行世界還原')
      return
    }
    if (
      !window.confirm(
        `確定要將世界還原至「${entry.fileName}」嗎？\n系統會在覆寫前自動建立一份目前世界的防呆快照。`
      )
    ) {
      return
    }

    setRestoringId(entry.id)
    try {
      await window.mcApi.backups.restore(instance.id, entry.id)
      await loadBackups()
      notify('success', '世界已成功還原！現在可以重新啟動伺服器。')
    } catch (err) {
      notify('error', err instanceof Error ? err.message : String(err))
    } finally {
      setRestoringId(null)
    }
  }

  const handleDelete = async (entry: BackupEntry) => {
    if (!window.confirm(`確定要刪除備份「${entry.fileName}」嗎？`)) return
    try {
      await window.mcApi.backups.delete(instance.id, entry.id)
      await loadBackups()
      notify('info', '已刪除備份檔')
    } catch (err) {
      notify('error', err instanceof Error ? err.message : String(err))
    }
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Manual backup card */}
        <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-4">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
            <Archive className="h-4 w-4 text-emerald-400" />
            立即建立世界備份
          </h3>
          <p className="mt-1 text-xs text-zinc-400">
            支援運行中安全熱備份（自動執行 <code>save-off</code> → <code>save-all</code> → 壓縮 →{' '}
            <code>save-on</code>）。
          </p>
          <div className="mt-3 flex gap-2">
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="備註（選填，例如：打終界龍前）"
              className="flex-1 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs text-zinc-200 outline-none focus:border-emerald-500"
            />
            <button
              disabled={creating}
              onClick={() => void handleCreateBackup()}
              className="flex cursor-pointer items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
            >
              {creating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Archive className="h-3.5 w-3.5" />}
              {creating ? '備份中...' : '立即備份'}
            </button>
          </div>
        </div>

        {/* Scheduled backup card */}
        <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-4">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
              <Clock className="h-4 w-4 text-sky-400" />
              定時自動備份
            </h3>
            <label className="flex cursor-pointer items-center gap-2 text-xs text-zinc-300">
              <input
                type="checkbox"
                checked={schedEnabled}
                onChange={(e) => setSchedEnabled(e.target.checked)}
                className="rounded accent-emerald-500"
              />
              啟用排程
            </label>
          </div>
          <div className="mt-3 flex flex-wrap items-end gap-3">
            <div className="flex-1">
              <label className="mb-1 block text-[11px] text-zinc-400">備份間隔（分鐘）</label>
              <input
                type="number"
                min={5}
                value={intervalMinutes}
                onChange={(e) => setIntervalMinutes(Number(e.target.value) || 60)}
                className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-200 outline-none focus:border-emerald-500"
              />
            </div>
            <div className="flex-1">
              <label className="mb-1 block text-[11px] text-zinc-400">最多保留自動備份數</label>
              <input
                type="number"
                min={1}
                max={100}
                value={maxBackups}
                onChange={(e) => setMaxBackups(Number(e.target.value) || 10)}
                className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-200 outline-none focus:border-emerald-500"
              />
            </div>
            <button
              onClick={() => void handleSaveSchedule()}
              className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-800 px-3.5 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-700"
            >
              <Save className="h-3.5 w-3.5" />
              套用
            </button>
          </div>
        </div>
      </div>

      {/* Backup list */}
      <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-4">
        <h3 className="mb-3 text-sm font-semibold text-zinc-100">備份歷史紀錄 ({backups.length})</h3>
        {loading ? (
          <div className="py-8 text-center text-xs text-zinc-500">載入備份清單中...</div>
        ) : backups.length === 0 ? (
          <div className="rounded-lg border border-dashed border-zinc-800 py-10 text-center text-xs text-zinc-500">
            尚無任何世界備份。
          </div>
        ) : (
          <div className="space-y-2">
            {backups.map((item) => {
              const badge = TYPE_BADGE[item.type]
              return (
                <div
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-zinc-800/80 bg-zinc-950/60 px-4 py-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-zinc-100">{item.fileName}</span>
                      <span className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${badge.cls}`}>
                        {badge.label}
                      </span>
                      <span className="text-[11px] text-zinc-500">{formatSize(item.sizeBytes)}</span>
                    </div>
                    <p className="mt-1 text-[11px] text-zinc-400">
                      {new Date(item.createdAt).toLocaleString('zh-TW')}
                      {item.note ? ` · ${item.note}` : ''}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      disabled={!isStopped || restoringId !== null}
                      onClick={() => void handleRestore(item)}
                      title={isStopped ? '還原此備份' : '請先停止伺服器再執行還原'}
                      className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs font-medium text-amber-300 hover:bg-amber-500/20 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      {restoringId === item.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <RotateCcw className="h-3.5 w-3.5" />
                      )}
                      一鍵還原
                    </button>
                    <button
                      onClick={() => void handleDelete(item)}
                      className="cursor-pointer rounded-lg border border-zinc-800 bg-zinc-900 p-1.5 text-zinc-400 hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
