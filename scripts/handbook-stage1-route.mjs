#!/usr/bin/env node
// 阶段 1 落位路由：gen 导入词 × compare 四桶 × 线上快照 → 按 semester 分组导入文件
// 规则（HANDBOOK-2027-INTEGRATION-PLAN §三/§五）：
//   matched / review同词 → 原地增强：w 回写库内原大小写、p 置空保留库内标准音标、
//                          目标 = 快照中该词存在的全部 semester（ON CONFLICT 逐分类幂等）
//   normalized（假缺失已归一）→ 跳过不插不增强（库内已有载体行）
//   fresh / review异词 → 路 1 灰底标签年级分类 / 路 2 新建「2027中考考纲补录」
//   空 col/wf/note/exq 一律省略键 → ON CONFLICT 的 has* 守卫保住库内已维护数据
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const flag = (name, dflt) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : dflt;
};
const importFile = flag('import', 'tmp-handbook/import-stage1.json');
const compareFile = flag('compare', 'tmp-handbook/compare-stage1.json');
const snapshotFile = flag('snapshot', 'snapshots/vocab-snapshot-20261228.json');
const outDir = flag('out-dir', 'tmp-handbook/import-stage1-by-sid');
const buluSidArg = flag('bulu-sid', '');

const readJson = (p) => JSON.parse(fs.readFileSync(path.resolve(p), 'utf8').replace(/^﻿/, ''));
const importDoc = readJson(importFile);
const compare = readJson(compareFile);
const snapshot = readJson(snapshotFile);
const libRows = Array.isArray(snapshot) ? snapshot : (snapshot.words || snapshot.rows || []);

// 词 → 线上 semester_id 列表（大小写敏感精确命中）
const libSids = new Map();
for (const r of libRows) {
  const w = String(r.w ?? r.word ?? '');
  const sid = Number(r.sid ?? r.semester_id);
  if (!w || !sid) continue;
  if (!libSids.has(w)) libSids.set(w, []);
  libSids.get(w).push(sid);
}

const bucketOf = new Map();
for (const key of ['matched', 'normalized', 'review', 'fresh']) {
  for (const item of compare.buckets?.[key] || []) {
    bucketOf.set(item.master_w ?? item.w, { bucket: key, library_w: item.library_w ?? null });
  }
}

// 人工复核裁决：同词异形拼写 → 归一到库内词形原地增强；其余 review 命中按新词路由
const REVIEW_MATCH = new Map([
  ['apologize', 'apologise'],
  ['banana', 'bananas'],
]);

const buluSid = buluSidArg ? Number(buluSidArg) : null;
const groups = new Map(); // sid → words[]
const manifest = {
  generated_at: new Date().toISOString(),
  import_file: importFile,
  compare_file: compareFile,
  snapshot_file: snapshotFile,
  bulu_sid: buluSid,
  by_sid: {},
  skipped_normalized: [],
  review_matched: [],
  review_fresh: [],
  fresh: [],
  no_target: [],
};

const push = (sid, row) => {
  if (!groups.has(sid)) groups.set(sid, []);
  groups.get(sid).push(row);
};

// 作用域保护（PLAN §2.2 ④）只约束"手册外老词降 low"那一步（不在本导入文件内）；
// 手册收录词（matched/fresh）在所有分类一律带 handbook tier，validate 亦要求 t 必填。
const pushTarget = (sid, row) => push(sid, row);

const stripEmpty = (row) => {
  if (!row.col || row.col.length === 0) delete row.col;
  if (!row.wf || row.wf.length === 0) delete row.wf;
  if (!row.note) delete row.note;
  if (!row.exq || row.exq.length === 0) delete row.exq;
  delete row.route;
  delete row._stars;
  delete row._has_tip;
  delete row._entry_no;
  delete row._uncertain;
  return row;
};

for (const gw of importDoc.words) {
  const b = bucketOf.get(gw.w);
  const row = { ...gw };

  if (b && (b.bucket === 'matched')) {
    const targets = libSids.get(b.library_w) || [];
    row.w = b.library_w;
    row.p = ''; // 老词省略新音标：COALESCE(NULLIF(excluded.phonetic,''), 旧值) 保库内标准音标
    for (const sid of targets) pushTarget(sid, stripEmpty({ ...row }));
    if (targets.length === 0) manifest.no_target.push(gw.w);
    continue;
  }

  if (b && b.bucket === 'normalized') {
    manifest.skipped_normalized.push({ w: gw.w, library_w: b.library_w });
    continue;
  }

  if (b && b.bucket === 'review') {
    const alias = REVIEW_MATCH.get(gw.w);
    const lw = alias && libSids.has(alias) ? alias : null;
    const targets = lw ? (libSids.get(lw) || []) : [];
    if (lw && targets.length > 0) {
      row.w = lw;
      row.p = '';
      for (const sid of targets) pushTarget(sid, stripEmpty({ ...row }));
      manifest.review_matched.push({ w: gw.w, library_w: lw, sids: targets });
      continue;
    }
    manifest.review_fresh.push({ w: gw.w, near: b.library_w });
  } else if (!b || b.bucket === 'fresh') {
    manifest.fresh.push(gw.w);
  }

  // 新词路由：路 1 年级分类 / 路 2 补录
  const kind = gw.route?.kind;
  let sid = null;
  if (kind === 'grade') sid = gw.route.sid;
  else if (kind === 'collocations') sid = gw.route.sid;
  else sid = buluSid;
  if (!sid) {
    manifest.no_target.push(gw.w);
    continue;
  }
  pushTarget(sid, stripEmpty(row));
}

fs.mkdirSync(path.resolve(outDir), { recursive: true });
for (const [sid, rows] of [...groups.entries()].sort((a, b) => a[0] - b[0])) {
  const p = path.join(outDir, `import-stage1-sid${sid}.json`);
  fs.writeFileSync(p, `${JSON.stringify({ words: rows }, null, 2)}\n`, 'utf8');
  manifest.by_sid[sid] = { count: rows.length, file: p, sample: rows.slice(0, 5).map((r) => r.w) };
}

fs.writeFileSync(
  path.join(outDir, 'route-manifest.json'),
  `${JSON.stringify(manifest, null, 2)}\n`,
  'utf8'
);

console.log('== handbook-stage1-route ==');
for (const [sid, info] of Object.entries(manifest.by_sid)) {
  console.log(`  sid ${sid}: ${info.count} 词 → ${info.file}`);
}
console.log(`  跳过(normalized): ${manifest.skipped_normalized.map((x) => x.w).join(', ') || '无'}`);
console.log(`  review→同词增强: ${manifest.review_matched.map((x) => `${x.w}→${x.library_w}`).join(', ') || '无'}`);
console.log(`  review→新词: ${manifest.review_fresh.map((x) => x.w).join(', ') || '无'}`);
console.log(`  无目标: ${manifest.no_target.join(', ') || '无'}`);
console.log(`  总计: ${Object.values(manifest.by_sid).reduce((n, x) => n + x.count, 0)} 行`);
