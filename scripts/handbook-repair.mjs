// handbook-repair.mjs — 2026-12-29 手册增强数据归零修复（分步、可 dry-run）
// 用法：node scripts/handbook-repair.mjs --step wf|heads|meanings|col|s13|tiers [--dry] [--sample N]
//   wf       用 scripts/handbook-wf.mjs 重新解析 grammar_hint，修正词形（wf）里的音标/括号碎片段
//   heads    词头被截断的行（"take …" / "a lot of / lots of"）恢复为标准词头
//   meanings 释义被截断的行恢复完整释义
//   col      核心搭配：去掉模板复制产生的母词 col / 残缺段
//   s13      固定搭配分类（sid 13）重复条目合并
//   tiers    小学（sid 12）等分类档位恢复
import fs from 'node:fs';
import { buildWf, buildNote } from './handbook-wf.mjs';

const BASE = process.env.VOCA_BASE || 'https://voca.yq-info.com.cn';
const ADMIN = process.env.VOCA_ADMIN || 'admin';
const argv = process.argv.slice(2);
const flag = (n) => argv.includes('--' + n);
const opt = (n, d) => { const i = argv.indexOf('--' + n); return i >= 0 ? argv[i + 1] : d; };
const DRY = flag('dry');
const SAMPLE = parseInt(opt('sample', '12'), 10);
const SIDS = [6, 7, 8, 9, 10, 12, 13, 14, 15, 16];

export async function fetchWords(sid) {
  const r = await fetch(`${BASE}/api/admin/vocab?semesterId=${sid}`);
  if (!r.ok) throw new Error(`GET sid ${sid} HTTP ${r.status}`);
  return (await r.json()).words;
}
export async function fetchAll() {
  const out = [];
  for (const sid of SIDS) for (const w of await fetchWords(sid)) out.push({ sid, ...w });
  return out;
}
export async function putWord(id, patch) {
  if (DRY) return { ok: true };
  const r = await fetch(`${BASE}/api/admin/vocab/word`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ adminUsername: ADMIN, id, word: patch }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.success) throw new Error(`PUT id ${id} HTTP ${r.status} ${JSON.stringify(j)}`);
  return j;
}
export function loadMaster() {
  const dir = 'tmp-handbook';
  const map = new Map();
  for (const f of fs.readdirSync(dir).filter((x) => /^master-batch-[a-z0-9]+\.json$/.test(x))) {
    for (const e of JSON.parse(fs.readFileSync(`${dir}/${f}`, 'utf8'))) {
      const k = String(e.word || '').toLowerCase().trim();
      if (!k || map.has(k)) continue;
      map.set(k, e);
    }
  }
  return map;
}
const wkey = (w) => String(w).toLowerCase().trim();
const brokenWf = (wf) => !Array.isArray(wf) ? false : wf.some((x) => !x || !String(x.form || '').trim() || /[()\/?]/.test(String(x.form)) || !String(x.label || '').trim() || String(x.label) === '?');

async function stepWf() {
  const master = loadMaster();
  const rows = await fetchAll();
  const changes = [];
  let brokenBefore = 0, brokenAfter = 0, noHint = 0;
  for (const r of rows) {
    const word = r.word;
    const cur = Array.isArray(r.word_forms) ? r.word_forms : [];
    if (brokenWf(cur)) brokenBefore++;
    const e = master.get(wkey(word));
    let next = cur;
    if (e && String(e.grammar_hint || '').trim()) {
      next = buildWf(e).map((x) => {
        const old = cur.find((o) => o && o.form === x.form && !brokenWf([o]) && o.cn);
        return old ? { ...x, cn: old.cn } : x;
      });
    }
    else if (brokenWf(cur)) { noHint++; next = cur.filter((x) => x && String(x.form || '').trim() && !/[()\/?]/.test(String(x.form)) && String(x.label || '').trim() && String(x.label) !== '?'); }
    if (brokenWf(next)) { brokenAfter++; console.log('  STILL BROKEN:', r.sid, word, JSON.stringify(next)); }
    const norm = (a) => JSON.stringify(a.map((x) => ({ form: x.form, label: x.label, cn: x.cn || '' })));
    if (norm(next) !== norm(cur)) changes.push({ id: r.id, sid: r.sid, word, before: cur, after: next });
  }
  console.log(`rows ${rows.length} | broken wf before ${brokenBefore} → after ${brokenAfter} | rows to change ${changes.length} (no-master fallback ${noHint})`);
  for (const c of changes.slice(0, SAMPLE)) console.log(`  [${c.sid}] ${c.word}: ${JSON.stringify(c.before)} → ${JSON.stringify(c.after)}`);
  if (DRY) return console.log('DRY RUN — nothing written');
  let ok = 0;
  for (const c of changes) { await putWord(c.id, { wf: c.after }); ok++; }
  console.log(`PUT ok ${ok}/${changes.length}`);
}

const tplRe = /sb\.|sth\.|\.\.\.|…|[()（）；;=*<>\/]|=/; // 不可拼写的模板符号
const badHeadRe = /\($|abbr:|\*|^\w+\(=|^\w+\(<|美>|<美>/;

// 词头修复表（审计高危 2，全部为阶段 2/3 新增行）：broken → { word, meaning }
const HEAD_FIX = {
  'special effects(': ['special effects', '(电影或电视节目的)特技效果'],
  'text message(': ['text message', '(手机)短信息'],
  'any more(': ['any more', '(常用于否定句和疑问句句末)再也(不),(不)再'],
  'ASAP(=as soon as possible) abbr:': ['ASAP', 'abbr. 尽快', '全称 as soon as possible'],
  'DJ(=disc jockey)n.(': ['DJ', 'n. (电台、电视台、俱乐部)唱片节目主持人', '全称 disc jockey'],
  'IT(=information technology) n.': ['IT', 'n. 信息技术', '全称 information technology'],
  'come across(': ['come across', '(偶然)遇见，碰见，发现'],
  'VIP(=Very Important Person)n.': ['VIP', 'n. 要人，贵宾', '全称 Very Important Person'],
  'VR(=virtual reality) abbr:': ['VR', 'abbr. 虚拟现实', '全称 virtual reality'],
  'account for(': ['account for', '(数量上、比例上)占'],
  'BCE(=before the Common Era) abbr:': ['BCE', 'abbr. 公元前', '全称 before the Common Era'],
  'CE(=Common Era) abbr:': ['CE', 'abbr. 公元', '全称 Common Era'],
  'jewellery(<': ['jewellery', 'n. 珠宝；首饰', '美式拼写 jewelery'],
  'Rd.(=road) abbr:': ['Rd.', 'abbr. 路；道路', '全称 road'],
  'everybody / *everyone': ['everybody', 'pron. 每人，人人'],
  'excuse me(': ['excuse me', '(因打扰别人或失礼表示歉意)对不起；劳驾'],
  'ICT(=information and communications technology)n.': ['ICT', 'n. 信息通信技术(课程)', '全称 information and communications technology'],
  'side dish(': ['side dish', '(随同主菜一起上的)配菜'],
  'warm up(': ['warm up', '(体育活动等前的)适应性活动，准备活动；热身练习'],
  '(be)born': ['be born', 'v. 出生'],
};

async function stepHeads() {
  const rows = await fetchAll();
  const changes = [];
  for (const r of rows) {
    if (HEAD_FIX[r.word]) {
      const [word, meaning, note] = HEAD_FIX[r.word];
      changes.push({ r, patch: { word, meaning, ...(note ? { usage_note: note } : {}) }, split: r.word.startsWith('everybody') });
      continue;
    }
    // 老词头里的 "(AmE xxx)" / "(pl. xxx)" 注记：词头只保留标准拼写，注记移入 wf
    const m = r.word.match(/^([A-Za-z][A-Za-z -]*?)\s*\((AmE|pl\.)\s*([^)]+)\)$/);
    if (m) {
      const wf = Array.isArray(r.word_forms) ? r.word_forms : [];
      const label = m[2] === 'AmE' ? '美式拼写' : 'pl.';
      const nextWf = wf.some((x) => x.form === m[3]) ? wf : [...wf, { form: m[3], label, cn: '' }];
      changes.push({ r, patch: { word: m[1], word_forms: nextWf } });
    }
  }
  console.log(`heads to fix: ${changes.length}`);
  for (const c of changes) console.log(`  [${c.r.sid}] #${c.r.id} ${JSON.stringify(c.r.word)} → ${JSON.stringify(c.patch.word)}${c.patch.meaning ? ' m=' + JSON.stringify(c.patch.meaning) : ''}`);
  if (DRY) return console.log('DRY RUN — nothing written');
  for (const c of changes) {
    const target = rows.find((x) => x.sid === c.r.sid && x.id !== c.r.id && x.word === c.patch.word);
    if (target) { // 干净词头已存在于同分类（旧行）→ 把注记并进旧行，删除损坏的新行
      const patch = {};
      if (c.patch.usage_note && !String(target.usage_note || '').trim()) patch.usage_note = c.patch.usage_note;
      if (c.patch.meaning && (!target.meaning || target.meaning.length < c.patch.meaning.length)) patch.meaning = c.patch.meaning;
      if (Object.keys(patch).length) await putWord(target.id, patch);
      const res = await fetch(`${BASE}/api/admin/vocab/word?id=${c.r.id}&adminUsername=${encodeURIComponent(ADMIN)}`, { method: 'DELETE' });
      const j = await res.json().catch(() => ({}));
      if (!res.ok || !j.success) throw new Error(`DELETE dup #${c.r.id} HTTP ${res.status} ${JSON.stringify(j)}`);
      console.log(`  merged #${c.r.id} into #${target.id} ${c.patch.word} and deleted`);
      continue;
    }
    await putWord(c.r.id, c.patch);
    if (c.split) {
      const sid = c.r.sid;
      const exists = rows.find((x) => x.sid === sid && x.word === 'everyone');
      if (!exists) {
        const r = await fetch(`${BASE}/api/admin/vocab/word`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ adminUsername: ADMIN, semesterId: sid, word: { word: 'everyone', phonetic: '/ˈevriwʌn/', meaning: 'pron. 每人，人人', tier: c.r.tier, example_en: c.r.example_en, example_cn: c.r.example_cn, usage_note: c.r.usage_note } }),
        });
        console.log('  POST everyone:', r.status, (await r.text()).slice(0, 80));
      }
    }
  }
  console.log(`PUT ok ${changes.length}`);
}

function fixMeaning(m) {
  let s = String(m || '');
  const orig = s;
  s = s.replace(/——[^;；]*/g, ''); // 对话残句（支持出现在中间，如 dress/book 后面还有 ;v.）
  const parts = s.split(/;\s*/);
  if (parts.length >= 2 && parts.length % 2 === 0) { // 跨页重复：后半与前半完全相同
    const h = parts.length / 2;
    if (parts.slice(0, h).join('; ') === parts.slice(h).join('; ')) s = parts.slice(0, h).join('; ');
  }
  s = s.replace(/^《美>/, '(美)');
  s = s.replace(/^美>[^)]*\)\s*/, ''); // "美>gray) n.…" / "美>Ms.) n.…"
  s = s.replace(/^[^；;]*?\/;\s*/, ''); // 音标残片 "tel/; n. 旅馆" / "ma:st?(r)/; n. …"
  s = s.replace(/^\([^)]*[\/,][^)]*\)\s*/, ''); // "(had /h?d/,had)v.有"（仅含音标/逗号的残片组）
  s = s.replace(/^[^()；;]*\/[^()；;]*\)\s*(?=[a-z]+\.)/, ''); // "get/(forgot/…)v.忘记" / "或spilled /spild, spilled) v.…"
  s = s.replace(/^[a-z]+\/(?=[a-z]+\.)/, ''); // "giv/v.原谅"
  if (/动词\s*bear/.test(s)) s = 'v. 出生；出世（bear 的过去分词，仅用于被动语态 be born）';
  s = s.replace(/\((?:hostess|waitress)[^)]*\)\s*$/, ''); // host 行混入 hostess 词条
  s = s.replace(/（?动词\s*bear\s*\/[^)]*\）/g, 'bear 的过去分词');
  return s === orig ? null : s;
}

const MEANING_FIX = {
  '7|forget': 'v.忘记，忘掉；遗忘', // 规则覆盖不到的手工修正
  '6|can': 'aux.v. 可能；能够；可以；会;n. 〈美〉罐头；罐子', // 《美> 错引号
};

async function stepMeanings() {
  const rows = await fetchAll();
  const changes = [];
  for (const r of rows) {
    const fixed = MEANING_FIX[`${r.sid}|${String(r.word).toLowerCase()}`] ?? fixMeaning(r.meaning);
    if (fixed !== null && fixed.trim() && fixed !== r.meaning) changes.push({ r, before: r.meaning, after: fixed });
  }
  console.log(`meanings to fix: ${changes.length}`);
  for (const c of changes) console.log(`  [${c.r.sid}] #${c.r.id} ${c.r.word}: ${JSON.stringify(c.before)} → ${JSON.stringify(c.after)}`);
  if (DRY) return console.log('DRY RUN — nothing written');
  for (const c of changes) await putWord(c.r.id, { meaning: c.after });
  console.log(`PUT ok ${changes.length}`);
}

function cleanCol(col) {
  const out = [];
  for (const c of Array.isArray(col) ? col : []) {
    const en = String(c.en || '').trim();
    if (!en || tplRe.test(en)) {
      // "a lot of/lots of" 这类纯并列写法拆成两条可拼写搭配
      const parts = en.split('/').map((x) => x.trim());
      if (!/sb\.|sth\.|\.\.\.|…|[()=*]/.test(en) && parts.length <= 3 && parts.every((p) => /^[a-z][a-z' ]+ [a-z' ]+$/i.test(p))) for (const p of parts) out.push({ ...c, en: p });
      continue;
    }
    out.push(c);
  }
  return out;
}

async function stepCol() {
  const rows = await fetchAll();
  const changes = [];
  for (const r of rows) {
    const col = Array.isArray(r.collocations) ? r.collocations : [];
    if (!col.some((c) => tplRe.test(String(c.en || '')))) continue;
    changes.push({ r, before: col, after: cleanCol(col) });
  }
  console.log(`col rows to clean: ${changes.length} (high ${changes.filter((c) => c.r.tier === 'high').length})`);
  for (const c of changes) console.log(`  [${c.r.sid}] ${c.r.tier} ${c.r.word}: ${JSON.stringify(c.before.map((x) => x.en))} → ${JSON.stringify(c.after.map((x) => x.en))}`);
  if (DRY) return console.log('DRY RUN — nothing written');
  for (const c of changes) await putWord(c.r.id, { collocations: c.after });
  console.log(`PUT ok ${changes.length}`);
}

const nk = (w) => String(w).toLowerCase().replace(/…/g, '...').replace(/’/g, "'").replace(/\s+/g, '');

async function stepS13() {
  const rows = await fetchAll();
  const s13 = rows.filter((r) => r.sid === 13);
  const groups = new Map();
  for (const r of s13) { const k = nk(r.word); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); }
  const dups = [...groups.values()].filter((g) => g.length > 1);
  console.log(`sid13 rows ${s13.length} | dup groups ${dups.length}`);
  const toMid = s13.filter((r) => r.tier === 'high' && /\bsb\.?|\bsth\.?|\.\.\.|…|[()\/]/.test(r.word));
  console.log(`template phrases still high: ${toMid.length}`);
  const ellipsis = s13.filter((r) => r.word.includes('…'));
  console.log(`ellipsis … → ...: ${ellipsis.length}`);
  if (DRY) {
    for (const g of dups) console.log('  dup:', JSON.stringify(g.map((r) => `#${r.id} ${r.word} [old? ${r.id < 6000}]`)));
    console.log('  → mid:', JSON.stringify(toMid.map((r) => r.word)));
    return console.log('DRY RUN — nothing written');
  }
  let deleted = 0;
  for (const g of dups) {
    g.sort((a, b) => a.id - b.id);
    const [keep, ...rest] = g;
    // 把新行的例句/释义补到旧行（旧行缺才补），再删新行
    const patch = {};
    if (!keep.example_en && rest[0].example_en) patch.example_en = rest[0].example_en;
    if (!keep.example_cn && rest[0].example_cn) patch.example_cn = rest[0].example_cn;
    if ((!keep.usage_note || !String(keep.usage_note).trim()) && rest[0].usage_note) patch.usage_note = rest[0].usage_note;
    if (Object.keys(patch).length) await putWord(keep.id, patch);
    for (const d of rest) {
      const res = await fetch(`${BASE}/api/admin/vocab/word?id=${d.id}&adminUsername=${encodeURIComponent(ADMIN)}`, { method: 'DELETE' });
      const j = await res.json().catch(() => ({}));
      if (!res.ok || !j.success) throw new Error(`DELETE #${d.id} ${d.word} HTTP ${res.status} ${JSON.stringify(j)}`);
      deleted++;
    }
  }
  for (const r of ellipsis) await putWord(r.id, { word: r.word.replace(/…/g, '...') });
  if (toMid.length) {
    const res = await fetch(`${BASE}/api/admin/vocab`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ adminUsername: ADMIN, wordIds: toMid.map((r) => r.id), tier: 'mid' }) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok || !j.success) throw new Error(`PATCH tier HTTP ${res.status} ${JSON.stringify(j)}`);
    console.log('PATCH mid:', j.updated);
  }
  console.log(`deleted dups ${deleted} | ellipsis renamed ${ellipsis.length} | → mid ${toMid.length}`);
}

async function stepTiers() {
  const rows = await fetchAll();
  const targets = rows.filter((r) => r.sid === 12 && r.tier !== 'high');
  console.log(`sid12 → high: ${targets.length} (low ${targets.filter((r) => r.tier === 'low').length}, mid ${targets.filter((r) => r.tier === 'mid').length})`);
  if (DRY) return console.log('DRY RUN — nothing written');
  let updated = 0;
  for (let i = 0; i < targets.length; i += 80) {
    const res = await fetch(`${BASE}/api/admin/vocab`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ adminUsername: ADMIN, wordIds: targets.slice(i, i + 80).map((r) => r.id), tier: 'high' }) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok || !j.success) throw new Error(`PATCH tier HTTP ${res.status} ${JSON.stringify(j)}`);
    updated += j.updated;
  }
  console.log(`PATCH high: ${updated}`);
}

const CONCRETE_LOW = new Set(('ankle blog calf calligraphy goalkeeper goat grain soy sauce bulb changer cloth coal container escalator heatwave herb nightingale noticeboard nut peacock penicillin runway spring roll storyteller swan symphony hairdresser spider sticker tailor waterfall woods branch chorus jasmine leaflet nest palm treetop trumpet trunk dishwasher elevator handprint headset heater litre magician mud roll tube typhoon pottery sculptor fishnet cheerleader bluetooth solar cell solar panel touch screen dj ict it vip footprint gear printer webcam fingerprint firework homework').split(' ').map((w) => w.replace(/ /g, '_')));

async function patchTier(ids, tier) {
  let updated = 0;
  for (let i = 0; i < ids.length; i += 80) {
    const res = await fetch(`${BASE}/api/admin/vocab`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ adminUsername: ADMIN, wordIds: ids.slice(i, i + 80), tier }) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok || !j.success) throw new Error(`PATCH tier HTTP ${res.status} ${JSON.stringify(j)}`);
    updated += j.updated;
  }
  return updated;
}

async function stepUnit4() {
  const rows = await fetchAll();
  const master = await loadMaster();
  const u4 = rows.filter((r) => r.tier === 'low' && master.has(String(r.word).toLowerCase()) && master.get(String(r.word).toLowerCase()).source_unit === 'unit4_words');
  const keep = u4.filter((r) => CONCRETE_LOW.has(String(r.word).toLowerCase().replace(/ /g, '_')));
  const toMid = u4.filter((r) => !keep.includes(r));
  console.log(`unit4 low rows ${u4.length} | keep low ${keep.length} | → mid ${toMid.length}`);
  if (DRY) { console.log('keep:', keep.map((r) => r.word).join(', ')); return console.log('DRY RUN — nothing written'); }
  console.log('PATCH mid:', await patchTier(toMid.map((r) => r.id), 'mid'));
  const second = rows.find((r) => r.sid === 6 && r.word === 'second');
  if (second && second.tier !== 'high') console.log('second → high:', await patchTier([second.id], 'high'));
}

const SP_VARIANTS = (w) => {
  const out = new Set([w]);
  const add = (s) => { if (s) out.add(s); };
  add(w.replace(/our/g, 'or').replace(/isation/g, 'ization').replace(/ise/g, 'ize').replace(/tre\b/g, 'ter').replace(/ogue\b/g, 'og'));
  add(w.replace(/yoghurt/g, 'yogurt').replace(/café/g, 'cafe').normalize('NFD').replace(/[\u0300-\u036f]/g, ''));
  add(w.replace(/manners$/, 'manner').replace(/manner$/, 'manners'));
  add(w.replace(/gramme\b/g, 'gram').replace(/programme\b/g, 'program').replace(/encyclopaedia/g, 'encyclopedia').replace(/practise\b/g, 'practice'));
  add(w.replace(/gram\b/g, 'gramme').replace(/program\b/g, 'programme').replace(/encyclopedia/g, 'encyclopaedia').replace(/practice\b/g, 'practise'));
  return out;
};
const normKey = (s) => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\([^)]*\)/g, '').replace(/[^a-z0-9]/g, '');

async function stepLowers() {
  const rows = await fetchAll();
  const master = await loadMaster();
  const mkeys = new Map();
  for (const k of master.keys()) for (const v of SP_VARIANTS(k)) mkeys.set(normKey(v), k);
  const cand = rows.filter((r) => r.sid >= 6 && r.sid <= 10 && r.tier !== 'low');
  const inBook = cand.filter((r) => [...SP_VARIANTS(String(r.word).toLowerCase())].some((v) => mkeys.has(normKey(v))));
  const out = cand.filter((r) => !inBook.includes(r));
  console.log(`sid6–10 rows ${cand.length} | 手册内 ${inBook.length} | 手册外 → low ${out.length}`);
  if (DRY) { console.log(out.map((r) => `[${r.sid}] ${r.word}`).join(', ')); return console.log('DRY RUN — nothing written'); }
  console.log('PATCH low:', await patchTier(out.map((r) => r.id), 'low'));
}

async function stepNotes() {
  const rows = await fetchAll();
  const master = loadMaster();
  const changes = [];
  for (const r of rows) {
    const e = master.get(wkey(r.word));
    if (!e || !String(e.tip_text || '').trim() || !String(r.usage_note || '').trim()) continue;
    const next = buildNote(e);
    if (next && next !== r.usage_note) changes.push({ r, before: r.usage_note, after: next });
  }
  console.log(`notes to rebuild: ${changes.length}`);
  for (const c of changes.slice(0, SAMPLE)) console.log(`  [${c.r.sid}] ${c.r.word}: ${JSON.stringify(c.before)} → ${JSON.stringify(c.after)}`);
  if (DRY) return console.log('DRY RUN — nothing written');
  for (const c of changes) await putWord(c.r.id, { usage_note: c.after });
  console.log(`PUT ok ${changes.length}`);
}

async function stepExnl() {
  const rows = await fetchAll();
  const first = (s) => {
    const lines = String(s || '').split(/\n+/).map((x) => x.trim()).filter(Boolean);
    return lines.every((l) => /^[-—–]/.test(l)) ? lines.join(' ') : lines[0] || ''; // 对话行合并，独立例句取首条
  };
  const changes = rows.filter((r) => /\n/.test(String(r.example_en || '') + String(r.example_cn || ''))).map((r) => ({ r, before: [r.example_en, r.example_cn], after: [first(r.example_en), first(r.example_cn)] }));
  console.log(`multi-line examples to collapse: ${changes.length}`);
  for (const c of changes.slice(0, SAMPLE)) console.log(`  [${c.r.sid}] ${c.r.word}: ${JSON.stringify(c.before)} → ${JSON.stringify(c.after)}`);
  if (DRY) return console.log('DRY RUN — nothing written');
  for (const c of changes) await putWord(c.r.id, { example_en: c.after[0], example_cn: c.after[1] });
  console.log(`PUT ok ${changes.length}`);
}

async function stepFill() {
  const file = opt('file', 'tmp-handbook/fill-phonetics-examples.json');
  const fill = JSON.parse(fs.readFileSync(file, 'utf8'));
  const rows = await fetchAll();
  const changes = [];
  for (const r of rows) {
    const f = fill[`${r.sid}|${String(r.word).toLowerCase().replace(/’/g, "'")}`];
    if (!f) continue;
    const patch = {};
    if (f.p && !String(r.phonetic || '').trim()) patch.phonetic = f.p;
    if (f.ex && !String(r.example_en || '').trim()) { patch.example_en = f.ex; patch.example_cn = f.exc; }
    if (Object.keys(patch).length) changes.push({ r, patch });
  }
  console.log(`fill changes: ${changes.length} (phonetic ${changes.filter((c) => c.patch.phonetic).length}, example ${changes.filter((c) => c.patch.example_en).length})`);
  const missing = Object.keys(fill).filter((k) => !rows.some((r) => `${r.sid}|${String(r.word).toLowerCase().replace(/’/g, "'")}` === k));
  if (missing.length) console.log('  fill keys not in DB:', missing.join(', '));
  if (DRY) { for (const c of changes.slice(0, SAMPLE)) console.log(`  [${c.r.sid}] ${c.r.word} ← ${JSON.stringify(c.patch)}`); return console.log('DRY RUN — nothing written'); }
  for (const c of changes) await putWord(c.r.id, c.patch);
  console.log(`PUT ok ${changes.length}`);
}

// 救回被误降为 low 的基础词：
//   1) 第一单元 0 星词中：兼类词（POS_RE 漏判）、带 grammar_hint 变形提示、核心非名词（v/adj/adv/prep/conj/pron）、课标三级(▶)非专名常见词 → mid（极少数不规则核心动词 → high）
//   2) sid6–10 手册外降档中实际命中 unit1 phrases_raw 的常用短语 + after school / on one's way to → mid
const POS_FIXED_RE = /(?:^|[\s;；&/])(n|v|vt|vi|adj|adv|prep|conj|pron|num|art|int|abbr|aux)\./gi;
const CORE_NON_NOUN = new Set(['v', 'adj', 'adv', 'prep', 'conj', 'pron', 'aux', 'num']);
const IRREG_HIGH_RESCUE = new Set(['burn', 'dig', 'spread', 'wrong', 'fresh', 'rich', 'fix', 'advise', 'remind']);
const PHRASE_RESCUE_EXTRA = new Set(['after school', "on one's way to", 'time for bed']);

async function stepPromoteBasic() {
  const rows = await fetchAll();
  const master = loadMaster();
  const u1Phrases = new Set();
  for (const e of master.values()) {
    if (e.source_unit !== 'unit1_words') continue;
    for (const p of (e.phrases_raw || [])) {
      const pe = String(p?.en || '').trim().toLowerCase();
      if (pe) u1Phrases.add(pe);
    }
  }
  const toHigh = [];
  const toMid = [];
  const reasons = {};
  const addReason = (k) => { reasons[k] = (reasons[k] || 0) + 1; };

  for (const r of rows) {
    if (r.tier !== 'low' || r.sid === 16 || r.sid === 13) continue;
    const wl = String(r.word || '').trim().toLowerCase();
    const e = master.get(wl);
    if (e && e.source_unit === 'unit1_words') {
      const m = String(r.meaning || '');
      const posSet = new Set();
      for (const mm of m.matchAll(POS_FIXED_RE)) {
        const t = mm[1].toLowerCase();
        posSet.add(t === 'vt' || t === 'vi' ? 'v' : t);
      }
      const isMulti = posSet.size >= 2;
      const hasHint = Boolean(e.grammar_hint && String(e.grammar_hint).trim());
      const isNonNoun = [...posSet].some((p) => CORE_NON_NOUN.has(p));
      const isProper = /^[A-Z]/.test(String(r.word || '').trim());
      const isL3Common = Boolean(e.is_l3) && !isProper;

      if (IRREG_HIGH_RESCUE.has(wl)) {
        toHigh.push(r); addReason('irreg_or_core_high');
      } else if (isMulti || hasHint || isNonNoun || isL3Common) {
        toMid.push(r);
        if (isMulti) addReason('multi_pos_fix');
        else if (hasHint) addReason('grammar_hint');
        else if (isNonNoun) addReason('core_non_noun');
        else addReason('is_l3_common');
      }
    } else if (r.sid >= 6 && r.sid <= 10) {
      const hitPhrase = u1Phrases.has(wl) || [...u1Phrases].some((ph) => ph.startsWith(wl + ' '));
      if (hitPhrase || PHRASE_RESCUE_EXTRA.has(wl)) {
        toMid.push(r);
        addReason('phrase_rescue');
      }
    }
  }

  console.log(`promote-basic: → high ${toHigh.length} | → mid ${toMid.length} | reasons: ${JSON.stringify(reasons)}`);
  console.log(`  high sample: ${toHigh.slice(0, 20).map((r) => `[${r.sid}]${r.word}`).join(', ')}`);
  console.log(`  mid sample : ${toMid.slice(0, 30).map((r) => `[${r.sid}]${r.word}`).join(', ')}`);
  if (DRY) return console.log('DRY RUN — nothing written');
  if (toHigh.length) console.log('PATCH high:', await patchTier(toHigh.map((r) => r.id), 'high'));
  if (toMid.length) console.log('PATCH mid :', await patchTier(toMid.map((r) => r.id), 'mid'));
}

const STEPS = { wf: stepWf, heads: stepHeads, meanings: stepMeanings, col: stepCol, s13: stepS13, tiers: stepTiers, unit4: stepUnit4, lowers: stepLowers, notes: stepNotes, exnl: stepExnl, fill: stepFill, 'promote-basic': stepPromoteBasic };
const step = opt('step', '');
if (!STEPS[step]) { console.error('unknown --step', step, 'available:', Object.keys(STEPS).join(',')); process.exit(2); }
STEPS[step]().catch((e) => { console.error('FAILED:', e.message); process.exit(1); });
