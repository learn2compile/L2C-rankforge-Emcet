export interface PracticeSubjectSummary { code: string; name: string; questionsAvailable: number; demoQuestionsAvailable: number; topicsWithQuestions: number }
export interface PracticeOverview { questionBank: { questionsAvailable: number; demoQuestionsAvailable: number }; subjects: PracticeSubjectSummary[] }
