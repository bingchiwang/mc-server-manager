/**
 * 無損讀寫 Minecraft server.properties
 * 保留既有註解、空白行與未在表單中編輯的欄位順序
 */

export function parseProperties(content: string): Record<string, string> {
  const result: Record<string, string> = {}
  const lines = content.split(/\r?\n/)

  for (const rawLine of lines) {
    const trimmed = rawLine.trim()
    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('!')) {
      continue
    }
    const sepIndex = rawLine.indexOf('=')
    if (sepIndex === -1) continue

    const key = rawLine.slice(0, sepIndex).trim()
    const value = rawLine.slice(sepIndex + 1).trim()
    if (key) {
      result[key] = value
    }
  }

  return result
}

export function serializeProperties(
  originalContent: string,
  updates: Record<string, string>
): string {
  const eol = originalContent.includes('\r\n') ? '\r\n' : '\n'
  const lines = originalContent.length > 0 ? originalContent.split(/\r?\n/) : ['#Minecraft server properties']
  const handledKeys = new Set<string>()

  const updatedLines = lines.map((rawLine) => {
    const trimmed = rawLine.trim()
    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('!')) {
      return rawLine
    }
    const sepIndex = rawLine.indexOf('=')
    if (sepIndex === -1) return rawLine

    const key = rawLine.slice(0, sepIndex).trim()
    if (key in updates) {
      handledKeys.add(key)
      return `${key}=${updates[key]}`
    }
    return rawLine
  })

  for (const [key, value] of Object.entries(updates)) {
    if (!handledKeys.has(key)) {
      updatedLines.push(`${key}=${value}`)
    }
  }

  return updatedLines.join(eol).replace(/(\r?\n)*$/, eol)
}
