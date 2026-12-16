import { ExamCode } from '../../../core/models/exam.model';
import { SubjectCode } from './syllabus.model';

export type MissionStatus = 'pending' | 'started' | 'completed';
export interface PlanMission {
  id: number; kind: 'daily' | 'bonus'; subjectCode: SubjectCode | 'bonus'; subject: string; title: string; description: string;
  duration: number; questions: number; xp: number; status: MissionStatus; completed: boolean;
}
export interface PlanWeekDay { name: string; iso: string; date: number; completed: boolean; isToday: boolean }
export interface PlanStage { key: string; title: string; description: string; tasks: number; done: number; status: 'completed' | 'current' | 'locked' }
export interface RhythmItem { day: string; subjectCode: SubjectCode | 'revision'; subject: string; focus: string }
export interface StudyPlan {
  exam: ExamCode; targetYear: number; today: string;
  goals: { dailyMinutes: number; dailyQuestions: number };
  progress: { minutes: number; questions: number };
  xp: { total: number; level: number; xpPerLevel: number; xpIntoLevel: number; xpToNextLevel: number };
  streak: number;
  missions: PlanMission[];
  bonus: { completedToday: number; maxPerDay: number; xp: number; minutes: number; questions: number };
  week: PlanWeekDay[]; stages: PlanStage[]; weeklyRhythm: RhythmItem[];
}
