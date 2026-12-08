import { useEffect, useMemo, useRef, useState } from 'react'
import Anser from 'anser'
import { Send, Trash2, ArrowDownToLine, Search, Terminal } from 'lucide-react'
import type { ConsoleLogEntry, ServerInstance } from '@shared/types'
import { useAppStore } from '../store/useAppStore'

const JAVA_QUICK_COMMANDS = [
  { label: '立即存檔', cmd: 'save-all' },
  { label: '在線玩家', cmd: 'list' },
  { label: '白名單', cmd: 'whitelist list' },
  { label: '調成白天', cmd: 'time set day' },
  { label: '放晴天氣', cmd: 'weather clear' }
]

const BEDROCK_QUICK_COMMANDS = [
  { label: '在線玩家', cmd: 'list' },
  { label: '白名單', cmd: 'allowlist list' },
  { label: '重載白名單', cmd: 'allowlist reload' },
  { label: '調成白天', cmd: 'time set day' },
  { label: '放晴天氣', cmd: 'weather clear' }
]

function AnsiLine({ entry }: { entry: ConsoleLogEntry }) {
  const spans = useMemo(() => Anser.ansiToJson(entry.text, { use_classes: false }), [entry.text])

  const fallbackClass =
    entry.stream === 'system'
      ? 'text-emerald-400'
      : entry.stream === 'stderr'
        ? 'text-rose-400'
        : 'text-zinc-200'

  return (
    <div className={`leading-relaxed break-all whitespace-pre-wrap ${fallbackClass}`}>
      {spans.map((part, idx) => (
        <span
          key={idx}
          style={{
            color: part.fg ? `rgb(${part.fg})` : undefined,
            backgroundColor: part.bg ? `rgb(${part.bg})` : undefined,
            fontWeight: part.decorations.includes('bold') ? 700 : undefined,
            fontStyle: part.decorations.includes('italic') ? 'italic' : undefined,
            textDecoration: part.decorations.includes('underline') ? 'underline' : undefined
          }}
        >
          {part.content}
        </span>
      ))}
    </div>
  )
}

export function ConsoleTab({ instance }: { instance: ServerInstance }) {
  const { logsByInstance, statuses, clearLogs, notify } = useAppStore()
  const logs = logsByInstance[instance.id] ?? []
  const status = statuses[instance.id]?.status ?? 'stopped'
  const isInteractive = status === 'starting' || status === 'running' || status === 'stopping'

  const [command, setCommand] = useState('')
  const [filter, setFilter] = useState('')
  const [autoScroll, setAutoScroll] = useState(true)
  const [history, setHistory] = useState<string[]>([])
  const [historyIdx, setHistoryIdx] = useState(-1)

  const scrollRef = useRef<HTMLDivElement>(null)

  const filteredLogs = useMemo(() => {
    if (!filter.trim()) return logs
    const keyword = filter.trim().toLowerCase()
    return logs.filter((entry) => entry.text.toLowerCase().includes(keyword))
  }, [logs, filter])

  useEffect(() => {
    if (autoScroll && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight
    }
  }, [filteredLogs.length, autoScroll])

  const handleSend = async (rawCmd?: string) => {
    const cmdToSend = (rawCmd ?? command).trim()
    if (!cmdToSend) return
    if (!isInteractive) {
      notify('error', '伺服器未運行，無法執行指令')
      return
    }
    try {
      await window.mcApi.server.sendCommand(instance.id, cmdToSend)
      if (!rawCmd) {
        setHistory((prev) => [cmdToSend, ...prev.slice(0, 49)])
        setHistoryIdx(-1)
        setCommand('')
      }
    } catch (err) {
      notify('error', err instanceof Error ? err.message : String(err))
    }
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      void handleSend()
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      if (history.length === 0) return
      const nextIdx = Math.min(history.length - 1, historyIdx + 1)
      setHistoryIdx(nextIdx)
      setCommand(history[nextIdx])
    } else if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (historyIdx <= 0) {
        setHistoryIdx(-1)
        setCommand('')
      } else {
        const nextIdx = historyIdx - 1
        setHistoryIdx(nextIdx)
        setCommand(history[nextIdx])
      }
    }
  }

  return (
    <div className="flex h-[calc(100vh-12rem)] flex-col overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 bg-zinc-900/80 px-4 py-2.5">
        <div className="flex items-center gap-2">
          <Terminal className="h-4 w-4 text-emerald-400" />
          <span className="text-xs font-semibold text-zinc-200">即時終端機</span>
          <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[11px] text-zinc-400">
            {filteredLogs.length} 行
          </span>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
            <input
              type="text"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="篩選日誌..."
              className="w-44 rounded-lg border border-zinc-700 bg-zinc-950 py-1 pr-2.5 pl-8 text-xs text-zinc-200 outline-none focus:border-emerald-500"
            />
          </div>

          <button
            onClick={() => setAutoScroll((v) => !v)}
            className={`flex cursor-pointer items-center gap-1 rounded-lg border px-2.5 py-1 text-xs transition ${
              autoScroll
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                : 'border-zinc-700 bg-zinc-800 text-zinc-400'
            }`}
          >
            <ArrowDownToLine className="h-3.5 w-3.5" />
            自動捲動
          </button>

          <button
            onClick={() => void clearLogs(instance.id)}
            className="flex cursor-pointer items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-800 px-2.5 py-1 text-xs text-zinc-300 hover:bg-zinc-700"
          >
            <Trash2 className="h-3.5 w-3.5" />
            清除
          </button>
        </div>
      </div>

      {/* Quick command bar */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-zinc-800/70 bg-zinc-900/40 px-4 py-2">
        <span className="mr-1 text-[11px] text-zinc-500">快捷指令：</span>
        {(instance.coreType === 'bedrock' ? BEDROCK_QUICK_COMMANDS : JAVA_QUICK_COMMANDS).map((item) => (
          <button
            key={item.cmd}
            disabled={!isInteractive}
            onClick={() => void handleSend(item.cmd)}
            className="cursor-pointer rounded-md border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-[11px] text-zinc-300 transition hover:border-emerald-500/40 hover:text-emerald-300 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Log viewport */}
      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto px-4 py-3 font-mono text-[12.5px]"
      >
        {filteredLogs.length === 0 ? (
          <div className="flex h-full items-center justify-center text-xs text-zinc-600">
            {logs.length === 0 ? '尚無輸出日誌，點擊右上角「啟動」開啟伺服器。' : '找不到符合關鍵字的日誌。'}
          </div>
        ) : (
          filteredLogs.map((entry) => <AnsiLine key={entry.id} entry={entry} />)
        )}
      </div>

      {/* Command input */}
      <div className="flex items-center gap-2 border-t border-zinc-800 bg-zinc-900/80 px-3 py-2.5">
        <span className="font-mono text-sm font-bold text-emerald-400">&gt;</span>
        <input
          type="text"
          value={command}
          onChange={(e) => setCommand(e.target.value)}
          onKeyDown={handleKeyDown}
          disabled={!isInteractive}
          placeholder={
            isInteractive
              ? '輸入伺服器指令（無需加 /，例如 op PlayerName；上下鍵可切換歷史）'
              : '伺服器啟動後即可輸入指令...'
          }
          className="flex-1 bg-transparent font-mono text-sm text-zinc-100 outline-none placeholder:text-zinc-600 disabled:opacity-50"
        />
        <button
          disabled={!isInteractive || !command.trim()}
          onClick={() => void handleSend()}
          className="flex cursor-pointer items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Send className="h-3.5 w-3.5" />
          送出
        </button>
      </div>
    </div>
  )
}
