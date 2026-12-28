#!/usr/bin/env node
/**
 * handbook-phrases-route.mjs — 阶段 3「考纲词组」路由：
 *  1) master-batch-phrases.json（straddle 折叠后 347 唯一词组）→ sid13「固定搭配」新词行；
 *  2) 带 parent_word 的词组 → 母词 col[] 增强（快照旧 col + 新词组，按母词所在 sid 分桶）；
 *  3) sid13 存量模板词治理：col[] 省略号混写（...→…）归一，含 sb./sth./= 的模板项进复核清单。
 * 用法: node scripts/handbook-phrases-route.mjs [--phrases F] [--snapshot F] [--out-dir D]
 * 输出: D/import-stage1-sid{N}.json（{words:[...]}），可直接交 handbook-stage1-import.mjs。
 */
import fs from 'node:fs';
import path from 'node:path';

const flags = {};
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (a.startsWith('--')) flags[a.slice(2)] = process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[++i] : true;
}
const phrasesPath = path.resolve(String(flags.phrases ?? 'tmp-handbook/master-batch-phrases.json'));
const snapshotPath = path.resolve(String(flags.snapshot ?? 'snapshots/vocab-snapshot-post-stage2.json'));
const outDir = path.resolve(String(flags.outDir ?? 'tmp-handbook/import-stage3-by-sid'));

const parseMaybe = (v) => {
  if (v == null) return v;
  if (typeof v !== 'string') return v;
  const s = v.trim();
  if (!s) return v;
  if (s.startsWith('[') || s.startsWith('{')) {
    try { return JSON.parse(s); } catch { return v; }
  }
  return v;
};
const asArr = (v) => { const a = parseMaybe(v); return Array.isArray(a) ? a : []; };
const meaning = (e) => {
  const pm = e.pos_meanings;
  if (typeof pm === 'string') return pm.trim();
  return asArr(pm)
    .map((o) => (typeof o === 'string' ? o : (o.meaning ?? o.m ?? '')))
    .map((s) => String(s).trim()).filter(Boolean).join('；');
};

// ---------- 1. 读词组批，按 entry_no 折叠 straddle ----------
const raw = JSON.parse(fs.readFileSync(phrasesPath, 'utf8'));
const groups = new Map();
for (const e of raw) {
  const k = e.entry_no;
  if (!groups.has(k)) groups.set(k, []);
  groups.get(k).push(e);
}
const entries = [];
for (const [k, list] of groups) {
  if (list.length === 1) { entries.push(list[0]); continue; }
  // head = continues_from_prev !== true；tail 数组字段拼接、字符串 base 优先空取续页
  const head = list.find((o) => o.continues_from_prev !== true) ?? list[0];
  const tail = list.find((o) => o !== head);
  const merged = { ...head };
  for (const key of ['examples', 'forms_raw', 'phrases_raw', 'synonyms', 'antonyms', 'proverbs', 'uncertain_fields']) {
    const a = [...asArr(head[key]), ...asArr(tail?.[key])];
    if (a.length) merged[key] = a;
  }
  for (const key of ['phonetic', 'tip_text', 'textbook_unit']) {
    if (!String(head[key] ?? '').trim() && String(tail?.[key] ?? '').trim()) merged[key] = tail[key];
  }
  entries.push(merged);
}
entries.sort((a, b) => a.entry_no - b.entry_no);

// ---------- 2. 快照索引 ----------
const snapArr = (() => { const a = JSON.parse(fs.readFileSync(snapshotPath, 'utf8')); return Array.isArray(a) ? a : a.words || []; })();
const byWord = new Map();
for (const r of snapArr) byWord.set(String(r.w).toLowerCase(), r);

// ---------- 3. 省略号治理 ----------
const ellipsis = (s) => String(s ?? '').replace(/\.\.\./g, '…');
const needsGov = (col) => asArr(col).some((c) => /\.\.\./.test(String(c.en ?? '')) || /\.\.\./.test(String(c.cn ?? '')));

// ---------- 4. 生成行 ----------
const buckets = new Map(); // sid -> rows[]
const add = (sid, row) => { if (!buckets.has(sid)) buckets.set(sid, []); buckets.get(sid).push(row); };

const phraseRows = [];
const parentLinks = new Map(); // parentWord(lower) -> [{en,cn}]
const review = [];
for (const e of entries) {
  const m = meaning(e);
  const exs = asArr(e.examples);
  const stars = Number(e.stars ?? 0);
  const t = stars >= 2 || e.has_tip ? 'high' : stars === 1 ? 'mid' : 'low';
  const row = { w: e.word, p: String(e.phonetic ?? '').trim(), m, ex: exs.map((x) => String(x.en ?? '').trim()).filter(Boolean).join('\n'), exc: exs.map((x) => String(x.cn ?? '').trim()).filter(Boolean).join('\n'), t };
  const note = String(e.tip_text ?? '').trim();
  if (note) row.note = note;
  phraseRows.push(row);
  const pw = e.parent_word ? String(e.parent_word).toLowerCase() : null;
  if (pw) {
    if (!parentLinks.has(pw)) parentLinks.set(pw, []);
    parentLinks.get(pw).push({ en: e.word, cn: m });
  }
  if (e.continues_to_next || e.continues_from_prev) review.push(`straddle 折叠: ${e.entry_no} ${e.word}`);
}

// 母词 col 增强
const PARENT_ALIAS = { apologize: 'apologise' }; // 英式拼写以库内为准
const parentMissing = [];
for (const [pw, adds] of parentLinks) {
  const base = byWord.get(pw) ?? byWord.get(PARENT_ALIAS[pw] ?? '');
  if (!base) { parentMissing.push(pw); continue; }
  const oldCol = asArr(base.col);
  const seen = new Set(oldCol.map((c) => String(c.en ?? '').toLowerCase()));
  const mergedCol = oldCol.map((c) => ({ en: ellipsis(c.en), cn: ellipsis(c.cn) }));
  for (const a of adds) {
    const key = a.en.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    mergedCol.push({ en: a.en, cn: a.cn });
  }
  const row = { w: base.w, m: String(base.m ?? '').trim(), t: base.t, col: mergedCol };
  for (const k of ['p', 'ex', 'exc']) { const v = String(base[k] ?? '').trim(); if (v) row[k] = v; }
  add(base.sid, row);
}

// sid13 存量治理：省略号归一（重送 col）；模板项进复核清单
let govCount = 0;
for (const r of snapArr) {
  if (r.sid !== 13) continue;
  const col = asArr(r.col);
  for (const c of col) {
    const en = String(c.en ?? '');
    if (/\b(sb\.|sth\.|=)/.test(en)) review.push(`sid13 模板项: ${r.w} → ${en}`);
  }
  if (needsGov(r.col)) {
    govCount++;
    add(13, { w: r.w, col: col.map((c) => ({ en: ellipsis(c.en), cn: ellipsis(c.cn) })) });
  }
}

// sid13 文件 = 词组新词 + 治理/增强行
const sid13Rows = [...phraseRows, ...(buckets.get(13) ?? [])];
buckets.set(13, sid13Rows);

fs.mkdirSync(outDir, { recursive: true });
let total = 0;
for (const [sid, rows] of [...buckets.entries()].sort((a, b) => a[0] - b[0])) {
  const f = path.join(outDir, `import-stage1-sid${sid}.json`);
  fs.writeFileSync(f, `${JSON.stringify({ words: rows }, null, 1)}\n`, 'utf8');
  total += rows.length;
  console.log(`sid ${sid}: ${rows.length} 行`);
}
console.log(`== phrases route: 词组 ${phraseRows.length} / 母词增强 ${parentLinks.size - parentMissing.length} / sid13 治理 ${govCount} / 行合计 ${total} → ${outDir}`);
if (parentMissing.length) console.log(`母词不在快照: ${parentMissing.join(', ')}`);
if (review.length) { console.log(`-- 复核清单 (${review.length}) --`); for (const r of review.slice(0, 40)) console.log(`   ${r}`); }