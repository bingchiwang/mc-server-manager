import { useEffect, useMemo, useState } from 'react'
import { Save, Search, RefreshCw, Info } from 'lucide-react'
import { BEDROCK_PROPERTY_SCHEMAS, SERVER_PROPERTY_SCHEMAS } from '@shared/constants'
import type { ServerInstance, ServerPropertySchema } from '@shared/types'
import { useAppStore } from '../store/useAppStore'

const CATEGORY_LABELS: Record<ServerPropertySchema['category'], string> = {
  basic: '基本設定',
  gameplay: '遊玩規則',
  world: '世界與效能',
  network: '網路與連線'
}

export function PropertiesTab({ instance }: { instance: ServerInstance }) {
  const { refreshInstances, notify } = useAppStore()
  const [exists, setExists] = useState(true)
  const [values, setValues] = useState<Record<string, string>>({})
  const [dirty, setDirty] = useState(false)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState<'all' | ServerPropertySchema['category']>('all')

  const loadProperties = async () => {
    setLoading(true)
    try {
      const res = await window.mcApi.properties.read(instance.id)
      setExists(res.exists)
      setValues(res.values)
      setDirty(false)
    } catch (err) {
      notify('error', err instanceof Error ? err.message : String(err))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadProperties()
  }, [instance.id])

  const activeSchemas = useMemo(
    () => (instance.coreType === 'bedrock' ? BEDROCK_PROPERTY_SCHEMAS : SERVER_PROPERTY_SCHEMAS),
    [instance.coreType]
  )

  const schemaKeySet = useMemo(() => new Set(activeSchemas.map((s) => s.key)), [activeSchemas])

  const filteredSchemas = useMemo(() => {
    const q = search.trim().toLowerCase()
    return activeSchemas.filter((item) => {
      if (category !== 'all' && item.category !== category) return false
      if (!q) return true
      return (
        item.key.toLowerCase().includes(q) ||
        item.label.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q)
      )
    })
  }, [activeSchemas, category, search])

  const extraEntries = useMemo(() => {
    const q = search.trim().toLowerCase()
    return Object.entries(values)
      .filter(([k]) => !schemaKeySet.has(k))
      .filter(([k, v]) => !q || k.toLowerCase().includes(q) || v.toLowerCase().includes(q))
      .sort(([a], [b]) => a.localeCompare(b))
  }, [values, schemaKeySet, search])

  const updateValue = (key: string, nextVal: string) => {
    setValues((prev) => ({ ...prev, [key]: nextVal }))
    setDirty(true)
  }

  const handleSave = async () => {
    setSaving(true)
    try {
      const saved = await window.mcApi.properties.write(instance.id, values)
      setValues(saved)
      setExists(true)
      setDirty(false)
      await refreshInstances()
      notify('success', 'server.properties 已儲存（部分設定需重啟伺服器生效）')
    } catch (err) {
      notify('error', err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return <div className="py-12 text-center text-sm text-zinc-500">正在讀取 server.properties...</div>
  }

  return (
    <div className="space-y-4">
      {!exists && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs text-amber-200">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <span>
            此實例尚未產生 <code>server.properties</code>（通常於首次開服後自動建立）。你可以現在預先配置並儲存，開服時即會直接套用。
          </span>
        </div>
      )}

      {/* Filter & Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-900/70 p-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            onClick={() => setCategory('all')}
            className={`cursor-pointer rounded-lg px-3 py-1.5 text-xs font-medium transition ${
              category === 'all' ? 'bg-emerald-600 text-white' : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
            }`}
          >
            全部
          </button>
          {(Object.keys(CATEGORY_LABELS) as ServerPropertySchema['category'][]).map((cat) => (
            <button
              key={cat}
              onClick={() => setCategory(cat)}
              className={`cursor-pointer rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                category === cat ? 'bg-emerald-600 text-white' : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
              }`}
            >
              {CATEGORY_LABELS[cat]}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="搜尋設定項目..."
              className="w-48 rounded-lg border border-zinc-700 bg-zinc-950 py-1.5 pr-3 pl-8 text-xs text-zinc-200 outline-none focus:border-emerald-500"
            />
          </div>

          <button
            onClick={() => void loadProperties()}
            title="重新讀取檔案"
            className="cursor-pointer rounded-lg border border-zinc-700 bg-zinc-800 p-2 text-zinc-300 hover:bg-zinc-700"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>

          <button
            onClick={() => void handleSave()}
            disabled={saving || !dirty}
            className="flex cursor-pointer items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? '儲存中...' : '儲存設定'}
          </button>
        </div>
      </div>

      {/* Known schema grid */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {filteredSchemas.map((schema) => {
          const val = values[schema.key] ?? schema.defaultValue
          return (
            <div
              key={schema.key}
              className="flex flex-col justify-between rounded-xl border border-zinc-800 bg-zinc-900/70 p-4"
            >
              <div className="mb-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-zinc-100">{schema.label}</span>
                  <code className="rounded bg-zinc-950 px-1.5 py-0.5 text-[10px] text-zinc-400">
                    {schema.key}
                  </code>
                </div>
                <p className="mt-1 text-xs text-zinc-400">{schema.description}</p>
              </div>

              {schema.type === 'boolean' ? (
                <label className="inline-flex cursor-pointer items-center gap-2.5">
                  <input
                    type="checkbox"
                    checked={val === 'true'}
                    onChange={(e) => updateValue(schema.key, e.target.checked ? 'true' : 'false')}
                    className="h-4 w-4 rounded accent-emerald-500"
                  />
                  <span className="text-xs font-medium text-zinc-200">
                    {val === 'true' ? '已啟用 (true)' : '已停用 (false)'}
                  </span>
                </label>
              ) : schema.type === 'select' && schema.options ? (
                <select
                  value={val}
                  onChange={(e) => updateValue(schema.key, e.target.value)}
                  className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 outline-none focus:border-emerald-500"
                >
                  {schema.options.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type={schema.type === 'number' ? 'number' : 'text'}
                  value={val}
                  onChange={(e) => updateValue(schema.key, e.target.value)}
                  className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 outline-none focus:border-emerald-500"
                />
              )}
            </div>
          )
        })}
      </div>

      {/* Extra raw keys preserved from existing file */}
      {category === 'all' && extraEntries.length > 0 && (
        <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-4">
          <h3 className="mb-3 text-xs font-semibold tracking-wider text-zinc-400 uppercase">
            其他進階屬性（保留自既有檔案）
          </h3>
          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
            {extraEntries.map(([k, v]) => (
              <div key={k} className="flex items-center gap-2 rounded-lg border border-zinc-800/80 bg-zinc-950/60 px-3 py-2">
                <code className="w-44 shrink-0 truncate text-xs text-zinc-400" title={k}>
                  {k}
                </code>
                <input
                  type="text"
                  value={v}
                  onChange={(e) => updateValue(k, e.target.value)}
                  className="min-w-0 flex-1 rounded border border-zinc-800 bg-zinc-900 px-2 py-1 text-xs text-zinc-200 outline-none focus:border-emerald-500"
                />
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
