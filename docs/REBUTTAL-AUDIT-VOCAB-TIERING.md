# 对审计报告（`docs/AUDIT-PLAN-VOCAB-TIERING.md`）的反驳与逐项处置说明

> **对应审计报告**：`docs/AUDIT-PLAN-VOCAB-TIERING.md`（2026-12-28）
> **对应修订后方案**：`docs/PLAN-VOCAB-TIERING.md`
>
> 审计报告中的 **H1、M-b、M-c、L1、L2、L5、L6、L7、L8、L9、L11** 均为高质量发现，已全部采纳并回写至 `docs/PLAN-VOCAB-TIERING.md`；以下仅针对审计报告中**不合理、与原计划事实不符、或在当前本机环境下不可执行**的 5 项结论逐条反驳并给出依据。

---

## 一、反驳总览

| 审计项 | 建议编号 | 判定 | 反驳核心理由 |
|---|---|---|---|
| **M-d** | R9 | ❌ 驳回本地执行命令 | 本机 Windows PATH 无 `bash` 也无 `pnpm`，`scripts/build.sh` 与 `scripts/check-d1.sh` 均是 Linux CI 脚本，写入本地必跑验收会直接报错卡死 |
| **L10** | R19 | ❌ 驳回（事实错误 + 架构倒退） | 原计划 5.1 节早已明确写清全部 4 个新组件路径 `src/components/study/*.tsx`（且从未把 `VocabAppContent.tsx` 错放 `src/components/`）；按目录聚合优于扁平化到 `src/components/*.tsx` |
| **L4** | R13（后半句） | ❌ 驳回改写 §4.2 为 `pnpm test` | 本机 PATH 无 `pnpm`，§4.2 改为 `pnpm test` 必报 `CommandNotFoundException`；无参 `node --test` 也不如显式指定测试路径精准 |
| **M-a**（部分） | R4（事实陈述） | ⚠️ 反驳遗漏指控（采纳消歧部分） | 原计划 4.3 节早已覆盖 `api/vocab` GET 与 `api/vocab/[semesterId]` GET，4.2 节还覆盖了审计自身漏数的第 4 条读路径 `api/admin/vocab/word` GET；且 `admin/page.tsx` 本地 `Word` 接口定义在 `:24-33` 而非 `:68` |
| **L3** | R12（事实陈述） | ⚠️ 澄清误读（已加注释优化） | 原计划接口定义位于 M2（非 M5），展示的是扩展后完整接口（包含既有与新增字段），并非将 `inPenalty`/`penaltyProgress` 误标为新增 |

---

## 二、逐项详细反驳

### 1. 反驳 M-d / R9：不可在 Windows 本地 §4.2 补跑或替换为 `bash scripts/build.sh`（及 `scripts/check-d1.sh`）

**审计主张**：
> §4.2 用 `.\node_modules\.bin\next.cmd build` 验证；建议在 `next.cmd build` 之后补 `bash scripts/build.sh`（或替代之）；可另注 `scripts/check-d1.sh` 用于 D1 连通性检查。

**反驳依据（已在本机实测验证）**：
1. **本机根本不存在 `bash` 与 `pnpm`**：
   在当前 Windows PowerShell 5.1 环境中执行：
   ```powershell
   Get-Command bash -ErrorAction SilentlyContinue
   Get-Command pnpm -ErrorAction SilentlyContinue
   ```
   两者均为空（未安装 / 不在 PATH）。
2. **`scripts/build.sh` 是强绑定 Linux 容器的 CI 脚本**：
   - 第 8 行直接调用 `pnpm install --prefer-frozen-lockfile --prefer-offline`；
   - 第 16 行调用 `pnpm opennextjs-cloudflare build`；
   - 第 47–84 行依赖 POSIX `find -type l`、`readlink`、`realpath -m` 等 Linux 工具链，且变量 `COZE_WORKSPACE_PATH` 明确指向 Cloudflare Pages / Coze Linux 构建环境；
   - 同理 `scripts/check-d1.sh` 是 `#!/bin/bash` 脚本且调用全局 `wrangler`（本机仅存在 `.\node_modules\.bin\wrangler.cmd`）。
3. **按审计建议修改会直接阻断执行模型验收**：
   如果按 R9 把 `bash scripts/build.sh` 写入 §4.2 必跑验收命令（甚至“替代 `next.cmd build`”），负责落地的执行模型在本机 Windows 跑验收时必然失败卡死。
4. **Edge/Workers 兼容性风险已被架构隔离**：
   - `wrangler.toml` 已配置 `compatibility_flags = ["nodejs_compat"]`；
   - 本方案 M4 所有后端改动仅使用 D1 SQL 与纯 JS，不引入任何 Node 专有模块；离线 CLI 工具独立置于 `scripts/vocab-enrich-tool.mjs`，不参与 Next.js / Worker 打包。

**正确处理**：
保留 `.\node_modules\.bin\next.cmd build` 作为 Windows 本地构建验证命令，并在 §4.2 仅增加文字提示（要求 `src/` 路由禁引 Node 专属 API、推送 `main` 后在 Cloudflare Pages CI 确认 `scripts/build.sh` 通过、本地 D1 操作改用 `.\node_modules\.bin\wrangler.cmd`）。

---

### 2. 反驳 L10 / R19：计划已明确新组件目标路径，且不应扁平化到 `src/components/*.tsx`

**审计主张**：
> `VocabAppContent.tsx` 在 `src\app\` 而非 `src\components\`；M5 新组件（`TierBadge` 等）未写目标路径；建议明确新组件放 `src\components\*.tsx`（现该目录仅 `ui/` 子目录）。

**反驳依据（事实核对 + 架构评估）**：
1. **事实错误 1（路径早已明确）**：
   原计划 `docs/PLAN-VOCAB-TIERING.md` **5.1 节** 标题即为 `#### 5.1 新增 4 个独立子组件（src/components/study/）`，并逐一写明了 4 个文件的完整路径：
   - `src/components/study/TierBadge.tsx`
   - `src/components/study/LearnCardExtras.tsx`
   - `src/components/study/ContextQuizCard.tsx`
   - `src/components/study/TransformCard.tsx`
2. **事实错误 2（从未弄错 `VocabAppContent.tsx` 位置）**：
   原计划 **5.2 节** 标题即为 `#### 5.2 [MODIFY] src/app/VocabAppContent.tsx`，从未假定其在 `src/components/`。
3. **架构评估（拒绝扁平化）**：
   现有 `src/components/` 采用按领域分目录组织（已有 `src/components/ui/`）。将本次 4 个强内聚的学习卡片组件归入 `src/components/study/`，与 `src/components/ui/` 对称清晰；按 R19 扁平堆放在 `src/components/*.tsx` 反而会破坏目录层级并增加后续维护混乱。

**结论**：**完全驳回 R19**，维持 `src/components/study/*.tsx`。

---

### 3. 反驳 L4 / R13（后半句）：§4.2 不可改写为 `pnpm test`

**审计主张**：
> `package.json` 无 `test` 脚本；加 `"test": "node --test"`，§4.2 可简写 `pnpm test`。

**反驳依据**：
1. 如反驳 1 实测，本机 Windows PATH **没有 `pnpm`**，执行 `pnpm test` 会直接抛出 `CommandNotFoundException`；
2. 无参 `"node --test"` 会扫描工作区下符合默认命名模式的所有文件，而显式指定 `node --test tests/vocab-schema.test.mts tests/tier-engine.test.mts` 范围精准、不受外部文件干扰，且不依赖任何包管理器。

**处理**：仅在 M2 `package.json` 说明中将 `"test": "node --test tests/vocab-schema.test.mts tests/tier-engine.test.mts"` 列为可选便捷脚本，§4.2 主验收命令坚持直接调用 `node --test ...`。

---

### 4. 反驳 M-a 的部分事实指控（已采纳其消歧与本地类型提醒）

**审计主张**：
> 计划 M4 只为 `api/admin/vocab` GET 指定了 `serializeVocabRow`，遗漏了 `src/app/api/vocab/route.ts` GET、`src/app/api/vocab/[semesterId]/route.ts` GET；另 `src/app/admin/page.tsx:68` 使用本地 `Word` 接口；`api/learn/overview` 需保持 `COALESCE(NULLIF(tier,''),'high')` 口径一致。

**反驳依据**：
1. 原计划 **4.3 节** 已明确写出：
   > `#### 4.3 [MODIFY] src/app/api/vocab/[semesterId]/route.ts 与 src/app/api/vocab/route.ts`
   > `- GET 统一返回 words.map(serializeVocabRow)。`
   并非“只为 `api/admin/vocab` GET 指定了 `serializeVocabRow`”。
2. 原计划 **4.2 节** 还覆盖了第 4 条读路径 `GET /api/admin/vocab/word`（审计称“词读取路径共 3 条”反而漏掉了这一条）。
3. 原计划 **4.4 节** 本就写明了 `COALESCE(NULLIF(tier, ''), 'high')`（审计报告第七节第 8 条自己也已验证并打了 ✓）。
4. `src/app/admin/page.tsx` 的本地 `interface Word` 实际定义在 **`:24-33`**，审计标注的 `:68` 是 `const [words, setWords] = useState<Word[]>([]);`（状态声明行）。

**采纳的合理价值**：
审计指出原计划对 `getVocabWords()` 是否内部序列化存在“二选一”的二义性、以及提醒同步 `admin/page.tsx` 本地 `Word` 接口，这两点非常有价值——均已回写 `docs/PLAN-VOCAB-TIERING.md`（明确 `getVocabWords` 仅返回原始 `VocabWordRow[]`，4 条读路由统一调用 `serializeVocabRow`；M6 补注更新 `admin/page.tsx:24-33` 本地 `Word` 接口）。

---

### 5. 澄清 L3 / R12：原计划未将既有字段误标为新增

**审计主张**：
> `SessionWord` 已有 `inPenalty`/`penaltyProgress`，计划（M5）把它们列入「新增」。

**澄清依据**：
该代码段位于原计划 **M2**（`src/lib/types.ts`），而非 M5；其上下文是“在 `VocabWord` 与 `SessionWord` 中加入新字段（其余字段原样保留）”，随后贴出的是**完整的扩展后接口定义**（同时包含既有字段 `tempStep`、`inPenalty`、`penaltyProgress`、`isNewThisSession` 与新增的 4 个字段），并非误认为这些字段是新增的。

为消除任何执行模型扫读时的歧义，已在修订后的 `docs/PLAN-VOCAB-TIERING.md` M2 接口代码块中对所有字段逐行补标了 `// [既有]` 与 `// [新增]`。

---

## 三、附注：全部合理审计项的采纳落位

以下合理建议均已同步修订至 `docs/PLAN-VOCAB-TIERING.md`（及会话规划副本）：
- **H1（R1/R2/R3）**：新增 `tsconfig.json` `"allowImportingTsExtensions": true`；`vocab-schema.ts`、`tier-engine.ts`、`vocab-utils.ts`、`types.ts` 全部相对导入补齐 `.ts` 扩展名（含将 `vocab-utils.ts:236` 原 `@/lib/types` 改为 `./types.ts`）；补充 Node 26 可擦除语法红线；顺手清理了 `tier-engine.ts` 一处未使用的 `type WordExercise` 导入。
- **M-a 合理部分（R4/R5）**：M2 消除 `getVocabWords` 序列化二义性；M4 新增 4.0 四条读路径全量清单；M6 补充 `admin/page.tsx:24-33` 本地 `Word` 接口改造说明。
- **M-b（R6/R7）**：`normalizeImportWord` 与 17 参数 `ON CONFLICT` SQL 双端防空串/空白覆盖（`trim() || null` + `COALESCE(NULLIF(excluded.*, ''), vocab_words.*)`，覆盖 `phonetic`/`example_en`/`example_cn`）。
- **M-c（R8）**：§4.1 补齐 `mid 有 transform 无例句`、`high interval>=3 无深度题回落`、空白 `phonetic` 导入 3 条回归用例。
- **L1/L2/L5/L6/L7/L8/L9/L11**：全部采纳，其中 **L5** 补充了 Node 26 原生进程内执行参数 `node --test --test-isolation=none ...` 作为受限沙箱遇 `spawn EPERM` 时的直接解法。
