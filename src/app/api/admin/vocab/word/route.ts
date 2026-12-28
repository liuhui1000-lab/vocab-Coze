import { NextResponse } from 'next/server';
import { getDB } from '@/lib/db-helpers';
import { normalizeImportWord, parseTierStrict, serializeVocabRow } from '@/lib/vocab-schema';

// 把数组 / JSON 文本统一转成可入库的 JSON 字符串（空数组或空文本转 null）
function toJsonArrayOrNull(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (Array.isArray(value)) {
    return value.length > 0 ? JSON.stringify(value) : null;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return parsed.length > 0 ? JSON.stringify(parsed) : null;
      }
    } catch {
      // 非 JSON 文本：原样保存，交由读取端容错
    }
    return trimmed;
  }
  return null;
}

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

// POST - 新增单个单词
export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { adminUsername, word, semesterId } = body;

    if (!adminUsername) {
      return NextResponse.json({ error: '需要管理员权限' }, { status: 403 });
    }

    if (!word || !semesterId) {
      return NextResponse.json({ 
        error: '缺少必填字段：word(单词), meaning(释义), semesterId(分类ID)' 
      }, { status: 400 });
    }

    // 归一化：兼容 w/m 等旧简写与 tier/collocations/word_forms/usage_note/exercises 扩展字段
    const normalized = normalizeImportWord(word);
    if (!normalized) {
      return NextResponse.json({ 
        error: '缺少必填字段：word(单词), meaning(释义), semesterId(分类ID)' 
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

    // 查重：同一分类内不允许同名单词（唯一索引兜底，这里给出友好提示）
    const dup = await db
      .prepare('SELECT id FROM vocab_words WHERE semester_id = ? AND word = ?')
      .bind(semesterId, normalized.word)
      .first();

    if (dup) {
      return NextResponse.json({ error: `该分类下已存在单词 "${normalized.word}"` }, { status: 409 });
    }

    // 获取当前最大order
    const maxOrderResult = await db
      .prepare('SELECT MAX("order") as max_order FROM vocab_words WHERE semester_id = ?')
      .bind(semesterId)
      .first();
    
    const order = (maxOrderResult && (maxOrderResult as any).max_order !== null) 
      ? (maxOrderResult as any).max_order + 1 
      : 0;

    // 插入新单词（含考频层级与深度运用元数据）
    const result = await db
      .prepare(`
        INSERT INTO vocab_words (
          semester_id, word, phonetic, meaning, example_en, example_cn, "order",
          tier, collocations, word_forms, usage_note, exercises
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        RETURNING id
      `)
      .bind(
        semesterId,
        normalized.word,
        normalized.phonetic,
        normalized.meaning,
        normalized.example_en,
        normalized.example_cn,
        order,
        normalized.tier,
        normalized.collocationsJson,
        normalized.wordFormsJson,
        normalized.usageNote,
        normalized.exercisesJson
      )
      .first();

    return NextResponse.json({
      success: true,
      id: (result as any).id,
      message: '单词创建成功'
    });
  } catch (error) {
    console.error('Error creating word:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

// PUT - 更新单个单词
export async function PUT(request: Request) {
  try {
    const body = await request.json();
    const { adminUsername, id, word } = body;

    if (!adminUsername) {
      return NextResponse.json({ error: '需要管理员权限' }, { status: 403 });
    }

    if (!id || !word) {
      return NextResponse.json({ error: '缺少 id 或 word 数据' }, { status: 400 });
    }

    const db = getDB();

    // 验证管理员权限
    const adminCheck = await checkAdmin(db, adminUsername);
    if (!adminCheck.success) {
      return NextResponse.json({ error: adminCheck.error }, { status: 403 });
    }

    // 检查单词是否存在
    const existing = await db
      .prepare('SELECT id FROM vocab_words WHERE id = ?')
      .bind(id)
      .first();

    if (!existing) {
      return NextResponse.json({ error: '单词不存在' }, { status: 404 });
    }

    // 改词时查重：同分类内不允许改成已存在的词
    if (word.word !== undefined) {
      const self = await db
        .prepare('SELECT semester_id FROM vocab_words WHERE id = ?')
        .bind(id)
        .first();

      if (self) {
        const dup = await db
          .prepare('SELECT id FROM vocab_words WHERE semester_id = ? AND word = ? AND id != ?')
          .bind((self as any).semester_id, word.word, id)
          .first();

        if (dup) {
          return NextResponse.json({ error: `该分类下已存在单词 "${word.word}"` }, { status: 409 });
        }
      }
    }

    // 构建更新字段
    const updates: string[] = [];
    const values: any[] = [];

    if (word.word !== undefined) {
      updates.push('word = ?');
      values.push(word.word);
    }
    if (word.phonetic !== undefined) {
      updates.push('phonetic = ?');
      values.push(word.phonetic || null);
    }
    if (word.meaning !== undefined) {
      updates.push('meaning = ?');
      values.push(word.meaning);
    }
    if (word.example_en !== undefined || word.exampleEn !== undefined) {
      updates.push('example_en = ?');
      values.push(word.example_en || word.exampleEn || null);
    }
    if (word.example_cn !== undefined || word.exampleCn !== undefined) {
      updates.push('example_cn = ?');
      values.push(word.example_cn || word.exampleCn || null);
    }

    // 考频层级（经 parseTierStrict 校验，非法值直接报错，避免静默写坏数据）
    if (word.tier !== undefined || word.t !== undefined) {
      const rawTier = word.tier !== undefined ? word.tier : word.t;
      const tier = parseTierStrict(rawTier);
      if (!tier) {
        return NextResponse.json({ error: '无效的考频层级' }, { status: 400 });
      }
      updates.push('tier = ?');
      values.push(tier);
    }

    // 核心搭配（数组自动 JSON.stringify，空数组转 null）
    if (word.collocations !== undefined || word.col !== undefined) {
      const rawCol = word.collocations !== undefined ? word.collocations : word.col;
      updates.push('collocations = ?');
      values.push(toJsonArrayOrNull(rawCol));
    }

    // 词形变化
    if (word.word_forms !== undefined || word.wordForms !== undefined || word.wf !== undefined) {
      const rawWf =
        word.word_forms !== undefined ? word.word_forms : word.wordForms !== undefined ? word.wordForms : word.wf;
      updates.push('word_forms = ?');
      values.push(toJsonArrayOrNull(rawWf));
    }

    // 辨析 / 考点
    if (word.usage_note !== undefined || word.usageNote !== undefined || word.note !== undefined) {
      const rawNote =
        word.usage_note !== undefined ? word.usage_note : word.usageNote !== undefined ? word.usageNote : word.note;
      updates.push('usage_note = ?');
      values.push(typeof rawNote === 'string' ? rawNote.trim() || null : rawNote ? String(rawNote) : null);
    }

    // 深度运用题（数组或 JSON 文本）
    if (word.exercises !== undefined || word.exq !== undefined) {
      const rawEx = word.exercises !== undefined ? word.exercises : word.exq;
      updates.push('exercises = ?');
      values.push(toJsonArrayOrNull(rawEx));
    }

    if (updates.length === 0) {
      return NextResponse.json({ error: '没有要更新的字段' }, { status: 400 });
    }

    // 执行更新
    await db
      .prepare(`UPDATE vocab_words SET ${updates.join(', ')} WHERE id = ?`)
      .bind(...values, id)
      .run();

    return NextResponse.json({
      success: true,
      message: '单词更新成功'
    });
  } catch (error) {
    console.error('Error updating word:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

// DELETE - 删除单个单词
export async function DELETE(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');
    const adminUsername = searchParams.get('adminUsername');

    if (!adminUsername) {
      return NextResponse.json({ error: '需要管理员权限' }, { status: 403 });
    }

    if (!id) {
      return NextResponse.json({ error: 'id is required' }, { status: 400 });
    }

    const db = getDB();

    // 验证管理员权限
    const adminCheck = await checkAdmin(db, adminUsername);
    if (!adminCheck.success) {
      return NextResponse.json({ error: adminCheck.error }, { status: 403 });
    }

    // 先删除相关进度
    await db
      .prepare('DELETE FROM user_progress WHERE word_id = ?')
      .bind(parseInt(id))
      .run();

    // 再删除单词
    await db
      .prepare('DELETE FROM vocab_words WHERE id = ?')
      .bind(parseInt(id))
      .run();

    return NextResponse.json({ success: true, message: '单词已删除' });
  } catch (error) {
    console.error('Error deleting word:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

// GET - 获取单个单词详情
export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');

    if (!id) {
      return NextResponse.json({ error: 'id is required' }, { status: 400 });
    }

    const db = getDB();

    const word = await db
      .prepare('SELECT * FROM vocab_words WHERE id = ?')
      .bind(parseInt(id))
      .first();

    if (!word) {
      return NextResponse.json({ error: '单词不存在' }, { status: 404 });
    }

    return NextResponse.json({
      word: serializeVocabRow(word as Record<string, any>),
    });
  } catch (error) {
    console.error('Error fetching word:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
