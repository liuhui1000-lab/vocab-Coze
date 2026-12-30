import test from 'node:test';
import assert from 'node:assert/strict';

import type { SessionWord, UserProgress, VocabWord, WordWithProgress } from '../src/lib/types.ts';
import type {
  AdvanceResult,
  AutoClozeResult,
  ContextQuizQuestion,
  QuizQuestion,
  SpellQuestion,
  StepQuestion,
  StudyPlan,
  TransformQuestion,
} from '../src/lib/tier-engine.ts';
import {
  advanceSessionWord,
  buildContextQuestion,
  buildMeaningQuizQuestion,
  buildSessionWord,
  buildTransformQuestion,
  extractPosTag,
  generateStepQuestion,
  getCurrentStudyMode,
  planWordStudySteps,
  selectSessionWords,
  tierPriority,
  tryClozeExample,
} from '../src/lib/tier-engine.ts';
import { calculateNextReview } from '../src/lib/vocab-utils.ts';

// ===========================================================================
// 测试夹具
// ===========================================================================

function mk(id: number, word: string, meaning: string, extra: Partial<VocabWord> = {}): VocabWord {
  return {
    id,
    semester_id: 1,
    word,
    phonetic: null,
    meaning,
    example_en: null,
    example_cn: null,
    order: id,
    tier: 'high',
    collocations: [],
    word_forms: [],
    usage_note: null,
    exercises: [],
    created_at: '2026-01-01 00:00:00',
    ...extra,
  };
}

/** 干扰项词池（id 与被测词不同） */
const POOL: VocabWord[] = [
  mk(1, 'separate', 'v. 分开'),
  mk(2, 'river', 'n. 河流'),
  mk(3, 'mountain', 'n. 山脉'),
  mk(4, 'bright', 'adj. 明亮的'),
  mk(5, 'quiet', 'adj. 安静的'),
  mk(6, 'sink', 'v. 下沉'),
];

function progress(overrides: Partial<UserProgress> = {}): UserProgress {
  return {
    id: 1,
    username: 'tester',
    word_id: 100,
    semester_id: 1,
    state: 'review',
    next_review: '2020-01-01',
    ef: 25,
    interval: 1,
    failure_count: 0,
    penalty_progress: 0,
    in_penalty: false,
    created_at: '2026-01-01 00:00:00',
    updated_at: '2026-01-01 00:00:00',
    ...overrides,
  };
}

function withProgress(word: VocabWord, p?: UserProgress): WordWithProgress {
  return { ...word, progress: p };
}

// ===========================================================================
// 1. 三档路径规划
// ===========================================================================

test('high 档：新词走 learn→quiz→spell', () => {
  const word = withProgress(mk(100, 'separate', 'v. 分开'), undefined);
  const plan = planWordStudySteps(word, true, POOL);

  assert.deepEqual(plan.studySteps, ['learn', 'quiz', 'spell']);
  assert.equal(plan.penaltyMode, 'spell');
  assert.equal(plan.penaltyTarget, 3);
});

test('high 档：普通复习走 quiz→spell', () => {
  const word = withProgress(mk(100, 'separate', 'v. 分开'), progress({ interval: 1 }));
  const plan = planWordStudySteps(word, false, POOL);

  assert.deepEqual(plan.studySteps, ['quiz', 'spell']);
  assert.equal(plan.penaltyMode, 'spell');
  assert.equal(plan.penaltyTarget, 3);
});

test('high 档：interval>=3 且有词形题时深度复习只走 transform', () => {
  const word = withProgress(
    mk(100, 'sink', 'v. 下沉', {
      tier: 'high',
      example_en: 'The ship sank.',
      word_forms: [{ form: 'sank', label: '过去式' }],
    }),
    progress({ interval: 3 })
  );
  const plan = planWordStudySteps(word, false, POOL);

  assert.deepEqual(plan.studySteps, ['transform']);
  assert.equal(plan.penaltyMode, 'spell');
  assert.equal(plan.penaltyTarget, 3);
});

test('high 档：interval>=3 但无搭配/词形题时回落 quiz→spell', () => {
  const word = withProgress(
    mk(100, 'mountain', 'n. 山脉', { tier: 'high' }),
    progress({ interval: 3 })
  );
  const plan = planWordStudySteps(word, false, POOL);

  assert.deepEqual(plan.studySteps, ['quiz', 'spell']);
});

test('mid 档：有 transform 且有例句时新词走 learn→context_quiz→transform', () => {
  const word = withProgress(
    mk(100, 'sink', 'v. 下沉', {
      tier: 'mid',
      example_en: 'The ship sank.',
      word_forms: [{ form: 'sank', label: '过去式' }],
    }),
    undefined
  );
  const plan = planWordStudySteps(word, true, POOL);

  assert.deepEqual(plan.studySteps, ['learn', 'context_quiz', 'transform']);
  assert.equal(plan.penaltyMode, 'transform');
  assert.equal(plan.penaltyTarget, 2);
});

test('mid 档：有 transform 但无可挖空例句时新词走 learn→quiz→transform', () => {
  const word = withProgress(
    mk(100, 'sink', 'v. 下沉', {
      tier: 'mid',
      example_en: null,
      word_forms: [{ form: 'sank', label: '过去式' }],
    }),
    undefined
  );
  const plan = planWordStudySteps(word, true, POOL);

  assert.deepEqual(plan.studySteps, ['learn', 'quiz', 'transform']);
});

test('mid 档：无 transform 但有例句时新词走 learn→context_quiz', () => {
  const word = withProgress(
    mk(100, 'separate', 'v. 分开', {
      tier: 'mid',
      example_en: 'Separate the white clothes.',
    }),
    undefined
  );
  const plan = planWordStudySteps(word, true, POOL);

  assert.deepEqual(plan.studySteps, ['learn', 'context_quiz']);
  assert.equal(plan.penaltyMode, 'context_quiz');
});

test('mid 档：无例句无变形题时降级为 learn→quiz', () => {
  const word = withProgress(mk(100, 'mountain', 'n. 山脉', { tier: 'mid' }), undefined);
  const plan = planWordStudySteps(word, true, POOL);

  assert.deepEqual(plan.studySteps, ['learn', 'quiz']);
  assert.equal(plan.penaltyMode, 'quiz');
  assert.equal(plan.penaltyTarget, 2);
});

test('low 档：新词 learn→quiz，复习仅 quiz，完全不含 spell', () => {
  const fresh = withProgress(mk(100, 'river', 'n. 河流', { tier: 'low' }), undefined);
  const freshPlan = planWordStudySteps(fresh, true, POOL);
  assert.deepEqual(freshPlan.studySteps, ['learn', 'quiz']);
  assert.equal(freshPlan.penaltyMode, 'quiz');
  assert.equal(freshPlan.penaltyTarget, 1);
  assert.ok(!freshPlan.studySteps.includes('spell'));

  const review = withProgress(
    mk(100, 'river', 'n. 河流', { tier: 'low' }),
    progress({ interval: 2 })
  );
  const reviewPlan = planWordStudySteps(review, false, POOL);
  assert.deepEqual(reviewPlan.studySteps, ['quiz']);
  assert.ok(!reviewPlan.studySteps.includes('spell'));
  assert.equal(reviewPlan.penaltyTarget, 1);
});

test('buildSessionWord：写入 tier/步序/惩罚目标', () => {
  const session = buildSessionWord(
    withProgress(mk(100, 'separate', 'v. 分开'), undefined),
    POOL
  );

  assert.equal(session.tier, 'high');
  assert.deepEqual(session.studySteps, ['learn', 'quiz', 'spell']);
  assert.equal(session.stepIndex, 0);
  assert.equal(session.tempStep, 0);
  assert.equal(session.penaltyMode, 'spell');
  assert.equal(session.penaltyTarget, 3);
  assert.equal(session.inPenalty, false);
  assert.equal(session.penaltyProgress, 0);
  assert.equal(session.isNewThisSession, true);
  assert.equal(getCurrentStudyMode(session), 'learn');
});

// ===========================================================================
// 2. 正则自动挖空与防泄密
// ===========================================================================

test('extractPosTag：vt/vi 归一到 v，无词性返回 null', () => {
  assert.equal(extractPosTag('v. 分开'), 'v');
  assert.equal(extractPosTag('vt. 处理'), 'v');
  assert.equal(extractPosTag('vi. 下沉'), 'v');
  assert.equal(extractPosTag('n. 河流'), 'n');
  assert.equal(extractPosTag('adj. 明亮的'), 'adj');
  assert.equal(extractPosTag('adv. 快速地'), 'adv');
  assert.equal(extractPosTag('分开'), null);
  assert.equal(extractPosTag(''), null);
});

test('未审核例句默认生成 highlight_meaning（句中高亮选中文）；白名单 exq 保留 cloze_word', () => {
  const cloze = tryClozeExample('Separate the white clothes.', 'separate');
  assert.ok(cloze);
  assert.equal(cloze.matchedToken, 'Separate');
  assert.equal(cloze.sentence, '______ the white clothes.');
  assert.equal(cloze.isInflected, false);

  // 未审核例句 -> highlight_meaning（选中文义，无挖空多解问题）
  const qAuto = buildContextQuestion(
    mk(100, 'separate', 'v. 分开', { example_en: 'Separate the white clothes. = Split them.' }),
    POOL
  );
  assert.ok(qAuto);
  assert.equal(qAuto.mode, 'context_quiz');
  assert.equal(qAuto.subType, 'highlight_meaning');
  assert.equal(qAuto.correctAnswer, 'v. 分开');
  assert.equal(qAuto.highlightToken, 'Separate');
  assert.equal(qAuto.fillDisplay, 'Separate');
  assert.equal(qAuto.sentence, 'Separate the white clothes.');
  assert.ok(!qAuto.sentence.includes('='), '不应保留 = 后的改写句');
  assert.ok(qAuto.options.includes('v. 分开'));
  assert.equal(new Set(qAuto.options).size, qAuto.options.length);

  // 精编白名单 exq[type='context'] -> cloze_word（挖空选英文，统一小写防泄密）
  const qCurated = buildContextQuestion(
    mk(100, 'separate', 'v. 分开', {
      exercises: [
        {
          type: 'context',
          sentence: '______ the white clothes from the dark ones.',
          answer: 'Separate',
          distractors: ['river', 'bright', 'quiet'],
        },
      ],
    }),
    POOL
  );
  assert.ok(qCurated);
  assert.equal(qCurated.subType, 'cloze_word');
  assert.equal(qCurated.correctAnswer, 'separate');
  assert.ok(qCurated.options.includes('separate'), '选项应包含小写正确项 separate');
  assert.ok(!qCurated.options.includes('Separate'), '选项不得出现句首大写 Separate');
  for (const opt of qCurated.options) {
    assert.equal(opt, opt.toLowerCase(), `选项 ${opt} 不应泄露句首大写`);
  }
  assert.equal(qCurated.fillDisplay, 'Separate', '回填词保留原始大小写');
});

test('自动挖空：The ship sank. + word_forms 生成 transform 题（prompt=sink, answer=sank）', () => {
  const cloze = tryClozeExample('The ship sank.', 'sink', [{ form: 'sank', label: '过去式' }]);
  assert.ok(cloze);
  assert.equal(cloze.matchedToken, 'sank');
  assert.equal(cloze.sentence, 'The ship ______.');
  assert.equal(cloze.isInflected, true);
  assert.deepEqual(cloze.matchedForm, { form: 'sank', label: '过去式' });

  const q = buildTransformQuestion(
    mk(100, 'sink', 'v. 下沉', {
      tier: 'mid',
      example_en: 'The ship sank.',
      word_forms: [{ form: 'sank', label: '过去式' }],
    })
  );
  assert.ok(q);
  assert.equal(q.mode, 'transform');
  assert.equal(q.subType, 'transform');
  assert.equal(q.prompt, 'sink');
  assert.equal(q.answer, 'sank');
  assert.equal(q.sentence, 'The ship ______.');
});

test('短词 "in" 不会误挖 "wind"', () => {
  assert.equal(tryClozeExample('The wind is strong.', 'in'), null);
  assert.equal(tryClozeExample('The wind is strong.', 'wind')?.matchedToken, 'wind');
});

test('分离短语 "put...down" 安全返回 null 并优雅降级', () => {
  assert.equal(tryClozeExample('Put...down the box on the floor.', 'put...down'), null);

  const word = withProgress(
    mk(100, 'put...down', 'phr. 放下', {
      tier: 'mid',
      example_en: 'Put...down the box on the floor.',
    }),
    undefined
  );
  const plan = planWordStudySteps(word, true, POOL);
  assert.deepEqual(plan.studySteps, ['learn', 'quiz'], '无法挖空时应降级为普通识义题');
});

test('同义改写句与重复出现目标词：截断 = 后句并全局挖空不泄答案', () => {
  const res = tryClozeExample(
    "I haven't decided which ferry I shall take to Hong Kong Island. = I haven't decided which ferry to take to Hong Kong Island.",
    'ferry'
  );
  assert.ok(res);
  assert.ok(!res.sentence.includes('='), '不应保留 = 后的改写句');
  assert.ok(!/ferry/i.test(res.sentence), '题干中不得泄露目标词 ferry');

  const multi = tryClozeExample('We always say "Merry Christmas" to each other at Christmas.', 'Christmas');
  assert.ok(multi);
  assert.ok(!/christmas/i.test(multi.sentence), '重复出现的目标词必须全部挖空');
});

test('buildContextQuestion：句中命中变形词时标记 isInflected=true 且高亮变形词', () => {
  const word = mk(101, 'cycle', 'v. 骑自行车', {
    tier: 'mid',
    example_en: 'He always practises cycling with other cyclists.',
    word_forms: [{ form: 'cycling', label: '动名词' }],
  });
  const q = buildContextQuestion(word, POOL);
  assert.ok(q);
  assert.equal(q.subType, 'highlight_meaning');
  assert.equal(q.isInflected, true);
  assert.equal(q.correctAnswer, 'v. 骑自行车');
  assert.equal(q.highlightToken, 'cycling');
  assert.equal(q.fillDisplay, 'cycling');
});

test('high / low 档：含精编 exq[context] 时启用 context_quiz，且预设干扰项同步小写防泄密', () => {
  const highCtx = mk(301, 'none', 'pron. 没有任何东西', {
    tier: 'high',
    exercises: [
      {
        type: 'context',
        sentence: '— How many eggs are left? — ______.',
        answer: 'None',
        distractors: ['Nothing', 'No one', 'Nobody'],
      },
    ],
  });
  assert.deepEqual(planWordStudySteps(withProgress(highCtx), true, POOL).studySteps, [
    'learn',
    'context_quiz',
    'spell',
  ]);
  assert.deepEqual(
    planWordStudySteps(withProgress(highCtx, progress({ interval: 1 })), false, POOL).studySteps,
    ['context_quiz', 'spell']
  );

  const highCtxDeep = mk(302, 'above', 'prep. 在……上面', {
    tier: 'high',
    word_forms: [{ form: 'above all', label: 'n.' }],
    exercises: [
      {
        type: 'context',
        sentence: 'The temperature stayed ______ freezing.',
        answer: 'above',
        distractors: ['on', 'over', 'under'],
      },
    ],
  });
  assert.deepEqual(
    planWordStudySteps(withProgress(highCtxDeep, progress({ interval: 3 })), false, POOL).studySteps,
    ['context_quiz', 'transform']
  );

  const lowCtx = mk(303, 'cloth', 'n. 布料', {
    tier: 'low',
    exercises: [
      {
        type: 'context',
        sentence: 'She used a piece of ______ to clean the glass.',
        answer: 'cloth',
        distractors: ['clothes', 'clothing', 'dress'],
      },
    ],
  });
  assert.deepEqual(planWordStudySteps(withProgress(lowCtx), true, POOL).studySteps, [
    'learn',
    'context_quiz',
  ]);
  assert.deepEqual(
    planWordStudySteps(withProgress(lowCtx, progress({ interval: 2 })), false, POOL).studySteps,
    ['context_quiz']
  );

  // 预设干扰项同步小写，fillDisplay 保留句首大写
  const q = buildContextQuestion(highCtx, POOL);
  assert.ok(q);
  assert.equal(q.subType, 'cloze_word');
  assert.equal(q.correctAnswer, 'none');
  assert.equal(q.fillDisplay, 'None');
  for (const opt of q.options) {
    assert.equal(opt, opt.toLowerCase(), `选项 ${opt} 不应泄露大小写`);
  }
});

test('buildTransformQuestion：过滤非词形标签、标签中文化、避免同词族双挖空', () => {
  // 非词形标签全部过滤，返回 null
  const nonMorph = mk(201, 'favourite', 'adj. 最喜爱的', {
    tier: 'mid',
    word_forms: [
      { form: 'favorite', label: '美式拼写' },
      { form: 'fridge', label: '同义' },
      { form: 'abbr', label: '全称' },
    ],
  });
  assert.equal(buildTransformQuestion(nonMorph), null);

  // 英文缩写标签中文化：past -> 过去式
  const localized = mk(202, 'take', 'v. 拿走', {
    tier: 'mid',
    word_forms: [{ form: 'took', label: 'past' }],
  });
  const qLoc = buildTransformQuestion(localized);
  assert.ok(qLoc);
  assert.ok(qLoc.sentence.includes('【过去式】'), `预期中文化标签，实际：${qLoc.sentence}`);
  assert.equal(qLoc.answer, 'took');

  // 同词族双词（teacher + taught）不挖双空，优雅回落到单卡
  const multi = mk(203, 'teach', 'v. 教', {
    tier: 'mid',
    example_en: 'Our teacher taught us English.',
    word_forms: [
      { form: 'teacher', label: 'n.' },
      { form: 'taught', label: 'past' },
    ],
  });
  const qMulti = buildTransformQuestion(multi);
  assert.ok(qMulti);
  assert.ok(qMulti.sentence.startsWith('写出 '), `预期回落单卡避免双挖空，实际：${qMulti.sentence}`);
});

test('pickMeaningDistractors / pickEnglishDistractors：排除近义词', () => {
  const poolWithSyn = [
    ...POOL,
    mk(7, 'shut', 'v. 关闭'),
  ];
  const target = mk(102, 'close', 'v. 关上', {
    tier: 'mid',
    example_en: 'Please close the door.',
    usage_note: 'close 表示关闭；近义: shut；反义: open',
  });
  const q = buildContextQuestion(target, poolWithSyn);
  assert.ok(q);
  assert.ok(!q.options.includes('v. 关闭'), '近义词 shut 的释义不应作为干扰项');
});

test('buildMeaningQuizQuestion：正确释义在选项中且干扰项互不重复', () => {
  const word = mk(100, 'separate', 'v. 分开');
  const q = buildMeaningQuizQuestion(word, POOL);

  assert.equal(q.mode, 'quiz');
  assert.equal(q.correctAnswer, 'v. 分开');
  assert.ok(q.options.includes('v. 分开'));
  assert.equal(new Set(q.options).size, q.options.length, '选项不应重复');
});

test('generateStepQuestion：各题型数据齐备，learn 返回 null', () => {
  const session = buildSessionWord(
    withProgress(
      mk(100, 'sink', 'v. 下沉', {
        example_en: 'The ship sank.',
        word_forms: [{ form: 'sank', label: '过去式' }],
      }),
      undefined
    ),
    POOL
  );

  assert.equal(generateStepQuestion(session, 'learn', POOL), null);

  const quiz = generateStepQuestion(session, 'quiz', POOL);
  assert.ok(quiz);
  assert.equal(quiz.mode, 'quiz');
  assert.equal(quiz.correctAnswer, 'v. 下沉');

  const ctx = generateStepQuestion(session, 'context_quiz', POOL);
  assert.ok(ctx);
  assert.equal(ctx.mode, 'context_quiz');

  const transform = generateStepQuestion(session, 'transform', POOL);
  assert.ok(transform);
  assert.equal(transform.mode, 'transform');
  assert.equal(transform.subType, 'transform');

  const spell = generateStepQuestion(session, 'spell', POOL);
  assert.deepEqual(spell, { mode: 'spell', answer: 'sink' });
});

// ===========================================================================
// 3. 状态机推进与惩罚
// ===========================================================================

test('high 档：答错进入惩罚，连对 3 次后 completed + justFinishedPenalty', () => {
  const session = buildSessionWord(
    withProgress(mk(100, 'separate', 'v. 分开'), undefined),
    POOL
  );
  assert.equal(session.penaltyTarget, 3);
  assert.equal(session.penaltyMode, 'spell');

  const wrong = advanceSessionWord(session, 'quiz', false);
  assert.equal(wrong.shouldUpdateProgress, false, '答错不得写库');
  assert.equal(wrong.completed, false);
  assert.equal(wrong.justFinishedPenalty, false);
  assert.equal(wrong.updatedWord.inPenalty, true);
  assert.equal(wrong.updatedWord.penaltyProgress, 0);
  assert.equal(getCurrentStudyMode(wrong.updatedWord), 'spell');

  const r1 = advanceSessionWord(wrong.updatedWord, 'spell', true);
  assert.equal(r1.completed, false);
  assert.equal(r1.stayOnSameWord, true, 'high 档连续拼写，应留在当前词');
  assert.equal(r1.needMore, 2);
  assert.equal(r1.shouldUpdateProgress, false);
  assert.equal(r1.updatedWord.penaltyProgress, 1);

  const r2 = advanceSessionWord(r1.updatedWord, 'spell', true);
  assert.equal(r2.completed, false);
  assert.equal(r2.stayOnSameWord, true);
  assert.equal(r2.needMore, 1);
  assert.equal(r2.shouldUpdateProgress, false);
  assert.equal(r2.updatedWord.penaltyProgress, 2);

  const r3 = advanceSessionWord(r2.updatedWord, 'spell', true);
  assert.equal(r3.completed, true);
  assert.equal(r3.shouldUpdateProgress, true);
  assert.equal(r3.justFinishedPenalty, true);
  assert.equal(r3.updatedWord.inPenalty, false);
  assert.equal(r3.updatedWord.penaltyProgress, 0);
  assert.equal(r3.updatedWord.tempStep, 2);
});

test('mid 档：penaltyTarget=2，stayOnSameWord=false，答对 2 次完成', () => {
  const session = buildSessionWord(
    withProgress(mk(100, 'river', 'n. 河流', { tier: 'mid' }), progress({ interval: 1 })),
    POOL
  );
  assert.equal(session.penaltyTarget, 2);

  const wrong = advanceSessionWord(session, 'quiz', false);
  assert.equal(wrong.shouldUpdateProgress, false);
  assert.equal(wrong.updatedWord.inPenalty, true);

  const r1 = advanceSessionWord(wrong.updatedWord, 'quiz', true);
  assert.equal(r1.completed, false);
  assert.equal(r1.stayOnSameWord, false, 'mid 档不连续，回到队列');
  assert.equal(r1.needMore, 1);
  assert.equal(r1.shouldUpdateProgress, false);

  const r2 = advanceSessionWord(r1.updatedWord, 'quiz', true);
  assert.equal(r2.completed, true);
  assert.equal(r2.shouldUpdateProgress, true);
  assert.equal(r2.justFinishedPenalty, true);
});

test('low 档：penaltyTarget=1，再答对 1 次即完成', () => {
  const session = buildSessionWord(
    withProgress(mk(100, 'river', 'n. 河流', { tier: 'low' }), progress({ interval: 1 })),
    POOL
  );
  assert.equal(session.penaltyTarget, 1);

  const wrong = advanceSessionWord(session, 'quiz', false);
  assert.equal(wrong.shouldUpdateProgress, false);
  assert.equal(wrong.updatedWord.inPenalty, true);

  const r1 = advanceSessionWord(wrong.updatedWord, 'quiz', true);
  assert.equal(r1.completed, true);
  assert.equal(r1.shouldUpdateProgress, true);
  assert.equal(r1.justFinishedPenalty, true);
});

test('红线：任何答错分支 shouldUpdateProgress=false，仅完成分支为 true', () => {
  const cases: Array<{ word: WordWithProgress; mode: 'quiz' | 'spell' | 'context_quiz' | 'transform' }> = [
    { word: withProgress(mk(100, 'separate', 'v. 分开'), undefined), mode: 'quiz' },
    { word: withProgress(mk(101, 'river', 'n. 河流', { tier: 'mid' }), progress({ interval: 1 })), mode: 'quiz' },
    { word: withProgress(mk(102, 'mountain', 'n. 山脉', { tier: 'low' }), progress({ interval: 1 })), mode: 'quiz' },
  ];

  for (const c of cases) {
    const session = buildSessionWord(c.word, POOL);
    const wrong = advanceSessionWord(session, c.mode, false);
    assert.equal(wrong.shouldUpdateProgress, false);
    assert.equal(wrong.completed, false);
    assert.equal(wrong.justFinishedPenalty, false);
    assert.equal(wrong.updatedWord.tempStep, 0);

    // 惩罚模式中答对但未达标的中间分支同样不得写库
    const mid = advanceSessionWord(wrong.updatedWord, session.penaltyMode, true);
    if (!mid.completed) {
      assert.equal(mid.shouldUpdateProgress, false);
      assert.equal(mid.completed, false);
    }
  }
});

test('正常模式答对推进步序，最后一步才完成', () => {
  const session = buildSessionWord(
    withProgress(mk(100, 'separate', 'v. 分开'), undefined),
    POOL
  );

  const learned = advanceSessionWord(session, 'learn', true);
  assert.equal(learned.completed, false);
  assert.equal(learned.shouldUpdateProgress, false);
  assert.equal(learned.updatedWord.stepIndex, 1);
  assert.equal(learned.updatedWord.tempStep, 1);
  assert.equal(getCurrentStudyMode(learned.updatedWord), 'quiz');

  const quizzed = advanceSessionWord(learned.updatedWord, 'quiz', true);
  assert.equal(quizzed.completed, false);
  assert.equal(quizzed.shouldUpdateProgress, false);
  assert.equal(quizzed.updatedWord.stepIndex, 2);
  assert.equal(quizzed.updatedWord.tempStep, 1.5);
  assert.equal(getCurrentStudyMode(quizzed.updatedWord), 'spell');

  const spelled = advanceSessionWord(quizzed.updatedWord, 'spell', true);
  assert.equal(spelled.completed, true);
  assert.equal(spelled.shouldUpdateProgress, true);
  assert.equal(spelled.justFinishedPenalty, false);
  assert.equal(spelled.updatedWord.tempStep, 2);
});

// ===========================================================================
// 4. 高频优先排序与 selectedTiers 过滤
// ===========================================================================

function makeSessionCorpus(): WordWithProgress[] {
  return [
    { ...mk(1, 'lowRev', 'n. 低频复习'), tier: 'low', order: 1, progress: progress({ state: 'review', next_review: '2020-01-01' }) },
    { ...mk(2, 'midRev', 'n. 中频复习'), tier: 'mid', order: 2, progress: progress({ state: 'review', next_review: '2020-01-02' }) },
    { ...mk(3, 'highRev', 'n. 高频复习'), tier: 'high', order: 3, progress: progress({ state: 'review', next_review: '2020-01-03' }) },
    { ...mk(4, 'lowNew', 'n. 低频新词'), tier: 'low', order: 4 },
    { ...mk(5, 'midNew', 'n. 中频新词'), tier: 'mid', order: 5 },
    { ...mk(6, 'highNew', 'n. 高频新词'), tier: 'high', order: 6 },
    { ...mk(7, 'highFuture', 'n. 未到期'), tier: 'high', order: 7, progress: progress({ state: 'review', next_review: '2999-12-31' }) },
  ];
}

test('tierPriority：high→mid→low，未知值兜底 high', () => {
  assert.equal(tierPriority('high'), 0);
  assert.equal(tierPriority('mid'), 1);
  assert.equal(tierPriority('low'), 2);
  assert.equal(tierPriority(undefined), 0);
});

test('selectSessionWords：待复习与新词均按 high→mid→low 优先', () => {
  const res = selectSessionWords(makeSessionCorpus(), ['high', 'mid', 'low'], {
    type: 'normal',
    sessionLimit: 10,
    dailyLimit: 10,
    newWordsAlreadyAllocated: 0,
  });

  assert.deepEqual(
    res.selected.map((w) => w.word),
    ['highRev', 'midRev', 'lowRev', 'highNew', 'midNew', 'lowNew']
  );
  assert.equal(res.newAllocatedCount, 3);
  assert.ok(!res.selected.some((w) => w.word === 'highFuture'), '未到期词不应入选');
});

test('selectSessionWords：按 selectedTiers 过滤', () => {
  const res = selectSessionWords(makeSessionCorpus(), ['high', 'mid'], {
    type: 'normal',
    sessionLimit: 10,
    dailyLimit: 10,
    newWordsAlreadyAllocated: 0,
  });

  assert.deepEqual(
    res.selected.map((w) => w.word),
    ['highRev', 'midRev', 'highNew', 'midNew']
  );
  assert.equal(res.newAllocatedCount, 2);
});

test('selectSessionWords：extra 模式只抽待复习词，不占新词配额', () => {
  const res = selectSessionWords(makeSessionCorpus(), ['high', 'mid', 'low'], {
    type: 'extra',
    sessionLimit: 10,
    dailyLimit: 10,
    newWordsAlreadyAllocated: 0,
  });

  assert.deepEqual(res.selected.map((w) => w.word), ['highRev', 'midRev', 'lowRev']);
  assert.equal(res.newAllocatedCount, 0);
});

test('selectSessionWords：dailyLimit 与 sessionLimit 共同约束新词配额', () => {
  const res = selectSessionWords(makeSessionCorpus(), ['high', 'mid', 'low'], {
    type: 'normal',
    sessionLimit: 10,
    dailyLimit: 1,
    newWordsAlreadyAllocated: 0,
  });

  assert.deepEqual(
    res.selected.map((w) => w.word),
    ['highRev', 'midRev', 'lowRev', 'highNew']
  );
  assert.equal(res.newAllocatedCount, 1);

  const capped = selectSessionWords(makeSessionCorpus(), ['high', 'mid', 'low'], {
    type: 'normal',
    sessionLimit: 2,
    dailyLimit: 10,
    newWordsAlreadyAllocated: 0,
  });
  assert.equal(capped.selected.length, 2);
  assert.equal(capped.newAllocatedCount, 0, 'sessionLimit 用尽后不再分配新词');
});

// ===========================================================================
// 5. SM-2 差异：low 新词 interval=4，惩罚 ef-1
// ===========================================================================

test('calculateNextReview：low 新词 interval=4（high/mid 为 3）', () => {
  const lowNew = calculateNextReview(true, 25, 0, true, 0, false, 'low');
  assert.equal(lowNew.interval, 4);

  const midNew = calculateNextReview(true, 25, 0, true, 0, false, 'mid');
  assert.equal(midNew.interval, 3);

  const highNew = calculateNextReview(true, 25, 0, true, 0, false, 'high');
  assert.equal(highNew.interval, 3);

  // 不传 tier 时保持历史默认 high 行为
  const fallback = calculateNextReview(true, 25, 0, true);
  assert.equal(fallback.interval, 3);
});

test('calculateNextReview：快筛 override=14 仅对新词一次通过生效，惩罚毕业仍为 1 天', () => {
  const fastPass = calculateNextReview(true, 25, 0, true, 0, false, 'high', 14);
  const penalty = calculateNextReview(true, 25, 0, true, 0, true, 'high', 14);

  assert.equal(fastPass.interval, 14);
  assert.equal(penalty.interval, 1);
});

test('calculateNextReview：惩罚完成时 low 扣 ef-1（high/mid 扣 ef-2）', () => {
  const lowPenalty = calculateNextReview(true, 25, 3, false, 0, true, 'low');
  assert.equal(lowPenalty.ef, 24, 'low 档惩罚仅扣 1 点 EF');
  assert.equal(lowPenalty.interval, 1);

  const midPenalty = calculateNextReview(true, 25, 3, false, 0, true, 'mid');
  assert.equal(midPenalty.ef, 23);

  const highPenalty = calculateNextReview(true, 25, 3, false, 0, true, 'high');
  assert.equal(highPenalty.ef, 23);

  const lowWrong = calculateNextReview(false, 25, 3, false, 0, false, 'low');
  assert.equal(lowWrong.ef, 24);
  assert.equal(lowWrong.interval, 1);

  const highWrong = calculateNextReview(false, 25, 3, false, 0, false, 'high');
  assert.equal(highWrong.ef, 23);
  assert.equal(highWrong.interval, 1);
});

// ===========================================================================
// 6. 导出契约（供并行 M5 前端 worker 依赖）：类型名与函数签名必须稳定
// ===========================================================================

test('导出契约：12 个函数导出全部存在且为函数', () => {
  const api = {
    extractPosTag,
    tryClozeExample,
    buildContextQuestion,
    buildTransformQuestion,
    buildMeaningQuizQuestion,
    planWordStudySteps,
    buildSessionWord,
    getCurrentStudyMode,
    generateStepQuestion,
    advanceSessionWord,
    tierPriority,
    selectSessionWords,
  };
  for (const [name, fn] of Object.entries(api)) {
    assert.equal(typeof fn, 'function', `${name} 必须是函数导出`);
  }
  assert.equal(Object.keys(api).length, 12);
});

test('导出契约：StepQuestion 为四种题型的联合类型', () => {
  const quiz: QuizQuestion = { mode: 'quiz', options: ['a', 'b', 'c', 'd'], correctAnswer: 'a' };
  const ctx: ContextQuizQuestion = {
    mode: 'context_quiz',
    subType: 'cloze_word',
    sentence: 'Separate the ______ clothes.',
    cn: null,
    options: ['white'],
    correctAnswer: 'white',
    fillDisplay: 'white',
  };
  const transform: TransformQuestion = {
    mode: 'transform',
    subType: 'transform',
    sentence: 'The ship ______.',
    cn: null,
    prompt: 'sink',
    answer: 'sank',
  };
  const spell: SpellQuestion = { mode: 'spell', answer: 'separate' };

  const steps: StepQuestion[] = [quiz, ctx, transform, spell];
  assert.equal(steps.length, 4);
  assert.deepEqual(steps.map((s) => s.mode), ['quiz', 'context_quiz', 'transform', 'spell']);

  // StudyPlan / AdvanceResult / AutoClozeResult 的形状必须与 plan 一致
  const plan: StudyPlan = { studySteps: ['learn', 'quiz'], penaltyMode: 'spell', penaltyTarget: 3 };
  assert.equal(plan.penaltyTarget, 3);

  const cloze: AutoClozeResult = {
    sentence: 'The ship ______.',
    matchedToken: 'sank',
    isInflected: true,
  };
  assert.equal(cloze.isInflected, true);

  const advance: AdvanceResult = {
    updatedWord: buildSessionWord(
      withProgress(mk(100, 'separate', 'v. 分开'), undefined),
      POOL
    ),
    completed: false,
    stayOnSameWord: false,
    shouldUpdateProgress: false,
    justFinishedPenalty: false,
  };
  assert.equal(advance.shouldUpdateProgress, false);
});
