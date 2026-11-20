import { useEffect, useState } from 'react'
import { Alert, DatePicker, Input, Modal, Select, Spin, Table } from 'antd'
import type { ColumnsType } from 'antd/es/table'
import dayjs from 'dayjs'
import { apiErrorMessage } from '../api/client'
import { toastError, toastSuccess } from '../api/notify'
import { getSettings } from '../api/settings'
import { convertStickyNotesBatch, suggestStickyNotesBatch } from '../api/stickyNotes'
import { useCategoriesStore } from '../store/categories'
import type { StickyBatchSuggestion, StickyNoteItem } from '../types'

interface StickyBatchModalProps {
  open: boolean
  /** 当前选中的便签 */
  notes: StickyNoteItem[]
  onClose: () => void
  /** 生成成功后回调，用于刷新列表 */
  onConverted: () => void | Promise<void>
}

const RISK_OPTIONS = ['高', '中', '低'].map((value) => ({ value, label: value }))

export default function StickyBatchModal({
  open,
  notes,
  onClose,
  onConverted,
}: StickyBatchModalProps) {
  const categories = useCategoriesStore((state) => state.items)
  const loadCategories = useCategoriesStore((state) => state.load)
  const [rows, setRows] = useState<StickyBatchSuggestion[]>([])
  const [loading, setLoading] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  const defaultCategory = categories[0]

  useEffect(() => {
    // 转换成功后选中集合会先被清空，此时弹窗正在关闭，不能再发起归类请求
    if (!open || notes.length === 0) return
    void loadCategories()
    let cancelled = false

    // 先按默认分类预填，AI 可用时再覆盖
    setRows(
      notes.map((note) => ({
        id: note.id,
        content: note.content,
        title: note.content.slice(0, 200),
        categoryId: defaultCategory?.id ?? null,
        categoryName: defaultCategory?.name ?? null,
        dueDate: null,
        risk: '中',
        degraded: true,
        reason: '',
      })),
    )
    setLoading(true)

    void (async () => {
      try {
        const settings = await getSettings().catch(() => null)
        // 设置中心关闭便签 AI 归类时，直接使用预填值
        if (!settings || settings.stickyAiSuggest !== false) {
          const items = await suggestStickyNotesBatch(notes.map((note) => note.id))
          if (!cancelled) setRows(items)
        }
      } catch {
        /* AI 失败时保留预填，用户可手动调整 */
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()

    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, notes])

  function patchRow(id: string, patch: Partial<StickyBatchSuggestion>) {
    setRows((prev) => prev.map((row) => (row.id === id ? { ...row, ...patch } : row)))
  }

  async function handleSubmit() {
    if (!rows.length) return
    const invalid = rows.find((row) => !row.categoryId || !row.title.trim())
    if (invalid) {
      toastError(`「${invalid.content.slice(0, 12)}」需要填写事项名称并选择分类`)
      return
    }
    setSubmitting(true)
    try {
      const result = await convertStickyNotesBatch(
        rows.map((row) => ({
          id: row.id,
          categoryId: row.categoryId as string,
          title: row.title.trim(),
          dueDate: row.dueDate,
          risk: row.risk,
        })),
      )
      toastSuccess(`已生成 ${result.records.length} 条工作记录`)
      onClose()
      await onConverted()
    } catch (error) {
      toastError(apiErrorMessage(error))
    } finally {
      setSubmitting(false)
    }
  }

  const columns: ColumnsType<StickyBatchSuggestion> = [
    {
      title: '便签 / 事项名称',
      key: 'title',
      width: 300,
      render: (_, row) => (
        <div className="sticky-batch-cell">
          <span className="sticky-batch-note" title={row.content}>
            {row.content}
          </span>
          <Input
            size="small"
            maxLength={200}
            aria-label={`「${row.content.slice(0, 12)}」的事项名称`}
            value={row.title}
            onChange={(event) => patchRow(row.id, { title: event.target.value })}
          />
        </div>
      ),
    },
    {
      title: '分类',
      key: 'category',
      width: 156,
      render: (_, row) => (
        <Select
          size="small"
          style={{ width: '100%' }}
          aria-label="分类"
          value={row.categoryId ?? undefined}
          placeholder="请选择"
          options={categories.map((category) => ({ value: category.id, label: category.name }))}
          onChange={(value) =>
            patchRow(row.id, {
              categoryId: value,
              categoryName: categories.find((category) => category.id === value)?.name ?? null,
            })
          }
        />
      ),
    },
    {
      title: '截止日期',
      key: 'dueDate',
      width: 140,
      render: (_, row) => (
        <DatePicker
          size="small"
          style={{ width: '100%' }}
          aria-label="截止日期"
          value={row.dueDate ? dayjs(row.dueDate) : null}
          onChange={(value) =>
            patchRow(row.id, { dueDate: value ? value.format('YYYY-MM-DD') : null })
          }
        />
      ),
    },
    {
      title: '风险',
      key: 'risk',
      width: 82,
      render: (_, row) => (
        <Select
          size="small"
          style={{ width: '100%' }}
          aria-label="风险"
          value={row.risk}
          options={RISK_OPTIONS}
          onChange={(value) => patchRow(row.id, { risk: value })}
        />
      ),
    },
  ]

  return (
    <Modal
      open={open}
      title={`记录工作记录（${notes.length} 条）`}
      width={880}
      okText={notes.length > 1 ? `生成 ${notes.length} 条记录` : '生成记录'}
      cancelText="取消"
      okButtonProps={{ disabled: loading || !categories.length }}
      confirmLoading={submitting}
      onOk={() => void handleSubmit()}
      onCancel={onClose}
      destroyOnClose
    >
      {!categories.length ? (
        <Alert
          type="error"
          showIcon
          style={{ marginBottom: 12 }}
          message="还没有分类"
          description="请先在工作记录中创建分类，再批量生成工作记录。"
        />
      ) : null}

      {!loading && rows.some((row) => row.degraded) ? (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 12 }}
          message="部分便签未能自动归类，已按默认分类预填，请确认后再提交"
        />
      ) : null}

      {loading ? (
        <div className="sticky-modal-loading">
          <Spin size="small" /> <span>AI 正在归类…</span>
        </div>
      ) : (
        <Table<StickyBatchSuggestion>
          rowKey="id"
          size="small"
          columns={columns}
          dataSource={rows}
          pagination={false}
          scroll={{ y: 360 }}
        />
      )}
    </Modal>
  )
}
