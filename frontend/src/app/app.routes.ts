import { Routes } from '@angular/router';
import { authGuard } from './core/guards/auth.guard';

export const routes: Routes = [
  { path: '', pathMatch: 'full', loadComponent: () => import('./features/landing-page/landing-page').then((m) => m.Home), title: 'RankForge | EAMCET 2027 Preparation' },
  { path: 'auth', loadChildren: () => import('./features/auth/auth.routes').then((m) => m.AUTH_ROUTES) },

  // Every authenticated screen renders inside one shared shell (header, sidebar, bottom navigation, drawer).
  {
    path: '',
    canActivate: [authGuard],
    loadComponent: () => import('./shared/layouts/authenticated-layout/authenticated-layout.component').then((m) => m.AuthenticatedLayoutComponent),
    children: [
      { path: 'home', title: 'Your study dashboard | RankForge', loadComponent: () => import('./features/dashboard/dashboard').then((m) => m.Dashboard) },
      { path: 'learn', loadChildren: () => import('./features/learning/learning.routes').then((m) => m.LEARNING_ROUTES) },
      { path: '', loadChildren: () => import('./features/workspace/workspace.routes').then((m) => m.WORKSPACE_ROUTES) },
    ],
  },

  // Legacy URLs from earlier builds keep working.
  { path: 'study-plan', pathMatch: 'full', redirectTo: 'learn/study-plan' },
  { path: 'subjects', pathMatch: 'full', redirectTo: 'learn/subjects' },
  { path: '**', redirectTo: '' },
];
