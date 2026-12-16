import { RenderMode, ServerRoute } from '@angular/ssr';

export const serverRoutes: ServerRoute[] = [
  // Public pages are prerendered for fast first paint and SEO.
  { path: '', renderMode: RenderMode.Prerender },
  { path: 'auth/**', renderMode: RenderMode.Prerender },
  // Everything behind sign-in is private and user-specific: render it in the browser only.
  { path: '**', renderMode: RenderMode.Client },
];
