import { IconName } from '../components/icon/icon.component';

export interface NavItem { label: string; path: string; icon: IconName }
export interface NavGroup { heading: string; items: NavItem[] }

/** The four primary destinations: bottom navigation on mobile, top group of the sidebar on desktop. */
export const PRIMARY_NAV: NavItem[] = [
  { label: 'Home', path: '/home', icon: 'home' },
  { label: 'Learn', path: '/learn', icon: 'learn' },
  { label: 'Practice', path: '/practice', icon: 'practice' },
  { label: 'Mock Tests', path: '/mock-tests', icon: 'mock' },
];

/** Secondary destinations: hamburger drawer on mobile, lower sidebar groups on desktop. */
export const SECONDARY_NAV: NavGroup[] = [
  { heading: 'Preparation', items: [
    { label: 'Revision Vault', path: '/revision', icon: 'revision' },
    { label: 'Performance Analytics', path: '/analytics', icon: 'analytics' },
    { label: 'Achievements', path: '/achievements', icon: 'trophy' },
    { label: 'Notifications', path: '/notifications', icon: 'bell' },
  ] },
  { heading: 'Account', items: [
    { label: 'Profile', path: '/profile', icon: 'user' },
    { label: 'Subscription', path: '/subscription', icon: 'card' },
    { label: 'Settings', path: '/settings', icon: 'settings' },
  ] },
  { heading: 'Support', items: [
    { label: 'Help & Support', path: '/help', icon: 'help' },
    { label: 'Feedback', path: '/feedback', icon: 'message' },
  ] },
];
