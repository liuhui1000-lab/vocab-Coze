#!/usr/bin/env node
/**
 * vocab-snapshot.mjs — 从线上 admin API 拉全量词表落快照（与旧 snapshots/vocab-snapshot-*.json 同构）
 * 用法: node scripts/vocab-snapshot.mjs [--out snapshots/vocab-snapshot-YYYYMMDD.json]
 * 键映射: w=word p=phonetic m=meaning ex=example_en exc=example_cn t=tier col=collocations wf=word_forms note=usage_note exq=exercises id=word id sid=semester_id
 *   （2026-12-29 修正：此前误读 r.note / r.example_questions，导致快照丢失全部 usage_note / exercises）
 */
import fs from 'node:fs';
import path from 'node:path';

const flags = {};
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (a.startsWith('--')) flags[a.slice(2)] = process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[++i] : true;
}
const out = path.resolve(String(flags.out ?? 'snapshots/vocab-snapshot-post-stage2.json'));
const base = process.env.VOCA_BASE || 'https://voca.yq-info.com.cn';

const oldPath = 'snapshots/vocab-snapshot-20261228.json';
let sids = [6, 7, 8, 9, 10, 12, 14, 15, 16];
if (fs.existsSync(oldPath)) {
  try {
    const old = JSON.parse(fs.readFileSync(oldPath, 'utf8'));
    const arr = Array.isArray(old) ? old : old.words || [];
    sids = [...new Set([...(arr.map((w) => w.sid).filter((s) => s != null)), ...sids])].sort((a, b) => a - b);
  } catch {}
}
try {
  const res = await fetch(`${base}/api/semesters`);
  const d = await res.json();
  const list = d.semesters || d;
  if (Array.isArray(list)) sids = [...new Set([...sids, ...list.map((s) => s.id)])].sort((a, b) => a - b);
} catch {}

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

const rows = [];
for (const sid of sids) {
  const res = await fetch(`${base}/api/admin/vocab?semesterId=${sid}`);
  const d = await res.json();
  const arr = Array.isArray(d) ? d : d.words || d.rows || d.data || [];
  for (const r of arr) {
    rows.push({
      id: r.id, w: r.word, p: r.phonetic, m: r.meaning,
      ex: r.example_en, exc: r.example_cn,
      t: r.tier, col: parseMaybe(r.collocations), wf: parseMaybe(r.word_forms),
      note: r.usage_note ?? r.note ?? null, exq: parseMaybe(r.exercises ?? r.example_questions), sid,
    });
  }
  console.log(`sid ${sid}: ${arr.length}`);
}
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, `${JSON.stringify(rows, null, 1)}\n`, 'utf8');
const tiers = {};
for (const r of rows) tiers[r.t ?? '?'] = (tiers[r.t ?? '?'] || 0) + 1;
console.log(`== snapshot: ${rows.length} 词 / sids ${sids.join(',')} / tiers ${JSON.stringify(tiers)} → ${out}`);
