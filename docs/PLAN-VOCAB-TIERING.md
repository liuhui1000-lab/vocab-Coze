# 中考词汇通：单词考频三层分级掌握体系 — 详细执行方案（交接规格书）

> **文档用途**：本文档为可直接交付给执行模型落地的完整技术规格书，包含所有核心数值常量定义、数据库迁移 SQL、关键模块完整核心代码、API 契约、前端组件集成规范、离线批量打标工具链及验证命令。

---

## 一、目标与约束

### 1.1 业务目标
将当前单一流程（所有词统一 `learn → quiz → spell`，答错连拼 3 次）升级为按考频三层分级的精准掌握体系：
- **高频核心（`high`，含基础词）**：**四会 + 深度运用**（听读选义 + 拼写默写 + 搭配与词形运用，错题连续拼写强化 3 次）。
- **中频进阶（`mid`）**：**语境辨析 + 词形转换**（例句语境选词 4 选 1 + 词形转换填空；无扩展数据时自动从 `example_en` 挖空降级；错题回队列巩固 2 次，不强迫死拼原词）。
- **低频阅读（`low`）**：**见词识义**（仅考英选汉识别，**完全跳过拼写**；错题回队列复认 1 次即过，绝不进拼写惩罚）。

### 1.2 项目环境与工程红线（执行模型必读）
1. **技术栈**：Next.js 16 (App Router) + React 19 + Tailwind CSS v4 + Cloudflare Pages (`@opennextjs/cloudflare`) + Cloudflare D1 (SQLite)。
2. **数据无损红线**：
   - 严禁修改或重置 `user_progress`、`study_stats` 的现有表结构；
   - `vocab_words` 已有唯一约束 `UNIQUE(semester_id, word)`，重新导入已补全的词表时必须走 `ON CONFLICT(semester_id, word) DO UPDATE`，保留 `vocab_words.id` 不变，确保学生历史学习进度 0 丢失；
   - **仅在单词完整通过本轮流程（`tempStep === 2`）时才调用 `updateWordState()` 写进度和统计**（沿用历史提交 `81d4cb9` / `e1cc913` / `48e68d6` 的防丢与防重机制，不得破坏 `localStorage` 缓存和 `visibilitychange` + `keepalive` 同步）。
3. **运行环境**：本机为 Windows PowerShell 5.1，Node `v26.14.0`（原生支持 `node --test` 直接运行 `.ts/.mts`），本地 CLI 位于 `.\node_modules\.bin\tsc.cmd`、`.\node_modules\.bin\next.cmd`。
4. **Git 规范**：勿提交 `.wrangler/` 状态变化、`.secrets/` 或未跟踪乱码文件 `assets/涓冨勾绾ф勃鏁欑増浜斿洓鍒%3Ftxt`。

---

## 二、核心数值、枚举与业务规则定义（Single Source of Truth）

所有以下常量统一定义在 `src/lib/vocab-schema.ts` 与 `src/lib/tier-engine.ts`，**禁止在组件或 API 中散落硬编码魔法数字**。

### 2.1 层级枚举与常量配置表（`TIER_CONFIG`）

| 字段名 | `high`（高频核心） | `mid`（中频进阶） | `low`（低频阅读） | 说明 |
|---|---|---|---|---|
| `key` | `'high'` | `'mid'` | `'low'` | 存入 D1 `vocab_words.tier` 的标准值；DB 默认值 `'high'` |
| `label` | `'高频核心'` | `'中频进阶'` | `'低频阅读'` | 完整展示名 |
| `shortLabel` | `'高频'` | `'中频'` | `'低频'` | 列表/徽章短名 |
| `goalLabel` | `'四会 · 深度运用'` | `'语境 · 词形转换'` | `'见词识义'` | 学习页顶部目标提示 |
| `priority` | `0` | `1` | `2` | 抽词排序权重（越小越优先：`high → mid → low`） |
| `penaltyTarget` | `3` | `2` | `1` | 答错后需要答对的巩固次数 |
| `penaltyConsecutive` | `true` | `false` | `false` | `true`=原地连拼强化（肌肉记忆）；`false`=回队列稍后再考（防选择题连点） |
| `newWordInterval` | `3`（天） | `3`（天） | `4`（天） | 新词首次无错通过时的 SM-2 初始复习间隔 |
| `penaltyEfDelta` | `-2`（-0.2） | `-2`（-0.2） | `-1`（-0.1） | 惩罚模式通过时的 EF 扣减（EF 整数范围 `13..25`，对应 `1.3..2.5`） |
| `wrongEfDelta` | `-2`（-0.2） | `-2`（-0.2） | `-1`（-0.1） | 普通答错 EF 扣减 |
| `correctEfDelta` | `+1`（+0.1） | `+1`（+0.1） | `+1`（+0.1） | 一次答对 EF 增量（上限 `25`） |
| `deepReviewMinInterval` | `3`（天） | `null` | `null` | 仅 `high`：复习时 `interval >= 3` 且有搭配/词形题时升级为深度运用填空 |
| `badgeClass` | `bg-rose-50 text-rose-600 border-rose-200` | `bg-amber-50 text-amber-700 border-amber-200` | `bg-emerald-50 text-emerald-700 border-emerald-200` | 统一色标（红/琥珀/绿） |
| `barColorClass` | `bg-rose-500` | `bg-amber-500` | `bg-emerald-500` | 进度条填充色 |
| `activeChipClass` | `bg-rose-500 text-white border-rose-500` | `bg-amber-500 text-white border-amber-500` | `bg-emerald-500 text-white border-emerald-500` | 首页考频筛选按钮激活态样式 |

### 2.2 其他全局核心数值

| 常量名 | 数值 | 作用 |
|---|---|---|
| `EF_MIN` / `EF_MAX` / `EF_DEFAULT` | `13` / `25` / `25` | SM-2 易遗忘因子整数存储边界（除以 10 即 1.3 ~ 2.5） |
| `STUDY_DAY_CUTOFF_HOUR` | `4` | 每日凌晨 04:00 为学习日分界（沿用现有逻辑） |
| `SESSION_QUEUE_SIZE` | `30` | 单次活动队列滑动窗口大小（沿用现有逻辑） |
| `AUTO_SYNC_BATCH_SIZE` | `4` | 每完成 4 个词自动触发 `saveProgress`（沿用现有逻辑） |
| `HARD_WORD_MIN_FAILURES` | `4`（即 `failure_count > 3`） | 困难词判定阈值（沿用现有逻辑） |
| `QUIZ_OPTION_COUNT` | `4` | 选择题选项总数（1 正确 + 3 干扰） |
| `DEFAULT_SELECTED_TIERS` | `['high', 'mid', 'low']` | 首页默认全选三档 |
| `TIERS_STORAGE_KEY_PREFIX` | `'vocab_selected_tiers_'` | 持久化键名 `vocab_selected_tiers_${username}` |

### 2.3 导入别名映射表（`TIER_ALIAS_MAP`）
导入和校验时先执行 `String(raw).trim().toLowerCase()` 再查表：
- 映射为 `'high'`：`high`, `h`, `core`, `basic`, `1`, `高频`, `高频核心`, `基础`, `基础词`, `核心`, `四会`
- 映射为 `'mid'`：`mid`, `medium`, `m`, `2`, `中频`, `中频进阶`, `进阶`
- 映射为 `'low'`：`low`, `l`, `reading`, `3`, `低频`, `低频阅读`, `阅读`, `识义`
- 无法识别或空值：回退为 `'high'`（校验脚本里则报错提示，避免静默误标）。

### 2.4 五种题型与音频自动播放规则

| `StudyMode` | 中文名 | 适用层级 | 进卡自动播放音频 | 作答后播放音频 | 键盘抬升 (`keyboardHeight`) |
|---|---|---|---|---|---|
| `'learn'` | 学词卡 | 全部新词 | **是**（100ms 延迟） | 否 | 否 |
| `'quiz'` | 见词识义（英选汉） | `high` / `low` / `mid` 降级 | **是**（100ms 延迟） | 否（进卡已听过） | 否 |
| `'context_quiz'` | 语境辨析选词（句中 4 选 1） | `mid` | **否**（防剧透） | **是**（播目标词） | 否 |
| `'transform'` | 词形转换 / 搭配填空 | `mid` / `high` 进阶复习 | **否**（防剧透） | **是**（播 `answer`） | **是**（同 `spell`） |
| `'spell'` | 四会拼写默写 | `high` | **否**（点音标才播） | **是**（播目标词） | **是** |

### 2.5 分层训练路径状态机

```mermaid
flowchart TD
    S["按 高频→中频→低频 优先抽词"] --> T{"word.tier"}

    T -->|"high"| H_NEW{"新词?"}
    H_NEW -->|"是"| H_L["learn（词+搭配+词形）"] --> H_Q["quiz（英选汉）"] --> H_S["spell（拼写）"] --> DONE["完成 tempStep=2<br/>更新 SM-2 & 统计"]
    H_NEW -->|"否: interval>=3 且有搭配/变形题"| H_T["transform（搭配/词形填空）"] --> DONE
    H_NEW -->|"否: 其他复习"| H_Q

    T -->|"mid"| M_NEW{"新词?"}
    M_NEW -->|"是"| M_L["learn（词+词形族+辨析）"] --> M_BRANCH{"有 transform 题?"}
    M_NEW -->|"否"| M_REV{"有 transform 题?"}
    M_BRANCH -->|"是"| M_CQ1["context_quiz（无例句降级 quiz）"] --> M_TR["transform（词形转换填空）"] --> DONE
    M_BRANCH -->|"否: 例句可挖空"| M_Q2["quiz"] --> M_CQ2["context_quiz"] --> DONE
    M_BRANCH -->|"否: 无例句"| M_Q3["quiz"] --> DONE
    M_REV -->|"是"| M_CQ1
    M_REV -->|"否"| M_CQ_FALL["context_quiz（无例句降级 quiz）"] --> DONE

    T -->|"low"| L_NEW{"新词?"}
    L_NEW -->|"是"| L_L["learn（轻量学词卡）"] --> L_Q["quiz（见词识义）"] --> DONE
    L_NEW -->|"否"| L_Q

    H_Q & H_S & H_T -->|"答错"| P_H["惩罚：回队列后原地连拼 spell 3 次"] --> DONE
    M_CQ1 & M_TR & M_Q2 & M_CQ2 & M_Q3 & M_CQ_FALL -->|"答错"| P_M["惩罚：回队列累计答对核心题 2 次"] --> DONE
    L_Q -->|"答错"| P_L["惩罚：回队列再答对 quiz 1 次"] --> DONE
```

---

## 三、分模块详细改动与核心程序段落

> 按以下 1 → 7 顺序依次实施，每步都可独立类型检查。

---

### 模块 1：数据库 Schema 与无损迁移

#### [NEW] `d1/migrations/002_vocab_tiers.sql`
```sql
-- ============================================
-- 迁移 002：单词考频三层分级与深度运用元数据
--
-- 说明：
--   1) vocab_words 新增 tier（默认 'high'）及 4 个可选元数据列；
--   2) 存量词条无损保留，user_progress 与 study_stats 无需改动；
--   3) SQLite ALTER TABLE ADD COLUMN 不支持 IF NOT EXISTS，本脚本仅执行一次。
--
-- 执行方式：
--   npx wrangler d1 execute vocab-app-db --remote --file d1/migrations/002_vocab_tiers.sql
--   （本地库将 --remote 改为 --local；或在 Cloudflare D1 Console 直接执行）
-- ============================================

ALTER TABLE vocab_words ADD COLUMN tier TEXT NOT NULL DEFAULT 'high';
ALTER TABLE vocab_words ADD COLUMN collocations TEXT;
ALTER TABLE vocab_words ADD COLUMN word_forms TEXT;
ALTER TABLE vocab_words ADD COLUMN usage_note TEXT;
ALTER TABLE vocab_words ADD COLUMN exercises TEXT;

CREATE INDEX IF NOT EXISTS idx_vocab_tier ON vocab_words(tier);
CREATE INDEX IF NOT EXISTS idx_vocab_semester_tier ON vocab_words(semester_id, tier);
```

#### [MODIFY] `d1/schema.sql`
在 `CREATE TABLE IF NOT EXISTS vocab_words (...)` 内新增上述 5 列（置于 `"order"` 之后、`created_at` 之前），并在 `CREATE UNIQUE INDEX IF NOT EXISTS idx_vocab_semester_word` 下追加 `idx_vocab_tier` 与 `idx_vocab_semester_tier`。

---

### 模块 2：数据结构、常量与安全解析层（含 TypeScript 运行配置）

#### [MODIFY] `tsconfig.json` & `package.json`（前置配置，必做）
1. **`tsconfig.json`**：在 `compilerOptions` 中增加 `"allowImportingTsExtensions": true`（当前已启用 `"noEmit": true` 与 `"moduleResolution": "bundler"`，开启此项后既允许 `tsc --noEmit` 通过显式 `.ts` 扩展名导入，也兼容 Next.js Webpack/Turbopack 打包，且是 Node 26 `node --test` 原生 ESM 解析通过的前提）。
2. **`package.json`（可选便捷脚本）**：在 `scripts` 中增加 `"test": "node --test tests/vocab-schema.test.mts tests/tier-engine.test.mts"`（注意：本机 Windows PATH 未安装 `pnpm`，本地验收仍直接使用 `node --test ...`）。

#### [NEW] `src/lib/vocab-schema.ts`
> **Node 26 原生类型剥离硬性规范（适用于 `vocab-schema.ts`、`tier-engine.ts`、`vocab-utils.ts`、`types.ts` 及 `tests/*.test.mts`）**：
> 1. 所有上述纯逻辑文件与测试文件之间的**相对 `import` 必须使用相对路径且显式带 `.ts` 扩展名**（如 `'./vocab-schema.ts'`、`'./types.ts'`），严禁混用 `@/...` 别名或省略 `.ts`（否则 Node 26 ESM 解析器报 `ERR_MODULE_NOT_FOUND`）；
> 2. 仅使用**可擦除 TypeScript 语法**：禁止 `enum`、`namespace`、构造函数参数属性（`constructor(public x)`）；类型重导出必须写 `export type`（与当前 `isolatedModules: true` 一致）。

```ts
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
```

#### [MODIFY] `src/lib/types.ts`
在既有 `VocabWord` 与 `SessionWord` 中加入 `[新增]` 字段（以下展示扩展后的完整接口定义，标明 `[既有]` 与 `[新增]`）：
```ts
import type { WordTier, WordCollocation, WordForm, WordExercise, StudyMode } from './vocab-schema.ts';

export interface VocabWord {
  id: number;                    // [既有]
  semester_id: number;           // [既有]
  word: string;                  // [既有]
  phonetic: string | null;       // [既有]
  meaning: string;               // [既有]
  example_en: string | null;     // [既有]
  example_cn: string | null;     // [既有]
  order: number;                 // [既有]
  tier: WordTier;                // [新增]
  collocations: WordCollocation[]; // [新增]
  word_forms: WordForm[];        // [新增]
  usage_note: string | null;     // [新增]
  exercises: WordExercise[];     // [新增]
  created_at: string;            // [既有]
}

export interface SessionWord extends WordWithProgress {
  tempStep: number;              // [既有] 0=未开始, 1=进行中, 2=本轮已完成（保持既有统计与结算兼容）
  studySteps: StudyMode[];       // [新增] 本词本轮需要完成的题型序列
  stepIndex: number;             // [新增] 当前所处 studySteps 下标
  penaltyMode: StudyMode;        // [新增] 错题惩罚所用的题型
  penaltyTarget: number;         // [新增] 惩罚达标次数（high=3, mid=2, low=1）
  inPenalty: boolean;            // [既有]
  penaltyProgress: number;       // [既有]
  isNewThisSession: boolean;     // [既有]
}
```

#### [MODIFY] `src/lib/vocab-utils.ts`
- 将文件末尾既有 `import type { WordWithProgress } from '@/lib/types';` 统一迁移到文件顶部并改为显式 `.ts` 相对导入 `import type { WordWithProgress } from './types.ts';`；
- 既有未调用函数 `getWordsToReview` / `getNewWords`（`:109-122`）保持不动避免破坏潜在外部引用，实际抽词统一走 `selectSessionWords`；
- 扩展 `calculateNextReview` 增加第 7 个可选参数 `tier: WordTier = 'high'`（完全向后兼容旧调用；第 5 参 `failureCount` 为历史保留形参，请保留勿删）：
```ts
import type { WordWithProgress } from './types.ts';
import { TIER_CONFIG, type WordTier } from './vocab-schema.ts';

export function calculateNextReview(
  success: boolean,
  currentEf: number,
  currentInterval: number,
  isNewWord: boolean = false,
  failureCount: number = 0, // 历史保留形参（当前算法未直接使用，勿删以保签名兼容）
  justFinishedPenalty: boolean = false,
  tier: WordTier = 'high'
): { ef: number; interval: number; nextReview: string } {
  const cfg = TIER_CONFIG[tier] ?? TIER_CONFIG.high;
  let ef = currentEf;
  let interval = currentInterval;

  if (success) {
    if (justFinishedPenalty) {
      ef = Math.max(13, ef + cfg.penaltyEfDelta); // high/mid: -2, low: -1
      interval = 1;
    } else {
      ef = Math.min(25, ef + cfg.correctEfDelta);
      if (isNewWord) {
        interval = cfg.newWordInterval; // high/mid: 3, low: 4
      } else {
        interval = Math.ceil(Math.max(1, interval) * (ef / 10));
      }
    }
  } else {
    ef = Math.max(13, ef + cfg.wrongEfDelta);
    interval = 1;
  }

  const baseDate = getStudyDayDate();
  const nextReviewDate = new Date(baseDate);
  nextReviewDate.setDate(nextReviewDate.getDate() + interval);
  const nextReview = formatDate(nextReviewDate);
  return { ef, interval, nextReview };
}
```

#### [MODIFY] `src/lib/db-helpers.ts`
- 在 `VocabWordRow` 中增加 5 个原始数据库列定义：
  `tier?: string | null; collocations?: string | null; word_forms?: string | null; usage_note?: string | null; exercises?: string | null;`
- **职责单一约束**：`getVocabWords(db, semesterId)` 保持返回原始 `Promise<VocabWordRow[]>`（不做 JSON 解析），由全部读路由在响应边界统一调用 `serializeVocabRow()`，避免与路由层重复序列化或引发调用方返回类型冲突。

---

### 模块 3：核心分层学习与出题引擎

#### [NEW] `src/lib/tier-engine.ts`
完整核心实现如下，所有关键边界（词边界防误挖、句首大写防剧透、同词性干扰项挑选、无扩展数据自动降级、三档惩罚流转、高频优先排序）均已处理完毕：

```ts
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
  sentence: string;        // 含 ______ 挖空的英文句
  cn: string | null;       // 句意翻译
  options: string[];       // 4 个英文词/短语选项（统一词典形态，避免句首大写泄密）
  correctAnswer: string;   // 匹配 options 中的正确项
  fillDisplay: string;     // 作答后回填到空格里的精确形态（如句首大写或过去式）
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
    const match = exampleEn.match(re);
    if (match && match.index !== undefined) {
      const matchedToken = match[0];
      const sentence =
        exampleEn.slice(0, match.index) +
        '______' +
        exampleEn.slice(match.index + matchedToken.length);
      const matchedForm = formMap.get(matchedToken.toLowerCase());
      const isInflected = matchedToken.toLowerCase() !== word.trim().toLowerCase();
      return { sentence, matchedToken, matchedForm, isInflected };
    }
  }
  return null;
}

// ============ 3. 题目生成函数 ============

/** 是否具备专有名词特征（词典原形首字母大写） */
function isProperNoun(word: string): boolean {
  return /^[A-Z]/.test(word.trim());
}

/** 挑选英文干扰项（优先同词性 + 同分类，保证不与正确答案冲突） */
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

  for (const d of preset) {
    const clean = d.trim();
    if (clean && !seen.has(clean.toLowerCase())) {
      seen.add(clean.toLowerCase());
      result.push(clean);
      if (result.length >= needed) return result;
    }
  }

  const targetPos = extractPosTag(targetWord.meaning);
  const pool = allWords.filter((w) => w.id !== targetWord.id);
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

/** 构造语境选词填空题（Context Quiz） */
export function buildContextQuestion(
  word: VocabWord,
  allWords: VocabWord[]
): ContextQuizQuestion | null {
  const custom = word.exercises?.find((e) => e.type === 'context');
  if (custom) {
    // 防止句首大写泄露答案：非专有名词统一以小写展示选项，fillDisplay 保留精确回填词
    const optionCorrect = isProperNoun(word.word) ? custom.answer : custom.answer.toLowerCase();
    const distractors = pickEnglishDistractors(word, optionCorrect, allWords, 3, custom.distractors);
    if (distractors.length < 1) return null;
    return {
      mode: 'context_quiz',
      sentence: custom.sentence.replace(/_{2,}/g, '______'),
      cn: custom.cn ?? word.example_cn ?? null,
      options: shuffleArray([optionCorrect, ...distractors]),
      correctAnswer: optionCorrect,
      fillDisplay: custom.answer,
      explanation: custom.explanation ?? word.usage_note ?? undefined,
    };
  }

  const cloze = tryClozeExample(word.example_en, word.word, word.word_forms);
  if (!cloze) return null;

  // 选项统一用词典原形（若句中本身出现的是变形，选项仍用词典原形以考“语境辨析”且不靠词形猜出答案）
  const optionCorrect = word.word.trim();
  const distractors = pickEnglishDistractors(word, optionCorrect, allWords, 3);
  if (distractors.length < 1) return null;

  return {
    mode: 'context_quiz',
    sentence: cloze.sentence,
    cn: word.example_cn ?? null,
    options: shuffleArray([optionCorrect, ...distractors]),
    correctAnswer: optionCorrect,
    fillDisplay: cloze.matchedToken,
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

  // 其次：从 example_en 中匹配 word_forms（变形词）自动生成中考风格“用所给词的适当形式填空”
  if (word.word_forms && word.word_forms.length > 0) {
    const cloze = tryClozeExample(word.example_en, word.word, word.word_forms);
    if (cloze && cloze.isInflected) {
      return {
        mode: 'transform',
        subType: 'transform',
        sentence: cloze.sentence,
        cn: word.example_cn ?? null,
        prompt: word.word,
        answer: isProperNoun(word.word) ? cloze.matchedToken : cloze.matchedToken.toLowerCase(),
        explanation: cloze.matchedForm
          ? `${word.word} → ${cloze.matchedForm.form}（${cloze.matchedForm.label}${cloze.matchedForm.cn ? `：${cloze.matchedForm.cn}` : ''}）`
          : `${word.word} → ${cloze.matchedToken}`,
      };
    }

    // 再次：直接基于 word_forms 出词形转换卡
    const wf = word.word_forms.find((f) => f.form.toLowerCase() !== word.word.toLowerCase()) ?? word.word_forms[0];
    if (wf) {
      return {
        mode: 'transform',
        subType: 'transform',
        sentence: `写出 "${word.word}" 的【${wf.label}】形式：______`,
        cn: wf.cn ?? word.meaning,
        prompt: `${word.word} → ${wf.label}`,
        answer: isProperNoun(wf.form) ? wf.form : wf.form.toLowerCase(),
        explanation: `${word.word} → ${wf.form}（${wf.label}${wf.cn ? `：${wf.cn}` : ''}）`,
      };
    }
  }

  return null;
}

/** 构造英选汉识义选择题 */
export function buildMeaningQuizQuestion(word: VocabWord, allWords: VocabWord[]): QuizQuestion {
  const correct = word.meaning;
  const targetPos = extractPosTag(word.meaning);
  const pool = allWords.filter((w) => w.id !== word.id && w.meaning !== correct);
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
      if (distractors.length >= 3) break;
    }
  }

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

  if (tier === 'low') {
    return {
      studySteps: isNewWord ? ['learn', 'quiz'] : ['quiz'],
      penaltyMode: 'quiz',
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
        studySteps: isNewWord ? ['learn', 'quiz', 'context_quiz'] : ['context_quiz'],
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

  return {
    studySteps: isNewWord
      ? ['learn', 'quiz', 'spell']
      : canDeepReview
        ? ['transform']
        : ['quiz', 'spell'],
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
```

---

### 模块 4：后端 API 改动与核心 SQL

#### 4.0 词库全量读路径序列化清单（务必全部覆盖）
全部 4 条读词接口统一通过 `serializeVocabRow` 将 `collocations` / `word_forms` / `exercises` JSON 字符串反序列化为数组（损坏 JSON 容错为 `[]`）、将缺失/空串 `tier` 归一化为 `'high'`：
1. `GET /api/vocab/[semesterId]`（[src/app/api/vocab/[semesterId]/route.ts](file:///C:/Users/Administrator/downloads/Voca-Coze/src/app/api/vocab/%5BsemesterId%5D/route.ts)）：调用 `getVocabWords(db, id)` 后执行 `words.map(serializeVocabRow)`；
2. `GET /api/vocab`（[src/app/api/vocab/route.ts](file:///C:/Users/Administrator/downloads/Voca-Coze/src/app/api/vocab/route.ts) `:137-142`）：对 `result.results` 执行 `.map(serializeVocabRow)`；
3. `GET /api/admin/vocab`（[src/app/api/admin/vocab/route.ts](file:///C:/Users/Administrator/downloads/Voca-Coze/src/app/api/admin/vocab/route.ts)）：对 `result.results` 执行 `.map(serializeVocabRow)`；
4. `GET /api/admin/vocab/word`（[src/app/api/admin/vocab/word/route.ts](file:///C:/Users/Administrator/downloads/Voca-Coze/src/app/api/admin/vocab/word/route.ts)）：对单条 `word` 执行 `serializeVocabRow(word)`。
5. 另：`GET /api/learn/overview` 自带 SQL 聚合，通过 `COALESCE(NULLIF(tier, ''), 'high')` 保持与 `serializeVocabRow` 完全一致的容错口径。

#### 4.1 [MODIFY] `src/app/api/admin/vocab/route.ts`

1. **`GET`**：增加可选 `?tier=high|mid|low` 过滤，结果统一用 `serializeVocabRow` 序列化：
   ```ts
   const tierParam = parseTierStrict(searchParams.get('tier'));
   const result = tierParam
     ? await db
         .prepare('SELECT * FROM vocab_words WHERE semester_id = ? AND tier = ? ORDER BY "order" ASC')
         .bind(parseInt(semesterId), tierParam)
         .all()
     : await db
         .prepare('SELECT * FROM vocab_words WHERE semester_id = ? ORDER BY "order" ASC')
         .bind(parseInt(semesterId))
         .all();
   return NextResponse.json({
     words: result.results.map((r) => serializeVocabRow(r as Record<string, any>)),
     count: result.results.length,
   });
   ```

2. **`POST`（批量导入 — 核心幂等保数据 SQL）**：
   使用 `normalizeImportWord(w)` 归一化后，执行如下参数化 SQL（**17 个绑定参数**），确保旧格式词表重导绝不覆盖已维护的 `tier/collocations/word_forms/usage_note/exercises`，而补全词表原地无损刷新：
   ```ts
   await db
     .prepare(`
       INSERT INTO vocab_words (
         semester_id, word, phonetic, meaning, example_en, example_cn, "order",
         tier, collocations, word_forms, usage_note, exercises
       )
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(semester_id, word) DO UPDATE SET
         phonetic     = COALESCE(NULLIF(excluded.phonetic, ''), vocab_words.phonetic),
         meaning      = excluded.meaning,
         example_en   = COALESCE(NULLIF(excluded.example_en, ''), vocab_words.example_en),
         example_cn   = COALESCE(NULLIF(excluded.example_cn, ''), vocab_words.example_cn),
         tier         = CASE WHEN ? = 1 THEN excluded.tier ELSE vocab_words.tier END,
         collocations = CASE WHEN ? = 1 THEN excluded.collocations ELSE vocab_words.collocations END,
         word_forms   = CASE WHEN ? = 1 THEN excluded.word_forms ELSE vocab_words.word_forms END,
         usage_note   = CASE WHEN ? = 1 THEN excluded.usage_note ELSE vocab_words.usage_note END,
         exercises    = CASE WHEN ? = 1 THEN excluded.exercises ELSE vocab_words.exercises END
     `)
     .bind(
       semesterId,
       item.word,
       item.phonetic,
       item.meaning,
       item.example_en,
       item.example_cn,
       startOrder + idx,
       item.tier,
       item.collocationsJson,
       item.wordFormsJson,
       item.usageNote,
       item.exercisesJson,
       item.hasTier ? 1 : 0,
       item.hasCollocations ? 1 : 0,
       item.hasWordForms ? 1 : 0,
       item.hasUsageNote ? 1 : 0,
       item.hasExercises ? 1 : 0
     )
     .run();
   ```

3. **新增 `PATCH`（后台勾选批量改层级）**：
   ```ts
   export async function PATCH(request: Request) {
     try {
       const body = await request.json();
       const { adminUsername, wordIds, tier } = body;
       if (!adminUsername) return NextResponse.json({ error: '需要管理员权限' }, { status: 403 });
       const validTier = parseTierStrict(tier);
       if (!validTier) return NextResponse.json({ error: '无效的考频层级' }, { status: 400 });
       if (!Array.isArray(wordIds) || wordIds.length === 0) {
         return NextResponse.json({ error: '请选择至少一个单词' }, { status: 400 });
       }
       const ids = wordIds.map((id: unknown) => Number(id)).filter((n: number) => Number.isInteger(n) && n > 0);
       if (ids.length === 0) return NextResponse.json({ error: '无效的单词 ID 列表' }, { status: 400 });

       const db = getDB();
       const adminCheck = await checkAdmin(db, adminUsername);
       if (!adminCheck.success) return NextResponse.json({ error: adminCheck.error }, { status: 403 });

       // 分批执行避免 SQLite 绑定变量超限（每批 80 个）
       let updated = 0;
       for (let i = 0; i < ids.length; i += 80) {
         const chunk = ids.slice(i, i + 80);
         const placeholders = chunk.map(() => '?').join(',');
         const res = await db
           .prepare(`UPDATE vocab_words SET tier = ? WHERE id IN (${placeholders})`)
           .bind(validTier, ...chunk)
           .run();
         updated += res.meta?.changes ?? 0;
       }
       return NextResponse.json({ success: true, updated, tier: validTier });
     } catch (error) {
       console.error('Error batch updating tier:', error);
       return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
     }
   }
   ```

#### 4.2 [MODIFY] `src/app/api/admin/vocab/word/route.ts`
- `POST`：使用 `normalizeImportWord(word)` 解析并写入 `tier, collocations, word_forms, usage_note, exercises`。
- `PUT`：支持按需更新 `tier`（经 `parseTierStrict` 校验）、`collocations`（数组自动 `JSON.stringify` 或空数组转 `null`）、`word_forms`、`usage_note`、`exercises`。
- `GET`：返回 `serializeVocabRow(word)`。

#### 4.3 [MODIFY] `src/app/api/vocab/[semesterId]/route.ts` 与 `src/app/api/vocab/route.ts`
- `GET` 统一返回 `words.map(serializeVocabRow)`。
- `POST /api/vocab` 同步使用上述 17 参数 `ON CONFLICT DO UPDATE` SQL。

#### 4.4 [MODIFY] `src/app/api/learn/overview/route.ts`
新增按考频维度的聚合统计 `by_tier`：
```ts
// 在原 SQL 查询之后追加：
const tierTotalsResult = await db
  .prepare(`
    SELECT COALESCE(NULLIF(tier, ''), 'high') AS tier, COUNT(*) AS total
    FROM vocab_words
    GROUP BY COALESCE(NULLIF(tier, ''), 'high')
  `)
  .all<any>();

// 并在第 3 步 progressResult SQL 中把 w.tier 一并查出：
// SELECT p.word_id, p.semester_id, p.state, p.next_review, p.in_penalty, p.penalty_progress, p.failure_count,
//        w.word, w.meaning, COALESCE(NULLIF(w.tier, ''), 'high') AS tier
// FROM user_progress p JOIN vocab_words w ON w.id = p.word_id ...

const byTierMap = new Map<WordTier, { tier: WordTier; total_words: number; learned: number; due_today: number; penalty: number }>([
  ['high', { tier: 'high', total_words: 0, learned: 0, due_today: 0, penalty: 0 }],
  ['mid',  { tier: 'mid',  total_words: 0, learned: 0, due_today: 0, penalty: 0 }],
  ['low',  { tier: 'low',  total_words: 0, learned: 0, due_today: 0, penalty: 0 }],
]);

for (const r of tierTotalsResult.results || []) {
  const t = normalizeTier(r.tier, 'high');
  byTierMap.get(t)!.total_words += Number(r.total || 0);
}
for (const p of progressRows) {
  const t = normalizeTier(p.tier, 'high');
  const agg = byTierMap.get(t)!;
  if (p.state !== 'new') {
    agg.learned++;
    if (p.next_review && String(p.next_review).slice(0, 10) <= today) agg.due_today++;
  }
  if (Number(p.in_penalty) === 1) agg.penalty++;
}

// overview 中追加：by_tier: ['high', 'mid', 'low'].map((t) => byTierMap.get(t)!)
// includeWords=1 时每个词额外附带 tier: normalizeTier(p.tier, 'high')
```

#### 4.5 [MODIFY] `src/app/api/init-data/route.ts`
为初始化示例数据分配多样化 `tier`（约 50% `high`、30% `mid`、20% `low`），并为典型词（如 `decide`、`succeed`/`achieve`、`advantage`、`ancient`、`environment`、`ferry`、`centimetre`/`mascot` 等）补充 `collocations`、`word_forms`、`usage_note`、`exercises` 样例，确保本地全新库开箱即可测通 3 档 5 题型。

---

### 模块 5：前端学习 UI 与子组件设计

#### 5.1 新增 4 个独立子组件（`src/components/study/`）

1. **`src/components/study/TierBadge.tsx`**
   - 导出 `TierBadge({ tier, compact?: boolean })`：按 `TIER_CONFIG[tier].badgeClass` 渲染圆角徽章。
   - 导出 `TierFilterBar({ words, selectedTiers, onToggle, onSelectAll })`：首页分类选择下方渲染三档统计筛选按钮（显示每档 `已学/总数`），点击切换；若当前仅剩 1 档选中再点击它，自动恢复全选 3 档（保证绝不出现 0 选空态）。

2. **`src/components/study/LearnCardExtras.tsx`**
   - Props：`{ word: VocabWord; compact?: boolean }`
   - 渲染规则：
     - 有 `collocations.length > 0`：展示“📌 核心搭配”区块（indigo 浅底胶囊：`en` 粗体 + `cn` 灰字）；
     - 有 `word_forms.length > 0`：展示“🔄 词形变化”区块（flex-wrap 标签：`label` 徽章 + `form` 粗体 + 可选 `cn`）；
     - 有 `usage_note`：展示“💡 辨析 / 考点”浅琥珀提示条；
     - `compact=true` 用于答题反馈区，避免占满手机屏幕。

3. **`src/components/study/ContextQuizCard.tsx`**
   - Props：
     ```ts
     interface ContextQuizCardProps {
       question: ContextQuizQuestion;
       selectedOption: string | null;
       onSelect: (option: string) => void;
       word: SessionWord;
     }
     ```
   - 渲染要点：
     - 把 `question.sentence` 按 `______` 拆分为前后段，中间渲染带下划线槽位；作答前显示空白槽，作答后自动高亮填入 `question.fillDisplay`（答对绿底、答错红底）。
     - 4 个英文选项按钮：作答前可点击；作答后锁定，**正确选项绿框绿底 (`border-green-500 bg-green-50`)，用户误选项红框红底 (`border-red-500 bg-red-50`)**。
     - 作答后显示：中文句意 `question.cn`、发音按钮（点击重播 `word.word`）、`question.explanation` 与精简版 `<LearnCardExtras compact />`。

4. **`src/components/study/TransformCard.tsx`**
   - Props：
     ```ts
     interface TransformCardProps {
       question: TransformQuestion;
       feedback: StepFeedback | null;
       onSubmit: (value: string) => void;
       inputKey: string;
       word: SessionWord;
     }
     ```
   - 渲染要点：
     - 顶部标签区分 `🔄 词形转换` vs `📌 高频搭配运用`；
     - 展示挖空英文句 + 醒目提示胶囊（如 `提示词：succeed` 或 `搭配含义：处理`）；
     - 输入框 `id="transform-input"`（`autoFocus`, `autoComplete="off"`, `autoCorrect="off"`, `spellCheck={false}`），按 Enter 触发 `onSubmit`；复用移动端 `scrollIntoView` 与底部按钮随 `keyboardHeight` 上移逻辑；
     - 作答后展示正确标准答案 `question.answer`、句意 `question.cn`、`question.explanation` 与发音按钮。

#### 5.2 [MODIFY] `src/app/VocabAppContent.tsx` 精确改造点

1. **统一作答反馈状态**：
   用 `currentQuestion: StepQuestion | null` 与 `stepFeedback` 取代分散的 `options / showAnswer / spellResult`：
   ```ts
   interface StepFeedback {
     correct: boolean;
     completed?: boolean;
     needMore?: number;
     stayOnSameWord?: boolean;
     correctAnswerText: string;
     selectedOption?: string;
     explanation?: string;
   }
   ```
2. **新增 `selectedTiers` 状态与持久化**：
   - 初始化从 `localStorage.getItem(TIERS_STORAGE_KEY_PREFIX + username)` 读取，缺省 `DEFAULT_SELECTED_TIERS`；
   - `scopedWords = useMemo(() => allWords.filter(w => selectedTiers.includes(normalizeTier(w.tier))), [allWords, selectedTiers])`；
   - `getStats()` 基于 `scopedWords` 计算总量/已学/待复习/困难词，同时补充 `tierStats`（始终基于 `allWords` 计算三档汇总，方便首页筛选条随时看到每档总量）。
3. **重构 `startSession(type)`**：
   - 调用 `selectSessionWords(allWords, selectedTiers, { type, sessionLimit, dailyLimit, newWordsAlreadyAllocated: newWordsInSession })`；
   - 将返回的 `selected` 经 `shuffleArray(selected).map(w => buildSessionWord(w, allWords))` 构造 `SessionWord[]`；
   - 注意：`nextCard` 使用 `getCurrentStudyMode(next)` 和 `generateStepQuestion(next, newMode, allWords)` 设置 `mode` 与 `currentQuestion`，不再写死 `tempStep === 0 / 1 / 1.5`。
4. **统一作答处理函数 `handleStepAnswer(isCorrect, meta)`**：
   ```ts
   const res = advanceSessionWord(currentWord, mode, isCorrect);
   // 同步更新 sessionWords / sessionWordsRef / queue / queueRef / currentWord / currentWordRef
   // 若 mode 为 context_quiz / transform / spell，作答后立即 playWord(resAudioTarget)
   setStepFeedback({
     correct: isCorrect,
     completed: res.completed,
     needMore: res.needMore,
     stayOnSameWord: res.stayOnSameWord,
     correctAnswerText: meta.correctAnswerText,
     selectedOption: meta.selectedOption,
     explanation: meta.explanation,
   });
   if (res.shouldUpdateProgress) {
     await updateWordState(res.updatedWord, true, res.justFinishedPenalty);
   }
   ```
   - `updateWordState` 内调用 `calculateNextReview(success, currentEf, currentInterval, isNewWord, currentFailureCount, justFinishedPenalty, normalizeTier(word.tier))`。
5. **统一 `handleNext()`**：
   - `mode === 'learn'` → 调 `advanceSessionWord(currentWord, 'learn', true)` 并立刻 `nextCard(...)`；
   - 其他模式且 `stepFeedback` 存在：
     - 若 `stepFeedback.stayOnSameWord`（高频惩罚连拼未满 3 次）：`setStepFeedback(null)` 留在本词继续拼；
     - 否则 `nextCard(sessionWordsRef.current, queueRef.current)`。
6. **音频副作用修改**（位于 `src/app/VocabAppContent.tsx:370-376`，即 study 视图监听 `[currentWord?.id, mode]` 并调用 `playWord` 的 `useEffect`）：
   ```ts
   useEffect(() => {
     if (currentWord?.id && (mode === 'learn' || mode === 'quiz')) {
       const timer = setTimeout(() => playWord(currentWord.word), 100);
       return () => clearTimeout(timer);
     }
   }, [currentWord?.id, mode]);
   ```
   > **跨会话惩罚说明（既有行为保持不变）**：`/api/progress` 的 `user_progress` 写入列不包含 `penalty_progress` 且未完成词不落库，因此惩罚连拼/巩固仅在当前学习会话内生效，**不支持跨刷新/跨会话续接惩罚计数**，执行时勿额外改写 `/api/progress` 表结构。
7. **Study 顶部条与底部按钮**：
   - 顶部进度右侧展示 `<TierBadge tier={currentWord.tier} compact />` 与 `TIER_CONFIG[currentWord.tier].goalLabel`；
   - 惩罚条文案按层级动态显示：`🔥 强化中 (${currentWord.penaltyProgress}/${currentWord.penaltyTarget})`；
   - `isInputMode = mode === 'spell' || mode === 'transform'`：控制底部提交按钮和 `keyboardHeight` 抬升。
8. **内置 `stats` / `list` / `hard` 视图**：
   - `stats` 增加“按考频掌握进度”卡片；
   - `list` 增加考频切换 tab（`全部 / 高频 / 中频 / 低频`），每行展示 `<TierBadge compact />` 以及搭配/变形数量小标；
   - `hard` 每行展示 `<TierBadge compact />`。

#### 5.3 [MODIFY] `src/app/learn/overview/page.tsx`
- 扩展 `Overview` 接口新增 `by_tier?: Array<{ tier: WordTier; total_words: number; learned: number; due_today: number; penalty: number }>`；
- 在“累计学习”卡片下方、“各分类明细”卡片上方，新增 **“按考频掌握进度”** 卡片，展示 `高频核心 / 中频进阶 / 低频阅读` 三条彩色进度条与待复习数。

---

### 模块 6：管理后台改造

#### [MODIFY] `src/app/admin/page.tsx`

0. **同步本地 `Word` 接口**：文件顶部（`:24-33`）使用了本地 `interface Word`（而非复用 `@/lib/types`），须改为直接 `import type { VocabWord } from '@/lib/types'`，或在本地 `Word` 接口同步补齐 `tier`、`collocations`、`word_forms`、`usage_note`、`exercises` 字段。

1. **导入解析器升级（兼容多行扩展 JSON + 旧逐行格式）**：
   ```ts
   function parseImportPayload(rawText: string): { words: any[]; error?: string } {
     const trimmed = rawText.trim();
     if (!trimmed) return { words: [], error: '请输入单词数据' };

     // 1) 优先尝试标准 JSON.parse（支持多行嵌套 collocations / word_forms / exercises）
     try {
       const parsed = JSON.parse(trimmed);
       if (Array.isArray(parsed)) return { words: parsed };
       if (parsed && Array.isArray(parsed.words)) return { words: parsed.words };
     } catch {
       // 回落到历史单行 JS 对象字面量解析（保持对 assets/vocab_fixed.txt 的 100% 兼容）
     }
     // ...保留原有逐行解析与重复字段校验逻辑...
   }
   ```
2. **新增“导出当前分类 JSON”按钮**：
   在“批量导入”和“单词列表”两处均可点击，调用 `GET /api/admin/vocab?semesterId=...`，将当前分类导出为标准导入格式 JSON 文件（`vocab-semester-${id}.json`），方便直接交给离线脚本/AI 补全。
3. **单词列表 Tab 升级**：
   - 新增状态：`tierFilter: 'all' | WordTier`、`selectedWordIds: Set<number>`；
   - 顶部展示三档词数统计条与考频筛选下拉框；
   - 表格首列增加全选/单选复选框；新增“考频 & 扩展”列展示 `<TierBadge compact />` 及 `搭配(n)` / `变形(n)` / `题(n)` 角标；
   - 当 `selectedWordIds.size > 0` 时弹出批量操作条：调用 `PATCH /api/admin/vocab` 一键设为 `高频核心` / `中频进阶` / `低频阅读`。
4. **单条新增/编辑单词弹窗升级**：
   `wordForm` 扩展为：
   ```ts
   {
     word: '', phonetic: '', meaning: '', example_en: '', example_cn: '',
     tier: 'high' as WordTier,
     collocationsText: '',  // 每行: deal with | 处理
     wordFormsText: '',     // 每行: succeeded | 过去式  或  success | n. | 成功
     usage_note: '',
     exercisesJson: '',     // 折叠高级区，留空不填；填了则提交前 JSON.parse 校验
   }
   ```
   打开编辑弹窗时用 `formatCollocationsText` / `formatWordFormsText` 回填；保存时用 `parseCollocationsText` / `parseWordFormsText` 转回结构化数组提交 API。

---

### 模块 7：离线 AI 批量打标工具链与指南

#### [NEW] `scripts/vocab-enrich-tool.mjs`
纯 Node ESM 脚本（零第三方依赖），提供 2 个子命令：
1. `node scripts/vocab-enrich-tool.mjs split <input.txt|json> [--batch 50] [--out ./tmp-batches]`
   - 支持读取后台导出的标准 JSON 或历史 `.txt`（如 `assets/vocab_fixed.txt`，该文件为 548 行无引号键的 JS 对象字面量，如 `{ w: "luckily", p: "...", m: "...", ex: "...", exc: "..." },`，直接 `JSON.parse` 必失败）；
   - **宽容解析策略**：先尝试标准 `JSON.parse`；若失败，则逐行剔除 `[` / `]` 与行尾逗号，提取以 `{` 开头的行，通过 Node `vm.runInNewContext('(' + cleanLine + ')', Object.create(null), { timeout: 50 })`（或受控正则键加引号规范化）解析为对象，并复用与后台一致的重复字段校验；
   - 输出 `batch-01.json`, `batch-02.json`, ...，每批默认 50 词（方便直接贴给大模型，不截断输出）。
2. `node scripts/vocab-enrich-tool.mjs validate <fileOrDir> [--merge merged-import.json]`
   - 逐条强校验：
     - 必填 `w`/`word`、`m`/`meaning`；
     - `t`/`tier` 必须能通过 `TIER_ALIAS_MAP` 识别（否则报错，防止漏标）；
     - `col` 每项须同时含非空 `en` 与 `cn`；
     - `wf` 每项须同时含非空 `form` 与 `label`；
     - `exq` 每项 `type ∈ {'context','transform','collocation'}`，`sentence` 必须包含 `___` 且 `answer` 非空；
     - 统计高频/中频/低频占比，检测重词并报告；
   - 若指定 `--merge`，全部校验通过后输出可直接粘贴到管理后台导入（**不勾选“清空现有单词”**）的标准 JSON 文件。

#### [NEW] `docs/VOCAB-TIERING-GUIDE.md`
包含：
- 中考三档分级判定标准（参考上海/全国中考大纲：核心动词/常用短语/高频形容词副词归 `high`；易考派生转换词/阅读完形辨析词归 `mid`；专有名词/生僻具象名词/超纲阅读词归 `low`）；
- 可直接复制粘贴使用的 **AI 批量打标 Prompt 模板**（严格约束输出上述 JSON Schema）；
- 完整五步操作流程（导出 → `split` → 贴给 AI → `validate --merge` → 后台非清空原地导入）。

---

## 四、自动化测试与验收计划

### 4.1 自动化单元测试

#### [NEW] `tests/vocab-schema.test.mts`
覆盖：
- `normalizeTier` / `parseTierStrict` 所有英文/数字/中文别名及非法值兜底；
- `serializeVocabRow` 对 `null`、空字符串、合法 JSON、损坏 JSON 的容错；
- `normalizeImportWord` 兼容旧简写与扩展字段，并正确设置 `hasTier/hasCollocations/hasWordForms/hasUsageNote/hasExercises` 标记；**回归用例**：`phonetic`/`example_en`/`example_cn` 为纯空白串（如 `"   "`）时必须归一化为 `null` 而非 `""`；
- `formatCollocationsText`/`parseCollocationsText` 与 `formatWordFormsText`/`parseWordFormsText` 往返无损。

#### [NEW] `tests/tier-engine.test.mts`
覆盖：
- **三档路径规划**：
  - `high` 新词 `['learn','quiz','spell']`；普通复习 `['quiz','spell']`；`interval>=3` 且有搭配/词形题复习 `['transform']`；**`interval>=3` 但无搭配/词形题复习时回落 `['quiz','spell']`**；
  - `mid` 有 `transform` 且有例句时新词 `['learn','context_quiz','transform']`；**有 `transform` 但无可挖空例句时新词 `['learn','quiz','transform']`**；无 `transform` 但有例句时 `['learn','quiz','context_quiz']`；无例句时降级 `['learn','quiz']`；
  - `low` 新词 `['learn','quiz']`，复习 `['quiz']`（确认完全不含 `spell`）。
- **正则自动挖空与防泄密**：
  - `"Separate the white clothes."` 自动挖空且选项统一小写 `"separate"`，不泄露句首大写；
  - `"The ship sank."`（配合 `word_forms: [{ form: "sank", label: "过去式" }]`）自动生成 `transform` 题（`prompt: "sink"`, `answer: "sank"`）；
  - 短词 `"in"` 不会误挖 `"wind"`；分离短语 `"put...down"` 安全返回 `null` 并优雅降级。
- **状态机推进与惩罚**：
  - `high` 答错后 `penaltyTarget=3` 且 `stayOnSameWord=true`，连对 3 次后 `completed=true, justFinishedPenalty=true`；
  - `mid` 答错后 `penaltyTarget=2` 且 `stayOnSameWord=false`，答对 2 次完成；
  - `low` 答错后 `penaltyTarget=1` 且 `stayOnSameWord=false`，再答对 1 次完成；
  - **关键红线验证**：任何答错分支返回 `shouldUpdateProgress: false`，仅完成分支返回 `true`。
- **高频优先排序**：验证 `selectSessionWords` 按 `high → mid → low` 优先抽取待复习词与新词，且按 `selectedTiers` 正确过滤。
- **SM-2 差异**：验证 `calculateNextReview` 对 `low` 新词给 `interval=4`、惩罚扣减 `ef - 1`。

### 4.2 必跑验证命令（Windows PowerShell）
```powershell
# 1. 运行全部核心单元测试
node --test tests/vocab-schema.test.mts tests/tier-engine.test.mts
# 注：若受限沙箱阻止 node --test 创建子进程（spawn EPERM，属沙箱环境限制而非代码错误），
# 改用进程内隔离执行：
# node --test --test-isolation=none tests/vocab-schema.test.mts tests/tier-engine.test.mts
# 或分别直跑单文件：node tests/vocab-schema.test.mts ; node tests/tier-engine.test.mts

# 2. 验证离线词库工具能解析现有 assets/vocab_fixed.txt
node scripts/vocab-enrich-tool.mjs split assets/vocab_fixed.txt --batch 50 --out "$env:TEMP\voca-split-test"

# 3. TypeScript 全量严格类型检查
.\node_modules\.bin\tsc.cmd -p tsconfig.json --noEmit

# 4. Next.js 生产构建检查
.\node_modules\.bin\next.cmd build

# 5. 检查仓库状态，确认无临时文件或无关文件混入
git status --short
```
> **Cloudflare Pages / OpenNext 兼容性提示**：本机 Windows 环境未安装 `bash` 与 `pnpm`，因此本地以 `next.cmd build` 验收；请确保 `src/` 下所有页面与 API 路由不引入 `fs`/`child_process`/`vm` 等 Node 专属模块（离线工具放在 `scripts/`），推送 `main` 后在 Cloudflare Pages Linux 构建流中确认 `scripts/build.sh`（OpenNext）构建通过。本地如需检查 D1，直接使用 `.\node_modules\.bin\wrangler.cmd d1 execute ...`（无需运行 `scripts/check-d1.sh`）。

### 4.3 线上上线与手工验收顺序
1. **先执行 D1 迁移**：在 Cloudflare D1 对 `vocab-app-db` 执行 `d1/migrations/002_vocab_tiers.sql`：
   ```powershell
   # 线上库（本地开发库将 --remote 替换为 --local）
   .\node_modules\.bin\wrangler.cmd d1 execute vocab-app-db --remote --file d1/migrations/002_vocab_tiers.sql
   ```
   （或直接在 Cloudflare 控制台 → D1 → `vocab-app-db` → Console 粘贴该文件执行。）
2. **推送触发部署**：执行 `powershell -NoProfile -ExecutionPolicy Bypass -File scripts/gh-push.ps1`（推送前先确认 `git status` 干净）。
3. **后台验收**：
   - 登录 `/admin` → 在单词列表筛选考频、勾选批量改层级、编辑单个词的搭配/词形/辨析、导出 JSON 并以**非清空模式**重新导入验证进度无损。
4. **前台验收（含手机视口）**：
   - 首页切换考频筛选，确认统计与抽词高频优先；
   - 分别完整走完 1 个高频词、1 个中频词、1 个低频词的新学 + 故意答错惩罚流程，确认低频免拼写、中频考语境+变形、高频考拼写+搭配；
   - 访问 `/learn/overview` 验证“按考频掌握进度”准确展示。
