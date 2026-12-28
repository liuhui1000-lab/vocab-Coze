'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { TIER_CONFIG, WORD_TIERS, type WordTier } from '@/lib/vocab-schema';

interface SemesterStat {
  id: number;
  name: string;
  slug: string;
  is_active: boolean;
  total_words: number;
  active_words: number;
  learned: number;
  due_today: number;
  penalty: number;
  new_count: number;
  review_count: number;
  last_study: string | null;
}

interface Overview {
  total_words: number;
  learned: number;
  due_today: number;
  penalty: number;
  new_count: number;
  review_count: number;
  last_study: string | null;
  by_semester: SemesterStat[];
  by_tier?: TierStat[];
}

// 按考频分档的掌握情况（接口未下发时该卡片整体隐藏）
interface TierStat {
  tier: WordTier;
  total_words: number;
  learned: number;
  due_today: number;
  penalty: number;
}

const SESSION_KEY = 'vocab_overview';

function todayStr() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

// 简单的环形进度
function Ring({ value, total }: { value: number; total: number }) {
  const pct = total > 0 ? Math.round((value / total) * 100) : 0;
  const r = 34;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative w-24 h-24">
      <svg viewBox="0 0 88 88" className="w-24 h-24 -rotate-90">
        <circle cx="44" cy="44" r={r} fill="none" stroke="#E0E7FF" strokeWidth="8" />
        <circle
          cx="44"
          cy="44"
          r={r}
          fill="none"
          stroke="#4F46E5"
          strokeWidth="8"
          strokeLinecap="round"
          strokeDasharray={`${(pct / 100) * c} ${c}`}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-lg font-bold text-indigo-700">{pct}%</span>
        <span className="text-[10px] text-indigo-400">已学习</span>
      </div>
    </div>
  );
}

export default function LearnOverviewPage() {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    async function load() {
      try {
        const res = await fetch(`/api/learn/overview?today=${todayStr()}`, { cache: 'no-store' });
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error || '加载失败');
        if (alive) setOverview(data.overview);
      } catch (e: any) {
        if (alive) setError(e?.message || '加载失败');
      } finally {
        if (alive) setLoading(false);
      }
    }
    load();
    return () => {
      alive = false;
    };
  }, []);

  const handleLogout = async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } catch {}
    localStorage.removeItem('vocab_username');
    localStorage.removeItem('vocab_is_admin');
    localStorage.removeItem(SESSION_KEY);
    window.location.href = '/';
  };

  return (
    <div className="min-h-screen p-3" style={{ background: 'linear-gradient(to bottom, #EEF2FF, #fff)' }}>
      <div className="max-w-lg mx-auto space-y-3">
        <div className="flex items-center justify-between py-3">
          <Link href="/" className="text-sm text-indigo-500 hover:text-indigo-700">
            ← 返回学习
          </Link>
          <h1 className="text-lg font-bold text-indigo-600">📊 学情总览</h1>
          <button onClick={handleLogout} className="text-xs text-gray-400 hover:text-red-500">
            退出
          </button>
        </div>

        {loading && (
          <div className="text-center py-10 text-indigo-400">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-indigo-500 mx-auto"></div>
            <p className="mt-3 text-sm">加载中...</p>
          </div>
        )}

        {!loading && error && (
          <div className="bg-white rounded-2xl p-6 text-center text-red-500 border border-red-100">
            {error}
            <div className="mt-3">
              <Link href="/" className="text-indigo-500 text-sm underline">
                回到登录页
              </Link>
            </div>
          </div>
        )}

        {!loading && !error && overview && (
          <>
            {/* 汇总卡片 */}
            <div className="bg-white rounded-2xl shadow-sm border border-indigo-100 p-4 flex items-center gap-4">
              <Ring value={overview.learned} total={overview.total_words} />
              <div className="flex-1 grid grid-cols-2 gap-2 text-center">
                <div className="bg-indigo-50 rounded-xl py-2">
                  <div className="text-xl font-bold text-indigo-700">{overview.learned}</div>
                  <div className="text-[11px] text-indigo-400">已学习</div>
                </div>
                <div className="bg-amber-50 rounded-xl py-2">
                  <div className="text-xl font-bold text-amber-600">{overview.due_today}</div>
                  <div className="text-[11px] text-amber-500">今日待复习</div>
                </div>
                <div className="bg-red-50 rounded-xl py-2">
                  <div className="text-xl font-bold text-red-500">{overview.penalty}</div>
                  <div className="text-[11px] text-red-400">惩罚中</div>
                </div>
                <div className="bg-green-50 rounded-xl py-2">
                  <div className="text-xl font-bold text-green-600">{overview.total_words}</div>
                  <div className="text-[11px] text-green-500">词库总量</div>
                </div>
              </div>
            </div>

            {/* 累计 */}
            <div className="bg-white rounded-2xl shadow-sm border border-indigo-100 p-4">
              <h2 className="font-semibold text-indigo-700 mb-2 text-sm">累计学习</h2>
              <div className="grid grid-cols-3 gap-2 text-center">
                <div>
                  <div className="text-lg font-bold text-indigo-700">{overview.new_count}</div>
                  <div className="text-[11px] text-indigo-400">新学词次</div>
                </div>
                <div>
                  <div className="text-lg font-bold text-indigo-700">{overview.review_count}</div>
                  <div className="text-[11px] text-indigo-400">复习词次</div>
                </div>
                <div>
                  <div className="text-sm font-bold text-indigo-700 mt-1">
                    {overview.last_study ? overview.last_study.slice(0, 10) : '—'}
                  </div>
                  <div className="text-[11px] text-indigo-400">最近学习日</div>
                </div>
              </div>
            </div>

            {/* 按考频掌握进度 */}
            {overview.by_tier && overview.by_tier.length > 0 && (
              <div className="bg-white rounded-2xl shadow-sm border border-indigo-100 p-4">
                <h2 className="font-semibold text-indigo-700 mb-3 text-sm">按考频掌握进度</h2>
                <div className="space-y-3">
                  {WORD_TIERS.map((tier) => {
                    const stat = overview.by_tier?.find((t) => t.tier === tier);
                    if (!stat) return null;
                    const cfg = TIER_CONFIG[tier];
                    const pct =
                      stat.total_words > 0
                        ? Math.min(100, Math.round((stat.learned / stat.total_words) * 100))
                        : 0;
                    return (
                      <div key={tier}>
                        <div className="flex items-center justify-between text-sm">
                          <span className="font-medium text-indigo-800">
                            {cfg.label}
                            <span className="ml-1 text-[10px] font-normal text-indigo-400">{cfg.goalLabel}</span>
                          </span>
                          <span className="text-indigo-400 text-xs">
                            {stat.learned}/{stat.total_words}
                            {stat.due_today > 0 && (
                              <span className="text-amber-500"> · 待复习{stat.due_today}</span>
                            )}
                            {stat.penalty > 0 && <span className="text-red-400"> · 惩罚{stat.penalty}</span>}
                          </span>
                        </div>
                        <div className="h-2 bg-indigo-50 rounded-full mt-1 overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all ${cfg.barColorClass}`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* 分类明细 */}
            <div className="bg-white rounded-2xl shadow-sm border border-indigo-100 p-4">
              <h2 className="font-semibold text-indigo-700 mb-3 text-sm">各分类明细</h2>
              <div className="space-y-3">
                {overview.by_semester
                  .filter((s) => s.total_words > 0)
                  .map((s) => {
                    const pct = s.total_words > 0 ? Math.min(100, Math.round((s.learned / s.total_words) * 100)) : 0;
                    return (
                      <div key={s.id}>
                        <div className="flex items-center justify-between text-sm">
                          <span className="font-medium text-indigo-800">{s.name}</span>
                          <span className="text-indigo-400 text-xs">
                            {s.learned}/{s.total_words}
                            {s.due_today > 0 && <span className="text-amber-500"> · 待复习{s.due_today}</span>}
                            {s.penalty > 0 && <span className="text-red-400"> · 惩罚{s.penalty}</span>}
                          </span>
                        </div>
                        <div className="h-2 bg-indigo-50 rounded-full mt-1 overflow-hidden">
                          <div className="h-full bg-indigo-500 rounded-full transition-all" style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                    );
                  })}
                {overview.by_semester.filter((s) => s.total_words > 0).length === 0 && (
                  <p className="text-sm text-indigo-400 text-center py-4">暂无分类数据</p>
                )}
              </div>
            </div>

            <Link
              href="/"
              className="block w-full py-4 text-center bg-indigo-600 text-white rounded-2xl font-semibold hover:bg-indigo-700 transition-all"
            >
              继续学习 →
            </Link>
          </>
        )}
      </div>
    </div>
  );
}
