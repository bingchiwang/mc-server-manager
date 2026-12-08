import { useEffect, useState } from 'react'
import {
  Folder,
  FileText,
  ChevronRight,
  FolderPlus,
  Save,
  Trash2,
  Pencil,
  RefreshCw,
  FolderOpen,
  X
} from 'lucide-react'
import type { FileEntry, ServerInstance } from '@shared/types'
import { useAppStore } from '../store/useAppStore'

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

export function FilesTab({ instance }: { instance: ServerInstance }) {
  const { notify } = useAppStore()
  const [currentDir, setCurrentDir] = useState('')
  const [entries, setEntries] = useState<FileEntry[]>([])
  const [loading, setLoading] = useState(true)

  const [editingPath, setEditingPath] = useState<string | null>(null)
  const [editorContent, setEditorContent] = useState('')
  const [editorDirty, setEditorDirty] = useState(false)
  const [saving, setSaving] = useState(false)

  const loadDir = async (relDir = currentDir) => {
    setLoading(true)
    try {
      const list = await window.mcApi.files.list(instance.id, relDir)
      setEntries(list)
    } catch (err) {
      notify('error', err instanceof Error ? err.message : String(err))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    setCurrentDir('')
    setEditingPath(null)
    setEditorDirty(false)
    void loadDir('')
  }, [instance.id])

  const openEntry = async (entry: FileEntry) => {
    if (entry.isDirectory) {
      setCurrentDir(entry.relativePath)
      void loadDir(entry.relativePath)
      return
    }

    if (editorDirty && !window.confirm('目前編輯中的檔案尚未儲存，確定要切換開啟其他檔案嗎？')) {
      return
    }

    try {
      const res = await window.mcApi.files.readText(instance.id, entry.relativePath)
      setEditingPath(entry.relativePath)
      setEditorContent(res.content)
      setEditorDirty(false)
    } catch (err) {
      notify('error', err instanceof Error ? err.message : String(err))
    }
  }

  const handleSaveEditor = async () => {
    if (!editingPath) return
    setSaving(true)
    try {
      await window.mcApi.files.writeText(instance.id, editingPath, editorContent)
      setEditorDirty(false)
      notify('success', `已儲存 ${editingPath}`)
      void loadDir(currentDir)
    } catch (err) {
      notify('error', err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  const handleCreateFolder = async () => {
    const name = window.prompt('請輸入新資料夾名稱：')
    if (!name?.trim()) return
    const target = currentDir ? `${currentDir}/${name.trim()}` : name.trim()
    try {
      await window.mcApi.files.mkdir(instance.id, target)
      void loadDir(currentDir)
      notify('success', `已建立資料夾：${name.trim()}`)
    } catch (err) {
      notify('error', err instanceof Error ? err.message : String(err))
    }
  }

  const handleRename = async (entry: FileEntry) => {
    const nextName = window.prompt('請輸入新名稱：', entry.name)
    if (!nextName?.trim() || nextName.trim() === entry.name) return
    try {
      await window.mcApi.files.rename(instance.id, entry.relativePath, nextName.trim())
      if (editingPath === entry.relativePath) {
        setEditingPath(null)
        setEditorDirty(false)
      }
      void loadDir(currentDir)
      notify('success', `已重新命名為 ${nextName.trim()}`)
    } catch (err) {
      notify('error', err instanceof Error ? err.message : String(err))
    }
  }

  const handleDelete = async (entry: FileEntry) => {
    if (!window.confirm(`確定要刪除「${entry.name}」嗎？此操作無法復原。`)) return
    try {
      await window.mcApi.files.delete(instance.id, entry.relativePath)
      if (editingPath === entry.relativePath) {
        setEditingPath(null)
        setEditorDirty(false)
      }
      void loadDir(currentDir)
      notify('info', `已刪除 ${entry.name}`)
    } catch (err) {
      notify('error', err instanceof Error ? err.message : String(err))
    }
  }

  const breadcrumbs = currentDir ? currentDir.split('/') : []

  return (
    <div className="grid h-[calc(100vh-12rem)] grid-cols-1 gap-4 lg:grid-cols-12">
      {/* File browser pane */}
      <div
        className={`flex flex-col overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900/70 ${
          editingPath ? 'lg:col-span-5' : 'lg:col-span-12'
        }`}
      >
        {/* Toolbar & Breadcrumbs */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 px-3.5 py-2.5">
          <div className="flex min-w-0 flex-wrap items-center gap-1 text-xs">
            <button
              onClick={() => {
                setCurrentDir('')
                void loadDir('')
              }}
              className="cursor-pointer rounded px-1.5 py-0.5 font-semibold text-emerald-400 hover:bg-zinc-800"
            >
              根目錄
            </button>
            {breadcrumbs.map((seg, idx) => {
              const pathUpTo = breadcrumbs.slice(0, idx + 1).join('/')
              return (
                <span key={pathUpTo} className="flex items-center gap-1">
                  <ChevronRight className="h-3.5 w-3.5 text-zinc-600" />
                  <button
                    onClick={() => {
                      setCurrentDir(pathUpTo)
                      void loadDir(pathUpTo)
                    }}
                    className="cursor-pointer rounded px-1.5 py-0.5 text-zinc-300 hover:bg-zinc-800"
                  >
                    {seg}
                  </button>
                </span>
              )
            })}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              onClick={() => void handleCreateFolder()}
              title="新增資料夾"
              className="cursor-pointer rounded-lg border border-zinc-700 bg-zinc-800 p-1.5 text-zinc-300 hover:bg-zinc-700"
            >
              <FolderPlus className="h-3.5 w-3.5" />
            </button>
            <button
              onClick={() => void window.mcApi.system.openFolder(instance.directory)}
              title="在檔案總管開啟"
              className="cursor-pointer rounded-lg border border-zinc-700 bg-zinc-800 p-1.5 text-zinc-300 hover:bg-zinc-700"
            >
              <FolderOpen className="h-3.5 w-3.5" />
            </button>
            <button
              onClick={() => void loadDir(currentDir)}
              title="重新整理"
              className="cursor-pointer rounded-lg border border-zinc-700 bg-zinc-800 p-1.5 text-zinc-300 hover:bg-zinc-700"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Entries list */}
        <div className="flex-1 overflow-y-auto divide-y divide-zinc-800/60">
          {currentDir && (
            <button
              onClick={() => {
                const parent = breadcrumbs.slice(0, -1).join('/')
                setCurrentDir(parent)
                void loadDir(parent)
              }}
              className="flex w-full cursor-pointer items-center gap-2.5 px-4 py-2.5 text-left text-xs text-zinc-400 hover:bg-zinc-800/60"
            >
              <Folder className="h-4 w-4 text-zinc-500" />
              <span>..（返回上一層）</span>
            </button>
          )}

          {loading ? (
            <div className="py-10 text-center text-xs text-zinc-500">載入目錄中...</div>
          ) : entries.length === 0 ? (
            <div className="py-10 text-center text-xs text-zinc-500">此資料夾目前為空</div>
          ) : (
            entries.map((entry) => {
              const isSelected = editingPath === entry.relativePath
              return (
                <div
                  key={entry.relativePath}
                  className={`group flex items-center justify-between gap-2 px-4 py-2.5 text-xs transition ${
                    isSelected ? 'bg-emerald-500/10' : 'hover:bg-zinc-800/50'
                  }`}
                >
                  <button
                    onClick={() => void openEntry(entry)}
                    className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left"
                  >
                    {entry.isDirectory ? (
                      <Folder className="h-4 w-4 shrink-0 text-amber-400" />
                    ) : (
                      <FileText className="h-4 w-4 shrink-0 text-zinc-400" />
                    )}
                    <span className="truncate font-medium text-zinc-200">{entry.name}</span>
                  </button>

                  <div className="flex shrink-0 items-center gap-3">
                    {!entry.isDirectory && (
                      <span className="font-mono text-[11px] text-zinc-500">{formatSize(entry.sizeBytes)}</span>
                    )}
                    <div className="flex items-center gap-1 opacity-0 transition group-hover:opacity-100">
                      <button
                        onClick={() => void handleRename(entry)}
                        title="重新命名"
                        className="cursor-pointer rounded p-1 text-zinc-400 hover:bg-zinc-700 hover:text-zinc-200"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        onClick={() => void handleDelete(entry)}
                        title="刪除"
                        className="cursor-pointer rounded p-1 text-zinc-400 hover:bg-rose-500/20 hover:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              )
            })
          )}
        </div>
      </div>

      {/* Text editor pane */}
      {editingPath && (
        <div className="flex flex-col overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950 lg:col-span-7">
          <div className="flex items-center justify-between gap-2 border-b border-zinc-800 bg-zinc-900/80 px-4 py-2.5">
            <div className="flex min-w-0 items-center gap-2">
              <FileText className="h-4 w-4 shrink-0 text-emerald-400" />
              <span className="truncate font-mono text-xs font-semibold text-zinc-200">{editingPath}</span>
              {editorDirty && (
                <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] text-amber-300">未儲存</span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                disabled={!editorDirty || saving}
                onClick={() => void handleSaveEditor()}
                className="flex cursor-pointer items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-40"
              >
                <Save className="h-3.5 w-3.5" />
                {saving ? '儲存中...' : '儲存 (Ctrl+S)'}
              </button>
              <button
                onClick={() => {
                  if (editorDirty && !window.confirm('檔案尚未儲存，確定關閉編輯器嗎？')) return
                  setEditingPath(null)
                  setEditorDirty(false)
                }}
                className="cursor-pointer rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <textarea
            value={editorContent}
            onChange={(e) => {
              setEditorContent(e.target.value)
              setEditorDirty(true)
            }}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
                e.preventDefault()
                if (editorDirty) void handleSaveEditor()
              }
            }}
            spellCheck={false}
            className="flex-1 resize-none bg-zinc-950 p-4 font-mono text-xs leading-relaxed text-zinc-200 outline-none"
          />
        </div>
      )}
    </div>
  )
}
