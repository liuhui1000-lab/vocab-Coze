import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_SELECTED_TIERS,
  TIER_ALIAS_MAP,
  TIER_CONFIG,
  TIERS_STORAGE_KEY_PREFIX,
  WORD_TIERS,
  normalizeTier,
  parseTierStrict,
  parseJsonArray,
  sanitizeCollocations,
  sanitizeWordForms,
  sanitizeExercises,
  serializeVocabRow,
  normalizeImportWord,
  formatCollocationsText,
  parseCollocationsText,
  formatWordFormsText,
  parseWordFormsText,
} from '../src/lib/vocab-schema.ts';

// ===========================================================================
// 1. normalizeTier / parseTierStrict —— 全部别名 + 非法值兜底
// ===========================================================================

const HIGH_ALIASES = [
  'high', 'h', 'core', 'basic', '1',
  '高频', '高频核心', '基础', '基础词', '核心', '四会',
];
const MID_ALIASES = [
  'mid', 'medium', 'm', '2',
  '中频', '中频进阶', '进阶',
];
const LOW_ALIASES = [
  'low', 'l', 'reading', '3',
  '低频', '低频阅读', '阅读', '识义',
];
const INVALID_VALUES = [
  'xxx', '', '   ', '高频词', '4', '0', 'super', '超高频', 'HIGHH',
  null, undefined, 123, true, {}, [],
];

test('parseTierStrict：英文/数字/中文别名全部命中', () => {
  for (const alias of HIGH_ALIASES) {
    assert.equal(parseTierStrict(alias), 'high', `别名 ${alias} 应解析为 high`);
  }
  for (const alias of MID_ALIASES) {
    assert.equal(parseTierStrict(alias), 'mid', `别名 ${alias} 应解析为 mid`);
  }
  for (const alias of LOW_ALIASES) {
    assert.equal(parseTierStrict(alias), 'low', `别名 ${alias} 应解析为 low`);
  }
});

test('parseTierStrict：大小写与首尾空白不敏感', () => {
  assert.equal(parseTierStrict('HIGH'), 'high');
  assert.equal(parseTierStrict('  High  '), 'high');
  assert.equal(parseTierStrict('Mid'), 'mid');
  assert.equal(parseTierStrict('LOW'), 'low');
  assert.equal(parseTierStrict('高频'), 'high');
});

test('parseTierStrict：非法值返回 null', () => {
  for (const bad of INVALID_VALUES) {
    assert.equal(parseTierStrict(bad), null, `非法值 ${JSON.stringify(bad)} 应返回 null`);
  }
});

test('normalizeTier：非法值回落到默认 high，可显式指定兜底档', () => {
  assert.equal(normalizeTier('high'), 'high');
  assert.equal(normalizeTier('中频进阶'), 'mid');
  assert.equal(normalizeTier('低频阅读'), 'low');

  for (const bad of INVALID_VALUES) {
    assert.equal(normalizeTier(bad), 'high', `非法值 ${JSON.stringify(bad)} 应兜底为 high`);
  }
  assert.equal(normalizeTier('bogus', 'mid'), 'mid');
  assert.equal(normalizeTier('bogus', 'low'), 'low');
  assert.equal(normalizeTier(null, 'mid'), 'mid');
  assert.equal(normalizeTier(undefined, 'low'), 'low');
});

test('TIER_CONFIG / 别名表 / 常量自洽', () => {
  assert.deepEqual([...WORD_TIERS], ['high', 'mid', 'low']);
  assert.deepEqual([...DEFAULT_SELECTED_TIERS], ['high', 'mid', 'low']);
  assert.equal(TIERS_STORAGE_KEY_PREFIX, 'vocab_selected_tiers_');

  assert.equal(TIER_CONFIG.high.priority, 0);
  assert.equal(TIER_CONFIG.mid.priority, 1);
  assert.equal(TIER_CONFIG.low.priority, 2);
  assert.equal(TIER_CONFIG.high.penaltyTarget, 3);
  assert.equal(TIER_CONFIG.mid.penaltyTarget, 2);
  assert.equal(TIER_CONFIG.low.penaltyTarget, 1);
  assert.equal(TIER_CONFIG.high.penaltyConsecutive, true);
  assert.equal(TIER_CONFIG.mid.penaltyConsecutive, false);
  assert.equal(TIER_CONFIG.low.penaltyConsecutive, false);
  assert.equal(TIER_CONFIG.high.newWordInterval, 3);
  assert.equal(TIER_CONFIG.mid.newWordInterval, 3);
  assert.equal(TIER_CONFIG.low.newWordInterval, 4);
  assert.equal(TIER_CONFIG.high.penaltyEfDelta, -2);
  assert.equal(TIER_CONFIG.low.penaltyEfDelta, -1);

  // 别名表中的每一项都必须能被 parseTierStrict 解析成功
  for (const [alias, tier] of Object.entries(TIER_ALIAS_MAP)) {
    assert.equal(parseTierStrict(alias), tier, `别名表项 ${alias} 解析不一致`);
  }
});

// ===========================================================================
// 2. serializeVocabRow —— null / 空串 / 合法 JSON / 损坏 JSON 容错
// ===========================================================================

test('serializeVocabRow：全 null 字段安全兜底', () => {
  const row = serializeVocabRow({
    id: 1,
    semester_id: 2,
    word: 'apple',
    phonetic: null,
    meaning: 'n. 苹果',
    example_en: null,
    example_cn: null,
    order: 3,
    tier: null,
    collocations: null,
    word_forms: null,
    usage_note: null,
    exercises: null,
    created_at: '2026-01-01 00:00:00',
  });

  assert.equal(row.id, 1);
  assert.equal(row.semester_id, 2);
  assert.equal(row.word, 'apple');
  assert.equal(row.phonetic, null);
  assert.equal(row.meaning, 'n. 苹果');
  assert.equal(row.example_en, null);
  assert.equal(row.example_cn, null);
  assert.equal(row.order, 3);
  assert.equal(row.tier, 'high', '缺失 tier 应兜底为 high');
  assert.deepEqual(row.collocations, []);
  assert.deepEqual(row.word_forms, []);
  assert.equal(row.usage_note, null);
  assert.deepEqual(row.exercises, []);
  assert.equal(row.created_at, '2026-01-01 00:00:00');
});

test('serializeVocabRow：空字符串字段不产生空串/空数组以外的脏数据', () => {
  const row = serializeVocabRow({
    id: 4,
    semester_id: 1,
    word: 'dog',
    phonetic: '',
    meaning: 'n. 狗',
    example_en: '',
    example_cn: '',
    order: 0,
    tier: '',
    collocations: '',
    word_forms: '',
    usage_note: '',
    exercises: '',
    created_at: '',
  });

  assert.equal(row.phonetic, null);
  assert.equal(row.example_en, null);
  assert.equal(row.example_cn, null);
  assert.equal(row.usage_note, null);
  assert.equal(row.tier, 'high');
  assert.deepEqual(row.collocations, []);
  assert.deepEqual(row.word_forms, []);
  assert.deepEqual(row.exercises, []);
  assert.equal(row.created_at, '');
});

test('serializeVocabRow：合法 JSON 字符串正确反序列化', () => {
  const row = serializeVocabRow({
    id: 5,
    semester_id: 1,
    word: 'succeed',
    phonetic: '/səkˈsiːd/',
    meaning: 'v. 成功',
    example_en: 'She will succeed.',
    example_cn: '她会成功的。',
    order: 2,
    tier: 'mid',
    collocations: '[{"en":"succeed in","cn":"成功做到"}]',
    word_forms: '[{"form":"succeeded","label":"过去式","cn":"成功"}]',
    usage_note: 'succeed in doing sth',
    exercises: '[{"type":"transform","sentence":"She will ______ the exam.","answer":"succeed","prompt":"succeed"}]',
    created_at: '2026-02-01 00:00:00',
  });

  assert.equal(row.tier, 'mid');
  assert.deepEqual(row.collocations, [{ en: 'succeed in', cn: '成功做到' }]);
  assert.deepEqual(row.word_forms, [{ form: 'succeeded', label: '过去式', cn: '成功' }]);
  assert.equal(row.usage_note, 'succeed in doing sth');
  assert.deepEqual(row.exercises, [
    { type: 'transform', sentence: 'She will ______ the exam.', answer: 'succeed', prompt: 'succeed' },
  ]);
});

test('serializeVocabRow：损坏 JSON 容错为空数组', () => {
  const row = serializeVocabRow({
    id: 6,
    semester_id: 1,
    word: 'broken',
    phonetic: null,
    meaning: 'n. 损坏',
    example_en: null,
    example_cn: null,
    order: 1,
    tier: 'not-a-tier',
    collocations: '{not json',
    word_forms: '[{"form":',
    exercises: '<<<>>>',
    usage_note: null,
    created_at: '',
  });

  assert.equal(row.tier, 'high', '非法 tier 应兜底为 high');
  assert.deepEqual(row.collocations, []);
  assert.deepEqual(row.word_forms, []);
  assert.deepEqual(row.exercises, []);
});

test('serializeVocabRow：JSON 数组但元素结构非法时逐项过滤', () => {
  const row = serializeVocabRow({
    id: 7,
    semester_id: 1,
    word: 'part',
    phonetic: null,
    meaning: 'n. 部分',
    example_en: null,
    example_cn: null,
    order: 1,
    tier: 'high',
    collocations: '[{"en":"","cn":"空英文"},{"en":"take part in","cn":"参加"}]',
    word_forms: '[{"form":"parts","label":""},{"form":"parted","label":"过去式"}]',
    exercises: '[{"type":"context","sentence":"no underscore","answer":"x"},{"type":"context","sentence":"a ___ b","answer":"x"}]',
    usage_note: null,
    created_at: '',
  });

  assert.deepEqual(row.collocations, [{ en: 'take part in', cn: '参加' }]);
  assert.deepEqual(row.word_forms, [{ form: 'parted', label: '过去式' }]);
  assert.equal(row.exercises.length, 1);
  assert.equal(row.exercises[0].type, 'context');
});

test('parseJsonArray / sanitize* 的边界容错', () => {
  assert.deepEqual(parseJsonArray(null), []);
  assert.deepEqual(parseJsonArray(''), []);
  assert.deepEqual(parseJsonArray('{bad'), []);
  assert.deepEqual(parseJsonArray('{"a":1}'), []);
  assert.deepEqual(parseJsonArray('[1,2]'), [1, 2]);
  assert.deepEqual(parseJsonArray([{ a: 1 }]), [{ a: 1 }]);

  assert.deepEqual(sanitizeCollocations('[{"en":"a","cn":"b"}]'), [{ en: 'a', cn: 'b' }]);
  assert.deepEqual(sanitizeCollocations('not json'), []);
  assert.deepEqual(sanitizeWordForms('[{"form":"s","label":"复数"}]'), [{ form: 's', label: '复数' }]);
  assert.deepEqual(sanitizeWordForms('not json'), []);
  assert.deepEqual(sanitizeExercises('not json'), []);
  // type 非法 / 句子无挖空槽 / 答案为空 —— 一律丢弃
  assert.deepEqual(sanitizeExercises('[{"type":"weird","sentence":"a ___ b","answer":"x"}]'), []);
  assert.deepEqual(sanitizeExercises('[{"type":"context","sentence":"no slot","answer":"x"}]'), []);
  assert.deepEqual(sanitizeExercises('[{"type":"context","sentence":"a ___ b","answer":""}]'), []);
});

// ===========================================================================
// 3. normalizeImportWord —— 旧简写兼容 + has* 标记 + 纯空白回归
// ===========================================================================

test('normalizeImportWord：兼容旧简写字段且不误标 has*', () => {
  const legacy = normalizeImportWord({
    w: 'apple',
    p: '/ˈæpl/',
    m: 'n. 苹果',
    ex: 'An apple a day.',
    exc: '一天一苹果。',
  });

  assert.ok(legacy);
  assert.equal(legacy.word, 'apple');
  assert.equal(legacy.phonetic, '/ˈæpl/');
  assert.equal(legacy.meaning, 'n. 苹果');
  assert.equal(legacy.example_en, 'An apple a day.');
  assert.equal(legacy.example_cn, '一天一苹果。');
  assert.equal(legacy.tier, 'high', '未指定 tier 时默认 high');
  assert.equal(legacy.hasTier, false);
  assert.equal(legacy.hasCollocations, false);
  assert.equal(legacy.hasWordForms, false);
  assert.equal(legacy.hasUsageNote, false);
  assert.equal(legacy.hasExercises, false);
  assert.equal(legacy.collocationsJson, null);
  assert.equal(legacy.wordFormsJson, null);
  assert.equal(legacy.usageNote, null);
  assert.equal(legacy.exercisesJson, null);
});

test('normalizeImportWord：长字段名与扩展字段被正确识别', () => {
  const ext = normalizeImportWord({
    word: 'succeed',
    meaning: 'v. 成功',
    tier: 'mid',
    phonetic: '/səkˈsiːd/',
    example_en: 'She will succeed.',
    example_cn: '她会成功的。',
    collocations: [{ en: 'succeed in', cn: '成功做到' }],
    word_forms: [{ form: 'succeeded', label: '过去式', cn: '成功' }],
    usage_note: '注意 succeed in doing sth',
    exercises: [
      { type: 'transform', sentence: 'She will ______ the exam.', answer: 'succeed', prompt: 'succeed' },
    ],
  });

  assert.ok(ext);
  assert.equal(ext.tier, 'mid');
  assert.equal(ext.hasTier, true);
  assert.equal(ext.hasCollocations, true);
  assert.equal(ext.hasWordForms, true);
  assert.equal(ext.hasUsageNote, true);
  assert.equal(ext.hasExercises, true);
  assert.deepEqual(JSON.parse(ext.collocationsJson!), [{ en: 'succeed in', cn: '成功做到' }]);
  assert.deepEqual(JSON.parse(ext.wordFormsJson!), [{ form: 'succeeded', label: '过去式', cn: '成功' }]);
  assert.equal(ext.usageNote, '注意 succeed in doing sth');
  assert.deepEqual(JSON.parse(ext.exercisesJson!), [
    { type: 'transform', sentence: 'She will ______ the exam.', answer: 'succeed', prompt: 'succeed' },
  ]);
});

test('normalizeImportWord：旧简写扩展键（t/col/wf/note/exq）同样被识别', () => {
  const legacyExt = normalizeImportWord({
    w: 'take',
    m: 'v. 拿；花费',
    t: 'low',
    col: [{ en: 'take part in', cn: '参加' }],
    wf: [{ form: 'took', label: '过去式' }],
    note: 'take part in 固定搭配',
    exq: [{ type: 'collocation', sentence: 'He will ______ part in the meeting.', answer: 'take' }],
  });

  assert.ok(legacyExt);
  assert.equal(legacyExt.tier, 'low');
  assert.equal(legacyExt.hasTier, true);
  assert.equal(legacyExt.hasCollocations, true);
  assert.equal(legacyExt.hasWordForms, true);
  assert.equal(legacyExt.hasUsageNote, true);
  assert.equal(legacyExt.hasExercises, true);
  assert.deepEqual(JSON.parse(legacyExt.wordFormsJson!), [{ form: 'took', label: '过去式' }]);
  assert.equal(legacyExt.usageNote, 'take part in 固定搭配');
});

test('normalizeImportWord：回归 —— 纯空白 phonetic/example 归一化为 null 而非 ""', () => {
  const blank = normalizeImportWord({
    w: 'dog',
    m: 'n. 狗',
    p: '   ',
    ex: '   ',
    exc: '\t\n  ',
  });

  assert.ok(blank);
  assert.equal(blank.phonetic, null, '纯空白 phonetic 必须为 null');
  assert.equal(blank.example_en, null, '纯空白 example_en 必须为 null');
  assert.equal(blank.example_cn, null, '纯空白 example_cn 必须为 null');

  // 空字符串同样归一化为 null
  const empty = normalizeImportWord({ w: 'cat', m: 'n. 猫', p: '', ex: '', exc: '' });
  assert.ok(empty);
  assert.equal(empty.phonetic, null);
  assert.equal(empty.example_en, null);
  assert.equal(empty.example_cn, null);
});

test('normalizeImportWord：缺 word 或 meaning 返回 null', () => {
  assert.equal(normalizeImportWord({ m: 'n. 只有释义' }), null);
  assert.equal(normalizeImportWord({ w: 'onlyword' }), null);
  assert.equal(normalizeImportWord({ w: '   ', m: 'n. 空白词' }), null);
  assert.equal(normalizeImportWord({ w: 'ok', m: '   ' }), null);
});

test('normalizeImportWord：tier 使用别名归一化，非法值兜底 high', () => {
  const byAlias = normalizeImportWord({ w: 'a', m: 'n. 甲', t: '高频核心' });
  assert.ok(byAlias);
  assert.equal(byAlias.tier, 'high');

  const byNumber = normalizeImportWord({ w: 'b', m: 'n. 乙', tier: '2' });
  assert.ok(byNumber);
  assert.equal(byNumber.tier, 'mid');

  const byBad = normalizeImportWord({ w: 'c', m: 'n. 丙', tier: 'nonsense' });
  assert.ok(byBad);
  assert.equal(byBad.tier, 'high');
});

// ===========================================================================
// 4. 纯文本 format/parse 往返无损
// ===========================================================================

test('formatCollocationsText / parseCollocationsText 往返无损', () => {
  const items = [
    { en: 'deal with', cn: '处理' },
    { en: 'take care of', cn: '照顾' },
    { en: 'put off', cn: '推迟' },
  ];
  const text = formatCollocationsText(items);
  assert.equal(text, 'deal with | 处理\ntake care of | 照顾\nput off | 推迟');
  assert.deepEqual(parseCollocationsText(text), items);
});

test('parseCollocationsText：全角分隔符、空行与缺字段容错', () => {
  const parsed = parseCollocationsText('deal with ｜ 处理\n\n  take care of  |  照顾  \n只有英文');
  assert.deepEqual(parsed, [
    { en: 'deal with', cn: '处理' },
    { en: 'take care of', cn: '照顾' },
  ]);
  assert.deepEqual(parseCollocationsText(''), []);
  assert.deepEqual(parseCollocationsText('   \n  '), []);
});

test('formatWordFormsText / parseWordFormsText 往返无损', () => {
  const items = [
    { form: 'succeeded', label: '过去式' },
    { form: 'success', label: 'n.', cn: '成功' },
    { form: 'successful', label: 'adj.', cn: '成功的' },
  ];
  const text = formatWordFormsText(items);
  assert.equal(text, 'succeeded | 过去式\nsuccess | n. | 成功\nsuccessful | adj. | 成功的');
  assert.deepEqual(parseWordFormsText(text), items);
});

test('parseWordFormsText：缺 label 或全角分隔符容错', () => {
  const parsed = parseWordFormsText('succeeded | 过去式\n\nsuccess ｜ n. ｜ 成功\nnoLabel');
  assert.deepEqual(parsed, [
    { form: 'succeeded', label: '过去式' },
    { form: 'success', label: 'n.', cn: '成功' },
  ]);
  assert.deepEqual(parseWordFormsText(''), []);
});
