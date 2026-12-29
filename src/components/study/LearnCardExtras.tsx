'use client';

import type { VocabWord } from '@/lib/types';

interface LearnCardExtrasProps {
  word: VocabWord;
  /** compact=true 用于答题反馈区：条目数与字号收敛，避免占满手机屏幕 */
  compact?: boolean;
}

/**
 * 学习卡扩展信息：核心搭配 / 词形变化 / 辨析考点。
 * 三个板块顺序固定，视觉层级只有一处（📌 核心搭配用实底胶囊），其余保持轻量。
 */
export function LearnCardExtras({ word, compact = false }: LearnCardExtrasProps) {
  const collocations = word.collocations ?? [];
  const wordForms = word.word_forms ?? [];
  const usageNote = word.usage_note ?? '';

  if (collocations.length === 0 && wordForms.length === 0 && !usageNote) {
    return null;
  }

  const shownCollocations = compact ? collocations.slice(0, 2) : collocations;
  const shownWordForms = compact ? wordForms.slice(0, 3) : wordForms;

  return (
    <div className={`w-full text-left ${compact ? 'space-y-2' : 'mt-5 space-y-3'}`}>
      {shownCollocations.length > 0 && (
        <div>
          <div className={`font-semibold text-indigo-400 mb-1.5 ${compact ? 'text-[11px]' : 'text-xs'}`}>
            📌 核心搭配
          </div>
          <div className="flex flex-wrap gap-1.5">
            {shownCollocations.map((c, i) => (
              <span
                key={`${c.en}-${i}`}
                className={`inline-flex items-baseline gap-1.5 rounded-full bg-indigo-50 border border-indigo-100 text-indigo-900 ${
                  compact ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-sm'
                }`}
              >
                <span className="font-semibold">{c.en}</span>
                <span className="text-indigo-400 font-normal">{c.cn}</span>
              </span>
            ))}
          </div>
          {compact && collocations.length > shownCollocations.length && (
            <span className="mt-1 block text-[10px] text-indigo-300">还有 {collocations.length - shownCollocations.length} 组搭配</span>
          )}
        </div>
      )}

      {shownWordForms.length > 0 && (
        <div>
          <div className={`font-semibold text-violet-600 mb-1.5 ${compact ? 'text-xs' : 'text-sm'}`}>
            🔄 词形变化
          </div>
          <div className="flex flex-wrap gap-2">
            {shownWordForms.map((f, i) => (
              <span
                key={`${f.form}-${i}`}
                className={`inline-flex items-center gap-1.5 rounded-lg bg-violet-50/70 border border-violet-200 text-indigo-950 ${
                  compact ? 'px-2 py-1 text-sm' : 'px-3 py-1.5 text-base'
                }`}
              >
                <span className={`rounded bg-violet-100 px-1.5 py-0.5 font-semibold text-violet-700 ${compact ? 'text-[11px]' : 'text-xs'}`}>
                  {f.label}
                </span>
                <span className="font-bold">{f.form}</span>
                {f.cn && <span className={`text-indigo-500 font-normal ${compact ? 'text-xs' : 'text-sm'}`}>{f.cn}</span>}
              </span>
            ))}
          </div>
          {compact && wordForms.length > shownWordForms.length && (
            <span className="mt-1 block text-[10px] text-indigo-300">还有 {wordForms.length - shownWordForms.length} 组词形</span>
          )}
        </div>
      )}

      {usageNote && (
        <div
          className={`rounded-lg bg-amber-50 border border-amber-100 text-amber-800 leading-relaxed ${
            compact ? 'px-2.5 py-1.5 text-[11px]' : 'px-3 py-2 text-xs'
          }`}
        >
          💡 辨析 / 考点：{usageNote}
        </div>
      )}
    </div>
  );
}
