#!/usr/bin/env node
// 阶段 1 导入后抽检：三档字段落库、增强字段、老词语义未被误清、新分类可见
const base = process.env.VOCA_BASE || 'https://voca.yq-info.com.cn';

async function words(sid) {
  const res = await fetch(`${base}/api/vocab?semesterId=${sid}`);
  const data = await res.json();
  const list = Array.isArray(data) ? data : data.words || data.data || [];
  return list;
}

const sid6 = await words(6);
const sid14 = await words(14);
const sid15 = await words(15);

const pick = (list, w) => list.find((x) => x.word === w);
const show = (tag, x) => {
  if (!x) { console.log(`${tag}: 未找到`); return; }
  console.log(`${tag}: tier=${x.tier} meaning="${String(x.meaning).slice(0, 24)}" col=${(x.collocations || []).length} wf=${(x.word_forms || []).length} note=${x.usage_note ? 'Y' : 'N'} exq=${(x.exercises || []).length} phonetic=${x.phonetic ?? 'null'} example_en=${x.example_en ? 'Y' : 'N'}`);
};

console.log('== sid6 六年级（老词增强 + 新词）==');
show('another(老词,应有col增强)', pick(sid6, 'another'));
show('ability(老词,语义不应被清)', pick(sid6, 'ability'));
show('about(老词)', pick(sid6, 'about'));
show('another 语义抽查: ', pick(sid6, 'another'));

console.log('== sid14 六年级新教材（手册收录词带 handbook tier）==');
show('ball', pick(sid14, 'ball'));
show('basket', pick(sid14, 'basket'));

console.log('== sid15 考纲补录（真新增词）==');
console.log('sid15 词数:', sid15.length);
show('and', pick(sid15, 'and'));
show('anybody', pick(sid15, 'anybody'));
show('beautiful', pick(sid15, 'beautiful'));

console.log('== 三档分布抽查（sid6 / sid15）==');
const dist = (list) => {
  const d = { high: 0, mid: 0, low: 0, other: 0 };
  for (const w of list) d[w.tier] = (d[w.tier] || 0) + 1;
  return d;
};
console.log('sid6:', JSON.stringify(dist(sid6)));
console.log('sid15:', JSON.stringify(dist(sid15)));