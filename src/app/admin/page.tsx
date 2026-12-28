'use client';

import { useState, useEffect, useMemo } from 'react';
import { getStudyDayString } from '@/lib/vocab-utils';
import { TierBadge } from '@/components/study/TierBadge';
import {
  TIER_CONFIG,
  WORD_TIERS,
  formatCollocationsText,
  formatWordFormsText,
  parseCollocationsText,
  parseWordFormsText,
  normalizeTier,
  type WordTier,
} from '@/lib/vocab-schema';
import type { VocabWord } from '@/lib/types';

interface User {
  id: number;
  username: string;
  is_admin: boolean;
  created_at: string;
  last_login_at: string | null;
}

interface Semester {
  id: number;
  name: string;
  slug: string;
  description?: string | null;
  order?: number;
  is_active?: boolean;
  wordCount?: number;
}

// 复用统一词条类型（含 tier / collocations / word_forms / usage_note / exercises）
type Word = VocabWord;

interface UserOverview {
  username: string;
  total_new: number;
  total_review: number;
  last_study: string | null;
  learned_words: number;
  due_today: number;
  penalty_words: number;
}

// ==================== 导入 / 导出工具 ====================

/** 空表单初始值（新增/编辑弹窗共用） */
const EMPTY_WORD_FORM = {
  word: '',
  phonetic: '',
  meaning: '',
  example_en: '',
  example_cn: '',
  tier: 'high' as WordTier,
  collocationsText: '',
  wordFormsText: '',
  usage_note: '',
  exercisesJson: '',
};

/** 宽松解析数组字段：兼容 D1 中存为 JSON 字符串与已反序列化为数组两种形态 */
function parseMaybeJsonArray(raw: unknown): any[] {
  if (Array.isArray(raw)) return raw;
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

/** 统计某个扩展字段的条目数（搭配 / 词形 / 练习题角标） */
function countExtended(word: Word, key: 'collocations' | 'word_forms' | 'exercises'): number {
  return parseMaybeJsonArray((word as any)[key]).length;
}

/** 把词表行转换为标准导入格式（w/p/m/ex/exc + t/col/wf/note/exq），可被后台与离线工具直接消费 */
function toExportWord(row: any) {
  return {
    w: String(row?.word ?? ''),
    p: row?.phonetic ?? '',
    m: String(row?.meaning ?? ''),
    ex: row?.example_en ?? '',
    exc: row?.example_cn ?? '',
    t: normalizeTier(row?.tier ?? row?.t, 'high'),
    col: parseMaybeJsonArray(row?.collocations ?? row?.col),
    wf: parseMaybeJsonArray(row?.word_forms ?? row?.wordForms ?? row?.wf),
    note: row?.usage_note ?? row?.note ?? '',
    exq: parseMaybeJsonArray(row?.exercises ?? row?.exq),
  };
}

/**
 * 导入解析器：
 * 1) 优先标准 JSON.parse（支持多行嵌套 collocations / word_forms / exercises，也支持 { words: [...] }）；
 * 2) 失败回落到历史逐行 JS 对象字面量格式（assets/vocab_fixed.txt，键名可不带引号），保持 100% 兼容。
 */
function parseImportPayload(rawText: string): { words: any[]; error?: string } {
  const trimmed = rawText.trim();
  if (!trimmed) return { words: [], error: '请输入单词数据' };

  // ---------- 1) 标准 JSON ----------
  try {
    const parsed = JSON.parse(trimmed);
    let list: any[] | null = null;
    if (Array.isArray(parsed)) {
      list = parsed;
    } else if (parsed && typeof parsed === 'object' && Array.isArray((parsed as any).words)) {
      list = (parsed as any).words;
    }

    if (list) {
      if (list.length === 0) return { words: [], error: '没有找到有效的单词数据' };
      const invalidWords: string[] = [];
      list.forEach((w: any, idx: number) => {
        const word = w?.w || w?.word;
        const meaning = w?.m || w?.meaning;
        if (!word || !meaning) {
          invalidWords.push('第' + (idx + 1) + '个: ' + (word || '(缺少单词)'));
        }
      });
      if (invalidWords.length > 0) {
        return {
          words: [],
          error: '缺少必填字段: ' + invalidWords.slice(0, 3).join(', ') + (invalidWords.length > 3 ? '...' : ''),
        };
      }
      return { words: list };
    }
  } catch {
    // JSON 解析失败 → 继续尝试历史逐行格式
  }

  // ---------- 2) 历史逐行 JS 对象字面量格式 ----------
  const lines = trimmed.split(/\r?\n/).filter((l) => l.trim());
  const words: any[] = [];

  // 第一步：检查重复字段等常见问题
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineNum = i + 1;

    const fieldMatches = line.match(/\b(w|p|m|ex|exc)\s*:/g);
    if (fieldMatches) {
      const fieldCounts: Record<string, number> = {};
      fieldMatches.forEach((f) => {
        const fieldName = f.replace(/\s*:/, '').trim();
        fieldCounts[fieldName] = (fieldCounts[fieldName] || 0) + 1;
      });
      for (const [field, count] of Object.entries(fieldCounts)) {
        if (count > 1) {
          return {
            words: [],
            error: '第 ' + lineNum + ' 行错误: 字段 "' + field + '" 重复出现\n\n' + line.trim(),
          };
        }
      }
    }
  }

  // 第二步：逐行解析
  const errors: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineNum = i + 1;

    // 清理行尾逗号
    const cleanLine = line.trim().replace(/,\s*$/, '');

    // 跳过数组括号
    if (cleanLine === '[' || cleanLine === ']') continue;
    if (!cleanLine.startsWith('{')) continue;

    try {
      const obj = new Function('return ' + cleanLine)();
      if (obj && typeof obj === 'object') {
        words.push(obj);
      }
    } catch (e) {
      errors.push('第 ' + lineNum + ' 行: ' + (e as Error).message + '\n"' + line.trim().substring(0, 70) + '..."');
    }
  }

  if (errors.length > 0) {
    return {
      words: [],
      error:
        '解析失败:\n\n' +
        errors.slice(0, 2).join('\n\n') +
        (errors.length > 2 ? '\n\n...还有 ' + (errors.length - 2) + ' 个错误' : ''),
    };
  }

  if (words.length === 0) {
    return { words: [], error: '没有找到有效的单词数据' };
  }

  // 检查必填字段
  const invalidWords: string[] = [];
  words.forEach((w: any, idx: number) => {
    const word = w.w || w.word;
    const meaning = w.m || w.meaning;
    if (!word || !meaning) {
      invalidWords.push('第' + (idx + 1) + '个: ' + (word || '(缺少单词)'));
    }
  });

  if (invalidWords.length > 0) {
    return {
      words: [],
      error: '缺少必填字段: ' + invalidWords.slice(0, 3).join(', ') + (invalidWords.length > 3 ? '...' : ''),
    };
  }

  return { words };
}

/** 把表单状态转成后端提交用的词条对象（搭配/词形转结构化数组，练习题做 JSON 校验） */
function buildWordPayload(form: typeof EMPTY_WORD_FORM): { payload: any; error?: string } {
  const exercisesText = form.exercisesJson.trim();
  let exercises: any[] = [];

  if (exercisesText) {
    try {
      const parsed = JSON.parse(exercisesText);
      if (!Array.isArray(parsed)) {
        return { payload: null, error: '练习题 JSON 必须是数组，例如 [{"type":"context","sentence":"He ___ here.","answer":"is"}]' };
      }
      exercises = parsed;
    } catch (e) {
      return { payload: null, error: '练习题 JSON 解析失败：' + (e as Error).message };
    }
  }

  return {
    payload: {
      word: form.word.trim(),
      phonetic: form.phonetic.trim() || undefined,
      meaning: form.meaning.trim(),
      example_en: form.example_en.trim() || undefined,
      example_cn: form.example_cn.trim() || undefined,
      tier: form.tier,
      collocations: parseCollocationsText(form.collocationsText),
      word_forms: parseWordFormsText(form.wordFormsText),
      usage_note: form.usage_note.trim(),
      exercises,
    },
  };
}

export default function AdminPage() {
  const [currentUser, setCurrentUser] = useState<{ id: number; username: string; isAdmin: boolean } | null>(null);
  const [inputUsername, setInputUsername] = useState('');
  const [inputPassword, setInputPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  
  const [activeTab, setActiveTab] = useState<'vocab' | 'words' | 'users' | 'profile'>('vocab');
  const [users, setUsers] = useState<User[]>([]);
  const [overviewMap, setOverviewMap] = useState<Record<string, UserOverview>>({});
  const [totalWords, setTotalWords] = useState(0);
  const [semesters, setSemesters] = useState<Semester[]>([]);
  const [selectedSemester, setSelectedSemester] = useState<number | null>(null);
  const [vocabJson, setVocabJson] = useState('');
  const [clearExisting, setClearExisting] = useState(false);
  const [showCreateSemester, setShowCreateSemester] = useState(false);
  const [editingSemester, setEditingSemester] = useState<Semester | null>(null);
  const [semesterForm, setSemesterForm] = useState({
    name: '',
    slug: '',
    description: ''
  });
  
  // 单词列表管理
  const [words, setWords] = useState<Word[]>([]);
  const [selectedWordSemester, setSelectedWordSemester] = useState<number | null>(null);
  const [editingWord, setEditingWord] = useState<Word | null>(null);
  const [showCreateWord, setShowCreateWord] = useState(false);
  const [wordForm, setWordForm] = useState({ ...EMPTY_WORD_FORM });
  const [showAdvancedWordForm, setShowAdvancedWordForm] = useState(false);
  const [wordSearch, setWordSearch] = useState('');
  // 考频筛选与批量选择
  const [tierFilter, setTierFilter] = useState<'all' | WordTier>('all');
  const [selectedWordIds, setSelectedWordIds] = useState<Set<number>>(new Set());
  
  // 编辑用户
  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [editUsername, setEditUsername] = useState('');
  const [editPassword, setEditPassword] = useState('');
  
  // 创建新用户
  const [showCreateUser, setShowCreateUser] = useState(false);
  const [newUsername, setNewUsername] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newIsAdmin, setNewIsAdmin] = useState(false);
  
  // 修改当前管理员密码
  const [currentPassword, setCurrentPassword] = useState('');
  const [newAdminPassword, setNewAdminPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [loading, setLoading] = useState(false);

  // 检查登录状态：优先验证服务端会话 cookie（30 天有效），
  // 本地存储仅作 UI 记忆；会话失效（过期/被改密码清空）时回到登录界面。
  useEffect(() => {
    (async () => {
      try {
        const res = await fetch('/api/auth/session');
        if (res.ok) {
          const data = await res.json();
          if (data.authenticated && data.user?.isAdmin) {
            setCurrentUser(data.user);
            localStorage.setItem('vocab_admin_user', JSON.stringify(data.user));
            return;
          }
        }
      } catch {
        // 网络错误时退回本地记忆
        const saved = localStorage.getItem('vocab_admin_user');
        if (saved) {
          try {
            const user = JSON.parse(saved);
            if (user.isAdmin) setCurrentUser(user);
          } catch {}
        }
        return;
      }
      localStorage.removeItem('vocab_admin_user');
      localStorage.removeItem('vocab_username');
    })();
  }, []);

  // 加载用户列表和分类
  useEffect(() => {
    if (currentUser?.isAdmin) {
      loadUsers();
      loadOverview();
      loadSemesters();
    }
  }, [currentUser]);

  const loadUsers = async () => {
    try {
      const res = await fetch(`/api/user?action=list&admin=${encodeURIComponent(currentUser!.username)}`);
      const data = await res.json();
      if (data.users) {
        setUsers(data.users);
      }
    } catch (e) {
      showMessage('error', '加载用户列表失败');
    }
  };

  // 加载学情概览（累计新学/复习、已学词数、今日到期、惩罚中、最近学习）
  const loadOverview = async () => {
    try {
      const today = getStudyDayString();
      const res = await fetch(`/api/admin/overview?adminUsername=${encodeURIComponent(currentUser!.username)}&today=${today}`);
      const data = await res.json();
      if (data.overview) {
        const map: Record<string, UserOverview> = {};
        for (const o of data.overview) {
          map[o.username] = o;
        }
        setOverviewMap(map);
        setTotalWords(data.totalWords || 0);
      }
    } catch {
      // 学情概览是辅助信息，加载失败不阻塞用户列表
    }
  };

  const loadSemesters = async () => {
    try {
      const res = await fetch('/api/semesters');
      const data = await res.json();
      if (data.semesters) {
        const semestersWithCount = await Promise.all(
          data.semesters.map(async (s: Semester) => {
            try {
              const vocabRes = await fetch(`/api/vocab/${s.id}`);
              const vocabData = await vocabRes.json();
              return { ...s, wordCount: vocabData.words?.length || 0 };
            } catch {
              return { ...s, wordCount: 0 };
            }
          })
        );
        setSemesters(semestersWithCount);
      }
    } catch (e) {
      showMessage('error', '加载分类失败');
    }
  };

  // 加载单词列表
  const loadWords = async (semesterId: number) => {
    try {
      const res = await fetch(`/api/admin/vocab?semesterId=${semesterId}`);
      const data = await res.json();
      if (data.words) {
        setWords(data.words);
      }
      setSelectedWordIds(new Set());
    } catch (e) {
      showMessage('error', '加载单词列表失败');
    }
  };

  // 当前分类的三档词数统计
  const tierCounts = useMemo(() => {
    const counts: Record<WordTier, number> = { high: 0, mid: 0, low: 0 };
    for (const w of words) {
      counts[normalizeTier(w.tier, 'high')] += 1;
    }
    return counts;
  }, [words]);

  // 搜索 + 考频筛选后的列表
  const filteredWords = useMemo(() => {
    const q = wordSearch.trim().toLowerCase();
    return words.filter((w) => {
      if (tierFilter !== 'all' && normalizeTier(w.tier, 'high') !== tierFilter) return false;
      if (!q) return true;
      return (
        (w.word || '').toLowerCase().includes(q) ||
        (w.meaning || '').toLowerCase().includes(q)
      );
    });
  }, [words, wordSearch, tierFilter]);

  const allFilteredSelected =
    filteredWords.length > 0 && filteredWords.every((w) => selectedWordIds.has(w.id));

  const toggleWordSelection = (id: number) => {
    setSelectedWordIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    setSelectedWordIds((prev) => {
      const next = new Set(prev);
      if (allFilteredSelected) {
        filteredWords.forEach((w) => next.delete(w.id));
      } else {
        filteredWords.forEach((w) => next.add(w.id));
      }
      return next;
    });
  };

  // 批量设置考频层级
  const handleBulkSetTier = async (tier: WordTier) => {
    const wordIds = Array.from(selectedWordIds);
    if (wordIds.length === 0) return;

    setLoading(true);

    try {
      const res = await fetch('/api/admin/vocab', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          adminUsername: currentUser!.username,
          wordIds,
          tier
        })
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok || !data?.success) {
        showMessage('error', data?.error || `批量设置失败（HTTP ${res.status}）`);
      } else {
        showMessage('success', `已将 ${wordIds.length} 个单词设为「${TIER_CONFIG[tier].label}」`);
        setSelectedWordIds(new Set());
        if (selectedWordSemester) {
          loadWords(selectedWordSemester);
        }
      }
    } catch (e) {
      showMessage('error', '网络错误');
    }

    setLoading(false);
  };

  // 导出当前分类为标准导入格式 JSON（供离线脚本 / AI 补全）
  const handleExportSemesterJson = async (semesterId: number) => {
    try {
      const res = await fetch(`/api/admin/vocab?semesterId=${semesterId}`);
      const data = await res.json().catch(() => ({}));

      if (!res.ok || !data || !Array.isArray(data.words)) {
        showMessage('error', data?.error || '导出失败');
        return;
      }

      const payload = { words: data.words.map(toExportWord) };
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: 'application/json;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `vocab-semester-${semesterId}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);

      showMessage('success', `已导出 ${payload.words.length} 个单词到 vocab-semester-${semesterId}.json`);
    } catch (e) {
      showMessage('error', '导出失败');
    }
  };
  // 创建新单词
  const handleCreateWord = async () => {
    if (!wordForm.word.trim() || !wordForm.meaning.trim() || !selectedWordSemester) {
      showMessage('error', '请填写单词和释义，并选择分类');
      return;
    }

    const { payload, error } = buildWordPayload(wordForm);
    if (error || !payload) {
      showMessage('error', error || '表单数据有误');
      return;
    }

    setLoading(true);

    try {
      const res = await fetch('/api/admin/vocab/word', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          adminUsername: currentUser!.username,
          semesterId: selectedWordSemester,
          word: payload
        }),
      });

      const data = await res.json();

      if (data.success) {
        showMessage('success', '单词创建成功');
        setShowCreateWord(false);
        setWordForm({ ...EMPTY_WORD_FORM });
        setShowAdvancedWordForm(false);
        loadWords(selectedWordSemester);
        loadSemesters();
      } else {
        showMessage('error', data.error || '创建失败');
      }
    } catch (e) {
      showMessage('error', '网络错误');
    }

    setLoading(false);
  };

  // 更新单词
  const handleUpdateWord = async () => {
    if (!editingWord) return;

    if (!wordForm.word.trim() || !wordForm.meaning.trim()) {
      showMessage('error', '请填写单词和释义');
      return;
    }

    const { payload, error } = buildWordPayload(wordForm);
    if (error || !payload) {
      showMessage('error', error || '表单数据有误');
      return;
    }

    setLoading(true);

    try {
      const res = await fetch('/api/admin/vocab/word', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          adminUsername: currentUser!.username,
          id: editingWord.id,
          word: payload
        }),
      });

      const data = await res.json();

      if (data.success) {
        showMessage('success', '单词更新成功');
        setEditingWord(null);
        setWordForm({ ...EMPTY_WORD_FORM });
        setShowAdvancedWordForm(false);
        if (selectedWordSemester) {
          loadWords(selectedWordSemester);
        }
        loadSemesters();
      } else {
        showMessage('error', data.error || '更新失败');
      }
    } catch (e) {
      showMessage('error', '网络错误');
    }

    setLoading(false);
  };

  // 删除单词
  const handleDeleteWord = async (id: number, word: string) => {
    if (!confirm(`确定删除单词 "${word}"？此操作不可恢复！`)) return;

    try {
      const res = await fetch(`/api/admin/vocab/word?id=${id}&adminUsername=${encodeURIComponent(currentUser!.username)}`, {
        method: 'DELETE',
      });

      const data = await res.json();

      if (data.success) {
        showMessage('success', '单词已删除');
        if (selectedWordSemester) {
          loadWords(selectedWordSemester);
        }
        loadSemesters();
      } else {
        showMessage('error', data.error || '删除失败');
      }
    } catch (e) {
      showMessage('error', '网络错误');
    }
  };

  // 打开编辑单词弹窗
  const openEditWord = (word: Word) => {
    setEditingWord(word);
    setWordForm({
      word: word.word,
      phonetic: word.phonetic || '',
      meaning: word.meaning,
      example_en: word.example_en || '',
      example_cn: word.example_cn || '',
      tier: normalizeTier(word.tier, 'high'),
      collocationsText: formatCollocationsText(parseMaybeJsonArray(word.collocations) as any),
      wordFormsText: formatWordFormsText(parseMaybeJsonArray(word.word_forms) as any),
      usage_note: word.usage_note || '',
      exercisesJson:
        countExtended(word, 'exercises') > 0 ? JSON.stringify(parseMaybeJsonArray(word.exercises), null, 2) : ''
    });
    setShowAdvancedWordForm(false);
  };

  const handleLogin = async () => {
    if (!inputUsername.trim()) {
      setLoginError('请输入用户名');
      return;
    }

    setLoading(true);
    setLoginError('');

    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          username: inputUsername.trim(), 
          password: inputPassword,
        }),
      });

      const data = await res.json();

      if (data.success && data.user?.isAdmin) {
        setCurrentUser(data.user);
        localStorage.setItem('vocab_admin_user', JSON.stringify(data.user));
      } else if (data.success && !data.user?.isAdmin) {
        setLoginError('您不是管理员，无法访问此页面');
      } else {
        setLoginError(data.error || '登录失败');
      }
    } catch (e) {
      setLoginError('网络错误');
    }

    setLoading(false);
  };

  const handleLogout = async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } catch {}
    localStorage.removeItem('vocab_admin_user');
    localStorage.removeItem('vocab_username');
    localStorage.removeItem('vocab_is_admin');
    setCurrentUser(null);
  };

  const showMessage = (type: 'success' | 'error', text: string) => {
    setMessage({ type, text });
    setTimeout(() => setMessage(null), 4000);
  };

  // ==================== 单词导入 ====================
  // ==================== 单词导入 ====================
  const handleImportVocab = async () => {
    if (!selectedSemester) {
      showMessage('error', '请选择分类');
      return;
    }

    // 解析：优先标准 JSON（支持多行嵌套 collocations / word_forms / exercises），
    // 失败则回落到历史逐行 JS 对象字面量格式（assets/vocab_fixed.txt 兼容）
    const { words, error } = parseImportPayload(vocabJson);
    if (error) {
      showMessage('error', error);
      return;
    }

    if (words.length === 0) {
      showMessage('error', '没有找到有效的单词数据');
      return;
    }

    setLoading(true);

    try {
      const res = await fetch('/api/admin/vocab', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          adminUsername: currentUser!.username,
          semesterId: selectedSemester,
          words,
          clearExisting
        }),
      });

      const data = await res.json();

      if (data.success) {
        showMessage('success', `成功导入 ${data.imported} 个单词到 ${data.semester}`);
        setVocabJson('');
        loadSemesters();
      } else {
        showMessage('error', data.error || '导入失败');
      }
    } catch (e) {
      showMessage('error', '网络错误');
    }

    setLoading(false);
  };

  // ==================== 分类管理 ====================
  const resetSemesterForm = () => {
    setSemesterForm({ name: '', slug: '', description: '' });
    setShowCreateSemester(false);
    setEditingSemester(null);
  };

  const handleCreateSemester = async () => {
    if (!semesterForm.name.trim()) {
      showMessage('error', '请输入分类名称');
      return;
    }

    setLoading(true);

    try {
      const res = await fetch('/api/admin/semesters', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          adminUsername: currentUser!.username,
          name: semesterForm.name.trim(),
          slug: semesterForm.slug.trim() || undefined,
          description: semesterForm.description.trim() || undefined
        }),
      });

      const data = await res.json();

      if (data.success) {
        showMessage('success', '分类创建成功');
        resetSemesterForm();
        loadSemesters();
      } else {
        showMessage('error', data.error || '创建失败');
      }
    } catch (e) {
      showMessage('error', '网络错误');
    }

    setLoading(false);
  };

  const handleUpdateSemester = async () => {
    if (!editingSemester) return;
    if (!semesterForm.name.trim()) {
      showMessage('error', '请输入分类名称');
      return;
    }

    setLoading(true);

    try {
      const res = await fetch('/api/admin/semesters', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          adminUsername: currentUser!.username,
          id: editingSemester.id,
          name: semesterForm.name.trim(),
          slug: semesterForm.slug.trim() || undefined,
          description: semesterForm.description.trim() || undefined
        }),
      });

      const data = await res.json();

      if (data.success) {
        showMessage('success', '分类已更新');
        resetSemesterForm();
        loadSemesters();
      } else {
        showMessage('error', data.error || '更新失败');
      }
    } catch (e) {
      showMessage('error', '网络错误');
    }

    setLoading(false);
  };

  const openEditSemester = (semester: Semester) => {
    setEditingSemester(semester);
    setShowCreateSemester(false);
    setSemesterForm({
      name: semester.name,
      slug: semester.slug || '',
      description: semester.description || ''
    });
  };

  const handleDeleteSemester = async (semesterId: number, semesterName: string) => {
    if (!confirm(`确定删除分类 "${semesterName}"？该分类下的单词、学习进度和统计都会删除，但不会删除任何用户账号。此操作不可恢复！`)) return;

    try {
      const res = await fetch(`/api/admin/semesters?adminUsername=${encodeURIComponent(currentUser!.username)}&id=${semesterId}`, {
        method: 'DELETE',
      });

      const data = await res.json();

      if (data.success) {
        showMessage('success', '分类已删除');
        if (selectedSemester === semesterId) setSelectedSemester(null);
        if (selectedWordSemester === semesterId) {
          setSelectedWordSemester(null);
          setWords([]);
        }
        loadSemesters();
      } else {
        showMessage('error', data.error || '删除失败');
      }
    } catch (e) {
      showMessage('error', '网络错误');
    }
  };

  // ==================== 用户管理 ====================
  
  // 创建新用户
  const handleCreateUser = async () => {
    if (!newUsername.trim()) {
      showMessage('error', '请输入用户名');
      return;
    }

    setLoading(true);

    try {
      const res = await fetch('/api/user', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: newUsername.trim(),
          password: newPassword || undefined,
          isAdmin: newIsAdmin,
          createdByAdmin: currentUser!.username
        }),
      });

      const data = await res.json();

      if (data.success) {
        showMessage('success', `用户 "${newUsername}" 创建成功`);
        setNewUsername('');
        setNewPassword('');
        setNewIsAdmin(false);
        setShowCreateUser(false);
        loadUsers();
        loadOverview();
      } else {
        showMessage('error', data.error || '创建失败');
      }
    } catch (e) {
      showMessage('error', '网络错误');
    }

    setLoading(false);
  };

  // 更新用户
  const handleUpdateUser = async () => {
    if (!editingUser) return;

    setLoading(true);

    try {
      const res = await fetch('/api/user', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          adminUsername: currentUser!.username,
          targetUserId: editingUser.id,
          newUsername: editUsername || undefined,
          newPassword: editPassword || undefined
        }),
      });

      const data = await res.json();

      if (data.success) {
        showMessage('success', '用户信息已更新');
        setEditingUser(null);
        setEditUsername('');
        setEditPassword('');
        loadUsers();
        loadOverview();
      } else {
        showMessage('error', data.error || '更新失败');
      }
    } catch (e) {
      showMessage('error', '网络错误');
    }

    setLoading(false);
  };

  // 删除用户
  const handleDeleteUser = async (userId: number, username: string) => {
    if (!confirm(`确定删除用户 "${username}"？此操作不可恢复！`)) return;

    try {
      const res = await fetch(`/api/user?adminUsername=${encodeURIComponent(currentUser!.username)}&userId=${userId}`, {
        method: 'DELETE',
      });

      const data = await res.json();

      if (data.success) {
        showMessage('success', '用户已删除');
        loadUsers();
        loadOverview();
      } else {
        showMessage('error', data.error || '删除失败');
      }
    } catch (e) {
      showMessage('error', '网络错误');
    }
  };

  // 删除分类单词
  const handleDeleteVocab = async (semesterId: number, semesterName: string) => {
    if (!confirm(`确定删除 "${semesterName}" 的所有单词？此操作不可恢复！`)) return;

    try {
      const res = await fetch(`/api/admin/vocab?adminUsername=${encodeURIComponent(currentUser!.username)}&semesterId=${semesterId}`, {
        method: 'DELETE',
      });

      const data = await res.json();

      if (data.success) {
        showMessage('success', '单词已删除');
        loadSemesters();
      } else {
        showMessage('error', data.error || '删除失败');
      }
    } catch (e) {
      showMessage('error', '网络错误');
    }
  };

  // ==================== 管理员修改密码 ====================
  const handleChangePassword = async () => {
    if (!currentPassword) {
      showMessage('error', '请输入当前密码');
      return;
    }
    if (!newAdminPassword) {
      showMessage('error', '请输入新密码');
      return;
    }
    if (newAdminPassword !== confirmPassword) {
      showMessage('error', '两次输入的密码不一致');
      return;
    }
    if (newAdminPassword.length < 4) {
      showMessage('error', '新密码至少需要4个字符');
      return;
    }

    setLoading(true);

    try {
      const res = await fetch('/api/user/password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: currentUser!.username,
          currentPassword,
          newPassword: newAdminPassword
        }),
      });

      const data = await res.json();

      if (data.success) {
        showMessage('success', '密码修改成功');
        setCurrentPassword('');
        setNewAdminPassword('');
        setConfirmPassword('');
      } else {
        showMessage('error', data.error || '修改失败');
      }
    } catch (e) {
      showMessage('error', '网络错误');
    }

    setLoading(false);
  };

  // ==================== 登录页面 ====================
  if (!currentUser) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-100 p-4">
        <div className="bg-white rounded-xl shadow-lg p-8 w-full max-w-md">
          <h1 className="text-2xl font-bold text-center mb-6">🔐 管理员登录</h1>
          
          <div className="space-y-4">
            <input
              type="text"
              value={inputUsername}
              onChange={(e) => setInputUsername(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleLogin()}
              placeholder="用户名"
              className="w-full p-3 border rounded-lg focus:ring-2 focus:ring-blue-500 outline-none"
            />
            <input
              type="password"
              value={inputPassword}
              onChange={(e) => setInputPassword(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleLogin()}
              placeholder="密码"
              className="w-full p-3 border rounded-lg focus:ring-2 focus:ring-blue-500 outline-none"
            />
            
            {loginError && (
              <p className="text-red-500 text-sm text-center">{loginError}</p>
            )}
            
            <button
              onClick={handleLogin}
              disabled={loading}
              className="w-full py-3 bg-blue-500 text-white rounded-lg font-medium hover:bg-blue-600 disabled:opacity-50"
            >
              {loading ? '登录中...' : '登录'}
            </button>
          </div>
          
          <p className="text-center text-gray-500 text-sm mt-6">
            <a href="/" className="text-blue-500 hover:underline">返回主页</a>
          </p>
        </div>
      </div>
    );
  }

  // ==================== 管理后台主界面 ====================
  return (
    <div className="min-h-screen bg-gray-100">
      {/* Header */}
      <div className="bg-white shadow-sm">
        <div className="max-w-6xl mx-auto px-4 py-4 flex items-center justify-between">
          <h1 className="text-xl font-bold">⚙️ 管理后台</h1>
          <div className="flex items-center gap-4">
            <span className="text-gray-600">欢迎，<strong>{currentUser.username}</strong></span>
            <button
              onClick={handleLogout}
              className="px-3 py-1 text-red-500 hover:bg-red-50 rounded"
            >
              退出登录
            </button>
          </div>
        </div>
      </div>

      {/* Message */}
      {message && (
        <div className={`max-w-6xl mx-auto px-4 mt-4 p-3 rounded-lg ${
          message.type === 'success' ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'
        }`}>
          {message.text}
        </div>
      )}

      {/* Tabs */}
      <div className="max-w-6xl mx-auto px-4 mt-4">
        <div className="flex gap-2 flex-wrap">
          <button
            onClick={() => setActiveTab('vocab')}
            className={`px-4 py-2 rounded-lg font-medium ${
              activeTab === 'vocab' ? 'bg-blue-500 text-white' : 'bg-white text-gray-700 hover:bg-gray-50'
            }`}
          >
            📚 批量导入
          </button>
          <button
            onClick={() => setActiveTab('words')}
            className={`px-4 py-2 rounded-lg font-medium ${
              activeTab === 'words' ? 'bg-blue-500 text-white' : 'bg-white text-gray-700 hover:bg-gray-50'
            }`}
          >
            📝 单词列表
          </button>
          <button
            onClick={() => setActiveTab('users')}
            className={`px-4 py-2 rounded-lg font-medium ${
              activeTab === 'users' ? 'bg-blue-500 text-white' : 'bg-white text-gray-700 hover:bg-gray-50'
            }`}
          >
            👥 用户管理
          </button>
          <button
            onClick={() => setActiveTab('profile')}
            className={`px-4 py-2 rounded-lg font-medium ${
              activeTab === 'profile' ? 'bg-blue-500 text-white' : 'bg-white text-gray-700 hover:bg-gray-50'
            }`}
          >
            🔑 修改密码
          </button>
        </div>
      </div>

      {/* Content */}
      <div className="max-w-6xl mx-auto px-4 py-6">
        
        {/* ==================== 单词管理 ==================== */}
        {activeTab === 'vocab' && (
          <div className="space-y-6">
            {/* 分类列表 */}
            <div className="bg-white rounded-xl shadow p-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
                <h2 className="text-lg font-bold">📁 分类管理</h2>
                <button
                  onClick={() => {
                    setShowCreateSemester(true);
                    setEditingSemester(null);
                    setSemesterForm({ name: '', slug: '', description: '' });
                  }}
                  className="px-4 py-2 bg-blue-500 text-white rounded-lg hover:bg-blue-600"
                >
                  + 新增分类
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {semesters.map(s => (
                  <div key={s.id} className="border rounded-lg p-4">
                    <div>
                      <div className="font-medium text-lg">{s.name}</div>
                      {s.description && (
                        <div className="text-sm text-gray-500 mt-1">{s.description}</div>
                      )}
                      <div className="text-sm text-gray-500 mt-1">{s.wordCount || 0} 个单词</div>
                    </div>
                    <div className="flex flex-wrap gap-2 mt-3">
                      <button
                        onClick={() => openEditSemester(s)}
                        className="px-3 py-1 text-blue-500 hover:bg-blue-50 rounded text-sm"
                      >
                        编辑
                      </button>
                      <button
                        onClick={() => handleDeleteVocab(s.id, s.name)}
                        className="px-3 py-1 text-amber-600 hover:bg-amber-50 rounded text-sm"
                      >
                        清空单词
                      </button>
                      <button
                        onClick={() => handleDeleteSemester(s.id, s.name)}
                        className="px-3 py-1 text-red-500 hover:bg-red-50 rounded text-sm"
                      >
                        删除分类
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* 导入单词 */}
            <div className="bg-white rounded-xl shadow p-6">
              <h2 className="text-lg font-bold mb-4">📥 导入单词</h2>
              
              <div className="space-y-4">
                <div>
                  <label className="block text-sm font-medium mb-2">选择分类</label>
                  <select
                    value={selectedSemester || ''}
                    onChange={(e) => setSelectedSemester(e.target.value ? parseInt(e.target.value) : null)}
                    className="w-full p-3 border rounded-lg"
                  >
                    <option value="">-- 请选择分类 --</option>
                    {semesters.map(s => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-medium mb-2">单词数据</label>
                  <textarea
                    value={vocabJson}
                    onChange={(e) => setVocabJson(e.target.value)}
                    placeholder={`字段说明：w=单词, p=音标, m=释义, ex=例句英文, exc=例句中文

格式示例（字段可不加引号）：
[
  { w: "after", p: "/ˈɑːftər/", m: "prep. 在…之后", ex: "We play football after school.", exc: "我们放学后踢足球。" },
  { w: "after school", p: "/'ɑ:ftə sku:l/", m: "phr. 放学后", ex: "I go home after school.", exc: "我放学后回家。" },
  { w: "age", p: "/eɪdʒ/", m: "n. 年龄", ex: "What is your age?", exc: "你多大了？" },
  { w: "always", p: "/ˈɔːlweɪz/", m: "adv. 总是", ex: "He is always late.", exc: "他总是迟到。" },
  { w: "centimetre", p: "/ˈsentɪmiːtər/", m: "n. 厘米", ex: "It is 10 centimetres long.", exc: "它有10厘米长。" }
]`}
                    className="w-full p-3 border rounded-lg h-64 font-mono text-sm"
                  />
                </div>

                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={clearExisting}
                    onChange={(e) => setClearExisting(e.target.checked)}
                    className="w-4 h-4"
                  />
                  <span className="text-sm">清空该分类现有单词后导入</span>
                </label>

                <div className="flex flex-col sm:flex-row gap-3">
                  <button
                    onClick={handleImportVocab}
                    disabled={loading}
                    className="flex-1 py-3 bg-blue-500 text-white rounded-lg font-medium hover:bg-blue-600 disabled:opacity-50"
                  >
                    {loading ? '导入中...' : '🚀 开始导入'}
                  </button>
                  <button
                    onClick={() => selectedSemester && handleExportSemesterJson(selectedSemester)}
                    disabled={!selectedSemester || loading}
                    className="flex-1 py-3 border border-gray-300 text-gray-700 rounded-lg font-medium hover:bg-gray-50 disabled:opacity-50"
                  >
                    ⬇️ 导出当前分类 JSON
                  </button>
                </div>

                <p className="text-xs text-gray-500 leading-relaxed">
                  也可直接粘贴标准 JSON（数组或 <code>{'{"words": [...]}'}</code>），支持多行嵌套
                  <code>t / col / wf / note / exq</code> 扩展字段；离线补全建议先「导出当前分类 JSON」再交给脚本或大模型。
                </p>
              </div>
            </div>
          </div>
        )}

        {/* ==================== 单词列表管理 ==================== */}
        {activeTab === 'words' && (
          <div className="space-y-6">
            <div className="bg-white rounded-xl shadow p-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
                <h2 className="text-lg font-bold">📝 单词列表</h2>
                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={() => selectedWordSemester && handleExportSemesterJson(selectedWordSemester)}
                    disabled={!selectedWordSemester || loading}
                    className="px-4 py-2 border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50 disabled:opacity-50"
                  >
                    ⬇️ 导出当前分类 JSON
                  </button>
                  <button
                    onClick={() => {
                      setShowCreateWord(true);
                      setWordForm({ ...EMPTY_WORD_FORM });
                      setShowAdvancedWordForm(false);
                    }}
                    className="px-4 py-2 bg-blue-500 text-white rounded-lg hover:bg-blue-600"
                  >
                    + 新增单词
                  </button>
                </div>
              </div>

              {/* 选择分类 */}
              <div className="mb-4">
                <label className="block text-sm font-medium mb-2">选择分类</label>
                <select
                  value={selectedWordSemester || ''}
                  onChange={(e) => {
                    const id = e.target.value ? parseInt(e.target.value) : null;
                    setSelectedWordSemester(id);
                    if (id) loadWords(id);
                    else setWords([]);
                  }}
                  className="w-full p-3 border rounded-lg"
                >
                  <option value="">-- 请选择分类 --</option>
                  {semesters.map(s => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </div>

              {/* 三档词数统计条（点击可快速筛选） */}
              {selectedWordSemester && (
                <div className="grid grid-cols-3 gap-3 mb-4">
                  {WORD_TIERS.map((t) => {
                    const cfg = TIER_CONFIG[t];
                    const active = tierFilter === t;
                    return (
                      <button
                        key={t}
                        onClick={() => setTierFilter(active ? 'all' : t)}
                        className={`text-left border rounded-lg px-4 py-3 ${
                          active ? cfg.badgeClass : 'bg-white border-gray-200 hover:bg-gray-50'
                        }`}
                      >
                        <div className="text-sm font-medium">{cfg.label}</div>
                        <div className="text-2xl font-bold leading-tight">{tierCounts[t]}</div>
                        <div className="text-xs opacity-70">{cfg.goalLabel}</div>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* 搜索框 + 考频筛选 */}
              <div className="flex flex-col sm:flex-row gap-3 mb-4">
                <input
                  type="text"
                  value={wordSearch}
                  onChange={(e) => setWordSearch(e.target.value)}
                  placeholder="搜索单词..."
                  className="flex-1 w-full p-3 border rounded-lg"
                />
                <select
                  value={tierFilter}
                  onChange={(e) => setTierFilter(e.target.value as 'all' | WordTier)}
                  className="p-3 border rounded-lg sm:w-64"
                >
                  <option value="all">全部考频（{words.length}）</option>
                  {WORD_TIERS.map((t) => (
                    <option key={t} value={t}>
                      {TIER_CONFIG[t].label}（{tierCounts[t]}）
                    </option>
                  ))}
                </select>
              </div>

              {/* 批量操作条 */}
              {selectedWordIds.size > 0 && (
                <div className="mb-4 flex flex-wrap items-center gap-3 bg-blue-50 border border-blue-200 rounded-lg px-4 py-3">
                  <span className="text-sm font-medium text-blue-800">已选 {selectedWordIds.size} 个单词</span>
                  <span className="text-sm text-blue-700">批量设为考频：</span>
                  {WORD_TIERS.map((t) => (
                    <button
                      key={t}
                      onClick={() => handleBulkSetTier(t)}
                      disabled={loading}
                      className="px-3 py-1 bg-white border border-blue-300 text-blue-700 rounded text-sm hover:bg-blue-100 disabled:opacity-50"
                    >
                      {TIER_CONFIG[t].label}
                    </button>
                  ))}
                  <button
                    onClick={() => setSelectedWordIds(new Set())}
                    className="px-3 py-1 text-gray-500 hover:text-gray-700 text-sm"
                  >
                    清空选择
                  </button>
                </div>
              )}

              {/* 单词列表 */}
              {selectedWordSemester ? (
                words.length === 0 ? (
                  <p className="text-gray-500 text-center py-8">暂无单词</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full">
                      <thead>
                        <tr className="border-b bg-gray-50">
                          <th className="text-left py-3 px-4 font-medium w-10">
                            <input
                              type="checkbox"
                              checked={allFilteredSelected}
                              onChange={toggleSelectAll}
                              aria-label="全选当前列表"
                            />
                          </th>
                          <th className="text-left py-3 px-4 font-medium">ID</th>
                          <th className="text-left py-3 px-4 font-medium">单词</th>
                          <th className="text-left py-3 px-4 font-medium">音标</th>
                          <th className="text-left py-3 px-4 font-medium">释义</th>
                          <th className="text-left py-3 px-4 font-medium">例句</th>
                          <th className="text-left py-3 px-4 font-medium">考频 &amp; 扩展</th>
                          <th className="text-left py-3 px-4 font-medium">操作</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredWords.map((word) => (
                          <tr key={word.id} className="border-b hover:bg-gray-50">
                            <td className="py-3 px-4">
                              <input
                                type="checkbox"
                                checked={selectedWordIds.has(word.id)}
                                onChange={() => toggleWordSelection(word.id)}
                                aria-label={`选择 ${word.word}`}
                              />
                            </td>
                            <td className="py-3 px-4 text-sm">{word.id}</td>
                            <td className="py-3 px-4 font-medium">{word.word}</td>
                            <td className="py-3 px-4 text-sm text-gray-600">{word.phonetic || '-'}</td>
                            <td className="py-3 px-4 text-sm">{word.meaning}</td>
                            <td className="py-3 px-4 text-sm text-gray-500 max-w-xs truncate">
                              {word.example_en || '-'}
                            </td>
                            <td className="py-3 px-4 text-sm">
                              <div className="flex items-center gap-2 flex-wrap">
                                <TierBadge tier={normalizeTier(word.tier, 'high')} compact />
                                <span className="text-gray-500 text-xs">
                                  搭配({countExtended(word, 'collocations')})
                                </span>
                                <span className="text-gray-500 text-xs">
                                  变形({countExtended(word, 'word_forms')})
                                </span>
                                <span className="text-gray-500 text-xs">
                                  题({countExtended(word, 'exercises')})
                                </span>
                              </div>
                            </td>
                            <td className="py-3 px-4">
                              <div className="flex gap-2">
                                <button
                                  onClick={() => openEditWord(word)}
                                  className="text-blue-500 hover:text-blue-700 text-sm"
                                >
                                  编辑
                                </button>
                                <button
                                  onClick={() => handleDeleteWord(word.id, word.word)}
                                  className="text-red-500 hover:text-red-700 text-sm"
                                >
                                  删除
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )
              ) : (
                <p className="text-gray-500 text-center py-8">请先选择分类</p>
              )}
            </div>
          </div>
        )}

        {/* ==================== 用户管理 ==================== */}
        {activeTab === 'users' && (
          <div className="space-y-6">
            {/* 创建用户按钮 */}
            <div className="bg-white rounded-xl shadow p-6">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-bold">👥 用户列表</h2>
                <button
                  onClick={() => setShowCreateUser(true)}
                  className="px-4 py-2 bg-blue-500 text-white rounded-lg hover:bg-blue-600"
                >
                  + 创建用户
                </button>
              </div>
              
              {users.length === 0 ? (
                <p className="text-gray-500 text-center py-8">暂无用户数据</p>
              ) : (
                <div className="overflow-x-auto mt-4">
                  <table className="w-full">
                    <thead>
                      <tr className="border-b bg-gray-50">
                        <th className="text-left py-3 px-4 font-medium">ID</th>
                        <th className="text-left py-3 px-4 font-medium">用户名</th>
                        <th className="text-left py-3 px-4 font-medium">角色</th>
                        <th className="text-left py-3 px-4 font-medium">创建时间</th>
                        <th className="text-left py-3 px-4 font-medium">最后登录</th>
                        <th className="text-left py-3 px-4 font-medium">累计新学</th>
                        <th className="text-left py-3 px-4 font-medium">累计复习</th>
                        <th className="text-left py-3 px-4 font-medium">已学词数</th>
                        <th className="text-left py-3 px-4 font-medium">今日到期</th>
                        <th className="text-left py-3 px-4 font-medium">惩罚中</th>
                        <th className="text-left py-3 px-4 font-medium">最近学习</th>
                        <th className="text-left py-3 px-4 font-medium">操作</th>
                      </tr>
                    </thead>
                    <tbody>
                      {users.map(user => {
                        const o = overviewMap[user.username];
                        return (
                          <tr key={user.id} className="border-b hover:bg-gray-50">
                            <td className="py-3 px-4">{user.id}</td>
                            <td className="py-3 px-4 font-medium">{user.username}</td>
                            <td className="py-3 px-4">
                              {user.is_admin ? (
                                <span className="bg-blue-100 text-blue-700 px-2 py-1 rounded text-sm">管理员</span>
                              ) : (
                                <span className="bg-gray-100 text-gray-600 px-2 py-1 rounded text-sm">普通用户</span>
                              )}
                            </td>
                            <td className="py-3 px-4 text-sm text-gray-500">
                              {new Date(user.created_at).toLocaleDateString()}
                            </td>
                            <td className="py-3 px-4 text-sm text-gray-500">
                              {user.last_login_at ? new Date(user.last_login_at).toLocaleString() : '-'}
                            </td>
                            <td className="py-3 px-4 text-sm">
                              {o ? <span className="font-medium text-indigo-600">{o.total_new}</span> : '-'}
                            </td>
                            <td className="py-3 px-4 text-sm">
                              {o ? <span className="text-blue-600">{o.total_review}</span> : '-'}
                            </td>
                            <td className="py-3 px-4 text-sm">
                              {o ? (
                                <span>
                                  {o.learned_words}
                                  {totalWords > 0 ? <span className="text-gray-400"> / {totalWords}</span> : ''}
                                </span>
                              ) : '-'}
                            </td>
                            <td className="py-3 px-4 text-sm">
                              {o ? (o.due_today > 0 ? <span className="font-medium text-amber-600">{o.due_today}</span> : <span className="text-gray-400">0</span>) : '-'}
                            </td>
                            <td className="py-3 px-4 text-sm">
                              {o ? (o.penalty_words > 0 ? <span className="bg-red-100 text-red-700 px-2 py-0.5 rounded">{o.penalty_words} 词</span> : <span className="text-gray-400">—</span>) : '-'}
                            </td>
                            <td className="py-3 px-4 text-sm text-gray-500">
                              {o?.last_study || '-'}
                            </td>
                            <td className="py-3 px-4">
                              <div className="flex gap-2">
                                <button
                                  onClick={() => {
                                    setEditingUser(user);
                                    setEditUsername(user.username);
                                    setEditPassword('');
                                  }}
                                  className="text-blue-500 hover:text-blue-700 text-sm"
                                >
                                  编辑
                                </button>
                                {!user.is_admin && (
                                  <button
                                    onClick={() => handleDeleteUser(user.id, user.username)}
                                    className="text-red-500 hover:text-red-700 text-sm"
                                  >
                                    删除
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ==================== 修改密码 ==================== */}
        {activeTab === 'profile' && (
          <div className="bg-white rounded-xl shadow p-6 max-w-md mx-auto">
            <h2 className="text-lg font-bold mb-6">🔑 修改密码</h2>
            
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium mb-2">当前密码</label>
                <input
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="请输入当前密码"
                  className="w-full p-3 border rounded-lg"
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-2">新密码</label>
                <input
                  type="password"
                  value={newAdminPassword}
                  onChange={(e) => setNewAdminPassword(e.target.value)}
                  placeholder="请输入新密码"
                  className="w-full p-3 border rounded-lg"
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-2">确认新密码</label>
                <input
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="请再次输入新密码"
                  className="w-full p-3 border rounded-lg"
                />
              </div>

              <button
                onClick={handleChangePassword}
                disabled={loading}
                className="w-full py-3 bg-blue-500 text-white rounded-lg font-medium hover:bg-blue-600 disabled:opacity-50"
              >
                {loading ? '修改中...' : '确认修改'}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* 版本信息（构建时注入，见 next.config.js） */}
      <footer className="text-center text-xs text-gray-400 pb-6 px-4">
        版本 {process.env.NEXT_PUBLIC_APP_VERSION || 'unknown'}
        {process.env.NEXT_PUBLIC_BUILD_TIME ? ` · 构建于 ${process.env.NEXT_PUBLIC_BUILD_TIME}` : ''}
      </footer>

      {/* ==================== 创建/编辑分类弹窗 ==================== */}
      {(showCreateSemester || editingSemester) && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-xl p-6 w-full max-w-md">
            <h3 className="text-lg font-bold mb-4">
              {editingSemester ? '编辑分类' : '新增分类'}
            </h3>

            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium mb-1">分类名称 *</label>
                <input
                  type="text"
                  value={semesterForm.name}
                  onChange={(e) => setSemesterForm({ ...semesterForm, name: e.target.value })}
                  placeholder="例如：中考高频词、校本词汇"
                  className="w-full p-3 border rounded-lg"
                  maxLength={30}
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">标识 slug（可选）</label>
                <input
                  type="text"
                  value={semesterForm.slug}
                  onChange={(e) => setSemesterForm({ ...semesterForm, slug: e.target.value })}
                  placeholder="留空会自动生成"
                  className="w-full p-3 border rounded-lg"
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">描述（可选）</label>
                <input
                  type="text"
                  value={semesterForm.description}
                  onChange={(e) => setSemesterForm({ ...semesterForm, description: e.target.value })}
                  placeholder="这个分类用于什么词库"
                  className="w-full p-3 border rounded-lg"
                  maxLength={80}
                />
              </div>
            </div>

            <div className="flex gap-3 mt-6">
              <button
                onClick={resetSemesterForm}
                className="flex-1 py-2 border rounded-lg hover:bg-gray-50"
              >
                取消
              </button>
              <button
                onClick={editingSemester ? handleUpdateSemester : handleCreateSemester}
                disabled={loading}
                className="flex-1 py-2 bg-blue-500 text-white rounded-lg hover:bg-blue-600 disabled:opacity-50"
              >
                {loading ? '保存中...' : '保存'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================== 创建用户弹窗 ==================== */}
      {showCreateUser && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-xl p-6 w-full max-w-md">
            <h3 className="text-lg font-bold mb-4">创建新用户</h3>
            
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium mb-1">用户名</label>
                <input
                  type="text"
                  value={newUsername}
                  onChange={(e) => setNewUsername(e.target.value)}
                  placeholder="请输入用户名（2-20字符）"
                  className="w-full p-3 border rounded-lg"
                  maxLength={20}
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">密码（可选）</label>
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="留空则无需密码登录"
                  className="w-full p-3 border rounded-lg"
                />
              </div>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={newIsAdmin}
                  onChange={(e) => setNewIsAdmin(e.target.checked)}
                  className="w-4 h-4"
                />
                <span className="text-sm">设为管理员</span>
              </label>
            </div>

            <div className="flex gap-3 mt-6">
              <button
                onClick={() => {
                  setShowCreateUser(false);
                  setNewUsername('');
                  setNewPassword('');
                  setNewIsAdmin(false);
                }}
                className="flex-1 py-2 border rounded-lg hover:bg-gray-50"
              >
                取消
              </button>
              <button
                onClick={handleCreateUser}
                disabled={loading}
                className="flex-1 py-2 bg-blue-500 text-white rounded-lg hover:bg-blue-600 disabled:opacity-50"
              >
                {loading ? '创建中...' : '创建'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================== 编辑用户弹窗 ==================== */}
      {editingUser && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-xl p-6 w-full max-w-md">
            <h3 className="text-lg font-bold mb-4">编辑用户</h3>
            
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium mb-1">用户名</label>
                <input
                  type="text"
                  value={editUsername}
                  onChange={(e) => setEditUsername(e.target.value)}
                  className="w-full p-3 border rounded-lg"
                  maxLength={20}
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">新密码（留空不修改）</label>
                <input
                  type="password"
                  value={editPassword}
                  onChange={(e) => setEditPassword(e.target.value)}
                  placeholder="输入新密码以修改"
                  className="w-full p-3 border rounded-lg"
                />
              </div>
            </div>

            <div className="flex gap-3 mt-6">
              <button
                onClick={() => {
                  setEditingUser(null);
                  setEditUsername('');
                  setEditPassword('');
                }}
                className="flex-1 py-2 border rounded-lg hover:bg-gray-50"
              >
                取消
              </button>
              <button
                onClick={handleUpdateUser}
                disabled={loading}
                className="flex-1 py-2 bg-blue-500 text-white rounded-lg hover:bg-blue-600 disabled:opacity-50"
              >
                {loading ? '保存中...' : '保存'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================== 创建/编辑单词弹窗 ==================== */}
      {(showCreateWord || editingWord) && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-xl p-6 w-full max-w-2xl max-h-[90vh] overflow-y-auto">
            <h3 className="text-lg font-bold mb-4">
              {editingWord ? '编辑单词' : '新增单词'}
            </h3>
            
            <div className="space-y-4">
              {!editingWord && (
                <div>
                  <label className="block text-sm font-medium mb-1">选择分类 *</label>
                  <select
                    value={selectedWordSemester || ''}
                    onChange={(e) => setSelectedWordSemester(e.target.value ? parseInt(e.target.value) : null)}
                    className="w-full p-3 border rounded-lg"
                  >
                    <option value="">-- 请选择分类 --</option>
                    {semesters.map(s => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                </div>
              )}
              <div>
                <label className="block text-sm font-medium mb-1">单词 *</label>
                <input
                  type="text"
                  value={wordForm.word}
                  onChange={(e) => setWordForm({ ...wordForm, word: e.target.value })}
                  placeholder="请输入单词"
                  className="w-full p-3 border rounded-lg"
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">音标</label>
                <input
                  type="text"
                  value={wordForm.phonetic}
                  onChange={(e) => setWordForm({ ...wordForm, phonetic: e.target.value })}
                  placeholder="/ˈɪŋɡlɪʃ/"
                  className="w-full p-3 border rounded-lg"
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">释义 *</label>
                <input
                  type="text"
                  value={wordForm.meaning}
                  onChange={(e) => setWordForm({ ...wordForm, meaning: e.target.value })}
                  placeholder="n. 英语；adj. 英国的"
                  className="w-full p-3 border rounded-lg"
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">英文例句</label>
                <textarea
                  value={wordForm.example_en}
                  onChange={(e) => setWordForm({ ...wordForm, example_en: e.target.value })}
                  placeholder="He speaks English fluently."
                  className="w-full p-3 border rounded-lg h-20"
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">中文翻译</label>
                <textarea
                  value={wordForm.example_cn}
                  onChange={(e) => setWordForm({ ...wordForm, example_cn: e.target.value })}
                  placeholder="他英语说得很流利。"
                  className="w-full p-3 border rounded-lg h-20"
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">考频等级</label>
                <select
                  value={wordForm.tier}
                  onChange={(e) => setWordForm({ ...wordForm, tier: e.target.value as WordTier })}
                  className="w-full p-3 border rounded-lg"
                >
                  {WORD_TIERS.map((t) => (
                    <option key={t} value={t}>
                      {TIER_CONFIG[t].label}（{TIER_CONFIG[t].goalLabel}）
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">常用搭配</label>
                <textarea
                  value={wordForm.collocationsText}
                  onChange={(e) => setWordForm({ ...wordForm, collocationsText: e.target.value })}
                  placeholder={'每行一条：deal with | 处理\ntake part in | 参加'}
                  className="w-full p-3 border rounded-lg h-20 font-mono text-sm"
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">词形变化</label>
                <textarea
                  value={wordForm.wordFormsText}
                  onChange={(e) => setWordForm({ ...wordForm, wordFormsText: e.target.value })}
                  placeholder={'每行一条：succeeded | 过去式\nsuccess | n. | 成功'}
                  className="w-full p-3 border rounded-lg h-20 font-mono text-sm"
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">用法辨析 / 备注</label>
                <textarea
                  value={wordForm.usage_note}
                  onChange={(e) => setWordForm({ ...wordForm, usage_note: e.target.value })}
                  placeholder="例如：常与形容词搭配，中考高频短语。"
                  className="w-full p-3 border rounded-lg h-16"
                />
              </div>

              {/* 高级区：练习题 JSON */}
              <div className="border rounded-lg">
                <button
                  type="button"
                  onClick={() => setShowAdvancedWordForm((v) => !v)}
                  className="w-full text-left px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 rounded-lg"
                >
                  {showAdvancedWordForm ? '▼' : '▶'} 高级选项（练习题 JSON）
                </button>
                {showAdvancedWordForm && (
                  <div className="px-4 pb-4">
                    <label className="block text-sm font-medium mb-1">练习题（JSON 数组，可留空）</label>
                    <textarea
                      value={wordForm.exercisesJson}
                      onChange={(e) => setWordForm({ ...wordForm, exercisesJson: e.target.value })}
                      placeholder={'[\n  {"type":"context","sentence":"He ___ here.","answer":"is"}\n]'}
                      className="w-full p-3 border rounded-lg h-32 font-mono text-sm"
                    />
                    <p className="text-xs text-gray-500 mt-1">
                      type ∈ context / transform / collocation；sentence 必须包含 ___ 挖空槽；填了才会提交。
                    </p>
                  </div>
                )}
              </div>
            </div>

            <div className="flex gap-3 mt-6">
              <button
                onClick={() => {
                  setShowCreateWord(false);
                  setEditingWord(null);
                  setWordForm({ ...EMPTY_WORD_FORM });
                  setShowAdvancedWordForm(false);
                }}
                className="flex-1 py-2 border rounded-lg hover:bg-gray-50"
              >
                取消
              </button>
              <button
                onClick={editingWord ? handleUpdateWord : handleCreateWord}
                disabled={loading}
                className="flex-1 py-2 bg-blue-500 text-white rounded-lg hover:bg-blue-600 disabled:opacity-50"
              >
                {loading ? '保存中...' : (editingWord ? '保存' : '创建')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
