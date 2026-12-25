/** Response of GET /dashboard. Everything here is computed by the server from the student's own records. */
export interface DashboardMission { id: number; subjectCode: string; subject: string; title: string; description: string; duration: number; questions: number; xp: number; status: 'pending' | 'started' | 'completed'; completed: boolean }
export interface DashboardSubject { code: string; name: string; topicsCompleted: number; topicsTotal: number; progressPercent: number; answered: number; accuracyPercent: number | null; nextTopic: { id: number; name: string; chapter: string | null } | null }
export interface DashboardMilestone { code: string; title: string; description: string; current: number; target: number; reached: boolean }

export interface Dashboard {
  student: { firstName: string | null };
  exam: 'AP' | 'TS';
  targetYear: number;
  today: string;
  xp: { total: number; level: number; xpPerLevel: number; xpIntoLevel: number; xpToNextLevel: number };
  streak: number;
  week: { name: string; iso: string; date: number; completed: boolean; isToday: boolean }[];
  goals: { dailyMinutes: number; dailyQuestions: number };
  todayProgress: { minutes: number; questions: number };
  missions: { items: DashboardMission[]; pending: number; completed: number };
  stats: { questionsAnswered: number; practiceSessions: number; accuracyPercent: number | null; accuracyNeedsAnswers: number; minutesThisWeek: number; questionsThisWeek: number; topicsCompleted: number; topicsTotal: number };
  subjects: DashboardSubject[];
  continueLearning: { id: number; name: string; chapter: string | null; subjectCode: string; subjectName: string } | null;
  recommendation: { subjectCode: string; subjectName: string; accuracyPercent: number; questions: number; reason: string } | null;
  lastPractice: { attemptId: string; submittedAt: string; correct: number; total: number; scorePercent: number } | null;
  milestones: DashboardMilestone[];
  nextAction: { kind: 'missions' | 'topic' | 'practice'; label: string; route: string };
  mockTests: { available: boolean };
}
