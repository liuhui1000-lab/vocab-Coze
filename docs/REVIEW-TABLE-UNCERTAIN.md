# 手册提取 uncertain_fields 人工复核总表

生成：2026-12-29，来源 tmp-handbook/master-batch-*.json（13 批 3218 条）。对象 107 / 唯一词头 102。

判定口径：仅 tip_text 不确定 → 点拨只浓缩进 usage_note，不影响词头/释义/题面，视为已核对；仅音标不确定 → 已人工补写；pos_meanings 不确定 → 对照线上释义，完整则标已核对，否则待人工确认。

| 词头 | 板块 | 线上 | uncertain 字段 | 处理状态 |
|---|---|---|---|---|
| after | unit1 | sid undefined / high | pos_meanings, phrases_raw, synonyms, antonyms | 已核对（线上释义完整） |
| age | unit1 | sid undefined / high | pos_meanings | 已核对（线上释义完整） |
| almost | unit1 | sid undefined / high | pos_meanings | 已核对（线上释义完整） |
| although/though | unit1 | 已拆分入库（although / though） | word, phonetic| 已核对（斜杠双词头按 expandSlashHeads 拆为两条独立词条） |
| amount | unit1 | sid undefined / high | tip_text | 已核对（点拨仅浓缩进 note，不入题面） |
| anything | unit1 | sid undefined / high | examples | 已核对（线上释义完整） |
| because | unit1 | sid undefined / high | tip_text | 已核对（点拨仅浓缩进 note，不入题面） |
| become | unit1 | sid undefined / high | tip_text | 已核对（点拨仅浓缩进 note，不入题面） |
| below | unit1 | sid undefined / high | tip_text | 已核对（点拨仅浓缩进 note，不入题面） |
| best | unit1 | sid undefined / high | pos_meanings | 已核对（线上释义完整） |
| boring | unit1 | sid undefined / high | tip_text | 已核对（点拨仅浓缩进 note，不入题面） |
| borrow | unit1 | sid undefined / high | tip_text | 已核对（点拨仅浓缩进 note，不入题面） |
| both | unit1 | sid undefined / high | tip_text | 已核对（点拨仅浓缩进 note，不入题面） |
| bring | unit1 | sid undefined / high | tip_text | 已核对（点拨仅浓缩进 note，不入题面） |
| but | unit1 | sid undefined / high | tip_text | 已核对（点拨仅浓缩进 note，不入题面） |
| buy | unit1 | sid undefined / high | tip_text | 已核对（点拨仅浓缩进 note，不入题面） |
| can | unit1 | sid undefined / high | pos_meanings | 已核对（线上释义完整） |
| chicken | unit1 | sid undefined / high | tip_text | 已核对（点拨仅浓缩进 note，不入题面） |
| Christmas | unit1 | sid undefined / high | tip_text | 已核对（点拨仅浓缩进 note，不入题面） |
| clear | unit1 | sid undefined / high | tip_text | 已核对（点拨仅浓缩进 note，不入题面） |
| clothes | unit1 | sid undefined / high | tip_text | 已核对（点拨仅浓缩进 note，不入题面） |
| cloudy | unit1 | sid undefined / high | tip_text | 已核对（点拨仅浓缩进 note，不入题面） |
| consider | unit1 | sid undefined / high | tip_text | 已核对（点拨仅浓缩进 note，不入题面） |
| early | unit1 | sid undefined / high | tip_text | 已核对（点拨仅浓缩进 note，不入题面） |
| electricity | unit1 | sid undefined / mid | phonetic | 已补（音标已人工填写） |
| England | unit1 | sid undefined / mid | forms_raw | 已核对（线上释义完整） |
| Europe | unit1 | sid undefined / low | forms_raw | 已核对（线上释义完整） |
| everybody / *everyone | unit1 | 已拆分入库（everybody / everyone） | word, phonetic, examples| 已核对（斜杠双词头按 expandSlashHeads 拆为两条独立词条） |
| everything | unit1 | sid undefined / high | pos_meanings | 已核对（线上释义完整） |
| exam | unit1 | sid undefined / high | word, phonetic | 已核对（线上释义完整） |
| excuse | unit1 | sid undefined / high | phonetic | 已补（音标已人工填写） |
| experience | unit1 | sid undefined / high | examples | 已核对（线上释义完整） |
| fall | unit1 | sid undefined / high | examples | 已核对（线上释义完整） |
| father | unit1 | sid undefined / high | phonetic | 已补（音标已人工填写） |
| favour | unit1 | sid undefined / mid | forms_raw | 已核对（线上释义完整） |
| favourite | unit1 | sid undefined / high | grammar_hint | 已核对（线上释义完整） |
| ferry | unit1 | sid undefined / low | examples | 已核对（线上释义完整） |
| fit | unit1 | sid undefined / mid | grammar_hint | 已核对（线上释义完整） |
| for | unit1 | sid undefined / high | pos_meanings | 已核对（线上释义完整） |
| from | unit1 | sid undefined / high | pos_meanings | 已核对（线上释义完整） |
| get | unit1 | sid undefined / high | pos_meanings, grammar_hint | 已核对（线上释义完整） |
| grow | unit1 | sid undefined / high | pos_meanings | 已核对（线上释义完整） |
| hold | unit1 | sid undefined / high | pos_meanings | 已核对（线上释义完整） |
| how | unit1 | sid undefined / high | pos_meanings | 已核对（线上释义完整） |
| somebody/someone | unit1 | 已拆分入库（somebody / someone） | word| 已核对（斜杠双词头按 expandSlashHeads 拆为两条独立词条） |
| touch | unit1 | sid undefined / high | textbook_unit | 已核对（线上释义完整） |
| living conditions | unit4 | sid undefined / mid | phrase_extra | 已核对（线上释义完整） |
| New York | appendix | sid undefined / low | 词头未标注词性 n. | 已核对（线上释义完整） |
| Tomb-sweeping Day | appendix | sid undefined / low | 例句作 Tomb-Sweeping Day（大写 S），与词头大小写不一致 | 已核对（线上释义完整） |
| the Changjiang River (The Yangtze River) | appendix | sid undefined / low | 词头与例句首冠词大小写不一致 | 已核对（线上释义完整） |
| qipao | appendix | sid undefined / low | 词头与例句首字母大小写不一致 | 已核对（线上释义完整） |
| bleed | appendix | sid undefined / high | appendix 无例句 | 已核对（线上释义完整） |
| I | appendix | sid undefined / high | appendix 无例句, appendix 无音标 | 已核对（线上释义完整） |
| he | appendix | sid undefined / high | appendix 无例句, appendix 无音标 | 已核对（线上释义完整） |
| it | appendix | sid undefined / high | appendix 无例句, appendix 无音标 | 已核对（线上释义完整） |
| its | appendix | sid undefined / high | appendix 无例句, appendix 无音标 | 已核对（线上释义完整） |
| my | appendix | sid undefined / high | appendix 无例句, appendix 无音标 | 已核对（线上释义完整） |
| our | appendix | sid undefined / high | appendix 无例句, appendix 无音标 | 已核对（线上释义完整） |
| she | appendix | sid undefined / high | appendix 无例句, appendix 无音标 | 已核对（线上释义完整） |
| their | appendix | sid undefined / high | appendix 无例句, appendix 无音标 | 已核对（线上释义完整） |
| they | appendix | sid undefined / high | appendix 无例句, appendix 无音标 | 已核对（线上释义完整） |
| we | appendix | sid undefined / high | appendix 无例句, appendix 无音标 | 已核对（线上释义完整） |
| you | appendix | sid undefined / high | appendix 无例句, appendix 无音标 | 已核对（线上释义完整） |
| your | appendix | sid undefined / high | appendix 无例句, appendix 无音标 | 已核对（线上释义完整） |
| eighteen | appendix | sid undefined / high | appendix 无例句, appendix 无音标 | 已核对（线上释义完整） |
| eighteenth | appendix | sid undefined / high | appendix 无例句, appendix 无音标 | 已核对（线上释义完整） |
| eighth | appendix | sid undefined / high | appendix 无例句, appendix 无音标 | 已核对（线上释义完整） |
| eleventh | appendix | sid undefined / high | appendix 无例句, appendix 无音标 | 已核对（线上释义完整） |
| fourteenth | appendix | sid undefined / high | appendix 无例句, appendix 无音标 | 已核对（线上释义完整） |
| herself | appendix | sid undefined / high | appendix 无例句, appendix 无音标 | 已核对（线上释义完整） |
| nineteen | appendix | sid undefined / high | appendix 无例句, appendix 无音标 | 已核对（线上释义完整） |
| nineteenth | appendix | sid undefined / high | appendix 无例句, appendix 无音标 | 已核对（线上释义完整） |
| ninth | appendix | sid undefined / high | appendix 无例句, appendix 无音标 | 已核对（线上释义完整） |
| seventeen | appendix | sid undefined / high | appendix 无例句, appendix 无音标 | 已核对（线上释义完整） |
| seventeenth | appendix | sid undefined / high | appendix 无例句, appendix 无音标 | 已核对（线上释义完整） |
| seventh | appendix | sid undefined / high | appendix 无例句, appendix 无音标 | 已核对（线上释义完整） |
| sixteenth | appendix | sid undefined / high | appendix 无例句, appendix 无音标 | 已核对（线上释义完整） |
| tenth | appendix | sid undefined / high | appendix 无例句, appendix 无音标 | 已核对（线上释义完整） |
| thirteenth | appendix | sid undefined / high | appendix 无例句, appendix 无音标 | 已核对（线上释义完整） |
| twelfth | appendix | sid undefined / high | appendix 无例句, appendix 无音标 | 已核对（线上释义完整） |
| twentieth | appendix | sid undefined / high | appendix 无例句, appendix 无音标 | 已核对（线上释义完整） |
| twenty | appendix | sid undefined / high | appendix 无例句, appendix 无音标 | 已核对（线上释义完整） |
| yourself | appendix | sid undefined / high | appendix 无例句, appendix 无音标 | 已核对（线上释义完整） |
| yourselves | appendix | sid undefined / high | appendix 无例句, appendix 无音标 | 已核对（线上释义完整） |
| billionth | appendix | sid undefined / high | appendix 无例句, appendix 无音标 | 已核对（线上释义完整） |
| eightieth | appendix | sid undefined / high | appendix 无例句, appendix 无音标 | 已核对（线上释义完整） |
| eighty | appendix | sid undefined / high | appendix 无例句, appendix 无音标 | 已核对（线上释义完整） |
| fiftieth | appendix | sid undefined / high | appendix 无例句, appendix 无音标 | 已核对（线上释义完整） |
| fifty | appendix | sid undefined / high | appendix 无例句, appendix 无音标 | 已核对（线上释义完整） |
| fortieth | appendix | sid undefined / high | appendix 无例句, appendix 无音标 | 已核对（线上释义完整） |
| forty | appendix | sid undefined / high | appendix 无例句, appendix 无音标 | 已核对（线上释义完整） |
| hundredth | appendix | sid undefined / high | appendix 无例句, appendix 无音标 | 已核对（线上释义完整） |
| millionth | appendix | sid undefined / high | appendix 无例句, appendix 无音标 | 已核对（线上释义完整） |
| ninetieth | appendix | sid undefined / high | appendix 无例句, appendix 无音标 | 已核对（线上释义完整） |
| ninety | appendix | sid undefined / high | appendix 无例句, appendix 无音标 | 已核对（线上释义完整） |
| seventieth | appendix | sid undefined / high | appendix 无例句, appendix 无音标 | 已核对（线上释义完整） |
| seventy | appendix | sid undefined / high | appendix 无例句, appendix 无音标 | 已核对（线上释义完整） |
| sixtieth | appendix | sid undefined / high | appendix 无例句, appendix 无音标 | 已核对（线上释义完整） |
| sixty | appendix | sid undefined / high | appendix 无例句, appendix 无音标 | 已核对（线上释义完整） |
| thirtieth | appendix | sid undefined / high | appendix 无例句, appendix 无音标 | 已核对（线上释义完整） |
| thirty | appendix | sid undefined / high | appendix 无例句, appendix 无音标 | 已核对（线上释义完整） |
| thousandth | appendix | sid undefined / high | appendix 无例句, appendix 无音标 | 已核对（线上释义完整） |
