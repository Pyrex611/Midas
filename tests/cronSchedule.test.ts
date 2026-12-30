import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const vercel = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8')) as {
  crons?: Array<{ path: string; schedule: string }>;
};
const workflow = fs.readFileSync(path.join(root, '.github/workflows/frequent-scheduler.yml'), 'utf8');
const cronRoutes = fs.readFileSync(path.join(root, 'server/routes/cron.routes.ts'), 'utf8');

describe('cron schedules stay within Vercel Hobby quota', () => {
  it('schedules every vercel.json cron at most once per day', () => {
    const crons = vercel.crons ?? [];
    expect(crons.length).toBeGreaterThan(0);
    for (const { path: routePath, schedule } of crons) {
      const [minute, hour] = schedule.trim().split(/\s+/);
      // Hobby rejects sub-daily expressions at deploy time; a fixed minute+hour runs once per day.
      expect(minute, `${routePath} schedule ${schedule}`).toMatch(/^\d+$/);
      expect(hour, `${routePath} schedule ${schedule}`).toMatch(/^\d+$/);
    }
  });

  it('invokes every /api/cron route from the GitHub Actions scheduler', () => {
    const endpoints = [...new Set(Array.from(cronRoutes.matchAll(/router\.(?:get|post)\('([^']+)'/g), (m) => m[1]))];
    expect(endpoints.length).toBeGreaterThan(0);
    for (const endpoint of endpoints) {
      expect(workflow, `schedule workflow is missing /api/cron${endpoint}`).toContain(`/api/cron${endpoint}"`);
    }
  });
});
