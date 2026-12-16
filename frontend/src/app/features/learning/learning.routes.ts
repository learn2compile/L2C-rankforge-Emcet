import { Routes } from '@angular/router';

/** Routes owned by the Learn feature (mounted at /learn by app.routes.ts, inside the authenticated shell). */
export const LEARNING_ROUTES: Routes = [
  { path: '', pathMatch: 'full', title: 'Learn | RankForge', loadComponent: () => import('./pages/learn-home/learn-home').then((m) => m.LearnHomePage) },
  { path: 'study-plan', title: 'Study plan | RankForge', loadComponent: () => import('./pages/study-plan/study-plan').then((m) => m.StudyPlanComponent) },
  { path: 'subjects', title: 'Subjects | RankForge', loadComponent: () => import('./pages/subjects/subjects').then((m) => m.SubjectsPage) },
  { path: 'subjects/:code', title: 'Subject | RankForge', loadComponent: () => import('./pages/subject-details/subject-details').then((m) => m.SubjectDetailsPage) },
  { path: 'topics/:id', title: 'Topic | RankForge', loadComponent: () => import('./pages/topic-details/topic-details').then((m) => m.TopicDetailsPage) },
];
