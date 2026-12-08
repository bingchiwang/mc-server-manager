import net from 'net'
import dgram from 'dgram'
import os from 'os'
import path from 'path'
import { promises as fs } from 'fs'
import { execFile } from 'child_process'
import { parseProperties } from '@shared/properties'
import type { InstanceMetrics } from '@shared/types'

interface SlpResult {
  playersOnline: number
  playersMax: number
  playerSample: string[]
  latencyMs: number
  motd?: string
  versionName?: string
}

function encodeVarInt(value: number): Buffer {
  const bytes: number[] = []
  let v = value >>> 0
  do {
    let temp = v & 0x7f
    v >>>= 7
    if (v !== 0) temp |= 0x80
    bytes.push(temp)
  } while (v !== 0)
  return Buffer.from(bytes)
}

function decodeVarInt(buffer: Buffer, offset = 0): { value: number; length: number } | null {
  let numRead = 0
  let result = 0
  while (offset + numRead < buffer.length) {
    const read = buffer[offset + numRead]
    const value = read & 0x7f
    result |= value << (7 * numRead)
    numRead++
    if (numRead > 5) return null
    if ((read & 0x80) === 0) {
      return { value: result, length: numRead }
    }
  }
  return null
}

function buildPacket(packetId: number, payload: Buffer): Buffer {
  const idBuf = encodeVarInt(packetId)
  const body = Buffer.concat([idBuf, payload])
  return Buffer.concat([encodeVarInt(body.length), body])
}

function extractMotdText(description: unknown): string | undefined {
  if (typeof description === 'string') return description
  if (description && typeof description === 'object') {
    const obj = description as { text?: string; extra?: unknown[] }
    const parts: string[] = []
    if (typeof obj.text === 'string') parts.push(obj.text)
    if (Array.isArray(obj.extra)) {
      for (const item of obj.extra) {
        const sub = extractMotdText(item)
        if (sub) parts.push(sub)
      }
    }
    return parts.join('').trim() || undefined
  }
  return undefined
}

/**
 * 標準 Minecraft Server List Ping (SLP) 協議查詢
 */
export function pingMinecraftServer(host: string, port: number, timeoutMs = 2000): Promise<SlpResult | null> {
  return new Promise((resolve) => {
    const startAt = Date.now()
    const socket = net.createConnection({ host, port })
    let settled = false
    let received = Buffer.alloc(0)

    const finish = (result: SlpResult | null): void => {
      if (settled) return
      settled = true
      socket.destroy()
      resolve(result)
    }

    socket.setTimeout(timeoutMs)
    socket.on('timeout', () => finish(null))
    socket.on('error', () => finish(null))

    socket.on('connect', () => {
      const hostBuf = Buffer.from(host, 'utf-8')
      const portBuf = Buffer.alloc(2)
      portBuf.writeUInt16BE(port, 0)

      // Handshake packet (ID 0x00, protocol 765, next state = 1 status)
      const handshakePayload = Buffer.concat([
        encodeVarInt(765),
        encodeVarInt(hostBuf.length),
        hostBuf,
        portBuf,
        encodeVarInt(1)
      ])

      const handshakePacket = buildPacket(0x00, handshakePayload)
      const statusRequestPacket = buildPacket(0x00, Buffer.alloc(0))
      socket.write(Buffer.concat([handshakePacket, statusRequestPacket]))
    })

    socket.on('data', (chunk: Buffer) => {
      received = Buffer.concat([received, chunk])
      const packetLen = decodeVarInt(received, 0)
      if (!packetLen) return
      if (received.length < packetLen.length + packetLen.value) return

      const packetBody = received.subarray(packetLen.length, packetLen.length + packetLen.value)
      const packetId = decodeVarInt(packetBody, 0)
      if (!packetId || packetId.value !== 0) {
        finish(null)
        return
      }

      const jsonLen = decodeVarInt(packetBody, packetId.length)
      if (!jsonLen) {
        finish(null)
        return
      }

      const jsonStart = packetId.length + jsonLen.length
      const jsonStr = packetBody.subarray(jsonStart, jsonStart + jsonLen.value).toString('utf-8')
      try {
        const parsed = JSON.parse(jsonStr) as {
          version?: { name?: string }
          players?: { online?: number; max?: number; sample?: { name: string }[] }
          description?: unknown
        }
        finish({
          playersOnline: parsed.players?.online ?? 0,
          playersMax: parsed.players?.max ?? 0,
          playerSample: (parsed.players?.sample ?? []).map((p) => p.name),
          latencyMs: Date.now() - startAt,
          motd: extractMotdText(parsed.description),
          versionName: parsed.version?.name
        })
      } catch {
        finish(null)
      }
    })
  })
}

const RAKNET_MAGIC = Buffer.from('00ffff00fefefefefdfdfdfd12345678', 'hex')

/**
 * 標準基岩版 RakNet Unconnected Ping (UDP) 狀態查詢
 */
export function pingBedrockServer(host: string, port: number, timeoutMs = 2000): Promise<SlpResult | null> {
  return new Promise((resolve) => {
    const startAt = Date.now()
    const socket = dgram.createSocket('udp4')
    let settled = false

    const finish = (result: SlpResult | null): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      try {
        socket.close()
      } catch {
        // ignore close error
      }
      resolve(result)
    }

    const timer = setTimeout(() => finish(null), timeoutMs)
    socket.on('error', () => finish(null))

    socket.on('message', (msg: Buffer) => {
      // Unconnected Pong (0x1c): 1B id + 8B time + 8B serverGuid + 16B magic + 2B strLen + UTF-8 payload
      if (msg.length < 35 || msg[0] !== 0x1c) return
      const strLen = msg.readUInt16BE(33)
      const payload = msg.subarray(35, 35 + strLen).toString('utf-8')
      const parts = payload.split(';')
      if (parts.length < 6 || parts[0] !== 'MCPE') {
        finish(null)
        return
      }
      finish({
        motd: parts[1] || undefined,
        versionName: parts[3] || undefined,
        playersOnline: Number(parts[4]) || 0,
        playersMax: Number(parts[5]) || 0,
        playerSample: [],
        latencyMs: Date.now() - startAt
      })
    })

    const pingBuf = Buffer.alloc(33)
    pingBuf[0] = 0x01 // Unconnected Ping
    pingBuf.writeBigInt64BE(BigInt(Date.now()), 1)
    RAKNET_MAGIC.copy(pingBuf, 9)
    pingBuf.writeBigInt64BE(BigInt(123456789), 25)

    socket.send(pingBuf, port, host, (err) => {
      if (err) finish(null)
    })
  })
}

/**
 * 探測 TCP 連接埠回應延遲（用於支援基岩版 1.26+ 預設 transport=nethernet 的 TCP 19132 信令埠）
 */
export function probeTcpLatency(host: string, port: number, timeoutMs = 1500): Promise<number | null> {
  return new Promise((resolve) => {
    const startAt = Date.now()
    const socket = net.createConnection({ host, port })
    let settled = false

    const finish = (ms: number | null): void => {
      if (settled) return
      settled = true
      socket.destroy()
      resolve(ms)
    }

    socket.setTimeout(timeoutMs)
    socket.on('timeout', () => finish(null))
    socket.on('error', () => finish(null))
    socket.on('connect', () => finish(Date.now() - startAt))
  })
}

interface CpuSample {
  cpuSeconds: number
  timestamp: number
}

export class StatusMonitor {
  private readonly prevCpuSamples = new Map<number, CpuSample>()

  private async queryProcessStats(pid: number): Promise<{ cpuPercent: number; memoryMb: number }> {
    if (process.platform === 'win32') {
      return new Promise((resolve) => {
        const psScript = `$p = Get-Process -Id ${pid} -ErrorAction SilentlyContinue; if ($p) { Write-Output "$($p.WorkingSet64),$($p.CPU)" }`
        execFile(
          'powershell.exe',
          ['-NoProfile', '-NonInteractive', '-Command', psScript],
          { timeout: 2500, windowsHide: true },
          (err, stdout) => {
            if (err || !stdout.trim()) {
              resolve({ cpuPercent: 0, memoryMb: 0 })
              return
            }
            const [memStr, cpuStr] = stdout.trim().split(',')
            const memoryMb = Math.round((Number(memStr) || 0) / (1024 * 1024))
            const cpuSeconds = Number(cpuStr) || 0
            const now = Date.now()

            let cpuPercent = 0
            const prev = this.prevCpuSamples.get(pid)
            if (prev && now > prev.timestamp) {
              const deltaCpu = Math.max(0, cpuSeconds - prev.cpuSeconds)
              const deltaWall = (now - prev.timestamp) / 1000
              const cores = Math.max(1, os.cpus().length)
              cpuPercent = Math.min(100, Math.round((deltaCpu / (deltaWall * cores)) * 1000) / 10)
            }
            this.prevCpuSamples.set(pid, { cpuSeconds, timestamp: now })
            resolve({ cpuPercent, memoryMb })
          }
        )
      })
    }

    return new Promise((resolve) => {
      execFile('ps', ['-p', String(pid), '-o', '%cpu=,rss='], { timeout: 2000 }, (err, stdout) => {
        if (err || !stdout.trim()) {
          resolve({ cpuPercent: 0, memoryMb: 0 })
          return
        }
        const parts = stdout.trim().split(/\s+/)
        const cpuPercent = Math.round((Number(parts[0]) || 0) * 10) / 10
        const memoryMb = Math.round((Number(parts[1]) || 0) / 1024)
        resolve({ cpuPercent, memoryMb })
      })
    })
  }

  async collectMetrics(
    instanceId: string,
    pid: number | undefined,
    port: number,
    options: { isBedrock?: boolean; directory?: string; trackedPlayers?: string[] } = {}
  ): Promise<InstanceMetrics> {
    const { isBedrock = false, directory, trackedPlayers = [] } = options

    const queryStatus = async (): Promise<SlpResult | null> => {
      if (!isBedrock) {
        return pingMinecraftServer('127.0.0.1', port)
      }

      // 優先走標準 RakNet UDP Ping；若為 1.26+ transport=nethernet 則自動退回 TCP 埠探測 + 讀取 max-players
      const raknet = await pingBedrockServer('127.0.0.1', port)
      if (raknet) {
        return {
          ...raknet,
          playerSample: raknet.playerSample.length > 0 ? raknet.playerSample : trackedPlayers
        }
      }

      const tcpLatency = await probeTcpLatency('127.0.0.1', port)
      if (tcpLatency === null) return null

      let playersMax = 10
      let motd: string | undefined
      if (directory) {
        try {
          const raw = await fs.readFile(path.join(directory, 'server.properties'), 'utf-8')
          const props = parseProperties(raw)
          if (props['max-players']) playersMax = Number(props['max-players']) || 10
          if (props['server-name']) motd = props['server-name']
        } catch {
          // ignore
        }
      }

      return {
        playersOnline: trackedPlayers.length,
        playersMax,
        playerSample: trackedPlayers,
        latencyMs: tcpLatency,
        motd
      }
    }

    const [procStats, slp] = await Promise.all([
      pid ? this.queryProcessStats(pid) : Promise.resolve({ cpuPercent: 0, memoryMb: 0 }),
      queryStatus()
    ])

    const resolvedPlayers = slp?.playerSample?.length ? slp.playerSample : trackedPlayers

    return {
      instanceId,
      timestamp: Date.now(),
      cpuPercent: procStats.cpuPercent,
      memoryMb: procStats.memoryMb,
      playersOnline: slp ? slp.playersOnline : trackedPlayers.length,
      playersMax: slp?.playersMax ?? 0,
      playerSample: resolvedPlayers,
      latencyMs: slp?.latencyMs ?? null,
      motd: slp?.motd,
      versionName: slp?.versionName
    }
  }

  clearPid(pid?: number): void {
    if (pid) this.prevCpuSamples.delete(pid)
  }
}
