import { NextResponse } from 'next/server';
import { getCloudflareContext } from '@opennextjs/cloudflare';
import type { D1Database } from '@/lib/db';

interface Env {
  DB: D1Database;
}

export async function GET() {
  try {
    const { env } = getCloudflareContext();
    const db = (env as unknown as Env).DB;
    
    if (!db) {
      return NextResponse.json({ 
        error: 'D1 database not found',
        hint: 'Please check D1 binding in Cloudflare Pages Settings > Functions > D1 database bindings'
      }, { status: 500 });
    }
    
    // 查询分类及其词数（一次 GROUP BY 避免前端未选时显示 0 词）
    const [result, countResult] = await Promise.all([
      db
        .prepare('SELECT * FROM semesters WHERE is_active = 1 ORDER BY "order" ASC')
        .all(),
      db
        .prepare('SELECT semester_id, COUNT(*) as count FROM vocab_words GROUP BY semester_id')
        .all(),
    ]);

    const countMap = new Map<number, number>();
    for (const row of countResult.results as Array<{ semester_id: number; count: number }>) {
      countMap.set(Number(row.semester_id), Number(row.count));
    }

    return NextResponse.json({
      semesters: result.results.map((s: any) => ({
        ...s,
        is_active: s.is_active === 1,
        word_count: countMap.get(Number(s.id)) ?? 0,
      })),
    });
  } catch (error) {
    console.error('Error in semesters API:', error);
    return NextResponse.json({ 
      error: 'Internal server error',
      message: error instanceof Error ? error.message : String(error)
    }, { status: 500 });
  }
}
