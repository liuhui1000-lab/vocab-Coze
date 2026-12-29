#!/usr/bin/env node
// handbook-verify.mjs — 手册导入修后自动化归零验收（硬门槛，对齐 docs/AUDIT-POST-STAGE4-DATA.md 第四节）
// 用法: node scripts/handbook-verify.mjs
const BASE = process.env.VOCA_BASE || 'https://voca.yq-info.com.cn';
const ADMIN = process.env.VOCA_ADMIN || 'admin';
const SIDS = [6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16];
const arr = (v) => Array.isArray(v) ? v : (v == null ? [] : [v]);
const wfRe = /[()\/?]/;
const tplRe = /sb\.|sth\.|\.\.\.|…|[()=\/]/;
const s13TplRe = /\bsb\.?|\bsth\.?|\.\.\.|…|[()\/]/; // 与 stepS13 / 审计门槛同口径（含 / 备选模板）
// 审计报告列出的 34 行损坏释义特征片段
const BAD_MEANING = [
  'tel/;', 'ws:k?n/;', 'rer?n/;', 'get/(forgot', 'storikl/;', 'hostess /h?ust?s/',
  'ev?(r)/;', '(had /h?d/', 'getf/;', 'giv/v.', 'ma:st?(r)/;', 'lau/;', 'bear /be?(r)/',
  '美>liter', '美>gray', '美>analyze', '或spilled /spild,', '美>jewelery', '美>Ms.', '《美>', '——',
];
const OLD_ACCOUNTS = { admin: [503, 503, 6], laman: [664, 664, 543], afei: [347, 347, 10], xl: [133, 133, 0] };

const words = [];
for (const sid of SIDS) {
  const r = await fetch(`${BASE}/api/admin/vocab?semesterId=${sid}`);
  if (!r.ok) throw new Error(`GET sid ${sid} HTTP ${r.status}`);
  for (const w of (await r.json()).words || []) words.push({ sid, ...w });
}
const ov = await (await fetch(`${BASE}/api/admin/overview?adminUsername=${encodeURIComponent(ADMIN)}`)).json();

const s13 = words.filter((r) => r.sid === 13);
const groups = new Map();
for (const r of s13) {
  const k = String(r.word).toLowerCase().replace(/…/g, '...').replace(/’/g, "'").replace(/\s+/g, '');
  groups.set(k, (groups.get(k) || 0) + 1);
}
const checks = [
  { name: '损坏 word_forms（含 ( / ) / ?）', got: words.filter((r) => arr(r.word_forms).some((x) => wfRe.test(String(x?.form || '')) || !String(x?.label || '').trim() || String(x?.label) === '?')).length, want: 0 },
  { name: '损坏词头（左括号截断 / abbr: / *）', got: words.filter((r) => /\($|abbr:|\*/.test(String(r.word || ''))).length, want: 0 },
  { name: '损坏释义（34 行清单特征 / 重复前缀）', got: words.filter((r) => {
    const m = String(r.meaning || '');
    return BAD_MEANING.some((f) => m.includes(f)) || /^([a-zA-Z][^;；]{4,40})\1/.test(m);
  }).length, want: 0 },
  { name: 'high 词 col[0] 模板污染', got: words.filter((r) => r.tier === 'high' && arr(r.collocations)[0] && tplRe.test(String(arr(r.collocations)[0].en || ''))).length, want: 0 },
  { name: 'sid13 重复词组', got: [...groups.values()].filter((v) => v > 1).length, want: 0 },
  { name: 'sid13 模板词组仍 high', got: s13.filter((r) => r.tier === 'high' && s13TplRe.test(String(r.word || ''))).length, want: 0 },
  { name: 'usage_note 非空行数', got: words.filter((r) => String(r.usage_note || '').trim()).length, min: 600 },
  { name: '多行 \\n 例句', got: words.filter((r) => /\n/.test(String(r.example_en || '') + String(r.example_cn || ''))).length, want: 0 },
];
let failed = 0;
for (const c of checks) {
  const ok = c.min != null ? c.got >= c.min : c.got === c.want;
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${c.name}: ${c.got}${c.min != null ? ` (≥${c.min})` : ` (应为 ${c.want})`}`);
}
const actual = Object.fromEntries((ov.overview || []).map((u) => [u.username, [u.learned_words, u.due_today, u.penalty_words]]));
for (const [u, want] of Object.entries(OLD_ACCOUNTS)) {
  const got = actual[u];
  const ok = got && want.every((v, i) => got[i] === v);
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  老账号进度 ${u}: ${JSON.stringify(got)} (应为 ${JSON.stringify(want)})`);
}
const tiers = words.reduce((a, r) => (a[r.tier] = (a[r.tier] || 0) + 1, a), {});
const sids = words.reduce((a, r) => (a[r.sid] = (a[r.sid] || 0) + 1, a), {});
console.log(`\nTOTAL ${words.length} 词 / ${Object.keys(sids).length} 分类 | tiers ${JSON.stringify(tiers)}`);
console.log(failed ? `\n${failed} 项未通过` : '\n全部硬门槛通过');
process.exit(failed ? 1 : 0);
