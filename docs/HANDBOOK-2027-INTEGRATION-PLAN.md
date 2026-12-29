# 2027 上海中考词汇手册 → Voca-Coze 词库分级整合最终方案

> **依据来源**：实读 `压缩.2027年上海市初中英语考纲词汇用法手册.pdf`（402 页纯扫描 `JPXDecode` 图像，无文字层）导出的 5 张高清样页（目录、扫码资源页、正文第 1–3 页词条 `1. *ability`～`12. *act`）。
> **目标系统**：已完成 M1–M7 的 Voca-Coze（`vocab_words` 含 `tier / collocations / word_forms / usage_note / exercises`，`ON CONFLICT(semester_id, word) DO UPDATE` 幂等保数据，配合 `scripts/vocab-enrich-tool.mjs`）。
> **核心原则**：**零改当前代码、零丢学生进度、原始事实与策略分层离线解耦、不以 OCR 音标覆盖库内标准音标**。

---

## 一、样页实读关键发现（决定提取与映射成败）

### 1.1 官方权威符号体系（实录自书页第 1 页脚注 ①）
| 印刷标记 | 官方定义 | 对应离线原始字段 |
|---|---|---|
| `***` | **市毕业考试卷中多次出现**（顶级高频） | `stars: 3` |
| `**` | **区统考试卷和市毕业考试卷中都出现**（核心高频） | `stars: 2` |
| `*` | **各区统考试卷中多次出现**（区考高频） | `stars: 1` |
| 无星号 | 考纲收录但非高频统考星标词 | `stars: 0` |
| `▶` | 英语课程标准三级词汇（2022 年版） | `is_l3: true` |
| 灰底框 `G6下U1` 等 | 沪教版新教材出现位置（年级+上下册+单元） | `textbook_unit: "G6下U1"` |
| 波浪框 `名师点拨` | 编者明确标出“是常考单词，学生一定要掌握/区分”（如 `4. above`、`5. abroad` 虽无 `*`，但属中考高频易错点） | `has_tip: true, tip_text` |
| `(复 abilities)` 等 | 词头后括号内的复数/不规则变化提示 | `grammar_hint` |
| `☞ 词形拓展` | 同根词派生表（直击上海中考“词性转换”大题） | `forms_raw[]` |
| `☞ 常用词组` | 核心搭配与句型 | `phrases_raw[]` |
| `[近义]` / `[反义]` | 黑底白字近反义标注 | `synonyms[]` / `antonyms[]` |
| 例句下划线 | 正文所有英文例句中的目标词均带下划线 | 极便于自动/半自动挖空 |

### 1.2 实读暴露的 3 个必须规避的工程坑
1. **跨页截断出现极密**：仅第 1–3 页（12 个词）就出现 **2 次跨页截断**（`6. *accept` 跨第 2→3 页，词形拓展和近反义落在第 3 页顶；`12. *act` 跨第 3→4 页）。
   - **硬规避**：视觉提取时按连续 2–4 页一批输入，且要求模型对页顶无编号延续内容标 `continues_from_prev: true`，合并脚本自动追加回上一页末词。
2. **`常用词组`含 `sb./sth./=` 句型模板，不能原样塞进 `col`**：
   - 如 `2. able` 为 `sb. be able to do sth.`，`3. about` 为 `how about doing sth. = what about doing sth.`。
   - **原因**：Voca-Coze `tier-engine.ts` 在高频词 `interval >= 3` 复习且缺 `exq` 时，可能退回考 `col[0].en` 拼写——学生不可能照着输入 `sb.`/`sth.`/`=`。
   - **硬规避**：`col` 只放**干净可拼写的核心短语**（如 `be able to`、`have the ability to`、`how about`、`above all`、`by accident`、`come across`、`go abroad`）；带 `sb./sth./=` 的完整结构放进 `note` 或改写为带 `___` 的 `exq` 句中填空。
3. **微信扫码区有 3 份现成电子资料（Page 2）**：
   - `1. 常考的词义辨析`、`2. 词形转换表`、`3. 沪教版新教材单词、词组索引表` + 单词朗读音频。
   - **硬动作**：大批量提取 PDF 之前，**先扫二维码确认能否拿到可复制文本/表格**——若能拿到“词形转换表”和“新教材索引表”，可直接省去大量扫描校对工作。

---

## 二、两层数据架构：离线“原始事实表” → 在线 Voca-Coze 字段

### 2.1 离线主库（保留全部客观事实，不污染 D1）
在本地工作区（如 `tmp-handbook/handbook_master.json`，**不提交 Git**）保存每个词条的客观事实与人工锁：
```json
{
  "entry_no": 1,
  "page": 1,
  "source_unit": "unit1_words",
  "word": "ability",
  "stars": 1,
  "is_l3": true,
  "textbook_unit": "G6下U1",
  "has_tip": false,
  "grammar_hint": "复 abilities",
  "pos_meanings": "n. 能力，才能，本领",
  "examples": [{ "en": "Sue has the ability to succeed in business.", "cn": "苏有能力在商业上取得成功。" }],
  "forms_raw": [
    { "form": "able", "label": "adj.", "cn": "能够的；有能力的" },
    { "form": "enable", "label": "v.", "cn": "使……能够" },
    { "form": "disable", "label": "v.", "cn": "使伤残；使丧失能力" },
    { "form": "disabled", "label": "adj.", "cn": "丧失能力的；有残疾的" },
    { "form": "unable", "label": "adj.", "cn": "不能的；不会的" }
  ],
  "phrases_raw": [{ "en": "have the ability to do sth.", "cn": "具备做某事的能力" }],
  "synonyms": [],
  "antonyms": [],
  "tip_text": null,
  "tier_locked": false,
  "manual_tier": null
}
```
> **价值**：`tier_locked`、`stars`、`textbook_unit`、`page` 全部在离线主库留底。今后若想调整星号阈值或补录九年级教材，**只需 1 行规则重算导出 JSON 再原地重导**，永远无需重扫 402 页 PDF。

### 2.2 确定性三档分级规则（V1 默认公式，命中即止）
| 优先级 | 目标 `t` (`tier`) | 判定条件 | 书页 1–3 页样本落位 |
|---|---|---|---|
| 0 | 人工锁定值 | `tier_locked === true` → 取 `manual_tier` | 人工微调词 |
| 1 | **`high`**（高频核心 · 四会+深度运用） | 满足任一：<br>① 第一单元考纲词且 `stars >= 1`（`* / ** / ***`）；<br>② 第一单元考纲词且 `has_tip === true`（带 `名师点拨` 波浪框）；<br>③ 第一单元词头或既有库内老词命中附录一～四核心基础词表（不规则动词、代词、基数/序数词、月份星期；附录一～四本身不重复建词，仅作基础词校验与变形补全源）。 | `ability(*)`, `able(*)`, `about(*)`, `above(点拨)`, `abroad(点拨)`, `accept(*)`, `across(*)`, `act(*)` |
| 2 | **`mid`**（中频进阶 · 语境辨析+词形转换） | 不满足 `high`，且满足任一：<br>① 第一单元无星考纲词，但有 `词形拓展` / `常用词组` / `近反义` / 多词性；<br>② 第二单元（2022 课标三级）与第三单元（教学基本要求）增量词；<br>③ 第四单元（沪教版新教材）中非生僻具象名词的实词与词组。 | `accident`, `accurate`, `achieve`, `ache` |
| 3 | **`low`**（低频阅读 · 见词识义免拼写） | 其余全部：<br>① 第一单元无星、无点拨、无拓展、无词组、单词性的冷门具象词；<br>② 附录五～八（地理、学科、缩写、节日与文化专名）；<br>③ 第四单元中的生僻具象/百科名词（如 `mascot`、`windsurf`、`solar panel`）；<br>④ **仅限纳入本轮考纲对账的初中考纲学期分类内**，现有库有但手册未收录的存量老词（不删词条，历史统计完整保留）。**作用域保护**：非考纲专项分类（如线上既有的「小学」「固定搭配 (id 13)」以及未纳入当轮对账的「六年级新教材 (id 14)」）**严禁一刀切降为 `low`**，保持原档 `high` 或按各自独立规则处理。 | 附录五～八、冷门具象词、考纲学期内手册外老词 |

> **A 字母 20–30 页试跑校准红线**：
> 若试跑统计发现第一单元中 `stars >= 1` 的词占比超过 **55%**（导致 `high` 过重、失去减负意义），立即离线微调规则为：
> - `stars >= 2 || has_tip || (stars === 1 && (phrases_raw.length > 0 || is_l3))` → `high`；
> - 其余单星 `*` 词 → `mid`。
> 目标全库健康占比：**`high` 35%–45% / `mid` 35%–40% / `low` 20%–25%**。

### 2.3 高频内部优先排序与适用边界（`*** → ** → *`）
离线生成最终导入 JSON 时，同一分类内按以下优先级排列数组顺序：
`tierPriority (high→mid→low) ASC` → `stars DESC (3→2→1→0)` → `has_tip DESC` → `entry_no ASC`。

> **重要边界说明（避免阶段 1 验收误判）**：
> - `POST /api/admin/vocab` 的 `ON CONFLICT(semester_id, word) DO UPDATE` **有意不更新 `"order"` 列**（`src/app/api/admin/vocab/route.ts:113-122`）。
> - 因此，上述按星号排列的 `*** → ** → *` 投放顺序**仅对新插入的词条生效**（例如新建的「2027中考考纲补录」「文化与专名识读」分类，或现有分类里新增的增量词）。
> - **既有学期中已存在的老词保持原有教材 `"order"` 不变**——这是有意取舍，既避免打乱学生原教材单元背诵顺序，又保持零改代码；既有学期内依然会按 `tier` 严格执行 `high → mid → low` 优先投放。

---

## 三、手册各板块 → Voca-Coze 分类与字段精确映射

### 3.1 线上现有分类基线、撞车裁决与各板块接入去向
线上 D1 实测总计 **3,550 词**，分类分布如下：
- **考纲/年级分类**：六年级 `568`｜七年级 `546`｜八年级上 `275`｜八年级下 `235`｜九年级上 `208`｜**九年级下 (`id 11`) `0` 词**｜六年级新教材 (`id 14`) `438`
- **非考纲/专项分类**：小学 `850`｜固定搭配 (`id 13`) `430`

> **实测发现的两点前置基线**：
> 1. **`九年级下 (id 11)` 当前为 0 词**：`G9` 标签缺漏词回填该空分类零进度扰动，但阶段验收时**不可拿它作为“老词进度无损”的参照分类**；
> 2. **`固定搭配 (id 13)` 含存量模板词条隐患**：现有 430 条中 `agree with sb.`、`apologize to sb. for sth.` 等目前全标 `high`，会在拼写/深度复习步迫使学生逐字敲 `sb.`/`sth.`。并入考纲词组时顺手统一治理：**含 `sb.`/`sth.`/`=`/`/` 模板型词条 → 降 `mid`（无孤立拼写步，保留原 `w` 不丢进度）或清洗为可拼写形态**；干净短语按星号定档；新增分离短语统一使用半角 `...`（避免继续引入 `add … to …` 等混写）。

阶段 0 须先完成以下两处分类归属裁决，再进入导入，避免学生看到两套词组或两套六年级词：
1. **「固定搭配 (id 13)」vs 第一单元·二考纲词组（264–302 页）**：
   - **推荐（复用合并）**：考纲词组去重并入现有 `固定搭配 (id 13)`，不另建第二套词组分类，并同步完成上述存量模板词条与省略号混写治理；
   - 备选（新建并存）：仅在明确将旧 `固定搭配` 停用/更名为历史归档分类时，才新建「中考考纲词组」。
2. **「六年级新教材 (id 14)」vs 旧「六年级」分类 vs 第四单元 `G6` 词**：
   - 阶段 0 先导出核对这两个分类的词条重叠度，明确指定**唯一在用的六年级目标分类**（优先 `六年级新教材 (id 14)`），第四单元与带 `G6` 灰底标签词统一回填/补录到该分类，绝不两头重复导入。

| 手册板块（页码） | 在 Voca-Coze 中的去向 | 对齐与冲突处理 |
|---|---|---|
| **第一单元·一：考纲单词（1–263）** | **优先原地增强现有初中考纲学期分类**；缺漏词按 **路 1 优先于路 2** 分流：带灰底教材标签 → 对应唯一在用年级分类（如 `G6→id 14`、`G9→id 11`）；无教材标签 → 新建「2027中考考纲补录」 | 导出线上各学期 JSON，按 §3.3 五级归一化阶梯对账，**回写 `w` 严格保留库内原有精确大小写**（防止 `Australia/Christmas/USA/AI` 等 80 个非全小写词触发二进制 `ON CONFLICT` 裂成重复条）；**老词省略 `p` 音标**保留原标准音标 |
| **第一单元·二：考纲词组（264–302）** | **推荐并入现有「固定搭配 (id 13)」**（或按阶段 0 裁决新建独立分类） | 避免与单词总量混算，且顺手治理存量模板词条与省略号混写；同时把核心动词的 1–2 个高频搭配同步写入该动词的 `col` |
| **第二单元：课标三级（303–326）**<br>**第三单元：教学基本要求（327–342）** | **默认补录至「2027中考考纲补录」**（仅当离线 master 带明确 `textbook_unit` 时才例外入对应年级分类） | 已有词不重复建条；增量新词默认 `mid`，用标准词典补齐音标 |
| **第四单元：沪教版新教材六～八年级（343–382）** | 对应回填至阶段 0 确认的唯一在用六/七/八年级分类 | 已有词原地增强，缺失词增量补录；留好九年级（`id 11`）扩展位 |
| **附录一～四（383–390）** | 仅用于离线校验基础词归档（`high` 判定）与 `wf` 完整性 | **不重复建词**，仅校验主词表与存量老词的 `high` 档位和变形（不规则动词/代词/数词/月份星期） |
| **附录五～八（390–392+）** | **新建选背分类「文化与专名识读」**（全部 `t: "low"`） | 仅见词识义，绝不混入日常拼写队列；**保留专有名词标准首字母大写** |

### 3.2 字段冲突合并规则（老词 vs 增量新词）
| Voca-Coze 字段 | 老词原地增强规则 | 增量新词入库规则 |
|---|---|---|
| `w` | **严格保留库内现有精确大小写**（按 §3.3 五级阶梯匹配，输出 `w` 用库内原值，确保 100% 命中 `ON CONFLICT` 不裂条；若库内与手册大小写/拼写有差异如 `Litter Red Riding Hood`，单独输出到复核清单人工确认）；剥离 `(复 ...)` 等括号说明 | 手册词头清洗后**保留原样大小写**（如 `Australia`、`Christmas`、`USA`），保障引擎 `isProperNoun` 与专名大小写拼写判分生效 |
| `p`（音标） | **省略不传**（SQL `COALESCE(NULLIF(excluded.phonetic,''), vocab_words.phonetic)` 自动保留原标准音标） | 用标准英式词典校对后补齐（不盲信 OCR） |
| `m`（中文释义） | 保留简洁主释义；手册补充的关键考纲词性/熟词生义用分号合并（如 `ache` 补齐 `n. 疼;痛; v. 疼痛`） | 直接采用手册多词性合并释义 |
| `ex` / `exc` | 现有例句较短或不含目标词时，优先替换为手册带下划线的地道中考例句。<br>**自动挖空两项代码边界**：① `tryClozeExample` 仅自动推导规则变形（`s/es/ed/ing/er/est`），句中不规则变形（如 `went`/`children`）须由 `wf` 覆盖；② 含 `...` 分离短语不走自动挖空，须靠 `col`/`exq` 承接 | 取手册第 1 条典型例句（遵守左列两条挖空边界） |
| `col` | 提炼可拼写核心短语（去除 `sb./sth./=` 模板符号），最多 3 条 | 同左 |
| `wf` | 合并 `(复 ...)` 与 `☞ 词形拓展`；**不会与独立主词（如 `able`）产生重复背诵任务** | 同左 |
| `note` | 浓缩 `名师点拨` 核心结论 + `[近义]` + `[反义]` + 完整句型模板，控制在 80 字以内适配手机屏 | 同左 |
| `exq` | **统一口径**：`high` 词要求 **`exq` 或 `col` 至少其一**（引擎完整回退链为 `exq → col[0] → transform exq → wf 挖空 → wf 词形卡`，`wf` 仅作保底不依赖；`validate` lint 保持三者全空才告警）；`mid` 词尽量 1 条 `transform` + 1 条 `context`；`low` 词可留空 | 同左 |

### 3.3 增量新词与词组专项处理规则（手册有、现库无）
对“手册收录但现库未命中”的词条与词组，不直接硬塞旧学期，统一按以下四步处理：

1. **五级归一化阶梯排雷（命中即停，防重复建条）**：
   实查线上 3,550 词存在多种非标准写法（如内嵌注释 `fireman (pl. firemen)`、`behavioural (AmE behavioral)`、无空格 `(be)born`、斜杠变体 `a lot of / lots of`、三种省略号 `as...as` / `as... as...` / `add … to …`、弯引号 `New Year’s Eve`、连字符复合词 `bus-stop`/`hot-dog` 以及存量错字 `Litter Red Riding Hood`）。离线对账统一按以下五级阶梯匹配：
   - **① 精确匹配**：原样二进制相等；
   - **② 大小写归一**：`lower(word.trim())`（兜 `Christmas`/`USA` 等）；
   - **③ 剥离括号注释**：去除 `(pl. ...)`、`(AmE ...)`、`(be)` 等括号及多余空格（兜 `fireman (pl. firemen)`、`(be)born`）；
   - **④ 标点与变体归一**：统一省略号（`...` / `... ` / U+2026 `…` → 统一空格占位）、拆分斜杠变体（`a / b`）、弯引号转直引号（`’` → `'`）；
   - **⑤ 连字符-空格等价 + 编辑距离**：`hot-dog` ↔ `hot dog` 互认；编辑距离 ≤ 1 兜底存量拼写错字（如 `Litter` vs `Little`）。
   - **规则**：①–④ 命中记为“已存在/假缺失已归一”，**回写 `w` 一律沿用库内原值（承接 P1-1 不裂条）**；⑤ 命中（特别是编辑距离命中）进入人工复核清单；五级均未命中才判为“真新增”。
2. **四路精准落位（显式优先级：路 1 ＞ 路 2）**：
   - **路 1（优先 — 同步年级归属）**：第四单元（六～八年级新教材）以及第一/二/三单元中**带明确灰底教材标签 `textbook_unit`**（如 `G6下U1`、`G7下U4`、`G9...`）的缺漏词 → 回填至阶段 0 确认的唯一在用对应年级分类（`G6→id 14`、`G9→id 11` 等），与课堂同步；
   - **路 2（考纲与课标补录）**：第一单元**无教材标签**的考纲缺漏词 + 第二/三单元默认增量词 → 放入新建独立分类 **「2027中考考纲补录」**（既不拉低既有已背学期的完成度，又让全新分类下 `*** → ** → *` 投放顺序 100% 生效）；
   - **路 3（考纲词组并入与治理）**：第一单元·二缺失的考纲词组 → 并入现有 **「固定搭配 (id 13)」**（或按阶段 0 裁决入新建词组分类），同时把高频核心动词搭配挂进对应主词 `col`，并顺手按 §3.1 治理 `id 13` 存量模板词条与省略号混写；
   - **路 4（文化与专名选背）**：附录五～八专名缺失词 → 放入新建选背分类 **「文化与专名识读」**（全部 `t: "low"`）。
3. **补齐与防雪崩规则**：
   - 与老词“省略 `p`”不同，**增量新词必须补齐标准英式 IPA 音标**（词典/模型统一校对，不盲信 OCR），保留手册原样大小写（专名首字母大写），直接取手册多词性释义与第 1 条带下划线例句；
   - 所有增量新词在 `user_progress` 中无记录，天然以 `state = 'new'` 进入新词池，受每日新词上限（默认 20）与分类勾选控制，**绝不挤占老用户的“今日待复习”队列**。
4. **三梯队补录优先级（按提分效率推进）**：
   - **P0（最先补）**：第一单元考纲缺漏词中带 `* / ** / ***` 或 `名师点拨` 的核心词 + 高频考纲词组；
   - **P1（接着补）**：第一单元其余无星考纲缺漏词 + 第四单元新教材同步缺漏词 + 第二/三单元中频主力词；
   - **P2（最后选配）**：附录五～八地理/学科/文化专名（全 `low` 见词识义）。

---

## 四、真实样页（第 1–3 页）黄金转换示例

以下是从上传样页实读转化后的 **Voca-Coze 标准导入 JSON**（可直接通过 `scripts/vocab-enrich-tool.mjs validate` 并导入后台）：

```json
[
  {
    "w": "ability",
    "m": "n. 能力，才能，本领",
    "ex": "Sue has the ability to succeed in business.",
    "exc": "苏有能力在商业上取得成功。",
    "t": "high",
    "col": [
      { "en": "have the ability to", "cn": "具备做某事的能力" }
    ],
    "wf": [
      { "form": "abilities", "label": "复数" },
      { "form": "able", "label": "adj.", "cn": "能够的；有能力的" },
      { "form": "enable", "label": "v.", "cn": "使……能够" },
      { "form": "disable", "label": "v.", "cn": "使伤残；使丧失能力" },
      { "form": "disabled", "label": "adj.", "cn": "丧失能力的；有残疾的" },
      { "form": "unable", "label": "adj.", "cn": "不能的；不会的" }
    ],
    "note": "常用句型：have the ability to do sth.；复数去 y 变 ies → abilities",
    "exq": [
      {
        "type": "transform",
        "sentence": "Sue has the ___ to succeed in business.",
        "cn": "苏有能力在商业上取得成功。",
        "prompt": "able",
        "answer": "ability",
        "explanation": "定冠词 the 后需用名词形式：able → ability"
      }
    ]
  },
  {
    "w": "above",
    "m": "prep. 在……上面；adv. (水平)超过，更多，更大",
    "ex": "Keep your head above the water.",
    "exc": "保持头部在水面以上。",
    "t": "high",
    "col": [
      { "en": "above all", "cn": "首先，尤其是；最重要的是" }
    ],
    "note": "反义：below｜辨析：above（笼统上方，反义 below）vs over（垂直正上方，反义 under）vs on（表面接触）",
    "exq": [
      {
        "type": "collocation",
        "sentence": "___ ___, you must believe in yourself.",
        "cn": "最重要的是，你必须相信自己。",
        "prompt": "首先；最重要的是",
        "answer": "above all",
        "explanation": "固定搭配 above all 表示“首先；最重要的是”"
      },
      {
        "type": "context",
        "sentence": "The water came ___ our knees.",
        "cn": "水没过了我们的膝盖。",
        "answer": "above",
        "distractors": ["over", "on", "under"],
        "explanation": "表示“高于某一水平线/笼统上方”用 above"
      }
    ]
  },
  {
    "w": "accurate",
    "m": "adj. 准确的",
    "ex": "The manager impressed on his office staff the importance of keeping accurate records.",
    "exc": "经理让办公室职员认识到做精确记录的重要性。",
    "t": "mid",
    "wf": [
      { "form": "accuracy", "label": "n.", "cn": "准确性" },
      { "form": "accurately", "label": "adv.", "cn": "准确地；精确地" }
    ],
    "exq": [
      {
        "type": "transform",
        "sentence": "Please answer the question as ___ as possible.",
        "cn": "请尽可能准确地回答这个问题。",
        "prompt": "accurate",
        "answer": "accurately",
        "explanation": "修饰动词 answer 需用副词：accurate → accurately"
      }
    ]
  }
]
```

---

## 五、针对本手册排版的视觉提取 Prompt（多模态大模型专用）

将连续 2–4 页手册扫描图发给多模态模型，配合以下 System Prompt 提取**原始事实 JSON**（提取完成后再由规则脚本统一生成 Voca-Coze 导入 JSON）：

```text
你是严谨的出版物结构化录入员，负责将《2027年上海市初中英语考纲词汇用法手册》扫描页原样提取为 JSON 数组。

【必须精确识别的版面标记】
1. 词头左侧三角形 ▶ → is_l3: true（无则 false）。
2. 词头下方灰底教材框（如 G6下U1、G8上U6）→ textbook_unit（无则 null）。
3. 词头前星号个数：无=0，*=1，**=2，***=3 → 务必逐个放大核对，绝不漏星或并星。
4. 词头后括号内语法标注（如 (复 abilities)）→ grammar_hint（不要混进 word 字段）。
5. 多词性分行释义（如 adv. ... / prep. ...）→ 用分号拼接进 pos_meanings，不可漏掉第二词性。
6. 波浪虚线框“名师点拨” → has_tip: true 且完整摘录要点到 tip_text。
7. “☞ 词形拓展”“☞ 常用词组”“[近义]”“[反义]”分别提取为数组。
8. 跨页处理：
   - 如果页面顶部在第一个带编号词头（如 7. accident）之前有延续内容，单列一个对象且设 "continues_from_prev": true；
   - 如果页面底部最后一个词条明显未完（例如只有释义/例句、下页还有拓展），该词条标 "continues_to_next": true。
9. 不需要猜测未印出的音标；如遇模糊无法确认的字符，在 "uncertain_fields" 数组中标出字段名供人工复核。

只输出纯 JSON 数组，不要 Markdown 代码块与多余解释。
```

---

## 六、四阶段落地 SOP 与删档时机

| 阶段 | 范围 | 核心动作与验收门槛 |
|---|---|---|
| **阶段 0（准备与防护）** | 扫码资料 + Git 防护 + 分类裁决 + 全量快照 | ① 微信扫 Page 2 二维码确认 3 份电子资料形态；<br>② 在 `.gitignore` 补加本地大文件/临时目录防护（`*.pdf`、`导出页面自 *.jpg`、`tmp-handbook/`、`tmp-batches/`），杜绝阶段 1–3 数周窗口期 `git add -A` 误提交 48.7 MB 文件；<br>③ 确认线上 D1 已执行 `d1/migrations/002_vocab_tiers.sql` 且 M1–M7 运行正常；<br>④ 完成两项分类归属裁决（「固定搭配 (id 13)」复用 vs 新建、「六年级新教材 (id 14)」唯一目标分类确认）；<br>⑤ 从 `/admin` 导出当前全部分类 JSON 留全量快照备份。 |
| **阶段 1（A 字母闭环试跑）** | 正文第 1–25 页（约 100 词） | 跑通「视觉提取原始事实 → 跨页拼接 → 抽检 15% 盯防星号/多义/跨页/大小写 → 检查三档占比（若 `high > 55%` 则调阈值）→ 运行 `vocab-enrich-tool.mjs compare` 自动跑五级阶梯对账（导出 JSON × 手册 master → 四桶输出）→ 用 `split --batch 300` 切批并跑 `validate` 零错 → 后台**非清空**分批导入 → 前台验证高/中/低三档题型与老词进度无损（注意不以当前 0 词的九年级下 `id 11` 作为老词参照）」。 |
| **阶段 2（考纲单词全量）** | 第一单元 1–263 页 | 分字母批次完成全量提取、`compare` 对账、原地增强全部考纲学期词库（非考纲分类如「小学」不受 3④ 降档影响）+ 增量入「2027中考考纲补录」；导入前均以 `split --batch 300` 切批防单 POST 超时。 |
| **阶段 3（词组与同步增量）** | 考纲词组 264–302 页 + 二～四单元 303–382 页 | 考纲词组按阶段 0 裁决并入「固定搭配 (id 13)」并顺手治理存量模板词条与省略号混写；二～四单元去重后补录增量词并回填至唯一在用 `G6–G8` / `G9 (id 11)` 分类。 |
| **阶段 4（附录校准与清理）** | 附录一～八（383–392+ 页） | 附录一～四补齐基础词 `wf` 与 `high` 校验（不建重复词）；附录五～八入选背分类「文化与专名识读」（全 `low` 且保留专名大小写）；抽查 1–2 个老账号（非 `id 11`）待复习数与掌握进度平稳后，**即可删除本地 PDF 及样图**。 |

> **工具链增强建议（配套 `scripts/vocab-enrich-tool.mjs`）**：
> 1. **新增 `compare` 子命令**（阶段 1 跑批对账核心）：输入后台导出的现有词库 JSON 与离线手册 master JSON，执行 §3.3 五级归一化阶梯，输出四桶结果：**已存在匹配 / 假缺失已归一 / 真新增 / 人工复核清单**（把 3,550 词对账从人工比对变成脚本自动化）；
> 2. **`validate` 新增 2 条非阻断告警（Warning）**：
>    - `col[].en` 包含 `sb.` / `sth.` / `=` 模板占位符时告警（把 §1.2 坑 2 固化进自动校验）；
>    - `t === 'high'` 且 `exq` / `col` / `wf` 全部为空时告警（提示深度复习降级风险）。

> **上线前 5 条必检红线**：
> 1. 导入前务必先备份线上全部分类 JSON，且后台导入时**绝对不要勾选「清空现有单词」**；
> 2. 后台每次导入严格控制在 **≤ 300–500 词/批**（用 `node scripts/vocab-enrich-tool.mjs split <merged.json> --batch 300` 切批，避免 Workers 逐条串行 INSERT 逼近超时上限）；
> 3. 老词导入 JSON 中省略 `p` 字段保留原标准音标，且 `w` 保留库内原大小写防 `ON CONFLICT` 裂条；
> 4. 全量合并前必须通过 `node scripts/vocab-enrich-tool.mjs validate`（退出码 0），核查三档占比在合理区间且非考纲分类（如「小学」）未被误降档；
> 5. `.gitignore` 必须先覆盖 PDF、样图与 `tmp-handbook/`，切勿将 48.7 MB 文件提交到 Git，整理验收完毕后直接删除。

---

## 七、进度日志

### 2026-12-28 · 阶段 0 完成
- `.gitignore` 覆盖 PDF / 样图 / `tmp-handbook/` / `tmp-batches/`；全量快照 `snapshots/vocab-snapshot-20261228.json`（3550 词）；
- 分类裁决落地：新建 **id 15「2027中考考纲补录」**（order 10）；固定搭配 (13) 复用；六年级新教材 (14) 为 G6 新教材唯一目标；
- D1 `002_vocab_tiers.sql` 远端已执行（线上 tier / collocations / word_forms / usage_note / exercises 字段可读）；
- 工具链就绪：`vocab-enrich-tool.mjs`（compare 五级阶梯 + validate 双告警）、`handbook-import-gen.mjs`（合并/去重/跨页 stitch）、`handbook-stage1-route.mjs`（四桶×快照 word→sids 落位）、`handbook-stage1-import.mjs`（分批非清空 POST）、`stage1-spotcheck.mjs`。

### 2026-12-28 · 阶段 1 完成（A 字母闭环试跑，印刷 1–25 页）
- 提取批次 a–d（entry 55–140 等 4 批，含 3 轮修正复核：activity 音标、ask 近反义、assistant is_l3、be /ɒm/、92/96 proverbs 等）→ 合并 **142 词**；
- 分级公式 B（校准：单星降 mid）：预览 high 61.3% 越界 → 校准后 sid15 实测 13/12/5（43/40/17）落入健康区间；
- `compare` 四桶：已存在匹配 101 / 假缺失已归一 1（at→"at / on weekends"）/ 人工复核 15 / 真新增 25；
- 落位：8 分类 176 行（sid6=31、7=32、8=7、9=22、10=4、12=32、14=18、15=30；跳过 normalized `at`；review→同词增强 apologize→apologise、banana→bananas）；`validate` 全绿；非清空导入 8/8 HTTP 200；
- 前台实测：补录分类 30 词、考频 13/12/5；high 词卡 = 「高频 · 四会 · 深度运用」链（含核心搭配 + 辨析/考点框），mid 词卡 = 「中频 · 语境 · 词形转换」链；老词语义/音标/进度未被误清（ON CONFLICT has* 守卫 + 进度表不触碰）；
- **决策**：§2.2 ③④「手册外老词降 low」（sid 6–11）推迟到阶段 2 全量对账后执行——阶段 1 手册集仅 142 词，现在降档会让 500+ 老词在阶段 2 再翻档；作用域保护（12/13/14 豁免）只约束该降档步；手册收录词（matched/fresh）在所有分类一律带 handbook tier；
- **遗留**：`verify-b3`（batch-b qwen4 复核）报告未回；entry 140 `beautiful` 印刷 26 页续页 = 阶段 2 首拼；阶段 2 正文 26–263 页；QR 电子资料三件套待用户手机确认。

### 2026-12-29 · 阶段 2 完成（考纲单词全量，印刷 26–257 / 文件页 26–264）
- 五批 e/f/g/h/i（f2/i2 中途死于配额 429 / SERVER 500，f3/i3 断点续提）→ `handbook-merge-stage2.mjs` 折叠 **1646 词、entry 140–1785 无缺号、straddle 归一 124 词**（跨批 straddle 仅 1089 = g 头 p169 + h 尾 p170，跨文件折叠）；全书末条 1785 zoo；p271 词头带后为附录词组表、无词头条带，正确止于单词段。
- `compare` 四桶：已存在 1222 / 假缺失归一 6 / 人工复核 171 / 真新增 248；wf 缺 label 5 处按图修 master（flight、twice、France、humorous、wake）后重跑全链。
- 落位 8 分类 **2069 行**（sid6=321、7=284、8=133、9=154、10=54、12=489、14=269、15=365），`validate` 全绿，非清空导入 8/8 HTTP 200；加阶段 1 的 176 行全书共 2245 行入库。
- 导入后快照 `snapshots/vocab-snapshot-post-stage2.json`：**4006 词 / 9 分类**（sid15=394）；三档 high 2999 / mid 489 / low 518——high 偏重主因历史 3550 词本就全 high；考纲新词 high 52.6% 越 35–45% 区间 = 公式 B 预期行为，再平衡留单独一轮。
- uncertain 终单（留人工复核，按 master 批精确统计）：e 20 对象 / 18 唯一词条（tip 18 + pos 2）/ f 23 对象 / 20 唯一词条 / g 0 / h 0 / i 2 对象 / 2 唯一词条（1467 somebody/someone、1622 touch）。
- 工具链：新增 `handbook-merge-stage2.mjs`、`vocab-snapshot.mjs`、`render-pages.mjs`（mupdf 渲染 p272–p402 补 131 页页图，依赖 `tmp-tools/node_modules/mupdf`）；`handbook-stage1-import.mjs` 加目录参数；`.gitignore` 补 `tmp-tools/`、`tmp-npm-cache/`。
- **页码对账裁决**：plan 页码 = 印刷页（印刷 = 文件页 − 7）；阶段 3 词组表印刷 264–302 = 文件 271–309；二～四单元印刷 303–382 = 文件 310–389（p310 页顶 = 第二单元页头、印刷 303 已目验）；附录印刷 383–395 = 文件 390–402（全书 402 文件页）。
- 派发：`extract-phrases` / `extract-units` / `extract-appendix` 三批并行（阶段 3 + 阶段 4）；entry_no 分段：词组 1786–、单元 5000–、附录 6000–。

### 2026-12-29 · 阶段 3 完成（考纲词组 + 二～四单元，印刷 264–302 / 303–382）
- 词组：347 唯一条目 entry 1786–2132（straddle 3 对折叠：1814/1822/1836）；312 行带 parent_word 挂靠 186 母词 → 母词 `col[]` 增强（post-stage2 快照旧 col + 新词组去重，按母词所在 sid 分桶）；37 条无挂靠（`be made up of` 显式 no_parent 防误挂 up）；sid13「固定搭配」新增 347 行，存量模板治理 0 条（省略号混写未出现）；9 分类 533 行导入全 200。
- 单元二～四：j 批 844 行（straddle 36 归一；unit2=278 / unit3=133 / unit4=433；entry 5000–5807 无缺号）；`compare` 四桶 已存在 544 / 归一 4 / 复核 102 / 真新增 158；落位 9 分类 **884 行**（sid6=42、7=201、8=124、9=119、10=29、12=76、13=17、14=136、15=140）全 200；tier 公式沿用校准版：unit2/3=mid、unit4=low。
- 工具链：新增 `handbook-phrases-route.mjs`（词组→sid13 + 母词 col 增强 + sid13 治理）、`handbook-appendix-route.mjs`；`handbook-import-gen.mjs` wf 缺 label 项丢弃（validate 阻断项前置）；`meaning()` 兼容字符串 pos_meanings；`vocab-snapshot.mjs` sids 并集 `/api/semesters` 活跃分类。
- uncertain 终单：词组 0；单元 1（living conditions: phrase_extra）；连同阶段 2 的 e 20 / f 23 / i 2 与附录 k 4 / k2 51 留人工复核（合计 107 对象 / 102 唯一词条，详见文末修后验收段）。

### 2026-12-29 · 阶段 4 完成（附录一～八，印刷 383–395）+ 全量收尾
- 附录五～八：k 批 56 词 → 新建分类 **id 16「文化与专名识读」**（slug `culture-proper-nouns`、order 11）全 low、保留专名大小写；
- 附录一～四：k2 批 51 条缺失基础词（代词 15 / 数词 35 / bleed）→ sid15 补录 tier=high（tier_locked manual）；`appendix-wf-fixes.json` 169 条（138 wf 补丁 + 18 校正值）按快照 sid 分桶回填存量词 wf / tier，9 分类 276 行导入全 200；
- 老账号抽查：admin / laman / afei / xl 四账号进度完好（learned 503 / 664 / 347 / 133，due 队列正常），老词语义/音标未被误清（another / about 语义在库）；
- 导入后快照 `snapshots/vocab-snapshot-post-stage3.json`：**4543 词 / 11 分类**（sid16=56；sid11 仍 0 词）；三档 high 2392 / mid 988 / low 1163；
- 清理：红线 5 执行——本地 PDF（51 MB）与 `tmp-handbook/pages/` 样图已删除；`.gitignore` 防护保留。

### 2026-12-29 · 审计报告（`docs/AUDIT-POST-STAGE4-DATA.md`）修后验收
- 复核清单全量统计：107 对象 / 102 唯一词条（不含 k2 为 56 对象 / 51 唯一词条），逐条处理状态见 `docs/REVIEW-TABLE-UNCERTAIN.md`；3 条斜杠双词头（although/though、everybody/*everyone、somebody/someone）经 `expandSlashHeads` 拆分入库，余 0 条待人工确认。
- 修快照脚本 `scripts/vocab-snapshot.mjs` 字段映射（`usage_note`/`exercises`），重拉无损快照 `snapshots/vocab-snapshot-pre-fix-20261229.json`。
- 6 步修复全部落库：`wf` 248→0、`heads` 19→0（10 合并 + 17 重命名 + 拆分 everybody/everyone）、`meanings` 34→0（含 `can` 的 `《美>` 错引号）、`col` 59→0、`sid13` 重复 11→0 / 模板 high 62→0；`sid12` 小学 256→high；`unit4` 345→mid（保 61 具象名词 low）、`sid6 second`→high、`sid6–10` 手册外老词 365→low；`fill` 98 条补音标/例句、`exnl` 48 行折叠、`notes` 262 条按句末重建。
- 修后快照 `tmp-handbook/verify-snapshot.json`：**4522 词 / 11 分类**；三档 high 2237 (49.5%) / mid 1256 (27.8%) / low 1029 (22.8%)；快照 `note` 非空 646 行（≥600）；老账号进度与修复前 100% 一致（admin 503 / laman 664 / afei 347 / xl 133）。

### 2026-12-29 · 复验补漏与基础词 `low` 误伤救回
- 修复 `handbook-repair.mjs`（`meanings` 移除正则末尾 `$` 清掉 `[6/12] dress` 与 `[12/14] book` 4 行对话残句；`s13` 补 `/` 与 `\bsb\b/\bsth\b` 将剩余 16 条带 `/` 模板词组降 `mid`；新增 `promote-basic` 步）与 `handbook-import-gen.mjs`（修正重复 `import`、`POS_RE` 兼容紧贴括号/`&`/汉字的多词性、`hasExtra` 纳入 `grammar_hint`），`handbook-verify.mjs` 同步加严 `——` 与 `/` 检查。
- 线上执行结果：`meanings` 4→0、`s13` 带 `/` 模板 high 16→0、`promote-basic` 救回 298 行误降 `low` 的基础词（→ `high` 13：`wrong`/`burn`/`fresh`/`spread`/`remind`/`rich`/`advise`/`fix`/`dig`；→ `mid` 285：`phrase_rescue` 8、`grammar_hint` 37、`multi_pos_fix` 10、`core_non_noun` 74、`is_l3_common` 156）。
- `node scripts/handbook-verify.mjs` **12/12 硬门槛全通过**；最新快照 `snapshots/vocab-snapshot-post-fix-20261229.json`：**4522 词 / 10 非空分类**（`sid 11` 仍 0 词）；三档 **`high` 2234 (49.4%) / `mid` 1557 (34.4%) / `low` 731 (16.2%)**；老账号进度 100% 无损（admin 503 / laman 664 / afei 347 / xl 133）。
