#!/usr/bin/env node
/**
 * handbook-merge-stage2.mjs — 合并阶段 2 各批 master 为全书主库（straddle 归一 + 连续性核对）
 *
 * 用法:
 *   node scripts/handbook-merge-stage2.mjs [--files a.json,b.json,...] [--out tmp-handbook/master-stage2-full.json]
 *
 * 规则:
 *  - 默认输入 tmp-handbook/master-batch-{e,f,g,h,i}.json（阶段 2 五批；阶段 1 a–d 已入库不参与）
 *  - 同一 entry_no 的多个对象（straddle 头尾/跨页续提）按 page 升序折叠为单对象:
 *      · 数组字段（examples/forms_raw/phrases_raw/synonyms/antonyms/proverbs）按页序拼接
 *      · 字符串字段 base 优先；base 为空/null 时取续页值
 *      · uncertain_fields 取并集；continues_from_prev/continues_to_next 归 false
 *      · page/source_unit 取首页对象
 *  - 同 entry_no + 同 page 的重复对象: 保留内容更长者并 warn
 *  - 连续性: entry_no 在 min..max 间缺号逐一列出；跨文件重复 entry 归入折叠并 warn
 *  - 输出折叠后数组（entry_no 升序）+ 控制台摘要
 */
import fs from 'node:fs';
import path from 'node:path';

const flags = {};
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (a.startsWith('--')) {
    const k = a.slice(2);
    const v = process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[++i] : true;
    flags[k] = v;
  }
}

const letters = String(flags.files ?? 'e,f,g,h,i').split(',').map((s) => s.trim()).filter(Boolean);
const files = letters.map((L) => path.resolve(`tmp-handbook/master-batch-${L}.json`));
const outPath = path.resolve(String(flags.out ?? 'tmp-handbook/master-stage2-full.json'));

const ARRAY_FIELDS = ['examples', 'forms_raw', 'phrases_raw', 'synonyms', 'antonyms', 'proverbs'];

const groups = new Map(); // entry_no -> [{obj, file}]
const perFile = {};
for (const f of files) {
  if (!fs.existsSync(f)) {
    console.error(`missing: ${f}`);
    process.exit(1);
  }
  const arr = JSON.parse(fs.readFileSync(f, 'utf8'));
  perFile[path.basename(f)] = arr.length;
  for (const o of arr) {
    const k = Number(o.entry_no);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push({ obj: o, file: path.basename(f) });
  }
}

const warn = [];
function foldEntry(entries) {
  // 同页重复: 保留更长者
  const byPage = new Map();
  for (const e of entries) {
    const p = Number(e.obj.page ?? 0);
    const prev = byPage.get(p);
    if (!prev) byPage.set(p, e);
    else {
      warn.push(`entry ${entries[0]?.obj?.entry_no} page ${p} 同页重复（${prev.file} vs ${e.file}），保留更长者`);
      byPage.set(p, JSON.stringify(e.obj).length >= JSON.stringify(prev.obj).length ? e : prev);
    }
  }
  const objs = [...byPage.values()].sort((a, b) => Number(a.obj.page ?? 0) - Number(b.obj.page ?? 0));
  const base = { ...objs[0].obj };
  for (const f of ARRAY_FIELDS) base[f] = Array.isArray(base[f]) ? [...base[f]] : [];
  base.uncertain_fields = [...new Set(objs.flatMap((o) => (Array.isArray(o.obj.uncertain_fields) ? o.obj.uncertain_fields : [])))];
  for (let i = 1; i < objs.length; i++) {
    const o = objs[i].obj;
    for (const f of ARRAY_FIELDS) {
      if (Array.isArray(o[f])) base[f] = base[f].concat(o[f]);
    }
    for (const k of Object.keys(o)) {
      if (ARRAY_FIELDS.includes(k)) continue;
      if (k === 'entry_no' || k === 'page' || k === 'source_unit' || k === 'continues_from_prev' || k === 'continues_to_next' || k === 'uncertain_fields') continue;
      const cur = base[k];
      const empty = cur === null || cur === undefined || cur === '' || (Array.isArray(cur) && cur.length === 0);
      if (empty && o[k] !== null && o[k] !== undefined) base[k] = o[k];
    }
  }
  base.continues_from_prev = false;
  base.continues_to_next = false;
  return { base, merged: objs.length > 1, files: objs.map((o) => o.file) };
}

const folded = [];
let straddle = 0;
for (const k of [...groups.keys()].sort((a, b) => a - b)) {
  const r = foldEntry(groups.get(k));
  if (r.merged) straddle++;
  if (new Set(r.files).size > 1) warn.push(`entry ${k} 跨文件重复: ${r.files.join('+')}`);
  folded.push(r.base);
}

const nos = folded.map((w) => w.entry_no);
const min = Math.min(...nos);
const max = Math.max(...nos);
const gaps = [];
for (let n = min; n <= max; n++) if (!nos.includes(n)) gaps.push(n);

fs.writeFileSync(outPath, `${JSON.stringify(folded, null, 2)}\n`, 'utf8');
console.log('== handbook-merge-stage2 ==');
for (const [k, v] of Object.entries(perFile)) console.log(`  ${k}: ${v} 对象`);
console.log(`折叠后词数  : ${folded.length} (entry ${min}–${max})`);
console.log(`straddle 归一: ${straddle} 词`);
console.log(`缺号        : ${gaps.length ? gaps.join(',') : '无'}`);
if (warn.length) console.log(`warn (${warn.length}):\n  ` + warn.slice(0, 20).join('\n  '));
console.log(`输出        : ${outPath}`);