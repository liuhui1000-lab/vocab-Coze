import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { shuffleArray, playWord, calculateNextReview, formatDate, getStudyDayDate, isDueForReview, getStudyDayString, checkSpellingAnswer } from '@/lib/vocab-utils';
import type { Semester, VocabWord, UserProgress, WordWithProgress, SessionWord } from '@/lib/types';
import { TIER_CONFIG, TIERS_STORAGE_KEY_PREFIX, DEFAULT_SELECTED_TIERS, WORD_TIERS, normalizeTier, type WordTier, type StudyMode } from '@/lib/vocab-schema';
import { buildSessionWord, getCurrentStudyMode, generateStepQuestion, advanceSessionWord, selectSessionWords, type StepQuestion } from '@/lib/tier-engine';
import { TierBadge, TierFilterBar } from '@/components/study/TierBadge';
import { ContextQuizCard } from '@/components/study/ContextQuizCard';
import { TransformCard, type StepFeedback } from '@/components/study/TransformCard';
import { CorrectionDiff } from '@/components/study/CorrectionDiff';
import { LearnCardExtras } from '@/components/study/LearnCardExtras';

// API helper functions
async function fetchSemesters() {
  const res = await fetch('/api/semesters');
  const data = await res.json();
  return data.semesters as Semester[];
}

async function fetchVocabWords(semesterId: number) {
  const res = await fetch(`/api/vocab/${semesterId}`);
  const data = await res.json();
  return data.words as VocabWord[];
}

async function fetchProgress(username: string, semesterIds: number[]) {
  const res = await fetch(`/api/progress?username=${encodeURIComponent(username)}&semesterIds=${semesterIds.join(',')}`, { cache: 'no-store' });
  const data = await res.json();
  return data.progress as UserProgress[];
}

async function saveProgress(username: string, progress: any[], statsUpdates?: any[]) {
  console.log('[saveProgress] 保存进度:', { username, count: progress.length, progress, statsUpdates });
  try {
    const res = await fetch('/api/progress', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, progress, statsUpdates }),
      keepalive: true, // 确保页面切后台/卸载时请求能安全送达
    });
    const data = await res.json();
    console.log('[saveProgress] 响应:', data);
    if (!res.ok || data.error) {
      console.error('[saveProgress] 保存失败:', data);
    }
    return data;
  } catch (error) {
    console.error('[saveProgress] 请求错误:', error);
    throw error;
  }
}


async function initSampleData() {
  const res = await fetch('/api/init-data', { method: 'POST' });
  return res.json();
}

async function loginOrRegister(username: string, password?: string): Promise<{ success: boolean; user?: any; error?: string; isNew?: boolean }> {
  try {
    const res = await fetch('/api/user', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ 
        username, 
        password: password || '',
        action: 'login' 
      }),
    });
    const data = await res.json();
    return data;
  } catch (error) {
    return { success: false, error: '网络错误' };
  }
}

/** 匿名模式下的显示名（正式用户名的原样展示，匿名账号统一显示为「访客」） */
const ANON_PREFIX = 'anon:';
function displayName(username: string): string {
  return username?.startsWith(ANON_PREFIX) ? '访客' : username;
}

// 小学分类专属「已会，直接默写」快筛常量
const PRIMARY_FAST_PASS_SEMESTER_ID = 12;
const PRIMARY_FAST_PASS_INTERVAL_DAYS = 14;

export function VocabAppContent() {
  // User state
  const [username, setUsername] = useState('');
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  // 匿名模式：未登录也能直接学习（设备 cookie 标识的匿名账号），
  // 用户名形如 "anon:<hex>"，仅作内部标识，界面显示「访客」。
  const [isAnonymous, setIsAnonymous] = useState(false);
  const [loginError, setLoginError] = useState('');
  const [inputUsername, setInputUsername] = useState('');
  const [inputPassword, setInputPassword] = useState('');

  // Data state
  const [semesters, setSemesters] = useState<Semester[]>([]);
  const [selectedSemesterIds, setSelectedSemesterIds] = useState<number[]>([]);
  const [allWords, setAllWords] = useState<WordWithProgress[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  // Learning session state
  const [currentView, setCurrentView] = useState<'setup' | 'study' | 'finish' | 'stats' | 'list' | 'hard'>('setup');
  const [sessionWords, setSessionWords] = useState<SessionWord[]>([]);
  const sessionWordsRef = useRef<SessionWord[]>([]);
  const [queue, setQueue] = useState<SessionWord[]>([]);
  const queueRef = useRef<SessionWord[]>([]);
  const [currentWord, setCurrentWord] = useState<SessionWord | null>(null);
  const currentWordRef = useRef<SessionWord | null>(null);  // 添加 currentWord ref

  // 学习统计本地缓存和防重记录
  // unsavedStatsRef: { [semesterId]: { newWordIds: number[], reviewWordIds: number[] } }
  const unsavedStatsRef = useRef<{ [semesterId: number]: { newWordIds: number[]; reviewWordIds: number[] } }>({});
  const recordedWordIdsRef = useRef<Set<number>>(new Set());
  const isSavingRef = useRef(false);

  // 单词进度本地缓存
  const unsavedProgressRef = useRef<{ [wordId: number]: any }>({});
  // 分类词表内存缓存 + 竞态请求序号（避免连点分类时重复拉全量词表/旧响应覆盖新选择）
  const vocabCacheRef = useRef<Map<number, VocabWord[]>>(new Map());
  const loadRequestIdRef = useRef(0);

  // 缓存本地进度到 localStorage
  const cacheLocalProgress = useCallback((wordId: number, progressUpdate: any) => {
    unsavedProgressRef.current[wordId] = progressUpdate;
    try {
      localStorage.setItem('vocab_unsaved_progress', JSON.stringify(unsavedProgressRef.current));
    } catch (e) {
      console.error('Failed to save progress to localStorage:', e);
    }
  }, []);

  // 获取当前的未保存进度列表
  const getUnsavedProgressList = useCallback(() => {
    return Object.values(unsavedProgressRef.current);
  }, []);

  // 清除本地未保存进度缓存
  const clearUnsavedProgress = useCallback(() => {
    unsavedProgressRef.current = {};
    try {
      localStorage.removeItem('vocab_unsaved_progress');
    } catch (e) {
      console.error('Failed to clear progress in localStorage:', e);
    }
  }, []);

  // 恢复未上报的进度和统计数据（用于发送失败时的合并还原）
  const restoreUnsavedData = useCallback((backupProgressStr: string, backupStatsStr: string) => {
    try {
      if (backupProgressStr) {
        const backupProgress = JSON.parse(backupProgressStr);
        const currentProgress = unsavedProgressRef.current;
        const mergedProgress = { ...backupProgress, ...currentProgress };
        unsavedProgressRef.current = mergedProgress;
        localStorage.setItem('vocab_unsaved_progress', JSON.stringify(mergedProgress));
      }
    } catch (e) {
      console.error('Failed to restore progress cache:', e);
    }
    try {
      if (backupStatsStr) {
        const backupStats = JSON.parse(backupStatsStr);
        const currentStats = unsavedStatsRef.current;
        const mergedStats = { ...currentStats };
        Object.entries(backupStats).forEach(([semId, data]: [string, any]) => {
          const sId = parseInt(semId);
          if (!mergedStats[sId]) {
            mergedStats[sId] = { newWordIds: [], reviewWordIds: [] };
          }
          const currentSem = mergedStats[sId];
          (data.newWordIds || []).forEach((id: number) => {
            if (!currentSem.newWordIds.includes(id)) currentSem.newWordIds.push(id);
          });
          (data.reviewWordIds || []).forEach((id: number) => {
            if (!currentSem.reviewWordIds.includes(id)) currentSem.reviewWordIds.push(id);
          });
        });
        unsavedStatsRef.current = mergedStats;
        localStorage.setItem('vocab_unsaved_stats_ids', JSON.stringify(mergedStats));
      }
    } catch (e) {
      console.error('Failed to restore stats cache:', e);
    }
  }, []);

  // 从 localStorage 加载已记录统计的单词 ID（包括今日已同步和未同步的）
  const loadRecordedWordIds = useCallback(() => {
    const todayStr = getStudyDayString();
    const ids = new Set<number>();

    // 1. 加载今日已同步的词 ID
    try {
      const syncedStr = localStorage.getItem('vocab_synced_today_ids');
      if (syncedStr) {
        const parsed = JSON.parse(syncedStr);
        if (parsed.date === todayStr && Array.isArray(parsed.wordIds)) {
          parsed.wordIds.forEach((id: number) => ids.add(id));
        } else if (parsed.date !== todayStr) {
          localStorage.removeItem('vocab_synced_today_ids');
        }
      }
    } catch (e) {
      console.error('Failed to load synced word IDs:', e);
    }

    // 2. 加载未同步的词 ID
    try {
      const unsavedStr = localStorage.getItem('vocab_unsaved_stats_ids');
      if (unsavedStr) {
        const parsed = JSON.parse(unsavedStr);
        Object.values(parsed).forEach((data: any) => {
          if (Array.isArray(data.newWordIds)) data.newWordIds.forEach((id: number) => ids.add(id));
          if (Array.isArray(data.reviewWordIds)) data.reviewWordIds.forEach((id: number) => ids.add(id));
        });
        unsavedStatsRef.current = parsed;
      }
    } catch (e) {
      console.error('Failed to load unsaved word IDs:', e);
    }

    // 3. 加载本地残留的未同步进度数据
    try {
      const unsavedProgressStr = localStorage.getItem('vocab_unsaved_progress');
      if (unsavedProgressStr) {
        unsavedProgressRef.current = JSON.parse(unsavedProgressStr);
      }
    } catch (e) {
      console.error('Failed to load unsaved progress from localStorage:', e);
    }

    recordedWordIdsRef.current = ids;
    console.log('[Stats] Loaded recorded word IDs for today:', Array.from(ids));
  }, []);

  // 累加本地统计数据并同步写入 localStorage
  const incrementLocalStat = useCallback((semesterId: number, type: 'new' | 'review', wordId: number) => {
    // 防重记录
    recordedWordIdsRef.current.add(wordId);

    if (!unsavedStatsRef.current[semesterId]) {
      unsavedStatsRef.current[semesterId] = { newWordIds: [], reviewWordIds: [] };
    }

    const current = unsavedStatsRef.current[semesterId];
    if (type === 'new') {
      if (!current.newWordIds.includes(wordId)) {
        current.newWordIds.push(wordId);
      }
    } else {
      if (!current.reviewWordIds.includes(wordId)) {
        current.reviewWordIds.push(wordId);
      }
    }

    try {
      localStorage.setItem('vocab_unsaved_stats_ids', JSON.stringify(unsavedStatsRef.current));
    } catch (e) {
      console.error('Failed to sync unsaved stats to localStorage:', e);
    }
  }, []);

  // 获取当前的统计更新列表（只更新数字）
  const getStatsUpdates = useCallback(() => {
    return Object.entries(unsavedStatsRef.current).map(([semId, data]) => ({
      semesterId: parseInt(semId),
      date: getStudyDayString(),
      newCount: (data.newWordIds || []).length,
      reviewCount: (data.reviewWordIds || []).length
    })).filter(update => update.newCount > 0 || update.reviewCount > 0);
  }, []);

  // 清理本地及 localStorage 中的统计缓存，并将这些词 ID 移入今日已同步集合中
  const clearStatsUpdates = useCallback(() => {
    const todayStr = getStudyDayString();
    let syncedIds: number[] = [];
    
    try {
      const syncedStr = localStorage.getItem('vocab_synced_today_ids');
      if (syncedStr) {
        const parsed = JSON.parse(syncedStr);
        if (parsed.date === todayStr && Array.isArray(parsed.wordIds)) {
          syncedIds = parsed.wordIds;
        }
      }
    } catch (e) {
      console.error(e);
    }

    // 合并当前的未同步词 ID
    Object.values(unsavedStatsRef.current).forEach((data: any) => {
      if (Array.isArray(data.newWordIds)) {
        data.newWordIds.forEach((id: number) => {
          if (!syncedIds.includes(id)) syncedIds.push(id);
        });
      }
      if (Array.isArray(data.reviewWordIds)) {
        data.reviewWordIds.forEach((id: number) => {
          if (!syncedIds.includes(id)) syncedIds.push(id);
        });
      }
    });

    try {
      localStorage.setItem('vocab_synced_today_ids', JSON.stringify({
        date: todayStr,
        wordIds: syncedIds
      }));
    } catch (e) {
      console.error(e);
    }

    // 清除未同步缓存
    unsavedStatsRef.current = {};
    try {
      localStorage.removeItem('vocab_unsaved_stats_ids');
    } catch (e) {
      console.error('Failed to clear stats in localStorage:', e);
    }
  }, []);

  const [mode, setMode] = useState<StudyMode>('learn');
  // 当前题目的统一载体（learn 模式为 null），取代原先分散的 options/showAnswer/spellResult
  const [currentQuestion, setCurrentQuestion] = useState<StepQuestion | null>(null);
  const [stepFeedback, setStepFeedback] = useState<StepFeedback | null>(null);
  // 答错订正与防盲猜状态
  const sessionWrongCountRef = useRef<Map<number, number>>(new Map());
  const needsReviewSetRef = useRef<Set<number>>(new Set());
  const fastPassWordIdsRef = useRef<Set<number>>(new Set());
  const [isForcedReview, setIsForcedReview] = useState(false);
  const [wrongResolved, setWrongResolved] = useState(false);
  const [wrongCooldownLeft, setWrongCooldownLeft] = useState(0);
  const [sessionType, setSessionType] = useState<'normal' | 'extra'>('normal');
  const [dailyLimit, setDailyLimit] = useState(20);
  const [sessionLimit, setSessionLimit] = useState(20);  // 单次复习上限
  const [unsavedCount, setUnsavedCount] = useState(0);
  const unsavedCountRef = useRef(0);  // 添加 ref 追踪最新值
  const [newWordsInSession, setNewWordsInSession] = useState(0);  // 当前会话已分配的新词数量
  const [keyboardHeight, setKeyboardHeight] = useState(0);  // 键盘高度(px)
  const [showPhonetic, setShowPhonetic] = useState(false);  // 默写模式是否显示音标（默认隐藏）
  // 考频档位筛选（按用户名持久化到 localStorage）
  const [selectedTiers, setSelectedTiers] = useState<WordTier[]>(DEFAULT_SELECTED_TIERS);
  const [tiersReady, setTiersReady] = useState(false);
  // 词表视图的考频切换 tab
  const [listTierFilter, setListTierFilter] = useState<'all' | WordTier>('all');

  // 监听键盘弹出/收起，使用 visualViewport API 精确获取键盘高度
  useEffect(() => {
    if (typeof window === 'undefined') return;
    
    const handleViewportChange = () => {
      const viewport = window.visualViewport;
      if (!viewport) return;
      
      const viewportHeight = viewport.height;
      const windowHeight = window.innerHeight;
      // 键盘高度 = 窗口高度 - 视口高度
      const kbHeight = Math.max(0, windowHeight - viewportHeight);
      
      console.log('[Keyboard] viewportHeight:', viewportHeight, 'windowHeight:', windowHeight, 'keyboardHeight:', kbHeight);
      setKeyboardHeight(kbHeight);
    };
    
    // 使用 visualViewport API（W3C标准方案）
    const viewport = window.visualViewport;
    if (viewport) {
      viewport.addEventListener('resize', handleViewportChange);
      viewport.addEventListener('scroll', handleViewportChange);  // iOS有时触发scroll而非resize
      handleViewportChange();  // 初始化
    }
    
    return () => {
      if (viewport) {
        viewport.removeEventListener('resize', handleViewportChange);
        viewport.removeEventListener('scroll', handleViewportChange);
      }
    };
  }, []);

  // 同步 ref
  useEffect(() => {
    sessionWordsRef.current = sessionWords;
  }, [sessionWords]);
  
  useEffect(() => {
    queueRef.current = queue;
  }, [queue]);
  
  useEffect(() => {
    currentWordRef.current = currentWord;
  }, [currentWord]);
  
  // 只在「学习 / 释义选择」两种题型入场时自动播放发音
  // （语境选词、词形转换、默写由作答逻辑控制，避免泄题与重复朗读）
  useEffect(() => {
    if (currentWord?.id && (mode === 'learn' || mode === 'quiz')) {
      const timer = setTimeout(() => {
        playWord(currentWord.word);
      }, 100);
      return () => clearTimeout(timer);
    }
  }, [currentWord?.id, mode]);

  useEffect(() => {
    unsavedCountRef.current = unsavedCount;
  }, [unsavedCount]);

  // 当用户返回 setup 页面时，重新获取进度数据并重置会话状态
  useEffect(() => {
    async function refreshProgress() {
      if (currentView === 'setup' && isLoggedIn && username && selectedSemesterIds.length > 0) {
        try {
          const progressData = await fetchProgress(username, selectedSemesterIds);
          const progressMap = new Map(progressData.map(p => [p.word_id, p]));
          setAllWords(prev => prev.map(w => ({
            ...w,
            progress: progressMap.get(w.id),
          })));
          // 重置会话相关状态，确保下次开始学习时重新计算
          setNewWordsInSession(0);
        } catch (error) {
          console.error('Refresh progress error:', error);
        }
      }
    }
    refreshProgress();
  }, [currentView, isLoggedIn, username]);

  // 初始化 - 恢复登录态（30 天会话 cookie 优先），未登录则进入匿名模式
  useEffect(() => {
    loadRecordedWordIds();
    // 加载持久化的学习节奏设置（每日新词/复习上限，默认 20/20）
    try {
      const savedDaily = parseInt(localStorage.getItem('vocab_daily_limit') ?? '');
      if (!isNaN(savedDaily) && savedDaily >= 0 && savedDaily <= 100) setDailyLimit(savedDaily);
      const savedSession = parseInt(localStorage.getItem('vocab_session_limit') ?? '');
      if ([10, 20, 30, 40].includes(savedSession)) setSessionLimit(savedSession);
    } catch (e) {
      console.error('Failed to load limit settings:', e);
    }

    (async () => {
      // 1) 先尝试用 httpOnly 会话 cookie 静默恢复登录态（30 天内无需重新登录）
      try {
        const res = await fetch('/api/auth/session');
        if (res.ok) {
          const data = await res.json();
          if (data.authenticated && data.user && !data.user.username.startsWith(ANON_PREFIX)) {
            setUsername(data.user.username);
            setIsLoggedIn(true);
            setIsAnonymous(false);
            localStorage.setItem('vocab_username', data.user.username);
            setIsCheckingAuth(false);
            return;
          }
        }
      } catch {
        // 网络异常时退回本地记忆
      }

      // 2) 未登录 → 匿名模式：向服务端申请（或复用）匿名设备身份
      try {
        const res = await fetch('/api/auth/device-login', { method: 'POST' });
        if (res.ok) {
          const data = await res.json();
          if (data.success && data.user?.username) {
            setUsername(data.user.username);
            setIsAnonymous(true);
            setIsLoggedIn(true);
            setIsCheckingAuth(false);
            return;
          }
        }
      } catch {
        // ignore
      }

      // 3) 匿名身份不可用（离线/后端异常）→ 退回登录页
      const savedUsername = localStorage.getItem('vocab_username');
      if (savedUsername) {
        setUsername(savedUsername);
        setIsLoggedIn(true);
      }
      setIsCheckingAuth(false);
    })();
  }, [loadRecordedWordIds]);

  // 启动/登录时，同步 localStorage 中可能残留的未提交进度和统计数据
  useEffect(() => {
    async function syncUnsavedData() {
      if (isLoggedIn && username) {
        try {
          const savedStatsStr = localStorage.getItem('vocab_unsaved_stats_ids');
          const savedProgressStr = localStorage.getItem('vocab_unsaved_progress');

          if (savedStatsStr || savedProgressStr) {
            // 立即从 localStorage 中移除，防止 React 18 双挂载 (Double-mount) 引起的并发双发请求
            if (savedStatsStr) {
              localStorage.removeItem('vocab_unsaved_stats_ids');
            }
            if (savedProgressStr) {
              localStorage.removeItem('vocab_unsaved_progress');
            }

            let statsUpdates: any[] = [];
            let savedStats: any = null;
            if (savedStatsStr) {
              savedStats = JSON.parse(savedStatsStr);
              statsUpdates = Object.entries(savedStats).map(([semId, data]: [string, any]) => ({
                semesterId: parseInt(semId),
                date: getStudyDayString(),
                newCount: (data.newWordIds || []).length,
                reviewCount: (data.reviewWordIds || []).length
              })).filter(update => update.newCount > 0 || update.reviewCount > 0);
            }

            let progressList: any[] = [];
            if (savedProgressStr) {
              const savedProgressMap = JSON.parse(savedProgressStr);
              progressList = Object.values(savedProgressMap);
            }

            if (progressList.length > 0 || statsUpdates.length > 0) {
              console.log('[Init Sync] 检测到本地有未上报的数据，开始补录:', { progressCount: progressList.length, statsUpdates });
              const res = await fetch('/api/progress', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ username, progress: progressList, statsUpdates }),
              });
              if (res.ok) {
                console.log('[Init Sync] 本地残留数据补录成功');
                
                // 清空内存中的进度缓存
                unsavedProgressRef.current = {};

                // 将补录成功的单词 ID 合并到“今日已同步”集合中
                if (savedStats) {
                  const todayStr = getStudyDayString();
                  let syncedIds: number[] = [];
                  try {
                    const syncedStr = localStorage.getItem('vocab_synced_today_ids');
                    if (syncedStr) {
                      const parsed = JSON.parse(syncedStr);
                      if (parsed.date === todayStr && Array.isArray(parsed.wordIds)) {
                        syncedIds = parsed.wordIds;
                      }
                    }
                  } catch (e) {
                    console.error(e);
                  }

                  Object.values(savedStats).forEach((data: any) => {
                    if (Array.isArray(data.newWordIds)) {
                      data.newWordIds.forEach((id: number) => {
                        if (!syncedIds.includes(id)) syncedIds.push(id);
                      });
                    }
                    if (Array.isArray(data.reviewWordIds)) {
                      data.reviewWordIds.forEach((id: number) => {
                        if (!syncedIds.includes(id)) syncedIds.push(id);
                      });
                    }
                  });

                  try {
                    localStorage.setItem('vocab_synced_today_ids', JSON.stringify({
                      date: todayStr,
                      wordIds: syncedIds
                    }));
                  } catch (e) {
                    console.error(e);
                  }
                }
              } else {
                console.error('[Init Sync] 本地残留数据补录失败，尝试恢复本地缓存');
                // 如果失败且本地没有新的写入，则恢复回去
                if (savedStatsStr && !localStorage.getItem('vocab_unsaved_stats_ids')) {
                  localStorage.setItem('vocab_unsaved_stats_ids', savedStatsStr);
                }
                if (savedProgressStr && !localStorage.getItem('vocab_unsaved_progress')) {
                  localStorage.setItem('vocab_unsaved_progress', savedProgressStr);
                }
              }
            }
          }
        } catch (e) {
          console.error('[Init Sync] 解析或同步本地残留数据失败:', e);
        }
      }
    }
    syncUnsavedData();
  }, [isLoggedIn, username]);

  // 监听页面可见性变化，当网页切后台、手机锁屏、切换应用时立即将本地未上报数据同步至服务器
  useEffect(() => {
    const handleVisibilityChange = async () => {
      if (document.visibilityState === 'hidden' && isLoggedIn && username) {
        const progressList = getUnsavedProgressList();
        const statsUpdates = getStatsUpdates();

        if (progressList.length > 0 || statsUpdates.length > 0) {
          console.log('[Visibility] 页面切入后台，开始同步未保存数据:', { progressCount: progressList.length, statsUpdatesCount: statsUpdates.length });
          
          // 备份以防发送失败
          const backupProgressStr = JSON.stringify(unsavedProgressRef.current);
          const backupStatsStr = JSON.stringify(unsavedStatsRef.current);

          // 同步清空，防止重入或重复发送
          clearUnsavedProgress();
          clearStatsUpdates();
          setUnsavedCount(0);
          unsavedCountRef.current = 0;

          try {
            const result = await saveProgress(username, progressList, statsUpdates);
            if (!result || !result.success) {
              console.error('[Visibility] saveProgress failed, restoring cache');
              restoreUnsavedData(backupProgressStr, backupStatsStr);
            }
          } catch (e) {
            console.error('[Visibility] saveProgress error, restoring cache', e);
            restoreUnsavedData(backupProgressStr, backupStatsStr);
          }
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [isLoggedIn, username, getUnsavedProgressList, getStatsUpdates, clearUnsavedProgress, clearStatsUpdates, restoreUnsavedData]);

  // 加载学期数据
  useEffect(() => {
    async function loadSemesters() {
      try {
        let semesterData = await fetchSemesters();
        
        if (!semesterData || semesterData.length === 0) {
          await initSampleData();
          semesterData = await fetchSemesters();
        }
        
        setSemesters(semesterData);
      } catch (error) {
        console.error('Load semesters error:', error);
      }
    }
    
    if (isLoggedIn) {
      loadSemesters();
    }
  }, [isLoggedIn]);

  // 加载保存的学期选择
  useEffect(() => {
    if (isLoggedIn && semesters.length > 0) {
      const savedSelection = localStorage.getItem(`vocab_selected_semesters_${username}`);
      if (savedSelection) {
        setSelectedSemesterIds(JSON.parse(savedSelection));
      }
    }
  }, [isLoggedIn, username, semesters]);

  // 加载单词和进度（带内存缓存 + 250ms 防抖 + 竞态保护，避免连续多选分类时反复重拉）
  useEffect(() => {
    if (!isLoggedIn || !username) return;
    if (selectedSemesterIds.length === 0) {
      loadRequestIdRef.current += 1;
      setAllWords([]);
      setIsLoading(false);
      return;
    }

    const requestId = ++loadRequestIdRef.current;
    const missingIds = selectedSemesterIds.filter(id => !vocabCacheRef.current.has(id));

    // 若全部已缓存，先立即同步显示词表，只后台静默更新进度
    setIsLoading(true);
    const timer = setTimeout(async () => {
      try {
        if (missingIds.length > 0) {
          const fetchedArrays = await Promise.all(missingIds.map(id => fetchVocabWords(id)));
          missingIds.forEach((id, idx) => {
            vocabCacheRef.current.set(id, fetchedArrays[idx] || []);
          });
        }
        if (requestId !== loadRequestIdRef.current) return;

        const allWordsFlat = selectedSemesterIds.flatMap(id => vocabCacheRef.current.get(id) || []);
        const progressData = await fetchProgress(username, selectedSemesterIds);
        if (requestId !== loadRequestIdRef.current) return;

        const progressMap = new Map(progressData.map(p => [p.word_id, p]));
        const wordsWithProgress: WordWithProgress[] = allWordsFlat.map(w => ({
          ...w,
          progress: progressMap.get(w.id),
        }));

        setAllWords(wordsWithProgress);
      } catch (error) {
        console.error('Load words error:', error);
      } finally {
        if (requestId === loadRequestIdRef.current) {
          setIsLoading(false);
        }
      }
    }, missingIds.length > 0 ? 250 : 120);

    return () => clearTimeout(timer);
  }, [isLoggedIn, username, selectedSemesterIds]);

  // 保存学期选择
  useEffect(() => {
    if (username && selectedSemesterIds.length > 0) {
      localStorage.setItem(`vocab_selected_semesters_${username}`, JSON.stringify(selectedSemesterIds));
    }
  }, [username, selectedSemesterIds]);

  // 读取当前用户的考频档位选择（缺省三档全选）
  useEffect(() => {
    if (!username) {
      setTiersReady(false);
      return;
    }
    let next: WordTier[] = DEFAULT_SELECTED_TIERS;
    try {
      const raw = localStorage.getItem(TIERS_STORAGE_KEY_PREFIX + username);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          const valid = parsed.filter((t): t is WordTier => t === 'high' || t === 'mid' || t === 'low');
          if (valid.length > 0) next = valid;
        }
      }
    } catch (e) {
      console.error('Failed to load tier selection:', e);
    }
    setSelectedTiers(next);
    setTiersReady(true);
  }, [username]);

  // 保存考频档位选择（等读取完成后再写，避免用旧值覆盖新用户的设置）
  useEffect(() => {
    if (!username || !tiersReady) return;
    try {
      localStorage.setItem(TIERS_STORAGE_KEY_PREFIX + username, JSON.stringify(selectedTiers));
    } catch (e) {
      console.error('Failed to save tier selection:', e);
    }
  }, [username, selectedTiers, tiersReady]);

  // 当前考频范围内的词条（学习范围受 selectedTiers 约束）
  const scopedWords = useMemo(
    () => allWords.filter(w => selectedTiers.includes(normalizeTier(w.tier))),
    [allWords, selectedTiers]
  );

  /**
   * 把匿名期间产生、尚未落入正式账号的数据合并到正式账号：
   * 匿名设备账号（anon:xxx）里已落库的进度需要带上正式用户名重新 upsert。
   */
  const mergeAnonymousData = useCallback(async (targetUsername: string, fromAnonUsername?: string) => {
    try {
      // POST /api/progress 的字段是 camelCase（wordId/semesterId/state/nextReview/ef/interval/failureCount/inPenalty）
      const progressList: any[] = [];

      // 1) 从匿名账号（服务端）拉取已落库的进度
      if (fromAnonUsername) {
        try {
          const res = await fetch(`/api/progress?username=${encodeURIComponent(fromAnonUsername)}`, { cache: 'no-store' });
          if (res.ok) {
            const data = await res.json();
            for (const p of data.progress || []) {
              // 只合并匿名账号里「已学习过」的词条（new 状态没有意义）
              if (!p || p.state === 'new') continue;
              progressList.push({
                wordId: p.word_id,
                semesterId: p.semester_id,
                state: p.state,
                nextReview: p.next_review,
                ef: p.ef,
                interval: p.interval,
                failureCount: p.failure_count,
                inPenalty: p.in_penalty ? 1 : 0,
              });
            }
          }
        } catch (e) {
          console.error('[Merge] 拉取匿名进度失败:', e);
        }
      }

      // 2) 本地尚未提交的进度（若有），以本地为准覆盖同词条
      try {
        const savedProgressStr = localStorage.getItem('vocab_unsaved_progress');
        if (savedProgressStr) {
          const savedProgressMap = JSON.parse(savedProgressStr);
          for (const item of Object.values(savedProgressMap) as any[]) {
            if (!item) continue;
            const wordId = item.wordId ?? item.word_id;
            if (wordId === undefined) continue;
            const existing = progressList.find((p) => p.wordId === wordId);
            if (existing) Object.assign(existing, { ...item, wordId });
            else progressList.push({ ...item, wordId });
          }
        }
      } catch {}

      if (progressList.length > 0) {
        try {
          const res = await fetch('/api/progress', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username: targetUsername, progress: progressList, statsUpdates: [] }),
            keepalive: true,
          });
          if (!res.ok) {
            console.error('[Merge] 写入正式账号失败:', await res.text().catch(() => ''));
          }
        } catch (e) {
          console.error('[Merge] 写入正式账号失败:', e);
        }
      }
    } catch (e) {
      console.error('[Merge] 合并匿名数据失败:', e);
    }
  }, []);


  // 登录处理
  const handleLogin = async () => {
    const uname = inputUsername.trim();
    if (!uname) {
      setLoginError('请输入用户名');
      return;
    }

    setLoginError('');
    const prevAnon = isAnonymous ? username : '';

    // 1) 正式登录：走 /api/auth/login 拿 30 天 httpOnly 会话 cookie
    //    （账号密码错误会失败，不自动注册新账号）
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: uname, password: inputPassword || '' }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setLoginError(data.error || '用户名或密码错误');
        return;
      }

      // 2) 匿名学习过 → 把匿名账号里已落库的进度合并到正式账号
      if (prevAnon && prevAnon !== uname) {
        await mergeAnonymousData(uname, prevAnon);
      }

      setUsername(data.user.username);
      setIsLoggedIn(true);
      setIsAnonymous(false);
      setCurrentView('setup');
      localStorage.setItem('vocab_username', data.user.username);
      if (data.user?.isAdmin) {
        localStorage.setItem('vocab_is_admin', 'true');
      }
    } catch (e) {
      setLoginError('网络错误，请稍后再试');
    }
  };

  // 退出登录：匿名模式点「退出」= 结束访客会话回登录页；
  // 正式用户退出 = 调 /api/auth/logout 清会话 cookie 与匿名设备 cookie
  const handleLogout = async () => {
    const wasAnon = isAnonymous;
    if (!confirm(wasAnon ? '结束访客学习，返回登录页？' : '确定退出登录？您的进度会保存在服务器上，下次登录可继续。')) {
      return;
    }
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } catch {}
    localStorage.removeItem('vocab_username');
    localStorage.removeItem('vocab_is_admin');
    setUsername('');
    setIsLoggedIn(false);
    setIsAnonymous(false);
    setSelectedSemesterIds([]);
    setAllWords([]);
    setCurrentView('setup');
  };

  // Get dashboard stats（受当前考频筛选影响）
  const getStats = useCallback(() => {
    const scoped = scopedWords;
    const total = scoped.length;

    // 已学习：有进度且状态不是'new'的单词
    const learnedCount = scoped.filter(w =>
      w.progress && w.progress.state !== 'new'
    ).length;

    // 使用凌晨4点分界的复习判断
    const reviewCount = scoped.filter(w =>
      w.progress &&
      w.progress.state !== 'new' &&
      w.progress.next_review &&
      isDueForReview(w.progress.next_review)
    ).length;

    const hardCount = scoped.filter(w =>
      w.progress && w.progress.failure_count > 3
    ).length;

    // Per-category stats
    const categoryStats = semesters
      .filter(s => selectedSemesterIds.includes(s.id))
      .map(s => {
        const categoryWords = scoped.filter(w => w.semester_id === s.id);
        return {
          id: s.id,
          name: s.name,
          total: categoryWords.length,
          learnedCount: categoryWords.filter(w => w.progress && w.progress.state !== 'new').length,
          reviewCount: categoryWords.filter(w =>
            w.progress &&
            w.progress.state !== 'new' &&
            w.progress.next_review &&
            isDueForReview(w.progress.next_review)
          ).length,
          hardCount: categoryWords.filter(w => w.progress && w.progress.failure_count > 3).length,
        };
      });

    // 三档考频汇总（始终基于全部词库，不受筛选影响）
    const tierStats = WORD_TIERS.map(tier => {
      const tierWords = allWords.filter(w => normalizeTier(w.tier) === tier);
      return {
        tier,
        label: TIER_CONFIG[tier].label,
        shortLabel: TIER_CONFIG[tier].shortLabel,
        goalLabel: TIER_CONFIG[tier].goalLabel,
        total: tierWords.length,
        learnedCount: tierWords.filter(w => w.progress && w.progress.state !== 'new').length,
        reviewCount: tierWords.filter(w =>
          w.progress &&
          w.progress.state !== 'new' &&
          w.progress.next_review &&
          isDueForReview(w.progress.next_review)
        ).length,
        hardCount: tierWords.filter(w => w.progress && w.progress.failure_count > 3).length,
      };
    });

    return { total, learnedCount, reviewCount, hardCount, categoryStats, tierStats };
  }, [scopedWords, allWords, semesters, selectedSemesterIds]);
  const stats = getStats();

  // Start learning session
  // type: 'normal' - 从主页开始，包含新词+复习词
  // type: 'extra' - 继续复习，只包含复习词（纯粹复习模式）
  const startSession = async (type: 'normal' | 'extra') => {
    if (allWords.length === 0) {
      alert('请先选择分类！');
      return;
    }

    if (scopedWords.length === 0) {
      alert('当前考频范围内没有单词，请调整考频筛选！');
      return;
    }

    // 从 localStorage 重新加载今日已上报及本地未同步的单词统计记录，进行增量防重
    loadRecordedWordIds();

    setSessionType(type);

    // 按考频筛选 + 高频优先抽取本轮词表（复习词/新词配额与排序由 tier-engine 负责）
    const { selected, newAllocatedCount } = selectSessionWords(allWords, selectedTiers, {
      type,
      sessionLimit,
      dailyLimit,
      newWordsAlreadyAllocated: newWordsInSession,
    });

    if (selected.length === 0) {
      alert(type === 'extra' ? '没有更多需要复习的单词了！' : '今日任务已完成！');
      return;
    }

    // 新词只在「开始学习」时分配
    if (newAllocatedCount > 0) {
      setNewWordsInSession(prev => prev + newAllocatedCount);
    }

    // 重置本轮答错次数与强制复盘队列
    sessionWrongCountRef.current = new Map();
    needsReviewSetRef.current = new Set();
    fastPassWordIdsRef.current = new Set();
    setIsForcedReview(false);
    setWrongResolved(false);
    setWrongCooldownLeft(0);

    // SessionWord 的构造统一交给 tier-engine（studySteps / penaltyMode / penaltyTarget）
    const session: SessionWord[] = shuffleArray(selected).map(w => buildSessionWord(w, allWords));

    const initialQueue = session.slice(0, 30);
    setSessionWords(session);
    sessionWordsRef.current = session;  // 同步更新 ref
    setQueue(initialQueue);
    queueRef.current = initialQueue;  // 同步更新 ref
    setCurrentView('study');
    nextCard(session, initialQueue);
  };
  // Next card logic - 题型与题目由 tier-engine 决定
  // tempStep: 0=未开始, 1=进行中, 1.5=已过首题, 2=完成
  const nextCard = (currentSessionWords: SessionWord[], currentQueue: SessionWord[]) => {
    setStepFeedback(null);
    setWrongResolved(false);
    setWrongCooldownLeft(0);

    const pending = currentQueue.filter(w => w.tempStep < 2);

    if (pending.length === 0) {
      const remaining = currentSessionWords.filter(w => w.tempStep < 2);
      if (remaining.length === 0) {
        finishSession();
        return;
      }
      const newQueue = remaining.slice(0, 30);
      setQueue(newQueue);
      queueRef.current = newQueue;
      nextCard(currentSessionWords, newQueue);
      return;
    }

    // 避免连续出现同一个单词
    const currentWordId = currentWordRef.current?.id;
    const candidates = pending.filter(w => w.id !== currentWordId);
    const next = candidates.length > 0
      ? candidates[Math.floor(Math.random() * candidates.length)]
      : pending[0];

    setCurrentWord(next);
    currentWordRef.current = next;

    // 同一词本轮累计答错 >= 2 次：先插入一次「识记复盘页」，再继续测试
    if (needsReviewSetRef.current.has(next.id)) {
      setIsForcedReview(true);
      setMode('learn');
      setCurrentQuestion(null);
      return;
    }

    setIsForcedReview(false);
    // 题型（learn/quiz/context_quiz/transform/spell，含惩罚模式题型）与题目
    const newMode = getCurrentStudyMode(next);
    setMode(newMode);
    setCurrentQuestion(generateStepQuestion(next, newMode, allWords));
  };
  // 统一作答处理：推进状态机 → 同步会话容器 → 播放发音 → 写库
  const handleStepAnswer = async (
    isCorrect: boolean,
    meta: { correctAnswerText: string; selectedOption?: string; userInput?: string; explanation?: string }
  ) => {
    const word = currentWordRef.current;
    if (!word) return;

    const res = advanceSessionWord(word, mode, isCorrect);
    const updated = res.updatedWord;

    // 记录本轮该词答错次数，>= 2 次时排入下次出现前的识记复盘
    let nextWrongCount = sessionWrongCountRef.current.get(word.id) ?? 0;
    if (!isCorrect) {
      // 快筛词一旦默写出错，立即取消快筛资格，回归正常 high 流程
      fastPassWordIdsRef.current.delete(word.id);
      nextWrongCount += 1;
      sessionWrongCountRef.current.set(word.id, nextWrongCount);
      if (nextWrongCount >= 2) {
        needsReviewSetRef.current.add(word.id);
      }
      setWrongResolved(false);
      if (mode === 'quiz' || mode === 'context_quiz') {
        const hasRichExplanation = Boolean(meta.explanation?.trim() || word.usage_note?.trim());
        setWrongCooldownLeft(hasRichExplanation ? 3 : 2);
      } else {
        setWrongCooldownLeft(0);
      }
    } else {
      setWrongResolved(true);
      setWrongCooldownLeft(0);
    }

    // 同步 sessionWords / queue / currentWord 三处状态
    const applyUpdated = (list: SessionWord[]) =>
      list.map(w => (w.id === updated.id ? updated : w));

    const updatedSessionWords = applyUpdated(sessionWordsRef.current);
    setSessionWords(updatedSessionWords);
    sessionWordsRef.current = updatedSessionWords;

    const updatedQueue = applyUpdated(queueRef.current);
    setQueue(updatedQueue);
    queueRef.current = updatedQueue;

    setCurrentWord(updated);
    currentWordRef.current = updated;

    // 语境 / 词形 / 默写作答后立即重播发音，强化音形对应
    if (mode === 'context_quiz' || mode === 'transform' || mode === 'spell') {
      playWord(word.word);
    }

    setStepFeedback({
      correct: isCorrect,
      completed: res.completed,
      needMore: res.needMore,
      stayOnSameWord: res.stayOnSameWord,
      correctAnswerText: meta.correctAnswerText,
      selectedOption: meta.selectedOption,
      userInput: meta.userInput,
      explanation: meta.explanation,
      sessionWrongCount: !isCorrect ? nextWrongCount : undefined,
    });

    // 仅在本轮题型全部完成（或惩罚达标）时写入服务端进度
    if (res.shouldUpdateProgress) {
      await updateWordState(updated, true, res.justFinishedPenalty);
    }
  };

  // 选择题答错冷却倒计时
  useEffect(() => {
    if (wrongCooldownLeft <= 0) return;
    const timer = window.setTimeout(() => {
      setWrongCooldownLeft((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [wrongCooldownLeft]);

  // 释义选择题（中文选项）
  const handleQuizAnswer = async (answer: string) => {
    if (!currentWord || stepFeedback) return;
    const q = currentQuestion;
    const correctAnswer = q && q.mode === 'quiz' ? q.correctAnswer : currentWord.meaning;
    const isCorrect = answer === correctAnswer;
    await handleStepAnswer(isCorrect, { correctAnswerText: correctAnswer, selectedOption: answer });
  };

  // 语境选词填空 / 语境辨义
  const handleContextAnswer = async (option: string) => {
    if (!currentWord || stepFeedback) return;
    const q = currentQuestion;
    if (!q || q.mode !== 'context_quiz') return;
    const isCorrect = option === q.correctAnswer;
    await handleStepAnswer(isCorrect, {
      correctAnswerText: q.correctAnswer,
      selectedOption: option,
      explanation: q.explanation,
    });
  };

  // 选择题答错后点击绿色正确项完成确认
  const handleConfirmWrongChoice = () => {
    if (wrongCooldownLeft > 0 || !stepFeedback || stepFeedback.correct) return;
    setWrongResolved(true);
    if (currentWordRef.current) {
      playWord(currentWordRef.current.word);
    }
  };

  // 默写
  const handleSpellSubmit = async (input: string) => {
    if (!currentWord || stepFeedback) return;
    const q = currentQuestion;
    const answer = q && q.mode === 'spell' ? q.answer : currentWord.word;
    const isCorrect = checkSpellingAnswer(input, answer);
    await handleStepAnswer(isCorrect, { correctAnswerText: answer, userInput: input });
  };

  // 词形转换 / 搭配填空
  const handleTransformSubmit = async (input: string) => {
    if (!currentWord || stepFeedback) return;
    const q = currentQuestion;
    if (!q || q.mode !== 'transform') return;
    const isCorrect = checkSpellingAnswer(input, q.answer);
    await handleStepAnswer(isCorrect, {
      correctAnswerText: q.answer,
      userInput: input,
      explanation: q.explanation,
    });
  };

  // 底部「提交」按钮统一入口（默写 / 词形转换共用）
  const handleInputSubmit = async () => {
    const el =
      (document.getElementById('transform-input') as HTMLInputElement | null) ??
      (document.getElementById('spell-input') as HTMLInputElement | null);
    const value = el?.value ?? '';
    if (!value.trim()) return;
    if (currentQuestion && currentQuestion.mode === 'transform') {
      await handleTransformSubmit(value);
    } else {
      await handleSpellSubmit(value);
    }
  };
  const updateWordState = async (word: SessionWord, success: boolean, justFinishedPenalty: boolean = false) => {
    const currentEf = word.progress?.ef ?? 25;
    const currentInterval = word.progress?.interval ?? 0;
    const currentFailureCount = word.progress?.failure_count ?? 0;
    
    // 判断是否为新词（之前没有进度或状态为 new）
    const isNewWord = !word.progress || word.progress.state === 'new';
    
    console.log('[updateWordState]', {
      wordId: word.id,
      word: word.word,
      success,
      isNewWord,
      currentEf: currentEf / 10,
      currentInterval,
      currentFailureCount,
      wordInPenalty: word.inPenalty,
      justFinishedPenalty
    });

    // 判定并记录本地统计缓存
    const wordId = word.id;
    if (!recordedWordIdsRef.current.has(wordId)) {
      recordedWordIdsRef.current.add(wordId);
      if (word.isNewThisSession) {
        if (success) {
          if (justFinishedPenalty) {
            // 新词答错后惩罚毕业：计为复习
            incrementLocalStat(word.semester_id, 'review', wordId);
          } else {
            // 新词直接一次拼对：计为新词
            incrementLocalStat(word.semester_id, 'new', wordId);
          }
        }
      } else {
        // 老词首次交互（无论对错）：计为复习
        incrementLocalStat(word.semester_id, 'review', wordId);
      }
    } else {
      // 已经记录过该词（可能是在同一 session 之前保存过进度的老词，或者新词答错本次惩罚毕业）
      if (word.isNewThisSession && success && justFinishedPenalty) {
        incrementLocalStat(word.semester_id, 'review', wordId);
      }
    }
    
    const isFastPassSuccess =
      success &&
      !justFinishedPenalty &&
      isNewWord &&
      fastPassWordIdsRef.current.has(word.id);
    const { ef, interval, nextReview } = calculateNextReview(
      success, 
      currentEf, 
      currentInterval, 
      isNewWord,
      currentFailureCount,
      justFinishedPenalty,
      normalizeTier(word.tier),
      isFastPassSuccess ? PRIMARY_FAST_PASS_INTERVAL_DAYS : undefined
    );
    fastPassWordIdsRef.current.delete(word.id);
    
    // HTML: w.state = success ? 'review' : 'learning'
    const newState = success ? 'review' : 'learning' as 'review' | 'learning';
    
    // 更新failureCount：答错或刚完成惩罚模式时+1，直接答对时保持
    const newFailureCount = (justFinishedPenalty || !success) ? currentFailureCount + 1 : currentFailureCount;
    
    const progressUpdate = {
      wordId: word.id,
      semesterId: word.semester_id,
      state: newState,
      nextReview: nextReview,  // 已经是日期字符串 "YYYY-MM-DD"
      ef,
      interval,
      failureCount: newFailureCount,
      penaltyProgress: 0,
      inPenalty: !success && !justFinishedPenalty,
    };

    // 缓存本地进度到 localStorage，防止刷新/强退丢失进度
    cacheLocalProgress(word.id, progressUpdate);

    // 使用函数式更新确保计数正确
    const newCount = unsavedCountRef.current + 1;
    setUnsavedCount(newCount);
    unsavedCountRef.current = newCount;  // 立即同步 ref
    
    // 更新本地 sessionWords 中的 progress，确保 finishSession 能保存完整数据
    setSessionWords(prev => {
      const updated = prev.map(w => {
        if (w.id === word.id) {
          const newProgress = {
            ...w.progress,
            id: w.progress?.id ?? 0,
            username: w.progress?.username ?? username,
            word_id: w.id,
            semester_id: w.semester_id,
            state: newState,
            ef,
            interval,
            next_review: nextReview,  // 已经是日期字符串 "YYYY-MM-DD"
            failure_count: newFailureCount,
            penalty_progress: 0,
            in_penalty: !success,
            created_at: w.progress?.created_at ?? new Date().toISOString(),
            updated_at: new Date().toISOString(),
          };
          return {
            ...w,
            progress: newProgress as UserProgress,
          };
        }
        return w;
      });
      sessionWordsRef.current = updated;  // 同步更新 ref
      return updated;
    });
    
    // 使用 ref 检查，确保使用 dynamic 判定自动同步
    if (newCount >= 4) {
      // 1. 同步清空进度计数，防止在 await 期间再次触发 saveProgress
      setUnsavedCount(0);
      unsavedCountRef.current = 0;

      // 2. 提取并同步清空进度及统计缓存，防止在 await 期间重复提交统计
      const progressList = getUnsavedProgressList();
      const statsUpdates = getStatsUpdates();
      
      const backupProgressStr = JSON.stringify(unsavedProgressRef.current);
      const backupStatsStr = JSON.stringify(unsavedStatsRef.current);

      clearUnsavedProgress();
      clearStatsUpdates();

      try {
        const result = await saveProgress(username, progressList, statsUpdates);
        if (!result || !result.success) {
          console.error('[updateWordState] saveProgress failed, restoring cache');
          restoreUnsavedData(backupProgressStr, backupStatsStr);
        }
      } catch (e) {
        console.error('[updateWordState] saveProgress error, restoring cache', e);
        restoreUnsavedData(backupProgressStr, backupStatsStr);
      }
    }
  };

  const finishSession = async () => {
    if (isSavingRef.current) return;
    isSavingRef.current = true;

    // 使用 ref 获取最新的 sessionWords 数据
    const currentSessionWords = sessionWordsRef.current;
    
    console.log('[finishSession] 开始保存进度');
    console.log('[finishSession] sessionWords 数量:', currentSessionWords.length);
    console.log('[finishSession] sessionWords 详情:', currentSessionWords.map(w => ({
      id: w.id,
      word: w.word,
      tempStep: w.tempStep,
      progress: w.progress
    })));
    
    // 找出所有有进度更新的单词（包括新学的和已复习的）
    const progressToSave = currentSessionWords
      .filter(w => w.progress && w.progress.state !== 'new')
      .map(w => ({
        wordId: w.id,
        semesterId: w.semester_id,
        state: w.progress!.state,
        nextReview: w.progress!.next_review || getStudyDayString(),  // 使用学习日日期字符串
        ef: w.progress!.ef ?? 25,
        interval: w.progress!.interval ?? 0,
        failureCount: w.progress!.failure_count ?? 0,
        penaltyProgress: 0,
        inPenalty: w.progress!.in_penalty ?? false,  // 保留惩罚状态
      }));
    
    console.log('[finishSession] progressToSave:', progressToSave);
    
    const statsUpdates = getStatsUpdates();

    const backupProgressStr = JSON.stringify(unsavedProgressRef.current);
    const backupStatsStr = JSON.stringify(unsavedStatsRef.current);

    // 同步清空，防止重入或后续重复保存
    clearStatsUpdates();
    clearUnsavedProgress();
    setUnsavedCount(0);
    unsavedCountRef.current = 0;

    try {
      if (progressToSave.length > 0 || statsUpdates.length > 0) {
        console.log('[finishSession] 调用 saveProgress', { progressCount: progressToSave.length, statsUpdatesCount: statsUpdates.length });
        const result = await saveProgress(username, progressToSave, statsUpdates);
        console.log('[finishSession] saveProgress 结果:', result);
        if (!result || !result.success) {
          console.error('[finishSession] saveProgress failed, restoring cache');
          restoreUnsavedData(backupProgressStr, backupStatsStr);
        }
      } else {
        console.log('[finishSession] 没有进度或统计需要保存');
      }
    } catch (e) {
      console.error('[finishSession] saveProgress error, restoring cache', e);
      restoreUnsavedData(backupProgressStr, backupStatsStr);
    } finally {
      isSavingRef.current = false;
      if (selectedSemesterIds.length > 0) {
        const progressData = await fetchProgress(username, selectedSemesterIds);
        const progressMap = new Map(progressData.map(p => [p.word_id, p]));
        const wordsWithProgress = allWords.map(w => ({
          ...w,
          progress: progressMap.get(w.id),
        }));
        setAllWords(wordsWithProgress);
      }
      setCurrentView('finish');
    }
  };

  // handleNext - 统一「下一题 / 继续」入口
  const handleNext = async () => {
    // 使用 ref 获取最新值
    const currentSessionWords = sessionWordsRef.current;
    const currentQueue = queueRef.current;

    // 学习模式：推进到该词的下一个题型（若是因连错触发的复盘，则不推进步序直接回到当前测试）
    if (mode === 'learn') {
      const word = currentWordRef.current;
      if (!word) return;

      if (isForcedReview) {
        needsReviewSetRef.current.delete(word.id);
        setIsForcedReview(false);
        const resumeMode = getCurrentStudyMode(word);
        setMode(resumeMode);
        setCurrentQuestion(generateStepQuestion(word, resumeMode, allWords));
        return;
      }

      const res = advanceSessionWord(word, 'learn', true);
      const updated = res.updatedWord;

      const applyUpdated = (list: SessionWord[]) =>
        list.map(w => (w.id === updated.id ? updated : w));

      const updatedSessionWords = applyUpdated(currentSessionWords);
      setSessionWords(updatedSessionWords);
      sessionWordsRef.current = updatedSessionWords;

      const updatedQueue = applyUpdated(currentQueue);
      setQueue(updatedQueue);
      queueRef.current = updatedQueue;

      setCurrentWord(updated);
      currentWordRef.current = updated;

      if (res.shouldUpdateProgress) {
        await updateWordState(updated, true, res.justFinishedPenalty);
      }

      nextCard(updatedSessionWords, updatedQueue);
      return;
    }

    if (!stepFeedback) return;
    if (!stepFeedback.correct && !wrongResolved) return;

    // 惩罚模式连续答对但尚未达标：留在当前词继续作答
    if (stepFeedback.stayOnSameWord) {
      setStepFeedback(null);
      const word = currentWordRef.current;
      if (word) {
        const nextMode = getCurrentStudyMode(word);
        setMode(nextMode);
        setCurrentQuestion(generateStepQuestion(word, nextMode, allWords));
      }
      return;
    }

    nextCard(currentSessionWords, currentQueue);
  };

  // 键盘快捷键：
  // 1) 学习卡页或答对后，按 Enter 直接进入下一题 / 下一页
  // 2) 选择题（释义选择 / 语境辨义 / 语境选词）未作答时，按 1/2/3/4 快速选择对应选项
  const handleNextRef = useRef(handleNext);
  handleNextRef.current = handleNext;
  const handleQuizAnswerRef = useRef(handleQuizAnswer);
  handleQuizAnswerRef.current = handleQuizAnswer;
  const handleContextAnswerRef = useRef(handleContextAnswer);
  handleContextAnswerRef.current = handleContextAnswer;
  const currentQuestionRef = useRef(currentQuestion);
  currentQuestionRef.current = currentQuestion;
  const stepFeedbackRef = useRef(stepFeedback);
  stepFeedbackRef.current = stepFeedback;
  const wrongResolvedRef = useRef(wrongResolved);
  wrongResolvedRef.current = wrongResolved;
  const wrongCooldownLeftRef = useRef(wrongCooldownLeft);
  wrongCooldownLeftRef.current = wrongCooldownLeft;
  const handleConfirmWrongChoiceRef = useRef(handleConfirmWrongChoice);
  handleConfirmWrongChoiceRef.current = handleConfirmWrongChoice;

  useEffect(() => {
    if (currentView !== 'study') return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      const fb = stepFeedbackRef.current;
      const q = currentQuestionRef.current;

      // 数字键 1–4：未作答时选答案；选择题答错冷却结束后，按正确项数字键也可确认记住
      if (e.key === '1' || e.key === '2' || e.key === '3' || e.key === '4') {
        if (q && (q.mode === 'quiz' || q.mode === 'context_quiz')) {
          const idx = Number(e.key) - 1;
          const opt = q.options[idx];
          if (opt !== undefined) {
            if (!fb) {
              e.preventDefault();
              if (q.mode === 'quiz') {
                handleQuizAnswerRef.current(opt);
              } else {
                handleContextAnswerRef.current(opt);
              }
            } else if (!fb.correct && !wrongResolvedRef.current && wrongCooldownLeftRef.current === 0 && opt === q.correctAnswer) {
              e.preventDefault();
              handleConfirmWrongChoiceRef.current();
            }
          }
        }
        return;
      }

      // 回车键：学习卡页、答对后、或完成订正/确认后，进入下一题 / 下一页
      if (e.key === 'Enter') {
        const canAdvanceByEnter = mode === 'learn' || Boolean(fb?.correct) || Boolean(fb && !fb.correct && wrongResolvedRef.current);
        if (!canAdvanceByEnter) return;
        if (tag === 'BUTTON' && !(target as HTMLButtonElement).disabled) return;
        e.preventDefault();
        handleNextRef.current();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [currentView, mode]);

  // 小学新词快筛：跳过选择题直接进入默写（一次拼对则首次复习间隔设为 14 天）
  const handleFastPassToSpell = () => {
    const word = currentWordRef.current;
    if (!word || mode !== 'learn' || isForcedReview) return;
    if (word.semester_id !== PRIMARY_FAST_PASS_SEMESTER_ID || !word.isNewThisSession) return;
    if (normalizeTier(word.tier) !== 'high') return; // 快筛仅服务四会词；sid12 将来混入 mid/low 时不顶掉其新词间隔
    const spellIdx = word.studySteps.indexOf('spell');
    if (spellIdx < 0) return;

    fastPassWordIdsRef.current.add(word.id);
    const updated: SessionWord = {
      ...word,
      stepIndex: spellIdx,
      tempStep: 1,
    };

    const applyUpdated = (list: SessionWord[]) =>
      list.map(w => (w.id === updated.id ? updated : w));

    const updatedSessionWords = applyUpdated(sessionWordsRef.current);
    setSessionWords(updatedSessionWords);
    sessionWordsRef.current = updatedSessionWords;

    const updatedQueue = applyUpdated(queueRef.current);
    setQueue(updatedQueue);
    queueRef.current = updatedQueue;

    setCurrentWord(updated);
    currentWordRef.current = updated;
    setStepFeedback(null);
    setWrongResolved(false);
    setWrongCooldownLeft(0);
    setMode('spell');
    setCurrentQuestion(generateStepQuestion(updated, 'spell', allWords));
  };

  const toggleSemester = (id: number) => {
    setSelectedSemesterIds(prev => 
      prev.includes(id) 
        ? prev.filter(i => i !== id)
        : [...prev, id].sort((a, b) => a - b)
    );
  };

  // 检查登录状态
  if (isCheckingAuth) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: 'linear-gradient(to bottom, #EEF2FF, #fff)' }}>
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-indigo-500 mx-auto"></div>
          <p className="mt-4 text-indigo-600">加载中...</p>
        </div>
      </div>
    );
  }

  // 登录页面
  if (!isLoggedIn) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4" style={{ background: 'linear-gradient(to bottom, #EEF2FF, #fff)' }}>
        <div className="w-full max-w-sm">
          <div className="text-center mb-8">
            <div className="text-5xl mb-4">📚</div>
            <h1 className="text-2xl font-bold text-indigo-900">中考词汇通</h1>
            <p className="text-indigo-500 mt-2">选择学期 · 智能复习</p>
          </div>
          
          <div className="bg-white rounded-2xl shadow-sm p-6 border border-indigo-100">
            <h2 className="text-lg font-semibold text-indigo-800 mb-4">登录</h2>
            <p className="text-sm text-indigo-500 mb-4">
              输入用户名开始学习，换设备登录可继续进度
            </p>
            
            <div className="space-y-3">
              <input
                type="text"
                value={inputUsername}
                onChange={(e) => setInputUsername(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleLogin()}
                placeholder="用户名"
                className="w-full p-3 border-2 border-indigo-200 rounded-xl focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none text-indigo-900 placeholder:text-indigo-300"
                maxLength={20}
                autoFocus
              />
              <input
                type="password"
                value={inputPassword}
                onChange={(e) => setInputPassword(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleLogin()}
                placeholder="密码（可选，管理员必填）"
                className="w-full p-3 border-2 border-indigo-200 rounded-xl focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none text-indigo-900 placeholder:text-indigo-300"
              />
            </div>
            
            {loginError && (
              <p className="text-red-500 text-sm mt-2 text-center">{loginError}</p>
            )}
            
            <button
              onClick={handleLogin}
              className="w-full mt-4 py-3 bg-indigo-600 text-white rounded-xl font-semibold hover:bg-indigo-700 active:scale-[0.98] transition-all shadow-sm"
            >
              登录
            </button>
            
            <p className="text-xs text-indigo-400 mt-4 text-center">
              支持：中文、字母、数字、下划线
            </p>
          </div>
          
          <div className="text-center mt-4 space-y-2">
            <button
              onClick={async () => {
                try {
                  const res = await fetch('/api/auth/device-login', { method: 'POST' });
                  const data = await res.json();
                  if (data.success && data.user?.username) {
                    setUsername(data.user.username);
                    setIsAnonymous(true);
                    setIsLoggedIn(true);
                    setCurrentView('setup');
                  }
                } catch {}
              }}
              className="text-indigo-500 hover:text-indigo-700 text-sm underline-offset-2 hover:underline"
            >
              先以访客身份学习（进度保存在本设备）
            </button>
            <p className="text-center text-indigo-400 text-sm mt-2">
              <a href="/admin" className="text-indigo-500 hover:text-indigo-700 hover:underline">管理员入口</a>
            </p>
          </div>
        </div>
      </div>
    );
  }

  // Setup view
  if (currentView === 'setup') {
    return (
      <div className="min-h-screen p-3" style={{ background: 'linear-gradient(to bottom, #EEF2FF, #fff)' }}>
        <div className="max-w-lg mx-auto space-y-2">
          {/* Header with user info */}
          <div className="text-center py-1.5">
            <h1 className="text-xl font-bold text-indigo-600 inline-flex items-baseline justify-center gap-1.5">
              <span>📚 中考词汇通</span>
              {process.env.NEXT_PUBLIC_APP_VERSION && (
                <span
                  className="text-[10px] font-mono font-normal text-indigo-300 bg-indigo-50/80 border border-indigo-100 rounded px-1.5 py-0.5 leading-none"
                  title={process.env.NEXT_PUBLIC_BUILD_TIME ? `构建时间：${process.env.NEXT_PUBLIC_BUILD_TIME} (UTC)` : '当前部署版本'}
                >
                  {process.env.NEXT_PUBLIC_APP_VERSION}
                </span>
              )}
            </h1>
            <div className="flex items-center justify-center gap-2 mt-0.5">
              <span className="text-indigo-400 text-xs">
                {isAnonymous ? '访客模式（进度随设备保存，登录后可保留）' : `用户：${displayName(username)}`}
              </span>
              <a href="/learn/overview" className="text-indigo-500 hover:text-indigo-700 text-xs">学情总览</a>
              {isAnonymous ? (
                <button
                  onClick={() => { setIsLoggedIn(false); setIsAnonymous(false); setUsername(''); setSelectedSemesterIds([]); setAllWords([]); }}
                  className="text-xs text-indigo-500 hover:text-indigo-700"
                >
                  [登录]
                </button>
              ) : (
                <button 
                  onClick={handleLogout}
                  className="text-xs text-gray-400 hover:text-red-500"
                >
                  [退出]
                </button>
              )}
            </div>
          </div>

          {/* Dashboard - 始终占位的紧凑 4 列单行统计条（消除 0↔1 选时的布局跳动） */}
          <div className="grid grid-cols-4 gap-1.5">
            <div className="bg-white rounded-xl py-1.5 px-1 text-center shadow-sm border border-indigo-100">
              <div className="text-lg font-bold text-indigo-900 leading-tight tabular-nums">{stats.total}</div>
              <div className="text-[10px] text-indigo-400">📚 总量</div>
            </div>
            <div className="bg-white rounded-xl py-1.5 px-1 text-center shadow-sm border border-indigo-100">
              <div className="text-lg font-bold text-green-500 leading-tight tabular-nums">{stats.learnedCount}</div>
              <div className="text-[10px] text-indigo-400">📖 已学</div>
            </div>
            <div className="bg-white rounded-xl py-1.5 px-1 text-center shadow-sm border border-indigo-100">
              <div className="text-lg font-bold text-amber-500 leading-tight tabular-nums">{stats.reviewCount}</div>
              <div className="text-[10px] text-indigo-400">⏰ 待复习</div>
            </div>
            <div className="bg-white rounded-xl py-1.5 px-1 text-center shadow-sm border border-indigo-100">
              <div className="text-lg font-bold text-red-500 leading-tight tabular-nums">{stats.hardCount}</div>
              <div className="text-[10px] text-indigo-400">💀 困难</div>
            </div>
          </div>

          {/* Semester selection - 固定 3 列紧凑一屏展示，取消内部滚动与独立 loading 位移 */}
          <div className="bg-white rounded-xl p-2.5 shadow-sm border border-indigo-100">
            <div className="flex items-center justify-between mb-1.5 h-5">
              <h2 className="font-semibold text-indigo-700 text-xs">
                选择分类
                <span className="ml-1.5 font-normal text-[11px] text-indigo-400">
                  已选 {selectedSemesterIds.length}
                </span>
              </h2>
              <div className="flex items-center gap-1.5 h-4 w-16 justify-end">
                {isLoading && (
                  <>
                    <span className="animate-spin rounded-full h-3 w-3 border-b-2 border-indigo-500"></span>
                    <span className="text-[10px] text-indigo-400">同步中</span>
                  </>
                )}
              </div>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {semesters.map(semester => {
                const isSelected = selectedSemesterIds.includes(semester.id);
                const cachedCount = vocabCacheRef.current.get(semester.id)?.length;
                const liveCount = allWords.filter(w => w.semester_id === semester.id).length;
                const wordCount = semester.word_count ?? cachedCount ?? liveCount;
                const categoryStat = stats.categoryStats?.find(cs => cs.id === semester.id);

                return (
                  <label
                    key={semester.id}
                    className={`flex flex-col items-center justify-center h-[46px] px-1 rounded-lg cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-indigo-500 text-white shadow-sm'
                        : 'bg-indigo-50 text-indigo-700 hover:bg-indigo-100'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => toggleSemester(semester.id)}
                      className="sr-only"
                    />
                    <span className={`font-medium text-xs leading-tight truncate max-w-full ${isSelected ? 'text-white' : ''}`}>
                      {semester.name}
                    </span>
                    <span className={`text-[10px] leading-tight mt-0.5 tabular-nums truncate max-w-full ${isSelected ? 'text-indigo-100' : 'text-indigo-400'}`}>
                      {wordCount}词
                      {isSelected && categoryStat && categoryStat.learnedCount > 0 ? `·已${categoryStat.learnedCount}` : ''}
                    </span>
                  </label>
                );
              })}
            </div>
          </div>

          {/* 考频范围筛选：决定本轮学习覆盖哪些档位 */}
          <TierFilterBar
            words={allWords}
            selectedTiers={selectedTiers}
            onToggle={(tier) => {
              setSelectedTiers(prev =>
                prev.includes(tier) ? prev.filter(t => t !== tier) : [...prev, tier]
              );
            }}
            onSelectAll={() => setSelectedTiers(DEFAULT_SELECTED_TIERS)}
          />
          {/* Settings - 紧凑一行 */}
          <div className="grid grid-cols-2 gap-1.5">
            {/* Daily limit */}
            <div className="bg-white rounded-xl px-2.5 py-2 shadow-sm border border-indigo-100">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-indigo-600">🎯 每日新词</span>
                <input
                  type="number"
                  value={dailyLimit}
                  onChange={(e) => {
                    const val = e.target.value === '' ? 0 : parseInt(e.target.value);
                    const v = isNaN(val) ? 0 : val;
                    setDailyLimit(v);
                    try { localStorage.setItem('vocab_daily_limit', String(v)); } catch {}
                  }}
                  className="w-12 text-center border border-indigo-200 rounded py-0.5 text-sm text-indigo-700 focus:border-indigo-500"
                  min="0"
                  max="100"
                />
              </div>
            </div>

            {/* Session limit */}
            <div className="bg-white rounded-xl px-2.5 py-2 shadow-sm border border-indigo-100">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-indigo-600">📦 复习上限</span>
                <select
                  value={sessionLimit}
                  onChange={(e) => {
                    const v = parseInt(e.target.value);
                    setSessionLimit(v);
                    try { localStorage.setItem('vocab_session_limit', String(v)); } catch {}
                  }}
                  className="border border-indigo-200 rounded py-0.5 text-sm bg-white text-indigo-700 focus:border-indigo-500"
                >
                  <option value={10}>10</option>
                  <option value={20}>20</option>
                  <option value={30}>30</option>
                  <option value={40}>40</option>
                </select>
              </div>
            </div>
          </div>

          {/* Action buttons - 紧凑排列 */}
          <button
            onClick={() => startSession('normal')}
            disabled={selectedSemesterIds.length === 0}
            className={`w-full py-2.5 rounded-xl text-white font-semibold shadow-lg transition-colors ${
              selectedSemesterIds.length > 0
                ? 'bg-indigo-500 hover:bg-indigo-600 active:scale-[0.98] shadow-indigo-200'
                : 'bg-gray-300 cursor-not-allowed'
            }`}
          >
            🚀 开始学习
          </button>

          {/* Secondary actions - 紧凑两列 */}
          <div className="flex gap-2">
            <button
              onClick={() => setCurrentView('stats')}
              className="flex-1 py-2 bg-indigo-50 rounded-lg text-indigo-600 text-sm font-medium hover:bg-indigo-100 transition-colors"
            >
              📊 统计
            </button>
            <button
              onClick={() => setCurrentView('list')}
              className="flex-1 py-2 bg-indigo-50 rounded-lg text-indigo-600 text-sm font-medium hover:bg-indigo-100 transition-colors"
            >
              📖 词表
            </button>
            {stats.hardCount > 0 && (
              <button
                onClick={() => setCurrentView('hard')}
                className="flex-1 py-2 bg-red-50 rounded-lg text-red-600 text-sm font-medium hover:bg-red-100 transition-colors"
              >
                💀 困难({stats.hardCount})
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  // Study view - 使用fixed定位精确控制布局
  if (currentView === 'study' && currentWord) {
    const isInputMode = mode === 'spell' || mode === 'transform';
    const tierCfg = TIER_CONFIG[normalizeTier(currentWord.tier)];

    // 根据答题结果决定动画类
    const resultAnimation = stepFeedback
      ? (stepFeedback.correct ? 'success-bounce' : 'error-shake')
      : '';

    // 内容区域的bottom值：按钮高度(56px) + 键盘高度
    const contentBottom = keyboardHeight > 0 ? `${keyboardHeight + 56}px` : '56px';

    // 当前题目（learn 模式为 null；context_quiz/transform 缺素材时会降级为其它题型）
    const question = currentQuestion;
    const questionType = question?.mode ?? null;
    // 题型收窄（discriminated union），便于各卡片拿到具体题目类型
    const quizQuestion = question && question.mode === 'quiz' ? question : null;
    const contextQuestion = question && question.mode === 'context_quiz' ? question : null;
    const transformQuestion = question && question.mode === 'transform' ? question : null;
    // 释义选择需要露出单词；语境选词/词形转换不能露出单词，否则直接泄题
    const showWordHead = mode === 'learn' || questionType === 'quiz';
    const showMeaningHead = questionType === 'spell';

    return (
      <div 
        className="fixed inset-0 overflow-hidden" 
        style={{ background: 'linear-gradient(to bottom, #EEF2FF, #fff)' }}
      >
        {/* Header - 固定顶部 */}
        <div className="absolute top-0 left-0 right-0 bg-white/90 backdrop-blur-sm px-3 py-2 flex items-center justify-between gap-2 shadow-sm z-40 border-b border-indigo-100 h-12">
          <button
            onClick={() => {
              if (confirm('确定退出学习？进度会自动保存。')) {
                finishSession();
              }
            }}
            className="text-indigo-400 px-1.5 py-1 -ml-1 cursor-pointer text-xs hover:text-indigo-600 whitespace-nowrap shrink-0"
          >
            ✕ 退出
          </button>
          <div className="flex items-center gap-1.5 min-w-0 justify-center">
            <span className="text-xs text-indigo-500 font-medium whitespace-nowrap shrink-0 tabular-nums">
              {sessionWords.filter(w => w.tempStep === 2).length}/{sessionWords.length}
            </span>
            <TierBadge tier={currentWord.tier} compact />
            <span className="text-[11px] text-indigo-400 whitespace-nowrap">
              {tierCfg.goalLabel}
            </span>
          </div>
          <span className={`text-xs whitespace-nowrap shrink-0 ${unsavedCount > 0 ? 'text-amber-500' : 'text-green-500'}`}>
            {unsavedCount > 0 ? `+${unsavedCount}` : '✓'}
          </span>
        </div>

        {/* 可滚动的内容区域 - fixed定位，精确控制top和bottom */}
        <div 
          className="absolute left-0 right-0 overflow-y-auto"
          style={{ 
            top: '48px',      // header高度
            bottom: contentBottom
          }}
        >
          {/* Penalty badge */}
          {currentWord.inPenalty && (
            <div className="bg-amber-50 text-amber-600 text-center py-1 text-xs font-medium">
              🔥 强化中 ({currentWord.penaltyProgress}/{currentWord.penaltyTarget})
            </div>
          )}

          {/* Main content */}
          <div className="p-3">
            <div className={`bg-white rounded-2xl shadow-sm border border-indigo-100 p-4 sm:p-6 flex flex-col items-center ${resultAnimation}`}>
              {/* 单词抬头（学习 / 释义选择） */}
              {showWordHead && (
                <>
                  <div className="text-4xl font-bold text-indigo-900 mb-2">{currentWord.word}</div>
                  {currentWord.phonetic && (
                    <button
                      onClick={() => playWord(currentWord.word)}
                      className="flex items-center gap-1 bg-indigo-50 px-4 py-2 rounded-full text-indigo-600 hover:bg-indigo-100 cursor-pointer transition-colors"
                    >
                      <span>{currentWord.phonetic}</span>
                      <span>🔊</span>
                    </button>
                  )}
                </>
              )}

              {/* 释义抬头（默写模式） */}
              {showMeaningHead && (
                <div className="text-center">
                  <div className="text-xl text-indigo-800 mb-2 font-medium">{currentWord.meaning}</div>
                  {/* 音标显示开关 - 默认隐藏 */}
                  <div className="flex items-center justify-center gap-2 mb-2">
                    <label className="flex items-center gap-1 text-xs text-indigo-400 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={showPhonetic}
                        onChange={(e) => setShowPhonetic(e.target.checked)}
                        className="w-3 h-3"
                      />
                      显示音标
                    </label>
                  </div>
                  {showPhonetic && currentWord.phonetic && (
                    <button
                      onClick={() => playWord(currentWord.word)}
                      className="flex items-center gap-1 bg-indigo-50 px-4 py-2 rounded-full text-indigo-600 hover:bg-indigo-100 cursor-pointer transition-colors"
                    >
                      <span>{currentWord.phonetic}</span>
                      <span>🔊</span>
                    </button>
                  )}
                </div>
              )}

              {/* 学习模式：释义 + 例句 + 搭配/词形/辨析 */}
              {mode === 'learn' && (
                <div className="mt-6 text-center w-full">
                  {isForcedReview && (
                    <div className="mb-3 rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-800 leading-relaxed text-left">
                      💡 这个词本轮已答错 <strong>{sessionWrongCountRef.current.get(currentWord.id) ?? 2}</strong> 次，先仔细看一遍释义与用法，再重新测试（避免反复盲猜）。
                    </div>
                  )}
                  <div className="text-xl text-indigo-800">{currentWord.meaning}</div>
                  {currentWord.example_en && (
                    <div className="mt-4 p-3.5 bg-indigo-50 rounded-xl text-left w-full border border-indigo-100">
                      <div className="text-indigo-900 text-sm leading-relaxed">{currentWord.example_en}</div>
                      {currentWord.example_cn && (
                        <div className="text-indigo-500 text-xs mt-1">{currentWord.example_cn}</div>
                      )}
                    </div>
                  )}
                  <LearnCardExtras word={currentWord} />
                </div>
              )}

              {/* 释义选择题 */}
              {quizQuestion && (
                <>
                  <div className="w-full mt-6 space-y-3">
                    {quizQuestion.options.map((opt, idx) => {
                      const answered = !!stepFeedback;
                      const optCorrect = opt === quizQuestion.correctAnswer;
                      const optSelected = stepFeedback?.selectedOption === opt;

                      const needConfirmThis = answered && !stepFeedback!.correct && optCorrect && !wrongResolved;
                      const canClickConfirm = needConfirmThis && wrongCooldownLeft === 0;

                      let cls = 'w-full p-4 text-left rounded-xl transition-all border-2 ';
                      if (!answered) {
                        cls += 'bg-indigo-50 border-transparent hover:bg-indigo-100 hover:border-indigo-300 text-indigo-900 cursor-pointer';
                      } else if (optCorrect) {
                        cls += canClickConfirm
                          ? 'border-green-500 bg-green-50 text-green-800 ring-2 ring-green-300 hover:bg-green-100 cursor-pointer'
                          : 'border-green-500 bg-green-50 text-green-800';
                      } else if (optSelected) {
                        cls += 'border-red-500 bg-red-50 text-red-700';
                      } else {
                        cls += 'border-transparent bg-indigo-50/50 text-indigo-400';
                      }

                      return (
                        <button
                          key={idx}
                          onClick={() => {
                            if (!answered) handleQuizAnswer(opt);
                            else if (canClickConfirm) handleConfirmWrongChoice();
                          }}
                          disabled={answered && !canClickConfirm}
                          className={`${cls} ${answered && !canClickConfirm ? 'cursor-default' : ''} flex items-center gap-2`}
                        >
                          <span className="hidden sm:inline-flex h-5 w-5 shrink-0 items-center justify-center rounded border border-indigo-200 bg-white/80 text-[11px] font-medium text-indigo-400">
                            {idx + 1}
                          </span>
                          <span className="flex-1 min-w-0">
                            {opt}
                            {answered && optCorrect && (
                              <span className="ml-2 text-green-600 text-xs font-medium">
                                {canClickConfirm ? '点我确认' : '✓'}
                              </span>
                            )}
                            {answered && optSelected && !optCorrect && <span className="ml-2 text-red-500 text-xs">✗ 你的选择</span>}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {stepFeedback && (
                    <div className="mt-4 w-full space-y-2.5">
                      {stepFeedback.correct && (
                        <div className="text-lg font-medium text-center text-green-600 success-bounce">
                          ✓ 正确！
                        </div>
                      )}
                      {currentWord.example_en && (
                        <div className="p-3 bg-indigo-50 rounded-xl text-left w-full border border-indigo-100">
                          <div className="text-indigo-900 text-sm leading-relaxed">{currentWord.example_en}</div>
                          {currentWord.example_cn && (
                            <div className="text-indigo-500 text-xs mt-1">{currentWord.example_cn}</div>
                          )}
                        </div>
                      )}
                      <LearnCardExtras word={currentWord} compact />
                    </div>
                  )}
                </>
              )}

              {/* 语境选词填空 / 语境辨义 */}
              {contextQuestion && (
                <ContextQuizCard
                  question={contextQuestion}
                  selectedOption={stepFeedback?.selectedOption ?? null}
                  onSelect={handleContextAnswer}
                  word={currentWord}
                  confirmUnlocked={wrongCooldownLeft === 0}
                  wrongConfirmed={wrongResolved}
                  onConfirmCorrect={handleConfirmWrongChoice}
                />
              )}

              {/* 词形转换 / 高频搭配运用 */}
              {transformQuestion && (
                <TransformCard
                  question={transformQuestion}
                  feedback={stepFeedback}
                  onSubmit={handleTransformSubmit}
                  inputKey={`${currentWord.id}-${currentWord.stepIndex}-${currentWord.penaltyProgress}`}
                  word={currentWord}
                  corrected={wrongResolved}
                  onCorrected={() => setWrongResolved(true)}
                />
              )}

              {/* 默写输入区 */}
              {questionType === 'spell' && (
                <div className="w-full mt-4 space-y-3">
                  {/* 惩罚模式答对但未完成：显示正确单词，提示点击继续 */}
                  {stepFeedback && stepFeedback.correct && stepFeedback.needMore ? (
                    <>
                      <div className="w-full text-center text-2xl p-4 border-2 border-green-500 bg-green-50 rounded-xl text-green-700 font-semibold">
                        {currentWord.word}
                      </div>
                      <div className="text-center text-green-600 font-medium success-bounce">
                        ✓ 正确！还需 {stepFeedback.needMore} 次巩固
                      </div>
                    </>
                  ) : stepFeedback && !stepFeedback.correct ? (
                    <CorrectionDiff
                      key={`spell-corr-${currentWord?.id}-${currentWord?.penaltyProgress || 0}`}
                      inputId="spell-correction-input"
                      userInput={stepFeedback.userInput ?? ''}
                      correctAnswer={stepFeedback.correctAnswerText}
                      corrected={wrongResolved}
                      onCorrected={() => setWrongResolved(true)}
                    />
                  ) : (
                    <>
                      <input
                        id="spell-input"
                        key={`${currentWord?.id}-${currentWord?.penaltyProgress || 0}`}
                        type="text"
                        inputMode="text"
                        autoComplete="off"
                        autoCorrect="off"
                        spellCheck="false"
                        placeholder="输入单词"
                        className="w-full text-center text-2xl p-4 border-2 border-indigo-200 rounded-xl focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none transition-all"
                        autoFocus
                        disabled={!!stepFeedback}
                        onFocus={() => {
                          setTimeout(() => {
                            const input = document.getElementById('spell-input');
                            input?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                          }, 100);
                        }}
                        onKeyDown={async (e) => {
                          if (e.key === 'Enter' && !stepFeedback) {
                            await handleSpellSubmit((e.target as HTMLInputElement).value);
                          }
                        }}
                      />

                      {stepFeedback && stepFeedback.correct && stepFeedback.completed && (
                        <div className="text-center text-green-600 font-medium text-lg success-bounce">
                          ✓ 太棒了！已掌握
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Action button - 绝对定位在底部，键盘弹出时上移；答错警示条固定贴在按钮正上方 */}
        <div 
          className="absolute left-0 right-0 bg-white/95 backdrop-blur-sm px-3 py-2.5 border-t border-indigo-100 shadow-lg transition-all duration-200 z-50 space-y-2"
          style={{ 
            bottom: keyboardHeight > 0 ? `${keyboardHeight}px` : '0'
          }}
        >
          {stepFeedback && !stepFeedback.correct && mode !== 'learn' && (
            <div
              className={`w-full rounded-lg px-3 py-1.5 text-xs font-semibold text-center ${
                (stepFeedback.sessionWrongCount ?? 1) >= 2
                  ? 'bg-rose-600 text-white shadow-sm'
                  : 'bg-amber-100 border border-amber-400 text-amber-900'
              }`}
            >
              {(stepFeedback.sessionWrongCount ?? 1) >= 2
                ? `🚨 本轮已错 ${stepFeedback.sessionWrongCount} 次 · 下次先回识记卡复盘`
                : '⚠️ 再错 1 次将退回识记卡重学'}
            </div>
          )}
          {mode === 'learn' && (() => {
            const canFastPass =
              !isForcedReview &&
              currentWord.semester_id === PRIMARY_FAST_PASS_SEMESTER_ID &&
              currentWord.isNewThisSession &&
              normalizeTier(currentWord.tier) === 'high' &&
              currentWord.studySteps.includes('spell');
            if (canFastPass) {
              return (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={handleFastPassToSpell}
                    className="w-full py-3 bg-indigo-50 text-indigo-700 border border-indigo-200 rounded-xl font-semibold cursor-pointer hover:bg-indigo-100 active:scale-[0.98] transition-all text-sm"
                  >
                    已会，直接默写
                  </button>
                  <button
                    type="button"
                    onClick={handleNext}
                    className="w-full py-3 bg-indigo-600 text-white rounded-xl font-semibold cursor-pointer hover:bg-indigo-700 active:scale-[0.98] transition-all shadow-sm text-sm"
                  >
                    去测试 →
                  </button>
                </div>
              );
            }
            return (
              <button
                onClick={handleNext}
                className="w-full py-3 bg-indigo-600 text-white rounded-xl font-semibold cursor-pointer hover:bg-indigo-700 active:scale-[0.98] transition-all shadow-sm"
              >
                {isForcedReview ? '看懂了，继续测试 →' : '记住了，去测试 →'}
              </button>
            );
          })()}
          {isInputMode && !stepFeedback && (
            <button
              onClick={handleInputSubmit}
              className="w-full py-3 bg-indigo-600 text-white rounded-xl font-semibold cursor-pointer hover:bg-indigo-700 active:scale-[0.98] transition-all shadow-sm"
            >
              提交
            </button>
          )}
          {stepFeedback && mode !== 'learn' && (() => {
            const locked = !stepFeedback.correct && !wrongResolved;
            const isChoice = mode === 'quiz' || mode === 'context_quiz';
            const label = locked
              ? isChoice
                ? wrongCooldownLeft > 0
                  ? `看解析 (${wrongCooldownLeft}s)`
                  : '点绿项确认'
                : '先完成订正'
              : stepFeedback.completed
                ? '太棒了！已掌握'
                : stepFeedback.needMore
                  ? `正确！还需 ${stepFeedback.needMore} 次巩固 →`
                  : stepFeedback.stayOnSameWord
                    ? '继续巩固 →'
                    : '下一题 →';
            return (
              <button
                onClick={handleNext}
                disabled={locked}
                className={`w-full py-3 rounded-xl font-semibold transition-all shadow-sm ${
                  locked
                    ? 'bg-slate-200 text-slate-500 cursor-not-allowed'
                    : stepFeedback.correct
                      ? 'bg-green-500 text-white hover:bg-green-600 cursor-pointer active:scale-[0.98]'
                      : 'bg-indigo-600 text-white hover:bg-indigo-700 cursor-pointer active:scale-[0.98]'
                }`}
              >
                {label}
              </button>
            );
          })()}
        </div>
      </div>
    );
  }
  // Finish view
  if (currentView === 'finish') {
    // 计算是否还有更多待复习的单词
    const remainingReviewCount = allWords.filter(w => 
      w.progress && 
      w.progress.state !== 'new' && 
      w.progress.next_review && 
      isDueForReview(w.progress.next_review)
    ).length;
    
    return (
      <div className="min-h-screen p-4 flex items-center justify-center" style={{ background: 'linear-gradient(to bottom, #EEF2FF, #fff)' }}>
        <div className="text-center max-w-sm w-full">
          <div className="text-6xl mb-4 success-bounce">🎉</div>
          <h2 className="text-2xl font-bold text-indigo-900 mb-2">学习结束！</h2>
          <p className="text-indigo-600 mb-2">
            本次完成 {sessionWords.filter(w => w.tempStep === 2).length} / {sessionWords.length} 个单词
          </p>
          
          {/* 显示进度摘要 */}
          <div className="bg-white rounded-xl p-4 mb-6 text-left border border-indigo-100 shadow-sm">
            <div className="flex justify-between text-sm mb-2">
              <span className="text-indigo-500">新词完成：</span>
              <span className="font-medium text-indigo-700">
                {sessionWords.filter(w => w.isNewThisSession && w.tempStep === 2).length} / {sessionWords.filter(w => w.isNewThisSession).length} 个
              </span>
            </div>
            <div className="flex justify-between text-sm mb-2">
              <span className="text-indigo-500">复习完成：</span>
              <span className="font-medium text-amber-600">
                {sessionWords.filter(w => !w.isNewThisSession && w.tempStep === 2).length} / {sessionWords.filter(w => !w.isNewThisSession).length} 个
              </span>
            </div>
            {remainingReviewCount > 0 && (
              <div className="flex justify-between text-sm pt-2 border-t border-indigo-100">
                <span className="text-indigo-500">还待复习：</span>
                <span className="font-medium text-red-500">{remainingReviewCount} 个</span>
              </div>
            )}
          </div>
          
          <div className="space-y-3">
            {remainingReviewCount > 0 ? (
              <button
                onClick={() => startSession('extra')}
                className="w-full py-4 bg-indigo-600 text-white rounded-2xl font-semibold text-lg shadow-lg hover:bg-indigo-700 active:scale-[0.98] transition-all"
              >
                🚀 继续复习下一组 ({Math.min(sessionLimit, remainingReviewCount)}个)
              </button>
            ) : (
              <div className="py-3 bg-green-100 text-green-700 rounded-2xl font-medium success-bounce">
                ✓ 今日复习任务全部完成！
              </div>
            )}
            <a
              href="/learn/overview"
              className="block w-full py-3 text-center bg-white border border-indigo-100 text-indigo-600 rounded-2xl font-medium hover:bg-indigo-50 transition-all"
            >
              📊 学情总览
            </a>
            <button
              onClick={() => setCurrentView('setup')}
              className="w-full py-4 bg-indigo-50 text-indigo-700 rounded-2xl font-semibold hover:bg-indigo-100 active:scale-[0.98] transition-all"
            >
              返回主页
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Stats view
  if (currentView === 'stats') {
    return (
      <div className="min-h-screen p-4" style={{ background: 'linear-gradient(to bottom, #EEF2FF, #fff)' }}>
        <div className="max-w-lg mx-auto">
          <div className="flex items-center justify-between mb-6">
            <h1 className="text-xl font-bold text-indigo-900">📊 学习统计</h1>
            <button
              onClick={() => setCurrentView('setup')}
              className="text-indigo-400 hover:text-indigo-600 cursor-pointer"
            >
              ✕
            </button>
          </div>

          {/* Total stats */}
          <div className="bg-white rounded-2xl shadow-sm p-4 mb-4 border border-indigo-100">
            <h3 className="font-medium text-indigo-600 mb-3">总览</h3>
            <div className="grid grid-cols-2 gap-4">
              <div className="text-center p-3 bg-indigo-50 rounded-xl">
                <div className="text-2xl font-bold text-indigo-900">{stats.total}</div>
                <div className="text-xs text-indigo-500">总单词数</div>
              </div>
              <div className="text-center p-3 bg-green-50 rounded-xl">
                <div className="text-2xl font-bold text-green-600">
                  {stats.learnedCount}
                </div>
                <div className="text-xs text-green-500">已学习</div>
              </div>
            </div>
          </div>

          {/* 按考频掌握进度 */}
          <div className="bg-white rounded-2xl shadow-sm p-4 mb-4 border border-indigo-100">
            <h3 className="font-medium text-indigo-600 mb-3">按考频掌握进度</h3>
            <div className="space-y-3">
              {stats.tierStats.map(t => {
                const pct = t.total > 0 ? Math.round((t.learnedCount / t.total) * 100) : 0;
                const cfg = TIER_CONFIG[t.tier];
                return (
                  <div key={t.tier} className="p-3 bg-indigo-50 rounded-xl border border-indigo-100">
                    <div className="flex items-center justify-between mb-2 gap-2">
                      <span className="flex items-center gap-1.5 font-medium text-indigo-900 min-w-0">
                        <TierBadge tier={t.tier} compact />
                        {cfg.label}
                        <span className="text-[11px] font-normal text-indigo-400 truncate">{cfg.goalLabel}</span>
                      </span>
                      <span className="text-sm text-indigo-500 whitespace-nowrap">{pct}%</span>
                    </div>
                    <div className="h-2 bg-indigo-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${cfg.barColorClass}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <div className="flex gap-3 mt-2 text-xs text-indigo-400">
                      <span>总数: {t.total}</span>
                      <span>已学习: {t.learnedCount}</span>
                      <span>待复习: {t.reviewCount}</span>
                      <span>困难: {t.hardCount}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Per-category stats */}
          {stats.categoryStats && stats.categoryStats.length > 0 && (
            <div className="bg-white rounded-2xl shadow-sm p-4 mb-4 border border-indigo-100">
              <h3 className="font-medium text-indigo-600 mb-3">分类统计</h3>
              <div className="space-y-3">
                {stats.categoryStats.map(cs => {
                  const progress = cs.total > 0 ? Math.round((cs.learnedCount / cs.total) * 100) : 0;
                  return (
                    <div key={cs.id} className="p-3 bg-indigo-50 rounded-xl border border-indigo-100">
                      <div className="flex items-center justify-between mb-2">
                        <span className="font-medium text-indigo-900">{cs.name}</span>
                        <span className="text-sm text-indigo-500">{progress}%</span>
                      </div>
                      <div className="h-2 bg-indigo-100 rounded-full overflow-hidden">
                        <div 
                          className="h-full bg-indigo-500 rounded-full transition-all"
                          style={{ width: `${progress}%` }}
                        />
                      </div>
                      <div className="flex gap-4 mt-2 text-xs text-indigo-400">
                        <span>总数: {cs.total}</span>
                        <span>已学习: {cs.learnedCount}</span>
                        <span>待复习: {cs.reviewCount}</span>
                        <span>困难: {cs.hardCount}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <button
            onClick={() => setCurrentView('setup')}
            className="w-full mt-4 py-4 bg-indigo-50 text-indigo-700 rounded-2xl font-medium hover:bg-indigo-100 active:scale-[0.98] transition-all"
          >
            返回
          </button>
        </div>
      </div>
    );
  }
  // Hard words view
  if (currentView === 'hard') {
    const hardWords = allWords.filter(w => w.progress && w.progress.failure_count > 3);
    
    // Group by semester
    const hardWordsBySemester = new Map<number, { semester: Semester; words: WordWithProgress[] }>();
    semesters.forEach(s => {
      const words = hardWords.filter(w => w.semester_id === s.id);
      if (words.length > 0) {
        hardWordsBySemester.set(s.id, { semester: s, words });
      }
    });

    return (
      <div className="min-h-screen p-4" style={{ background: 'linear-gradient(to bottom, #EEF2FF, #fff)' }}>
        <div className="max-w-lg mx-auto">
          <div className="flex items-center justify-between mb-6">
            <h1 className="text-xl font-bold text-indigo-900">💀 困难单词</h1>
            <button
              onClick={() => setCurrentView('setup')}
              className="text-indigo-400 hover:text-indigo-600 cursor-pointer"
            >
              ✕
            </button>
          </div>

          {hardWords.length === 0 ? (
            <div className="bg-white rounded-2xl shadow-sm p-4 text-center py-8 text-indigo-500 border border-indigo-100">
              <div className="text-4xl mb-2 success-bounce">🎉</div>
              <p>太棒了！没有困难单词</p>
            </div>
          ) : (
            <div className="space-y-4">
              {Array.from(hardWordsBySemester.values()).map(({ semester, words }) => (
                <div key={semester.id}>
                  <h3 className="font-medium text-indigo-600 mb-2 px-1 flex items-center justify-between">
                    <span>{semester.name}</span>
                    <span className="text-sm text-indigo-400">{words.length}词</span>
                  </h3>
                  <div className="space-y-2">
                    {words.map(word => (
                      <div
                        key={word.id}
                        onClick={() => playWord(word.word)}
                        className="bg-white rounded-xl p-4 cursor-pointer hover:bg-indigo-50 border border-indigo-100 active:scale-[0.98] transition-all"
                      >
                        <div className="flex items-center gap-3 mb-1">
                          <span className="font-medium text-indigo-900">{word.word}</span>
                          <span className="text-indigo-400 text-xs">{word.phonetic}</span>
                          <TierBadge tier={word.tier} compact />
                          <span className="text-red-500 text-xs ml-auto">
                            错误 {word.progress?.failure_count} 次
                          </span>
                        </div>
                        <div className="text-indigo-600 text-sm">{word.meaning}</div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}

          <button
            onClick={() => setCurrentView('setup')}
            className="w-full mt-4 py-4 bg-indigo-50 text-indigo-700 rounded-2xl font-medium hover:bg-indigo-100 active:scale-[0.98] transition-all"
          >
            返回
          </button>
        </div>
      </div>
    );
  }
  // Word list view
  if (currentView === 'list') {
    // 按考频切换筛选
    const tierFilteredWords = listTierFilter === 'all'
      ? allWords
      : allWords.filter(w => normalizeTier(w.tier) === listTierFilter);

    // Group words by semester for better organization
    const wordsBySemester = new Map<number, { semester: Semester; words: WordWithProgress[] }>();
    
    semesters
      .filter(s => selectedSemesterIds.includes(s.id))
      .forEach(s => {
        const words = tierFilteredWords.filter(w => w.semester_id === s.id);
        if (words.length > 0) {
          wordsBySemester.set(s.id, { semester: s, words });
        }
      });

    const tierTabs: { key: 'all' | WordTier; label: string }[] = [
      { key: 'all', label: '全部' },
      { key: 'high', label: TIER_CONFIG.high.shortLabel },
      { key: 'mid', label: TIER_CONFIG.mid.shortLabel },
      { key: 'low', label: TIER_CONFIG.low.shortLabel },
    ];

    return (
      <div className="min-h-screen p-4" style={{ background: 'linear-gradient(to bottom, #EEF2FF, #fff)' }}>
        <div className="max-w-lg mx-auto">
          <div className="flex items-center justify-between mb-4">
            <h1 className="text-xl font-bold text-indigo-900">📖 单词列表</h1>
            <button
              onClick={() => setCurrentView('setup')}
              className="text-indigo-400 hover:text-indigo-600 cursor-pointer"
            >
              ✕
            </button>
          </div>

          {/* 考频切换 */}
          <div className="flex gap-2 mb-4 flex-wrap">
            {tierTabs.map(t => (
              <button
                key={t.key}
                onClick={() => setListTierFilter(t.key)}
                className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${
                  listTierFilter === t.key
                    ? 'bg-indigo-500 text-white border-indigo-500'
                    : 'bg-white text-indigo-500 border-indigo-200 hover:bg-indigo-50'
                }`}
              >
                {t.label}
                {t.key !== 'all' && (
                  <span className="ml-1 opacity-80">
                    {allWords.filter(w => normalizeTier(w.tier) === t.key).length}
                  </span>
                )}
                {t.key === 'all' && <span className="ml-1 opacity-80">{allWords.length}</span>}
              </button>
            ))}
          </div>

          {tierFilteredWords.length === 0 ? (
            <div className="bg-white rounded-2xl shadow-sm p-4 text-center py-8 text-indigo-500 border border-indigo-100">
              请先选择分类
            </div>
          ) : (
            <div className="space-y-4">
              {Array.from(wordsBySemester.values()).map(({ semester, words }) => (
                <div key={semester.id}>
                  <h3 className="font-medium text-indigo-600 mb-2 px-1">{semester.name}</h3>
                  <div className="space-y-2">
                    {words.map(word => (
                      <div
                        key={word.id}
                        onClick={() => playWord(word.word)}
                        className="bg-white rounded-xl p-4 flex items-center gap-3 cursor-pointer hover:bg-indigo-50 border border-indigo-100 active:scale-[0.98] transition-all"
                      >
                        <span className={`w-2 h-2 rounded-full flex-shrink-0 ${
                          !word.progress ? 'bg-indigo-300' :
                          word.progress.state === 'review' ? 'bg-green-500' :
                          word.progress.failure_count > 3 ? 'bg-red-500' : 'bg-amber-500'
                        }`} />
                        <span className="font-medium text-indigo-900">{word.word}</span>
                        <span className="text-indigo-400 text-xs">{word.phonetic}</span>
                        <TierBadge tier={normalizeTier(word.tier)} compact />
                        <span className="text-indigo-600 text-sm truncate flex-1 text-right">{word.meaning}</span>
                        <span className="flex items-center gap-1 flex-shrink-0">
                          {word.collocations && word.collocations.length > 0 && (
                            <span className="text-[10px] text-indigo-400 bg-indigo-50 rounded px-1.5 py-0.5">
                              搭配 {word.collocations.length}
                            </span>
                          )}
                          {word.word_forms && word.word_forms.length > 0 && (
                            <span className="text-[10px] text-violet-400 bg-violet-50 rounded px-1.5 py-0.5">
                              变形 {word.word_forms.length}
                            </span>
                          )}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}

          <button
            onClick={() => setCurrentView('setup')}
            className="w-full mt-4 py-4 bg-indigo-50 text-indigo-700 rounded-2xl font-medium hover:bg-indigo-100 active:scale-[0.98] transition-all"
          >
            返回
          </button>
        </div>
      </div>
    );
  }
  return null;
}
