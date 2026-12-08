import os from 'os'
import type { NetworkAddressInfo } from '@shared/types'

const PUBLIC_IP_CACHE_TTL_MS = 5 * 60 * 1000
const VIRTUAL_IFACE_PATTERN = /(vethernet|wsl|virtualbox|vmware|hyper-v|docker|loopback|tailscale|zerotier|radmin|hamachi|vbox)/i

let cachedPublicIp: { value: string | null; fetchedAt: number } | null = null

function isPrivateLanIpv4(addr: string): boolean {
  if (addr.startsWith('192.168.')) return true
  if (addr.startsWith('10.')) return true
  const m = addr.match(/^172\.(\d+)\./)
  if (m) {
    const second = Number(m[1])
    return second >= 16 && second <= 31
  }
  return false
}

export function getLocalLanAddresses(): { name: string; address: string }[] {
  const interfaces = os.networkInterfaces()
  const results: { name: string; address: string; priority: number }[] = []

  for (const [name, entries] of Object.entries(interfaces)) {
    if (!entries) continue
    for (const info of entries) {
      if (info.family !== 'IPv4' || info.internal) continue
      if (info.address.startsWith('169.254.')) continue // APIPA link-local

      const isVirtual = VIRTUAL_IFACE_PATTERN.test(name)
      const isPrivate = isPrivateLanIpv4(info.address)
      let priority = 3
      if (!isVirtual && isPrivate) priority = 0
      else if (!isVirtual) priority = 1
      else if (isPrivate) priority = 2

      results.push({ name, address: info.address, priority })
    }
  }

  return results
    .sort((a, b) => a.priority - b.priority || a.name.localeCompare(b.name))
    .map(({ name, address }) => ({ name, address }))
}

async function fetchPublicIpEndpoint(url: string, timeoutMs = 3500): Promise<string | null> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': 'mc-server-manager/0.1.1' }
    })
    if (!res.ok) return null
    const text = (await res.text()).trim()
    // 簡易 IPv4 / IPv6 格式驗證
    if (/^(?:\d{1,3}\.){3}\d{1,3}$/.test(text) || /^[0-9a-f:]+$/i.test(text)) {
      return text
    }
    return null
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

export async function getNetworkAddressInfo(forceRefresh = false): Promise<NetworkAddressInfo> {
  const lanAddresses = getLocalLanAddresses()
  const now = Date.now()

  if (!forceRefresh && cachedPublicIp && now - cachedPublicIp.fetchedAt < PUBLIC_IP_CACHE_TTL_MS) {
    return {
      lanAddresses,
      publicIp: cachedPublicIp.value,
      fetchedAt: cachedPublicIp.fetchedAt
    }
  }

  let publicIp = await fetchPublicIpEndpoint('https://api.ipify.org')
  if (!publicIp) {
    publicIp = await fetchPublicIpEndpoint('https://ipv4.icanhazip.com')
  }

  cachedPublicIp = { value: publicIp, fetchedAt: now }
  return {
    lanAddresses,
    publicIp,
    fetchedAt: now
  }
}
