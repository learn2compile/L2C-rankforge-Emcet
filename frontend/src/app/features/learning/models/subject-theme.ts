import { SubjectCode } from './syllabus.model';

export interface SubjectTheme { letter: string; cssClass: string }
const THEMES: Record<SubjectCode, SubjectTheme> = {
  math: { letter: 'M', cssClass: 'subject-math' },
  physics: { letter: 'P', cssClass: 'subject-physics' },
  chemistry: { letter: 'C', cssClass: 'subject-chemistry' },
};
/** Colour classes live in global styles.scss; this only maps a subject code to its class and badge letter. */
export const subjectTheme = (code: string): SubjectTheme => THEMES[code as SubjectCode] ?? { letter: code.charAt(0).toUpperCase(), cssClass: '' };
