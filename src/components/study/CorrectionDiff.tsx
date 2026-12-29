'use client';

import { useState } from 'react';
import { checkSpellingAnswer } from '@/lib/vocab-utils';

interface CorrectionDiffProps {
  userInput: string;
  correctAnswer: string;
  corrected: boolean;
  onCorrected: () => void;
  /** 仅用于 input id / key 区分 */
  inputId: string;
}

/**
 * 拼写/词形答错时的「逐字对比 + 禁粘贴当场订正 1 遍」组件。
 * 订正不计入巩固达标次数，只用于解锁「下一题」，确保学生真正看清错位字母。
 */
export function CorrectionDiff({
  userInput,
  correctAnswer,
  corrected,
  onCorrected,
  inputId,
}: CorrectionDiffProps) {
  const [val, setVal] = useState('');
  const [shake, setShake] = useState(false);

  const expected = correctAnswer;
  const typed = userInput.trim();
  const maxLen = Math.max(expected.length, typed.length);

  const handleSubmit = (raw: string) => {
    if (checkSpellingAnswer(raw, expected)) {
      onCorrected();
    } else {
      setShake(false);
      requestAnimationFrame(() => setShake(true));
    }
  };

  return (
    <div className="w-full space-y-2.5">
      {/* 紧凑逐字对比（有输入时展示差异；无输入时直接展示正确答案） */}
      {typed.length > 0 ? (
        <div className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2.5 text-center">
          <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 font-mono text-lg">
            <span className="inline-flex items-center">
              {Array.from({ length: maxLen }).map((_, i) => {
                const tc = typed[i];
                const ec = expected[i];
                if (tc === undefined) return null;
                const match = tc.toLowerCase() === (ec ?? '').toLowerCase();
                return (
                  <span
                    key={`t-${i}`}
                    className={
                      match
                        ? 'text-slate-600'
                        : 'text-red-600 font-bold underline decoration-red-400 underline-offset-2 bg-red-100 rounded-sm px-0.5'
                    }
                  >
                    {tc}
                  </span>
                );
              })}
            </span>
            <span className="text-slate-400 text-sm">→</span>
            <span className="inline-flex items-center">
              {Array.from({ length: expected.length }).map((_, i) => {
                const tc = typed[i];
                const ec = expected[i];
                const match = (tc ?? '').toLowerCase() === ec.toLowerCase();
                return (
                  <span
                    key={`e-${i}`}
                    className={
                      match
                        ? 'text-green-700'
                        : 'text-green-800 font-bold bg-green-100 rounded-sm px-0.5'
                    }
                  >
                    {ec}
                  </span>
                );
              })}
            </span>
          </div>
        </div>
      ) : (
        <div className="text-center text-2xl py-2.5 px-4 border-2 border-green-500 bg-green-50 rounded-xl text-green-700 font-semibold">
          {expected}
        </div>
      )}

      {/* 禁粘贴手打订正框（精简无冗余文案） */}
      {!corrected ? (
        <div className={`flex gap-2 ${shake ? 'error-shake' : ''}`}>
          <input
            id={inputId}
            type="text"
            value={val}
            onChange={(e) => setVal(e.target.value)}
            onPaste={(e) => e.preventDefault()}
            onDrop={(e) => e.preventDefault()}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                e.stopPropagation();
                handleSubmit(val);
              }
            }}
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            autoFocus
            placeholder="手打订正"
            className="flex-1 text-center text-lg p-2.5 border-2 border-amber-300 bg-amber-50/40 rounded-xl focus:border-amber-500 focus:ring-2 focus:ring-amber-200 outline-none text-indigo-900 placeholder:text-amber-400"
          />
          <button
            type="button"
            onClick={() => handleSubmit(val)}
            className="px-4 py-2 rounded-xl bg-amber-500 text-white text-sm font-medium hover:bg-amber-600 cursor-pointer shrink-0"
          >
            订正
          </button>
        </div>
      ) : (
        <div className="text-center text-xs font-semibold text-green-700 bg-green-50 border border-green-200 rounded-lg py-1.5">
          ✓ 已订正
        </div>
      )}
    </div>
  );
}
