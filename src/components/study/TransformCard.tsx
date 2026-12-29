'use client';

import { useEffect, useRef } from 'react';
import type { SessionWord } from '@/lib/types';
import type { TransformQuestion } from '@/lib/tier-engine';
import { playWord } from '@/lib/vocab-utils';
import { CorrectionDiff } from './CorrectionDiff';

/**
 * 单题作答反馈的统一结构。
 * 定义在本组件模块内（而非 src/lib/types.ts），供 VocabAppContent 统一状态机使用。
 */
export interface StepFeedback {
  correct: boolean;
  /** 本词本轮已完成 */
  completed?: boolean;
  /** 惩罚模式还需连续答对几次 */
  needMore?: number;
  /** 是否应停留在当前单词继续作答（高频档连续答对时） */
  stayOnSameWord?: boolean;
  /** 标准答案文本 */
  correctAnswerText: string;
  /** 用户选择的选项（选择题类） */
  selectedOption?: string;
  /** 用户输入的文本（默写 / 词形转换类） */
  userInput?: string;
  /** 解析说明 */
  explanation?: string;
  /** 本轮该词已答错次数（用于透明规则提示） */
  sessionWrongCount?: number;
}

interface TransformCardProps {
  question: TransformQuestion;
  /** null 表示尚未作答；非 null 时输入框锁定并展示解析 */
  feedback: StepFeedback | null;
  onSubmit: (value: string) => void;
  /** 用作 input 的 React key，作答后重置输入框 */
  inputKey: string;
  word: SessionWord;
  /** 答错后是否已完成当场订正 */
  corrected?: boolean;
  onCorrected?: () => void;
}

/**
 * 词形转换 / 高频搭配填空卡。
 * 顶部用一枚彩色标签区分题型（🔄 词形转换 / 📌 高频搭配运用），
 * 下方是挖空句 + 提示胶囊 + 输入框；作答后展开标准答案与解析。
 */
export function TransformCard({
  question,
  feedback,
  onSubmit,
  inputKey,
  word,
  corrected = true,
  onCorrected,
}: TransformCardProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const answered = feedback !== null;
  const isTransform = question.subType === 'transform';

  const parts = question.sentence.split('______');

  // 移动端：键盘弹出后确保输入框仍在可视区域内（复用既有 scrollIntoView 模式）
  const scrollIntoViewIfNeeded = () => {
    const el = inputRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.top < 0 || rect.bottom > window.innerHeight) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  useEffect(() => {
    if (answered) return;
    const timer = setTimeout(scrollIntoViewIfNeeded, 300);
    return () => clearTimeout(timer);
  }, [inputKey, answered]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && !answered) {
      e.preventDefault();
      onSubmit((e.target as HTMLInputElement).value);
    }
  };

  return (
    <div className="w-full mt-4 space-y-3">
      {/* 题型标签 */}
      <div className="flex justify-center">
        <span
          className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-medium ${
            isTransform ? 'bg-violet-50 text-violet-700 border border-violet-100' : 'bg-indigo-50 text-indigo-700 border border-indigo-100'
          }`}
        >
          {isTransform ? '🔄 词形转换' : '📌 高频搭配运用'}
        </span>
      </div>

      {/* 挖空句（句中词形填空作答前展示中文句意，避免时态/单复数歧义） */}
      <div className="p-4 bg-indigo-50 rounded-xl text-left w-full border border-indigo-100">
        <div className="text-indigo-900 leading-relaxed">
          {parts.map((part, i) => (
            <span key={`part-${i}`}>
              {part}
              {i < parts.length - 1 && (
                <span className="inline-block mx-1 min-w-[4.5rem] border-b-2 border-dashed border-indigo-300 align-middle" />
              )}
            </span>
          ))}
        </div>
        {!answered && isTransform && question.cn && !question.sentence.startsWith('写出 ') && (
          <div className="text-indigo-500 text-xs mt-2">句意提示：{question.cn}</div>
        )}
      </div>

      {/* 提示胶囊 */}
      <div className="flex items-center justify-center gap-2">
        <span className="text-[11px] text-indigo-400">{isTransform ? '提示词' : '搭配含义'}</span>
        <span className="rounded-full bg-indigo-100 px-3 py-1 text-sm font-medium text-indigo-800">
          {question.prompt}
        </span>
      </div>

      {/* 输入区 */}
      {!answered ? (
        <input
          key={inputKey}
          id="transform-input"
          ref={inputRef}
          type="text"
          inputMode="text"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          placeholder="按要求填写单词或搭配"
          autoFocus
          onFocus={() => {
            setTimeout(scrollIntoViewIfNeeded, 100);
          }}
          onKeyDown={handleKeyDown}
          className="w-full text-center text-xl p-4 border-2 border-indigo-200 rounded-xl focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200 outline-none transition-all text-indigo-900 placeholder:text-indigo-300"
        />
      ) : (
        <div className="space-y-3">
          {feedback.correct ? (
            <>
              <div className="text-center font-medium text-lg text-green-600 success-bounce">
                ✓ 正确！
              </div>
              <div className="text-center text-2xl p-4 border-2 border-green-500 bg-green-50 rounded-xl text-green-700 font-semibold">
                {feedback.correctAnswerText}
              </div>
            </>
          ) : onCorrected ? (
            <CorrectionDiff
              key={`corr-${inputKey}`}
              inputId="transform-correction-input"
              userInput={feedback.userInput ?? ''}
              correctAnswer={feedback.correctAnswerText}
              corrected={corrected}
              onCorrected={onCorrected}
            />
          ) : (
            <div className="text-center text-2xl p-4 border-2 border-green-500 bg-green-50 rounded-xl text-green-700 font-semibold">
              {feedback.correctAnswerText}
            </div>
          )}

          {question.cn && <div className="text-left text-indigo-500 text-xs">{question.cn}</div>}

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

          {(feedback.explanation || question.explanation) && (
            <div className="text-left text-xs text-indigo-500 leading-relaxed">
              {feedback.explanation || question.explanation}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
