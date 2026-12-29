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
}

/**
 * 语境选词填空卡：英文句子挖空 + 4 个英文选项。
 * 作答前选项可点；作答后锁定，正确项绿框绿底、误选项红框红底，句中空格回填答案。
 */
export function ContextQuizCard({ question, selectedOption, onSelect, word }: ContextQuizCardProps) {
  const answered = selectedOption !== null;
  const isCorrect = answered && selectedOption === question.correctAnswer;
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

  return (
    <div className="w-full mt-4 space-y-3">
      {/* 挖空句 */}
      <div className="p-4 bg-indigo-50 rounded-xl text-left w-full border border-indigo-100">
        <div className="text-indigo-900 leading-relaxed">
          {parts.map((part, i) => (
            <span key={`part-${i}`}>
              {part}
              {i < parts.length - 1 && slot}
            </span>
          ))}
        </div>
        {!answered && question.isInflected && (
          <div className="mt-2 inline-flex items-center gap-1 rounded-full bg-amber-100/80 px-2.5 py-0.5 text-[11px] font-medium text-amber-700">
            提示：空格处为词形变化，请选择对应的单词原形
          </div>
        )}
        {answered && question.cn && (
          <div className="text-indigo-500 text-sm mt-2">{question.cn}</div>
        )}
      </div>

      {/* 英文选项 */}
      <div className="w-full space-y-2">
        {question.options.map((opt, idx) => {
          const optCorrect = opt === question.correctAnswer;
          const optSelected = selectedOption === opt;

          let cls = 'w-full p-3 text-left rounded-xl border-2 transition-all ';
          if (!answered) {
            cls += 'bg-indigo-50 border-transparent hover:bg-indigo-100 hover:border-indigo-300 text-indigo-900 cursor-pointer';
          } else if (optCorrect) {
            cls += 'border-green-500 bg-green-50 text-green-800';
          } else if (optSelected) {
            cls += 'border-red-500 bg-red-50 text-red-700';
          } else {
            cls += 'border-transparent bg-indigo-50/50 text-indigo-400';
          }

          return (
            <button
              key={`${opt}-${idx}`}
              type="button"
              disabled={answered}
              onClick={() => onSelect(opt)}
              className={`${cls} ${answered ? 'cursor-default' : ''}`}
            >
              {opt}
              {answered && optCorrect && <span className="ml-2 text-green-600 text-xs">✓ 正确</span>}
              {answered && optSelected && !optCorrect && <span className="ml-2 text-red-500 text-xs">✗ 你的选择</span>}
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
