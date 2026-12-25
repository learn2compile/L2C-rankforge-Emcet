import { Routes } from '@angular/router';

/** Routes owned by the Mock Tests feature (mounted at /mock-tests by app.routes.ts, inside the authenticated shell). */
export const MOCK_TESTS_ROUTES: Routes = [
  { path: '', pathMatch: 'full', title: 'Mock tests | RankForge', loadComponent: () => import('./pages/mock-tests-home/mock-tests-home').then((m) => m.MockTestsHomePage) },
  { path: 'attempts', title: 'Mock test history | RankForge', loadComponent: () => import('./pages/mock-history/mock-history').then((m) => m.MockHistoryPage) },
  { path: 'attempts/:attemptId', title: 'Mock test | RankForge', loadComponent: () => import('./pages/mock-attempt/mock-attempt').then((m) => m.MockAttemptPage) },
  { path: ':code', title: 'Mock test instructions | RankForge', loadComponent: () => import('./pages/mock-test-detail/mock-test-detail').then((m) => m.MockTestDetailPage) },
];
