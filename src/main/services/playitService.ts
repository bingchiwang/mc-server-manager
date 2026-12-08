import { EventEmitter } from 'events'
import { createWriteStream, promises as fs } from 'fs'
import path from 'path'
import os from 'os'
import { spawn, execFile, type ChildProcessWithoutNullStreams } from 'child_process'
import { pipeline } from 'stream/promises'
import { Readable } from 'stream'
import type { PlayitState, PlayitStatus, PlayitTunnelInfo } from '@shared/types'

const USER_AGENT = 'mc-server-manager/0.1.1 (https://github.com/bingchiwang/mc-server-manager)'
const MAX_PLAYIT_LOGS = 200

// 清除終端機 ANSI 控制碼
function stripAnsi(input: string): string {
  // eslint-disable-next-line no-control-regex
  return input.replace(/\x1b\[[0-9;?]*[a-zA-Z]|\x1b\][^\x07]*\x07|\r/g, '')
}

export interface ParsedPlayitLine {
  claimUrl?: string
  tunnel?: PlayitTunnelInfo
  isRunningHint?: boolean
}

/**
 * 解析 playit-agent stdout 輸出，擷取首次配對連結與分配的外網穿透位址
 */
export function parsePlayitLine(rawLine: string): ParsedPlayitLine {
  const clean = stripAnsi(rawLine).trim()
  if (!clean) return {}

  const result: ParsedPlayitLine = {}

  const claimMatch = clean.match(/https:\/\/playit\.gg\/claim\/[a-zA-Z0-9_-]+/i)
  if (claimMatch) {
    result.claimUrl = claimMatch[0]
  }

  // 匹配常見 playit 網域，例如 xxx.gl.at.ply.gg:12345、xxx.gl.joinmc.link、xxx.ply.gg:12345
  const addrMatch = clean.match(
    /\b([a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:ply\.gg|joinmc\.link|playit\.gg))(?::(\d{2,5}))?\b/i
  )
  if (addrMatch && !clean.includes('playit.gg/claim/') && !clean.includes('playit.gg/account')) {
    const host = addrMatch[1]
    const port = addrMatch[2] ? Number(addrMatch[2]) : undefined
    const address = port ? `${host}:${port}` : host

    const localMatch = clean.match(/(?:=>|->|to)\s*(?:127\.0\.0\.1|localhost|0\.0\.0\.0):(\d{2,5})/i)
    const localPort = localMatch ? Number(localMatch[1]) : undefined

    result.tunnel = {
      address,
      host,
      port,
      localPort,
      rawLine: clean
    }
  }

  if (/tunnel(?:s)?\s+running|agent\s+registered|connected\s+to\s+playit/i.test(clean)) {
    result.isRunningHint = true
  }

  return result
}

export class PlayitService extends EventEmitter {
  private readonly baseDir: string
  private readonly binaryPath: string
  private readonly metaPath: string
  private detectedSecretPath: string | null = null
  private child: ChildProcessWithoutNullStreams | null = null
  private stopRequested = false

  private state: PlayitState = {
    installed: false,
    status: 'stopped',
    tunnels: [],
    logs: []
  }

  constructor(userDataDir: string) {
    super()
    this.baseDir = path.join(userDataDir, 'tools', 'playit')
    const exeName = process.platform === 'win32' ? 'playit.exe' : 'playit'
    this.binaryPath = path.join(this.baseDir, exeName)
    this.metaPath = path.join(this.baseDir, 'version.json')
  }

  async init(): Promise<void> {
    try {
      await fs.access(this.binaryPath)
      this.state.installed = true
      try {
        const metaRaw = await fs.readFile(this.metaPath, 'utf-8')
        const meta = JSON.parse(metaRaw) as { version?: string }
        this.state.version = meta.version
      } catch {
        // ignore missing meta
      }
    } catch {
      this.state.installed = false
    }
  }

  getState(): PlayitState {
    return {
      ...this.state,
      tunnels: [...this.state.tunnels],
      logs: [...this.state.logs]
    }
  }

  private emitState(): void {
    this.emit('state', this.getState())
  }

  private setStatus(status: PlayitStatus, extra?: Partial<PlayitState>): void {
    this.state = {
      ...this.state,
      ...extra,
      status
    }
    this.emitState()
  }

  private pushLog(line: string): void {
    const clean = stripAnsi(line).trim()
    if (!clean) return
    this.state.logs.push(clean)
    if (this.state.logs.length > MAX_PLAYIT_LOGS) {
      this.state.logs.splice(0, this.state.logs.length - MAX_PLAYIT_LOGS)
    }

    const secretMatch = clean.match(/secret_path=(?:Some\("([^"]+)"\)|([^\s]+))/i)
    if (secretMatch) {
      const rawPath = secretMatch[1] ?? secretMatch[2]
      if (rawPath) {
        this.detectedSecretPath = rawPath.replace(/\\\\/g, '\\')
      }
    }

    const parsed = parsePlayitLine(clean)
    let stateChanged = true

    if (parsed.claimUrl) {
      this.state.claimUrl = parsed.claimUrl
      if (this.state.status !== 'running') {
        this.state.status = 'waiting_claim'
      }
    }

    if (parsed.tunnel) {
      const idx = this.state.tunnels.findIndex((t) => t.address === parsed.tunnel!.address)
      if (idx === -1) {
        this.state.tunnels.push(parsed.tunnel)
      } else {
        this.state.tunnels[idx] = {
          ...this.state.tunnels[idx],
          ...parsed.tunnel,
          localPort: parsed.tunnel.localPort ?? this.state.tunnels[idx].localPort
        }
      }
      this.state.claimUrl = undefined
      this.state.status = 'running'
    } else if (parsed.isRunningHint && this.state.status !== 'running') {
      this.state.claimUrl = undefined
      this.state.status = 'running'
    }

    if (stateChanged) {
      this.emitState()
    }
  }

  private pickAssetName(assets: { name: string; browser_download_url: string }[]): {
    name: string
    browser_download_url: string
  } | null {
    const candidates: string[] = []
    if (process.platform === 'win32') {
      if (process.arch === 'ia32') {
        candidates.push('playit-windows-x86-signed.exe', 'playit-windows-x86.exe')
      } else {
        candidates.push('playit-windows-x86_64-signed.exe', 'playit-windows-x86_64.exe')
      }
    } else if (process.platform === 'linux') {
      if (process.arch === 'arm64') {
        candidates.push('playit-cli-linux-aarch64', 'playit-linux-aarch64')
      } else {
        candidates.push('playit-cli-linux-amd64', 'playit-linux-amd64')
      }
    }

    for (const target of candidates) {
      const found = assets.find((a) => a.name === target)
      if (found) return found
    }
    return null
  }

  async ensureInstalled(): Promise<void> {
    try {
      await fs.access(this.binaryPath)
      this.state.installed = true
      return
    } catch {
      // need download
    }

    this.setStatus('downloading', { downloadPercent: 0, error: undefined })
    this.pushLog('[系統] 正在從 GitHub 取得最新 playit-agent 執行檔...')

    try {
      const releaseRes = await fetch('https://api.github.com/repos/playit-cloud/playit-agent/releases/latest', {
        headers: { 'User-Agent': USER_AGENT }
      })
      if (!releaseRes.ok) {
        throw new Error(`無法查詢 playit.gg 最新版本 (HTTP ${releaseRes.status})`)
      }
      const release = (await releaseRes.json()) as {
        tag_name: string
        assets: { name: string; browser_download_url: string }[]
      }

      const asset = this.pickAssetName(release.assets ?? [])
      if (!asset) {
        throw new Error(`找不到適用於目前系統 (${process.platform}/${process.arch}) 的 playit 執行檔`)
      }

      await fs.mkdir(this.baseDir, { recursive: true })
      const tempPath = `${this.binaryPath}.downloading`

      const dlRes = await fetch(asset.browser_download_url, {
        headers: { 'User-Agent': USER_AGENT }
      })
      if (!dlRes.ok || !dlRes.body) {
        throw new Error(`下載 ${asset.name} 失敗 (HTTP ${dlRes.status})`)
      }

      const totalBytes = Number(dlRes.headers.get('content-length') ?? 0)
      let downloaded = 0
      let lastEmit = 0

      const stream = Readable.fromWeb(dlRes.body as unknown as import('stream/web').ReadableStream)
      stream.on('data', (chunk: Buffer) => {
        downloaded += chunk.length
        const now = Date.now()
        if (now - lastEmit >= 120) {
          lastEmit = now
          const pct = totalBytes > 0 ? Math.min(99, Math.round((downloaded / totalBytes) * 100)) : 50
          this.setStatus('downloading', { downloadPercent: pct })
        }
      })

      await pipeline(stream, createWriteStream(tempPath))
      await fs.rename(tempPath, this.binaryPath)
      if (process.platform !== 'win32') {
        await fs.chmod(this.binaryPath, 0o755).catch(() => undefined)
      }

      await fs.writeFile(this.metaPath, JSON.stringify({ version: release.tag_name }, null, 2), 'utf-8')
      this.state.installed = true
      this.state.version = release.tag_name
      this.state.downloadPercent = 100
      this.pushLog(`[系統] 已完成下載 playit-agent ${release.tag_name} (${asset.name})`)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      this.setStatus('error', { error: msg, downloadPercent: undefined })
      throw err
    }
  }

  async start(): Promise<PlayitState> {
    if (this.child && !this.child.killed) {
      return this.getState()
    }

    await this.ensureInstalled()
    await fs.mkdir(this.baseDir, { recursive: true })

    this.stopRequested = false
    this.state.tunnels = []
    this.state.claimUrl = undefined
    this.state.error = undefined
    this.setStatus('starting', { downloadPercent: undefined })
    this.pushLog('[系統] 正在啟動 playit.gg 穿透代理...')

    const child = spawn(this.binaryPath, ['--stdout'], {
      cwd: this.baseDir,
      windowsHide: true,
      stdio: 'pipe'
    })

    this.child = child
    this.state.pid = child.pid
    this.emitState()

    let stdoutRem = ''
    let stderrRem = ''

    const handleChunk = (chunk: Buffer, isErr: boolean): void => {
      const raw = (isErr ? stderrRem : stdoutRem) + chunk.toString('utf-8')
      const lines = raw.split('\n')
      const tail = lines.pop() ?? ''
      if (isErr) stderrRem = tail
      else stdoutRem = tail

      for (const line of lines) {
        this.pushLog(line)
      }
    }

    child.stdout.on('data', (chunk: Buffer) => handleChunk(chunk, false))
    child.stderr.on('data', (chunk: Buffer) => handleChunk(chunk, true))

    child.on('error', (err) => {
      this.child = null
      this.setStatus('error', { error: `無法啟動 playit：${err.message}`, pid: undefined })
    })

    child.on('close', (code) => {
      if (stdoutRem) this.pushLog(stdoutRem)
      if (stderrRem) this.pushLog(stderrRem)

      this.child = null
      const wasRequested = this.stopRequested
      if (wasRequested || code === 0) {
        this.pushLog('[系統] playit.gg 穿透代理已停止。')
        this.setStatus('stopped', { pid: undefined, claimUrl: undefined })
      } else {
        this.setStatus('error', {
          pid: undefined,
          error: `playit.gg 異常停止（結束碼：${code ?? -1}）`
        })
      }
    })

    return this.getState()
  }

  async stop(): Promise<PlayitState> {
    const child = this.child
    if (!child) {
      this.setStatus('stopped', { pid: undefined, claimUrl: undefined })
      return this.getState()
    }

    this.stopRequested = true
    const pid = child.pid

    await new Promise<void>((resolve) => {
      let settled = false
      const done = (): void => {
        if (settled) return
        settled = true
        resolve()
      }
      child.once('close', done)
      setTimeout(done, 4000)

      if (process.platform === 'win32' && pid) {
        execFile('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true }, () => {
          // wait for close event
        })
      } else {
        child.kill('SIGTERM')
      }
    })

    this.child = null
    this.setStatus('stopped', { pid: undefined, claimUrl: undefined, tunnels: [] })
    return this.getState()
  }

  async resetSecret(): Promise<PlayitState> {
    await this.stop()
    const candidates = new Set<string>([
      path.join(this.baseDir, 'playit.toml'),
      ...(this.detectedSecretPath ? [this.detectedSecretPath] : [])
    ])
    if (process.platform === 'win32') {
      const localAppData = process.env['LOCALAPPDATA'] ?? path.join(os.homedir(), 'AppData', 'Local')
      candidates.add(path.join(localAppData, 'playit_gg', 'playit.toml'))
    } else {
      candidates.add(path.join(os.homedir(), '.config', 'playit_gg', 'playit.toml'))
    }

    for (const p of candidates) {
      await fs.rm(p, { force: true }).catch(() => undefined)
    }

    this.state.logs = []
    this.state.tunnels = []
    this.state.claimUrl = undefined
    this.pushLog('[系統] 已清除本機 playit.gg 配對金鑰，下次啟動可重新綁定帳號。')
    this.emitState()
    return this.getState()
  }
}
