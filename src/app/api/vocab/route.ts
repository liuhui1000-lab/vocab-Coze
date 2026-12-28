import { NextResponse } from 'next/server';
import { getDB } from '@/lib/db-helpers';
import { normalizeImportWord, serializeVocabRow } from '@/lib/vocab-schema';
import type { NormalizedImportWord } from '@/lib/vocab-schema';


// POST - 批量导入单词
// 格式: { semesterId: number, words: Array<{w, p, m, ex, exc}> }
// 扩展格式（可选）: { w, p, m, ex, exc, t/tier, col/collocations, wf/word_forms, note/usage_note, exq/exercises }
export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { semesterId, words, clearExisting } = body;

    if (!semesterId || !words || !Array.isArray(words)) {
      return NextResponse.json({ 
        error: 'Invalid request body. Required: semesterId, words[]' 
      }, { status: 400 });
    }

    const db = getDB();

    // 验证学期是否存在
    const semester = await db
      .prepare('SELECT id, name FROM semesters WHERE id = ?')
      .bind(semesterId)
      .first();

    if (!semester) {
      return NextResponse.json({ 
        error: 'Semester not found' 
      }, { status: 404 });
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
      
      // 再删除单词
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
        error: 'No valid words to import' 
      }, { status: 400 });
    }

    // D1 不支持批量 INSERT，需要逐个插入
    let insertedCount = 0;
    const errors = [];

    for (const entry of validWords) {
      const item = entry.item;
      try {
        // ON CONFLICT：同分类同名词条已存在时原地无损刷新（旧词表重导不清空已维护的考频/深度元数据）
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

// GET - 获取某学期的单词列表
export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const semesterId = searchParams.get('semesterId');

    if (!semesterId) {
      return NextResponse.json({ 
        error: 'semesterId is required' 
      }, { status: 400 });
    }

    const db = getDB();

    const result = await db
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

// DELETE - 删除某学期的所有单词
export async function DELETE(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const semesterId = searchParams.get('semesterId');

    if (!semesterId) {
      return NextResponse.json({ 
        error: 'semesterId is required' 
      }, { status: 400 });
    }

    const db = getDB();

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
