// Types for the vocabulary app
import type { WordTier, WordCollocation, WordForm, WordExercise, StudyMode } from './vocab-schema.ts';

export interface Semester {
  id: number;
  name: string;
  slug: string;
  description: string | null;
  order: number;
  is_active: boolean;
  word_count?: number;
  created_at: string;
}

export interface VocabWord {
  id: number;                    // [既有]
  semester_id: number;           // [既有]
  word: string;                  // [既有]
  phonetic: string | null;       // [既有]
  meaning: string;               // [既有]
  example_en: string | null;     // [既有]
  example_cn: string | null;     // [既有]
  order: number;                 // [既有]
  tier: WordTier;                // [新增]
  collocations: WordCollocation[]; // [新增]
  word_forms: WordForm[];        // [新增]
  usage_note: string | null;     // [新增]
  exercises: WordExercise[];     // [新增]
  created_at: string;            // [既有]
}

export interface UserProgress {
  id: number;
  username: string;
  word_id: number;
  semester_id: number;
  state: 'new' | 'learning' | 'review';
  next_review: string | null;
  ef: number;
  interval: number;
  failure_count: number;
  penalty_progress: number;
  in_penalty: boolean;
  created_at: string;
  updated_at: string;
}

export interface StudyStats {
  id: number;
  username: string;
  semester_id: number;
  date: string;
  new_count: number;
  review_count: number;
  created_at: string;
}

// Word with progress for learning session
export interface WordWithProgress extends VocabWord {
  progress?: UserProgress;
  tempStep?: number;
  inPenalty?: boolean;
  penaltyProgress?: number;
  isNewThisSession?: boolean;
}

// App state
export interface AppState {
  username: string;
  selectedSemesters: number[];
  words: WordWithProgress[];
  progress: UserProgress[];
  stats: StudyStats[];
}

// Session word for learning
export interface SessionWord extends WordWithProgress {
  tempStep: number;              // [既有] 0=未开始, 1=进行中, 2=本轮已完成（保持既有统计与结算兼容）
  studySteps: StudyMode[];       // [新增] 本词本轮需要完成的题型序列
  stepIndex: number;             // [新增] 当前所处 studySteps 下标
  penaltyMode: StudyMode;        // [新增] 错题惩罚所用的题型
  penaltyTarget: number;         // [新增] 惩罚达标次数（high=3, mid=2, low=1）
  inPenalty: boolean;            // [既有]
  penaltyProgress: number;       // [既有]
  isNewThisSession: boolean;     // [既有]
}
