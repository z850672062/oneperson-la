import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button, Checkbox, Empty, Input, Popconfirm, Spin } from 'antd'
import {
  CheckCircleFilled,
  CloseOutlined,
  DeleteOutlined,
  EditOutlined,
  FileAddOutlined,
  MinusOutlined,
  PlusOutlined,
  PushpinFilled,
  PushpinOutlined,
} from '@ant-design/icons'
import { toastError, toastSuccess } from '../api/notify'
import { apiErrorMessage } from '../api/client'
import {
  createStickyNote,
  deleteStickyNote,
  listStickyNotes,
  revertStickyNote,
  setStickyNoteDone,
  updateStickyNote,
} from '../api/stickyNotes'
import { tauriInvoke } from '../utils/tauri'
import type { StickyNoteItem } from '../types'

const OPEN_KEY = 'sticky:open'
const PIN_KEY = 'sticky:pinned'

function readPinned(): boolean {
  try {
    return localStorage.getItem(PIN_KEY) !== 'false'
  } catch {
    return true
  }
}

function readOpen(): boolean {
  try {
    return localStorage.getItem(OPEN_KEY) === 'true'
  } catch {
    return false
  }
}

function persistOpen(value: boolean): void {
  try {
    localStorage.setItem(OPEN_KEY, value ? 'true' : 'false')
  } catch {
    /* 隐私模式下忽略 */
  }
}

interface StickyNotesPanelProps {
  /** panel：主应用内右侧滑出面板；window：独立桌面便签窗口 */
  variant?: 'panel' | 'window'
}

export default function StickyNotesPanel({ variant = 'panel' }: StickyNotesPanelProps) {
  const isWindow = variant === 'window'
  const navigate = useNavigate()
  const [open, setOpen] = useState(() => (isWindow ? true : readOpen()))
  const [items, setItems] = useState<StickyNoteItem[]>([])
  const [archived, setArchived] = useState<StickyNoteItem[]>([])
  const [loading, setLoading] = useState(false)
  const [draft, setDraft] = useState('')
  const [saving, setSaving] = useState(false)
  const [showArchived, setShowArchived] = useState(false)
  const [pinned, setPinned] = useState(readPinned)
  const [collapsed, setCollapsed] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editingText, setEditingText] = useState('')

  const reload = useCallback(async () => {
    setLoading(true)
    try {
      const [pending, done] = await Promise.all([listStickyNotes(false), listStickyNotes(true)])
      setItems(pending)
      setArchived(done)
    } catch {
      /* 错误已由拦截器提示 */
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!isWindow) persistOpen(open)
    if (open) void reload()
  }, [open, reload, isWindow])

  useEffect(() => {
    if (!open) return
    // 便签详情页修改状态后，面板同步刷新
    const onChanged = () => void reload()
    window.addEventListener('sticky:changed', onChanged)
    return () => window.removeEventListener('sticky:changed', onChanged)
  }, [open, reload])

  useEffect(() => {
    if (!open || isWindow) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, isWindow])

  useEffect(() => {
    if (!isWindow) return
    void (async () => {
      const actual = await tauriInvoke<boolean>('get_sticky_pinned')
      if (typeof actual === 'boolean') setPinned(actual)
    })()
  }, [isWindow])

  async function togglePinned() {
    const next = !pinned
    setPinned(next)
    try {
      localStorage.setItem(PIN_KEY, next ? 'true' : 'false')
    } catch {
      /* 隐私模式下忽略 */
    }
    await tauriInvoke('set_sticky_pinned', { pinned: next })
  }

  async function toggleCollapsed() {
    const next = !collapsed
    setCollapsed(next)
    await tauriInvoke('set_sticky_collapsed', { collapsed: next })
  }

  function hideWindow() {
    void tauriInvoke('hide_sticky_window')
  }

  async function handleAdd() {
    const content = draft.trim()
    if (!content || saving) return
    setSaving(true)
    try {
      const note = await createStickyNote(content)
      setItems((prev) => [note, ...prev])
      setDraft('')
      window.dispatchEvent(new Event('sticky:changed'))
    } catch (error) {
      toastError(apiErrorMessage(error))
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete(id: string) {
    try {
      await deleteStickyNote(id)
      setItems((prev) => prev.filter((note) => note.id !== id))
      window.dispatchEvent(new Event('sticky:changed'))
    } catch (error) {
      toastError(apiErrorMessage(error))
    }
  }

  function startEdit(note: StickyNoteItem) {
    setEditingId(note.id)
    setEditingText(note.content)
  }

  function cancelEdit() {
    setEditingId(null)
    setEditingText('')
  }

  /** 提交编辑：回车或失焦保存，内容未变化或为空则直接放弃 */
  async function commitEdit() {
    const id = editingId
    if (!id) return
    const target = items.find((note) => note.id === id)
    const content = editingText.trim()
    cancelEdit()
    if (!target || !content || content === target.content) return
    try {
      const updated = await updateStickyNote(id, content)
      setItems((prev) => prev.map((note) => (note.id === id ? updated : note)))
    } catch (error) {
      toastError(apiErrorMessage(error))
    }
  }

  /** 勾选仅切换完成状态，不生成工作记录、不弹窗 */
  async function handleToggleDone(note: StickyNoteItem, done: boolean) {
    const sync = (target: StickyNoteItem) => {
      setItems((prev) => prev.filter((item) => item.id !== target.id))
      setArchived((prev) => prev.filter((item) => item.id !== target.id))
      const insert = (list: StickyNoteItem[]) =>
        [target, ...list].sort(
          (left, right) =>
            new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime(),
        )
      if (target.done) setArchived(insert)
      else setItems(insert)
    }

    // 先本地切换，失败再回滚
    sync({ ...note, done, doneAt: done ? new Date().toISOString() : null })
    try {
      const updated = await setStickyNoteDone(note.id, done)
      sync(updated)
      window.dispatchEvent(new Event('sticky:changed'))
    } catch (error) {
      sync(note)
      toastError(apiErrorMessage(error))
    }
  }

  function goToDetail() {
    setOpen(false)
    navigate('/sticky-notes')
  }

  async function handleRevert(note: StickyNoteItem) {
    try {
      await revertStickyNote(note.id)
      toastSuccess('已撤销归档')
      window.dispatchEvent(new Event('sticky:changed'))
      await reload()
    } catch (error) {
      toastError(apiErrorMessage(error))
    }
  }

  if (!open && !isWindow) {
    return (
      <button
        type="button"
        className="sticky-tab"
        aria-label="打开便签"
        onClick={() => setOpen(true)}
      >
        <PushpinOutlined />
        <span>便签</span>
      </button>
    )
  }

  return (
    <>
      <aside
        className={[
          'sticky-panel',
          isWindow ? 'sticky-panel--window' : '',
          collapsed ? 'sticky-panel--collapsed' : '',
        ]
          .filter(Boolean)
          .join(' ')}
        aria-label="便签"
      >
        {isWindow ? (
          <header className="sticky-head sticky-head--window" data-tauri-drag-region="deep">
            <span className="sticky-title">
              <PushpinOutlined /> 便签
            </span>
            <div className="sticky-win-actions">
              <button
                type="button"
                className={`sticky-icon-btn${pinned ? ' is-on' : ''}`}
                aria-label={pinned ? '取消置顶' : '置顶'}
                title={pinned ? '取消置顶' : '置顶'}
                onClick={() => void togglePinned()}
              >
                {pinned ? <PushpinFilled /> : <PushpinOutlined />}
              </button>
              <button
                type="button"
                className="sticky-icon-btn"
                aria-label={collapsed ? '展开便签' : '收起便签'}
                title={collapsed ? '展开' : '收起'}
                onClick={() => void toggleCollapsed()}
              >
                <MinusOutlined />
              </button>
              <button
                type="button"
                className="sticky-icon-btn"
                aria-label="隐藏便签"
                title="隐藏到托盘"
                onClick={hideWindow}
              >
                <CloseOutlined />
              </button>
            </div>
          </header>
        ) : (
          <header className="sticky-head">
            <span className="sticky-title">
              <PushpinOutlined /> 便签
            </span>
            <button
              type="button"
              className="sticky-icon-btn"
              aria-label="收起便签"
              onClick={() => setOpen(false)}
            >
              <CloseOutlined />
            </button>
          </header>
        )}

        <div className="sticky-body">
          <div className="sticky-input">
          <Input
            size="small"
            placeholder="记一条，回车保存"
            value={draft}
            maxLength={500}
            onChange={(event) => setDraft(event.target.value)}
            onPressEnter={() => void handleAdd()}
            suffix={
              <Button
                type="text"
                size="small"
                aria-label="新增便签"
                loading={saving}
                disabled={!draft.trim()}
                icon={<PlusOutlined />}
                onClick={() => void handleAdd()}
              />
            }
          />
        </div>

        <div className="sticky-list">
          {loading && !items.length ? (
            <div className="sticky-loading">
              <Spin size="small" />
            </div>
          ) : items.length ? (
            items.map((note) => (
              <div className="sticky-row" key={note.id}>
                <Checkbox
                  checked={false}
                  onChange={(event) => void handleToggleDone(note, event.target.checked)}
                  aria-label={`标记完成：${note.content}`}
                  title="标记完成（不会生成工作记录）"
                />
                {editingId === note.id ? (
                  <Input
                    size="small"
                    autoFocus
                    maxLength={500}
                    className="sticky-edit-input"
                    aria-label="编辑便签内容"
                    value={editingText}
                    onChange={(event) => setEditingText(event.target.value)}
                    onPressEnter={() => void commitEdit()}
                    onBlur={() => void commitEdit()}
                    onKeyDown={(event) => {
                      if (event.key === 'Escape') cancelEdit()
                    }}
                  />
                ) : (
                  <>
                    <span
                      className="sticky-text"
                      title={`${note.content}（双击可编辑）`}
                      onDoubleClick={() => startEdit(note)}
                    >
                      {note.content}
                    </span>
                    <button
                      type="button"
                      className="sticky-icon-btn sticky-edit-btn"
                      aria-label="编辑便签"
                      title="编辑"
                      onClick={() => startEdit(note)}
                    >
                      <EditOutlined />
                    </button>
                    <Popconfirm
                      title="删除这条便签？"
                      okText="删除"
                      cancelText="取消"
                      onConfirm={() => void handleDelete(note.id)}
                    >
                      <button type="button" className="sticky-icon-btn" aria-label="删除便签">
                        <DeleteOutlined />
                      </button>
                    </Popconfirm>
                  </>
                )}
              </div>
            ))
          ) : (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description="还没有便签"
              style={{ margin: '24px 0' }}
            />
          )}
        </div>

        <footer className="sticky-foot">
          <button
            type="button"
            className="sticky-archive-toggle"
            onClick={() => setShowArchived((prev) => !prev)}
          >
            已归档（{archived.length}）
          </button>
          {showArchived ? (
            <div className="sticky-archive-list">
              {archived.length ? (
                archived.map((note) => (
                  <div className="sticky-archive-row" key={note.id}>
                    <CheckCircleFilled className="sticky-archive-check" aria-label="已完成" />
                    <span className="sticky-text" title={note.content}>
                      {note.content}
                    </span>
                    <button
                      type="button"
                      className="sticky-link"
                      onClick={() => void handleRevert(note)}
                    >
                      撤销
                    </button>
                  </div>
                ))
              ) : (
                <span className="sticky-empty-hint">暂无归档</span>
              )}
            </div>
          ) : null}
          {!isWindow ? (
            <button type="button" className="sticky-detail-link" onClick={goToDetail}>
              <FileAddOutlined /> 在便签详情中批量记录
            </button>
          ) : null}
        </footer>
        </div>
      </aside>
    </>
  )
}
