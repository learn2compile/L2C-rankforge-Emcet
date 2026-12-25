export interface PracticeChapterSummary { id: number; code: string | null; name: string; questionsAvailable: number; demoQuestionsAvailable: number }
export interface PracticeSubjectSummary { code: string; name: string; questionsAvailable: number; demoQuestionsAvailable: number; topicsWithQuestions: number; chapters: PracticeChapterSummary[] }
export interface PracticeOverview { questionBank: { questionsAvailable: number; demoQuestionsAvailable: number }; subjects: PracticeSubjectSummary[] }

export type Difficulty = 'easy' | 'medium' | 'hard';
export interface StartPracticeRequest { count: number; subject?: string; chapterId?: number; difficulty?: Difficulty; includeDemo?: boolean }

export interface PracticeOption { position: number; body: string }
export interface PracticeQuestion {
  position: number; questionId: number; stem: string; difficulty: Difficulty | null; topic: string; isDemo: boolean;
  options: PracticeOption[]; selectedPosition: number | null; bookmarked: boolean;
  /** Present only after the session is submitted. The server never sends these earlier. */
  isCorrect?: boolean | null; correctPosition?: number | null; explanation?: string | null;
}
export interface PracticeSessionInfo {
  id: string; status: 'in_progress' | 'submitted'; totalQuestions: number; startedAt: string; submittedAt: string | null;
  includesDemo: boolean; difficulty: Difficulty | null; subject: { code: string; name: string } | null; topic: { id: number; name: string } | null;
}
export interface PracticeResult { correct: number; incorrect: number; unanswered: number; scorePercent: number; timeSpentSec: number; xpAwarded: number }
export interface PracticeSessionDetail { session: PracticeSessionInfo; questions: PracticeQuestion[]; result?: PracticeResult }

export interface PracticeHistoryItem {
  id: string; status: 'in_progress' | 'submitted'; totalQuestions: number; startedAt: string; submittedAt: string | null;
  correct: number | null; scorePercent: number | null; includesDemo: boolean; subject: { code: string; name: string } | null; topic: string | null;
}
export interface PracticeHistory { page: number; limit: number; total: number; sessions: PracticeHistoryItem[] }

export interface BookmarkItem { questionId: number; savedAt: string; stem: string; difficulty: Difficulty | null; isDemo: boolean; topic: string; subject: { code: string; name: string } }
export interface BookmarkList { page: number; limit: number; total: number; bookmarks: BookmarkItem[] }
