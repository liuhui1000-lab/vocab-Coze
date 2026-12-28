-- ============================================
-- 迁移 001：词表唯一约束 (semester_id, word)
--
-- 作用：
--   1) 先把“重复词”上的学习进度归并到保留词条（同分类内 id 最小的一条），
--      避免删词触发外键 ON DELETE CASCADE 时把学生进度一并清掉；
--      同一用户若已拥有保留词上的进度，用 INSERT OR IGNORE 保留原记录、不重复覆盖。
--   2) 清理重复的 vocab_words 行（剩余指向重复行的进度随外键级联/显式 DELETE 清除）；
--   3) 建立唯一索引 (semester_id, word)，此后重复导入走 ON CONFLICT 幂等刷新。
--
-- 执行前建议先备份 D1。执行方式（二选一）：
--   A. wrangler（需已登录 Cloudflare）：
--      npx wrangler d1 execute vocab-app-db --remote --file d1/migrations/001_vocab_unique.sql
--      本地开发库同理：把 --remote 换成 --local
--   B. Cloudflare 控制台 → Storage & Databases → D1 → vocab-app-db → Console，
--      粘贴执行下面全部语句
-- ============================================

PRAGMA foreign_keys = ON;

-- 1a) 把重复词上的学习进度复制到保留词（INSERT OR IGNORE 避免与已有进度撞 UNIQUE(username, word_id)）
INSERT OR IGNORE INTO user_progress
  (username, word_id, semester_id, state, next_review, ef, "interval", failure_count, penalty_progress, in_penalty, created_at, updated_at)
SELECT
  up.username, k.keep_id, up.semester_id, up.state, up.next_review,
  up.ef, up."interval", up.failure_count, up.penalty_progress, up.in_penalty, up.created_at, up.updated_at
FROM user_progress up
JOIN vocab_words v_old ON v_old.id = up.word_id
JOIN (
  SELECT semester_id, word, MIN(id) AS keep_id
  FROM vocab_words
  GROUP BY semester_id, word
) k ON k.semester_id = v_old.semester_id AND k.word = v_old.word
WHERE up.word_id <> k.keep_id;

-- 1b) 清除仍指向重复词的剩余进度行
DELETE FROM user_progress
WHERE word_id NOT IN (
  SELECT MIN(id) FROM vocab_words GROUP BY semester_id, word
);

-- 1c) 删除重复的 vocab_words 行（若本就无重复，此语句为空操作）
DELETE FROM vocab_words
WHERE id NOT IN (
  SELECT MIN(id) FROM vocab_words GROUP BY semester_id, word
);

-- 2) 唯一索引
CREATE UNIQUE INDEX IF NOT EXISTS idx_vocab_semester_word
ON vocab_words(semester_id, word);
