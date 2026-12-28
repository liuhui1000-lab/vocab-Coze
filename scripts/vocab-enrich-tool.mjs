#!/usr/bin/env node
/**
 * vocab-enrich-tool.mjs
 * ---------------------------------------------------------------------------
 * 中考词汇「考频三档 + 深度运用元数据」离线批量打标工具链
 *
 * 纯 Node ESM 脚本，零第三方依赖（只用 node:fs / node:path / node:vm / node:process）。
 * 不参与 Next.js 打包（放在 scripts/ 下），本机 Windows 无 bash/pnpm 亦可直接用 node 运行。
 *
 * 子命令：
 *   1) split    把后台导出的 JSON 或历史 .txt 词表切成若干小批次，便于贴给大模型批量打标。
 *   2) validate 逐条强校验 AI 打标结果（必填字段 / 考频层级 / 搭配 / 词形 / 例句挖空题），
 *               统计三档占比、检测重词；通过后可输出可直接粘贴到管理后台的标准 JSON。
 *   3) compare  五级归一化阶梯对账：后台导出词库 JSON × 离线手册 master JSON，
 *               输出四桶结果（已存在匹配 / 假缺失已归一 / 真新增 / 人工复核清单），
 *               见 docs/HANDBOOK-2027-INTEGRATION-PLAN.md §3.3。
 *
 * 语义与后台保持一致：
 *   - TIER_ALIAS_MAP 别名表与 src/lib/vocab-schema.ts 同源（脚本内嵌副本，保持独立零依赖）。
 *   - 历史 .txt 的「重复字段校验」与 src/app/admin/page.tsx 的逐行导入解析器同规则。
 *   - 导入字段别名与 normalizeImportWord() 同规则（w/word、m/meaning、t/tier、col/collocations ...）。
 *
 * 用法：
 *   node scripts/vocab-enrich-tool.mjs split <input.txt|json> [--batch 50] [--out ./tmp-batches]
 *   node scripts/vocab-enrich-tool.mjs validate <fileOrDir> [--merge merged-import.json]
 *   node scripts/vocab-enrich-tool.mjs compare <library.json> <master.json> [--out report.json] [--max-dist 1]
 *   node scripts/vocab-enrich-tool.mjs --help
 *
 * 退出码：0 = 成功；1 = 校验失败 / 参数或 IO 错误。
 */

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import process from 'node:process';

// ===========================================================================
// 常量（与 src/lib/vocab-schema.ts 保持同语义的内嵌副本）
// ===========================================================================

/** 考频层级别名表：String(raw).trim().toLowerCase() 后查表 */
const TIER_ALIAS_MAP = {
  high: 'high', h: 'high', core: 'high', basic: 'high', '1': 'high',
  '高频': 'high', '高频核心': 'high', '基础': 'high', '基础词': 'high', '核心': 'high', '四会': 'high',
  mid: 'mid', medium: 'mid', m: 'mid', '2': 'mid',
  '中频': 'mid', '中频进阶': 'mid', '进阶': 'mid',
  low: 'low', l: 'low', reading: 'low', '3': 'low',
  '低频': 'low', '低频阅读': 'low', '阅读': 'low', '识义': 'low',
};

/** 层级展示名（与 TIER_CONFIG.label 一致） */
const TIER_LABELS = { high: '高频核心', mid: '中频进阶', low: '低频阅读' };

/** 题目类型白名单（与 WordExercise.type 一致） */
const EXERCISE_TYPES = new Set(['context', 'transform', 'collocation']);

/** 后台导入解析器接受的字段别名（与 normalizeImportWord 同规则） */
const FIELD_ALIASES = {
  w: ['w', 'word', 'wordText'],
  p: ['p', 'phonetic', 'phoneticText'],
  m: ['m', 'meaning', 'meaningText'],
  ex: ['ex', 'example_en', 'exampleEn', 'example'],
  exc: ['exc', 'example_cn', 'example_cn', 'exampleCn', 'exampleCnText'],
  t: ['t', 'tier'],
  col: ['col', 'collocations'],
  wf: ['wf', 'word_forms', 'wordForms'],
  note: ['note', 'usage_note', 'usageNote'],
  exq: ['exq', 'exercises'],
};

/** 规范输出键顺序 */
const CANONICAL_KEY_ORDER = ['w', 'p', 'm', 'ex', 'exc', 't', 'col', 'wf', 'note', 'exq'];

/**
 * 重复字段校验字段集：基础 5 个字段与后台 src/app/admin/page.tsx 完全一致，
 * 另外把打标扩展字段（t/col/wf/note/exq）一并纳入（重复键在 JS 对象字面量里会被静默覆盖）。
 */
const DUP_CHECK_FIELDS = ['w', 'p', 'm', 'ex', 'exc', 't', 'col', 'wf', 'note', 'exq'];

/** 受控正则键加引号规范化时允许加引号的键名白名单 */
const QUOTABLE_KEYS = new Set([
  ...Object.values(FIELD_ALIASES).flat(),
  'en', 'cn', 'form', 'label', 'type', 'sentence', 'answer',
  'prompt', 'distractors', 'explanation',
]);

// ===========================================================================
// 通用工具
// ===========================================================================

/** 极简命令行参数解析：支持 `--key value` 与 `--key=value` */
function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const eq = arg.indexOf('=');
      if (eq !== -1) {
        flags[arg.slice(2, eq)] = arg.slice(eq + 1);
        continue;
      }
      const key = arg.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('--')) {
        flags[key] = next;
        i++;
      } else {
        flags[key] = true;
      }
    } else {
      positional.push(arg);
    }
  }
  return { positional, flags };
}

function isPlainObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/** 取第一个「有定义且非空」的别名值 */
function pickDefined(obj, aliases) {
  for (const key of aliases) {
    const value = obj?.[key];
    if (value === undefined || value === null) continue;
    if (typeof value === 'string' && value.trim() === '') continue;
    return value;
  }
  return undefined;
}

/** 取别名值的字符串形式（不做非空过滤，用于判断「缺失」与「空串」的区别） */
function pickRaw(obj, aliases) {
  for (const key of aliases) {
    if (obj && Object.prototype.hasOwnProperty.call(obj, key)) return obj[key];
  }
  return undefined;
}

function toTrimmedString(value) {
  if (value === undefined || value === null) return '';
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return '';
}

/** 考频层级严格解析：命中别名表返回 high/mid/low，否则 null（与 parseTierStrict 同语义） */
function parseTierStrict(raw) {
  if (raw === null || raw === undefined) return null;
  const key = String(raw).trim().toLowerCase();
  if (!Object.prototype.hasOwnProperty.call(TIER_ALIAS_MAP, key)) return null;
  return TIER_ALIAS_MAP[key];
}

/** 把数组 / JSON 字符串统一成数组；解析失败返回 null（供校验区分「非法结构」） */
function coerceArray(raw) {
  if (Array.isArray(raw)) return raw;
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }
  return null;
}

/** 规范化词条：统一到 w/p/m/ex/exc/t/col/wf/note/exq 短键，保留未识别的额外字段 */
function canonicalizeEntry(raw) {
  const out = {};
  const consumed = new Set();
  for (const key of CANONICAL_KEY_ORDER) {
    const value = pickRaw(raw, FIELD_ALIASES[key]);
    if (value !== undefined) {
      out[key] = value;
      for (const alias of FIELD_ALIASES[key]) consumed.add(alias);
    }
  }
  for (const [key, value] of Object.entries(raw)) {
    if (consumed.has(key) || Object.prototype.hasOwnProperty.call(out, key)) continue;
    out[key] = value;
  }
  return out;
}

// ===========================================================================
// 宽容解析：历史 .txt（无引号键的 JS 对象字面量）
// ===========================================================================

/** 检测同一行内某个字段是否重复出现（与后台规则一致） */
function findDuplicateFields(line) {
  const duplicates = [];
  for (const field of DUP_CHECK_FIELDS) {
    const matches = line.match(new RegExp(`\\b${field}\\s*:`, 'g'));
    if (matches && matches.length > 1) duplicates.push(field);
  }
  return duplicates;
}

/** 受控正则键加引号规范化：把白名单内的裸键变成 "key" */
function quoteBareKeys(line) {
  return line.replace(/(^|[{,]\s*)([A-Za-z_][A-Za-z0-9_]*)\s*:/g, (whole, prefix, key) => {
    if (!QUOTABLE_KEYS.has(key)) return whole;
    return `${prefix}"${key}":`;
  });
}

/**
 * 解析单行对象字面量：
 *   1) vm.runInNewContext('(' + cleanLine + ')', Object.create(null), { timeout: 50 })
 *   2) 失败则回落到「受控正则键加引号 + JSON.parse」
 * 返回 { ok: true, value } 或 { ok: false, error }
 */
function parseObjectLine(cleanLine) {
  try {
    const value = vm.runInNewContext('(' + cleanLine + ')', Object.create(null), { timeout: 50 });
    if (isPlainObject(value)) return { ok: true, value };
    return { ok: false, error: '解析结果不是对象字面量' };
  } catch (vmError) {
    try {
      const value = JSON.parse(quoteBareKeys(cleanLine));
      if (isPlainObject(value)) return { ok: true, value };
      return { ok: false, error: '规范化后解析结果不是对象字面量' };
    } catch (jsonError) {
      return { ok: false, error: `${vmError.message} | ${jsonError.message}` };
    }
  }
}

/**
 * 宽容解析整份词表文本：
 *   1) 先尝试标准 JSON.parse（支持数组与 { words: [...] }）
 *   2) 失败则逐行解析历史 .txt
 * 返回 { entries, source, errors }
 */
function parseVocabSource(rawText, fileLabel) {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return { entries: [], source: 'empty', errors: [{ line: 0, message: '输入文件为空' }] };
  }

  // 1) 标准 JSON
  try {
    const parsed = JSON.parse(trimmed);
    const list = Array.isArray(parsed) ? parsed : (isPlainObject(parsed) && Array.isArray(parsed.words) ? parsed.words : null);
    if (list) return { entries: list.map(canonicalizeEntry), source: 'json', errors: [] };
  } catch {
    // 继续走宽容解析
  }

  // 2) 历史 .txt 逐行解析
  const lines = rawText.split(/\r?\n/);
  const entries = [];
  const errors = [];

  lines.forEach((rawLine, index) => {
    const lineNum = index + 1;
    const line = rawLine.trim();
    if (!line) return;
    if (line === '[' || line === ']') return;
    if (!line.startsWith('{')) return;

    const duplicates = findDuplicateFields(line);
    if (duplicates.length > 0) {
      errors.push({ line: lineNum, message: `字段重复出现: ${duplicates.join(', ')}` });
      return;
    }

    const cleanLine = line.replace(/,\s*$/, '');
    const result = parseObjectLine(cleanLine);
    if (!result.ok) {
      errors.push({ line: lineNum, message: `解析失败: ${result.error}` });
      return;
    }
    entries.push(canonicalizeEntry(result.value));
  });

  if (entries.length === 0 && errors.length === 0) {
    errors.push({ line: 0, message: `${fileLabel}: 未找到任何可解析的词条（既不是标准 JSON，也不是逐行对象字面量）` });
  }
  return { entries, source: 'loose', errors };
}

// ===========================================================================
// 子命令：split
// ===========================================================================

function cmdSplit(positional, flags) {
  const input = positional[0];
  if (!input) {
    fail('split 缺少输入文件参数。用法: node scripts/vocab-enrich-tool.mjs split <input.txt|json> [--batch 50] [--out ./tmp-batches]');
  }

  const batchSizeRaw = flags.batch ?? flags.b ?? '50';
  const batchSize = Number.parseInt(String(batchSizeRaw), 10);
  if (!Number.isFinite(batchSize) || batchSize <= 0) {
    fail(`--batch 非法: ${batchSizeRaw}（应为正整数）`);
  }

  const outDir = path.resolve(String(flags.out ?? flags.o ?? './tmp-batches'));
  const inputPath = path.resolve(input);

  if (!fs.existsSync(inputPath)) fail(`输入文件不存在: ${inputPath}`);
  if (!fs.statSync(inputPath).isFile()) fail(`输入路径不是文件: ${inputPath}`);

  const rawText = fs.readFileSync(inputPath, 'utf8');
  const { entries, source, errors } = parseVocabSource(rawText, input);

  console.log('== vocab-enrich-tool split ==');
  console.log(`输入      : ${inputPath}`);
  console.log(`解析方式  : ${source === 'json' ? '标准 JSON' : '宽容逐行解析（历史 .txt 格式）'}`);
  console.log(`解析词数  : ${entries.length}`);
  console.log(`每批词数  : ${batchSize}`);
  if (errors.length > 0) {
    console.log(`解析错误  : ${errors.length}（前 5 条）`);
    for (const err of errors.slice(0, 5)) {
      console.log(`  - 第 ${err.line} 行: ${err.message}`);
    }
  }

  if (entries.length === 0) {
    fail('没有可切分的词条');
  }

  fs.mkdirSync(outDir, { recursive: true });

  const total = entries.length;
  const batchCount = Math.ceil(total / batchSize);
  const written = [];

  for (let i = 0; i < batchCount; i++) {
    const slice = entries.slice(i * batchSize, (i + 1) * batchSize);
    const name = `batch-${String(i + 1).padStart(2, '0')}.json`;
    const filePath = path.join(outDir, name);
    fs.writeFileSync(filePath, `${JSON.stringify(slice, null, 2)}\n`, 'utf8');
    written.push({ name, count: slice.length });
  }

  console.log(`输出目录  : ${outDir}`);
  console.log(`批次数    : ${written.length}`);
  for (const item of written) {
    console.log(`  - ${item.name}: ${item.count} 词`);
  }
  const sum = written.reduce((acc, item) => acc + item.count, 0);
  console.log(`词数核对  : 各批合计 ${sum} / 源文件 ${total} ${sum === total ? '✔ 一致' : '✘ 不一致'}`);

  if (errors.length > 0) {
    fail(`有 ${errors.length} 行解析失败，未产出完整批次（详见上方错误列表）`);
  }
  return 0;
}

// ===========================================================================
// 子命令：validate
// ===========================================================================

/** 读取待校验的数据文件/目录，返回 { entries, sources } */
function loadValidateTargets(target, mergeOutputPath) {
  const abs = path.resolve(target);
  if (!fs.existsSync(abs)) fail(`路径不存在: ${abs}`);

  const entries = [];
  const sources = [];

  const addFile = (filePath) => {
    if (mergeOutputPath && path.resolve(filePath) === path.resolve(mergeOutputPath)) return;
    const rawText = fs.readFileSync(filePath, 'utf8');
    const trimmed = rawText.trim();
    if (!trimmed) return;
    let list = null;
    try {
      const parsed = JSON.parse(trimmed);
      list = Array.isArray(parsed) ? parsed : (isPlainObject(parsed) && Array.isArray(parsed.words) ? parsed.words : null);
    } catch {
      list = null;
    }
    if (!list) {
      const loose = parseVocabSource(rawText, filePath);
      list = loose.entries;
    }
    if (list.length > 0) {
      entries.push(...list.map(canonicalizeEntry));
      sources.push({ file: filePath, count: list.length });
    }
  };

  if (fs.statSync(abs).isDirectory()) {
    const files = fs.readdirSync(abs)
      .filter((name) => name.toLowerCase().endsWith('.json'))
      .sort();
    for (const name of files) addFile(path.join(abs, name));
    if (sources.length === 0) fail(`目录内没有可校验的 JSON 文件: ${abs}`);
  } else {
    addFile(abs);
    if (sources.length === 0) fail(`文件内没有可校验的词条: ${abs}`);
  }

  return { entries, sources };
}

/** 校验单条词条，返回问题列表 */
function validateEntry(entry, index, wordLabel) {
  const problems = [];
  const where = `第 ${index + 1} 条${wordLabel ? ` (${wordLabel})` : ''}`;

  const word = toTrimmedString(pickRaw(entry, FIELD_ALIASES.w));
  const meaning = toTrimmedString(pickRaw(entry, FIELD_ALIASES.m));
  if (!word) problems.push(`${where}: 缺少必填字段 w/word（单词）`);
  if (!meaning) problems.push(`${where}: 缺少必填字段 m/meaning（释义）`);

  // 考频层级：必须存在且能被别名表识别
  const tierRaw = pickRaw(entry, FIELD_ALIASES.t);
  if (tierRaw === undefined || tierRaw === null || String(tierRaw).trim() === '') {
    problems.push(`${where}: 缺少必填字段 t/tier（考频层级 high/mid/low），防止漏标`);
  } else if (parseTierStrict(tierRaw) === null) {
    problems.push(`${where}: tier "${String(tierRaw).trim()}" 无法识别（允许 high/mid/low 及其别名，如 高频/中频/低频/1/2/3）`);
  }

  // 搭配 collocations
  const colRaw = pickRaw(entry, FIELD_ALIASES.col);
  if (colRaw !== undefined && colRaw !== null && !(typeof colRaw === 'string' && colRaw.trim() === '')) {
    const colArr = coerceArray(colRaw);
    if (colArr === null) {
      problems.push(`${where}: col/collocations 必须是数组或 JSON 数组字符串`);
    } else {
      colArr.forEach((item, i) => {
        if (!isPlainObject(item)) {
          problems.push(`${where}: col 第 ${i + 1} 项不是对象`);
          return;
        }
        const en = toTrimmedString(item.en);
        const cn = toTrimmedString(item.cn);
        if (!en) problems.push(`${where}: col 第 ${i + 1} 项缺少非空 en`);
        if (!cn) problems.push(`${where}: col 第 ${i + 1} 项缺少非空 cn`);
      });
    }
  }

  // 词形 word forms
  const wfRaw = pickRaw(entry, FIELD_ALIASES.wf);
  if (wfRaw !== undefined && wfRaw !== null && !(typeof wfRaw === 'string' && wfRaw.trim() === '')) {
    const wfArr = coerceArray(wfRaw);
    if (wfArr === null) {
      problems.push(`${where}: wf/word_forms 必须是数组或 JSON 数组字符串`);
    } else {
      wfArr.forEach((item, i) => {
        if (!isPlainObject(item)) {
          problems.push(`${where}: wf 第 ${i + 1} 项不是对象`);
          return;
        }
        const form = toTrimmedString(item.form);
        const label = toTrimmedString(item.label);
        if (!form) problems.push(`${where}: wf 第 ${i + 1} 项缺少非空 form`);
        if (!label) problems.push(`${where}: wf 第 ${i + 1} 项缺少非空 label`);
      });
    }
  }

  // 例句挖空题 exercises
  const exqRaw = pickRaw(entry, FIELD_ALIASES.exq);
  if (exqRaw !== undefined && exqRaw !== null && !(typeof exqRaw === 'string' && exqRaw.trim() === '')) {
    const exqArr = coerceArray(exqRaw);
    if (exqArr === null) {
      problems.push(`${where}: exq/exercises 必须是数组或 JSON 数组字符串`);
    } else {
      exqArr.forEach((item, i) => {
        if (!isPlainObject(item)) {
          problems.push(`${where}: exq 第 ${i + 1} 项不是对象`);
          return;
        }
        const type = toTrimmedString(item.type);
        const sentence = toTrimmedString(item.sentence);
        const answer = toTrimmedString(item.answer);
        if (!EXERCISE_TYPES.has(type)) {
          problems.push(`${where}: exq 第 ${i + 1} 项 type="${type}" 非法（只能为 context / transform / collocation）`);
        }
        if (!/_{2,}/.test(sentence)) {
          problems.push(`${where}: exq 第 ${i + 1} 项 sentence 必须包含挖空槽（至少两个连续下划线，标准写法 ___）`);
        }
        if (!answer) problems.push(`${where}: exq 第 ${i + 1} 项缺少非空 answer`);
        if (item.distractors !== undefined && item.distractors !== null && !Array.isArray(item.distractors)) {
          problems.push(`${where}: exq 第 ${i + 1} 项 distractors 必须是数组`);
        }
      });
    }
  }

  return problems;
}

/** 把通过校验的词条转换成后台标准导入格式（短键 + 规范化 tier） */
function toStandardImportEntry(entry) {
  const out = {};
  for (const key of CANONICAL_KEY_ORDER) {
    const value = pickRaw(entry, FIELD_ALIASES[key]);
    if (value === undefined) continue;
    if (key === 't') {
      const tier = parseTierStrict(value);
      if (!tier) continue;
      out.t = tier;
      continue;
    }
    if (key === 'col' || key === 'wf' || key === 'exq') {
      const arr = coerceArray(value);
      if (!arr || arr.length === 0) continue;
      if (key === 'col') {
        out.col = arr
          .filter(isPlainObject)
          .map((item) => ({ en: toTrimmedString(item.en), cn: toTrimmedString(item.cn) }))
          .filter((item) => item.en && item.cn);
        if (out.col.length === 0) delete out.col;
      } else if (key === 'wf') {
        out.wf = arr
          .filter(isPlainObject)
          .map((item) => {
            const form = toTrimmedString(item.form);
            const label = toTrimmedString(item.label);
            const cn = toTrimmedString(item.cn);
            return cn ? { form, label, cn } : { form, label };
          })
          .filter((item) => item.form && item.label);
        if (out.wf.length === 0) delete out.wf;
      } else {
        out.exq = arr
          .filter(isPlainObject)
          .map((item) => {
            const ex = {
              type: toTrimmedString(item.type),
              sentence: toTrimmedString(item.sentence),
              answer: toTrimmedString(item.answer),
            };
            const cn = toTrimmedString(item.cn);
            const prompt = toTrimmedString(item.prompt);
            const explanation = toTrimmedString(item.explanation);
            if (cn) ex.cn = cn;
            if (prompt) ex.prompt = prompt;
            if (explanation) ex.explanation = explanation;
            if (Array.isArray(item.distractors)) {
              const distractors = item.distractors.map((d) => toTrimmedString(d)).filter(Boolean);
              if (distractors.length > 0) ex.distractors = distractors;
            }
            return ex;
          })
          .filter((item) => EXERCISE_TYPES.has(item.type) && item.sentence && item.answer && /_{2,}/.test(item.sentence));
        if (out.exq.length === 0) delete out.exq;
      }
      continue;
    }
    if (key === 'note') {
      const note = toTrimmedString(value);
      if (!note) continue;
      out.note = note;
      continue;
    }
    const text = toTrimmedString(value);
    if (!text) continue;
    out[key] = text;
  }
  return out;
}

function cmdValidate(positional, flags) {
  const target = positional[0];
  if (!target) {
    fail('validate 缺少目标参数。用法: node scripts/vocab-enrich-tool.mjs validate <fileOrDir> [--merge merged-import.json]');
  }

  const mergePath = flags.merge ? path.resolve(String(flags.merge)) : null;
  const { entries, sources } = loadValidateTargets(target, mergePath);

  console.log('== vocab-enrich-tool validate ==');
  for (const src of sources) {
    console.log(`数据源    : ${src.file} (${src.count} 词)`);
  }
  console.log(`待校验条目: ${entries.length}`);

  const problems = [];
  const tierCount = { high: 0, mid: 0, low: 0 };
  const untiered = [];
  const wordIndex = new Map(); // 归一化单词 -> 出现次数

  entries.forEach((entry, index) => {
    const word = toTrimmedString(pickRaw(entry, FIELD_ALIASES.w)) || '(未知词)';
    problems.push(...validateEntry(entry, index, word));

    const tierRaw = pickRaw(entry, FIELD_ALIASES.t);
    const tier = parseTierStrict(tierRaw);
    if (tier) tierCount[tier]++;
    else untiered.push(word);

    const key = word.toLowerCase();
    wordIndex.set(key, (wordIndex.get(key) || 0) + 1);
  });

  // 三档统计
  const total = entries.length || 1;
  const pct = (n) => `${((n / total) * 100).toFixed(1)}%`;
  console.log('-- 考频分布 --');
  for (const tier of ['high', 'mid', 'low']) {
    console.log(`  ${TIER_LABELS[tier].padEnd(4, '　')} (${tier.padEnd(4)}) : ${String(tierCount[tier]).padStart(4)} 词  ${pct(tierCount[tier])}`);
  }
  console.log(`  未标注/非法          : ${String(untiered.length).padStart(4)} 词  ${pct(untiered.length)}`);

  // 重词检测
  const duplicates = [...wordIndex.entries()].filter(([, count]) => count > 1).sort((a, b) => b[1] - a[1]);
  console.log(`-- 重词检测 --`);
  console.log(`  重复单词种类: ${duplicates.length}`);
  if (duplicates.length > 0) {
    for (const [word, count] of duplicates.slice(0, 20)) {
      console.log(`  - "${word}" 出现 ${count} 次`);
    }
    if (duplicates.length > 20) console.log(`  ...另有 ${duplicates.length - 20} 个重复词`);
  }

  // 非阻断告警（工具链增强建议 ②）：模板占位符 / high 档扩展全空
  const warnings = [];
  entries.forEach((entry, index) => {
    const word = toTrimmedString(pickRaw(entry, FIELD_ALIASES.w)) || '(未知词)';
    const where = `第 ${index + 1} 条 (${word})`;
    const colArr = coerceArray(pickRaw(entry, FIELD_ALIASES.col));
    if (Array.isArray(colArr)) {
      colArr.forEach((item, i) => {
        const en = toTrimmedString(item?.en);
        if (en && /(sb\.|sth\.|=)/.test(en)) {
          warnings.push(`${where}: col 第 ${i + 1} 项 "${en}" 含模板占位符（sb./sth./=），建议清洗或降 mid 免孤立拼写`);
        }
      });
    }
    const tier = parseTierStrict(pickRaw(entry, FIELD_ALIASES.t));
    const exqArr = coerceArray(pickRaw(entry, FIELD_ALIASES.exq));
    const wfArr = coerceArray(pickRaw(entry, FIELD_ALIASES.wf));
    const hasExq = Array.isArray(exqArr) && exqArr.length > 0;
    const hasCol = Array.isArray(colArr) && colArr.length > 0;
    const hasWf = Array.isArray(wfArr) && wfArr.length > 0;
    if (tier === 'high' && !hasExq && !hasCol && !hasWf) {
      warnings.push(`${where}: t=high 但 exq/col/wf 全空（深度复习降级风险）`);
    }
  });
  console.log(`-- 非阻断告警（不影响退出码）--`);
  console.log(`  告警条数: ${warnings.length}`);
  for (const wmsg of warnings.slice(0, 20)) console.log(`  ⚠ ${wmsg}`);
  if (warnings.length > 20) console.log(`  ...另有 ${warnings.length - 20} 条告警未显示`);

  if (problems.length > 0) {
    console.log(`-- 校验结果：未通过（${problems.length} 个问题）--`);
    for (const problem of problems.slice(0, 50)) console.log(`  ✘ ${problem}`);
    if (problems.length > 50) console.log(`  ...另有 ${problems.length - 50} 个问题未显示`);
    if (mergePath) console.log(`合并输出未生成: ${mergePath}`);
    console.log('提示: tier 允许 high/mid/low 及别名（高频/中频/低频、1/2/3、core/medium/reading 等）。');
    return 1;
  }

  console.log('-- 校验结果：全部通过 ✔ --');

  if (!mergePath) return 0;

  const standard = entries.map(toStandardImportEntry);
  fs.mkdirSync(path.dirname(mergePath), { recursive: true });
  fs.writeFileSync(mergePath, `${JSON.stringify(standard, null, 2)}\n`, 'utf8');

  // 回读自检
  const reread = JSON.parse(fs.readFileSync(mergePath, 'utf8'));
  console.log(`合并输出  : ${mergePath}`);
  console.log(`输出词数  : ${reread.length}（回读校验通过）`);
  console.log('导入方式  : 管理后台「批量导入」粘贴本文件内容，且【不要勾选】“清空现有单词”。');
  return 0;
}

// ===========================================================================
// 子命令：compare — 五级归一化阶梯对账（HANDBOOK-2027-INTEGRATION-PLAN §3.3）
// ===========================================================================

/** ③ 剥离括号注释：(pl. ...) / (AmE ...) / (be) 等括号及其内容 */
function stripParenAnnotations(word) {
  return word.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
}

/** ④ 标点与变体归一：省略号（... / …）统一空格占位、弯引号转直引号；斜杠变体拆成多个候选 */
function punctVariants(word) {
  let s = word.replace(/…/g, '...');
  s = s.replace(/[‘’]/g, "'").replace(/[“”]/g, '"');
  s = s.replace(/\.{3,}/g, ' ');
  s = s.replace(/\s+/g, ' ').trim();
  const parts = s.split('/').map((p) => p.trim()).filter(Boolean);
  return parts.length > 1 ? parts : [s];
}

/** ⑤ 连字符-空格等价变体 */
function hyphenSpaceVariant(word) {
  return word.replace(/-/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Levenshtein 距离；超过 cap 提前返回 cap + 1（只关心 ≤ cap 的命中） */
function editDistance(a, b, cap) {
  if (a === b) return 0;
  const m = a.length;
  const n = b.length;
  if (Math.abs(m - n) > cap) return cap + 1;
  let prev = new Array(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    const cur = new Array(n + 1);
    cur[0] = i;
    let rowMin = cur[0];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(
        prev[j] + 1,
        cur[j - 1] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
      );
      if (cur[j] < rowMin) rowMin = cur[j];
    }
    if (rowMin > cap) return cap + 1;
    prev = cur;
  }
  return prev[n];
}

/** 词库条目的阶梯键索引（①–⑤ 逐级 Map，命中即停） */
function buildLibraryIndex(entries) {
  const idx1 = new Map(); // ① 精确（原样）
  const idx2 = new Map(); // ② lower + trim
  const idx3 = new Map(); // ③ 剥离括号注释后 lower
  const idx4 = new Map(); // ④ 标点/变体归一后（多候选）
  const idx5 = new Map(); // ⑤ 连字符-空格等价后（多候选）
  entries.forEach((entry) => {
    const raw = toTrimmedString(pickRaw(entry, FIELD_ALIASES.w));
    if (!raw) return;
    if (!idx1.has(raw)) idx1.set(raw, entry);
    const l2 = raw.toLowerCase();
    if (!idx2.has(l2)) idx2.set(l2, entry);
    const stripped = stripParenAnnotations(raw);
    const l3 = stripped.toLowerCase();
    if (!idx3.has(l3)) idx3.set(l3, entry);
    for (const v of punctVariants(stripped)) {
      const key = v.toLowerCase();
      if (!idx4.has(key)) idx4.set(key, entry);
      for (const h of [key, hyphenSpaceVariant(key)]) {
        if (!idx5.has(h)) idx5.set(h, entry);
      }
    }
  });
  return { idx1, idx2, idx3, idx4, idx5 };
}

/** 手册词条按阶梯匹配词库索引：返回 { bucket, level, libraryWord, via } */
function matchMasterEntry(masterRawWord, index, cap) {
  const raw = masterRawWord.trim();
  const hit1 = index.idx1.get(raw);
  if (hit1) return { bucket: 'matched', level: 1, libraryWord: hit1, via: 'exact' };

  const l2 = raw.toLowerCase();
  const hit2 = index.idx2.get(l2);
  if (hit2) return { bucket: 'normalized', level: 2, libraryWord: hit2, via: 'lower+trim' };

  const stripped = stripParenAnnotations(raw);
  const l3 = stripped.toLowerCase();
  const hit3 = index.idx3.get(l3);
  if (hit3) return { bucket: 'normalized', level: 3, libraryWord: hit3, via: 'strip-paren' };

  const puncts = punctVariants(stripped).map((v) => v.toLowerCase());
  for (const v of puncts) {
    const hit4 = index.idx4.get(v);
    if (hit4) return { bucket: 'normalized', level: 4, libraryWord: hit4, via: 'punct-variant' };
  }

  // ⑤ 连字符-空格等价 + 编辑距离兜底 → 人工复核清单
  for (const v of puncts) {
    const hit5 = index.idx5.get(v) || index.idx5.get(hyphenSpaceVariant(v));
    if (hit5) return { bucket: 'review', level: 5, libraryWord: hit5, via: 'hyphen-space' };
  }
  const base = puncts[0] ?? '';
  for (const [libWord, entry] of index.idx5) {
    const d = editDistance(base, libWord, cap);
    if (d <= cap) return { bucket: 'review', level: 5, libraryWord: entry, via: `edit-distance=${d}` };
  }

  return { bucket: 'new', level: 0, libraryWord: null, via: 'no-hit' };
}

function cmdCompare(positional, flags) {
  const libraryPath = positional[0];
  const masterPath = positional[1];
  if (!libraryPath || !masterPath) {
    fail('compare 缺少输入参数。用法: node scripts/vocab-enrich-tool.mjs compare <library.json> <master.json> [--out report.json] [--max-dist 1]');
  }

  const capRaw = flags['max-dist'] ?? flags.maxDist ?? flags.maxDistance ?? '1';
  const cap = Number.parseInt(String(capRaw), 10);
  if (!Number.isFinite(cap) || cap < 0 || cap > 3) {
    fail(`--max-dist 非法: ${capRaw}（应为 0–3 的整数，默认 1）`);
  }

  const libAbs = path.resolve(libraryPath);
  const masterAbs = path.resolve(masterPath);
  for (const p of [libAbs, masterAbs]) {
    if (!fs.existsSync(p)) fail(`输入文件不存在: ${p}`);
  }

  const libParsed = parseVocabSource(fs.readFileSync(libAbs, 'utf8'), libAbs);
  const masterParsed = parseVocabSource(fs.readFileSync(masterAbs, 'utf8'), masterAbs);
  if (libParsed.entries.length === 0) fail(`词库文件没有可解析的词条: ${libAbs}`);
  if (masterParsed.entries.length === 0) fail(`master 文件没有可解析的词条: ${masterAbs}`);

  const index = buildLibraryIndex(libParsed.entries);

  const buckets = { matched: [], normalized: [], review: [], fresh: [] };
  masterParsed.entries.forEach((entry) => {
    const masterWord = toTrimmedString(pickRaw(entry, FIELD_ALIASES.w));
    if (!masterWord) return;
    const res = matchMasterEntry(masterWord, index, cap);
    const libraryWordRaw = res.libraryWord
      ? toTrimmedString(pickRaw(res.libraryWord, FIELD_ALIASES.w))
      : null;
    if (res.bucket === 'new') {
      buckets.fresh.push(entry);
      return;
    }
    const record = {
      master_w: masterWord,
      library_w: libraryWordRaw, // 回写沿用库内原值（承接 P1-1 不裂条）
      level: res.level,
      via: res.via,
    };
    if (res.bucket === 'matched') buckets.matched.push(record);
    else if (res.bucket === 'normalized') buckets.normalized.push(record);
    else buckets.review.push(record);
  });

  const outPath = path.resolve(String(flags.out ?? flags.o ?? './tmp-handbook/compare-report.json'));
  const report = {
    generated_at: new Date().toISOString(),
    library_file: libAbs,
    master_file: masterAbs,
    max_edit_distance: cap,
    counts: {
      library: libParsed.entries.length,
      master: masterParsed.entries.length,
      matched: buckets.matched.length,
      normalized: buckets.normalized.length,
      review: buckets.review.length,
      fresh: buckets.fresh.length,
    },
    buckets,
  };
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');

  console.log('== vocab-enrich-tool compare ==');
  console.log(`词库文件  : ${libAbs} (${libParsed.entries.length} 词)`);
  console.log(`master    : ${masterAbs} (${masterParsed.entries.length} 词)`);
  console.log(`编辑距离  : ≤ ${cap}`);
  console.log('-- 四桶结果 --');
  console.log(`  已存在匹配  : ${buckets.matched.length}`);
  console.log(`  假缺失已归一: ${buckets.normalized.length}`);
  console.log(`  人工复核清单: ${buckets.review.length}`);
  console.log(`  真新增      : ${buckets.fresh.length}`);
  const sample = (label, list, pick) => {
    if (list.length === 0) return;
    console.log(`  -- ${label}（前 ${Math.min(10, list.length)} 条）--`);
    for (const item of list.slice(0, 10)) console.log(`    ${pick(item)}`);
  };
  sample('已存在匹配', buckets.matched, (r) => `"${r.master_w}" = 库内 "${r.library_w}"`);
  sample('假缺失已归一', buckets.normalized, (r) => `手册 "${r.master_w}" → 库内 "${r.library_w}" (L${r.level} ${r.via})`);
  sample('人工复核', buckets.review, (r) => `手册 "${r.master_w}" ↔ 库内 "${r.library_w}" (${r.via})`);
  sample('真新增', buckets.fresh, (r) => `"${toTrimmedString(pickRaw(r, FIELD_ALIASES.w))}"`);
  console.log(`报告输出  : ${outPath}`);
  return 0;
}

// ===========================================================================
// CLI
// ===========================================================================

function printUsage() {
  console.log(`vocab-enrich-tool — 中考词汇考频三档 + 深度运用元数据离线批量打标工具链

用法：
  node scripts/vocab-enrich-tool.mjs split <input.txt|json> [--batch 50] [--out ./tmp-batches]
  node scripts/vocab-enrich-tool.mjs validate <fileOrDir> [--merge merged-import.json]
  node scripts/vocab-enrich-tool.mjs --help

子命令：
  split     把词表切成批次文件 batch-01.json / batch-02.json ...
            - 先尝试标准 JSON.parse；失败则回落到宽容逐行解析（兼容 assets/vocab_fixed.txt 这类
              无引号键的 JS 对象字面量，用 vm.runInNewContext + 受控正则键加引号兜底）
            - 复用与后台一致的重复字段校验
            选项：
              --batch N    每批词数，默认 50
              --out DIR    输出目录，默认 ./tmp-batches

  validate  逐条强校验 AI 打标结果并统计三档占比、检测重词
            - 必填 w/word、m/meaning
            - t/tier 必须能被别名表识别（high/mid/low 及别名），缺失或非法即报错（防漏标）
            - col 每项须同时含非空 en 与 cn
            - wf 每项须同时含非空 form 与 label
            - exq 每项 type ∈ {context, transform, collocation}，sentence 须含 ___ 挖空槽，answer 非空
            - 非阻断告警：col[].en 含 sb./sth./= 模板占位符；t=high 且 exq/col/wf 全空
            选项：
              --merge FILE  全部通过后输出可直接粘贴到管理后台导入的标准 JSON
                          （导入时不要勾选“清空现有单词”）

  compare   五级归一化阶梯对账（HANDBOOK-2027-INTEGRATION-PLAN §3.3）：
            后台导出词库 JSON × 离线手册 master JSON，命中即停，输出四桶：
            已存在匹配 / 假缺失已归一 / 真新增 / 人工复核清单；
            回写 w 一律沿用库内原值（防 ON CONFLICT 裂条）。
            阶梯：① 精确 → ② lower+trim → ③ 剥离括号注释 →
                  ④ 省略号/斜杠/弯直引号归一 → ⑤ 连字符-空格等价 + 编辑距离兜底。
            选项：
              --out FILE     四桶报告 JSON 输出路径，默认 ./tmp-handbook/compare-report.json
              --max-dist N   编辑距离上限（0–3），默认 1

退出码：0 成功；1 校验失败或参数/IO 错误。`);
}

function fail(message) {
  console.error(`✘ 错误: ${message}`);
  process.exit(1);
}

function main(argv) {
  const { positional, flags } = parseArgs(argv);
  const command = positional[0];

  if (flags.help || flags.h || command === 'help' || (!command && !positional.length)) {
    printUsage();
    return 0;
  }

  switch (command) {
    case 'split':
      return cmdSplit(positional.slice(1), flags);
    case 'validate':
      return cmdValidate(positional.slice(1), flags);
    case 'compare':
      return cmdCompare(positional.slice(1), flags);
    default:
      fail(`未知子命令 "${command}"。可用子命令: split / validate / compare（用 --help 查看完整用法）`);
  }
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (error) {
  console.error(`✘ 未预期错误: ${error?.stack || error}`);
  process.exit(1);
}
