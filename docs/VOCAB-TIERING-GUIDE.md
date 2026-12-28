# 中考词汇考频三档分级 & 离线 AI 批量打标指南

> 适用项目：中考词汇通（Voca-Coze）—— Next.js 16 + Cloudflare Pages/OpenNext + D1
> 配套工具：`scripts/vocab-enrich-tool.mjs`（纯 Node ESM，零第三方依赖）
> 契约文档：`docs/PLAN-VOCAB-TIERING.md`（模块 7：离线 AI 批量打标工具链与指南）
> 线上地址：https://voca.yq-info.com.cn

本指南解决两件事：

1. **怎么给单词定考频档位**（`high` / `mid` / `low`）——判定标准、判定要点、示例词、边界情况；
2. **怎么用大模型把 548 词批量打标并安全导回后台**——可复制的 Prompt 模板 + 五步操作流程。

---

## 一、三档分级判定标准

### 1.1 总原则：先看「中考怎么考」，再看「词本身」

分级依据不是词频统计，而是**这个词在中考卷面上的典型考法**。判档顺序固定如下，先命中先定档：

| 顺序 | 判定问题 | 命中 → 档位 |
|---|---|---|
| ① | 是不是**中考必写的核心动词 / 核心短语动词 / 核心形容词副词**（四会词，默写 + 拼写 + 语境全考）？ | `high` |
| ② | 是不是**由核心词派生/转换而来的词**（同一词族的形容词、副词、名词、动词变体），或**阅读/完形里的高频辨析词**？ | `mid` |
| ③ | 是不是**专有名词、生僻具象名词、话题类超纲词**（只需"见词识义"，不要求会写会用）？ | `low` |

**兜底规则**：拿不准 → 判 `high`。理由：`high` 是 D1 的默认档位，且高频词多考一次不会错，低频词漏判成高频则会浪费复习时间。若某词确实是"只认识、不写"的生僻词，判 `low`。

### 1.2 `high` — 高频核心（四会 · 深度运用）

**定位**：必须会读、会写、会用（听写/拼写/完形填空/书面表达全能考）。

**判定要点**（满足任一条即判 high）：

- 课标/中考大纲"四会"词表里的**核心动词**（`learn / separate / succeed / explain / decide / improve / develop` 等）；
- **高频短语动词与固定搭配**（`depend on / take away / go ahead / check out / set out / lead to / look through / according to`）；
- **高频形容词、副词**，尤其带 `-ly` 的频率/程度副词（`luckily / happily / quickly / carefully / suddenly / probably`）；
- 书面表达与口语交际的**万能动词**（`suggest / advise / allow / encourage / prepare / provide / decide / consider`）。

**示例词**：`luckily` `separate` `succeed` `depend on` `explain` `suggest` `advice` `quickly` `careful` `although` `however` `important` `decision`

**配套元数据要求**：high 档会考**拼写（spell）**，复习期还会升级为**搭配/词形填空（transform）**，所以 high 词尽量补齐：

- `col`（搭配）：至少 1 条，如 `succeed in doing sth`；
- `wf`（词形）：至少 1 条，如 `succeeded（过去式）`、`success（n.）`、`successful（adj.）`；
- `exq`（例句挖空题）：至少 1 条 `context` 或 `transform` 题——**没有 exq 的 high 词复习时只能退回 quiz + spell，深度运用会降级**。

### 1.3 `mid` — 中频进阶（语境 · 词形转换）

**定位**：不要求默写拼写，但**要在语境里认出来、会变形**（完形填空、阅读辨析、语法填空常见）。

**判定要点**（满足任一条即判 mid）：

- **词族派生/转换词**：由 high 词派生的形容词、副词、名词、动词变体
  （`separate`→`separately`；`success`→`successful`；`possible`→`possibly`；`care`→`careful`→`carelessly`）；
- **阅读/完形里的高频辨析词**：一对近义词中更常考的那个，或需要靠语境选义的词
  （`imagine` / `suppose` / `offer` / `provide` / `refuse` / `accept` / `prefer` / `admit` / `avoid`）；
- **话题类中频名词**：作文或阅读高频话题（健康、环保、校园、网络、职业）中的**核心名词**
  （`environment` `community` `culture` `confidence` `courage` `progress` `technology`）；
- **中频短语动词**（`depend on` 归 high，但 `base on / focus on / believe in / take part in` 归 mid）。

**示例词**：`success` `successful` `imaginary` `environment` `community` `suggestion` `decision` `offer` `prefer` `culture` `confidence`

**配套元数据要求**：mid 档的学习路径是 `learn → context_quiz（语境辨析） → transform（词形填空）`，因此：

- `wf`（词形）与 `exq`（`transform` 题）**是 mid 档的核心资产**，尽量补齐；
- `ex` 例句要**可以被挖空**（即例句里真的出现该词或其变形），否则 `context_quiz` 会降级成 `quiz`；
- `col` 搭配可选，但阅读理解类词建议补 1 条。

### 1.4 `low` — 低频阅读（见词识义）

**定位**：**只需认识**，在阅读里靠上下文猜意思即可，不要求会写会用。

**判定要点**（满足任一条即判 low）：

- **专有名词**：人名、地名、品牌、机构、作品名（`Christmas` `Beijing` `UNESCO` `Einstein`）；
- **生僻具象名词**：日常生活里少见、只出现在具体语境的**实物名词**
  （`panda` `penguin` `cage` `hook` `palm` `trunk` `whale` `bamboo` `shelf` `pocket` `thumb` `tooth`）；
- **超纲/低频阅读词**：只在阅读理解里出现，考法是"选对中文意思"
  （`habitat` `wilderness` `coverage` `freshwater` `factory-farmed` `leaflet` `ambassador` `volunteer` `stutter` `stumble` `applaud` `sneeze` `yawn` `behalf` `despite` `regardless`）；
- **抽象但低频的名词**：`wilderness` `kindness` `courage` `patience` `embarrassment` `loneliness`。

**示例词**：`panda` `penguin` `habitat` `leaflet` `wilderness` `kindness` `stutter` `cigarette` `ambulance` `basketball` `Christmas`

**配套元数据要求**：low 档走 `learn → quiz（见词识义）`，**完全不含 spell**。因此：

- `exq` / `wf` / `col` **都可以不给**，给了也只是锦上添花（不会额外出题）；
- `ex` / `exc` 例句建议保留（学习卡会展示），但不强求挖空。

### 1.5 边界情况速查表

| 情形 | 判法 | 说明 |
|---|---|---|
| `luckily` / `happily` 等 `-ly` 副词 | `high` | 频率副词中考作文高频 |
| `separately`（由 `separate` 派生） | `mid` | 派生词不要求默写 |
| `separate`（原形动词） | `high` | 核心动词 |
| `success` / `successful` | `mid` | 词族中间层 |
| `Christmas` / `Beijing` / 品牌名 | `low` | 专有名词 |
| `panda` / `cage` / `shelf` | `low` | 生僻具象名词，只求认识 |
| `environment` / `community` | `mid` | 作文话题核心名词，会用会用 |
| `depend on` / `take away` | `high` | 必背短语动词 |
| `based on` / `take part in` | `mid` | 话题短语，会认会用不要求默写 |
| `advice`（不可数名词） | `high` | 常考易错（不加 s），必写 |
| 同形异义的词（`present` / `record`） | `mid` | 靠语境选义，完形常见 |
| 缩写（`e.g.` / `Mr.` / `TV`） | `low` | 常识性，见词识义 |
| 已有 `tier` 的老词 | 保持原值 | 重新导入不覆盖已维护数据（见第 5 节） |

### 1.6 三档对应的系统行为（打标前要知道的后果）

| 维度 | `high` 高频核心 | `mid` 中频进阶 | `low` 低频阅读 |
|---|---|---|---|
| 学习目标文案 | 四会 · 深度运用 | 语境 · 词形转换 | 见词识义 |
| 抽词优先级 | 0（最优先） | 1 | 2（最后） |
| 新词复习间隔（SM-2 初始） | 3 天 | 3 天 | 4 天 |
| 答错后需答对次数 | 3 次（**原地连拼**） | 2 次 | 1 次 |
| 新词学习路径 | `learn → quiz → spell` | `learn → context_quiz → transform` | `learn → quiz` |
| 复习路径 | `quiz → spell`；`interval≥3` 且有搭配/词形题 → `transform` | 有 transform 题 → `context_quiz → transform`，否则 `quiz → context_quiz` | `quiz` |
| 是否考拼写 | **是** | 否 | **否** |
| EF 扣减（答错/惩罚） | −0.2 | −0.2 | −0.1 |

> 结论：**打 high 档 = 学生要背下来 + 会拼**；打 mid 档 = 要会在句子里认 + 会变形；打 low 档 = 看到知道意思即可。
> 这就是为什么 **high 词必须补 `wf` 与 `exq`**——否则深度运用复习无从生成。

**推荐占比参考**（548 词全量）：`high` 35%–45%、`mid` 30%–40%、`low` 20%–30%。
`validate` 会打印实际占比，若某一档为 0 或某档超过 60%，通常是打标口径跑偏了，值得回看一批。

---

## 二、AI 批量打标 Prompt 模板（可直接复制粘贴）

### 2.1 系统提示词（System Prompt）

```
你是中考英语教研专家，任务是为中考词表逐词打标并补全深度运用元数据。

【分层标准】
- high（高频核心）：中考必写的核心动词、必背短语动词、高频形容词/副词。要求默写+拼写+语境全考。
- mid（中频进阶）：核心词的派生/转换词、阅读完形高频辨析词、作文话题核心名词。要求语境认得+会变形，不要求拼写。
- low（低频阅读）：专有名词、生僻具象名词、超纲阅读词。要求见词识义即可。
- 拿不准时判 high。

【输出格式（硬性要求）】
1. 只输出一个 JSON 数组，数组每个元素是一个词条对象。
2. 不要输出任何解释文字、不要用 Markdown 代码块包裹、不要输出 "```json"。
3. 严格保持输入词的顺序与数量，一个输入词对应一个输出对象，不得增删、不得合并。
4. 原样保留输入里的 w / p / m / ex / exc，不要改写、不要翻译。
5. 必须补齐 t（考频层级），取值只能是 "high" / "mid" / "low"（小写英文）。

【字段说明】
w   单词（原样保留）
p   音标（原样保留，可为 "/"）
m   中文释义（原样保留）
ex  英文例句（原样保留）
exc 中文例句（原样保留，可为空串）
t   考频层级："high" | "mid" | "low"，必填
col 搭配数组，可选；每项 {"en": "英文搭配", "cn": "中文释义"}，en 与 cn 都必须非空；
    例如 {"en":"succeed in doing sth","cn":"成功做成某事"}。给 1-3 条即可。
wf  词形数组，可选；每项 {"form":"变形词","label":"词性或语法标签","cn":"中文释义(可选)"}，
    form 与 label 都必须非空；例如 {"form":"succeeded","label":"过去式"}、
    {"form":"success","label":"n. 名词"}。给 2-4 条即可。
note 用法/辨析提示（选填，一句话），例如"及物动词，后接宾语"。
exq 例句挖空题数组，可选；每项：
    {"type":"context","sentence":"句子中的目标词替换为 ___","cn":"中文","answer":"答案",
     "prompt":"提示(可选)","explanation":"考点说明(可选)","distractors":["干扰项"]}
    type 只能是 "context" | "transform" | "collocation"；
    sentence 必须含挖空槽 ___（三个下划线），answer 必须非空；
    transform 题的 prompt 填原词提示（如 "succeed"），collocation 题的 prompt 可填中文提示。
    high 词至少给 1 条 exq，mid 词尽量给 1-2 条。

【自检（输出前逐条核对）】
- t 是否 12 个词都填了？t 是否只出现 high/mid/low？
- col 每项是否同时有 en 和 cn？wf 每项是否同时有 form 和 label？
- exq 每项 type 是否合法、sentence 是否含 ___、answer 是否非空？
- JSON 是否能被 JSON.parse 解析？数组长度是否等于输入词数？
```

### 2.2 用户提示词模板（每批一份）

```
请为下面这 ${BATCH_SIZE} 个中考词逐词打标并补全元数据，严格按系统提示词的 JSON 格式输出。

输入词表：
${BATCH_JSON}

输出要求提醒：
- 只输出 JSON 数组，数组长度 = ${BATCH_SIZE}，顺序与输入一致；
- 每个词条都必须有 t，取值只能是 "high" / "mid" / "low"；
- exq 的 sentence 里必须有 ___ 挖空槽。
```

把 `${BATCH_SIZE}` 换成批次实际词数，把 `${BATCH_JSON}` 换成 `batch-01.json` 的**文件内容**（整段贴进去）。

### 2.3 完整示例（输入 2 词 → 期望输出）

**输入**：

```json
[
  { "w": "succeed", "p": "/sək'si:d/", "m": "v. 成功", "ex": "You will succeed.", "exc": "你会成功的。" },
  { "w": "panda", "p": "/'pændə/", "m": "n. 熊猫", "ex": "Pandas eat bamboo.", "exc": "熊猫吃竹子。" }
]
```

**期望输出**（可直接作为 few-shot 示例贴进 Prompt）：

```json
[
  {
    "w": "succeed",
    "p": "/sək'si:d/",
    "m": "v. 成功",
    "ex": "You will succeed.",
    "exc": "你会成功的。",
    "t": "high",
    "col": [
      { "en": "succeed in doing sth", "cn": "成功做成某事" },
      { "en": "succeed at English", "cn": "英语学得好" }
    ],
    "wf": [
      { "form": "succeeded", "label": "过去式" },
      { "form": "success", "label": "n. 名词" },
      { "form": "successful", "label": "adj. 成功的" }
    ],
    "note": "及物动词，也作不及物动词；succeed in doing sth 表示“成功做成某事”。",
    "exq": [
      {
        "type": "transform",
        "sentence": "She worked hard and ___ in the end.",
        "cn": "她努力工作，最终成功了。",
        "answer": "succeeded",
        "prompt": "succeed",
        "explanation": "过去式变体考查。"
      },
      {
        "type": "collocation",
        "sentence": "He ___ in passing the exam.",
        "cn": "他成功通过了考试。",
        "answer": "succeeded",
        "prompt": "成功做成某事"
      }
    ]
  },
  {
    "w": "panda",
    "p": "/'pændə/",
    "m": "n. 熊猫",
    "ex": "Pandas eat bamboo.",
    "exc": "熊猫吃竹子。",
    "t": "low"
  }
]
```

### 2.4 AI 常见输出错误 → 一句话纠正提示词

| 现象 | 纠正提示词（贴回给 AI） |
|---|---|
| 用了 ```json 代码块 | `重新输出：不要代码块、不要任何解释文字，只输出一个 JSON 数组。` |
| 漏标 t / t 写成 "高频" | `每个词条都必须有 t 字段，且取值只能是 "high"、"mid"、"low" 三个小写英文单词。` |
| 数组长度和输入对不上 | `输出必须恰好 ${BATCH_SIZE} 个对象，与输入顺序一一对应，不要增删。` |
| exq 的 sentence 没挖空 | `每条 exq 的 sentence 必须把目标词替换成 ___，answer 填回被替换掉的词。` |
| exq 的 type 写成 listening / fill | `type 只能是 context、transform、collocation 三者之一。` |
| col 缺 cn / wf 缺 label | `col 每项必须同时有非空的 en 与 cn；wf 每项必须同时有非空的 form 与 label。` |

### 2.5 分批策略

- 默认每批 **50 词**：一次输出的 JSON 体积适中，不易被截断；
- 若模型输出不稳定（漏标、截断、格式漂移），降到 **20–30 词/批**；
- 每批单独存成一个 JSON 文件（如 `ai-out-batch-01.json`），最后一起交给 `validate` 校验。

---

## 三、完整五步操作流程

> 全部命令在本仓库根目录执行（Windows PowerShell）。
> 工具零第三方依赖，本机 `node`（v26）直接跑，不需要 bash / pnpm。

### 第 1 步：后台导出当前分类 JSON

1. 打开 https://voca.yq-info.com.cn/admin ，用管理员账号登录；
2. 进入「批量导入」或「单词列表」Tab，点击 **「导出当前分类 JSON」**；
   （调用 `GET /api/admin/vocab?semesterId=<id>`，导出为 `vocab-semester-<id>.json`）；
3. 把导出的文件放到仓库的临时工作区，例如 `tmp-batches/`。

> 没有导出按钮的老版本后台，可以直接用 `assets/vocab_fixed.txt`（548 词的历史格式）走同一套流程——`split` 会自动用宽容解析兼容它。

### 第 2 步：`split` 分批

```powershell
# 从后台导出的 JSON 切批（标准 JSON 路径）
node scripts/vocab-enrich-tool.mjs split tmp-batches/vocab-semester-1.json --batch 50 --out tmp-batches/batches

# 从历史 assets/vocab_fixed.txt 切批（宽容逐行解析路径）
node scripts/vocab-enrich-tool.mjs split assets/vocab_fixed.txt --batch 50 --out "$env:TEMP\voca-split-test"
```

输出 `batch-01.json` … `batch-NN.json`，每个是一个 JSON 数组；终端会打印每批词数与**各批合计 vs 源文件**的核对结果。

### 第 3 步：贴给 AI 打标

对 `batch-01.json` … `batch-NN.json` 逐个执行：

1. 复制 §2.1 的系统提示词作为 **System Prompt**（每轮对话只设一次）；
2. 复制 §2.2 的用户提示词模板，替换 `${BATCH_SIZE}` 与 `${BATCH_JSON}`；
3. 追加 §2.3 的 few-shot 示例（可选，但显著提高格式稳定性）；
4. 把 AI 的回复**原样存盘**为 `ai-out-batch-01.json`（若回复带 ```json 包裹，先手动去掉包裹行）。

### 第 4 步：`validate --merge` 校验并合并

```powershell
# 校验整个目录（目录下所有 *.json 都会被读入）
node scripts/vocab-enrich-tool.mjs validate tmp-batches/ai-out --merge tmp-batches/merged-import.json

# 只校验单个文件
node scripts/vocab-enrich-tool.mjs validate tmp-batches/ai-out-batch-01.json
```

校验内容（任一不通过即 **退出码 1**，不生成合并文件）：

| 校验项 | 规则 |
|---|---|
| 必填 | `w`/`word`、`m`/`meaning` 非空 |
| 考频层级 | `t`/`tier` 必须存在，且能被别名表识别（`high/mid/low` 及 `高频/中频/低频`、`1/2/3`、`core/medium/reading` 等）——**缺失即报错，防漏标** |
| 搭配 | `col` 每项必须同时含非空 `en` 与 `cn` |
| 词形 | `wf` 每项必须同时含非空 `form` 与 `label` |
| 例句挖空题 | `exq` 每项 `type ∈ {context, transform, collocation}`、`sentence` 含 `___`、`answer` 非空 |

同时会打印 **三档占比统计** 与 **重词检测**（源词表里 `rock`、`almost` 各出现 2 次，属已知重复；重复只报告不判失败）。

通过后生成的 `merged-import.json` 就是**可直接粘贴到后台导入框的标准 JSON**：字段统一为 `w/p/m/ex/exc/t/col/wf/note/exq` 短键，`t` 已归一化为 `high/mid/low`，可选字段按"输入里有才输出"的原则保留。

### 第 5 步：后台以「非清空模式」原地导入

1. 打开 `/admin` → 「批量导入」；
2. 选择目标分类（semester），**把 `merged-import.json` 的内容整段粘贴进导入框**；
3. **不要勾选「清空现有单词」**；
4. 点「导入」，终端/页面应提示成功导入 N 个单词。

**为什么绝对不能勾选「清空现有单词」？**

- 勾选后，后台会执行 `DELETE FROM study_stats / user_progress / vocab_words WHERE semester_id = ?`，
  **该分类下所有学生的历史学习进度（已学词、掌握度、SM-2 间隔、错题统计、连击记录）会被整体清零**；
- 同时 `vocab_words` 行被删除重建，`vocab_words.id` 变化，`user_progress.word_id` 的对应关系断裂，进度不可恢复；
- 不勾选时走的是 `INSERT ... ON CONFLICT(semester_id, word) DO UPDATE`：
  - **同名词条只刷新内容，`vocab_words.id` 保持不变** → `user_progress` 的外键关系不破，学习进度 0 丢失；
  - 已维护的扩展数据（`tier` / `collocations` / `word_forms` / `usage_note` / `exercises`）**只有在本次导入项显式携带该字段时才覆盖**（`hasTier/hasCollocations/...` 标记控制），
    所以「只补了 tier、没补搭配」的词，不会把你手工维护的搭配洗掉；
  - 没在词表里的新词会正常新增（`startOrder` 接在当前最大 order 之后）。

**导入后自检**：

- `/admin` → 单词列表：筛选「考频」，三档计数与 `validate` 打印的占比一致；
- `/learn/overview`：随机点几个已学词，**掌握进度与复习日期没有归零**；
- 前台首页切换考频筛选，确认抽词顺序为 高频 → 中频 → 低频；
- 完整走 1 个 high 词（含拼写题）、1 个 mid 词（含语境/变形题）、1 个 low 词（只出选择题），确认题型与档位相符。

---

## 四、常见问题排错

| 现象 | 原因 / 处理 |
|---|---|
| `split` 报"未找到任何可解析的词条" | 输入既不是标准 JSON，也不是逐行对象字面量。确认文件是「后台导出的 JSON」或 `assets/vocab_fixed.txt` 这类格式 |
| `split` 报"字段重复出现: w" | 该行同一字段写了两次（后台导入也会报错）。修掉源文件该行后重跑 |
| `validate` 报 `tier "x9" 无法识别` | AI 输出了非法层级。合法值：`high`/`mid`/`low`（或 `高频`/`中频`/`低频`、`1`/`2`/`3`、`core`/`medium`/`reading` 等别名） |
| `validate` 报"缺少必填字段 t/tier" | 该词漏标层级。补齐后重跑；**这正是防漏标的设计** |
| `validate` 报 `exq 第 N 项 sentence 必须包含挖空槽` | 挖空槽不是 `___`（或被模型写成了 `...`、`（）`、`＿` 全角）。统一成三个半角下划线 |
| `validate` 报 `col 第 N 项缺少非空 cn` | 搭配只给了英文没给中文。补 `cn` |
| `validate` 报 `exq 第 N 项 type="listening" 非法` | 题型只能是 `context`/`transform`/`collocation` |
| `validate` 报"目录内没有可校验的 JSON 文件" | 目录里没有 `*.json`；确认 AI 输出已按 `.json` 存盘 |
| PowerShell 里 `Get-Content` 读出乱码 | Windows PowerShell 5.1 默认按 ANSI 读文件。**用 `Get-Content -Encoding UTF8`**，或直接用 `node`/`read` 工具读 |
| 导入后进度归零 | 误勾了「清空现有单词」。若已发生，只能从 D1 备份恢复 `user_progress` / `study_stats`（本项目无自动备份，请谨慎） |
| 导入后新词排在最后 | 正常：`startOrder` 接在现有最大 order 之后，不影响档位与抽词优先级（优先级由 `tier` 决定） |

---

## 五、字段速查表

| 短键 | 长键（后台兼容） | 类型 | 必填 | 说明 |
|---|---|---|---|---|
| `w` | `word` / `wordText` | string | ✅ | 单词 |
| `p` | `phonetic` | string | — | 音标 |
| `m` | `meaning` / `meaningText` | string | ✅ | 中文释义 |
| `ex` | `example_en` / `exampleEn` | string | — | 英文例句 |
| `exc` | `example_cn` / `exampleCn` | string | — | 中文例句 |
| `t` | `tier` | `'high'\|'mid'\|'low'` | ✅ | 考频层级（缺失/非法即校验失败） |
| `col` | `collocations` | `{en, cn}[]` | — | 搭配，每项 en/cn 均非空 |
| `wf` | `word_forms` / `wordForms` | `{form, label, cn?}[]` | — | 词形，每项 form/label 均非空 |
| `note` | `usage_note` / `usageNote` | string | — | 用法/辨析提示 |
| `exq` | `exercises` | `{type, sentence, answer, ...}[]` | — | 例句挖空题，sentence 须含 `___` |

**层级别名表**（`String(raw).trim().toLowerCase()` 后查表）：

- → `high`：`high` `h` `core` `basic` `1` `高频` `高频核心` `基础` `基础词` `核心` `四会`
- → `mid`：`mid` `medium` `m` `2` `中频` `中频进阶` `进阶`
- → `low`：`low` `l` `reading` `3` `低频` `低频阅读` `阅读` `识义`

---

## 六、命令速查

```powershell
# 用法说明
node scripts/vocab-enrich-tool.mjs
node scripts/vocab-enrich-tool.mjs --help

# 切批
node scripts/vocab-enrich-tool.mjs split <input.txt|json> [--batch 50] [--out ./tmp-batches]

# 校验（可校验单个文件或整个目录）
node scripts/vocab-enrich-tool.mjs validate <fileOrDir> [--merge merged-import.json]

# 退出码：0 = 通过；1 = 校验失败 / 参数错误 / IO 错误
```

---

## 附：相关文件

| 文件 | 说明 |
|---|---|
| `scripts/vocab-enrich-tool.mjs` | 离线批量打标工具链（split / validate） |
| `src/lib/vocab-schema.ts` | `TIER_ALIAS_MAP` / `normalizeTier` / `sanitize*` 等后端同源实现（工具脚本内嵌了同语义副本，保持零依赖独立） |
| `src/lib/tier-engine.ts` | 分层训练路径状态机（题型编排、惩罚规则） |
| `src/app/admin/page.tsx` | 管理后台导入解析器与「清空现有单词」开关 |
| `src/app/api/admin/vocab/route.ts` | 批量导入 API（`ON CONFLICT DO UPDATE` 幂等保数据） |
| `assets/vocab_fixed.txt` | 548 词历史词表（宽容解析兼容样本） |
| `docs/PLAN-VOCAB-TIERING.md` | 三档分级总契约（模块 7 为本指南的来源） |
