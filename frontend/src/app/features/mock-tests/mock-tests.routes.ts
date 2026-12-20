import { Routes } from '@angular/router';

/** Routes owned by the Mock Tests feature (mounted at /mock-tests by app.routes.ts, inside the authenticated shell). */
export const MOCK_TESTS_ROUTES: Routes = [
  { path: '', pathMatch: 'full', title: 'Mock tests | RankForge', loadComponent: () => import('./pages/mock-tests-home/mock-tests-home').then((m) => m.MockTestsHomePage) },
];
