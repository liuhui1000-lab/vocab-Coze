#!/usr/bin/env node
// 阶段 1 分批导入：按 tmp-handbook/import-stage1-by-sid/*.json 逐分类 POST /api/admin/vocab（非清空）
import fs from 'node:fs';
import path from 'node:path';

const dir = process.argv[2] || 'tmp-handbook/import-stage1-by-sid';
const base = process.env.VOCA_BASE || 'https://voca.yq-info.com.cn';
const admin = process.env.VOCA_ADMIN || 'admin';

const files = fs.readdirSync(dir)
  .filter((f) => /^import-stage1-sid\d+\.json$/.test(f))
  .sort((a, b) => Number(a.match(/sid(\d+)/)[1]) - Number(b.match(/sid(\d+)/)[1]));

let totalRows = 0;
const results = [];
for (const f of files) {
  const sid = Number(f.match(/sid(\d+)/)[1]);
  const doc = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  const res = await fetch(`${base}/api/admin/vocab`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ adminUsername: admin, semesterId: sid, words: doc.words, clearExisting: false }),
  });
  const data = await res.json().catch(() => ({}));
  results.push({ sid, status: res.status, success: data.success, imported: data.imported, semester: data.semester, error: data.error });
  totalRows += data.imported || 0;
  console.log(`sid ${sid}: HTTP ${res.status} imported=${data.imported ?? '-'} ${data.semester ?? ''} ${data.error ?? ''}`);
}
console.log(`== stage1 import done: ${results.length} 分类 / ${totalRows} 行 ==`);