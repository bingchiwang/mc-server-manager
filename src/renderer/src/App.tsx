import { useEffect } from 'react'
import {
  LayoutDashboard,
  Terminal,
  Users,
  Sliders,
  Package,
  FolderTree,
  Archive,
  Settings,
  Play,
  Square,
  Skull,
  Plus,
  Server
} from 'lucide-react'
import { useAppStore, type ActiveTab } from './store/useAppStore'
import { Sidebar } from './components/Sidebar'
import { CreateInstanceModal } from './components/CreateInstanceModal'
import { DashboardTab } from './components/DashboardTab'
import { ConsoleTab } from './components/ConsoleTab'
import { PlayersTab } from './components/PlayersTab'
import { PropertiesTab } from './components/PropertiesTab'
import { AddonsTab } from './components/AddonsTab'
import { FilesTab } from './components/FilesTab'
import { BackupsTab } from './components/BackupsTab'
import { JvmSettingsTab } from './components/JvmSettingsTab'

const TABS: { id: ActiveTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'dashboard', label: '總覽', icon: LayoutDashboard },
  { id: 'console', label: '終端機', icon: Terminal },
  { id: 'players', label: '玩家權限', icon: Users },
  { id: 'properties', label: '伺服器設定', icon: Sliders },
  { id: 'addons', label: '模組 / 商店', icon: Package },
  { id: 'files', label: '檔案管理', icon: FolderTree },
  { id: 'backups', label: '備份還原', icon: Archive },
  { id: 'settings', label: '啟動與 JVM', icon: Settings }
]

export default function App() {
  const {
    initialized,
    instances,
    selectedInstanceId,
    activeTab,
    statuses,
    toasts,
    init,
    refreshInstances,
    setActiveTab,
    setCreateModalOpen,
    pushLog,
    setStatus,
    pushMetrics,
    setPlayitState,
    notify,
    dismissToast
  } = useAppStore()

  useEffect(() => {
    void init()
    const unsubLog = window.mcApi.server.onLog(pushLog)
    const unsubStatus = window.mcApi.server.onStatus(setStatus)
    const unsubMetrics = window.mcApi.server.onMetrics(pushMetrics)
    const unsubPlayit = window.mcApi.playit.onState(setPlayitState)
    return () => {
      unsubLog()
      unsubStatus()
      unsubMetrics()
      unsubPlayit()
    }
  }, [init, pushLog, setStatus, pushMetrics, setPlayitState])

  const selectedInstance = instances.find((i) => i.id === selectedInstanceId) ?? null
  const currentStatus = selectedInstance ? (statuses[selectedInstance.id]?.status ?? 'stopped') : 'stopped'
  const isStopped = currentStatus === 'stopped' || currentStatus === 'crashed'

  const handleStart = async () => {
    if (!selectedInstance) return
    try {
      setActiveTab('console')
      await window.mcApi.server.start(selectedInstance.id)
      await refreshInstances()
    } catch (err) {
      notify('error', err instanceof Error ? err.message : String(err))
    }
  }

  const handleStop = async () => {
    if (!selectedInstance) return
    try {
      await window.mcApi.server.stop(selectedInstance.id)
    } catch (err) {
      notify('error', err instanceof Error ? err.message : String(err))
    }
  }

  const handleKill = async () => {
    if (!selectedInstance) return
    if (!window.confirm('強制終止可能導致未存檔的世界進度遺失，確定要強制結束嗎？')) return
    try {
      await window.mcApi.server.kill(selectedInstance.id)
    } catch (err) {
      notify('error', err instanceof Error ? err.message : String(err))
    }
  }

  if (!initialized) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-zinc-950 text-sm text-zinc-400">
        正在初始化本機環境與 Java 偵測...
      </div>
    )
  }

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-zinc-950 text-zinc-100">
      <Sidebar />

      <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {selectedInstance ? (
          <>
            {/* Top header bar */}
            <header className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-800/80 bg-zinc-900/40 px-6 py-4">
              <div className="min-w-0">
                <div className="flex items-center gap-2.5">
                  <h2 className="truncate text-lg font-bold text-zinc-100">{selectedInstance.name}</h2>
                  <span className="rounded-md border border-zinc-700 bg-zinc-800/80 px-2 py-0.5 text-[11px] font-medium text-zinc-300 uppercase">
                    {selectedInstance.coreType} {selectedInstance.mcVersion}
                  </span>
                </div>
                <p className="mt-0.5 truncate font-mono text-xs text-zinc-500">
                  {selectedInstance.directory}
                </p>
              </div>

              <div className="flex items-center gap-2">
                {isStopped ? (
                  <button
                    onClick={() => void handleStart()}
                    className="flex cursor-pointer items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-lg shadow-emerald-950/50 transition hover:bg-emerald-500"
                  >
                    <Play className="h-3.5 w-3.5 fill-current" />
                    啟動伺服器
                  </button>
                ) : (
                  <>
                    <button
                      disabled={currentStatus === 'stopping'}
                      onClick={() => void handleStop()}
                      className="flex cursor-pointer items-center gap-1.5 rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-amber-500 disabled:opacity-50"
                    >
                      <Square className="h-3.5 w-3.5 fill-current" />
                      {currentStatus === 'stopping' ? '停止中...' : '安全關機'}
                    </button>
                    <button
                      onClick={() => void handleKill()}
                      title="強制終止進程"
                      className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-xs font-semibold text-rose-300 transition hover:bg-rose-500/25"
                    >
                      <Skull className="h-3.5 w-3.5" />
                      強制終止
                    </button>
                  </>
                )}
              </div>
            </header>

            {/* Tab navigation */}
            <nav className="flex items-center gap-1 border-b border-zinc-800/80 bg-zinc-900/20 px-6">
              {TABS.map((tab) => {
                const Icon = tab.icon
                const active = activeTab === tab.id
                return (
                  <button
                    key={tab.id}
                    onClick={() => setActiveTab(tab.id)}
                    className={`flex cursor-pointer items-center gap-2 border-b-2 px-3.5 py-3 text-xs font-medium transition ${
                      active
                        ? 'border-emerald-500 text-emerald-400'
                        : 'border-transparent text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {tab.label}
                  </button>
                )
              })}
            </nav>

            {/* Tab content */}
            <section className="flex-1 overflow-y-auto p-6">
              {activeTab === 'dashboard' && <DashboardTab instance={selectedInstance} />}
              {activeTab === 'console' && <ConsoleTab instance={selectedInstance} />}
              {activeTab === 'players' && <PlayersTab instance={selectedInstance} />}
              {activeTab === 'properties' && <PropertiesTab instance={selectedInstance} />}
              {activeTab === 'addons' && <AddonsTab instance={selectedInstance} />}
              {activeTab === 'files' && <FilesTab instance={selectedInstance} />}
              {activeTab === 'backups' && <BackupsTab instance={selectedInstance} />}
              {activeTab === 'settings' && <JvmSettingsTab instance={selectedInstance} />}
            </section>
          </>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
            <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-emerald-500/10 ring-1 ring-emerald-500/30">
              <Server className="h-8 w-8 text-emerald-400" />
            </div>
            <h2 className="text-xl font-bold text-zinc-100">歡迎使用 MC Server Manager</h2>
            <p className="mt-2 max-w-md text-sm text-zinc-400">
              支援一鍵下載 Paper / Fabric / Vanilla 核心、自動偵測本機多版本 Java、彩色即時終端機、熱備份還原與模組插件管理。
            </p>
            <button
              onClick={() => setCreateModalOpen(true)}
              className="mt-6 flex cursor-pointer items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-500"
            >
              <Plus className="h-4 w-4" />
              建立第一個 Minecraft 伺服器
            </button>
          </div>
        )}
      </main>

      <CreateInstanceModal />

      {/* Toast notifications */}
      <div className="fixed right-4 bottom-4 z-50 flex flex-col gap-2">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            onClick={() => dismissToast(toast.id)}
            className={`cursor-pointer rounded-xl border px-4 py-2.5 text-xs font-medium shadow-xl backdrop-blur ${
              toast.type === 'success'
                ? 'border-emerald-500/40 bg-emerald-950/90 text-emerald-200'
                : toast.type === 'error'
                  ? 'border-rose-500/40 bg-rose-950/90 text-rose-200'
                  : 'border-zinc-700 bg-zinc-900/95 text-zinc-200'
            }`}
          >
            {toast.text}
          </div>
        ))}
      </div>
    </div>
  )
}
