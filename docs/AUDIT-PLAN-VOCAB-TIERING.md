# 审计报告：词汇分层学习计划（docs/PLAN-VOCAB-TIERING.md）

| 项目 | 内容 |
|---|---|
| 审计对象 | `docs/PLAN-VOCAB-TIERING.md`（1597 行，模块 M1–M7 + 测试 + 验收） |
| 审计日期 | 2026-12-28 |
| 审计方式 | 只读审计：计划文档全文通读 + 17 个源码/配置文件核对 + 4 组 Node 26 实测；代码与计划文档零改动 |
| 仓库基线 | `main` @ `e9b5f9a`；工作区仅 2 个未跟踪文件（assets 乱码 txt、计划文档） |
| 运行环境 | Windows PowerShell 5.1 · Node `v26.14.0` · Next 16 · Cloudflare Pages（OpenNext）· D1 |

---

## 一、审计结论

**方案整体质量高、可按计划实施。** 模块拆分（M1 Schema → M2 数据结构层 → M3 引擎 → M4 API → M5 学习组件 → M6 管理页 → M7 数据工具）依赖顺序清晰；抽查的锚点行号绝大多数与源码吻合；向后兼容设计充分（tier 默认 `'high'`、`calculateNextReview` 第 7 参带默认值、30 天签名会话 / 匿名合并 / keepalive 同步等既有行为均不动）；红线清单（不改 `user_progress`/`study_stats` 结构等）成立。

**发现共 16 项：高 1、中 4、低 11**，全部为小修正，不动总体架构：

| 级别 | 数量 | 摘要 |
|---|---|---|
| 高 | 1 | **H1** 测试链无扩展名导入在 `node --test` 下必失败（实测复现）；计划代码示例与 tsconfig 需同步修正 |
| 中 | 4 | **M-a** 读路径序列化覆盖清单不全；**M-b** phonetic 空串会覆盖旧值；**M-c** 测试矩阵缺 2 条分支；**M-d** `next.cmd build` 不覆盖部署构建 |
| 低 | 11 | 行号漂移、表格字段缺失、既有字段误标新增、缺 test 脚本、沙箱环境备注等（见第五节） |

**实施建议**：先修 H1（tsconfig 一行 + 代码示例统一 `.ts` 扩展名），再按 M1→M7 执行；M-a/M-b 随 M2/M4 修正、M-c 补测试用例、M-d 补验收命令；低项按第八节「建议修订清单」处理，是否回写计划文档由用户决定。

---

## 二、审计方法与证据基础

### 2.1 通读的源码/配置文件（17 个）

| 文件 | 核对要点 |
|---|---|
| `src\app\VocabAppContent.tsx`（2308 行） | 音频副作用 :370-376；队列窗口 :943/:969；惩罚硬编码 :1168/:1170/:1801；updateWordState :1221-1359；finishSession :1361-1433；handleNext :1436-1464；dailyLimit/sessionLimit :1676-1709；study 视图 :1756-2015；stats/list/hard :2090-2305 |
| `src\app\admin\page.tsx`（1564 行） | 本地 `Word` 类型 :68；wordForm :72-78；handleImportVocab 逐行解析 :383-479 |
| `src\lib\vocab-utils.ts`（236 行） | `calculateNextReview` 6 参签名与硬编码常量；checkSpellingAnswer :159-187；死代码 :109-122；:236 `@/lib/types`（import type） |
| `src\lib\types.ts`（75 行） | VocabWord 9 字段无 tier；WordWithProgress；**SessionWord 已含 inPenalty/penaltyProgress** |
| `src\lib\db-helpers.ts` | `getVocabWords` 返回类型与调用方 |
| `src\app\api\vocab\route.ts`（185 行） | POST 逐词 INSERT；GET :137-142 返回裸 `result.results` |
| `src\app\api\vocab\[semesterId]\route.ts`（25 行） | 经 `getVocabWords` 读词 |
| `src\app\api\admin\vocab\route.ts` | GET/POST/DELETE（M4 扩展点，含 checkAdmin） |
| `src\app\api\admin\vocab\word\route.ts`（264 行） | checkAdmin；POST 7 参 INSERT…RETURNING；PUT 动态 SET；DELETE 级联 user_progress |
| `src\app\api\progress\route.ts`（210 行） | user_progress ON CONFLICT 列**不含 penalty_progress**；statsUpdates UPDATE-then-INSERT |
| `src\app\api\learn\overview\route.ts` | 自带聚合 SQL（by_tier 扩展位） |
| `src\app\api\init-data\route.ts`（190 行） | 6 学期 + 90 示例词，7 参 INSERT |
| `d1\schema.sql` | vocab_words 现列结构；`idx_vocab_semester_word` 唯一索引 :49 |
| `d1\migrations\001_vocab_unique.sql` | 001 迁移存在，002 命名一致 |
| `wrangler.toml` / `tsconfig.json` / `package.json` / `scripts\build.sh` | D1 绑定、compilerOptions、scripts、部署构建链 |

### 2.2 计划文档章节比对

§2.1–2.5 常量与状态机（:30-106）、M1 迁移（:116-144）、M2（:148-557，含 :151 互引注记、:399 phonetic、:463/:498/:557 import 示例）、M3（:1143-1172）、M4（:1229-1232、:1314-1322）、M5（:1422、:1440-1465）、M6（:1477-1513）、M7（:1519-1538）、§4 测试与验收（:1546-1597）。

### 2.3 Node 26.14.0 实测（4 组）

| # | 实验 | 结果 |
|---|---|---|
| 1 | `node --test`（无参，`tests\*.test.mts`） | 自动发现测试文件 ✓；DSH 只读沙箱子进程 spawn EPERM（命名管道限制，环境问题，见 L5） |
| 2 | 直跑 `node tests\f.test.mts`，import `'../src/lib'`（无扩展名） | `ERR_MODULE_NOT_FOUND`（url `file:///…/src/lib`），exit=1 |
| 3 | 同一测试改 import `'../src/lib.ts'` | ✔ pass，exit=0 |
| 4 | 二级链：`test.mts → chain.ts → './lib.ts'`（均带 `.ts`） | ✔ pass，exit=0 —— 带扩展名的多级相对链可行 |

### 2.4 文件格式实测

`assets\vocab_fixed.txt`：548 行 / 59511 字节 / UTF-8 无 BOM；每行形如 `    { w: "luckily", p: "/'lʌkɪli/", m: "adv. 幸好", ex: "…", exc: "…" },` —— **键不带引号**（JSON.parse 必失败，需宽容解析）；末行无尾逗号；无 tier 及扩展字段（由 M7 enrich 补充）。

---

## 三、高严重度发现

### H1 · 测试链导入解析：无扩展名相对导入在 `node --test` 下必失败

**计划现状**：
- 计划 :151 注记只要求「本文件及 tier-engine.ts 内部互引用相对路径（`./...`）而非 `@/...`」——解决了别名，**没解决扩展名**；
- 计划自身代码示例全部无扩展名：:463 `import type … from './vocab-schema'`、:498 `import { TIER_CONFIG, type WordTier } from './vocab-schema'`、:557 `} from './vocab-schema'`；
- 而 §4.2 验收命令（:1574）是 `node --test tests\vocab-schema.test.mts tests\tier-engine.test.mts` —— 按示例原样落地，第一步即 `ERR_MODULE_NOT_FOUND`（实测 #2 vs #3/#4 已复现并验证修法）。

**原因**：Node 26 原生类型剥离走 ESM 解析器，无扩展名 specifier 不会自动补全为 `.ts`；带显式 `.ts` 扩展名后单级与二级链均通过（实测 #3、#4）。

**修复（三步，缺一不可）**：
1. `vocab-schema.ts`、`tier-engine.ts`、被改动的 `vocab-utils.ts`、`tests\*.test.mts` 中**所有相对 import specifier 写显式 `.ts` 扩展名**（含 `import type`——类型导入虽被擦除，但为一致性建议统一）；
2. `tsconfig.json` compilerOptions 增加 `"allowImportingTsExtensions": true`（现缺此项，否则 `tsc --noEmit` 报 TS5097；noEmit 场景安全，webpack/turbopack 均识别 `.ts` 扩展名，不影响构建）；
3. M2/M3 增加语法约束注记：Node 类型剥离**只接受可擦除语法**——禁用 `enum`、`namespace`、构造器参数属性；类型重导出用 `export type`（tsconfig 已是 `isolatedModules: true`）。

**波及面**：应用侧 `@/...` 别名导入不受影响（bundler 解析）；但 vocab-schema/tier-engine 内部**不得混入 `@/...`**（Node 不认 paths 别名）——与 :151 注记一致，补扩展名即可。

**判定**：阻断 §4.2 验收，须先修再进 M2。

---

## 四、中严重度发现

### M-a · serializeVocabRow 读路径覆盖清单不全

计划 M4 只为 `api/admin/vocab` GET 指定了 `serializeVocabRow`，但词读取路径共 3 条，另有 2 处独立类型/SQL：

1. `src\app\api\vocab\route.ts:137-142` —— GET 返回裸 `result.results`，4 个新 JSON 列会以字符串原样到前端；
2. `src\app\api\vocab\[semesterId]\route.ts` —— 经 `getVocabWords`（db-helpers）；**若 getVocabWords 改为返回序列化行，其返回类型变更会波及该路由及全部调用方**，计划未提；
3. `src\app\api\admin\vocab` GET（计划已列 ✓）。

另：`src\app\admin\page.tsx:68` 使用**本地 `Word` 接口**（非 `@/lib/types`），M6 扩表单字段时此类型需同步；`src\app\api\learn\overview\route.ts` 自带 SQL，tier 聚合须与 `serializeVocabRow` 的容错口径一致（`COALESCE(NULLIF(tier,''),'high')`）。

**修复**：M4 增加「读路径清单」小节，逐一列出上述 3+2 处；明确 `serializeVocabRow` 把 `collocations`/`word_forms`/`exercises` JSON 字符串解析为数组（解析失败回退 `[]`/null）、5 个新字段进 `VocabWordRow`。

### M-b · phonetic 空串覆盖旧值

- 计划 :399 `normalizeImportWord`：`(raw?.p ?? …) ? String(...).trim() : null` —— **纯空白** phonetic（如 `" "`）trim 后得 `''` 而非 `null`；
- 计划 :1229-1232 POST upsert：`phonetic = COALESCE(excluded.phonetic, vocab_words.phonetic)` —— `''` 非 NULL，会**覆盖已有好值**。

**触发场景**：重导入旧数据时某词 phonetic 为空/空白，库里原有音标被抹掉。

**修复**：SQL 侧包 NULLIF：`COALESCE(NULLIF(excluded.phonetic, ''), vocab_words.phonetic)`（`example_en`/`example_cn` :1231-1232 同理）；或 normalize 侧 trim 后空串归 null。建议两处都做（SQL 兜底）。

### M-c · 测试矩阵缺口（§4.1 :1546-1569）

未覆盖的分支组合：
1. **mid 新词「有 transform 题但无可挖空例句」** → 应为 `[learn, quiz, transform]`（计划只列了有语境 `[learn, context_quiz, transform]`、无 transform 有例句 `[learn, quiz, context_quiz]`、无例句 `[learn, quiz]`）；
2. **high 复习「interval>=3 但无搭配/词形题」** → 回落 `[quiz, spell]` 分支未显式列出（现有用例只覆盖一般复习路径）；
3. （建议补）vocab-schema：空白 phonetic / 缺字段行的 `normalizeImportWord` 用例（对应 M-b 回归）。

注：mermaid 状态机（:81-106）与引擎规格自洽，以上是**测试枚举缺口**，非规格矛盾。

### M-d · 验证命令 `next.cmd build` ≠ 部署构建

§4.2（:1583）用 `.\node_modules\.bin\next.cmd build` 验证；部署实际是 `pnpm build` → `scripts\build.sh` → `OPENNEXT_BUILD` 未设时走 `pnpm opennextjs-cloudflare build`（生成 `_worker.js`、`_routes.json`、dist/client）。差异：next.cmd build 暴露不了 edge runtime / OpenNext 适配问题（新增 API route 若误用 node 专有能力，本地过、Pages 挂，反馈链长）。

**修复**：§4.2 在 next.cmd build 之后补 `bash scripts/build.sh`（或替代之）；可另注 `scripts\check-d1.sh` 用于 D1 连通性检查。

---

## 五、低严重度发现

| # | 发现 | 锚点 | 建议 |
|---|---|---|---|
| L1 | 计划写音频副作用在「原第 365 行」，实际在 :370-376；M5 改造后行号还会漂移 | 计划 :1449 vs `src\app\VocabAppContent.tsx:370-376` | 改内容锚定（「study 视图中 mode 变化时调 playWord 的 useEffect」）或订正为 :370-376 |
| L2 | §2.1 TIER_CONFIG 字段表缺 `activeChipClass`，接口与三档字面量里都有 | 计划 :32-47 缺行；:196、:221、:238、:255 有 | 表格补一行（rose/amber/emerald 激活态类名） |
| L3 | `SessionWord` **已有** `inPenalty`/`penaltyProgress`，计划把它们列入「新增」 | `src\lib\types.ts`；计划 M5 | 标注既有字段；真正新增仅 `studySteps`/`stepIndex`/`penaltyMode`/`penaltyTarget` |
| L4 | package.json 无 test 脚本 | `package.json` scripts | 加 `"test": "node --test"`，§4.2 可简写 `pnpm test` |
| L5 | DSH 只读沙箱内 `node --test` 逐文件子进程 spawn EPERM（命名管道限制）；直跑单文件正常 | 实测 #1 | §4.2 加注「沙箱报错 ≠ 项目失败，终端复跑」 |
| L6 | `/api/progress` POST 的 user_progress 列不含 penalty_progress（永不落库，既有行为）→ 跨会话惩罚续拼不受支持 | `src\app\api\progress\route.ts`；`src\app\VocabAppContent.tsx:1168-1170` | M3/M5 加一句说明，防止误读计划暗示支持 |
| L7 | `calculateNextReview` 的 `failureCount` 形参声明但函数体未使用；tier 第 7 参默认 `'high'` 且各增量等于现常量 → 向后兼容成立 | `src\lib\vocab-utils.ts`；计划 :1440-1443 | 注记 failureCount 为预留参数；调用点传 `normalizeTier(word.tier)` 已 ✓ |
| L8 | `getWordsToReview`/`getNewWords` 已是死代码（VocabAppContent 未调用） | `src\lib\vocab-utils.ts:109-122` | selectSessionWords 落地时顺手删除或注明保留 |
| L9 | vocab_fixed.txt 键无引号 → JSON.parse 必失败；M7 enrich 工具与 admin 解析都需宽容解析 | `assets\vocab_fixed.txt`（548 行实测）；`src\app\admin\page.tsx:383-479` 已有 `new Function` 先例 | M7 注明宽容解析方案（复用逐行 eval 先例或正则规范化） |
| L10 | VocabAppContent.tsx 在 `src\app\` 而非 `src\components\`；M5 新组件（TierBadge 等）未写目标路径 | 计划 M5 | 明确新组件放 `src\components\*.tsx`（现该目录仅 ui/ 子目录） |
| L11 | §4.3 步骤 1 未写迁移执行命令（命令在迁移块注释里） | 计划 :1589-1597 vs :129 | §4.3 加交叉引用：`npx wrangler d1 execute vocab-app-db --remote --file d1/migrations/002_vocab_tiers.sql`（本地库用 `--local`） |

---

## 六、逐模块审计结论

| 模块 | 计划锚点 | 判定 | 需修项 |
|---|---|---|---|
| M1 Schema + 迁移 002 | :116-144 | ✅ 可实施 | 无 —— 5 列 ALTER + 2 索引 SQL 合法；「ALTER 无 IF NOT EXISTS、仅执行一次」注释正确；schema.sql 同步指令（新列置于 `"order"` 后、追加两索引）与现状吻合；001 唯一索引支撑 ON CONFLICT |
| M2 vocab-schema.ts | :148-557 | ✅ 可实施（先修） | **H1**（.ts 扩展名 + tsconfig + 可擦除语法）；**M-b**（phonetic 归一） |
| M3 tier-engine.ts | :463-1200 | ✅ 可实施 | **H1**（内部互引）；L6/L7 注记；L8 顺手项 |
| M4 API | :1200-1350 | ✅ 可实施 | **M-a**（读路径清单 + getVocabWords 波及）；**M-b**（NULLIF） |
| M5 VocabAppContent | :1400-1475 | ✅ 可实施 | L1（行号锚定）；L3（既有字段）；L10（新组件路径）；M-c 对应的惩罚/步骤测试在 §4.1 补 |
| M6 admin/page.tsx | :1477-1513 | ✅ 可实施 | **M-a**（本地 Word 类型同步）；L9（宽容解析）；parseImportPayload「JSON 优先 + 逐行回落」与现有 :383-479 解析兼容 ✓ |
| M7 enrich 工具 | :1519-1538 | ✅ 可实施 | L9（键无引号 JSON 宽容解析） |
| 测试 + §4 验收 | :1546-1597 | ⚠️ 需先修 | **H1**、**M-c**、**M-d**、L4、L5、L11 |

---

## 七、已验证正确清单（无需动作）

1. `SESSION_QUEUE_SIZE=30` 与队列滑动窗口硬编码（VocabAppContent :943/:969）一致。
2. `HARD_WORD_MIN_FAILURES=4`（failure_count>3）与 hard 视图过滤（:2166）一致。
3. EF 边界 13/25/25、答对 +1 / 答错 −2 / 惩罚完成 −2 与 `calculateNextReview` 现常量一致 → tier='high' 为等价重写，存量数据无损。
4. `idx_vocab_semester_word` 唯一索引（`d1\schema.sql:49`、001 迁移）支撑 POST upsert 的 ON CONFLICT。
5. `wrangler.toml` D1 绑定名与迁移/执行命令（`vocab-app-db`）一致。
6. `tsconfig.json` include 覆盖 `**/*.mts`（测试文件受 tsc 检查）；paths `@/* → ./src/*`。
7. `node --test` 自动发现 `tests\*.test.mts`（实测 #1）。
8. learn/overview 聚合 SQL 的 `COALESCE(NULLIF(tier,''),'high')`（:1314-1322）为 by_tier 统计提供兼容兜底 ✓。
9. localStorage 键 `vocab_selected_tiers_${username}` 与现有键（vocab_daily_limit / vocab_session_limit / vocab_selected_semester 等）无冲突。
10. 导出 ↔ 导入键互认：`normalizeImportWord` 接受 `w|word|wordText`、`m|meaning` 等别名，admin 导出 JSON 可直接重导入（非清空闭环成立）。
11. checkAdmin 模式在 admin/vocab 与 admin/vocab/word 两路由一致，M4 新增 PATCH 照搬即可。
12. 计划引用的 git 历史 `48e68d6`/`81d4cb9`/`e1cc913` 均存在（tempStep 完成计数、并发竞态修复——M5 红线依赖这两个行为）✓。
13. 30 天签名会话、匿名模式进度合并、visibilitychange keepalive 同步不在 M1–M7 改动面内，无冲突。
14. `checkSpellingAnswer`（vocab-utils :159-187）已支持 `\.{2,}`→空格、括号变体、专有名词大小写敏感 → transform 输入判分可直接复用。
15. `selectSessionWords` 签名含 `sessionLimit` + `dailyLimit` 双参数（:1143-1172、调用点 :1422），与首页可配置的复习上限/每日新词上限两个旋钮对应 ✓。
16. mermaid 状态机（:81-106）三档路径、惩罚分支（P_H 原地连拼 3 / P_M 回队列 2 / P_L 回队列 1）与引擎规格一致。

---

## 八、建议修订清单（对计划文档的可执行修改）

> 仅建议，未回写原文档。按编号执行即可；R1–R3 同属 H1，建议一次改完。

| # | 目标位置 | 改法 | 对应发现 |
|---|---|---|---|
| R1 | 计划 :151 注记 + 全部 import 示例（:463/:498/:557、测试文件示例） | 相对 import specifier 一律显式 `.ts` 扩展名；注记补「且必须带 `.ts` 扩展名」 | H1 |
| R2 | `tsconfig.json`（新增改动项） | compilerOptions 加 `"allowImportingTsExtensions": true` | H1 |
| R3 | M2/M3 前置说明 | 加可擦除语法约束：禁 enum/namespace/参数属性；类型重导出用 `export type` | H1 |
| R4 | M4 | 加「读路径清单」小节：api/vocab GET（:137-142）、[semesterId]（getVocabWords 返回类型波及）、admin/vocab GET；明确 serializeVocabRow 的 JSON 解析规则与 VocabWordRow 新字段 | M-a |
| R5 | M6 | 注明 `admin\page.tsx:68` 本地 Word 接口同步扩展 | M-a |
| R6 | 计划 :1229-1232 | COALESCE 包 NULLIF：`COALESCE(NULLIF(excluded.phonetic,''), vocab_words.phonetic)`，example_en/example_cn 同理 | M-b |
| R7 | 计划 :399 | normalizeImportWord：phonetic trim 后空串归 null | M-b |
| R8 | §4.1（:1546-1569） | 补 3 个用例：mid 有 transform 无例句 → `[learn,quiz,transform]`；high 复习无搭配/词形题 → `[quiz,spell]`；空白 phonetic 导入回归 | M-c |
| R9 | §4.2（:1583） | 补 `bash scripts/build.sh`（部署等价验证），可注 check-d1.sh | M-d |
| R10 | 计划 :1449 | 「原第 365 行」→ :370-376 或改内容锚定 | L1 |
| R11 | §2.1 表（:32-47） | 补 `activeChipClass` 行 | L2 |
| R12 | M5 SessionWord 改动说明 | inPenalty/penaltyProgress 标注为既有字段 | L3 |
| R13 | `package.json` | scripts 加 `"test": "node --test"` | L4 |
| R14 | §4.2 | 加沙箱备注：spawn EPERM 为环境问题，终端复跑 | L5 |
| R15 | M3/M5 | 加一句：penalty_progress 不落库，跨会话惩罚续拼不受支持（既有行为） | L6 |
| R16 | M3 | 注记：failureCount 为预留未用形参；tier 第 7 参默认 'high' 向后兼容 | L7 |
| R17 | M3 | getWordsToReview/getNewWords 死代码删除或注明 | L8 |
| R18 | M7 | 注明 vocab_fixed.txt 键无引号 → 宽容解析（new Function 逐行先例） | L9 |
| R19 | M5 | 新组件（TierBadge 等）写明路径 `src\components\*.tsx` | L10 |
| R20 | §4.3 步骤 1 | 加 wrangler d1 execute 命令交叉引用（:129） | L11 |

---

## 九、处置与反驳复核（2026-12-28 二次核验）

计划执行方已将采纳项回写 `docs/PLAN-VOCAB-TIERING.md`（+83/−51），并另立 `docs/REBUTTAL-AUDIT-VOCAB-TIERING.md` 反驳 5 项。以下为逐条复核结果（依据：`Get-Command` 实测、`git show 1007b71:docs/PLAN-VOCAB-TIERING.md` 原文比对、`node --test --test-isolation=none` 沙箱实测、源码复读）：

| 反驳/处置项 | 复核依据 | 判定 |
|---|---|---|
| M-d/R9 驳回（本机补跑 `bash scripts/build.sh`） | 实测 `Get-Command bash`、`Get-Command pnpm` 均 NOT FOUND；`wrangler.toml` `compatibility_flags=["nodejs_compat"]` 属实 | ✅ 反驳成立，R9 撤回，改为注记方案 |
| L10/R19 驳回（新组件路径未写） | 原计划 :1356-1385 §5.1 早已写明 4 个 `src/components/study/*.tsx` 完整路径 | ✅ 反驳成立，审计 L10「未写目标路径」为事实错误，撤回 |
| L4/R13 后半驳回（§4.2 改 `pnpm test`） | 本机无 pnpm，改写必失败；test 脚本降级为 M2 可选说明 | ✅ 反驳成立 |
| M-a 部分反驳（§4.3 已覆盖两条 vocab 路由；word GET 为第 4 条读路径） | 原计划 :1304-1305（§4.3）、:1299-1302（§4.2）属实；但原 :539「`getVocabWords()` 可直接返回…（或由路由统一调用）」二义性确实存在 | ⚠️ 部分成立——「遗漏」指控有误，「二义性 + 本地 Word 接口」发现成立且已回写（§4.0 清单 + `admin/page.tsx:24-33` 补注） |
| L3 澄清（接口块在 M2 非 M5，系完整接口非误标新增） | 原计划 :488 `inPenalty` 位于 M2 types.ts 代码块 | ✅ 澄清成立，审计定位有误；现版已逐行补标 `[既有]`/`[新增]`（:468-506） |
| L5 增补 `--test-isolation=none` | 沙箱实测 `node --test --test-isolation=none tests\iso.test.mts` → exit=0，无 spawn EPERM；`node --help` 确认该 flag 存在 | ✅ 成立，优于审计原 L5「终端复跑」方案 |
| admin Word 接口行号订正 | 实读 `src\app\admin\page.tsx`：interface Word 在 :24-33，:68 是 `useState<Word[]>` 行 | ✅ 订正准确（审计锚点指向了使用处） |

**回写落地确认（grep 修订版计划）**：:152 `allowImportingTsExtensions`；:157 显式 `.ts` 扩展名红线；:502-507/:560-568 导入补扩展名（含 `vocab-utils.ts` 原 `@/lib/types` → `./types.ts` 迁移）；:1247-1250 `COALESCE(NULLIF(...))` 三字段；:1208 §4.0 四条读路径清单；:1374-1403 `src/components/study/` 组件；:1599 `--test-isolation=none` 命令。

**二次核验结论**：5 条反驳/澄清全部成立（M-a 为表述部分修正），16 项发现的处置闭环完整；修订后的计划文档达到可实施状态，无新增阻断项。

---

*审计人：lead（DeepSeek Harness）· 2026-12-28 · 本报告为只读产物，未改动 `docs/PLAN-VOCAB-TIERING.md` 与任何源码。§九为二次核验增补。*