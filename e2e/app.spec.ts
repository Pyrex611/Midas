import { test, expect, type Page } from '@playwright/test';

const CAMPAIGN = {
  id: 'camp_e2e',
  name: 'Founder Notes Launch',
  status: 'DRAFT',
  context: 'Weekly newsletter for technical founders',
  createdAt: '2026-12-01T10:00:00.000Z',
  _count: { leads: 3, emails: 1, drafts: 2 },
};

async function mockBackend(page: Page, state?: { challengeRequested?: boolean }) {
  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const pathname = new URL(request.url()).pathname;
    const method = request.method();

    const json = (body: unknown, status = 200) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

    if (pathname === '/api/config') {
      return json({ auth: { googleOAuthEnabled: false } });
    }
    if (pathname === '/api/auth/send-challenge' && method === 'POST') {
      if (state) state.challengeRequested = true;
      return json({ ok: true });
    }
    if (pathname === '/api/user/settings') {
      return json({ onboardingCompletedAt: '2026-01-01T00:00:00.000Z' });
    }
    if (pathname === '/api/user/dashboard-summary') {
      return json({ campaigns: 1, leads: 3, emailsSent: 1, replies: 0 });
    }
    if (pathname === '/api/admin/access-status') {
      return json({ hasAccess: false, isAdmin: false, isBootstrapMode: false });
    }
    if (pathname === '/api/billing/status') {
      return json({ plan: 'SCOUT', status: 'ACTIVE', emailsSentThisMonth: 1 });
    }
    if (pathname === '/api/notifications') {
      return json({ notifications: [], unreadCount: 0 });
    }
    if (pathname === '/api/ai/integrations') {
      return json({ activeProvider: null, configuredProviders: [] });
    }
    if (pathname === '/api/ai/diagnostics') {
      return json({ status: 'OK', configuredProvider: 'none' });
    }
    if (pathname === '/api/diagnostics/health') {
      return json({ status: 'healthy' });
    }
    if (pathname === '/api/ai/agent-jobs' && method === 'POST') {
      return json({ jobId: 'job_e2e', status: 'QUEUED' }, 202);
    }
    if (pathname === '/api/ai/agent-jobs/job_e2e') {
      return json({
        id: 'job_e2e',
        status: 'DONE',
        result: {
          reply: 'Campaign health looks good. No deliverability issues found.',
          nextActions: [],
        },
      });
    }
    if (pathname === '/api/domains') return json([]);
    if (pathname === '/api/domains/senders/all') return json([]);
    if (pathname === '/api/campaigns/invites/my') return json([]);
    if (pathname === '/api/campaigns' && method === 'GET') return json([CAMPAIGN]);
    if (pathname === '/api/leads' && method === 'GET') return json({ data: [], total: 0, page: 1, limit: 100 });
    if (pathname === '/api/leads/blocklist') return json([]);
    if (pathname === '/api/inbox') return json([]);
    if (pathname === '/api/sandbox/status') return json({ status: 'idle' });
    return json({});
  });
}

async function seedSession(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem(
      'midas_sb_session',
      JSON.stringify({
        access_token: 'e2e-access-token',
        refresh_token: 'e2e-refresh-token',
        expires_at: Date.now() + 60 * 60 * 1000,
        user: { id: 'user-e2e', email: 'founder@example.test', name: 'E2E Founder' },
      })
    );
  });
}

test('sign in flow requests a sign-in code and shows verification step', async ({ page }) => {
  const state = { challengeRequested: false };
  await mockBackend(page, state);

  await page.goto('/login');
  await expect(page.getByPlaceholder('founder@company.com')).toBeVisible();
  await page.getByPlaceholder('founder@company.com').fill('founder@example.test');
  await page.getByRole('button', { name: 'Continue →' }).click();

  await expect(page.getByRole('button', { name: 'Request Sign-In Mail' })).toBeVisible();
  await page.getByRole('button', { name: 'Request Sign-In Mail' }).click();

  await expect(page.getByLabel('Verification code')).toBeVisible();
  expect(state.challengeRequested).toBe(true);
});

test('home chat runs an agent command and renders the reply', async ({ page }) => {
  await mockBackend(page);
  await seedSession(page);

  await page.goto('/');
  await expect(page.getByRole('heading', { name: /Command your email/ })).toBeVisible();

  const input = page.getByPlaceholder(/Ask MIDAS/);
  await input.fill('Check my campaign health');
  await page.getByRole('button', { name: 'Run Command' }).click();

  await expect(page.getByText('Campaign health looks good. No deliverability issues found.')).toBeVisible({ timeout: 12_000 });
});

test('campaigns page lists workspace campaigns', async ({ page }) => {
  await mockBackend(page);
  await seedSession(page);

  await page.goto('/campaigns');
  await expect(page.getByRole('heading', { name: 'Campaigns', exact: true })).toBeVisible();
  await expect(page.getByText('Founder Notes Launch')).toBeVisible();
  await expect(page.getByRole('button', { name: 'New Campaign' })).toBeVisible();
});

test('domains page renders the connect-domain empty state', async ({ page }) => {
  await mockBackend(page);
  await seedSession(page);

  await page.goto('/domains');
  await expect(page.getByRole('heading', { name: 'Sending Domains', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'No sending domains connected' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Connect First Domain' })).toBeVisible();
});

test('inbox page renders the unified inbox', async ({ page }) => {
  await mockBackend(page);
  await seedSession(page);

  await page.goto('/inbox');
  await expect(page.getByRole('heading', { name: 'Unified Inbox' })).toBeVisible();
  await expect(page.getByText('No conversations match this domain/mailbox filter.')).toBeVisible();
});
