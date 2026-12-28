import { NextResponse } from 'next/server';
import { getDB } from '@/lib/db-helpers';
import type { WordTier, WordCollocation, WordForm, WordExercise } from '@/lib/vocab-schema';


// 新的学期分类
const sampleSemesters = [
  { name: '六年级', slug: 'grade6', description: '六年级词汇', order: 1 },
  { name: '七年级', slug: 'grade7', description: '七年级词汇', order: 2 },
  { name: '八年级上', slug: 'grade8-1', description: '八年级上学期词汇', order: 3 },
  { name: '八年级下', slug: 'grade8-2', description: '八年级下学期词汇', order: 4 },
  { name: '九年级上', slug: 'grade9-1', description: '九年级上学期词汇', order: 5 },
  { name: '九年级下', slug: 'grade9-2', description: '九年级下学期词汇', order: 6 },
];

// 每个学期15个示例单词（tier 分布约 50% high / 30% mid / 20% low）
const sampleWords: {
  word: string;
  phonetic: string;
  meaning: string;
  exampleEn: string;
  exampleCn: string;
  tier: WordTier;
}[] = [
  // 六年级 (index 0-14)
  { word: 'apple', phonetic: '/ˈæpl/', meaning: 'n. 苹果', exampleEn: 'I eat an apple every day.', exampleCn: '我每天吃一个苹果。', tier: 'high' },
  { word: 'book', phonetic: '/bʊk/', meaning: 'n. 书', exampleEn: 'This is a good book.', exampleCn: '这是一本好书。', tier: 'high' },
  { word: 'cat', phonetic: '/kæt/', meaning: 'n. 猫', exampleEn: 'I have a cat.', exampleCn: '我有一只猫。', tier: 'high' },
  { word: 'dog', phonetic: '/dɒɡ/', meaning: 'n. 狗', exampleEn: 'The dog is cute.', exampleCn: '这只狗很可爱。', tier: 'high' },
  { word: 'egg', phonetic: '/eɡ/', meaning: 'n. 鸡蛋', exampleEn: 'I had two eggs for breakfast.', exampleCn: '我早餐吃了两个鸡蛋。', tier: 'high' },
  { word: 'fish', phonetic: '/fɪʃ/', meaning: 'n. 鱼', exampleEn: 'I like eating fish.', exampleCn: '我喜欢吃鱼。', tier: 'high' },
  { word: 'girl', phonetic: '/ɡɜːl/', meaning: 'n. 女孩', exampleEn: 'She is a nice girl.', exampleCn: '她是个好女孩。', tier: 'high' },
  { word: 'hand', phonetic: '/hænd/', meaning: 'n. 手', exampleEn: 'Wash your hands.', exampleCn: '洗手。', tier: 'high' },
  { word: 'ice', phonetic: '/aɪs/', meaning: 'n. 冰', exampleEn: 'The ice is cold.', exampleCn: '冰很冷。', tier: 'mid' },
  { word: 'jump', phonetic: '/dʒʌmp/', meaning: 'v. 跳', exampleEn: 'Can you jump high?', exampleCn: '你能跳得高吗？', tier: 'mid' },
  { word: 'king', phonetic: '/kɪŋ/', meaning: 'n. 国王', exampleEn: 'The king is kind.', exampleCn: '国王很仁慈。', tier: 'mid' },
  { word: 'lion', phonetic: '/ˈlaɪən/', meaning: 'n. 狮子', exampleEn: 'The lion is strong.', exampleCn: '狮子很强壮。', tier: 'mid' },
  { word: 'milk', phonetic: '/mɪlk/', meaning: 'n. 牛奶', exampleEn: 'I drink milk every morning.', exampleCn: '我每天早上喝牛奶。', tier: 'low' },
  { word: 'nose', phonetic: '/nəʊz/', meaning: 'n. 鼻子', exampleEn: 'My nose is big.', exampleCn: '我的鼻子很大。', tier: 'low' },
  { word: 'orange', phonetic: '/ˈɒrɪndʒ/', meaning: 'n. 橙子', exampleEn: 'I like orange juice.', exampleCn: '我喜欢橙汁。', tier: 'low' },
  // 七年级 (index 15-29)
  { word: 'after', phonetic: '/ˈɑːftər/', meaning: 'prep. 在…之后', exampleEn: 'We play football after school.', exampleCn: '我们放学后踢足球。', tier: 'high' },
  { word: 'age', phonetic: '/eɪdʒ/', meaning: 'n. 年龄', exampleEn: 'What is your age?', exampleCn: '你多大了？', tier: 'high' },
  { word: 'always', phonetic: '/ˈɔːlweɪz/', meaning: 'adv. 总是', exampleEn: 'He is always late.', exampleCn: '他总是迟到。', tier: 'high' },
  { word: 'area', phonetic: '/ˈeəriə/', meaning: 'n. 地区', exampleEn: 'This area is quiet.', exampleCn: '这个地区很安静。', tier: 'high' },
  { word: 'family', phonetic: '/ˈfæməli/', meaning: 'n. 家庭', exampleEn: 'I love my family.', exampleCn: '我爱我的家。', tier: 'high' },
  { word: 'like', phonetic: '/laɪk/', meaning: 'v. 喜欢', exampleEn: 'I like reading.', exampleCn: '我喜欢读书。', tier: 'high' },
  { word: 'love', phonetic: '/lʌv/', meaning: 'n. 爱', exampleEn: 'Love is important.', exampleCn: '爱很重要。', tier: 'high' },
  { word: 'heavy', phonetic: '/ˈhevi/', meaning: 'adj. 重的', exampleEn: 'The box is heavy.', exampleCn: '箱子很重。', tier: 'mid' },
  { word: 'meet', phonetic: '/miːt/', meaning: 'v. 遇见', exampleEn: 'Nice to meet you.', exampleCn: '很高兴见到你。', tier: 'mid' },
  { word: 'never', phonetic: '/ˈnevər/', meaning: 'adv. 从不', exampleEn: 'I never lie.', exampleCn: '我从不撒谎。', tier: 'mid' },
  { word: 'number', phonetic: '/ˈnʌmbər/', meaning: 'n. 数字', exampleEn: 'Phone number.', exampleCn: '电话号码。', tier: 'mid' },
  { word: 'only', phonetic: '/ˈəʊnli/', meaning: 'adv. 仅仅', exampleEn: 'Only you.', exampleCn: '只有你。', tier: 'mid' },
  { word: 'ferry', phonetic: '/ˈferi/', meaning: 'n. 渡船', exampleEn: 'Take a ferry.', exampleCn: '坐渡船。', tier: 'low' },
  { word: 'height', phonetic: '/haɪt/', meaning: 'n. 高度', exampleEn: 'What is your height?', exampleCn: '你身高多少？', tier: 'low' },
  { word: 'museum', phonetic: '/mjuˈziːəm/', meaning: 'n. 博物馆', exampleEn: 'Visit the museum.', exampleCn: '参观博物馆。', tier: 'low' },
  // 八年级上 (index 30-44)
  { word: 'accept', phonetic: '/əkˈsept/', meaning: 'v. 接受', exampleEn: 'I accept your invitation.', exampleCn: '我接受你的邀请。', tier: 'high' },
  { word: 'advantage', phonetic: '/ədˈvɑːntɪdʒ/', meaning: 'n. 优势', exampleEn: 'This is a big advantage.', exampleCn: '这是一个很大的优势。', tier: 'high' },
  { word: 'against', phonetic: '/əˈɡeɪnst/', meaning: 'prep. 反对', exampleEn: 'I am against this idea.', exampleCn: '我反对这个想法。', tier: 'high' },
  { word: 'agree', phonetic: '/əˈɡriː/', meaning: 'v. 同意', exampleEn: 'I agree with you.', exampleCn: '我同意你的看法。', tier: 'high' },
  { word: 'allow', phonetic: '/əˈlaʊ/', meaning: 'v. 允许', exampleEn: 'Smoking is not allowed.', exampleCn: '不允许吸烟。', tier: 'high' },
  { word: 'argue', phonetic: '/ˈɑːɡjuː/', meaning: 'v. 争论', exampleEn: 'Don\'t argue with me.', exampleCn: '不要和我争论。', tier: 'high' },
  { word: 'attention', phonetic: '/əˈtenʃn/', meaning: 'n. 注意', exampleEn: 'Pay attention.', exampleCn: '注意。', tier: 'high' },
  { word: 'basic', phonetic: '/ˈbeɪsɪk/', meaning: 'adj. 基本的', exampleEn: 'Basic skills.', exampleCn: '基本技能。', tier: 'high' },
  { word: 'achieve', phonetic: '/əˈtʃiːv/', meaning: 'v. 实现', exampleEn: 'Achieve your dreams.', exampleCn: '实现你的梦想。', tier: 'mid' },
  { word: 'ancient', phonetic: '/ˈeɪnʃənt/', meaning: 'adj. 古老的', exampleEn: 'Ancient history.', exampleCn: '古代历史。', tier: 'mid' },
  { word: 'average', phonetic: '/ˈævərɪdʒ/', meaning: 'adj. 平均的', exampleEn: 'Average score.', exampleCn: '平均分。', tier: 'mid' },
  { word: 'avoid', phonetic: '/əˈvɔɪd/', meaning: 'v. 避免', exampleEn: 'Avoid mistakes.', exampleCn: '避免错误。', tier: 'mid' },
  { word: 'advertise', phonetic: '/ˈædvətaɪz/', meaning: 'v. 做广告', exampleEn: 'They advertise on TV.', exampleCn: '他们在电视上做广告。', tier: 'low' },
  { word: 'attack', phonetic: '/əˈtæk/', meaning: 'v. 攻击', exampleEn: 'The dog might attack.', exampleCn: '狗可能会攻击。', tier: 'low' },
  { word: 'balance', phonetic: '/ˈbæləns/', meaning: 'n. 平衡', exampleEn: 'Keep your balance.', exampleCn: '保持平衡。', tier: 'low' },
  // 八年级下 (index 45-59)
  { word: 'believe', phonetic: '/bɪˈliːv/', meaning: 'v. 相信', exampleEn: 'I believe you.', exampleCn: '我相信你。', tier: 'high' },
  { word: 'borrow', phonetic: '/ˈbɒrəʊ/', meaning: 'v. 借', exampleEn: 'Can I borrow your pen?', exampleCn: '我可以借你的笔吗？', tier: 'high' },
  { word: 'choice', phonetic: '/tʃɔɪs/', meaning: 'n. 选择', exampleEn: 'Make a choice.', exampleCn: '做出选择。', tier: 'high' },
  { word: 'comfortable', phonetic: '/ˈkʌmftəbl/', meaning: 'adj. 舒适的', exampleEn: 'This chair is comfortable.', exampleCn: '这把椅子很舒适。', tier: 'high' },
  { word: 'complete', phonetic: '/kəmˈpliːt/', meaning: 'v. 完成', exampleEn: 'Complete the task.', exampleCn: '完成任务。', tier: 'high' },
  { word: 'condition', phonetic: '/kənˈdɪʃn/', meaning: 'n. 条件', exampleEn: 'Good condition.', exampleCn: '良好的条件。', tier: 'high' },
  { word: 'confident', phonetic: '/ˈkɒnfɪdənt/', meaning: 'adj. 自信的', exampleEn: 'Be confident.', exampleCn: '要自信。', tier: 'high' },
  { word: 'behave', phonetic: '/bɪˈheɪv/', meaning: 'v. 表现', exampleEn: 'Behave yourself.', exampleCn: '规矩点。', tier: 'mid' },
  { word: 'beyond', phonetic: '/bɪˈjɒnd/', meaning: 'prep. 超过', exampleEn: 'Beyond my expectation.', exampleCn: '超出我的预期。', tier: 'mid' },
  { word: 'capable', phonetic: '/ˈkeɪpəbl/', meaning: 'adj. 有能力的', exampleEn: 'She is very capable.', exampleCn: '她很有能力。', tier: 'mid' },
  { word: 'character', phonetic: '/ˈkærəktər/', meaning: 'n. 性格', exampleEn: 'He has a strong character.', exampleCn: '他性格坚强。', tier: 'mid' },
  { word: 'compare', phonetic: '/kəmˈpeər/', meaning: 'v. 比较', exampleEn: 'Compare the two.', exampleCn: '比较这两个。', tier: 'mid' },
  { word: 'cancel', phonetic: '/ˈkænsl/', meaning: 'v. 取消', exampleEn: 'The meeting was cancelled.', exampleCn: '会议被取消了。', tier: 'low' },
  { word: 'celebrate', phonetic: '/ˈselɪbreɪt/', meaning: 'v. 庆祝', exampleEn: 'Let\'s celebrate!', exampleCn: '让我们庆祝一下！', tier: 'low' },
  { word: 'challenge', phonetic: '/ˈtʃælɪndʒ/', meaning: 'n. 挑战', exampleEn: 'Accept the challenge.', exampleCn: '接受挑战。', tier: 'low' },
  // 九年级上 (index 60-74)
  { word: 'decide', phonetic: '/dɪˈsaɪd/', meaning: 'v. 决定', exampleEn: 'I decided to go.', exampleCn: '我决定去。', tier: 'high' },
  { word: 'develop', phonetic: '/dɪˈveləp/', meaning: 'v. 发展', exampleEn: 'Develop new skills.', exampleCn: '发展新技能。', tier: 'high' },
  { word: 'discuss', phonetic: '/dɪˈskʌs/', meaning: 'v. 讨论', exampleEn: 'Let\'s discuss it.', exampleCn: '让我们讨论一下。', tier: 'high' },
  { word: 'effective', phonetic: '/ɪˈfektɪv/', meaning: 'adj. 有效的', exampleEn: 'This method is effective.', exampleCn: '这个方法很有效。', tier: 'high' },
  { word: 'encourage', phonetic: '/ɪnˈkʌrɪdʒ/', meaning: 'v. 鼓励', exampleEn: 'Encourage each other.', exampleCn: '互相鼓励。', tier: 'high' },
  { word: 'environment', phonetic: '/ɪnˈvaɪrənmənt/', meaning: 'n. 环境', exampleEn: 'Protect the environment.', exampleCn: '保护环境。', tier: 'high' },
  { word: 'explain', phonetic: '/ɪkˈspleɪn/', meaning: 'v. 解释', exampleEn: 'Please explain.', exampleCn: '请解释。', tier: 'high' },
  { word: 'express', phonetic: '/ɪkˈspres/', meaning: 'v. 表达', exampleEn: 'Express yourself.', exampleCn: '表达你自己。', tier: 'high' },
  { word: 'damage', phonetic: '/ˈdæmɪdʒ/', meaning: 'n./v. 损害', exampleEn: 'The damage was serious.', exampleCn: '损害很严重。', tier: 'mid' },
  { word: 'discover', phonetic: '/dɪˈskʌvər/', meaning: 'v. 发现', exampleEn: 'I discovered a secret.', exampleCn: '我发现了一个秘密。', tier: 'mid' },
  { word: 'efficient', phonetic: '/ɪˈfɪʃnt/', meaning: 'adj. 高效的', exampleEn: 'Be more efficient.', exampleCn: '更高效一点。', tier: 'mid' },
  { word: 'explore', phonetic: '/ɪkˈsplɔːr/', meaning: 'v. 探索', exampleEn: 'Explore the world.', exampleCn: '探索世界。', tier: 'mid' },
  { word: 'electricity', phonetic: '/ɪˌlekˈtrɪsəti/', meaning: 'n. 电', exampleEn: 'Save electricity.', exampleCn: '节约用电。', tier: 'low' },
  { word: 'experiment', phonetic: '/ɪkˈsperɪmənt/', meaning: 'n. 实验', exampleEn: 'Do an experiment.', exampleCn: '做实验。', tier: 'low' },
  { word: 'fair', phonetic: '/feər/', meaning: 'adj. 公平的', exampleEn: 'It\'s not fair.', exampleCn: '这不公平。', tier: 'low' },
  // 九年级下 (index 75-89)
  { word: 'focus', phonetic: '/ˈfəʊkəs/', meaning: 'v. 集中', exampleEn: 'Focus on your work.', exampleCn: '专注于你的工作。', tier: 'high' },
  { word: 'freedom', phonetic: '/ˈfriːdəm/', meaning: 'n. 自由', exampleEn: 'Freedom of speech.', exampleCn: '言论自由。', tier: 'high' },
  { word: 'imagine', phonetic: '/ɪˈmædʒɪn/', meaning: 'v. 想象', exampleEn: 'Imagine the future.', exampleCn: '想象未来。', tier: 'high' },
  { word: 'improve', phonetic: '/ɪmˈpruːv/', meaning: 'v. 改进', exampleEn: 'Improve yourself.', exampleCn: '提升自己。', tier: 'high' },
  { word: 'manage', phonetic: '/ˈmænɪdʒ/', meaning: 'v. 管理', exampleEn: 'Manage your time.', exampleCn: '管理你的时间。', tier: 'high' },
  { word: 'necessary', phonetic: '/ˈnesəseri/', meaning: 'adj. 必要的', exampleEn: 'It is necessary.', exampleCn: '这是必要的。', tier: 'high' },
  { word: 'prevent', phonetic: '/prɪˈvent/', meaning: 'v. 预防', exampleEn: 'Prevent accidents.', exampleCn: '预防事故。', tier: 'high' },
  { word: 'inspire', phonetic: '/ɪnˈspaɪər/', meaning: 'v. 激励', exampleEn: 'Inspire others.', exampleCn: '激励他人。', tier: 'mid' },
  { word: 'opportunity', phonetic: '/ˌɒpəˈtjuːnəti/', meaning: 'n. 机会', exampleEn: 'Seize the opportunity.', exampleCn: '抓住机会。', tier: 'mid' },
  { word: 'patience', phonetic: '/ˈpeɪʃns/', meaning: 'n. 耐心', exampleEn: 'Have patience.', exampleCn: '要有耐心。', tier: 'mid' },
  { word: 'perform', phonetic: '/pəˈfɔːm/', meaning: 'v. 表演', exampleEn: 'Perform well.', exampleCn: '表现好。', tier: 'mid' },
  { word: 'prefer', phonetic: '/prɪˈfɜːr/', meaning: 'v. 更喜欢', exampleEn: 'I prefer tea.', exampleCn: '我更喜欢茶。', tier: 'mid' },
  { word: 'fortune', phonetic: '/ˈfɔːtʃuːn/', meaning: 'n. 财富', exampleEn: 'Make a fortune.', exampleCn: '发财。', tier: 'low' },
  { word: 'guilty', phonetic: '/ˈɡɪlti/', meaning: 'adj. 内疚的', exampleEn: 'I feel guilty.', exampleCn: '我感到内疚。', tier: 'low' },
  { word: 'quality', phonetic: '/ˈkwɒləti/', meaning: 'n. 质量', exampleEn: 'High quality.', exampleCn: '高质量。', tier: 'low' },
];

// 典型词的深度运用样例（搭配 / 词形 / 考点 / 三种题型），覆盖三档考频
const sampleWordExtras: Record<
  string,
  {
    collocations?: WordCollocation[];
    word_forms?: WordForm[];
    usage_note?: string;
    exercises?: WordExercise[];
  }
> = {
  // ---------- 高频核心 ----------
  decide: {
    collocations: [
      { en: 'decide to do sth', cn: '决定做某事' },
      { en: 'make a decision', cn: '做决定' },
    ],
    word_forms: [
      { form: 'decides', label: '第三人称单数', cn: '决定' },
      { form: 'decided', label: '过去式/过去分词', cn: '决定了' },
      { form: 'decision', label: 'n.', cn: '决定' },
      { form: 'decisive', label: 'adj.', cn: '果断的' },
    ],
    usage_note: 'decide 后接不定式（decide to do sth）；名词用 decision，形容词用 decisive；口语中常说 I can\'t decide.',
    exercises: [
      {
        type: 'context',
        sentence: 'We need to ___ whether to go on the trip next week.',
        cn: '我们得决定下周是否去旅行。',
        answer: 'decide',
        distractors: ['decision', 'decisive', 'deciding'],
        explanation: '此处缺谓语动词，用动词原形 decide。',
      },
      {
        type: 'transform',
        sentence: 'The head teacher ___ to cancel the meeting yesterday.',
        cn: '校长昨天决定取消会议。',
        answer: 'decided',
        prompt: 'decide',
        explanation: '句中有 yesterday，动作已完成，用过去式 decided。',
      },
      {
        type: 'collocation',
        sentence: 'We must ___ to set off early tomorrow.',
        cn: '我们必须决定明早出发。',
        answer: 'decide to do sth',
        prompt: '决定做某事',
        explanation: '固定搭配 decide to do sth：决定做某事。',
      },
    ],
  },
  advantage: {
    collocations: [
      { en: 'take advantage of', cn: '利用' },
      { en: 'have an advantage over', cn: '比……有优势' },
    ],
    word_forms: [
      { form: 'advantages', label: '复数', cn: '优势' },
      { form: 'advantageous', label: 'adj.', cn: '有利的' },
      { form: 'disadvantage', label: 'n.', cn: '缺点；不利条件' },
    ],
    usage_note: 'advantage 是可数名词；be advantageous to sb 表示“对某人有利的”；注意与 disadvantage（缺点）区分。',
    exercises: [
      {
        type: 'context',
        sentence: 'Speaking English is a big ___ when we look for a job.',
        cn: '找工作时，会英语是一个很大的优势。',
        answer: 'advantage',
        distractors: ['advantageous', 'advantages', 'disadvantage'],
        explanation: 'a big 后接可数名词 advantage（优势）。',
      },
      {
        type: 'collocation',
        sentence: 'We should ___ the sunny weather and go hiking.',
        cn: '我们应该利用晴朗的天气去徒步。',
        answer: 'take advantage of',
        prompt: '利用',
        explanation: '固定搭配 take advantage of：利用（某物/某条件）。',
      },
    ],
  },
  environment: {
    collocations: [
      { en: 'protect the environment', cn: '保护环境' },
      { en: 'environmental protection', cn: '环境保护' },
    ],
    word_forms: [
      { form: 'environments', label: '复数', cn: '环境' },
      { form: 'environmental', label: 'adj.', cn: '环境的' },
      { form: 'environmentalist', label: 'n.', cn: '环保主义者' },
    ],
    usage_note: 'environment 表示“环境”时通常与 the 连用；形容词用 environmental，如 environmental protection。',
    exercises: [
      {
        type: 'context',
        sentence: 'Everyone can play a part in protecting the ___.',
        cn: '人人都可以为保护环境尽一份力。',
        answer: 'environment',
        distractors: ['environmental', 'environmentalist', 'environments'],
        explanation: 'the ___ 与 protecting 搭配，用名词 environment。',
      },
      {
        type: 'transform',
        sentence: 'The school started an ___ club to protect the environment.',
        cn: '学校成立了一个环保俱乐部来保护环境。',
        answer: 'environmental',
        prompt: 'environment',
        explanation: '修饰名词 club 用形容词 environmental（环保的）。',
      },
      {
        type: 'collocation',
        sentence: 'It is everyone\'s duty to ___ the environment.',
        cn: '保护环境是每个人的责任。',
        answer: 'protect the environment',
        prompt: '保护环境',
        explanation: '高频搭配 protect the environment：保护环境。',
      },
    ],
  },
  // ---------- 中频进阶 ----------
  achieve: {
    collocations: [
      { en: 'achieve a goal', cn: '实现目标' },
      { en: 'achieve success', cn: '取得成功' },
    ],
    word_forms: [
      { form: 'achieves', label: '第三人称单数', cn: '实现' },
      { form: 'achieved', label: '过去式/过去分词', cn: '实现了' },
      { form: 'achievement', label: 'n.', cn: '成就' },
    ],
    usage_note: 'achieve 强调“经过努力实现目标”；名词为 achievement（成就），常见搭配 achieve a goal / achieve success。',
    exercises: [
      {
        type: 'context',
        sentence: 'She worked hard to ___ her goal of becoming a teacher.',
        cn: '她努力工作以实现成为教师的目标。',
        answer: 'achieve',
        distractors: ['achievement', 'achieving', 'achieved'],
        explanation: 'to 后接动词原形 achieve。',
      },
      {
        type: 'transform',
        sentence: 'Through years of practice, he finally ___ his dream.',
        cn: '经过多年的练习，他终于实现了梦想。',
        answer: 'achieved',
        prompt: 'achieve',
        explanation: '动作已经完成，用过去式 achieved。',
      },
    ],
  },
  ancient: {
    collocations: [
      { en: 'an ancient civilization', cn: '一个古老的文明' },
      { en: 'ancient history', cn: '古代史' },
    ],
    word_forms: [
      { form: 'ancient', label: 'adj.', cn: '古代的；古老的' },
      { form: 'anciently', label: 'adv.', cn: '在古代；远古地' },
    ],
    usage_note: 'ancient 强调年代久远，比 old 语气更重；the ancient world 指“古代世界”。',
    exercises: [
      {
        type: 'context',
        sentence: 'We visited an ___ temple that was built over 1,000 years ago.',
        cn: '我们参观了一座建于一千多年前的古庙。',
        answer: 'ancient',
        distractors: ['anciently', 'century', 'modern'],
        explanation: 'an ___ + 名词，用形容词 ancient。',
      },
      {
        type: 'transform',
        sentence: 'This is one of the most ______ buildings in the whole country.',
        cn: '这是全国最古老的建筑之一。',
        answer: 'ancient',
        prompt: 'ancient',
        explanation: 'the most 后接形容词原级 ancient（最古老的）。',
      },
    ],
  },
  // ---------- 低频阅读 ----------
  ferry: {
    collocations: [
      { en: 'take a ferry', cn: '乘渡船' },
      { en: 'by ferry', cn: '乘渡船（交通方式）' },
    ],
    word_forms: [
      { form: 'ferries', label: '复数/第三人称单数', cn: '渡船；渡运' },
      { form: 'ferried', label: '过去式', cn: '用渡船运送' },
    ],
    usage_note: 'ferry 既可作名词“渡船”，也可作动词“渡运”；常用 take a ferry / by ferry。',
    exercises: [
      {
        type: 'context',
        sentence: 'We took a ___ across the river because the bridge was closed.',
        cn: '因为桥封闭了，我们乘渡船过河。',
        answer: 'ferry',
        distractors: ['ferries', 'ferried', 'ferryman'],
        explanation: 'took a ___ 用单数名词 ferry（渡船）。',
      },
      {
        type: 'collocation',
        sentence: 'We went to the island ___ a small ferry.',
        cn: '我们乘一艘小渡船去了岛上。',
        answer: 'by ferry',
        prompt: '乘渡船',
        explanation: 'by ferry 表示交通方式“乘渡船”。',
      },
    ],
  },
  fortune: {
    collocations: [
      { en: 'make a fortune', cn: '发财' },
      { en: 'a fortune teller', cn: '算命先生' },
    ],
    word_forms: [
      { form: 'fortunes', label: '复数', cn: '财富；运气' },
      { form: 'fortunate', label: 'adj.', cn: '幸运的' },
      { form: 'fortunately', label: 'adv.', cn: '幸运地' },
    ],
    usage_note: 'fortune 表示“大笔财富”时可数（a fortune）；fortunately 是常用副词“幸运地”。',
    exercises: [
      {
        type: 'context',
        sentence: 'He made a ___ in the business and became rich.',
        cn: '他经商赚了大钱，变得富有。',
        answer: 'fortune',
        distractors: ['fortunate', 'fortunately', 'fortunes'],
        explanation: 'make a ___ 是固定搭配，指“发财”。',
      },
      {
        type: 'transform',
        sentence: '___, no one was hurt in the accident.',
        cn: '幸运的是，事故中无人受伤。',
        answer: 'Fortunately',
        prompt: 'fortunately',
        explanation: '句首用副词 Fortunately（幸运地）。',
      },
    ],
  },
  guilty: {
    collocations: [
      { en: 'feel guilty', cn: '感到内疚' },
      { en: 'be guilty of', cn: '犯……罪；有……过错' },
    ],
    word_forms: [
      { form: 'guilt', label: 'n.', cn: '内疚；罪责' },
      { form: 'guiltily', label: 'adv.', cn: '内疚地' },
    ],
    usage_note: 'be guilty of 后接名词或动名词；feel guilty about 表示“为……感到内疚”。',
    exercises: [
      {
        type: 'context',
        sentence: 'I felt ___ about breaking my promise to her.',
        cn: '因为违背了对她的承诺，我感到内疚。',
        answer: 'guilty',
        distractors: ['guilt', 'guiltily', 'fortune'],
        explanation: 'felt ___ about 是固定搭配，意为“因……感到内疚”。',
      },
    ],
  },
  quality: {
    collocations: [
      { en: 'quality of life', cn: '生活质量' },
      { en: 'high quality', cn: '高质量' },
    ],
    word_forms: [
      { form: 'qualify', label: 'v.', cn: '（使）合格' },
      { form: 'qualified', label: 'adj.', cn: '合格的' },
      { form: 'qualification', label: 'n.', cn: '资格' },
    ],
    usage_note: 'quality 是名词“质量”，对应动词 qualify（使合格）与名词 qualification（资格）。',
    exercises: [
      {
        type: 'context',
        sentence: 'This shop sells clothes of the highest ___.',
        cn: '这家商店出售质量最高的衣服。',
        answer: 'quality',
        distractors: ['quantity', 'qualify', 'qualified'],
        explanation: 'the highest 后接名词 quality（质量）。',
      },
    ],
  },
};

// POST - initialize sample data
export async function POST(request: Request) {
  try {
    const db = getDB();
    const body = await request.json().catch(() => ({}));
    const forceReset = body.forceReset === true;

    // Check if data already exists
    const existingSemesters = await db
      .prepare('SELECT id FROM semesters LIMIT 1')
      .first();

    if (existingSemesters && !forceReset) {
      return NextResponse.json({ 
        message: 'Data already initialized',
        semesters: 1 
      });
    }

    // If force reset, delete old data
    if (forceReset && existingSemesters) {
      // Delete in correct order (progress -> words -> semesters)
      await db.prepare('DELETE FROM study_stats').run();
      await db.prepare('DELETE FROM user_progress').run();
      await db.prepare('DELETE FROM vocab_words').run();
      await db.prepare('DELETE FROM semesters').run();
    }

    // Insert semesters
    let semesterCount = 0;
    const insertedSemesterIds: number[] = [];

    for (const semester of sampleSemesters) {
      const result = await db
        .prepare('INSERT INTO semesters (name, slug, description, "order", is_active) VALUES (?, ?, ?, ?, 1) RETURNING id')
        .bind(semester.name, semester.slug, semester.description, semester.order)
        .first();
      
      if (result) {
        insertedSemesterIds.push((result as any).id);
        semesterCount++;
      }
    }

    // Insert words for each semester (15 words per semester)
    let wordCount = 0;
    const wordsPerSemester = 15;
    
    for (let i = 0; i < insertedSemesterIds.length; i++) {
      const semesterId = insertedSemesterIds[i];
      const startIndex = i * wordsPerSemester;
      const semesterWords = sampleWords.slice(startIndex, startIndex + wordsPerSemester);

      for (let idx = 0; idx < semesterWords.length; idx++) {
        const w = semesterWords[idx];
        const extra = sampleWordExtras[w.word];
        await db
          .prepare(`
            INSERT INTO vocab_words (
              semester_id, word, phonetic, meaning, example_en, example_cn, "order",
              tier, collocations, word_forms, usage_note, exercises
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `)
          .bind(
            semesterId,
            w.word,
            w.phonetic,
            w.meaning,
            w.exampleEn,
            w.exampleCn,
            idx,
            w.tier,
            extra?.collocations && extra.collocations.length > 0 ? JSON.stringify(extra.collocations) : null,
            extra?.word_forms && extra.word_forms.length > 0 ? JSON.stringify(extra.word_forms) : null,
            extra?.usage_note ?? null,
            extra?.exercises && extra.exercises.length > 0 ? JSON.stringify(extra.exercises) : null
          )
          .run();
        wordCount++;
      }
    }

    return NextResponse.json({ 
      success: true, 
      semesters: semesterCount,
      words: wordCount 
    });
  } catch (error) {
    console.error('Error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
