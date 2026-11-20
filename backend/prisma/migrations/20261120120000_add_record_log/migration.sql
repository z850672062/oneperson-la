-- 工作记录操作日志：便签勾选联动状态变更时写入，用于追溯
CREATE TABLE `RecordLog` (
  `id` VARCHAR(191) NOT NULL,
  `userId` VARCHAR(191) NOT NULL,
  `recordId` VARCHAR(191) NOT NULL,
  `action` VARCHAR(40) NOT NULL,
  `detail` VARCHAR(255) NOT NULL DEFAULT '',
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

  INDEX `RecordLog_recordId_createdAt_idx`(`recordId`, `createdAt`),
  INDEX `RecordLog_userId_idx`(`userId`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `RecordLog`
  ADD CONSTRAINT `RecordLog_recordId_fkey`
  FOREIGN KEY (`recordId`) REFERENCES `Record`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
