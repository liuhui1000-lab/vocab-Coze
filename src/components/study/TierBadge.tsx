'use client';

import { useEffect, useState } from 'react';
import { TIER_CONFIG, WORD_TIERS, normalizeTier, type WordTier } from '@/lib/vocab-schema';

/** 统计筛选条需要的最小词条信息（VocabWord / WordWithProgress 均可传入） */
export interface TierStatWord {
  tier: WordTier;
  progress?: { state?: string } | null;
}

interface TierGuideDetail {
  scope: string;
  goal: string;
  newFlow: string;
  reviewFlow: string;
  penalty: string;
  schedule: string;
  cardClass: string;
  accentText: string;
  dotClass: string;
}

const TIER_GUIDE_DETAILS: Record<WordTier, TierGuideDetail> = {
  high: {
    scope: '考纲星号高频词（*** / ** / *）、基础核心词及小学常用词',
    goal: '听、说、读、写「四会」全掌握，能准确拼写、辨析用法，并掌握常用固定搭配与词形变化。',
    newFlow: '识记卡片 → 释义选择 → 拼写默写',
    reviewFlow: '释义选择 → 拼写默写（间隔 ≥ 3 天且有题时，触发词形转换 / 高频搭配深度复习）',
    penalty: '须连续答对 3 次拼写才算通过（中途答错会重新计数）',
    schedule: '新词首次间隔 3 天；答错时熟悉度降幅较大，缩短间隔优先巩固',
    cardClass: 'bg-rose-50/70 border-rose-200',
    accentText: 'text-rose-700',
    dotClass: 'bg-rose-500',
  },
  mid: {
    scope: '考纲无星词、课标三级 / 教学基本要求词汇等进阶词',
    goal: '能在句子语境中辨析词义并掌握常见词形转换；不要求死磕整词拼写默写。',
    newFlow: '有词形题：识记卡片 → 语境辨义 → 词形转换；无词形题：识记卡片 → 语境辨义（精编辨析题为语境选词）',
    reviewFlow: '语境辨义 / 语境选词（有词形题时加测词形转换）',
    penalty: '须累计答对 2 次对应考核题型（词形转换 / 语境辨义 / 释义选择）方可过关',
    schedule: '新词首次间隔 3 天；按 SM-2 曲线安排复习巩固',
    cardClass: 'bg-amber-50/70 border-amber-200',
    accentText: 'text-amber-800',
    dotClass: 'bg-amber-500',
  },
  low: {
    scope: '阅读拓展词、专有名词、文化 / 附录识读词及手册外待归档词',
    goal: '阅读时「见词识义」即可，免拼写、免词形转换，把精力集中留给高频核心词。',
    newFlow: '识记卡片 → 释义选择',
    reviewFlow: '释义选择（快速确认词义）',
    penalty: '答对 1 次释义选择即通过',
    schedule: '新词首次间隔 4 天；答错降幅较轻，避免挤占高频词复习配额',
    cardClass: 'bg-emerald-50/70 border-emerald-200',
    accentText: 'text-emerald-800',
    dotClass: 'bg-emerald-500',
  },
};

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

interface TierGuideModalProps {
  open: boolean;
  focusTier: WordTier | null;
  onSelectTier: (tier: WordTier | null) => void;
  onClose: () => void;
}

function TierGuideModal({ open, focusTier, onSelectTier, onClose }: TierGuideModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const visibleTiers = focusTier ? [focusTier] : WORD_TIERS;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="tier-guide-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md max-h-[85vh] flex flex-col bg-white rounded-2xl shadow-xl border border-indigo-100 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 标题栏 */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-indigo-100 bg-indigo-50/50 shrink-0">
          <div>
            <h3 id="tier-guide-title" className="text-sm font-bold text-indigo-800">
              考频分层掌握要求与考核方法
            </h3>
            <p className="text-[11px] text-indigo-400 mt-0.5">
              精准分配精力，不同考频采用不同考核标准
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭"
            className="w-7 h-7 rounded-full flex items-center justify-center text-indigo-400 hover:bg-indigo-100 hover:text-indigo-700 cursor-pointer text-base leading-none"
          >
            ×
          </button>
        </div>

        {/* 切换标签：全部 / 高频 / 中频 / 低频 */}
        <div className="px-4 pt-3 pb-1 flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => onSelectTier(null)}
            className={`px-2.5 py-1 rounded-full text-xs font-medium border transition-colors cursor-pointer ${
              focusTier === null
                ? 'bg-indigo-500 text-white border-indigo-500'
                : 'bg-white text-indigo-600 border-indigo-200 hover:bg-indigo-50'
            }`}
          >
            全部对比
          </button>
          {WORD_TIERS.map((t) => {
            const cfg = TIER_CONFIG[t];
            const active = focusTier === t;
            return (
              <button
                key={t}
                type="button"
                onClick={() => onSelectTier(t)}
                className={`px-2.5 py-1 rounded-full text-xs font-medium border transition-colors cursor-pointer ${
                  active
                    ? cfg.activeChipClass
                    : 'bg-white text-indigo-600 border-indigo-200 hover:bg-indigo-50'
                }`}
              >
                {cfg.shortLabel}
              </button>
            );
          })}
        </div>

        {/* 详情内容 */}
        <div className="px-4 py-2.5 space-y-2.5 overflow-y-auto flex-1">
          {visibleTiers.map((t) => {
            const cfg = TIER_CONFIG[t];
            const detail = TIER_GUIDE_DETAILS[t];
            return (
              <div
                key={t}
                className={`rounded-xl border p-3 space-y-2 ${detail.cardClass}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className={`w-2 h-2 rounded-full shrink-0 ${detail.dotClass}`} />
                    <span className={`text-sm font-bold ${detail.accentText}`}>{cfg.label}</span>
                  </div>
                  <span className={`text-[11px] font-medium px-2 py-0.5 rounded-full border ${cfg.badgeClass}`}>
                    {cfg.goalLabel}
                  </span>
                </div>

                <dl className="space-y-1.5 text-xs text-slate-700 leading-relaxed">
                  <div>
                    <dt className="inline font-semibold text-slate-800">适用范围：</dt>
                    <dd className="inline">{detail.scope}</dd>
                  </div>
                  <div>
                    <dt className="inline font-semibold text-slate-800">掌握要求：</dt>
                    <dd className="inline">{detail.goal}</dd>
                  </div>
                  <div>
                    <dt className="inline font-semibold text-slate-800">新词考核：</dt>
                    <dd className="inline">{detail.newFlow}</dd>
                  </div>
                  <div>
                    <dt className="inline font-semibold text-slate-800">复习考核：</dt>
                    <dd className="inline">{detail.reviewFlow}</dd>
                  </div>
                  <div>
                    <dt className="inline font-semibold text-slate-800">答错加固：</dt>
                    <dd className="inline">{detail.penalty}</dd>
                  </div>
                  <div>
                    <dt className="inline font-semibold text-slate-800">复习节奏：</dt>
                    <dd className="inline">{detail.schedule}</dd>
                  </div>
                </dl>
              </div>
            );
          })}

          <div className="rounded-xl bg-indigo-50/70 border border-indigo-100 px-3 py-2 text-[11px] text-indigo-600 leading-relaxed space-y-1">
            <div className="font-semibold text-indigo-700">📌 答错订正与防盲猜规则</div>
            <div>• 默写 / 词形转换答错：须当场手打订正 1 遍（禁粘贴，不计入巩固次数）才能继续。</div>
            <div>• 选择题答错：阅读解析 2–3 秒后，点击绿色正确项（或按对应数字键）确认记住。</div>
            <div>• 同一单词本轮累计答错 ≥ 2 次：下次出现前会先回到「识记卡」帮你复习一遍，再重新测试。</div>
          </div>

          <p className="text-[11px] text-indigo-400 leading-relaxed pt-0.5 pb-1">
            投放顺序：每轮学习严格按「高频 → 中频 → 低频」优先级抽取单词，并受每日新词上限与复习上限控制。
          </p>
        </div>

        {/* 底部按钮 */}
        <div className="px-4 py-2.5 border-t border-indigo-100 bg-white shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="w-full py-2 rounded-xl bg-indigo-500 text-white text-sm font-medium hover:bg-indigo-600 transition-colors cursor-pointer"
          >
            知道了
          </button>
        </div>
      </div>
    </div>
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
  const [guideOpen, setGuideOpen] = useState(false);
  const [focusTier, setFocusTier] = useState<WordTier | null>(null);

  const openGuide = (tier: WordTier | null) => {
    setFocusTier(tier);
    setGuideOpen(true);
  };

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
          <button
            type="button"
            onClick={() => openGuide(null)}
            className="text-[10px] text-indigo-500 hover:text-indigo-700 underline underline-offset-2 decoration-indigo-300 cursor-pointer shrink-0"
          >
            掌握要求说明
          </button>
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
            <div key={tier} className="flex flex-col items-center gap-1 min-w-0">
              <button
                type="button"
                onClick={() => handleClick(tier)}
                title={onlyOneLeft ? '点击恢复全选三档' : `${cfg.label} · ${cfg.goalLabel}`}
                className={`w-full rounded-lg border px-2 py-1.5 flex items-baseline justify-between gap-1 transition-colors active:scale-[0.98] cursor-pointer ${
                  active ? cfg.activeChipClass : 'bg-white border-indigo-200 text-indigo-500 hover:bg-indigo-50'
                }`}
              >
                <span className={`text-xs font-medium ${active ? 'text-white' : 'text-indigo-600'}`}>{cfg.shortLabel}</span>
                <span className={`text-[10px] tabular-nums ${active ? 'text-white/85' : 'text-indigo-400'}`}>
                  {learned}/{total}
                </span>
              </button>
              <button
                type="button"
                onClick={() => openGuide(tier)}
                className="text-[10px] leading-none text-indigo-400 hover:text-indigo-600 underline decoration-dotted underline-offset-2 cursor-pointer truncate max-w-full"
              >
                {cfg.goalLabel}
              </button>
            </div>
          );
        })}
      </div>

      <TierGuideModal
        open={guideOpen}
        focusTier={focusTier}
        onSelectTier={setFocusTier}
        onClose={() => setGuideOpen(false)}
      />
    </div>
  );
}
