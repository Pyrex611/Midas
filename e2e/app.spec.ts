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
    if (pathname === '/api/user/profile') {
      return json({ user: { id: 'user-e2e', email: 'founder@example.test', name: 'E2E Founder' }, campaigns: [] });
    }
    if (pathname === '/api/user/settings') {
      return json({ onboardingCompletedAt: '2026-01-01T00:00:00.000Z' });
    }
    if (pathname === '/api/api-keys') return json([]);
    if (pathname === '/api/oauth/grants') return json([]);
    if (pathname === '/api/user/webhooks') return json([]);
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

test('settings groups tabs into categories and preserves deep links', async ({ page }) => {
  await mockBackend(page);
  await seedSession(page);

  await page.goto('/profile?tab=billing');
  await expect(page.getByRole('heading', { name: 'Account & Workspace' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Plan & Billing' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('button', { name: 'Account', exact: true })).toHaveAttribute('aria-current', 'page');

  await page.getByRole('button', { name: 'Workspace', exact: true }).click();
  await expect(page).toHaveURL(/tab=settings/);
  await expect(page.getByRole('tab', { name: 'Settings & AI Studio' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tab', { name: 'AI Engine' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('heading', { name: 'AI Engine Studio' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Global Delivery Throttling' })).toBeHidden();

  await page.getByRole('tab', { name: 'Voice & Branding' }).click();
  await expect(page.getByRole('heading', { name: 'Anti-Slop Filter & Voice Persona' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Sender Logo & Email Brand Avatar' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'AI Engine Studio' })).toBeHidden();

  await page.getByRole('tab', { name: 'Sending & Compliance' }).click();
  await expect(page.getByRole('heading', { name: 'Global Delivery Throttling' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'CAN-SPAM & Legal Compliance' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save Workspace Preferences' })).toBeVisible();

  await page.getByRole('button', { name: 'Integrations', exact: true }).click();
  await expect(page).toHaveURL(/tab=apiKeys/);
  await expect(page.getByRole('tab', { name: 'API Keys & Integrations' })).toHaveAttribute('aria-selected', 'true');

  await page.getByRole('button', { name: 'Sending', exact: true }).click();
  await expect(page).toHaveURL(/tab=domains/);
  await expect(page.getByRole('tab', { name: /Sending Infrastructure/ })).toHaveAttribute('aria-selected', 'true');

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('button', { name: 'Workspace', exact: true })).toBeVisible();
  await expect(page.getByRole('tab', { name: /Sending Infrastructure/ })).toBeVisible();
  const horizontalOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(horizontalOverflow).toBeLessThanOrEqual(1);
});

test('integration viewer shows file tree, diff, validation, preview, and plan locks on Scout', async ({ page }) => {
  await mockBackend(page);
  await seedSession(page);

  const plan = {
    framework: 'nextjs-app',
    baseBranch: 'main',
    preset: 'newsletter_modal',
    files: [
      {
        path: 'components/NewsletterForm.tsx',
        description: 'Newsletter signup form',
        code: '"use client";\nexport function NewsletterForm() {\n  return <form>Subscribe</form>;\n}',
        operation: 'create',
      },
      {
        path: 'components/Footer.tsx',
        description: 'Mount the signup form in the footer',
        code: 'export function Footer() {\n  return <footer><NewsletterForm /></footer>;\n}',
        operation: 'update',
        baseSha: 'abc123def456',
        diff: '@@ -1,3 +1,3 @@\n-export function Footer() {\n-  return <footer />;\n+export function Footer() {\n+  return <footer><NewsletterForm /></footer>;\n }',
      },
    ],
    prTitle: 'Add MIDAS newsletter signup',
    prBody: 'Adds the signup form and API proxy.',
    repoContext: {
      framework: 'nextjs-app',
      packageManager: 'npm',
      testRunner: 'vitest',
      existingIntegrationPaths: [],
      existingImplementation: [{ path: 'package.json', kind: 'config', matches: ['@midas-aem/client'] }],
      relevantFiles: [
        { path: 'package.json', sha: 'pkg123', kind: 'config', matches: [], truncated: false },
        { path: 'components/Footer.tsx', sha: 'abc123def456', kind: 'wiring', matches: [], truncated: false },
      ],
      updateEligiblePaths: ['components/Footer.tsx'],
      envExampleKeys: ['MIDAS_GONG_KEY'],
      totalPaths: 42,
      treeTruncated: false,
    },
    validation: {
      checks: [
        { id: 'repo-context', label: 'Repository context', status: 'pass', detail: 'Read only the files needed for this plan.' },
        { id: 'execution', label: 'Execution boundary', status: 'pass', detail: 'Repository code runs in GitHub checks, never inside MIDAS.' },
      ],
    },
    planToken: 'signed-plan-token',
  };

  await page.route('**/api/github/status**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        connected: true,
        tokenStatus: 'valid',
        allowedIntegrationPresets: ['newsletter_modal'],
        connection: { accountLogin: 'founder', selectedRepo: 'founder/site' },
      }),
    })
  );
  await page.route('**/api/github/repos**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify([{ fullName: 'founder/site', private: false, defaultBranch: 'main' }]),
    })
  );
  await page.route('**/api/github/plan-pr', (route) =>
    route.fulfill({ status: 202, contentType: 'application/json', body: JSON.stringify({ jobId: 'job_plan', status: 'QUEUED' }) })
  );
  await page.route('**/api/ai/agent-jobs/job_plan', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'job_plan', status: 'DONE', result: plan }) })
  );

  await page.goto('/profile?tab=apiKeys');
  await expect(page.getByRole('heading', { name: 'GitHub 1-Click PR Auto-Integration' })).toBeVisible();
  await expect(page.getByLabel('Integration Preset')).toBeVisible();
  await expect(page.getByRole('option', { name: /Full SEO/ })).toBeDisabled();
  await expect(page.getByRole('option', { name: /Custom Goal/ })).toBeDisabled();
  await expect(page.getByText(/Scout includes newsletter signup/)).toBeVisible();

  await page.getByRole('button', { name: /1\. Inspect Repo & Plan Integration/ }).click();
  await expect(page.getByRole('heading', { name: 'Review integration plan' })).toBeVisible({ timeout: 12_000 });
  await expect(page.getByRole('button', { name: /NewsletterForm\.tsx/ })).toBeVisible();
  await expect(page.getByText('Read only the files needed for this plan.')).toBeVisible();
  await expect(page.getByText('Repository code runs in GitHub checks, never inside MIDAS.')).toBeVisible();

  await page.getByRole('button', { name: /NewsletterForm\.tsx/ }).click();
  await expect(page.getByText('"use client";')).toBeVisible();

  await page.getByRole('tab', { name: 'Signup preview' }).click();
  await expect(page.getByText('Stylized integration preview')).toBeVisible();
  await expect(page.getByText('Get the next issue')).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByText('Get the next issue')).toBeVisible();
});
