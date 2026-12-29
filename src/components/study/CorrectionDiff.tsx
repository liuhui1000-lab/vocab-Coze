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
      {/* 逐字对比：仅在用户有输入时展示 */}
      {typed.length > 0 && (
        <div className="rounded-xl bg-red-50/70 border border-red-200 px-3 py-2 text-center">
          <div className="text-[11px] text-red-500 mb-1">逐字对比（你的输入 vs 正确答案）</div>
          <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 font-mono text-base">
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
            <span className="text-slate-400 text-xs">→</span>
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
      )}

      {/* 禁粘贴手打订正框 */}
      {!corrected ? (
        <div className={`space-y-1.5 ${shake ? 'error-shake' : ''}`}>
          <div className="text-[11px] text-amber-700 text-center font-medium">
            ✍️ 请照着正确答案手打订正 1 遍（禁粘贴，不计入巩固次数）
          </div>
          <div className="flex gap-2">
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
              placeholder={`输入 "${expected}"`}
              className="flex-1 text-center text-base p-2.5 border-2 border-amber-300 bg-amber-50/40 rounded-xl focus:border-amber-500 focus:ring-2 focus:ring-amber-200 outline-none text-indigo-900"
            />
            <button
              type="button"
              onClick={() => handleSubmit(val)}
              className="px-4 py-2 rounded-xl bg-amber-500 text-white text-sm font-medium hover:bg-amber-600 cursor-pointer shrink-0"
            >
              订正
            </button>
          </div>
        </div>
      ) : (
        <div className="text-center text-xs font-medium text-green-600 bg-green-50 border border-green-200 rounded-lg py-1.5">
          ✓ 订正完成！回车或点下方按钮继续（待会仍需独立默写）
        </div>
      )}
    </div>
  );
}
