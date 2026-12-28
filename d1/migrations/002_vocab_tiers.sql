-- ============================================
-- 迁移 002：单词考频三层分级与深度运用元数据
--
-- 说明：
--   1) vocab_words 新增 tier（默认 'high'）及 4 个可选元数据列；
--   2) 存量词条无损保留，user_progress 与 study_stats 无需改动；
--   3) SQLite ALTER TABLE ADD COLUMN 不支持 IF NOT EXISTS，本脚本仅执行一次。
--
-- 执行方式：
--   npx wrangler d1 execute vocab-app-db --remote --file d1/migrations/002_vocab_tiers.sql
--   （本地库将 --remote 改为 --local；或在 Cloudflare D1 Console 直接执行）
-- ============================================

ALTER TABLE vocab_words ADD COLUMN tier TEXT NOT NULL DEFAULT 'high';
ALTER TABLE vocab_words ADD COLUMN collocations TEXT;
ALTER TABLE vocab_words ADD COLUMN word_forms TEXT;
ALTER TABLE vocab_words ADD COLUMN usage_note TEXT;
ALTER TABLE vocab_words ADD COLUMN exercises TEXT;

CREATE INDEX IF NOT EXISTS idx_vocab_tier ON vocab_words(tier);
CREATE INDEX IF NOT EXISTS idx_vocab_semester_tier ON vocab_words(semester_id, tier);
