'use client';

import type { SessionWord } from '@/lib/types';
import type { ContextQuizQuestion } from '@/lib/tier-engine';
import { playWord } from '@/lib/vocab-utils';
import { LearnCardExtras } from './LearnCardExtras';

interface ContextQuizCardProps {
  question: ContextQuizQuestion;
  /** 已选择的选项；null 表示尚未作答 */
  selectedOption: string | null;
  onSelect: (option: string) => void;
  word: SessionWord;
  /** 答错后阅读冷却是否结束（未结束时正确项不可点确认） */
  confirmUnlocked?: boolean;
  /** 答错后是否已点击绿色正确项完成确认 */
  wrongConfirmed?: boolean;
  onConfirmCorrect?: () => void;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * 语境辨析卡：
 * - highlight_meaning（默认自动题）：完整英文句中高亮目标词/变形，4 个中文释义选项，零歧义
 * - cloze_word（白名单精编题）：英文句挖空 + 4 个英文词/短语选项
 */
export function ContextQuizCard({
  question,
  selectedOption,
  onSelect,
  word,
  confirmUnlocked = false,
  wrongConfirmed = false,
  onConfirmCorrect,
}: ContextQuizCardProps) {
  const answered = selectedOption !== null;
  const isCorrect = answered && selectedOption === question.correctAnswer;
  const isHighlightMode = question.subType === 'highlight_meaning';

  const renderSentence = () => {
    if (isHighlightMode && question.highlightToken) {
      const re = new RegExp(`(?<![A-Za-z])(${escapeRegExp(question.highlightToken)})(?![A-Za-z])`, 'gi');
      const chunks = question.sentence.split(re);
      const tokenLower = question.highlightToken.toLowerCase();
      return chunks.map((chunk, i) => {
        if (chunk.toLowerCase() === tokenLower) {
          const highlightCls = answered
            ? isCorrect
              ? 'bg-green-100 text-green-800 ring-1 ring-green-300'
              : 'bg-red-100 text-red-700 ring-1 ring-red-300'
            : 'bg-amber-100 text-amber-900 ring-1 ring-amber-300';
          return (
            <span
              key={`hl-${i}`}
              className={`inline-block mx-0.5 px-1.5 rounded font-semibold ${highlightCls}`}
            >
              {chunk}
            </span>
          );
        }
        return <span key={`tx-${i}`}>{chunk}</span>;
      });
    }

    const parts = question.sentence.split('______');
    const slot = answered ? (
      <span
        className={`inline-block mx-1 px-1.5 rounded font-semibold ${
          isCorrect ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'
        }`}
      >
        {question.fillDisplay}
      </span>
    ) : (
      <span className="inline-block mx-1 min-w-[4.5rem] border-b-2 border-dashed border-indigo-300 align-middle" />
    );

    return parts.map((part, i) => (
      <span key={`part-${i}`}>
        {part}
        {i < parts.length - 1 && slot}
      </span>
    ));
  };

  return (
    <div className="w-full mt-4 space-y-3">
      {/* 题型标签 */}
      <div className="flex justify-center">
        <span
          className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-medium border ${
            isHighlightMode
              ? 'bg-amber-50 text-amber-700 border-amber-200'
              : 'bg-indigo-50 text-indigo-700 border-indigo-100'
          }`}
        >
          {isHighlightMode ? '📖 语境辨义' : '🧩 语境选词'}
        </span>
      </div>

      {/* 例句 */}
      <div className="p-4 bg-indigo-50 rounded-xl text-left w-full border border-indigo-100">
        <div className="text-indigo-900 leading-relaxed">{renderSentence()}</div>
        {!answered && question.isInflected && (
          <div className="mt-2 inline-flex items-center gap-1 rounded-full bg-amber-100/80 px-2.5 py-0.5 text-[11px] font-medium text-amber-700">
            {isHighlightMode
              ? `提示：高亮词为「${word.word}」的词形变化，请选择其正确词义`
              : '提示：空格处为词形变化，请选择对应的单词原形'}
          </div>
        )}
        {answered && question.cn && (
          <div className="text-indigo-500 text-sm mt-2">{question.cn}</div>
        )}
      </div>

      {/* 选项 */}
      <div className="w-full space-y-2">
        {question.options.map((opt, idx) => {
          const optCorrect = opt === question.correctAnswer;
          const optSelected = selectedOption === opt;

          const needConfirmThis =
            answered && !isCorrect && optCorrect && !wrongConfirmed && Boolean(onConfirmCorrect);
          const canClickConfirm = needConfirmThis && confirmUnlocked;

          let cls = 'w-full p-3 text-left rounded-xl border-2 transition-all ';
          if (!answered) {
            cls += 'bg-indigo-50 border-transparent hover:bg-indigo-100 hover:border-indigo-300 text-indigo-900 cursor-pointer';
          } else if (optCorrect) {
            cls += canClickConfirm
              ? 'border-green-500 bg-green-50 text-green-800 ring-2 ring-green-300 hover:bg-green-100 cursor-pointer'
              : 'border-green-500 bg-green-50 text-green-800';
          } else if (optSelected) {
            cls += 'border-red-500 bg-red-50 text-red-700';
          } else {
            cls += 'border-transparent bg-indigo-50/50 text-indigo-400';
          }

          return (
            <button
              key={`${opt}-${idx}`}
              type="button"
              disabled={answered && !canClickConfirm}
              onClick={() => {
                if (!answered) onSelect(opt);
                else if (canClickConfirm) onConfirmCorrect?.();
              }}
              className={`${cls} ${answered && !canClickConfirm ? 'cursor-default' : ''} flex items-center gap-2`}
            >
              <span className="hidden sm:inline-flex h-5 w-5 shrink-0 items-center justify-center rounded border border-indigo-200 bg-white/80 text-[11px] font-medium text-indigo-400">
                {idx + 1}
              </span>
              <span className="flex-1 min-w-0">
                {opt}
                {answered && optCorrect && (
                  <span className="ml-2 text-green-600 text-xs font-medium">
                    {canClickConfirm ? '👆 点击确认记住' : '✓ 正确'}
                  </span>
                )}
                {answered && optSelected && !optCorrect && <span className="ml-2 text-red-500 text-xs">✗ 你的选择</span>}
              </span>
            </button>
          );
        })}
      </div>

      {/* 作答反馈 */}
      {answered && (
        <div className="space-y-3">
          <div
            className={`text-center font-medium text-lg ${
              isCorrect ? 'text-green-600 success-bounce' : 'text-red-500 error-shake'
            }`}
          >
            {isCorrect ? '✓ 语境判断正确！' : `✗ 正确答案：${question.correctAnswer}`}
          </div>

          <div className="flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => playWord(word.word)}
              className="flex items-center gap-1 bg-indigo-50 px-4 py-2 rounded-full text-indigo-600 hover:bg-indigo-100 cursor-pointer transition-colors text-sm"
            >
              <span>{word.phonetic ?? word.word}</span>
              <span>🔊</span>
            </button>
          </div>

          {question.explanation && (
            <div className="text-left text-xs text-indigo-500 leading-relaxed">
              {question.explanation}
            </div>
          )}

          <LearnCardExtras word={word} compact />
        </div>
      )}
    </div>
  );
}
