import { useCallback, useEffect, useMemo, useState } from 'react'
import type { Key } from 'react'
import { Button, Checkbox, Tag, Table, Tooltip } from 'antd'
import type { ColumnsType } from 'antd/es/table'
import { CheckCircleFilled, FileAddOutlined, ReloadOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import { apiErrorMessage } from '../api/client'
import { toastError, toastSuccess } from '../api/notify'
import { listAllStickyNotes, setStickyNoteDone } from '../api/stickyNotes'
import { useCategoriesStore } from '../store/categories'
import PageHeader from '../components/PageHeader'
import EmptyState from '../components/EmptyState'
import LoadError from '../components/LoadError'
import StickyBatchModal from '../components/StickyBatchModal'
import type { StickyNoteItem } from '../types'

const TIME_FORMAT = 'YYYY-MM-DD HH:mm'

export default function StickyNotes() {
  const [notes, setNotes] = useState<StickyNoteItem[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [selectedRowKeys, setSelectedRowKeys] = useState<Key[]>([])
  const [batchOpen, setBatchOpen] = useState(false)
  const loadCategories = useCategoriesStore((state) => state.load)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const items = await listAllStickyNotes()
      setNotes(items)
      // 已生成过工作记录的便签不再保留选中态（已完成仍可记录）
      setSelectedRowKeys((prev) =>
        prev.filter((key) => items.some((note) => note.id === key && !note.recordId)),
      )
    } catch (loadError) {
      setError(apiErrorMessage(loadError))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
    void loadCategories()
  }, [load, loadCategories])

  // 便签面板与详情页共享同一份数据：面板增删改后通知刷新
  useEffect(() => {
    const onChanged = () => void load()
    window.addEventListener('sticky:changed', onChanged)
    return () => window.removeEventListener('sticky:changed', onChanged)
  }, [load])

  /** 未完成置顶，各自按创建时间倒序 */
  const sorted = useMemo(
    () =>
      [...notes].sort((left, right) => {
        if (left.done !== right.done) return left.done ? 1 : -1
        return dayjs(right.createdAt).valueOf() - dayjs(left.createdAt).valueOf()
      }),
    [notes],
  )

  const pendingCount = useMemo(() => notes.filter((note) => !note.done).length, [notes])
  const selectedNotes = useMemo(
    () => sorted.filter((note) => selectedRowKeys.includes(note.id)),
    [sorted, selectedRowKeys],
  )

  async function toggleDone(note: StickyNoteItem, done: boolean) {
    // 先本地切换，失败再回滚，保证勾选即时生效
    setNotes((prev) => prev.map((item) => (item.id === note.id ? { ...item, done } : item)))
    try {
      const updated = await setStickyNoteDone(note.id, done)
      setNotes((prev) => prev.map((item) => (item.id === updated.id ? updated : item)))
      window.dispatchEvent(new Event('sticky:changed'))
      if (done) toastSuccess('已标记完成')
    } catch (toggleError) {
      setNotes((prev) =>
        prev.map((item) =>
          item.id === note.id ? { ...item, done: note.done, doneAt: note.doneAt } : item,
        ),
      )
      toastError(apiErrorMessage(toggleError))
    }
  }

  const columns: ColumnsType<StickyNoteItem> = [
    {
      title: '便签内容',
      key: 'content',
      render: (_, note) => (
        <span className="sticky-detail-text">
          {note.done ? (
            <CheckCircleFilled className="sticky-detail-check" aria-label="已完成" />
          ) : null}
          {note.content}
        </span>
      ),
    },
    {
      title: '创建时间',
      dataIndex: 'createdAt',
      key: 'createdAt',
      width: 150,
      render: (value: string) => <span className="num table-muted">{dayjs(value).format(TIME_FORMAT)}</span>,
    },
    {
      title: '完成时间',
      dataIndex: 'doneAt',
      key: 'doneAt',
      width: 150,
      render: (value: string | null) => (
        <span className="num table-muted">{value ? dayjs(value).format(TIME_FORMAT) : '—'}</span>
      ),
    },
    {
      title: '工作记录',
      key: 'record',
      width: 104,
      render: (_, note) =>
        note.recordId ? <Tag color="green">已生成</Tag> : <span className="table-muted">—</span>,
    },
    {
      title: '状态',
      key: 'done',
      width: 108,
      render: (_, note) => (
        <Tooltip title={note.done ? '取消完成' : '标记完成（不会生成工作记录）'}>
          <Checkbox
            checked={note.done}
            aria-label={`${note.done ? '取消完成' : '标记完成'}：${note.content}`}
            onChange={(event) => void toggleDone(note, event.target.checked)}
          >
            <span className={note.done ? 'sticky-detail-state is-done' : 'sticky-detail-state'}>
              {note.done ? '已完成' : '未完成'}
            </span>
          </Checkbox>
        </Tooltip>
      ),
    },
  ]

  return (
    <main>
      <PageHeader
        title="便签详情"
        range={`共 ${notes.length} 条 · 未完成 ${pendingCount}`}
        description="勾选即切换完成状态；勾选左侧复选框选择便签后，可批量记录工作记录（已完成的便签也可补记）"
        actions={
          <Button icon={<ReloadOutlined />} loading={loading} onClick={() => void load()}>
            刷新
          </Button>
        }
      />

      <div className="page-content">
        {error ? (
          <div style={{ marginBottom: 14 }}>
            <LoadError message="便签加载失败" description={error} onRetry={() => void load()} />
          </div>
        ) : null}

        <div className="card table-wrap">
          <Table<StickyNoteItem>
            rowKey="id"
            columns={columns}
            dataSource={sorted}
            loading={loading}
            scroll={{ x: 720 }}
            rowSelection={{
              selectedRowKeys,
              onChange: setSelectedRowKeys,
              getCheckboxProps: (note) => ({
                // 已生成过工作记录的便签不再参与重复记录；已完成仍可选择补记
                disabled: Boolean(note.recordId),
                name: note.content.slice(0, 20),
              }),
            }}
            locale={{
              emptyText: (
                <EmptyState
                  title="还没有便签"
                  description="在右侧便签面板记一条，或在 Windows 客户端便签窗随手记录"
                  action={
                    <Button icon={<ReloadOutlined />} onClick={() => void load()}>
                      刷新列表
                    </Button>
                  }
                />
              ),
            }}
            pagination={
              sorted.length > 20
                ? {
                    pageSize: 20,
                    showTotal: (total) => `共 ${total} 条`,
                    hideOnSinglePage: true,
                  }
                : false
            }
          />
        </div>

        <div className="sticky-detail-bar">
          <span className="sticky-detail-count">
            已选 <strong className="num">{selectedRowKeys.length}</strong> 条
            {!selectedRowKeys.length ? '（选择后可批量记录）' : ''}
          </span>
          <Button
            type="primary"
            icon={<FileAddOutlined />}
            disabled={!selectedRowKeys.length}
            onClick={() => setBatchOpen(true)}
          >
            记录工作记录
          </Button>
        </div>
      </div>

      <StickyBatchModal
        open={batchOpen}
        notes={selectedNotes}
        onClose={() => setBatchOpen(false)}
        onConverted={async () => {
          setSelectedRowKeys([])
          await load()
          void loadCategories(true)
        }}
      />
    </main>
  )
}
