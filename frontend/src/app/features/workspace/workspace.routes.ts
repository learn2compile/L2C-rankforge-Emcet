import { Routes } from '@angular/router';

const workspace = () => import('./workspace-page').then((m) => m.WorkspacePage);

/**
 * Screens whose real feature has not been built yet. Each renders an honest placeholder (no fake data)
 * inside the shared shell. Replace an entry with its feature's routes as each phase is implemented.
 */
export const WORKSPACE_ROUTES: Routes = [
  { path: 'practice', data: { screen: 'practice' }, title: 'Practice questions | RankForge', loadComponent: workspace },
  { path: 'mock-tests', data: { screen: 'mock-tests' }, title: 'Mock tests | RankForge', loadComponent: workspace },
  { path: 'revision', data: { screen: 'revision' }, title: 'Revision list | RankForge', loadComponent: workspace },
  { path: 'analytics', data: { screen: 'analytics' }, title: 'Analytics | RankForge', loadComponent: workspace },
  { path: 'achievements', data: { screen: 'achievements' }, title: 'Achievements | RankForge', loadComponent: workspace },
  { path: 'notifications', data: { screen: 'notifications' }, title: 'Notifications | RankForge', loadComponent: workspace },
  { path: 'profile', data: { screen: 'profile' }, title: 'Profile | RankForge', loadComponent: workspace },
  { path: 'subscription', data: { screen: 'subscription' }, title: 'Subscription | RankForge', loadComponent: workspace },
  { path: 'settings', data: { screen: 'settings' }, title: 'Settings | RankForge', loadComponent: workspace },
  { path: 'help', data: { screen: 'help' }, title: 'Help | RankForge', loadComponent: workspace },
  { path: 'feedback', data: { screen: 'feedback' }, title: 'Feedback | RankForge', loadComponent: workspace },
];