#!/usr/bin/env node
/**
 * handbook-appendix-route.mjs — 阶段 4 附录落位：
 *  k 批（附录五～八 文化与专名）→ 新分类 sid16（全 low，保留专名大小写）；
 *  k2 批（附录一～四 缺失基础词：代词/数词/bleed）→ sid15 补录（manual_tier=high）；
 *  appendix-wf-fixes.json → 存量词 wf 回填 + tier 修正（按快照 sid 分桶，缺词 warn）。
 * 用法: node scripts/handbook-appendix-route.mjs [--snapshot F] [--out-dir D] [--k2-sid N]
 */
import fs from 'node:fs';
import path from 'node:path';

const flags = {};
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (a.startsWith('--')) flags[a.slice(2)] = process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[++i] : true;
}
const snapshotPath = path.resolve(String(flags.snapshot ?? 'snapshots/vocab-snapshot-post-stage2.json'));
const outDir = path.resolve(String(flags.outDir ?? 'tmp-handbook/import-stage4-by-sid'));
const k2Sid = Number(flags.k2Sid ?? 15);
const kSid = Number(flags.kSid ?? 16);

const parseMaybe = (v) => {
  if (v == null) return v;
  if (typeof v !== 'string') return v;
  const s = v.trim();
  if (!s) return v;
  if (s.startsWith('[') || s.startsWith('{')) { try { return JSON.parse(s); } catch { return v; } }
  return v;
};
const asArr = (v) => { const a = parseMaybe(v); return Array.isArray(a) ? a : []; };
const meaning = (e) => {
  const pm = e.pos_meanings;
  if (typeof pm === 'string') return pm.trim();
  return asArr(pm).map((o) => (typeof o === 'string' ? o : (o.meaning ?? o.m ?? ''))).map((s) => String(s).trim()).filter(Boolean).join('；');
};
const wfOf = (e) => asArr(e.forms_raw)
  .map((f) => ({ form: f.form, label: String(f.label ?? '').trim(), cn: f.cn || '' }))
  .filter((f) => f.label);
const exPair = (e) => {
  const exs = asArr(e.examples);
  return {
    ex: exs.map((x) => String(x.en ?? '').trim()).filter(Boolean).join('\n'),
    exc: exs.map((x) => String(x.cn ?? '').trim()).filter(Boolean).join('\n'),
  };
};

const snapArr = (() => { const a = JSON.parse(fs.readFileSync(snapshotPath, 'utf8')); return Array.isArray(a) ? a : a.words || []; })();
const byWord = new Map();
for (const r of snapArr) byWord.set(String(r.w).toLowerCase(), r);

const buckets = new Map();
const add = (sid, row) => { if (!buckets.has(sid)) buckets.set(sid, []); buckets.get(sid).push(row); };
const stripEmpty = (row) => {
  for (const k of ['p', 'ex', 'exc', 'note']) if (!String(row[k] ?? '').trim()) delete row[k];
  for (const k of ['col', 'wf']) if (!Array.isArray(row[k]) || row[k].length === 0) delete row[k];
  return row;
};

// ---------- k 批：附录五～八 → sid16 全 low ----------
const k = JSON.parse(fs.readFileSync('tmp-handbook/master-batch-k.json', 'utf8'));
let kCount = 0;
for (const e of k) {
  const { ex, exc } = exPair(e);
  const row = stripEmpty({ w: e.word, p: e.phonetic, m: meaning(e), ex, exc, t: 'low', note: e.tip_text, wf: wfOf(e), col: asArr(e.phrases_raw) });
  add(kSid, row);
  kCount++;
}

// ---------- k2 批：附录一～四 缺失基础词 → sid15，tier=manual_tier ----------
const k2 = JSON.parse(fs.readFileSync('tmp-handbook/master-batch-k2.json', 'utf8'));
let k2Count = 0;
for (const e of k2) {
  const { ex, exc } = exPair(e);
  const row = stripEmpty({ w: e.word, p: e.phonetic, m: meaning(e), ex, exc, t: e.manual_tier || e.tier_locked && 'high' || 'low', note: e.tip_text, wf: wfOf(e), col: asArr(e.phrases_raw) });
  add(k2Sid, row);
  k2Count++;
}

// ---------- wf-fixes：存量词 wf 回填 + tier 修正 ----------
const fixes = JSON.parse(fs.readFileSync('tmp-handbook/appendix-wf-fixes.json', 'utf8'));
const fixMissing = [];
let fixCount = 0;
for (const f of fixes) {
  const base = byWord.get(String(f.word).toLowerCase());
  if (!base) { fixMissing.push(f.word); continue; }
  const row = { w: base.w, m: String(base.m ?? '').trim(), wf: asArr(f.wf) };
  const tierFix = String(f['tier 修正'] ?? '').trim();
  if (tierFix) row.t = tierFix;
  add(base.sid, row);
  fixCount++;
}

fs.mkdirSync(outDir, { recursive: true });
let total = 0;
for (const [sid, rows] of [...buckets.entries()].sort((a, b) => a[0] - b[0])) {
  const file = path.join(outDir, `import-stage1-sid${sid}.json`);
  fs.writeFileSync(file, `${JSON.stringify({ words: rows }, null, 1)}\n`, 'utf8');
  total += rows.length;
  console.log(`sid ${sid}: ${rows.length} 行`);
}
console.log(`== appendix route: k=${kCount}(sid${kSid}) k2=${k2Count}(sid${k2Sid}) fixes=${fixCount} / 行合计 ${total} → ${outDir}`);
if (fixMissing.length) console.log(`fixes 缺词: ${fixMissing.join(', ')}`);