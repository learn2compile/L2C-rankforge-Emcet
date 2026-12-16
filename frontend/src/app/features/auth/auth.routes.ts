import { Routes } from '@angular/router';

const authPage = () => import('./pages/auth-page').then((m) => m.AuthPage);

/** Routes owned by the auth feature (mounted at /auth by app.routes.ts). */
export const AUTH_ROUTES: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'login' },
  { path: 'login', data: { mode: 'login' }, loadComponent: authPage, title: 'Sign in | RankForge' },
  { path: 'register', data: { mode: 'register' }, loadComponent: authPage, title: 'Create account | RankForge' },
  { path: 'forgot-password', data: { mode: 'forgot' }, loadComponent: authPage, title: 'Reset password | RankForge' },
  { path: 'reset-password', data: { mode: 'reset' }, loadComponent: authPage, title: 'Choose a new password | RankForge' },
  { path: 'otp', data: { mode: 'otp' }, loadComponent: authPage, title: 'Verify OTP | RankForge' },
  { path: 'verify-email', data: { mode: 'verify' }, loadComponent: authPage, title: 'Verify email | RankForge' },
];
