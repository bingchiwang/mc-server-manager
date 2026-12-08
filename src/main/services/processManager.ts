import { EventEmitter } from 'events'
import { spawn, execFile, type ChildProcessWithoutNullStreams } from 'child_process'
import { promises as fs } from 'fs'
import path from 'path'
import { buildAikarFlags } from '@shared/constants'
import type { ConsoleLogEntry, RuntimeStatusEvent, ServerInstance, ServerStatus } from '@shared/types'

const MAX_LOG_ENTRIES = 2000

interface ManagedProcess {
  instanceId: string
  process: ChildProcessWithoutNullStreams
  status: ServerStatus
  stopRequested: boolean
  startedAt: number
  onlinePlayers: Set<string>
}

export function parsePlayerConnectionEvent(line: string): { type: 'join' | 'leave'; name: string } | null {
  // Bedrock: [2026-12-08 22:00:00:000 INFO] Player connected: Steve, xuid: 25354...
  const bedrockJoin = line.match(/Player connected:\s*([^,\r\n]+?)(?:,\s*xuid:|$)/i)
  if (bedrockJoin) {
    return { type: 'join', name: bedrockJoin[1].trim() }
  }
  const bedrockLeave = line.match(/Player disconnected:\s*([^,\r\n]+?)(?:,\s*xuid:|$)/i)
  if (bedrockLeave) {
    return { type: 'leave', name: bedrockLeave[1].trim() }
  }

  // Java: [22:00:00 INFO]: Steve joined the game
  const javaJoin = line.match(/:\s*([a-zA-Z0-9_]{1,32})\s+joined the game\b/)
  if (javaJoin) {
    return { type: 'join', name: javaJoin[1].trim() }
  }
  const javaLeave = line.match(/:\s*([a-zA-Z0-9_]{1,32})\s+left the game\b/)
  if (javaLeave) {
    return { type: 'leave', name: javaLeave[1].trim() }
  }
  return null
}

export class ProcessManager extends EventEmitter {
  private readonly managed = new Map<string, ManagedProcess>()
  private readonly logs = new Map<string, ConsoleLogEntry[]>()
  private logSeq = 1

  getStatus(instanceId: string): RuntimeStatusEvent {
    const item = this.managed.get(instanceId)
    if (!item) {
      return { instanceId, status: 'stopped' }
    }
    return {
      instanceId,
      status: item.status,
      pid: item.process.pid
    }
  }

  getAllStatuses(): Record<string, RuntimeStatusEvent> {
    const result: Record<string, RuntimeStatusEvent> = {}
    for (const [id, item] of this.managed.entries()) {
      result[id] = {
        instanceId: id,
        status: item.status,
        pid: item.process.pid
      }
    }
    return result
  }

  getRunningInstanceIds(): string[] {
    const ids: string[] = []
    for (const [id, item] of this.managed.entries()) {
      if (item.status === 'starting' || item.status === 'running' || item.status === 'stopping') {
        ids.push(id)
      }
    }
    return ids
  }

  getOnlinePlayers(instanceId: string): string[] {
    const item = this.managed.get(instanceId)
    return item ? Array.from(item.onlinePlayers) : []
  }

  getLogs(instanceId: string): ConsoleLogEntry[] {
    return this.logs.get(instanceId) ?? []
  }

  clearLogs(instanceId: string): void {
    this.logs.set(instanceId, [])
  }

  appendSystemLog(instanceId: string, message: string): void {
    this.appendLog(instanceId, 'system', message)
  }

  private appendLog(instanceId: string, stream: ConsoleLogEntry['stream'], text: string): void {
    const entry: ConsoleLogEntry = {
      id: this.logSeq++,
      instanceId,
      timestamp: Date.now(),
      stream,
      text
    }

    let buffer = this.logs.get(instanceId)
    if (!buffer) {
      buffer = []
      this.logs.set(instanceId, buffer)
    }
    buffer.push(entry)
    if (buffer.length > MAX_LOG_ENTRIES) {
      buffer.splice(0, buffer.length - MAX_LOG_ENTRIES)
    }

    this.emit('log', entry)
  }

  private updateStatus(instanceId: string, status: ServerStatus, extra?: Partial<RuntimeStatusEvent>): void {
    const item = this.managed.get(instanceId)
    if (item) {
      item.status = status
    }
    const event: RuntimeStatusEvent = {
      instanceId,
      status,
      pid: item?.process.pid,
      ...extra
    }
    this.emit('status', event)
  }

  async start(instance: ServerInstance): Promise<void> {
    const existing = this.managed.get(instance.id)
    if (existing && (existing.status === 'starting' || existing.status === 'running' || existing.status === 'stopping')) {
      throw new Error('伺服器已在運行或啟動中')
    }

    const isExecutableMode = instance.launchMode === 'executable' || instance.coreType === 'bedrock'
    const isArgsMode = !isExecutableMode && instance.launchMode === 'args-file' && Boolean(instance.argsFile)

    let spawnBinary: string
    let spawnArgs: string[]

    if (isExecutableMode) {
      const execPath = path.resolve(instance.directory, instance.jarFile)
      try {
        await fs.access(execPath)
      } catch {
        throw new Error(`找不到基岩版伺服器執行檔：${execPath}`)
      }
      spawnBinary = execPath
      spawnArgs = []
    } else {
      if (isArgsMode && instance.argsFile) {
        const argsFullPath = path.resolve(instance.directory, instance.argsFile)
        try {
          await fs.access(argsFullPath)
        } catch {
          throw new Error(`找不到核心啟動參數檔：${argsFullPath}`)
        }
      } else {
        const jarPath = path.resolve(instance.directory, instance.jarFile)
        try {
          await fs.access(jarPath)
        } catch {
          throw new Error(`找不到伺服器核心檔案：${jarPath}`)
        }
      }

      if (!instance.javaPath) {
        throw new Error('尚未設定 Java 執行檔路徑')
      }

      if (instance.autoAcceptEula) {
        const eulaPath = path.join(instance.directory, 'eula.txt')
        let needWrite = true
        try {
          const content = await fs.readFile(eulaPath, 'utf-8')
          if (/^\s*eula\s*=\s*true\s*$/im.test(content)) {
            needWrite = false
          }
        } catch {
          // file does not exist
        }
        if (needWrite) {
          await fs.writeFile(
            eulaPath,
            `# Auto-accepted by MC Server Manager\neula=true\n`,
            'utf-8'
          )
        }
      }

      const jvmArgs: string[] = [
        `-Xms${instance.minMemoryMb}M`,
        `-Xmx${instance.maxMemoryMb}M`,
        '-Dfile.encoding=UTF-8',
        '-Dstdout.encoding=UTF-8',
        '-Dstderr.encoding=UTF-8'
      ]

      if (instance.useAikarFlags) {
        jvmArgs.push(...buildAikarFlags(instance.maxMemoryMb))
      }

      if (instance.customJvmArgs.length > 0) {
        jvmArgs.push(...instance.customJvmArgs.filter((arg) => arg.trim().length > 0))
      }

      if (isArgsMode && instance.argsFile) {
        jvmArgs.push(`@${instance.argsFile}`, 'nogui')
      } else {
        jvmArgs.push('-jar', instance.jarFile, 'nogui')
      }

      spawnBinary = instance.javaPath
      spawnArgs = jvmArgs
    }

    this.appendLog(
      instance.id,
      'system',
      `[系統] 正在啟動伺服器：${spawnBinary}${spawnArgs.length > 0 ? ` ${spawnArgs.join(' ')}` : ''}`
    )

    const child = spawn(spawnBinary, spawnArgs, {
      cwd: instance.directory,
      windowsHide: true,
      stdio: 'pipe',
      env:
        process.platform !== 'win32' && isExecutableMode
          ? { ...process.env, LD_LIBRARY_PATH: instance.directory }
          : process.env
    })

    const managedItem: ManagedProcess = {
      instanceId: instance.id,
      process: child,
      status: 'starting',
      stopRequested: false,
      startedAt: Date.now(),
      onlinePlayers: new Set<string>()
    }

    this.managed.set(instance.id, managedItem)
    this.updateStatus(instance.id, 'starting', { pid: child.pid })

    let stdoutRemainder = ''
    let stderrRemainder = ''

    const handleLine = (stream: 'stdout' | 'stderr', line: string): void => {
      const cleaned = line.replace(/\r$/, '')
      if (!cleaned) return
      this.appendLog(instance.id, stream, cleaned)

      if (
        managedItem.status === 'starting' &&
        (/Done\s*\([\d.,]+s\)!/i.test(cleaned) || /Server started\./i.test(cleaned))
      ) {
        this.updateStatus(instance.id, 'running')
        this.appendLog(instance.id, 'system', '[系統] 伺服器已啟動完成，可開始連線！')
      }

      const playerEvt = parsePlayerConnectionEvent(cleaned)
      if (playerEvt) {
        if (playerEvt.type === 'join') managedItem.onlinePlayers.add(playerEvt.name)
        else managedItem.onlinePlayers.delete(playerEvt.name)
      }
    }

    child.stdout.on('data', (chunk: Buffer) => {
      const text = stdoutRemainder + chunk.toString('utf-8')
      const lines = text.split('\n')
      stdoutRemainder = lines.pop() ?? ''
      for (const line of lines) {
        handleLine('stdout', line)
      }
    })

    child.stderr.on('data', (chunk: Buffer) => {
      const text = stderrRemainder + chunk.toString('utf-8')
      const lines = text.split('\n')
      stderrRemainder = lines.pop() ?? ''
      for (const line of lines) {
        handleLine('stderr', line)
      }
    })

    child.on('error', (err) => {
      this.appendLog(instance.id, 'system', `[系統錯誤] 無法啟動進程：${err.message}`)
      this.managed.delete(instance.id)
      this.updateStatus(instance.id, 'crashed', { error: err.message })
    })

    child.on('close', (code) => {
      if (stdoutRemainder) handleLine('stdout', stdoutRemainder)
      if (stderrRemainder) handleLine('stderr', stderrRemainder)

      const wasRequested = managedItem.stopRequested
      this.managed.delete(instance.id)

      if (wasRequested || code === 0) {
        this.appendLog(instance.id, 'system', `[系統] 伺服器已正常停止（結束碼：${code ?? 0}）`)
        this.updateStatus(instance.id, 'stopped', { exitCode: code })
      } else {
        this.appendLog(instance.id, 'system', `[系統警告] 伺服器異常結束（結束碼：${code ?? -1}）`)
        this.updateStatus(instance.id, 'crashed', { exitCode: code })
      }
    })
  }

  sendCommand(instanceId: string, command: string): void {
    const item = this.managed.get(instanceId)
    if (!item || !item.process.stdin.writable) {
      throw new Error('伺服器目前未運行，無法送出指令')
    }
    const cleanCmd = command.replace(/[\r\n]+/g, ' ').trim()
    if (!cleanCmd) return
    item.process.stdin.write(`${cleanCmd}\n`, 'utf-8')
    this.appendLog(instanceId, 'system', `> ${cleanCmd}`)
  }

  async stop(instanceId: string, timeoutMs = 25000): Promise<void> {
    const item = this.managed.get(instanceId)
    if (!item) return

    item.stopRequested = true
    this.updateStatus(instanceId, 'stopping')
    this.appendLog(instanceId, 'system', '[系統] 正在發送 stop 指令以安全存檔並關機...')

    return new Promise((resolve) => {
      let settled = false
      const timer = setTimeout(() => {
        if (settled) return
        settled = true
        this.appendLog(instanceId, 'system', '[系統警告] 優雅關機逾時，若伺服器無回應請使用「強制終止」。')
        resolve()
      }, timeoutMs)

      item.process.once('close', () => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        resolve()
      })

      try {
        if (item.process.stdin.writable) {
          item.process.stdin.write('stop\n', 'utf-8')
        }
      } catch {
        // ignore write errors
      }
    })
  }

  async kill(instanceId: string): Promise<void> {
    const item = this.managed.get(instanceId)
    if (!item) return

    item.stopRequested = true
    this.appendLog(instanceId, 'system', '[系統] 正在強制終止伺服器進程...')

    const pid = item.process.pid
    if (process.platform === 'win32' && pid) {
      await new Promise<void>((resolve) => {
        execFile('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true }, () => {
          resolve()
        })
      })
    } else {
      item.process.kill('SIGKILL')
    }
  }

  async stopAllGracefully(timeoutMs = 20000): Promise<void> {
    const runningIds = this.getRunningInstanceIds()
    if (runningIds.length === 0) return

    await Promise.all(runningIds.map((id) => this.stop(id, timeoutMs)))
    // 若仍有殘留，確保清理
    const remaining = this.getRunningInstanceIds()
    await Promise.all(remaining.map((id) => this.kill(id)))
  }

  /**
   * 監聽下一行符合正規表達式的輸出，用於熱備份等待 save-all 完成
   */
  waitForLogMatch(instanceId: string, pattern: RegExp, timeoutMs = 15000): Promise<boolean> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.off('log', onLog)
        resolve(false)
      }, timeoutMs)

      const onLog = (entry: ConsoleLogEntry): void => {
        if (entry.instanceId === instanceId && pattern.test(entry.text)) {
          clearTimeout(timer)
          this.off('log', onLog)
          resolve(true)
        }
      }

      this.on('log', onLog)
    })
  }
}
