#!/usr/bin/env node
// ===========================================================================
// handbook-import-gen.mjs — 手册离线主库（原始事实表）→ Voca-Coze 导入 JSON 生成器
//
// 用法:
//   node scripts/handbook-import-gen.mjs <batch-a.json> <batch-b.json> ...
//        [--out tmp-handbook/import-stage1.json] [--phonics tmp-handbook/phonics.json]
//
// 职责（docs/HANDBOOK-2027-INTEGRATION-PLAN.md）:
//   1. 按批次顺序合并 + 跨页拼接（continues_from_prev / continues_to_next）
//   2. §2.2 确定性三档分级（V1 默认公式；星号占比 >55% 自动切校准公式 B）
//   3. §1.2 坑2 col 清洗（去 sb./sth./= 模板，只留干净可拼写短语，≤3 条）
//   4. §3.2 字段映射 → 导入短键形状 {w,p,m,ex,exc,t,col,wf,note,exq,route}
//   5. §2.3 高频内部排序（tier ASC → stars DESC → has_tip DESC → entry_no ASC）
//   6. 四路落位 route：路1 灰底教材标签→年级分类 / 路2 补录 / 路3 词组 / 路4 文化专名
//   7. 统计报告：三档占比、星号占比、校准模式、high 无 col 清单、uncertain_fields
// ===========================================================================
import fs from 'node:fs';
import path from 'node:path';

const TIER_ORDER = { high: 0, mid: 1, low: 2 };
// 灰底教材标签 → 线上 semester_id（阶段 0 裁决：G6 唯一目标 = id 14 六年级新教材）
const GRADE_SID = {
  'G6': 14, 'G6上': 14, 'G6下': 14,
  'G7': 7, 'G7上': 7, 'G7下': 7,
  'G8': 8, 'G8上': 8, 'G8下': 9,
  'G9': 11, 'G9上': 10, 'G9下': 11,
};

function fail(msg) { console.error(`[handbook-import-gen] ${msg}`); process.exit(1); }

function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      if (eq !== -1) { flags[a.slice(2, eq)] = a.slice(eq + 1); continue; }
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('--')) { flags[key] = next; i++; }
      else flags[key] = true;
    } else positional.push(a);
  }
  return { positional, flags };
}

// ---------- 1. 合并 + 跨页拼接 ----------
function stitchInto(acc, b) {
  // b 是 acc 末条的延续：字段并回末条
  const a = acc[acc.length - 1];
  const dedupe = (arr, keyFn) => {
    const seen = new Set();
    return arr.filter((x) => {
      const k = keyFn(x);
      if (!k || seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  };
  a.pos_meanings = [a.pos_meanings, b.pos_meanings].filter(Boolean).join('; ');
  a.examples = dedupe([...(a.examples || []), ...(b.examples || [])], (x) => String(x && x.en || ''));
  a.forms_raw = [...(a.forms_raw || []), ...(b.forms_raw || [])];
  a.phrases_raw = dedupe([...(a.phrases_raw || []), ...(b.phrases_raw || [])], (x) => String(x && x.en || ''));
  a.synonyms = dedupe([...(a.synonyms || []), ...(b.synonyms || [])], (x) => String(x));
  a.antonyms = dedupe([...(a.antonyms || []), ...(b.antonyms || [])], (x) => String(x));
  a.tip_text = [a.tip_text, b.tip_text].filter(Boolean).join(' ');
  a.has_tip = a.has_tip || b.has_tip;
  a.proverbs = dedupe([...(a.proverbs || []), ...(b.proverbs || [])], (x) => String(x && x.en || ''));
  a.grammar_hint = [a.grammar_hint, b.grammar_hint].filter(Boolean).join('; ') || a.grammar_hint;
  a.uncertain_fields = [...new Set([...(a.uncertain_fields || []), ...(b.uncertain_fields || [])])];
  a.continues_from_prev = false;
  if (b.continues_to_next) a.continues_to_next = true;
  return a;
}

function mergeBatches(files) {
  const out = [];
  for (const f of files) {
    const raw = JSON.parse(fs.readFileSync(f, 'utf8').replace(/^﻿/, ''));
    if (!Array.isArray(raw)) fail(`${f} 不是 JSON 数组`);
    for (const e of raw) {
      const last = out[out.length - 1];
      const sameWord = last
        && String(e.word || '').trim().toLowerCase() === String(last.word || '').trim().toLowerCase();
      // 同词才并回；词头不同的"延续"是误标（如把下一词头标成延续），按新词头入列
      if (e.continues_from_prev && out.length > 0 && sameWord) stitchInto(out, e);
      else out.push({ ...e });
    }
  }
  return out;
}

// 手册合并词头（*although /ɔːlˈðəʊ/ / though /ðəʊ/、anybody/anyone）：
// master 保留合并事实，导入投影拆成两条独立词，音标按 / …/ / …/ 配对拆分
function expandSlashHeads(entries) {
  const out = [];
  for (const e of entries) {
    const parts = String(e.word || '').split('/').map((s) => s.trim()).filter(Boolean);
    const phPairs = String(e.phonetic || '').match(/\/[^/]*\//g) || [];
    if (parts.length === 2 && phPairs.length === 2 && parts.every((p) => /^[A-Za-z]+$/.test(p))) {
      out.push({ ...e, word: parts[0], phonetic: phPairs[0] });
      out.push({ ...e, word: parts[1], phonetic: phPairs[1] });
    } else {
      out.push({ ...e });
    }
  }
  return out;
}

// 例句选择：优先含目标词的例句（避免谚语/续条例句顶掉真例句），否则取第一条
function pickExample(e) {
  const list = (e.examples || []).filter((x) => x && x.en);
  const w = String(e.word || '').toLowerCase();
  return list.find((x) => x.en.toLowerCase().includes(w)) || list[0] || null;
}

// ---------- 2. §2.2 三档分级 ----------
const POS_RE = /(?:^|[\s;；&/])(n|v|vt|vi|adj|adv|prep|conj|pron|num|art|int|abbr|aux)\./gi;
function countPos(s) {
  const hits = new Set();
  for (const m of String(s || '').matchAll(POS_RE)) {
    const t = m[1].toLowerCase();
    hits.add(t === 'vt' || t === 'vi' ? 'v' : t);
  }
  return hits.size;
}

// 附录一～四核心基础词表（阶段 4 补全；V1 先留月份/星期/代词/数词主干）
const APPENDIX_CORE = new Set([
  'monday','tuesday','wednesday','thursday','friday','saturday','sunday',
  'january','february','march','april','may','june','july','august','september','october','november','december',
  'i','you','he','she','it','we','they','me','him','her','us','them','my','his','its','our','their',
  'one','two','three','four','five','six','seven','eight','nine','ten',
  'first','second','third','fourth','fifth',
]);

function tierOf(e, modeB) {
  if (e.tier_locked && e.manual_tier) return e.manual_tier;
  const u1 = e.source_unit === 'unit1_words';
  const multiPos = countPos(e.pos_meanings) >= 2;
  const hasHint = Boolean(e.grammar_hint && String(e.grammar_hint).trim());
  const hasExtra = (e.forms_raw || []).length > 0 || (e.phrases_raw || []).length > 0
    || (e.synonyms || []).length > 0 || (e.antonyms || []).length > 0 || multiPos || hasHint;
  if (u1) {
    if (modeB) {
      const highB = e.stars >= 2 || e.has_tip || (e.stars === 1 && ((e.phrases_raw || []).length > 0 || e.is_l3));
      if (highB) return 'high';
      if (e.stars === 1) return 'mid';
    } else {
      if (e.stars >= 1 || e.has_tip || APPENDIX_CORE.has(e.word.toLowerCase())) return 'high';
    }
    return hasExtra ? 'mid' : 'low';
  }
  if (e.source_unit === 'unit2_words' || e.source_unit === 'unit3_words') return 'mid';
  // 第四单元：实词（动/形/副或兼类）归 mid；纯名词中仅生僻具象名词留 low
  const pos = posTags(e.pos_meanings);
  if (pos.some((p) => p !== 'n.') || !pos.length) return 'mid';
  return CONCRETE_LOW.has(e.word.toLowerCase().replace(/ /g, '_')) ? 'low' : 'mid';
}

const posTagRe = /\b(n|v|adj|adv|prep|pron|conj|num|int|art|aux|modal|vt|vi)\./g;
function posTags(pm) {
  const s = Array.isArray(pm) ? pm.map((x) => (typeof x === 'string' ? x : `${x.pos || ''} ${x.meaning || ''}`)).join(' | ') : String(pm || '');
  return [...new Set((s.toLowerCase().match(posTagRe) || []))];
}
// 第四单元保留 low 的生僻具象名词（人工核定）
const CONCRETE_LOW = new Set(('ankle blog calf calligraphy goalkeeper goat grain soy sauce bulb changer cloth coal container escalator heatwave herb nightingale noticeboard nut peacock penicillin runway spring roll storyteller swan symphony hairdresser spider sticker tailor waterfall woods branch chorus jasmine leaflet nest palm treetop trumpet trunk dishwasher elevator handprint headset heater litre magician mud roll tube typhoon pottery sculptor fishnet cheerleader bluetooth solar cell solar panel touch screen dj ict it vip footprint gear printer webcam fingerprint firework homework'.split(' ')));

// ---------- 3. col 清洗（§1.2 坑2） ----------
function cleanPhrase(s) {
  let t = String(s || '').trim();
  if (!t) return null;
  t = t.replace(/^sb\.\s*/i, '');
  if (t.includes('=')) t = t.split('=')[0];
  t = t.replace(/\s+(to\s+)?doing\s+sth\.?$/i, (m, g) => (g ? ' to' : ''));
  t = t.replace(/\s+to\s+do\s+sth\.?$/i, ' to');
  t = t.replace(/\s+(sth|sb)\.?$/i, '');
  t = t.replace(/\s+/g, ' ').trim();
  if (!t) return null;
  if (!/^[A-Za-z][A-Za-z\s'’-]*$/.test(t)) return null; // 含点号/模板符号残留即弃
  return t;
}

function buildCol(e) {
  const seen = new Set();
  const out = [];
  for (const p of e.phrases_raw || []) {
    const c = cleanPhrase(p.en);
    if (c && !seen.has(c.toLowerCase())) { seen.add(c.toLowerCase()); out.push({ en: c, cn: p.cn || '' }); }
    if (out.length >= 3) break;
  }
  return out;
}

// ---------- 4. wf 合并（grammar_hint + 词形拓展） ----------
// 2026-12-29：解析逻辑移到 handbook-wf.mjs（旧版按首个空格切分，会把音标/括号切进词形）
import { buildWf, buildNote } from './handbook-wf.mjs';

// ---------- 6. 四路落位 ----------
function routeOf(e) {
  const tu = String(e.textbook_unit || '').trim();
  if (tu) {
    const m = tu.match(/^G\d(上|下)?/);
    if (m) {
      const key = `G${tu[1]}${m[1] || ''}`;
      const sid = GRADE_SID[key] ?? GRADE_SID[`G${tu[1]}`];
      if (sid) return { kind: 'grade', sid, unit: tu };
    }
  }
  if (e.source_unit === 'unit1_phrases') return { kind: 'collocations', sid: 13 };
  if (e.source_unit === 'culture_names') return { kind: 'culture', sid: null, name: '文化与专名识读' };
  return { kind: 'bulu', sid: null, name: '2027中考考纲补录' };
}

// ---------- 主流程 ----------
const { positional, flags } = parseArgs(process.argv.slice(2));
if (positional.length === 0) fail('用法: handbook-import-gen.mjs <batch.json> ... [--out FILE] [--phonics FILE]');

const entries = expandSlashHeads(mergeBatches(positional.map((p) => path.resolve(p))));
if (entries.length === 0) fail('合并后没有词条');

// 跨页拼接自检：continues_to_next 的末条必须有后继（批内或下一批首页）
const dangling = entries.filter((e, i) => e.continues_to_next && i === entries.length - 1);

const u1 = entries.filter((e) => e.source_unit === 'unit1_words');
const starred = u1.filter((e) => e.stars >= 1).length;
const starsRatio = u1.length ? starred / u1.length : 0;
const modeB = starsRatio > 0.55;

const phonics = flags.phonics && fs.existsSync(String(flags.phonics))
  ? JSON.parse(fs.readFileSync(String(flags.phonics), 'utf8'))
  : {};

const words = entries.map((e) => {
  const t = tierOf(e, modeB);
  const col = buildCol(e);
  const wf = buildWf(e);
  const w = String(e.word || '').trim();
  const ex = pickExample(e);
  return {
    w,
    p: e.phonetic || phonics[w] || phonics[w.toLowerCase()] || '',
    m: e.pos_meanings || '',
    ex: ex ? ex.en || '' : '',
    exc: ex ? ex.cn || '' : '',
    t,
    col,
    wf,
    note: buildNote(e),
    exq: [],
    route: routeOf(e),
    _stars: e.stars,
    _has_tip: !!e.has_tip,
    _entry_no: e.entry_no,
    _uncertain: e.uncertain_fields || [],
  };
});

// §2.3 排序
words.sort((a, b) =>
  TIER_ORDER[a.t] - TIER_ORDER[b.t]
  || b._stars - a._stars
  || (b._has_tip ? 1 : 0) - (a._has_tip ? 1 : 0)
  || a._entry_no - b._entry_no
);

// 统计
const tierCount = { high: 0, mid: 0, low: 0 };
for (const w of words) tierCount[w.t]++;
const total = words.length;
const highNoCol = words.filter((w) => w.t === 'high' && w.col.length === 0).map((w) => w.w);
const uncertain = words.filter((w) => w._uncertain.length > 0).map((w) => `${w.w}: ${w._uncertain.join(',')}`);

const outPath = path.resolve(String(flags.out ?? 'tmp-handbook/import-stage1.json'));
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, `${JSON.stringify({ words }, null, 2)}\n`, 'utf8');

// 合并后主库落盘（供 vocab-enrich-tool compare 对账）
if (flags['dump-merged']) {
  const mp = path.resolve(String(flags['dump-merged']));
  fs.mkdirSync(path.dirname(mp), { recursive: true });
  fs.writeFileSync(mp, `${JSON.stringify(entries, null, 2)}\n`, 'utf8');
}

console.log('== handbook-import-gen ==');
console.log(`批次文件  : ${positional.length} 个 → 合并 ${total} 词`);
console.log(`星号占比  : 第一单元 stars>=1 = ${starred}/${u1.length} = ${(starsRatio * 100).toFixed(1)}%`);
console.log(`分级公式  : ${modeB ? 'B（校准：单星降 mid）' : 'A（V1 默认）'}`);
console.log(`三档分布  : high ${tierCount.high} (${((tierCount.high / total) * 100).toFixed(1)}%) / mid ${tierCount.mid} (${((tierCount.mid / total) * 100).toFixed(1)}%) / low ${tierCount.low} (${((tierCount.low / total) * 100).toFixed(1)}%)`);
console.log(`健康区间  : high 35-45% / mid 35-40% / low 20-25% ${tierCount.high / total >= 0.35 && tierCount.high / total <= 0.45 ? '✔' : '⚠ 越界'}`);
console.log(`high 无 col: ${highNoCol.length} ${highNoCol.length ? '→ ' + highNoCol.slice(0, 12).join(', ') : ''}`);
console.log(`uncertain : ${uncertain.length ? uncertain.slice(0, 12).join(' | ') : '无'}`);
console.log(`跨页悬挂  : ${dangling.length ? dangling.map((e) => e.word).join(', ') + '（末批末页仍在延续，需补页）' : '无'}`);
console.log(`输出      : ${outPath}`);
