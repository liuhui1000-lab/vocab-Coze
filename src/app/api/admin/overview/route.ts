import { NextResponse } from 'next/server';
import { getDB } from '@/lib/db-helpers';

// GET - 管理员学情概览（用户列表附带的统计列，3-5 个家庭用户）
// 返回每个用户的：累计新学/复习、已学词数、今日到期复习数、惩罚中词数、最近学习日期
export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const adminUsername = searchParams.get('adminUsername');
    const today = searchParams.get('today'); // YYYY-MM-DD，由前端按"凌晨4点分界的学习日"计算

    if (!adminUsername) {
      return NextResponse.json({ error: '需要管理员权限' }, { status: 403 });
    }

    const db = getDB();

    // 验证管理员权限
    const admin = await db
      .prepare('SELECT is_admin FROM users WHERE username = ?')
      .bind(adminUsername)
      .first();

    if (!admin || (admin as any).is_admin !== 1) {
      return NextResponse.json({ error: '需要管理员权限' }, { status: 403 });
    }

    const todayStr = today || new Date().toISOString().slice(0, 10);

    // 全部词库总量（所有分类），用于"已学 x / 总 y"展示
    const totalResult = await db
      .prepare('SELECT COUNT(*) as n FROM vocab_words')
      .first();
    const totalWords = Number((totalResult as any)?.n ?? 0);

    // 每个用户一行聚合（相关子查询；用户个位数，足够快）
    const result = await db
      .prepare(`
        SELECT
          u.id,
          u.username,
          COALESCE((SELECT SUM(new_count) FROM study_stats WHERE username = u.username), 0) AS total_new,
          COALESCE((SELECT SUM(review_count) FROM study_stats WHERE username = u.username), 0) AS total_review,
          (SELECT MAX(date) FROM study_stats WHERE username = u.username) AS last_study,
          (SELECT COUNT(*) FROM user_progress WHERE username = u.username AND state != 'new') AS learned_words,
          (SELECT COUNT(*) FROM user_progress WHERE username = u.username AND state != 'new' AND next_review IS NOT NULL AND substr(next_review, 1, 10) <= ?) AS due_today,
          (SELECT COUNT(*) FROM user_progress WHERE username = u.username AND in_penalty = 1) AS penalty_words
        FROM users u
        WHERE u.username NOT LIKE 'anon:%'
        ORDER BY u.id ASC
      `)
      .bind(todayStr)
      .all();

    return NextResponse.json({ overview: result.results, totalWords });
  } catch (error) {
    console.error('Error fetching admin overview:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
