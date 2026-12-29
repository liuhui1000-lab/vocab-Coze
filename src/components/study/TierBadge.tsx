'use client';

import { TIER_CONFIG, WORD_TIERS, normalizeTier, type WordTier } from '@/lib/vocab-schema';

/** 统计筛选条需要的最小词条信息（VocabWord / WordWithProgress 均可传入） */
export interface TierStatWord {
  tier: WordTier;
  progress?: { state?: string } | null;
}

interface TierBadgeProps {
  tier: WordTier;
  /** compact=true：用于列表行内联的小徽章（只显示「高频/中频/低频」） */
  compact?: boolean;
}

/**
 * 考频档位徽章。颜色/描边完全取自 TIER_CONFIG[tier].badgeClass，
 * 保证徽章与统计进度条、筛选按钮三处颜色语言一致。
 */
export function TierBadge({ tier, compact = false }: TierBadgeProps) {
  const cfg = TIER_CONFIG[normalizeTier(tier)];

  if (compact) {
    return (
      <span
        className={`inline-flex shrink-0 items-center rounded-full border px-1.5 py-0.5 text-[10px] font-medium leading-none ${cfg.badgeClass}`}
      >
        {cfg.shortLabel}
      </span>
    );
  }

  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full border px-2.5 py-1 text-xs font-medium leading-none ${cfg.badgeClass}`}
    >
      {cfg.label}
    </span>
  );
}

interface TierFilterBarProps {
  /** 用于统计的词条集合（通常传入 allWords，与当前考频筛选无关） */
  words: TierStatWord[];
  selectedTiers: WordTier[];
  /** 切换某一档 */
  onToggle: (tier: WordTier) => void;
  /** 恢复全选三档 */
  onSelectAll: () => void;
}

/**
 * 三档考频筛选条。每档显示「已学/总数」。
 * 交互约定：若当前只剩 1 档选中，再点击它即恢复全选三档 —— 绝不出现 0 选空态。
 */
export function TierFilterBar({ words, selectedTiers, onToggle, onSelectAll }: TierFilterBarProps) {
  const tiers = WORD_TIERS.map(tier => {
    const tierWords = words.filter(w => normalizeTier(w.tier) === tier);
    return {
      tier,
      cfg: TIER_CONFIG[tier],
      total: tierWords.length,
      learned: tierWords.filter(w => w.progress && w.progress.state !== 'new').length,
    };
  });

  const handleClick = (tier: WordTier) => {
    // 只剩最后一档时点击它 → 恢复全选，避免出现「没有选中任何档」的空态
    if (selectedTiers.length === 1 && selectedTiers[0] === tier) {
      onSelectAll();
      return;
    }
    onToggle(tier);
  };

  return (
    <div className="bg-white rounded-xl p-2.5 shadow-sm border border-indigo-100">
      <div className="flex items-center justify-between mb-1.5">
        <div className="flex items-center gap-2 min-w-0">
          <h2 className="font-semibold text-indigo-700 text-xs">考频范围</h2>
          <span className="text-[10px] text-indigo-400 truncate">
            {selectedTiers.length >= WORD_TIERS.length
              ? '三档全选'
              : `已选 ${selectedTiers.length} 档`}
          </span>
        </div>
        <button
          type="button"
          onClick={onSelectAll}
          className="text-[11px] text-indigo-500 hover:text-indigo-700 underline-offset-2 hover:underline cursor-pointer shrink-0"
        >
          全选
        </button>
      </div>
      <div className="grid grid-cols-3 gap-1.5">
        {tiers.map(({ tier, cfg, total, learned }) => {
          const active = selectedTiers.includes(tier);
          const onlyOneLeft = selectedTiers.length === 1 && selectedTiers[0] === tier;
          return (
            <button
              key={tier}
              type="button"
              onClick={() => handleClick(tier)}
              title={onlyOneLeft ? '点击恢复全选三档' : `${cfg.label} · ${cfg.goalLabel}`}
              className={`rounded-lg border px-2 py-1.5 flex items-baseline justify-between gap-1 transition-colors active:scale-[0.98] cursor-pointer ${
                active ? cfg.activeChipClass : 'bg-white border-indigo-200 text-indigo-500 hover:bg-indigo-50'
              }`}
            >
              <span className={`text-xs font-medium ${active ? 'text-white' : 'text-indigo-600'}`}>{cfg.shortLabel}</span>
              <span className={`text-[10px] tabular-nums ${active ? 'text-white/85' : 'text-indigo-400'}`}>
                {learned}/{total}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
