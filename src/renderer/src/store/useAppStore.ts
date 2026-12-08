import { create } from 'zustand'
import type {
  ConsoleLogEntry,
  InstanceMetrics,
  JavaRuntime,
  PlayitState,
  RuntimeStatusEvent,
  ServerInstance
} from '@shared/types'

export type ActiveTab = 'dashboard' | 'console' | 'players' | 'properties' | 'addons' | 'files' | 'backups' | 'settings'

export interface ToastMessage {
  id: number
  type: 'success' | 'error' | 'info'
  text: string
}

interface SystemInfo {
  platform: string
  totalMemoryMb: number
  cpuCount: number
  defaultServersDir: string
}

interface AppState {
  initialized: boolean
  systemInfo: SystemInfo | null
  javaRuntimes: JavaRuntime[]
  instances: ServerInstance[]
  selectedInstanceId: string | null
  activeTab: ActiveTab
  statuses: Record<string, RuntimeStatusEvent>
  logsByInstance: Record<string, ConsoleLogEntry[]>
  metricsByInstance: Record<string, InstanceMetrics[]>
  playitState: PlayitState
  toasts: ToastMessage[]
  createModalOpen: boolean

  init: () => Promise<void>
  refreshInstances: () => Promise<void>
  refreshJava: () => Promise<void>
  selectInstance: (id: string | null) => Promise<void>
  setActiveTab: (tab: ActiveTab) => void
  setCreateModalOpen: (open: boolean) => void
  pushLog: (entry: ConsoleLogEntry) => void
  clearLogs: (instanceId: string) => Promise<void>
  setStatus: (event: RuntimeStatusEvent) => void
  pushMetrics: (metrics: InstanceMetrics) => void
  setPlayitState: (state: PlayitState) => void
  notify: (type: ToastMessage['type'], text: string) => void
  dismissToast: (id: number) => void
}

let toastSeq = 1
const MAX_CLIENT_LOGS = 2000
const MAX_METRICS_HISTORY = 30

export const useAppStore = create<AppState>((set, get) => ({
  initialized: false,
  systemInfo: null,
  javaRuntimes: [],
  instances: [],
  selectedInstanceId: null,
  activeTab: 'dashboard',
  statuses: {},
  logsByInstance: {},
  metricsByInstance: {},
  playitState: {
    installed: false,
    status: 'stopped',
    tunnels: [],
    logs: []
  },
  toasts: [],
  createModalOpen: false,

  init: async () => {
    const [systemInfo, javaRuntimes, instances, statuses, playitState] = await Promise.all([
      window.mcApi.system.getInfo(),
      window.mcApi.java.detect(),
      window.mcApi.instances.list(),
      window.mcApi.server.getStatuses(),
      window.mcApi.playit.getState()
    ])

    const firstId = instances[0]?.id ?? null
    set({
      initialized: true,
      systemInfo,
      javaRuntimes,
      instances,
      statuses,
      playitState,
      selectedInstanceId: firstId
    })

    if (firstId) {
      const logs = await window.mcApi.server.getLogs(firstId)
      set((state) => ({
        logsByInstance: { ...state.logsByInstance, [firstId]: logs }
      }))
    }
  },

  refreshInstances: async () => {
    const instances = await window.mcApi.instances.list()
    set((state) => {
      const stillExists = instances.some((i) => i.id === state.selectedInstanceId)
      return {
        instances,
        selectedInstanceId: stillExists ? state.selectedInstanceId : (instances[0]?.id ?? null)
      }
    })
  },

  refreshJava: async () => {
    const javaRuntimes = await window.mcApi.java.detect()
    set({ javaRuntimes })
  },

  selectInstance: async (id) => {
    set({ selectedInstanceId: id })
    if (id && !get().logsByInstance[id]) {
      const logs = await window.mcApi.server.getLogs(id)
      set((state) => ({
        logsByInstance: { ...state.logsByInstance, [id]: logs }
      }))
    }
  },

  setActiveTab: (tab) => set({ activeTab: tab }),

  setCreateModalOpen: (open) => set({ createModalOpen: open }),

  pushLog: (entry) =>
    set((state) => {
      const prev = state.logsByInstance[entry.instanceId] ?? []
      const next = prev.length >= MAX_CLIENT_LOGS ? [...prev.slice(prev.length - MAX_CLIENT_LOGS + 1), entry] : [...prev, entry]
      return {
        logsByInstance: {
          ...state.logsByInstance,
          [entry.instanceId]: next
        }
      }
    }),

  clearLogs: async (instanceId) => {
    await window.mcApi.server.clearLogs(instanceId)
    set((state) => ({
      logsByInstance: { ...state.logsByInstance, [instanceId]: [] }
    }))
  },

  setStatus: (event) =>
    set((state) => ({
      statuses: {
        ...state.statuses,
        [event.instanceId]: event
      }
    })),

  pushMetrics: (metrics) =>
    set((state) => {
      const prev = state.metricsByInstance[metrics.instanceId] ?? []
      const next =
        prev.length >= MAX_METRICS_HISTORY
          ? [...prev.slice(prev.length - MAX_METRICS_HISTORY + 1), metrics]
          : [...prev, metrics]
      return {
        metricsByInstance: {
          ...state.metricsByInstance,
          [metrics.instanceId]: next
        }
      }
    }),

  setPlayitState: (playitState) => set({ playitState }),

  notify: (type, text) => {
    const id = toastSeq++
    set((state) => ({
      toasts: [...state.toasts, { id, type, text }]
    }))
    setTimeout(() => {
      get().dismissToast(id)
    }, 4200)
  },

  dismissToast: (id) =>
    set((state) => ({
      toasts: state.toasts.filter((t) => t.id !== id)
    }))
}))
