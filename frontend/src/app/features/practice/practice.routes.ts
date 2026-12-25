import { Routes } from '@angular/router';

/** Routes owned by the Practice feature (mounted at /practice by app.routes.ts, inside the authenticated shell). */
export const PRACTICE_ROUTES: Routes = [
  { path: '', pathMatch: 'full', title: 'Practice | RankForge', loadComponent: () => import('./pages/practice-home/practice-home').then((m) => m.PracticeHomePage) },
  { path: 'history', title: 'Practice history | RankForge', loadComponent: () => import('./pages/practice-history/practice-history').then((m) => m.PracticeHistoryPage) },
  { path: 'bookmarks', title: 'Saved questions | RankForge', loadComponent: () => import('./pages/practice-bookmarks/practice-bookmarks').then((m) => m.PracticeBookmarksPage) },
  { path: 'sessions/:sessionId', title: 'Practice session | RankForge', loadComponent: () => import('./pages/practice-session/practice-session').then((m) => m.PracticeSessionPage) },
];
