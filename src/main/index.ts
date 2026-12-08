import { app, BrowserWindow, Menu, Tray, dialog, nativeImage } from 'electron'
import path from 'path'
import { InstanceStore } from './services/instanceStore'
import { ProcessManager } from './services/processManager'
import { BackupService } from './services/backupService'
import { StatusMonitor } from './services/statusMonitor'
import { PlayitService } from './services/playitService'
import { registerIpcHandlers } from './ipc'

let mainWindow: BrowserWindow | null = null
let tray: Tray | null = null
let isQuitting = false
let metricsTimer: NodeJS.Timeout | null = null

const processManager = new ProcessManager()
const statusMonitor = new StatusMonitor()
let instanceStore: InstanceStore
let backupService: BackupService
let playitService: PlayitService

function createTrayIcon(): Electron.NativeImage {
  // 16x16 簡潔 Minecraft 草方塊色調 SVG 圖示，不依賴外部圖片檔案
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">
    <rect x="2" y="2" width="28" height="28" rx="6" fill="#18181b"/>
    <rect x="6" y="6" width="20" height="8" rx="2" fill="#22c55e"/>
    <rect x="6" y="14" width="20" height="12" rx="2" fill="#854d0e"/>
    <rect x="10" y="10" width="4" height="4" fill="#16a34a"/>
    <rect x="18" y="10" width="4" height="4" fill="#16a34a"/>
  </svg>`
  return nativeImage.createFromDataURL(`data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`)
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 1024,
    minHeight: 680,
    title: 'MC Server Manager — Minecraft 伺服器管理中心',
    backgroundColor: '#09090b',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  })

  mainWindow.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault()
      mainWindow?.hide()
      tray?.displayBalloon?.({
        title: 'MC Server Manager 已縮小至系統匣',
        content: '伺服器仍在背景運行，雙擊右下角圖示即可重新開啟面板。'
      })
    }
  })

  if (process.env['ELECTRON_RENDERER_URL']) {
    void mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    void mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'))
  }
}

async function requestGracefulQuit(): Promise<void> {
  const runningIds = processManager.getRunningInstanceIds()
  if (runningIds.length > 0 && mainWindow) {
    mainWindow.show()
    const { response } = await dialog.showMessageBox(mainWindow, {
      type: 'warning',
      title: '尚有伺服器運行中',
      message: `目前仍有 ${runningIds.length} 個 Minecraft 伺服器正在運行。`,
      detail: '建議選擇「安全關機並退出」以確保世界存檔完整保存。',
      buttons: ['安全關機並退出', '強制終止並退出', '取消'],
      defaultId: 0,
      cancelId: 2
    })

    if (response === 2) return
    isQuitting = true
    if (response === 0) {
      await processManager.stopAllGracefully(25000)
    } else {
      await Promise.all(runningIds.map((id) => processManager.kill(id)))
    }
  } else {
    isQuitting = true
  }

  await playitService?.stop()
  backupService?.clearAllSchedules()
  if (metricsTimer) clearInterval(metricsTimer)
  app.quit()
}

function setupTray(): void {
  tray = new Tray(createTrayIcon())
  tray.setToolTip('MC Server Manager')
  const contextMenu = Menu.buildFromTemplate([
    {
      label: '開啟管理面板',
      click: () => {
        if (mainWindow) {
          mainWindow.show()
          mainWindow.focus()
        }
      }
    },
    { type: 'separator' },
    {
      label: '安全結束程式',
      click: () => {
        void requestGracefulQuit()
      }
    }
  ])
  tray.setContextMenu(contextMenu)
  tray.on('double-click', () => {
    if (mainWindow) {
      mainWindow.show()
      mainWindow.focus()
    }
  })
}

function startMetricsLoop(): void {
  metricsTimer = setInterval(async () => {
    if (!mainWindow || mainWindow.isDestroyed() || !mainWindow.isVisible()) return
    const runningIds = processManager.getRunningInstanceIds()
    if (runningIds.length === 0) return

    for (const id of runningIds) {
      const instance = instanceStore.getById(id)
      const status = processManager.getStatus(id)
      if (!instance) continue
      try {
        const metrics = await statusMonitor.collectMetrics(id, status.pid, instance.port, {
          isBedrock: instance.coreType === 'bedrock',
          directory: instance.directory,
          trackedPlayers: processManager.getOnlinePlayers(id)
        })
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('server:metrics', metrics)
        }
      } catch {
        // ignore transient polling error
      }
    }
  }, 3000)
}

app.whenReady().then(async () => {
  const userDataDir = app.getPath('userData')
  instanceStore = new InstanceStore(userDataDir)
  backupService = new BackupService(processManager)
  playitService = new PlayitService(userDataDir)

  await playitService.init()
  const instances = await instanceStore.load()
  for (const inst of instances) {
    backupService.syncSchedule(inst, () => instanceStore.getById(inst.id))
  }

  registerIpcHandlers({
    instanceStore,
    processManager,
    backupService,
    statusMonitor,
    playitService
  })

  createWindow()
  setupTray()
  startMetricsLoop()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow()
    } else {
      mainWindow?.show()
    }
  })
})

app.on('before-quit', (event) => {
  if (!isQuitting && processManager.getRunningInstanceIds().length > 0) {
    event.preventDefault()
    void requestGracefulQuit()
  }
})
