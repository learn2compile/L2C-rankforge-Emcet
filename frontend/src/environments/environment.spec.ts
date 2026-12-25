import { describe, expect, it } from 'vitest';
import { environment as development } from './environment';
import { environment as production } from './environment.production';

describe('environments', () => {
  it('the production API address is not localhost and not plain http', () => {
    expect(production.production).toBe(true);
    expect(production.apiBaseUrl).not.toMatch(/localhost|127\.0\.0\.1/i);
    expect(production.apiBaseUrl).not.toMatch(/^http:\/\//i);
    expect(production.apiBaseUrl).toMatch(/^(\/|https:\/\/)/);
  });
  it('development points at the local API', () => {
    expect(development.production).toBe(false);
    expect(development.apiBaseUrl).toBe('http://localhost:4000/api/v1');
  });
});
