import { Routes } from '@angular/router';

/** Routes owned by the Practice feature (mounted at /practice by app.routes.ts, inside the authenticated shell). */
export const PRACTICE_ROUTES: Routes = [
  { path: '', pathMatch: 'full', title: 'Practice | RankForge', loadComponent: () => import('./pages/practice-home/practice-home').then((m) => m.PracticeHomePage) },
];
