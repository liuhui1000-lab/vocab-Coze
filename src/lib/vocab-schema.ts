// 单词考频三层分级体系与深度运用元数据 Schema

export type WordTier = 'high' | 'mid' | 'low';

export type StudyMode = 'learn' | 'quiz' | 'context_quiz' | 'transform' | 'spell';

export interface WordCollocation {
  en: string;
  cn: string;
}

export interface WordForm {
  form: string;   // 变形词，如 "succeeded" / "success" / "successful"
  label: string;  // 语法/词性标签，如 "过去式" / "n." / "adj."
  cn?: string;    // 可选中文释义，如 "成功"
}

export interface WordExercise {
  type: 'context' | 'transform' | 'collocation';
  sentence: string;       // 必须包含 ___（2 个及以上下划线）作为挖空槽
  cn?: string;            // 例句中文翻译
  answer: string;         // 正确答案
  prompt?: string;        // transform 的原词提示（如 "succeed"）或 collocation 的中文提示
  distractors?: string[]; // context 题可选干扰项
  explanation?: string;   // 作答后展示的考点/辨析说明
}

export interface TierConfig {
  key: WordTier;
  label: string;
  shortLabel: string;
  goalLabel: string;
  priority: number;
  penaltyTarget: number;
  penaltyConsecutive: boolean;
  newWordInterval: number;
  penaltyEfDelta: number;
  wrongEfDelta: number;
  correctEfDelta: number;
  deepReviewMinInterval: number | null;
  badgeClass: string;
  barColorClass: string;
  activeChipClass: string;
}

export const WORD_TIERS: readonly WordTier[] = ['high', 'mid', 'low'] as const;

export const DEFAULT_SELECTED_TIERS: WordTier[] = ['high', 'mid', 'low'];

export const TIERS_STORAGE_KEY_PREFIX = 'vocab_selected_tiers_';

export const TIER_CONFIG: Record<WordTier, TierConfig> = {
  high: {
    key: 'high',
    label: '高频核心',
    shortLabel: '高频',
    goalLabel: '四会 · 深度运用',
    priority: 0,
    penaltyTarget: 3,
    penaltyConsecutive: true,
    newWordInterval: 3,
    penaltyEfDelta: -2,
    wrongEfDelta: -2,
    correctEfDelta: 1,
    deepReviewMinInterval: 3,
    badgeClass: 'bg-rose-50 text-rose-600 border-rose-200',
    barColorClass: 'bg-rose-500',
    activeChipClass: 'bg-rose-500 text-white border-rose-500',
  },
  mid: {
    key: 'mid',
    label: '中频进阶',
    shortLabel: '中频',
    goalLabel: '语境 · 词形转换',
    priority: 1,
    penaltyTarget: 2,
    penaltyConsecutive: false,
    newWordInterval: 3,
    penaltyEfDelta: -2,
    wrongEfDelta: -2,
    correctEfDelta: 1,
    deepReviewMinInterval: null,
    badgeClass: 'bg-amber-50 text-amber-700 border-amber-200',
    barColorClass: 'bg-amber-500',
    activeChipClass: 'bg-amber-500 text-white border-amber-500',
  },
  low: {
    key: 'low',
    label: '低频阅读',
    shortLabel: '低频',
    goalLabel: '见词识义',
    priority: 2,
    penaltyTarget: 1,
    penaltyConsecutive: false,
    newWordInterval: 4,
    penaltyEfDelta: -1,
    wrongEfDelta: -1,
    correctEfDelta: 1,
    deepReviewMinInterval: null,
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    barColorClass: 'bg-emerald-500',
    activeChipClass: 'bg-emerald-500 text-white border-emerald-500',
  },
};

export const TIER_ALIAS_MAP: Record<string, WordTier> = {
  high: 'high', h: 'high', core: 'high', basic: 'high', '1': 'high',
  '高频': 'high', '高频核心': 'high', '基础': 'high', '基础词': 'high', '核心': 'high', '四会': 'high',
  mid: 'mid', medium: 'mid', m: 'mid', '2': 'mid',
  '中频': 'mid', '中频进阶': 'mid', '进阶': 'mid',
  low: 'low', l: 'low', reading: 'low', '3': 'low',
  '低频': 'low', '低频阅读': 'low', '阅读': 'low', '识义': 'low',
};

export function parseTierStrict(raw: unknown): WordTier | null {
  if (raw === null || raw === undefined) return null;
  const key = String(raw).trim().toLowerCase();
  return TIER_ALIAS_MAP[key] ?? null;
}

export function normalizeTier(raw: unknown, fallback: WordTier = 'high'): WordTier {
  return parseTierStrict(raw) ?? fallback;
}

export function parseJsonArray<T>(raw: unknown): T[] {
  if (Array.isArray(raw)) return raw as T[];
  if (typeof raw !== 'string' || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

export function sanitizeCollocations(raw: unknown): WordCollocation[] {
  const arr = parseJsonArray<Record<string, unknown>>(raw);
  return arr
    .map((item) => ({
      en: String(item?.en ?? '').trim(),
      cn: String(item?.cn ?? '').trim(),
    }))
    .filter((item) => item.en.length > 0 && item.cn.length > 0);
}

export function sanitizeWordForms(raw: unknown): WordForm[] {
  const arr = parseJsonArray<Record<string, unknown>>(raw);
  return arr
    .map((item) => {
      const form = String(item?.form ?? '').trim();
      const label = String(item?.label ?? '').trim();
      const cn = item?.cn !== undefined && item?.cn !== null ? String(item.cn).trim() : '';
      return cn ? { form, label, cn } : { form, label };
    })
    .filter((item) => item.form.length > 0 && item.label.length > 0);
}

export function sanitizeExercises(raw: unknown): WordExercise[] {
  const arr = parseJsonArray<Record<string, unknown>>(raw);
  const validTypes = new Set(['context', 'transform', 'collocation']);
  return arr
    .map((item): WordExercise | null => {
      const type = String(item?.type ?? '').trim();
      const sentence = String(item?.sentence ?? '').trim();
      const answer = String(item?.answer ?? '').trim();
      if (!validTypes.has(type) || !sentence || !answer || !/_{2,}/.test(sentence)) {
        return null;
      }
      const ex: WordExercise = {
        type: type as WordExercise['type'],
        sentence,
        answer,
      };
      if (item?.cn) ex.cn = String(item.cn).trim();
      if (item?.prompt) ex.prompt = String(item.prompt).trim();
      if (item?.explanation) ex.explanation = String(item.explanation).trim();
      if (Array.isArray(item?.distractors)) {
        const dist = item.distractors
          .map((d) => String(d ?? '').trim())
          .filter(Boolean);
        if (dist.length > 0) ex.distractors = dist;
      }
      return ex;
    })
    .filter((x): x is WordExercise => x !== null);
}

/** 将 D1 原始行序列化为前端统一结构 */
export function serializeVocabRow<T extends Record<string, any>>(row: T) {
  return {
    id: Number(row.id),
    semester_id: Number(row.semester_id),
    word: String(row.word ?? ''),
    phonetic: row.phonetic ? String(row.phonetic) : null,
    meaning: String(row.meaning ?? ''),
    example_en: row.example_en ? String(row.example_en) : null,
    example_cn: row.example_cn ? String(row.example_cn) : null,
    order: Number(row.order ?? 0),
    tier: normalizeTier(row.tier, 'high'),
    collocations: sanitizeCollocations(row.collocations),
    word_forms: sanitizeWordForms(row.word_forms),
    usage_note: row.usage_note ? String(row.usage_note) : null,
    exercises: sanitizeExercises(row.exercises),
    created_at: String(row.created_at ?? ''),
  };
}

export interface NormalizedImportWord {
  word: string;
  phonetic: string | null;
  meaning: string;
  example_en: string | null;
  example_cn: string | null;
  tier: WordTier;
  collocationsJson: string | null;
  wordFormsJson: string | null;
  usageNote: string | null;
  exercisesJson: string | null;
  // 标记导入项是否显式携带该字段，供 ON CONFLICT DO UPDATE 防止旧词表误清数据
  hasTier: boolean;
  hasCollocations: boolean;
  hasWordForms: boolean;
  hasUsageNote: boolean;
  hasExercises: boolean;
}

export function normalizeImportWord(raw: Record<string, any>): NormalizedImportWord | null {
  const word = String(raw?.w ?? raw?.word ?? raw?.wordText ?? '').trim();
  const meaning = String(raw?.m ?? raw?.meaning ?? raw?.meaningText ?? '').trim();
  if (!word || !meaning) return null;

  const hasTier = raw?.t !== undefined || raw?.tier !== undefined;
  const hasCollocations = raw?.col !== undefined || raw?.collocations !== undefined;
  const hasWordForms = raw?.wf !== undefined || raw?.word_forms !== undefined || raw?.wordForms !== undefined;
  const hasUsageNote = raw?.note !== undefined || raw?.usage_note !== undefined || raw?.usageNote !== undefined;
  const hasExercises = raw?.exq !== undefined || raw?.exercises !== undefined;

  const collocations = hasCollocations ? sanitizeCollocations(raw.col ?? raw.collocations) : [];
  const wordForms = hasWordForms ? sanitizeWordForms(raw.wf ?? raw.word_forms ?? raw.wordForms) : [];
  const exercises = hasExercises ? sanitizeExercises(raw.exq ?? raw.exercises) : [];
  const rawNote = raw?.note ?? raw?.usage_note ?? raw?.usageNote;
  const usageNote = rawNote ? String(rawNote).trim() || null : null;

  const rawPhonetic = raw?.p ?? raw?.phonetic ?? raw?.phoneticText;
  const rawExEn = raw?.ex ?? raw?.exampleEn ?? raw?.example_en ?? raw?.example;
  const rawExCn = raw?.exc ?? raw?.exampleCn ?? raw?.example_cn ?? raw?.exampleCnText;

  return {
    word,
    phonetic: rawPhonetic !== undefined && rawPhonetic !== null ? String(rawPhonetic).trim() || null : null,
    meaning,
    example_en: rawExEn !== undefined && rawExEn !== null ? String(rawExEn).trim() || null : null,
    example_cn: rawExCn !== undefined && rawExCn !== null ? String(rawExCn).trim() || null : null,
    tier: normalizeTier(raw?.t ?? raw?.tier, 'high'),
    collocationsJson: collocations.length > 0 ? JSON.stringify(collocations) : null,
    wordFormsJson: wordForms.length > 0 ? JSON.stringify(wordForms) : null,
    usageNote,
    exercisesJson: exercises.length > 0 ? JSON.stringify(exercises) : null,
    hasTier,
    hasCollocations,
    hasWordForms,
    hasUsageNote,
    hasExercises,
  };
}

// ============ 管理后台纯文本互转工具（免手写 JSON） ============

/** 每行格式: "deal with | 处理" */
export function formatCollocationsText(items: WordCollocation[]): string {
  return items.map((c) => `${c.en} | ${c.cn}`).join('\n');
}

export function parseCollocationsText(text: string): WordCollocation[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [en = '', ...rest] = line.split(/[|｜]/);
      return { en: en.trim(), cn: rest.join('|').trim() };
    })
    .filter((item) => item.en && item.cn);
}

/** 每行格式: "succeeded | 过去式" 或 "success | n. | 成功" */
export function formatWordFormsText(items: WordForm[]): string {
  return items
    .map((f) => (f.cn ? `${f.form} | ${f.label} | ${f.cn}` : `${f.form} | ${f.label}`))
    .join('\n');
}

export function parseWordFormsText(text: string): WordForm[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const parts = line.split(/[|｜]/).map((s) => s.trim());
      const [form = '', label = '', cn = ''] = parts;
      return cn ? { form, label, cn } : { form, label };
    })
    .filter((item) => item.form && item.label);
}