export type ExamCode = 'AP' | 'TS';
export const EXAM_OPTIONS: { code: ExamCode; label: string }[] = [
  { code: 'AP', label: 'AP EAPCET' },
  { code: 'TS', label: 'TS EAPCET' },
];
export const examLabel = (code: ExamCode): string => EXAM_OPTIONS.find((option) => option.code === code)?.label ?? code;
