/** Shapes returned by /api/v1/mock-tests. The server decides questions, time, scoring and answers; these are read-only views of that. */
export interface MockSectionAvailability { subject: string; name: string; questions: number; available: number }
export interface MockTestSummary {
  code: string; title: string; exam: string; durationMinutes: number; marksCorrect: number; marksIncorrect: number; totalQuestions: number;
  isOfficialPattern: boolean; usesDemoQuestions: boolean; description: string | null; testType: string | null;
  sections: MockSectionAvailability[]; startable: boolean; unavailableReason: string | null;
  openAttempt: { id: string; deadlineAt: string } | null;
  lastResult?: { attemptId: string; score: number; maxScore: number; submittedAt: string } | null;
}
export interface MockTestList { tests: MockTestSummary[] }
export interface MockTestDetail { test: MockTestSummary; instructions: string[]; rules: string[] }

export interface MockOption { position: number; body: string }
export interface MockQuestion {
  position: number; questionId: number; subject: string; stem: string; isDemo: boolean; options: MockOption[];
  selectedPosition: number | null; markedForReview: boolean; visited?: boolean;
  isCorrect?: boolean | null; correctPosition?: number | null; explanation?: string | null;
}
export interface MockAttemptInfo {
  id: string; status: 'in_progress' | 'submitted'; title: string; testCode: string; durationMinutes: number; totalQuestions: number;
  startedAt: string; deadlineAt: string; serverNow: string; submittedAt: string | null; autoSubmitted: boolean; includesDemo: boolean; isOfficialPattern: boolean;
  sections: { subject: string; name: string; from: number; to: number }[]; windowEvents?: number;
}
export interface MockSubjectResult { subject: string; correct: number; incorrect: number; unanswered: number; score: number; maxScore: number }
export interface MockResult { score: number; maxScore: number; correct: number; incorrect: number; unanswered: number; timeSpentSec: number; xpAwarded: number; subjects: MockSubjectResult[] }
export interface MockAttemptDetail { attempt: MockAttemptInfo; questions: MockQuestion[]; result?: MockResult; resumed?: boolean }

export interface MockAttemptListItem {
  id: string; status: 'in_progress' | 'submitted'; title: string; testCode: string; startedAt: string; deadlineAt: string; submittedAt: string | null; autoSubmitted: boolean;
  score: number | null; maxScore: number | null; correct: number | null; totalQuestions: number; includesDemo: boolean;
}
export interface MockAttemptList { page: number; limit: number; total: number; attempts: MockAttemptListItem[] }
export interface SavedAnswer { position: number; selectedPosition: number | null; markedForReview: boolean; visited: boolean }
