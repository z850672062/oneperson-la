import type { Prisma } from '@prisma/client';

type Tx = Prisma.TransactionClient;

/**
 * 便签勾选状态联动工作记录状态：
 * - 勾选（完成）→ 办结
 * - 取消勾选 → 在办
 * 仅在便签已关联工作记录且状态确实变化时更新，并写入操作日志。
 */
export async function syncRecordStatusFromNote(
  tx: Tx,
  params: { recordId: string; userId: string; done: boolean; noteContent: string }
): Promise<string> {
  const { recordId, userId, done, noteContent } = params;
  const status = done ? 'done' : 'doing';

  const current = await tx.record.findFirst({
    where: { id: recordId, userId },
    select: { status: true }
  });
  // 无关联记录或状态未变化：不触发更新与日志
  if (!current || current.status === status) return status;

  // updatedAt 由 Prisma @updatedAt 自动刷新
  await tx.record.update({ where: { id: recordId }, data: { status } });
  await tx.recordLog.create({
    data: {
      userId,
      recordId,
      action: `status:${status}`,
      detail: `便签${done ? '勾选' : '取消勾选'}，状态变更为${done ? '办结' : '在办'}：${noteContent.slice(0, 120)}`
    }
  });
  return status;
}
