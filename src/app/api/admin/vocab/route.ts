import { NextResponse } from 'next/server';
import { getDB } from '@/lib/db-helpers';
import { normalizeImportWord, parseTierStrict, serializeVocabRow } from '@/lib/vocab-schema';
import type { NormalizedImportWord } from '@/lib/vocab-schema';


// 验证管理员权限
async function checkAdmin(db: any, username: string): Promise<{ success: boolean; error?: string }> {
  const user = await db
    .prepare('SELECT is_admin FROM users WHERE username = ?')
    .bind(username)
    .first();

  if (!user || (user as any).is_admin !== 1) {
    return { success: false, error: '需要管理员权限' };
  }
  return { success: true };
}

// POST - 批量导入单词（仅管理员）
export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { adminUsername, semesterId, words, clearExisting } = body;

    if (!adminUsername) {
      return NextResponse.json({ error: '需要管理员权限' }, { status: 403 });
    }

    if (!semesterId || !words || !Array.isArray(words)) {
      return NextResponse.json({ 
        error: 'Invalid request body. Required: semesterId, words[]' 
      }, { status: 400 });
    }

    const db = getDB();

    // 验证管理员权限
    const adminCheck = await checkAdmin(db, adminUsername);
    if (!adminCheck.success) {
      return NextResponse.json({ error: adminCheck.error }, { status: 403 });
    }

    // 验证学期是否存在
    const semester = await db
      .prepare('SELECT id, name FROM semesters WHERE id = ?')
      .bind(semesterId)
      .first();

    if (!semester) {
      return NextResponse.json({ error: '分类不存在' }, { status: 404 });
    }

    // 如果需要，清空现有单词
    if (clearExisting) {
      await db
        .prepare('DELETE FROM study_stats WHERE semester_id = ?')
        .bind(semesterId)
        .run();

      await db
        .prepare('DELETE FROM user_progress WHERE semester_id = ?')
        .bind(semesterId)
        .run();
      
      await db
        .prepare('DELETE FROM vocab_words WHERE semester_id = ?')
        .bind(semesterId)
        .run();
    }

    // 获取当前最大order
    const maxOrderResult = await db
      .prepare('SELECT MAX("order") as max_order FROM vocab_words WHERE semester_id = ?')
      .bind(semesterId)
      .first();
    
    let startOrder = 0;
    if (maxOrderResult && (maxOrderResult as any).max_order !== null) {
      startOrder = (maxOrderResult as any).max_order + 1;
    }

    // 归一化单词格式（兼容旧简写与考频/深度元数据扩展字段）
    const normalized = words
      .map((w: any, idx: number) => ({ item: normalizeImportWord(w), idx }))
      .filter((x): x is { item: NormalizedImportWord; idx: number } => x.item !== null);

    // 过滤掉无效数据
    const validWords = normalized;

    if (validWords.length === 0) {
      return NextResponse.json({ 
        error: '没有有效的单词数据' 
      }, { status: 400 });
    }

    // 批量插入（D1 不支持批量 INSERT，需要逐个插入）
    let insertedCount = 0;
    const errors = [];

    for (const entry of validWords) {
      const item = entry.item;
      try {
        // ON CONFLICT：同分类同名词条已存在时原地无损刷新
        // 旧格式词表重导不会覆盖已维护的 tier/collocations/word_forms/usage_note/exercises
        await db
          .prepare(`
            INSERT INTO vocab_words (
              semester_id, word, phonetic, meaning, example_en, example_cn, "order",
              tier, collocations, word_forms, usage_note, exercises
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(semester_id, word) DO UPDATE SET
              phonetic     = COALESCE(NULLIF(excluded.phonetic, ''), vocab_words.phonetic),
              meaning      = excluded.meaning,
              example_en   = COALESCE(NULLIF(excluded.example_en, ''), vocab_words.example_en),
              example_cn   = COALESCE(NULLIF(excluded.example_cn, ''), vocab_words.example_cn),
              tier         = CASE WHEN ? = 1 THEN excluded.tier ELSE vocab_words.tier END,
              collocations = CASE WHEN ? = 1 THEN excluded.collocations ELSE vocab_words.collocations END,
              word_forms   = CASE WHEN ? = 1 THEN excluded.word_forms ELSE vocab_words.word_forms END,
              usage_note   = CASE WHEN ? = 1 THEN excluded.usage_note ELSE vocab_words.usage_note END,
              exercises    = CASE WHEN ? = 1 THEN excluded.exercises ELSE vocab_words.exercises END
          `)
          .bind(
            semesterId,
            item.word,
            item.phonetic,
            item.meaning,
            item.example_en,
            item.example_cn,
            startOrder + entry.idx,
            item.tier,
            item.collocationsJson,
            item.wordFormsJson,
            item.usageNote,
            item.exercisesJson,
            item.hasTier ? 1 : 0,
            item.hasCollocations ? 1 : 0,
            item.hasWordForms ? 1 : 0,
            item.hasUsageNote ? 1 : 0,
            item.hasExercises ? 1 : 0
          )
          .run();
        
        insertedCount++;
      } catch (err) {
        errors.push(`单词 "${item.word}": ${String(err)}`);
      }
    }

    return NextResponse.json({
      success: true,
      semester: (semester as any).name,
      imported: insertedCount,
      total: validWords.length,
      errors: errors.length > 0 ? errors : undefined
    });
  } catch (error) {
    console.error('Error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

// GET - 获取某分类的单词列表（管理员可看详情）
export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const semesterId = searchParams.get('semesterId');

    if (!semesterId) {
      return NextResponse.json({ error: 'semesterId is required' }, { status: 400 });
    }

    const db = getDB();

    // 可选考频层级过滤（parseTierStrict 校验别名；非法/缺省则不过滤）
    const tierParam = parseTierStrict(searchParams.get('tier'));

    const result = tierParam
      ? await db
          .prepare('SELECT * FROM vocab_words WHERE semester_id = ? AND tier = ? ORDER BY "order" ASC')
          .bind(parseInt(semesterId), tierParam)
          .all()
      : await db
          .prepare('SELECT * FROM vocab_words WHERE semester_id = ? ORDER BY "order" ASC')
          .bind(parseInt(semesterId))
          .all();

    return NextResponse.json({
      words: result.results.map((r) => serializeVocabRow(r as Record<string, any>)),
      count: result.results.length,
    });
  } catch (error) {
    console.error('Error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

// PATCH - 批量修改单词考频层级（仅管理员）
export async function PATCH(request: Request) {
  try {
    const body = await request.json();
    const { adminUsername, wordIds, tier } = body;

    if (!adminUsername) {
      return NextResponse.json({ error: '需要管理员权限' }, { status: 403 });
    }

    const validTier = parseTierStrict(tier);
    if (!validTier) {
      return NextResponse.json({ error: '无效的考频层级' }, { status: 400 });
    }

    if (!Array.isArray(wordIds) || wordIds.length === 0) {
      return NextResponse.json({ error: '请选择至少一个单词' }, { status: 400 });
    }

    const ids = wordIds
      .map((id: unknown) => Number(id))
      .filter((n: number) => Number.isInteger(n) && n > 0);

    if (ids.length === 0) {
      return NextResponse.json({ error: '无效的单词 ID 列表' }, { status: 400 });
    }

    const db = getDB();

    // 验证管理员权限
    const adminCheck = await checkAdmin(db, adminUsername);
    if (!adminCheck.success) {
      return NextResponse.json({ error: adminCheck.error }, { status: 403 });
    }

    // 分批执行避免 SQLite 绑定变量超限（每批 80 个）
    let updated = 0;
    for (let i = 0; i < ids.length; i += 80) {
      const chunk = ids.slice(i, i + 80);
      const placeholders = chunk.map(() => '?').join(',');
      const res = await db
        .prepare(`UPDATE vocab_words SET tier = ? WHERE id IN (${placeholders})`)
        .bind(validTier, ...chunk)
        .run();
      updated += res.meta?.changes ?? 0;
    }

    return NextResponse.json({ success: true, updated, tier: validTier });
  } catch (error) {
    console.error('Error batch updating tier:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

// DELETE - 删除某分类的所有单词（仅管理员）
export async function DELETE(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const semesterId = searchParams.get('semesterId');
    const adminUsername = searchParams.get('adminUsername');

    if (!adminUsername) {
      return NextResponse.json({ error: '需要管理员权限' }, { status: 403 });
    }

    if (!semesterId) {
      return NextResponse.json({ error: 'semesterId is required' }, { status: 400 });
    }

    const db = getDB();

    // 验证管理员权限
    const adminCheck = await checkAdmin(db, adminUsername);
    if (!adminCheck.success) {
      return NextResponse.json({ error: adminCheck.error }, { status: 403 });
    }

    // 只清理该分类对应的单词库数据和关联学习记录，不删除用户账号
    await db
      .prepare('DELETE FROM study_stats WHERE semester_id = ?')
      .bind(parseInt(semesterId))
      .run();

    await db
      .prepare('DELETE FROM user_progress WHERE semester_id = ?')
      .bind(parseInt(semesterId))
      .run();

    // 再删除单词
    await db
      .prepare('DELETE FROM vocab_words WHERE semester_id = ?')
      .bind(parseInt(semesterId))
      .run();

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
