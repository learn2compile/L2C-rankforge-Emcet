import { environment } from '../../../environments/environment';

/** The API origin comes from src/environments. The production build swaps in environment.production.ts (see angular.json). */
export const API_BASE_URL = environment.apiBaseUrl;
