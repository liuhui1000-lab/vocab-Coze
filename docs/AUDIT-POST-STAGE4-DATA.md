# 阶段 0–4 数据导入独立审计报告（`0aa4e2a` 基线）

| 项目 | 内容 |
|---|---|
| 审计基线 | `main` @ `0aa4e2a`（工作区干净） |
| 审计对象 | `snapshots/vocab-snapshot-post-stage3.json`（4,543 词 / 11 分类）、`snapshots/vocab-snapshot-20261228.json`（3,550 词基线）、`tmp-handbook/master-batch-*.json`、`scripts/handbook-*.mjs`、`scripts/vocab-snapshot.mjs`、`docs/HANDBOOK-2027-INTEGRATION-PLAN.md` |
| 审计方式 | 全量只读脚本核查 + 代码审阅（零改动代码与线上数据） |
| 审计日期 | 2026-12-29 |

---

## 一、总体结论

1. **对方自查报告中的 3 个问题全部属实**，但第 2 项（复核清单漏算 `b` 批 3 条及 `k2` 批 51 条）和第 3 项（释义损坏并非 12 行，实测至少 **34 行**）明显低估。
2. **额外查出 8 个对方完全漏报的实质问题**，其中 **4 个高危数据损坏** 会直接导致前端出“无解乱码题”、拼写题要求敲 `*`/`(`/`sb.` 或库内产生重复词组；另有快照脚本字段名写错导致备份丢失 `usage_note`、小学 141 个启蒙词被误降 `low`、第四单元 420 词被一刀切判 `low` 等中危问题。
3. **强烈建议**：在执行“手册外老词降 `low`”之前，**先修快照脚本重拉全量备份，再一并清理下面列出的全部高/中危数据损坏**。

---

## 二、对自查报告 3 项问题的核验结果

### 1. 「手册外老词降 `low` 未执行」→ ✅ 属实（已精确统计）
- `sid 6–10` 共 2,001 词中，精确小写未命中任何手册批的有 **386 词（全为 `high`）**；
- 经归一化（连字符/省略号/括号）可挽救 **12 词**（`hot-dog`、`Not at all`、`far away`、`have ... in common`、`both... and...`、`not only ... but also...`、`a bit`、`as... as...`、`postman (pl. postmen)`、`fireman (pl. firemen)`、`manner`、`honour (AmE honor)`）；
- 扣除上述 12 词及少量英美拼写变体（`café/cafe`、`yoghurt/yogurt`、`centimetre/kilogramme` 等）后，真正手册外老词约 **360–374 词**，目前全为 `high`。
- 当前全库三档分布：**`high` 2,392（52.7%）/ `mid` 988（21.7%）/ `low` 1,163（25.6%）**；`high` 词中无 `col/wf/exq` 达 **1,646 词**（扣掉有 `note` 约 **1,405 词**，与自查口径一致）。

### 2. 「人工复核清单少报」→ ✅ 属实，且自查仍漏报了 `b` 批 3 条与 `k2` 批 51 条
逐文件核查 `tmp-handbook/master-batch-*.json` 的 `uncertain_fields` 精确统计：

| 批次文件 | 总对象数 | `uncertain_fields` 对象数 | 唯一词条数 | 备注 |
|---|---:|---:|---:|---|
| `master-batch-a.json` | 35 | 0 | 0 | — |
| `master-batch-b.json` | 26 | **4** | **4** | `31:after`, `35:age`, `48:almost`, `53:although/though`（自查只报了 1 条，漏 3 条） |
| `master-batch-c.json` | 34 | 2 | 2 | `62:amount`, `74:anything` |
| `master-batch-d.json` | 53 | 0 | 0 | — |
| `master-batch-e.json` | 367 | 20 | 18 | `158:below`、`192:both` 各占 2 个跨页对象 |
| `master-batch-f.json` | 336 | **23** | **20** | 日志误记为“9 对象 7 条目” |
| `master-batch-g.json` | 325 | 0 | 0 | — |
| `master-batch-h.json` | 387 | 0 | 0 | — |
| `master-batch-i.json` | 355 | 2 | 2 | `1467:somebody/someone`, `1622:touch`（日志只写了 1 条） |
| `master-batch-j.json` | 843 | 1 | 1 | `5694:living conditions` |
| `master-batch-k.json` | 56 | 4 | 4 | `New York`, `Tomb-sweeping Day`, `the Changjiang River`, `qipao`（日志未列） |
| `master-batch-k2.json` | 51 | **51** | **51** | 全部标有 `appendix 无例句` / `appendix 无音标`（自查未计入） |
| `master-batch-phrases.json` | 350 | 0 | 0 | — |
| **合计** | **2,918** | **107** | **102** | **不含 `k2` 为 56 对象 / 51 唯一词条** |

### 3. 「12 行老词释义瑕疵」→ ⚠️ 严重低估，实测至少 **34 行**
除自查发现的 6 行重复释义 + 6 行对话残句外，另有 **22 行**含音标残片或前置截断乱码（详列见下方高危 3）。

---

## 三、漏报的 8 个新问题（按严重度分级）

### 🔴 高危 1：248 行词条的 `word_forms`（`wf`）被脚本切碎，前端会直接生成“无解乱码题”
- **根因**：`scripts/handbook-import-gen.mjs:180-185` 对 `grammar_hint` 仅用 `hint.match(/^(\S+)\s+(.+)$/)` 按第一个空格暴力切分，未剥离括号、IPA 音标、多变形逗号及中文说明。
- **波及面**：**248 行**（`high` 126 行、`mid` 56 行、`low` 66 行）；其中 `phoneticInForm` 128 项、`parenInLabel` 65 项、`questionLabel`（`label: "?"`）55 项。
- **线上真实损坏样例**：
  - `sid 6` `meet` → `{ label: "(met", form: "/met/, met)" }`
  - `sid 6` `take` → `{ label: "(took", form: "/tʊk/, taken /'teɪkən/)" }`
  - `sid 6` `family` → `{ label: "(复", form: "families)" }`
  - `sid 6` `bad` → `{ label: "comp", form: "worse /wɜːs/，最高级 worst /wɜːst/" }`
  - `sid 6` `fridge` → `{ label: "(=", form: "refrigerator /rɪˈfrɪdʒəreɪtə(r)/)" }`
  - `sid 6` `far` → `{ label: "(比较级", form: "farther /ˈfɑːðə(r)/，最高级 farthest /ˈfɑːðɪst/；或比较级 further ...)" }`
  - `sid 7/12` `both` → `{ label: "?", form: "det.&" }`
  - `sid 6` `favourite` → `{ label: "?", form: "(〈美〉favorite)" }`
- **前端真实后果**：由于当前全库 `exq = 0`，`tier-engine.ts` 的 `buildTransformQuestion()` 会直接拿 `wf[0]` 生成填空题——学生做题时会看到 **`写出 "take" 的【(took】形式：______`**，并必须输入 `/tʊk/, taken /'teɪkən/)` 才能过关，**完全无解**。

---

### 🔴 高危 2：19 条新导入词头 `w` 损坏（全部为阶段 2/3 新增行，修法零伤老进度）
核对基线快照确认：以下 **19 条全部为 `NEW`**（不在 `vocab-snapshot-20261228.json` 中），均因提取时括号/词性/星号切分出错落库：

| sid | 来源 | 损坏词头 `w` | 档位 | 当前释义 `m` | 应修正为 |
|---:|---|---|---|-----|---|
| 7 | NEW | `special effects(` | low | `电影或电视节目的)特技效果` | `w: "special effects"`，`m: "(电影或电视节目的)特技效果"` |
| 7 | NEW | `text message(` | low | `手机)短信息` | `w: "text message"`，`m: "(手机)短信息"` |
| 8 | NEW | `any more(` | low | `常用于否定句和疑问句句末)再也(不),(不)再` | `w: "any more"`，`m: "(常用于否定句和疑问句句末)再也(不),(不)再"` |
| 8 | NEW | `ASAP(=as soon as possible) abbr:` | low | `尽快` | `w: "ASAP"`，`m: "abbr. 尽快"`，`note` 记全称 |
| 8 | NEW | `DJ(=disc jockey)n.(` | low | `电台、电视台、俱乐部)唱片节目主持人` | `w: "DJ"`，`m: "n. (电台、电视台、俱乐部)唱片节目主持人"` |
| 8 | NEW | `IT(=information technology) n.` | low | `信息技术` | `w: "IT"`，`m: "n. 信息技术"` |
| 9 | NEW | `come across(` | low | `偶然)遇见，碰见，发现` | `w: "come across"`，`m: "(偶然)遇见，碰见，发现"` |
| 9 | NEW | `VIP(=Very Important Person)n.` | low | `要人，贵宾` | `w: "VIP"`，`m: "n. 要人，贵宾"` |
| 9 | NEW | `VR(=virtual reality) abbr:` | low | `虚拟现实` | `w: "VR"`，`m: "abbr. 虚拟现实"` |
| 9 | NEW | `account for(` | low | `数量上、比例上)占` | `w: "account for"`，`m: "(数量上、比例上)占"` |
| 9 | NEW | `BCE(=before the Common Era) abbr:` | low | `公元前` | `w: "BCE"`，`m: "abbr. 公元前"` |
| 9 | NEW | `CE(=Common Era) abbr:` | low | `公元` | `w: "CE"`，`m: "abbr. 公元"` |
| 9 | NEW | `jewellery(<` | low | `美>jewelery) n.珠宝；首饰` | `w: "jewellery"`，`m: "n. 珠宝；首饰"` |
| 9 | NEW | `Rd.(=road) abbr:` | low | `路；道路` | `w: "Rd."`，`m: "abbr. 路；道路"` |
| **14** | **NEW** | **`everybody / *everyone`** | **high** | `pron. 每人，人人` | **拆分为 `everybody` 与 `everyone` 两条**（原因：`expandSlashHeads` 被 `*` 拦截未拆分，导致 `high` 拼写题要求敲 `*`！） |
| 14 | NEW | `excuse me(` | low | `因打扰别人或失礼表示歉意)对不起；劳驾` | `w: "excuse me"`，`m: "(因打扰别人或失礼表示歉意)对不起；劳驾"` |
| 14 | NEW | `ICT(=information and communications technology)n.` | low | `信息通信技术(课程)` | `w: "ICT"`，`m: "n. 信息通信技术(课程)"` |
| 14 | NEW | `side dish(` | low | `随同主菜一起上的)配菜` | `w: "side dish"`，`m: "(随同主菜一起上的)配菜"` |
| 14 | NEW | `warm up(` | low | `体育活动等前的)适应性活动，准备活动；热身练习` | `w: "warm up"`，`m: "(体育活动等前的)适应性活动，准备活动；热身练习"` |

---

### 🔴 高危 3：全部 34 行损坏释义清单（26 OLD + 8 NEW；比自查多出 22 行）

1. **跨页拼接重复释义（6 行，均 OLD，根因 `handbook-import-gen.mjs:62` 无去重）**：
   - `[sid6] after`、`[sid6] age`、`[sid6] arrive`、`[sid6] almost`、`[sid7] arrive`、`[sid7] almost`
2. **对话残句混入释义（6 行，均 OLD，根因 e 批 master 脏数据）**：
   - `[sid6] dress`、`[sid6] club`、`[sid12] book`、`[sid12] dress`、`[sid12] club`、`[sid14] book`
3. **音标残片漏进释义（12 行，自查完全漏报）**：
   - `[sid6] hotel` → `tel/; n. 旅馆，宾馆`
   - `[sid12] hotel` → `tel/; n. 旅馆，宾馆`
   - `[sid6] hardworking` → `ws:k?n/; adj. 努力工作的`
   - `[sid7] generation` → `rer?n/; n. 代，一代(人)`
   - `[sid7] forget` → `get/(forgot/fa'gpt/,forgotten /f?'gotn/)v.忘记，忘掉；遗忘`
   - `[sid14] historical` → `storikl/; adj. (有关)历史的，历史上的`
   - `[sid14] host` → `n. 主人；节目主持人(hostess /h?ust?s/; n. 女主人；女节目主持人)`
   - `[sid15] forever` → `ev?(r)/; adv. 永远；永恒地`
   - `[sid15] have` → `(had /h?d/,had)v.有；吃；喝；进行；患病`
   - `[sid15] forgetful` → `getf/; adj. 健忘的`
   - `[sid15] forgive` → `giv/v.原谅，宽恕`
   - `[sid15] headmaster` → `ma:st?(r)/; n. <英>中小学校长`
   - `[sid15] hello` → `lau/; int. 喂；你好`
   - *(注：`[sid14] born` 亦含 OCR 坏音标 `bear /be?(r)/`，建议一并清理)*
4. **前置截断残片（10 行，自查完全漏报）**：
   - `[sid6] litre` & `[sid8] litre` → `美>liter)n.升`
   - `[sid7] grey` & `[sid12] grey` → `美>gray) n.灰色；烟灰色；灰白色; adj.灰色的；烟灰色的；灰白色的`
   - `[sid7] analyse` → `美>analyze)v.分析`
   - `[sid7] spill` → `或spilled /spild, spilled) v.(使)洒出，泼出，溢出`
   - `[sid9] jewellery(<` → `美>jewelery) n.珠宝；首饰`
   - `[sid15] Ms` → `美>Ms.) n.女士(一般用来称呼婚姻状况不明的女士)`
   - `[sid6] can` → 含错引号 `《美>罐头；罐子`

---

### 🔴 高危 4：母词 `col[]` 模板污染 59 处 + `sid 13` 11 组重复词组 & 62 条模板词组未降档

1. **母词 `col[]` 绕过 `cleanPhrase()`（踩中方案 §1.2 坑 2）**：
   - **根因**：`scripts/handbook-phrases-route.mjs:98-107` 回挂考纲词组到母词 `col[]` 时直接写入原始 `e.word`，未调用 `cleanPhrase()`。
   - **统计**：全库 **59 条** `col` 含 `sb.`/`sth.`/`/`/`...`/`()`，其中 **51 条在 `high` 词上**；以下 **15 个 `high` 词的 `col[0]` 本身不可拼写**（深度复习 `TransformCard` 会直接考学生手敲模板）：
     - `[sid6] lot` (`a lot of/lots of`)、`[sid6] learn` (`learn ... from`)
     - `[sid7] become` (`be/become aware of`)、`[sid7] arrive` (`arrive at/in a place`)、`[sid7] protect` (`protect ... from`)、`[sid7] provide` (`provide ... with`)、`[sid7] bit` (`a bit (of)`)、`[sid7] apologise` (`apologize to sb. for sth.`)
     - `[sid12] both` (`both ... and ...`)、`[sid12] busy` (`be busy with/doing sth.`)、`[sid12] tell` (`tell ... from`)、`[sid12] again` (`now and then/again`)
     - `[sid14] add` (`add ... to ...`)、`[sid14] prefer` (`prefer ... to`)
     - `[sid15] stop` (`stop ... from`)
2. **`sid 13`（固定搭配）新增 11 对格式差异重复词组**：
   每对均已核实为 **1 条 `OLD`（在 `snap0` 中）+ 1 条 `NEW`（阶段 3 重复插入）**，修复时应保留 `OLD` 行（将 `NEW` 的例句/释义合并过去，保住历史进度）并删除 `NEW` 重复行：
   - `"a lot of / lots of"` (OLD) ↔ `"a lot of/lots of"` (NEW)
   - `"add … to …"` (OLD) ↔ `"add ... to ..."` (NEW)
   - `"arrive at / in a place"` (OLD) ↔ `"arrive at/in a place"` (NEW)
   - `"as … as"` (OLD) ↔ `"as ... as"` (NEW)
   - `"at breakfast / lunch / supper"` (OLD) ↔ `"at breakfast/lunch/supper"` (NEW)
   - `"at first / last"` (OLD) ↔ `"at first/last"` (NEW)
   - `"at least / most"` (OLD) ↔ `"at least/most"` (NEW)
   - `"at / on weekends"` (OLD) ↔ `"at/on weekends"` (NEW)
   - `"change one’s mind"` (OLD) ↔ `"change one's mind"` (NEW)
   - `"do one’s best"` (OLD) ↔ `"do one's best"` (NEW)
   - `"make up one’s mind"` (OLD) ↔ `"make up one's mind"` (NEW)
3. **`sid 13` 62 条模板词组仍是 `high`（未治理）+ 省略号方向写反**：
   - `scripts/handbook-phrases-route.mjs:114-125` 错查了 `sid 13` 行上的 `col`（该列恒为空），未检查词头 `w`，导致日志误报“存量模板治理 0 条”，实测 **`agree with sb.`、`apologize to sb. for sth.`、`be busy doing sth. /be busy with sth.` 等 62 条模板词组仍是 `high`**，应按方案 §3.1 统一降为 `mid`（免孤立拼写）。
   - `handbook-phrases-route.mjs:69` 把 `...` 替换成了全角 `…`，与方案 §3.1“统一半角 `...`”正好写反；目前 `sid 13` 仍有 `...` 18 条、`…` 16 条混存。

---

### 🟡 中危 5：快照脚本 `scripts/vocab-snapshot.mjs` 字段名写错，所有快照丢失 `usage_note` 与 `exercises`
- **根因**：`scripts/vocab-snapshot.mjs:51` 写成 `note: r.note, exq: parseMaybe(r.example_questions)`，而 `/api/admin/vocab` 实际返回 **`r.usage_note`** 和 **`r.exercises`**（见 `src/lib/vocab-schema.ts:200-201`）。
- **后果**：`snapshots/vocab-snapshot-post-stage2.json` 与 `snapshots/vocab-snapshot-post-stage3.json` 中全量 4,543 词的 `note` 与 `exq` 均为 `undefined`。用现有快照回滚会丢失全部已导入的 **637 条名师点拨**。

---

### 🟡 中危 6：`sid 12`（小学）141 个启蒙基础词误降 `low`；第四单元几乎一刀切全标 `low`
1. **小学词库误伤**：`sid 12`（小学 850 词）的 `cat`, `dog`, `bird`, `pig`, `duck`, `rice`, `cake`, `ball`, `nose`, `ear`, `mouth`, `pencil`, `tall`, `thin`, `bicycle`, `summer`, `card`, `Mr`, `Mrs`, `hair`, `playground` 等 **141 个最基础启蒙词**被阶段 2/3 原地增强覆盖成了 `low`（完全不考拼写），不符合小学词汇教学定位。
2. **第四单元一刀切全标 `low`**：`scripts/handbook-import-gen.mjs:152-153` 对非 `unit1/unit2/unit3` 一律 `return 'low'`，导致第四单元 432 词中 **420 词**成 `low`（含 `broken`, `tasty`, `device`, `handle`, `belief`, `countless`, `hopefully`, `as if`, `millions of` 等核心实词），违背方案 §2.2「第四单元非生僻具象名词的实词归 `mid`」。
3. **代码死分支 Bug**：`scripts/handbook-import-gen.mjs:148-150` 在公式 A 下 `APPENDIX_CORE` 先被第 148 行 `return 'mid'` 截胡，第 150 行 `return 'high'` 成为死代码（导致 `sid 6` `second` 成了 `mid`）。

---

### 🟡 中危 7：全库 `exq` 为 0 条 + 112 条 `note` 被硬截断在半句话
- `handbook-import-gen.mjs:244` 硬编码 `exq: []`，全库导入了 **0 条**自定义 `exercises`。
- `buildNote()`（`handbook-import-gen.mjs:193-200`）先截 `tip_text.slice(0, 40)` 再截总长 80 字，**112 条名师点拨被从句子中间硬切断**。

---

### 🟢 低危 8：补录新词缺音标/例句 + 多行 `\n` 例句渲染粘连
- `sid 15` 补录的 `k2` 批 51 个最基础词（`I`, `it`, `its`, `eighteen`, `twenty` 等）有 **40 词缺音标、39 词缺例句**（方案 §3.3 要求增量新词补齐标准英式 IPA 音标）；`sid 16`（56 词）全部缺音标、21 词缺例句。
- `handbook-phrases-route.mjs` 和 `handbook-appendix-route.mjs` 用 `\n` 拼接多条例句，造成 **48 行**（`sid 13` 占 43 行）含 `\n` 的 `ex`/`exc`，前端未加 `whitespace-pre-line` 且会拉长 `context_quiz` 题面。

---

## 四、建议合并后的修复执行顺序与验收门槛

> 务必按 **1 → 6** 顺序执行，每步用脚本验证对应缺陷归零后再进入下一步。

1. **修备份脚本并重拉无损快照（第一步必做）**：
   - 修复 `scripts/vocab-snapshot.mjs:51`：`note: r.usage_note ?? r.note ?? null, exq: parseMaybe(r.exercises ?? r.example_questions)`；
   - 重拉完整快照留底（确认 `note` 非空行数 ≈ 637）。
2. **修会阻断前端做题的 4 项高危数据损坏**：
   - **修复 248 行损坏 `word_forms`**：重写 `buildWf()`，按语法标签结构化拆分 `grammar_hint`（剥离括号、IPA 音标、多形态逗号、丢弃 `(〈美〉...)` / `det.&` 等非词形项），全量重算回填；
   - **修正 19 条损坏新增词头 `w`**：全部为 `NEW` 行，清洗词头与释义并拆分 `sid 14` 的 `everybody / *everyone` 为两条；
   - **修正全部 34 行损坏释义 `m`**（含 6 行重复、6 行对话残句、12 行音标残片、10 行前置截断 + `born` 坏音标），同时修复 `handbook-import-gen.mjs:62` 跨页 `pos_meanings` 去重；
   - **清洗 59 处母词 `col[]` 模板污染**（修复 `handbook-phrases-route.mjs` 挂靠母词时过 `cleanPhrase()`，重点消除 15 个 `high` 词的不可拼写 `col[0]`）；**清理 `sid 13` 11 对重复词组**（留 `OLD` 删 `NEW`）并将 **62 条 `sid 13` 模板词组降 `mid`**。
3. **校准层级分布（含完成未做的降档任务）**：
   - 恢复 `sid 12`（小学）被误降 `low` 的 141 个基础启蒙词为 `high`（小学分类整体豁免降 `low`）；
   - 修复 `handbook-import-gen.mjs:148-153`（消除 `APPENDIX_CORE` 死分支，修 `sid 6` `second` 为 `high`；第四单元按词性区分实词 `mid` 与具象冷门词 `low`）；
   - 执行 **`sid 6–10` 手册外老词降 `low`**（先跑五级归一化 + 英美拼写归一排除误判，约 360–374 词降 `low`；不动 `sid 12/13/14`），核对最终三档占比落回健康区间。
4. **补齐增量词音标/例句 & 修复 `note` 截断**：
   - 为 `sid 15`（41 词，含 `k2` 批 `I/it/eighteen/...`）与 `sid 16`（56 词）补标准英式 IPA 音标及缺失例句；
   - 放宽 `buildNote()` 截断（按句号/分号完整截断，避免 40 字硬切半句话）；将 48 行多行 `\n` 例句收束为第 1 条最典型例句（或在前端加 `whitespace-pre-line`）。
5. **汇总完整人工复核表并更正日志**：
   - 输出全量 `uncertain_fields` 汇总表（不含 `k2` 为 56 对象 / 51 唯一词条，含 `k2` 为 107 对象 / 102 唯一词条），逐条标明处理状态（已核对 / 待人工确认）；
   - 同步更正 `docs/HANDBOOK-2027-INTEGRATION-PLAN.md` 进度日志数字。
6. **修后自动化归零验收（硬门槛）**：
   - `wf` 含 `(` / `/` / `)` / `?` 行数：**248 → 0**；
   - 损坏词头（左括号截断 / `abbr:` / `*`）：**19 → 0**；
   - 损坏释义（重复 / 对话残句 / 音标残片 / `美>` 截断）：**34 → 0**；
   - `high` 词 `col[0]` 含 `sb./sth./=/slash/...`：**15 → 0**；
   - `sid 13` 重复词组：**11 → 0**，模板词组仍 `high`：**62 → 0**；
   - 快照脚本导出 `note` 非空行数：**0 → ≥600**；
   - 老账号（`admin / laman / afei / xl`）进度计数与修复前 **100% 一致**。
