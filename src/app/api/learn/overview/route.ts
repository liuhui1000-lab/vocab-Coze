import { NextResponse } from 'next/server';
import { getDB } from '@/lib/db-helpers';
import { verifySessionToken, getCookieFromRequest, SESSION_COOKIE, verifyDeviceToken, DEVICE_COOKIE } from '@/lib/auth';
import { normalizeTier } from '@/lib/vocab-schema';
import type { WordTier } from '@/lib/vocab-schema';

// GET - 学情总览（登录用户或匿名设备用户均可访问；按 cookie 身份解析）
// 返回：全局汇总、各分类明细、全部学习过的词（供词表/巩固视图使用，可选 ?includeWords=1）
export async function GET(request: Request) {
  try {
    const db = getDB();
    const { searchParams } = new URL(request.url);
    const today = searchParams.get('today') || new Date().toISOString().slice(0, 10);
    const includeWords = searchParams.get('includeWords') === '1';

    // 身份：会话 cookie 优先，其次匿名设备 cookie
    const session = await verifySessionToken(getCookieFromRequest(request, SESSION_COOKIE));
    let userId: number | null = null;
    if (session) {
      const u = await db.prepare('SELECT id FROM users WHERE id = ?').bind(session.uid).first();
      if (u) userId = session.uid;
    }
    if (userId == null) {
      const device = await verifyDeviceToken(getCookieFromRequest(request, DEVICE_COOKIE));
      if (device) {
        const u = await db.prepare('SELECT id, is_admin FROM users WHERE id = ?').bind(device.uid).first();
        if (u && (u as any).is_admin !== 1) userId = device.uid;
      }
    }

    if (userId == null) {
      return NextResponse.json({ error: '未登录' }, { status: 401 });
    }

    // 1) 分类列表（未解锁的也包含，is_active 控制是否学习）
    const semestersResult = await db
      .prepare('SELECT id, name, slug, description, is_active FROM semesters ORDER BY "order" ASC, id ASC')
      .all<any>();

    // 2) 每个分类的词数
    const wordCountsResult = await db
      .prepare(`
        SELECT semester_id,
               COUNT(*) AS total,
               SUM(CASE WHEN w.meaning IS NOT NULL AND TRIM(w.meaning) != '' THEN 1 ELSE 0 END) AS active_total
        FROM vocab_words w GROUP BY semester_id
      `)
      .all<any>();
    const wordCountMap = new Map<number, { total: number; active_total: number }>();
    for (const r of wordCountsResult.results || []) {
      wordCountMap.set(Number(r.semester_id), { total: Number(r.total || 0), active_total: Number(r.active_total || 0) });
    }

    // 3) 学习进度（user_progress）
    const progressResult = await db
      .prepare(`
        SELECT p.word_id, p.semester_id, p.state, p.next_review, p.in_penalty, p.penalty_progress, p.failure_count,
               w.word, w.meaning, COALESCE(NULLIF(w.tier, ''), 'high') AS tier
        FROM user_progress p
        JOIN vocab_words w ON w.id = p.word_id
        WHERE p.username = (SELECT username FROM users WHERE id = ?)
      `)
      .bind(userId)
      .all<any>();
    const progressRows = progressResult.results || [];

    // 3.5) 全库按考频层级统计词数（口径与 serializeVocabRow 完全一致）
    const tierTotalsResult = await db
      .prepare(`
        SELECT COALESCE(NULLIF(tier, ''), 'high') AS tier, COUNT(*) AS total
        FROM vocab_words
        GROUP BY COALESCE(NULLIF(tier, ''), 'high')
      `)
      .all<any>();

    // 4) 累计统计（study_stats）
    const statsResult = await db
      .prepare(`
        SELECT semester_id,
               COALESCE(SUM(new_count), 0) AS new_count,
               COALESCE(SUM(review_count), 0) AS review_count,
               MAX(date) AS last_study
        FROM study_stats
        WHERE username = (SELECT username FROM users WHERE id = ?)
        GROUP BY semester_id
      `)
      .bind(userId)
      .all<any>();
    const statsMap = new Map<number, { new_count: number; review_count: number; last_study: string | null }>();
    for (const r of statsResult.results || []) {
      statsMap.set(Number(r.semester_id), {
        new_count: Number(r.new_count || 0),
        review_count: Number(r.review_count || 0),
        last_study: r.last_study || null,
      });
    }

    // 汇总
    const semesterRows = semestersResult.results || [];
    const bySemester = new Map<number, any>();
    for (const s of semesterRows) {
      const counts = wordCountMap.get(Number(s.id)) || { total: 0, active_total: 0 };
      bySemester.set(Number(s.id), {
        id: Number(s.id),
        name: s.name,
        slug: s.slug,
        is_active: Number(s.is_active) === 1,
        total_words: counts.total,
        active_words: counts.active_total,
        learned: 0,
        due_today: 0,
        penalty: 0,
        new_count: 0,
        review_count: 0,
        last_study: null,
      });
    }
    let learnedTotal = 0;
    let dueTotal = 0;
    let penaltyTotal = 0;
    let newTotal = 0;
    let reviewTotal = 0;
    let lastStudy: string | null = null;
    for (const p of progressRows) {
      const agg = bySemester.get(Number(p.semester_id));
      if (p.state !== 'new') {
        learnedTotal++;
        if (agg) agg.learned++;
        if (p.next_review && String(p.next_review).slice(0, 10) <= today) {
          dueTotal++;
          if (agg) agg.due_today++;
        }
      }
      if (Number(p.in_penalty) === 1) {
        penaltyTotal++;
        if (agg) agg.penalty++;
      }
    }
    for (const [sid, st] of statsMap) {
      const agg = bySemester.get(sid);
      newTotal += st.new_count;
      reviewTotal += st.review_count;
      if (st.last_study && (!lastStudy || st.last_study > lastStudy)) lastStudy = st.last_study;
      if (agg) {
        agg.new_count = st.new_count;
        agg.review_count = st.review_count;
        agg.last_study = st.last_study;
      }
    }

    // 按考频层级聚合（总词数来自词表，学习数据来自当前用户进度）
    const byTierMap = new Map<
      WordTier,
      { tier: WordTier; total_words: number; learned: number; due_today: number; penalty: number }
    >([
      ['high', { tier: 'high', total_words: 0, learned: 0, due_today: 0, penalty: 0 }],
      ['mid', { tier: 'mid', total_words: 0, learned: 0, due_today: 0, penalty: 0 }],
      ['low', { tier: 'low', total_words: 0, learned: 0, due_today: 0, penalty: 0 }],
    ]);

    for (const r of tierTotalsResult.results || []) {
      const t = normalizeTier(r.tier, 'high');
      const agg = byTierMap.get(t);
      if (agg) agg.total_words += Number(r.total || 0);
    }

    for (const p of progressRows) {
      const t = normalizeTier(p.tier, 'high');
      const agg = byTierMap.get(t);
      if (!agg) continue;
      if (p.state !== 'new') {
        agg.learned++;
        if (p.next_review && String(p.next_review).slice(0, 10) <= today) agg.due_today++;
      }
      if (Number(p.in_penalty) === 1) agg.penalty++;
    }

    const overview = {
      total_words: Array.from(wordCountMap.values()).reduce((a, b) => a + b.total, 0),
      learned: learnedTotal,
      due_today: dueTotal,
      penalty: penaltyTotal,
      new_count: newTotal,
      review_count: reviewTotal,
      last_study: lastStudy,
      by_semester: Array.from(bySemester.values()),
      by_tier: (['high', 'mid', 'low'] as WordTier[]).map((t) => byTierMap.get(t)!),
    };

    const payload: any = { overview };
    if (includeWords) {
      payload.words = progressRows
        .filter((p) => p.state !== 'new')
        .map((p) => ({
          word_id: Number(p.word_id),
          semester_id: Number(p.semester_id),
          word: p.word,
          meaning: p.meaning,
          tier: normalizeTier(p.tier, 'high'),
          state: p.state,
          due: !!(p.next_review && String(p.next_review).slice(0, 10) <= today),
          penalty: Number(p.in_penalty) === 1,
        }));
    }
    return NextResponse.json(payload);
  } catch (error) {
    console.error('Error fetching learn overview:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
