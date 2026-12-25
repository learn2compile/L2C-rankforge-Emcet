// Pure helpers for the dashboard. No database access here, so they are easy to test.

/** Accuracy is only meaningful after enough answers; below this the dashboard shows "not enough data". */
export const MIN_ANSWERS_FOR_ACCURACY = 10;

export const percent = (correct, answered) => (answered >= MIN_ANSWERS_FOR_ACCURACY ? Math.round((correct / answered) * 100) : null);

/**
 * Suggests one practice target: the subject with the lowest accuracy that has enough answers to judge.
 * Returns null when there is not enough practice history. Nothing is invented for new students.
 */
export function pickRecommendation(subjects) {
  const judged = subjects.filter((s) => s.accuracyPercent !== null && s.accuracyPercent < 100);
  if (!judged.length) return null;
  const weakest = judged.reduce((a, b) => (b.accuracyPercent < a.accuracyPercent ? b : a));
  return {
    subjectCode: weakest.code, subjectName: weakest.name, accuracyPercent: weakest.accuracyPercent,
    questions: 10, reason: `Your accuracy in ${weakest.name} is ${weakest.accuracyPercent}% over ${weakest.answered} answered questions.`,
  };
}

/** Progress towards a few milestones. These are derived from real activity; nothing is stored or awarded here. */
export function buildMilestones({ streak, accuracyPercent, topicsCompleted }) {
  const items = [
    { code: 'streak-5', title: 'On a roll', description: 'Build a 5-day study streak', current: Math.min(streak, 5), target: 5 },
    { code: 'accuracy-80', title: 'Sharpshooter', description: 'Reach 80% practice accuracy (after 10+ answers)', current: Math.min(accuracyPercent ?? 0, 80), target: 80 },
    { code: 'topics-20', title: 'Knowledge seeker', description: 'Complete 20 syllabus topics', current: Math.min(topicsCompleted, 20), target: 20 },
  ];
  return items.map((m) => ({ ...m, reached: m.current >= m.target }));
}

/** The single most useful next step, in priority order. */
export function pickNextAction({ missionsPending, practiceAnswered, continueTopic }) {
  if (missionsPending > 0) return { kind: 'missions', label: "Finish today's missions", route: '/learn/study-plan' };
  if (continueTopic) return { kind: 'topic', label: `Continue ${continueTopic.name}`, route: `/learn/topics/${continueTopic.id}` };
  if (practiceAnswered === 0) return { kind: 'practice', label: 'Try your first practice set', route: '/practice' };
  return { kind: 'practice', label: 'Start a practice set', route: '/practice' };
}
