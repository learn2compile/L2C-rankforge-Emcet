export type SubjectCode = 'math' | 'physics' | 'chemistry';
export type TopicStatus = 'not_started' | 'in_progress' | 'completed';

export interface TopicRef { id: number; name: string; chapter: string | null }
export interface SubjectSummary {
  code: SubjectCode; name: string; chaptersTotal: number; topicsTotal: number; topicsCompleted: number; topicsInProgress: number;
  progressPercent: number; nextTopic: TopicRef | null;
}
export interface SyllabusOverview { subjects: SubjectSummary[]; overall: { topicsTotal: number; topicsCompleted: number; progressPercent: number } }
export interface Topic { id: number; name: string; status: TopicStatus; estimatedMinutes: number; practiceQuestions: number }
export interface Chapter { id: number; name: string; topics: Topic[]; topicsTotal: number; topicsCompleted: number; progressPercent: number }
export interface SubjectDetail {
  code: SubjectCode; name: string; topicsTotal: number; topicsCompleted: number; progressPercent: number; nextTopic: TopicRef | null; chapters: Chapter[];
}

export interface TopicDetail {
  id: number; name: string; status: TopicStatus; estimatedMinutes: number; practiceQuestions: number;
  subject: { code: SubjectCode; name: string };
  chapter: { id: number; name: string } | null;
  position: { index: number; total: number };
  previousTopic: { id: number; name: string } | null;
  nextTopic: { id: number; name: string } | null;
}
