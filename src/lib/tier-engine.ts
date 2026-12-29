import type { VocabWord, WordWithProgress, SessionWord } from './types.ts';
import {
  TIER_CONFIG,
  normalizeTier,
  type WordTier,
  type StudyMode,
  type WordForm,
} from './vocab-schema.ts';
import { shuffleArray, isDueForReview } from './vocab-utils.ts';

// ============ 1. 题目载体类型 ============

export interface QuizQuestion {
  mode: 'quiz';
  options: string[];       // 4 个中文释义选项
  correctAnswer: string;   // word.meaning
}

export interface ContextQuizQuestion {
  mode: 'context_quiz';
  subType: 'highlight_meaning' | 'cloze_word';
  sentence: string;        // cloze_word: 含 ______ 挖空的英文句；highlight_meaning: 完整英文句
  highlightToken?: string; // highlight_meaning: 句中需要高亮的目标词/变形
  cn: string | null;       // 句意翻译（作答后展示）
  options: string[];       // cloze_word: 4 个英文词/短语；highlight_meaning: 4 个中文释义
  correctAnswer: string;   // 匹配 options 中的正确项
  fillDisplay: string;     // 作答后回填到空格/高亮区的精确形态
  isInflected?: boolean;   // 目标词在句中是否为词形变化
  explanation?: string;
}

export interface TransformQuestion {
  mode: 'transform';
  subType: 'transform' | 'collocation';
  sentence: string;        // 含 ______ 挖空的英文句，或提示句
  cn: string | null;
  prompt: string;          // 如 "succeed"（词形转换原词）或 "处理"（高频搭配中文）
  answer: string;          // 标准答案（配合 checkSpellingAnswer 校验）
  explanation?: string;
}

export interface SpellQuestion {
  mode: 'spell';
  answer: string;
}

export type StepQuestion =
  | QuizQuestion
  | ContextQuizQuestion
  | TransformQuestion
  | SpellQuestion;

// ============ 2. 词性提取与正则自动挖空 ============

const POS_REGEX = /\b(v|vt|vi|n|adj|adv|prep|conj|pron|num|art|interj|phr)\./i;

/** 从释义中提取首个词性标签（如 "v." / "n." / "adj."）用于筛选同词性干扰项 */
export function extractPosTag(meaning: string): string | null {
  const m = meaning.match(POS_REGEX);
  if (!m) return null;
  const tag = m[1].toLowerCase();
  if (tag === 'vt' || tag === 'vi') return 'v';
  return tag;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** 为英文单词生成常见屈折形态候选（长形优先，避免前缀误匹配） */
function buildInflectionCandidates(baseWord: string): string[] {
  const clean = baseWord.trim();
  const list = new Set<string>([clean]);
  // 仅对单个纯字母单词推导规则变形；含空格或特殊符号的短语只匹配原形与去括号形
  if (/^[A-Za-z]+$/.test(clean) && clean.length >= 3) {
    const lower = clean.toLowerCase();
    list.add(lower + 's');
    list.add(lower + 'es');
    list.add(lower + 'ed');
    list.add(lower + 'ing');
    list.add(lower + 'er');
    list.add(lower + 'est');
    if (lower.endsWith('e')) {
      list.add(lower + 'd');
      list.add(lower.slice(0, -1) + 'ing');
      list.add(lower + 'r');
    }
    if (lower.endsWith('y') && !/[aeiou]y$/.test(lower)) {
      list.add(lower.slice(0, -1) + 'ies');
      list.add(lower.slice(0, -1) + 'ied');
      list.add(lower.slice(0, -1) + 'ier');
    }
  } else if (/[()]/.test(clean)) {
    const noParen = clean.replace(/[()]/g, '').replace(/\s+/g, ' ').trim();
    if (noParen) list.add(noParen);
  }
  return Array.from(list).sort((a, b) => b.length - a.length);
}

export interface AutoClozeResult {
  sentence: string;
  matchedToken: string;
  matchedForm?: WordForm;
  isInflected: boolean;
  /** 本次挖空涉及的去重小写词形数量（>1 表示同词族多词被挖空，不适合做词形转换题） */
  distinctMatchCount?: number;
}

/** 仅保留真正的词形/词性变化标签，过滤拼写变体、同义词与缩写 */
const NON_MORPH_WF_LABELS = new Set([
  '美式拼写',
  '英式拼写',
  '同义',
  '全称',
  'abbr.',
]);

const WF_LABEL_CN_MAP: Record<string, string> = {
  past: '过去式',
  pp: '过去分词',
  'pl.': '复数',
  pl: '复数',
  comp: '比较级',
  sup: '最高级',
  '3sg': '第三人称单数',
  ing: '现在分词',
};

export function isMorphologicalWordForm(wf: WordForm): boolean {
  const lbl = wf.label.trim();
  if (!lbl) return false;
  return !NON_MORPH_WF_LABELS.has(lbl);
}

export function formatWordFormLabel(label: string): string {
  const trimmed = label.trim();
  return WF_LABEL_CN_MAP[trimmed.toLowerCase()] ?? trimmed;
}

/**
 * 尝试在 example_en 中安全挖空目标词或其变形（使用字母边界避免子串误替换）。
 * 含 "..." 的分离短语（如 put...down）无法单槽挖空，返回 null 交由降级策略处理。
 */
export function tryClozeExample(
  exampleEn: string | null | undefined,
  word: string,
  wordForms: WordForm[] = []
): AutoClozeResult | null {
  if (!exampleEn || !exampleEn.trim()) return null;
  if (/\.{2,}/.test(word)) return null;

  // 0) 遇到同义改写句（如 "A = B"）只取第一句作为题干，避免第二句直接泄露答案
  const sourceSentence = exampleEn.split(/\s*=\s*/)[0].trim() || exampleEn.trim();

  // 1) 优先尝试显式录入的 word_forms（且不同于原词）+ 原词及规则变形
  const formMap = new Map<string, WordForm>();
  const candidates: string[] = [];

  for (const wf of wordForms) {
    const f = wf.form.trim();
    if (f) {
      formMap.set(f.toLowerCase(), wf);
      candidates.push(f);
    }
  }
  for (const c of buildInflectionCandidates(word)) {
    candidates.push(c);
  }

  // 按长度降序，优先匹配更长的短语或变形（如 windsurfing 先于 windsurf）
  const uniqueSorted = Array.from(new Set(candidates)).sort((a, b) => b.length - a.length);

  for (const cand of uniqueSorted) {
    const re = new RegExp(`(?<![A-Za-z])${escapeRegExp(cand)}(?![A-Za-z])`, 'i');
    const match = sourceSentence.match(re);
    if (match && match.index !== undefined) {
      const matchedToken = match[0];
      // 全局替换所有匹配出现（防止复合句/同句复现泄露答案）
      const globalRe = new RegExp(
        `(?<![A-Za-z])(?:${uniqueSorted.map(escapeRegExp).join('|')})(?![A-Za-z])`,
        'gi'
      );
      const distinctMatched = new Set<string>();
      const sentence = sourceSentence.replace(globalRe, (tok) => {
        distinctMatched.add(tok.toLowerCase());
        return '______';
      });
      const matchedForm = formMap.get(matchedToken.toLowerCase());
      const isInflected = matchedToken.toLowerCase() !== word.trim().toLowerCase();
      return {
        sentence,
        matchedToken,
        matchedForm,
        isInflected,
        distinctMatchCount: distinctMatched.size,
      };
    }
  }
  return null;
}

// ============ 3. 题目生成函数 ============

/** 是否具备专有名词特征（词典原形首字母大写） */
function isProperNoun(word: string): boolean {
  return /^[A-Z]/.test(word.trim());
}

/** 从名师点拨中提取近义词集合，避免抽为干扰项 */
function extractSynonymsFromNote(usageNote: string | null | undefined): Set<string> {
  const result = new Set<string>();
  if (!usageNote) return result;
  const m = usageNote.match(/近义\s*[:：]\s*([^；;\n]+)/);
  if (!m) return result;
  for (const part of m[1].split(/[,，、/]/)) {
    const clean = part.trim().toLowerCase();
    if (clean) result.add(clean);
  }
  return result;
}

/** 挑选中文释义干扰项（优先同词性，尽量排除近义词） */
function pickMeaningDistractors(
  targetWord: VocabWord,
  allWords: VocabWord[],
  needed: number
): string[] {
  const correct = targetWord.meaning;
  const synonyms = extractSynonymsFromNote(targetWord.usage_note);
  const targetPos = extractPosTag(correct);
  const pool = allWords.filter((w) => {
    if (w.id === targetWord.id || w.meaning === correct) return false;
    if (synonyms.has(w.word.trim().toLowerCase())) return false;
    return true;
  });
  const samePos = targetPos
    ? shuffleArray(pool.filter((w) => extractPosTag(w.meaning) === targetPos))
    : [];
  const others = shuffleArray(pool.filter((w) => !targetPos || extractPosTag(w.meaning) !== targetPos));

  const distractors: string[] = [];
  const seen = new Set<string>([correct]);
  for (const w of [...samePos, ...others]) {
    if (!seen.has(w.meaning)) {
      seen.add(w.meaning);
      distractors.push(w.meaning);
      if (distractors.length >= needed) break;
    }
  }
  return distractors;
}

/** 挑选英文干扰项（优先同词性 + 同分类，保证不与正确答案及近义词冲突） */
function pickEnglishDistractors(
  targetWord: VocabWord,
  correctOption: string,
  allWords: VocabWord[],
  needed: number,
  preset: string[] = []
): string[] {
  const result: string[] = [];
  const seen = new Set<string>([
    targetWord.word.trim().toLowerCase(),
    correctOption.trim().toLowerCase(),
  ]);
  const synonyms = extractSynonymsFromNote(targetWord.usage_note);

  for (const d of preset) {
    const clean = d.trim();
    if (clean && !seen.has(clean.toLowerCase())) {
      seen.add(clean.toLowerCase());
      result.push(clean);
      if (result.length >= needed) return result;
    }
  }

  const targetPos = extractPosTag(targetWord.meaning);
  const pool = allWords.filter(
    (w) => w.id !== targetWord.id && !synonyms.has(w.word.trim().toLowerCase())
  );
  const samePos = targetPos
    ? shuffleArray(pool.filter((w) => extractPosTag(w.meaning) === targetPos))
    : [];
  const others = shuffleArray(pool.filter((w) => !targetPos || extractPosTag(w.meaning) !== targetPos));

  for (const cand of [...samePos, ...others]) {
    const text = cand.word.trim();
    if (text && !seen.has(text.toLowerCase())) {
      seen.add(text.toLowerCase());
      result.push(text);
      if (result.length >= needed) break;
    }
  }
  return result;
}

/**
 * 构造语境辨析题（Context Quiz）：
 * - 白名单精编题（exq[type='context']）：英文挖空选英文（唯一解）
 * - 未审核例句：改为「句中高亮目标词 → 选语境中文义」，彻底规避多解/词形冲突/冠词泄密
 */
export function buildContextQuestion(
  word: VocabWord,
  allWords: VocabWord[]
): ContextQuizQuestion | null {
  const custom = word.exercises?.find((e) => e.type === 'context');
  if (custom) {
    // 防止句首大写泄露答案：非专有名词统一将正确项与预设干扰项一并小写展示，fillDisplay 保留精确回填词
    const lowercaseOptions = !isProperNoun(word.word);
    const optionCorrect = lowercaseOptions ? custom.answer.toLowerCase() : custom.answer;
    const presetDistractors = lowercaseOptions
      ? (custom.distractors ?? []).map((d) => d.toLowerCase())
      : (custom.distractors ?? []);
    const distractors = pickEnglishDistractors(word, optionCorrect, allWords, 3, presetDistractors);
    if (distractors.length < 1) return null;
    return {
      mode: 'context_quiz',
      subType: 'cloze_word',
      sentence: custom.sentence.replace(/_{2,}/g, '______'),
      cn: custom.cn ?? word.example_cn ?? null,
      options: shuffleArray([optionCorrect, ...distractors]),
      correctAnswer: optionCorrect,
      fillDisplay: custom.answer,
      explanation: custom.explanation ?? word.usage_note ?? undefined,
    };
  }

  const rawExample = word.example_en?.split(/\s*=\s*/)[0]?.trim() ?? '';
  if (!rawExample) return null;

  const cloze = tryClozeExample(rawExample, word.word, word.word_forms);
  if (!cloze) return null;

  const distractors = pickMeaningDistractors(word, allWords, 3);
  if (distractors.length < 1) return null;

  return {
    mode: 'context_quiz',
    subType: 'highlight_meaning',
    sentence: rawExample,
    highlightToken: cloze.matchedToken,
    cn: word.example_cn ?? null,
    options: shuffleArray([word.meaning, ...distractors]),
    correctAnswer: word.meaning,
    fillDisplay: cloze.matchedToken,
    isInflected: cloze.isInflected,
    explanation: word.usage_note ?? undefined,
  };
}

/** 构造词形转换 / 高频搭配填空题（Transform / Collocation） */
export function buildTransformQuestion(word: VocabWord): TransformQuestion | null {
  const tier = normalizeTier(word.tier);

  if (tier === 'high') {
    // 高频词优先考搭配填空或词形运用题
    const custom =
      word.exercises?.find((e) => e.type === 'collocation') ??
      word.exercises?.find((e) => e.type === 'transform');
    if (custom) {
      return {
        mode: 'transform',
        subType: custom.type === 'collocation' ? 'collocation' : 'transform',
        sentence: custom.sentence.replace(/_{2,}/g, '______'),
        cn: custom.cn ?? word.example_cn ?? null,
        prompt: custom.prompt ?? (custom.type === 'collocation' ? word.meaning : word.word),
        answer: isProperNoun(word.word) ? custom.answer : custom.answer.toLowerCase(),
        explanation: custom.explanation ?? word.usage_note ?? undefined,
      };
    }

    // 其次：从 collocations 自动生成搭配填空
    if (word.collocations && word.collocations.length > 0) {
      const col = word.collocations[0];
      const cloze = tryClozeExample(word.example_en, col.en, []);
      if (cloze) {
        return {
          mode: 'transform',
          subType: 'collocation',
          sentence: cloze.sentence,
          cn: word.example_cn ?? null,
          prompt: `高频搭配：${col.cn}`,
          answer: isProperNoun(col.en) ? col.en : col.en.toLowerCase(),
          explanation: `${col.en}：${col.cn}`,
        };
      }
      return {
        mode: 'transform',
        subType: 'collocation',
        sentence: `请写出与 "${word.word}" 相关的核心搭配：______`,
        cn: col.cn,
        prompt: col.cn,
        answer: isProperNoun(col.en) ? col.en : col.en.toLowerCase(),
        explanation: `${col.en}：${col.cn}`,
      };
    }
  }

  // 中频词（及无搭配的高频词）：优先取显式 transform 题
  const customTransform = word.exercises?.find((e) => e.type === 'transform');
  if (customTransform) {
    return {
      mode: 'transform',
      subType: 'transform',
      sentence: customTransform.sentence.replace(/_{2,}/g, '______'),
      cn: customTransform.cn ?? word.example_cn ?? null,
      prompt: customTransform.prompt ?? word.word,
      answer: isProperNoun(word.word) ? customTransform.answer : customTransform.answer.toLowerCase(),
      explanation: customTransform.explanation ?? word.usage_note ?? undefined,
    };
  }

  // 其次：过滤非词形标签（美式拼写/英式拼写/同义/全称/abbr.），只对真正的词形变化出题
  const validForms = (word.word_forms ?? []).filter(isMorphologicalWordForm);
  if (validForms.length > 0) {
    const cloze = tryClozeExample(word.example_en, word.word, validForms);
    // 仅当例句命中变形且不存在同词族多词连坐双挖空时，才出句中“用所给词适当形式填空”
    if (cloze && cloze.isInflected && (cloze.distinctMatchCount ?? 1) === 1) {
      const displayLabel = cloze.matchedForm ? formatWordFormLabel(cloze.matchedForm.label) : '';
      return {
        mode: 'transform',
        subType: 'transform',
        sentence: cloze.sentence,
        cn: word.example_cn ?? null,
        prompt: word.word,
        answer: isProperNoun(word.word) ? cloze.matchedToken : cloze.matchedToken.toLowerCase(),
        explanation: cloze.matchedForm
          ? `${word.word} → ${cloze.matchedForm.form}（${displayLabel}${cloze.matchedForm.cn ? `：${cloze.matchedForm.cn}` : ''}）`
          : `${word.word} → ${cloze.matchedToken}`,
      };
    }

    // 再次：直接基于词形转换表出单卡（标签统一中文化）
    const wf = validForms.find((f) => f.form.toLowerCase() !== word.word.toLowerCase()) ?? validForms[0];
    if (wf) {
      const displayLabel = formatWordFormLabel(wf.label);
      return {
        mode: 'transform',
        subType: 'transform',
        sentence: `写出 "${word.word}" 的【${displayLabel}】形式：______`,
        cn: wf.cn ?? word.meaning,
        prompt: `${word.word} → ${displayLabel}`,
        answer: isProperNoun(wf.form) ? wf.form : wf.form.toLowerCase(),
        explanation: `${word.word} → ${wf.form}（${displayLabel}${wf.cn ? `：${wf.cn}` : ''}）`,
      };
    }
  }

  return null;
}

/** 构造英选汉识义选择题 */
export function buildMeaningQuizQuestion(word: VocabWord, allWords: VocabWord[]): QuizQuestion {
  const correct = word.meaning;
  const distractors = pickMeaningDistractors(word, allWords, 3);

  return {
    mode: 'quiz',
    options: shuffleArray([correct, ...distractors]),
    correctAnswer: correct,
  };
}

// ============ 4. 分层学习路径规划 ============

export interface StudyPlan {
  studySteps: StudyMode[];
  penaltyMode: StudyMode;
  penaltyTarget: number;
}

export function planWordStudySteps(
  word: WordWithProgress,
  isNewWord: boolean,
  allWords: VocabWord[]
): StudyPlan {
  const tier = normalizeTier(word.tier);
  const cfg = TIER_CONFIG[tier];

  const hasCuratedContext = Boolean(word.exercises?.some((e) => e.type === 'context'));

  if (tier === 'low') {
    const testStep: StudyMode = hasCuratedContext ? 'context_quiz' : 'quiz';
    return {
      studySteps: isNewWord ? ['learn', testStep] : [testStep],
      penaltyMode: testStep,
      penaltyTarget: cfg.penaltyTarget, // 1
    };
  }

  if (tier === 'mid') {
    const hasContext = buildContextQuestion(word, allWords) !== null;
    const hasTransform = buildTransformQuestion(word) !== null;

    if (hasTransform) {
      const firstTest: StudyMode = hasContext ? 'context_quiz' : 'quiz';
      return {
        studySteps: isNewWord ? ['learn', firstTest, 'transform'] : [firstTest, 'transform'],
        penaltyMode: 'transform',
        penaltyTarget: cfg.penaltyTarget, // 2
      };
    }
    if (hasContext) {
      return {
        studySteps: isNewWord ? ['learn', 'context_quiz'] : ['context_quiz'],
        penaltyMode: 'context_quiz',
        penaltyTarget: cfg.penaltyTarget, // 2
      };
    }
    return {
      studySteps: isNewWord ? ['learn', 'quiz'] : ['quiz'],
      penaltyMode: 'quiz',
      penaltyTarget: cfg.penaltyTarget, // 2
    };
  }

  // tier === 'high'（高频核心）
  const interval = word.progress?.interval ?? 0;
  const canDeepReview =
    !isNewWord &&
    cfg.deepReviewMinInterval !== null &&
    interval >= cfg.deepReviewMinInterval &&
    buildTransformQuestion(word) !== null;
  const highMeaningStep: StudyMode = hasCuratedContext ? 'context_quiz' : 'quiz';

  return {
    studySteps: isNewWord
      ? ['learn', highMeaningStep, 'spell']
      : canDeepReview
        ? hasCuratedContext
          ? ['context_quiz', 'transform']
          : ['transform']
        : [highMeaningStep, 'spell'],
    penaltyMode: 'spell',
    penaltyTarget: cfg.penaltyTarget, // 3
  };
}

export function buildSessionWord(word: WordWithProgress, allWords: VocabWord[]): SessionWord {
  const isNewWord = !word.progress || word.progress.state === 'new';
  const plan = planWordStudySteps(word, isNewWord, allWords);
  return {
    ...word,
    tier: normalizeTier(word.tier),
    tempStep: 0,
    studySteps: plan.studySteps,
    stepIndex: 0,
    penaltyMode: plan.penaltyMode,
    penaltyTarget: plan.penaltyTarget,
    inPenalty: false,
    penaltyProgress: 0,
    isNewThisSession: isNewWord,
  };
}

/** 计算当前卡片应当展示的 StudyMode */
export function getCurrentStudyMode(word: SessionWord): StudyMode {
  if (word.inPenalty) return word.penaltyMode;
  return word.studySteps[word.stepIndex] ?? word.studySteps[word.studySteps.length - 1] ?? 'quiz';
}

/** 为当前题型生成题目数据（learn 模式返回 null） */
export function generateStepQuestion(
  word: SessionWord,
  mode: StudyMode,
  allWords: VocabWord[]
): StepQuestion | null {
  if (mode === 'learn') return null;
  if (mode === 'quiz') return buildMeaningQuizQuestion(word, allWords);
  if (mode === 'context_quiz') {
    return buildContextQuestion(word, allWords) ?? buildMeaningQuizQuestion(word, allWords);
  }
  if (mode === 'transform') {
    return buildTransformQuestion(word) ?? { mode: 'spell', answer: word.word };
  }
  return { mode: 'spell', answer: word.word };
}

// ============ 5. 纯函数状态机推进 ============

export interface AdvanceResult {
  updatedWord: SessionWord;
  completed: boolean;
  /** 仅用于惩罚模式答对但尚未达到 penaltyTarget 时 */
  needMore?: number;
  /** true 表示点击“继续”后留在当前词继续输入（如高频连续拼写 3 次），false 表示切换下一词 */
  stayOnSameWord: boolean;
  /** 是否应触发 updateWordState（仅在 completed === true 时为 true） */
  shouldUpdateProgress: boolean;
  justFinishedPenalty: boolean;
}

export function advanceSessionWord(
  word: SessionWord,
  mode: StudyMode,
  isCorrect: boolean
): AdvanceResult {
  // learn 模式：推进到下一步，不触发惩罚或完成
  if (mode === 'learn') {
    const nextIdx = word.stepIndex + 1;
    const completed = nextIdx >= word.studySteps.length;
    return {
      updatedWord: {
        ...word,
        stepIndex: nextIdx,
        tempStep: completed ? 2 : 1,
      },
      completed,
      stayOnSameWord: false,
      shouldUpdateProgress: completed,
      justFinishedPenalty: false,
    };
  }

  // 答错：统一进入惩罚模式，进度归零，不写库（避免未完成错词刷新后变已完成）
  if (!isCorrect) {
    return {
      updatedWord: {
        ...word,
        inPenalty: true,
        penaltyProgress: 0,
        tempStep: 0,
      },
      completed: false,
      stayOnSameWord: false,
      shouldUpdateProgress: false,
      justFinishedPenalty: false,
    };
  }

  // 惩罚模式下答对
  if (word.inPenalty) {
    const nextProgress = word.penaltyProgress + 1;
    if (nextProgress >= word.penaltyTarget) {
      return {
        updatedWord: {
          ...word,
          inPenalty: false,
          penaltyProgress: 0,
          stepIndex: word.studySteps.length,
          tempStep: 2,
        },
        completed: true,
        stayOnSameWord: false,
        shouldUpdateProgress: true,
        justFinishedPenalty: true,
      };
    }

    const cfg = TIER_CONFIG[normalizeTier(word.tier)];
    return {
      updatedWord: {
        ...word,
        penaltyProgress: nextProgress,
        tempStep: 1,
      },
      completed: false,
      needMore: word.penaltyTarget - nextProgress,
      stayOnSameWord: cfg.penaltyConsecutive, // high: true（连拼）, mid/low: false（回队列）
      shouldUpdateProgress: false,
      justFinishedPenalty: false,
    };
  }

  // 正常模式下答对
  const nextIdx = word.stepIndex + 1;
  if (nextIdx >= word.studySteps.length) {
    return {
      updatedWord: {
        ...word,
        stepIndex: nextIdx,
        tempStep: 2,
      },
      completed: true,
      stayOnSameWord: false,
      shouldUpdateProgress: true,
      justFinishedPenalty: false,
    };
  }

  return {
    updatedWord: {
      ...word,
      stepIndex: nextIdx,
      tempStep: 1.5,
    },
    completed: false,
    stayOnSameWord: false,
    shouldUpdateProgress: false,
    justFinishedPenalty: false,
  };
}

// ============ 6. 按考频筛选与高频优先队列抽取 ============

export function tierPriority(tier: WordTier | undefined): number {
  return TIER_CONFIG[normalizeTier(tier)].priority;
}

export function selectSessionWords(
  allWords: WordWithProgress[],
  selectedTiers: WordTier[],
  options: {
    type: 'normal' | 'extra';
    sessionLimit: number;
    dailyLimit: number;
    newWordsAlreadyAllocated: number;
  }
): { selected: WordWithProgress[]; newAllocatedCount: number } {
  const tierSet = new Set<WordTier>(selectedTiers.length > 0 ? selectedTiers : ['high', 'mid', 'low']);
  const scoped = allWords.filter((w) => tierSet.has(normalizeTier(w.tier)));

  // 待复习词：先按高频优先（high→mid→low），同层级按最早到期优先
  const dueReview = scoped
    .filter((w) => w.progress && w.progress.state !== 'new' && w.progress.next_review && isDueForReview(w.progress.next_review))
    .sort((a, b) => {
      const pDiff = tierPriority(a.tier) - tierPriority(b.tier);
      if (pDiff !== 0) return pDiff;
      return new Date(a.progress!.next_review!).getTime() - new Date(b.progress!.next_review!).getTime();
    });

  const reviewWords = dueReview.slice(0, options.sessionLimit);

  if (options.type === 'extra') {
    return { selected: reviewWords, newAllocatedCount: 0 };
  }

  const remainingSlots = Math.max(0, options.sessionLimit - reviewWords.length);
  const newLimit = Math.min(Math.max(0, options.dailyLimit - options.newWordsAlreadyAllocated), remainingSlots);

  // 新词：先按高频优先（high→mid→low），同层级按原词表顺序 order ASC
  const newWords =
    newLimit > 0
      ? scoped
          .filter((w) => !w.progress || w.progress.state === 'new')
          .sort((a, b) => {
            const pDiff = tierPriority(a.tier) - tierPriority(b.tier);
            if (pDiff !== 0) return pDiff;
            return (a.order ?? 0) - (b.order ?? 0);
          })
          .slice(0, newLimit)
      : [];

  return {
    selected: [...reviewWords, ...newWords],
    newAllocatedCount: newWords.length,
  };
}
