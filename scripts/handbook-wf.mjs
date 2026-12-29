// handbook-wf.mjs — 把手册 grammar_hint（括号里的词形/拼写变体/全称）结构化成 wf 项
// 2026-12-29 重写：旧版按第一个空格暴力切分，产出 "(took" / "/tʊk/, taken ...)" 这类不可拼写项。
// 处理顺序：去音标 → 去含中文的括号组 → 按"，；"分段 → 逐段识别：
//   美|英 X                 → { label: '美式拼写'|'英式拼写', form: X }
//   = X                     → 词头是缩写（ASAP/IT/PE…）记 '全称'，否则记 '同义'（fridge = refrigerator）
//   比较级/最高级/复/过去式… → comp / sup / pl. / past / pp（"或 …" 备选取第一个）
//   "took, taken"（原提示含音标、段内无中文）→ 不规则动词 past / pp；情态动词只取过去式
//   没有具体词形的提示（"bad 的比较级" "用于疑问句" "det.&" "(TV)"）→ 不产出
// 所有 form 必须是纯英文词形，否则丢弃；与词头相同的 form 也丢弃。

export const HINT_LABEL = { 复: 'pl.', 复数: 'pl.', 过去式: 'past', 过去分词: 'pp', 三单: '3sg', 现在分词: 'ing', 比较级: 'comp', 最高级: 'sup' };
const MODALS = new Set(['could', 'might', 'should', 'would']);

// note 浓缩：点拨按句号/分号整句截取（不再 40 字硬切半句话），整体 ≤ 90 字
const SENT_END = /[。！？；;]/;
export function clipSentence(text, max) {
  let s = String(text || '').trim();
  if (s.length <= max) return s;
  const head = s.slice(0, max);
  let cut = -1;
  for (let i = head.length - 1; i >= 0; i--) if (SENT_END.test(head[i])) { cut = i; break; }
  if (cut < 12) for (let i = head.length - 1; i >= 12; i--) if (/[，,、：:]/.test(head[i])) { cut = i; break; }
  if (cut < 12) return head.replace(/[，,、：:；;]$/, '') + '…';
  return head.slice(0, cut).replace(/[。，,、：:]$/, '');
}
export function buildNote(e) {
  const parts = [];
  if (e.tip_text) parts.push(clipSentence(e.tip_text, 56));
  if ((e.synonyms || []).length) parts.push(`近义: ${e.synonyms.join('/')}`);
  if ((e.antonyms || []).length) parts.push(`反义: ${e.antonyms.join('/')}`);
  const templates = (e.phrases_raw || []).map((p) => p.en).filter((s) => /sb\.|sth\.|=/.test(s));
  if (templates.length) parts.push(templates.join('；'));
  return clipSentence(parts.join('；'), 90) || null;
}
const BE_FORMS = new Set(['has', 'is', 'am', 'are']);

const stripPhon = (s) => s.replace(/(^|[\s(,，/])\/[^/]*\/(?=[\s),，;；]|$)/g, '$1').replace(/\/\S*$/g, ' ');
const clean = (s) => s.replace(/[()（）〈〉<>]/g, ' ').replace(/\s+/g, ' ').trim();
const isForm = (s) => /^[A-Za-z][A-Za-z' .-]*[A-Za-z.]$/.test(s) || /^[A-Za-z.]$/.test(s);

export function parseHint(hint, head) {
  const raw = String(hint || '').trim();
  if (!raw) return [];
  const hl = String(head || '').toLowerCase().trim();
  if (hl === 'be') return [];
  const hasIpa = /\/[^/]+\//.test(raw);

  let h = stripPhon(raw).replace(/(\w)\s*=\s*[^,，)]*/g, '$1'); // 去音标、去"can't = can not"类释义（保留 "= X" 全称）
  h = h.split(/\s*或\s*|\s+or\s+/)[0]; // 丢弃备选拼写

  const out = [];
  const seen = new Set();
  const push = (label, form) => {
    form = clean(form.split('/')[0]).replace(/\s+(?:adv|adj|n|v|prep|conj|pron|num)\.?$/, '');
    if (!isForm(form) || form.toLowerCase() === hl || seen.has(label + form.toLowerCase())) return;
    seen.add(label + form.toLowerCase());
    out.push({ label, form, cn: '' });
  };

  for (let seg of h.split(/[，；]/)) {
    let m = clean(seg).match(/^(美|英)\s+([A-Za-z][A-Za-z .]*)$/);
    if (m) { push(m[1] === '美' ? '美式拼写' : '英式拼写', m[2]); continue; }
    m = clean(seg).match(/^=\s*([A-Za-z][A-Za-z .]*)$/);
    if (m) {
      const hd = String(head || '').trim();
      const letters = hd.replace(/[^A-Za-z]/g, '');
      const abbr = /^[A-Z][A-Za-z.]*$/.test(hd) && (/\.$/.test(hd) || (letters.length > 1 && letters.toUpperCase() === letters));
      push(abbr ? '全称' : '同义', m[1]);
      continue;
    }
    m = clean(seg).match(/^(比较级|最高级|复数?|过去式|过去分词|三单|现在分词)\s*([\s\S]*)$/);
    if (m) { push(HINT_LABEL[m[1]] || m[1], m[2]); continue; }
    // 不规则动词：原提示含音标、本段（截到首个右括号）无中文
    if (!hasIpa) continue;
    let s = seg;
    const closeIdx = seg.indexOf(')');
    if (closeIdx >= 0 && /[\u4e00-\u9fff]/.test(seg.slice(closeIdx + 1))) s = seg.slice(0, closeIdx); // 右括号后是中文说明 → 截断
    if (/[\u4e00-\u9fff]/.test(s)) continue;
    const forms = clean(s.replace(/\)/g, ',')).split(/[,，]/).map(clean).filter((f) => f && !BE_FORMS.has(f.toLowerCase()) && !(f.includes("'") && !String(head || '').includes("'")));
    if (!forms.length) continue;
    push('past', forms[0]);
    if (forms.length > 1 && !MODALS.has(forms[0].toLowerCase())) push('pp', forms[1]);
  }
  return out;
}

export function buildWf(e) {
  const out = parseHint(e.grammar_hint, e.word);
  for (const f of e.forms_raw || []) {
    const label = String(f.label ?? '').trim();
    if (!label) continue; // validate 阻断项：wf 项缺非空 label 时丢弃
    const form = String(f.form).trim();
    const inner = form.match(/^([A-Za-z][A-Za-z -]*)\s*[（(]复\s*([A-Za-z-]+)\s*[)）]$/); // "analysis(复analyses)" → analysis + pl. analyses
    if (inner) {
      out.push({ form: inner[1], label, cn: f.cn || '' });
      out.push({ form: inner[2], label: 'pl.', cn: '' });
    } else out.push({ form, label, cn: f.cn || '' });
  }
  return out;
}
