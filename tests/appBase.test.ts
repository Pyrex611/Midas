import { describe, it, expect } from 'vitest';
import { resolveAppBasename } from '../src/lib/appBase';

describe('resolveAppBasename', () => {
  it('keeps the configured base when the path is under it', () => {
    expect(resolveAppBasename('/dashboard/', '/dashboard')).toBe('/dashboard');
    expect(resolveAppBasename('/dashboard/', '/dashboard/login')).toBe('/dashboard');
    expect(resolveAppBasename('/dashboard', '/dashboard/studio')).toBe('/dashboard');
  });

  it('falls back to root for OAuth/root landings outside the base', () => {
    expect(resolveAppBasename('/dashboard/', '/')).toBe('/');
    expect(resolveAppBasename('/dashboard/', '/login')).toBe('/');
    expect(resolveAppBasename('/dashboard/', '/dashboardx/login')).toBe('/');
  });

  it('handles a root build base', () => {
    expect(resolveAppBasename('/', '/')).toBe('/');
    expect(resolveAppBasename('/', '/login')).toBe('/');
    expect(resolveAppBasename('', '/studio')).toBe('/');
  });
});
