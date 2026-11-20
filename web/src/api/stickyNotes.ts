import { api } from './client'
import type {
  RecordItem,
  StickyBatchSuggestion,
  StickyConvertItem,
  StickyNoteItem,
} from '../types'

export async function listStickyNotes(archived = false): Promise<StickyNoteItem[]> {
  const { data } = await api.get<{ items: StickyNoteItem[] }>('/sticky-notes', {
    params: { archived: archived ? 'true' : undefined },
  })
  return data.items ?? []
}

/** 便签详情：一次取回未完成与已完成 */
export async function listAllStickyNotes(): Promise<StickyNoteItem[]> {
  const { data } = await api.get<{ items: StickyNoteItem[] }>('/sticky-notes', {
    params: { scope: 'all' },
  })
  return data.items ?? []
}

export async function createStickyNote(content: string): Promise<StickyNoteItem> {
  const { data } = await api.post<{ note: StickyNoteItem }>('/sticky-notes', { content })
  return data.note
}

export async function updateStickyNote(id: string, content: string): Promise<StickyNoteItem> {
  const { data } = await api.patch<{ note: StickyNoteItem }>(`/sticky-notes/${id}`, { content })
  return data.note
}

/** 仅切换完成状态，不生成工作记录 */
export async function setStickyNoteDone(id: string, done: boolean): Promise<StickyNoteItem> {
  const { data } = await api.patch<{ note: StickyNoteItem }>(`/sticky-notes/${id}`, { done })
  return data.note
}

export async function deleteStickyNote(id: string): Promise<void> {
  await api.delete(`/sticky-notes/${id}`)
}

export async function revertStickyNote(id: string): Promise<StickyNoteItem> {
  const { data } = await api.post<{ note: StickyNoteItem }>(`/sticky-notes/${id}/revert`)
  return data.note
}

/** 批量归类建议：一次请求完成多条便签的 AI 归类 */
export async function suggestStickyNotesBatch(ids: string[]): Promise<StickyBatchSuggestion[]> {
  const { data } = await api.post<{ items: StickyBatchSuggestion[] }>(
    '/sticky-notes/batch-suggest',
    { ids },
  )
  return data.items ?? []
}

/** 批量生成工作记录并建立关联，未完成的便签保持未完成 */
export async function convertStickyNotesBatch(
  items: StickyConvertItem[],
): Promise<{ notes: StickyNoteItem[]; records: RecordItem[] }> {
  const { data } = await api.post<{ notes: StickyNoteItem[]; records: RecordItem[] }>(
    '/sticky-notes/batch-convert',
    { items },
  )
  return data
}
