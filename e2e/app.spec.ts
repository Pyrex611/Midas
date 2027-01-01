import { test, expect, type Page } from '@playwright/test';

const CAMPAIGN = {
  id: 'camp_e2e',
  name: 'Founder Notes Launch',
  status: 'DRAFT',
  context: 'Weekly newsletter for technical founders',
  createdAt: '2026-12-01T10:00:00.000Z',
  _count: { leads: 3, emails: 1, drafts: 2 },
};

interface MockState {
  challengeRequested?: boolean;
  checklistDismissed?: boolean;
  checklistLeadsDone?: boolean;
  tickChecklistOnReply?: boolean;
  mailboxError?: string | null;
  mailboxRequests?: any[];
  intakePreviewRequests?: any[];
  intakeImportRequests?: any[];
}

async function mockBackend(page: Page, state?: MockState) {
  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const pathname = new URL(request.url()).pathname;
    const method = request.method();

    const json = (body: unknown, status = 200) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    let body: any = {};
    try { body = request.postDataJSON() || {}; } catch { body = {}; }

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
      if (state?.tickChecklistOnReply) state.checklistLeadsDone = true;
      return json({
        id: 'job_e2e',
        status: 'DONE',
        result: {
          reply: 'Campaign health looks good. No deliverability issues found.',
          nextActions: [],
        },
      });
    }
    if (pathname === '/api/onboarding/checklist' && method === 'GET') {
      const steps = [
        { id: 'campaign', title: 'Create your first campaign', description: 'Name the outreach you want to send so leads and drafts have a home.', href: '/campaigns', done: true },
        { id: 'leads', title: 'Add leads', description: 'Paste a list or upload a CSV or spreadsheet. MIDAS cleans names and removes duplicates.', href: '/leads', done: Boolean(state?.checklistLeadsDone) },
        { id: 'knowledge', title: 'Share your knowledge base', description: 'Add your website, a short description or a file so drafts use real details about your business.', href: '/profile?tab=knowledge', done: false },
        { id: 'mailbox', title: 'Connect a mailbox', description: 'Connect Gmail with an app password or any SMTP/IMAP mailbox to send and receive replies.', href: '/domains', done: false },
        { id: 'test', title: 'Send a test email', description: 'Send a test to your own inbox so you know delivery works before contacting prospects.', href: '/domains', done: false },
      ];
      const completed = steps.filter((step) => step.done).length;
      return json({
        steps,
        completed,
        total: steps.length,
        progressPercent: Math.round((completed / steps.length) * 100),
        allDone: completed === steps.length,
        nextStep: steps.find((step) => !step.done)?.id || null,
        dismissedAt: state?.checklistDismissed ? '2026-12-25T00:00:00.000Z' : null,
        onboardingCompletedAt: '2026-01-01T00:00:00.000Z',
      });
    }
    if (pathname === '/api/onboarding/checklist/dismiss' && method === 'POST') {
      if (state) state.checklistDismissed = true;
      return json({ success: true, dismissedAt: '2026-12-25T00:00:00.000Z' });
    }
    if (pathname === '/api/domains') return json([]);
    if (pathname === '/api/domains/senders/all') return json([]);
    if (pathname === '/api/domains/mailbox' && method === 'POST') {
      state?.mailboxRequests?.push(body);
      if (state?.mailboxError) return json({ error: state.mailboxError }, 400);
      return json({
        success: true,
        message: `Mailbox ${body.email} is connected and the test email was sent.`,
        testRecipientEmail: body.testRecipientEmail || body.email,
        senderWarning: null,
      });
    }
    if (pathname === '/api/campaigns/invites/my') return json([]);
    if (pathname === '/api/campaigns' && method === 'GET') return json([CAMPAIGN]);
    if (pathname === '/api/leads' && method === 'GET') return json({ data: [], pagination: { page: 1, pageSize: 20, total: 0, totalPages: 0 } });
    if (pathname === '/api/leads/jobs') return json([]);
    if (pathname === '/api/leads/intake/preview' && method === 'POST') {
      state?.intakePreviewRequests?.push(body);
      return json({
        sourceName: 'Pasted list',
        columns: ['email', 'name', 'company'],
        mapping: { email: 'email', nameMode: 'single', nameCol: 'name', firstNameCol: '', lastNameCol: '', companyCol: 'company', positionCol: '' },
        summary: {
          totalRows: 5,
          validRows: 2,
          importableRows: 2,
          invalidRows: 0,
          duplicatesInFile: 1,
          alreadyInWorkspace: 1,
          blocked: 0,
          roleAddresses: 1,
          noMailServer: 1,
          namesCleaned: 1,
        },
        rows: [
          { email: 'jane@acme.com', name: 'Jane Doe', company: 'Acme Corp', position: null, roleAddress: false, hasMailServer: true },
          { email: 'info@nomx.test', name: 'Info', company: 'NoMail', position: null, roleAddress: true, hasMailServer: false },
        ],
        roleAddressSamples: [{ email: 'info@nomx.test', name: 'Info' }],
        mailServers: {
          checked: 2,
          withMx: 1,
          withoutMx: 1,
          domains: [
            { domain: 'acme.com', hasMx: true },
            { domain: 'nomx.test', hasMx: false },
          ],
        },
      });
    }
    if (pathname === '/api/leads/intake/import' && method === 'POST') {
      state?.intakeImportRequests?.push(body);
      return json({
        imported: 2,
        batchId: 'batch_e2e',
        summary: {
          totalRows: 5,
          validRows: 2,
          importableRows: 2,
          invalidRows: 0,
          duplicatesInFile: 1,
          alreadyInWorkspace: 1,
          blocked: 0,
          roleAddresses: 1,
          noMailServer: 1,
          namesCleaned: 1,
        },
      }, 201);
    }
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

  await page.getByRole('tab', { name: 'Artifacts', exact: true }).click();
  await expect(page).toHaveURL(/tab=artifacts/);
  await expect(page.getByRole('heading', { name: 'Artifacts & Smart Links' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Artifacts', exact: true })).toHaveAttribute('aria-selected', 'true');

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

test('first-email checklist reflects live steps, ticks without reload, and can be dismissed', async ({ page }) => {
  const state: MockState = { tickChecklistOnReply: true };
  await mockBackend(page, state);
  await seedSession(page);

  await page.goto('/');
  await expect(page.getByText('First-email checklist')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Get your first email out the door' })).toBeVisible();
  await expect(page.getByRole('progressbar', { name: 'First-email checklist progress' })).toHaveAttribute('aria-valuenow', '20');
  await expect(page.getByRole('button', { name: /Add leads/ })).toHaveAttribute('aria-pressed', 'false');

  const input = page.getByPlaceholder(/Ask MIDAS/);
  await input.fill('Check my campaign health');
  await page.getByRole('button', { name: 'Run Command' }).click();
  await expect(page.getByText('Campaign health looks good. No deliverability issues found.')).toBeVisible({ timeout: 12_000 });
  await expect(page.getByRole('progressbar', { name: 'First-email checklist progress' })).toHaveAttribute('aria-valuenow', '40');
  await expect(page.getByRole('button', { name: /Add leads/ })).toHaveAttribute('aria-pressed', 'true');

  await page.getByRole('button', { name: 'Hide for now' }).click();
  await expect(page.getByText('First-email checklist')).toBeHidden();
  expect(state.checklistDismissed).toBe(true);
});

test('mailbox wizard connects Gmail with an app password and explains failures plainly', async ({ page }) => {
  const state: MockState = { mailboxRequests: [] };
  await mockBackend(page, state);
  await seedSession(page);

  await page.goto('/domains');
  await page.getByRole('button', { name: 'Connect Mailbox' }).click();
  await expect(page.getByText('Before you start: Gmail needs an App Password')).toBeVisible();
  await expect(page.getByText(/2-Step Verification/)).toBeVisible();

  await page.getByLabel('Mailbox email address *').fill('founder@gmail.com');
  await page.getByLabel('16-character App Password *').fill('abcd efgh ijkl mnop');
  await page.getByLabel('Send the test email to (optional)').fill('owner@example.test');
  await page.getByRole('button', { name: 'Connect & Send Test Email' }).click();

  await expect(page.getByRole('heading', { name: 'Your mailbox is connected' })).toBeVisible();
  await expect(page.getByText(/Test sent to/)).toContainText('owner@example.test');
  expect(state.mailboxRequests?.[0]).toMatchObject({
    email: 'founder@gmail.com',
    mode: 'gmail',
    appPassword: 'abcdefghijklmnop',
    testRecipientEmail: 'owner@example.test',
  });
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByRole('heading', { name: 'Your mailbox is connected' })).toBeHidden();

  state.mailboxError = 'Gmail rejected that App Password. Create a new one in your Google Account and try again.';
  await page.getByRole('button', { name: 'Connect Mailbox' }).click();
  await page.getByLabel('Mailbox email address *').fill('founder@gmail.com');
  await page.getByLabel('16-character App Password *').fill('wrong');
  await page.getByRole('button', { name: 'Connect & Send Test Email' }).click();
  await expect(page.getByRole('alert')).toHaveText('Gmail rejected that App Password. Create a new one in your Google Account and try again.');
});

test('lead intake checks a pasted list before import and shows a summary', async ({ page }) => {
  const state: MockState = { intakePreviewRequests: [], intakeImportRequests: [] };
  await mockBackend(page, state);
  await seedSession(page);

  await page.goto('/leads');
  await expect(page.getByRole('heading', { name: 'Lead Ingestion Studio' })).toBeVisible();
  await page.getByLabel(/Or paste a list/).fill('email,name,company\njane@acme.com, jane doe ,Acme Corp\ninfo@nomx.test,,NoMail');
  await page.getByRole('button', { name: 'Check Pasted List' }).click();

  await expect(page.getByText('Step 3: Review Before Import')).toBeVisible();
  await expect(page.getByText('Ready to import')).toBeVisible();
  await expect(page.getByText('Shared inbox examples:').locator('..')).toContainText('info@nomx.test');
  await expect(page.getByText('No mail server found for:').locator('..')).toContainText('nomx.test');
  expect(state.intakePreviewRequests?.[0]?.csvText).toContain('jane@acme.com');

  await page.getByRole('button', { name: 'Import 2 Leads' }).click();
  await expect(page.getByRole('heading', { name: 'Import complete' })).toBeVisible();
  await expect(page.getByText('Imported', { exact: true })).toBeVisible();
  await expect(page.getByText('Duplicates skipped', { exact: true })).toBeVisible();
  expect(state.intakeImportRequests?.[0]?.mapping).toMatchObject({ email: 'email', nameCol: 'name' });
  expect(state.intakeImportRequests?.[0]?.csvText).toContain('info@nomx.test');
});

test('DNS Doctor lists each record with a pass or fix and exact record to add', async ({ page }) => {
  await mockBackend(page);
  await seedSession(page);

  const domain = {
    id: 'dom_e2e',
    domainName: 'acme.test',
    status: 'pending',
    espProvider: 'mailgun',
    bounceRate: 0,
    complaintRate: 0,
    sendTestPassedAt: null,
    receivingConfirmedAt: null,
    receivingTestAddress: null,
    bimiEnabled: false,
    bimiSvgUrl: null,
    bimiVmcUrl: null,
    dmarcPolicy: null,
    senders: [],
  };
  const report = {
    spf: { record: 'v=spf1 include:mailgun.org ~all' },
    dkim: { verified: false },
    dmarc: { record: null },
    doctor: {
      passed: 1,
      failed: 1,
      checks: [
        {
          id: 'spf',
          label: 'SPF record',
          status: 'pass',
          name: 'acme.test',
          type: 'TXT',
          value: 'v=spf1 include:mailgun.org ~all',
          reason: 'SPF authorizes your sending provider.',
        },
        {
          id: 'dkim',
          label: 'DKIM record',
          status: 'fail',
          name: 'k1._domainkey.acme.test',
          type: 'TXT',
          value: 'k=rsa; p=ABC123',
          reason: 'We could not find this DKIM record.',
          howToFix: 'Add a TXT record named k1._domainkey.acme.test with the value above in your DNS provider.',
        },
      ],
    },
  };
  await page.route('**/api/domains', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([domain]) })
  );
  await page.route('**/api/domains/dom_e2e/dns-inspect**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(report) })
  );

  await page.goto('/domains');
  await expect(page.getByRole('heading', { name: 'acme.test' })).toBeVisible();
  await page.getByRole('button', { name: 'Verify DNS' }).click();

  await expect(page.getByText('DNS Doctor — acme.test')).toBeVisible();
  await expect(page.getByText('1 of 2 records look good · 1 needs fixing.')).toBeVisible();
  await expect(page.getByText('Needs fixing', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Copy DKIM record to clipboard' })).toBeVisible();
  await expect(page.getByText(/Add a TXT record named k1\._domainkey\.acme\.test/)).toBeVisible();
});

test('admin dashboard shows activation funnel from recorded product events', async ({ page }) => {
  await mockBackend(page);
  await seedSession(page);

  await page.route('**/api/admin/access-status', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ hasAccess: true, isAdmin: true, isBootstrapMode: false, passphraseConfigured: false, currentUserId: 'user-e2e' }),
    })
  );
  await page.route('**/api/admin/stats', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ userCount: 10, campaignCount: 4, leadCount: 100, domainCount: 2, sentToday: 5, pendingCount: 1 }),
    })
  );
  await page.route('**/api/admin/users', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) })
  );
  await page.route('**/api/admin/domains', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) })
  );
  await page.route('**/api/admin/services-health', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ database: 'ok' }) })
  );
  await page.route('**/api/admin/logs**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        logs: [
          {
            id: 'log_1',
            level: 'error',
            source: 'http',
            message: 'Database connection refused',
            path: '/api/town-crier/broadcasts',
            method: 'GET',
            statusCode: 500,
            requestId: 'req_abc123',
            context: { stack: 'Error: refused' },
            createdAt: '2026-12-30T10:00:00.000Z',
          },
        ],
        total: 1,
        limit: 100,
      }),
    })
  );
  await page.route('**/api/admin/funnel**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        days: 30,
        since: '2026-11-26T00:00:00.000Z',
        signupUsers: 10,
        newUsers: 8,
        trackedUsers: 10,
        firstEmailUsers: 4,
        activationRate: 40,
        steps: [
          { event: 'signup_completed', label: 'Signed up', description: 'Created an account', users: 10, percentOfSignups: 100, percentOfPrevious: 100 },
          { event: 'campaign_created', label: 'Created a campaign', description: 'Made their first campaign', users: 8, percentOfSignups: 80, percentOfPrevious: 80 },
          { event: 'first_email_sent', label: 'Sent first email', description: 'Delivered their first campaign email', users: 4, percentOfSignups: 40, percentOfPrevious: 50 },
        ],
      }),
    })
  );

  await page.goto('/admin');
  await expect(page.getByRole('heading', { name: 'Activation funnel — last 30 days' })).toBeVisible();
  await expect(page.getByText('40%', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'System error logs' })).toBeVisible();
  await expect(page.getByText('Database connection refused')).toBeVisible();
  await expect(page.getByText('req_abc123')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Download JSON' })).toBeEnabled();
  await expect(page.getByText('Sent their first email')).toBeVisible();
  await expect(page.getByText('4 (40% of signups)')).toBeVisible();
  await expect(page.getByText(/Signup base: 10 new accounts/)).toBeVisible();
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
  await page.route('**/api/github/repo-tree**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        repoFullName: 'founder/site',
        defaultBranch: 'main',
        totalFiles: 2,
        truncated: false,
        entries: [
          { path: 'package.json', size: 900 },
          { path: 'app/page.tsx', size: 1200 },
        ],
      }),
    })
  );
  await page.route('**/api/github/plan-pr', (route) =>
    route.fulfill({ status: 202, contentType: 'application/json', body: JSON.stringify({ jobId: 'job_plan', status: 'QUEUED' }) })
  );
  await page.route('**/api/ai/agent-jobs/job_plan', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'job_plan', status: 'DONE', result: plan }) })
  );
  await page.route('**/api/github/open-pr', (route) =>
    route.fulfill({ status: 202, contentType: 'application/json', body: JSON.stringify({ jobId: 'job_open', status: 'QUEUED' }) })
  );
  await page.route('**/api/ai/agent-jobs/job_open', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        id: 'job_open',
        status: 'DONE',
        result: { prNumber: 7, prUrl: 'https://github.com/founder/site/pull/7', branchName: 'midas/integrate' },
      }),
    })
  );
  await page.route('**/api/github/pr-status**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        prNumber: 7,
        state: 'open',
        merged: false,
        draft: false,
        checks: [{ name: 'build', status: 'completed', conclusion: 'success', url: null }],
        summary: { total: 1, passed: 1, failed: 0, pending: 0 },
      }),
    })
  );

  await page.goto('/profile?tab=apiKeys');
  await expect(page.getByRole('heading', { name: 'GitHub 1-Click PR Auto-Integration' })).toBeVisible();
  await page.getByRole('button', { name: 'Open GitHub Integration' }).click();

  await expect(page.getByText('Repository tree', { exact: true })).toBeVisible();
  await expect(page.getByText('package.json')).toBeVisible();
  await expect(page.getByRole('button', { name: /Blog only/ })).toBeHidden();
  await page.getByRole('button', { name: 'Confirm repository' }).click();
  await expect(page.getByRole('button', { name: 'Newsletter signup' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: /Blog only/ })).toBeDisabled();
  await expect(page.getByRole('button', { name: /Blog with signup/ })).toBeDisabled();
  await expect(page.getByText(/Scout includes the newsletter signup integration/)).toBeVisible();

  await page.getByRole('button', { name: 'Review changes' }).click();
  await expect(page.getByText('Working on your repository')).toBeVisible();
  await expect(page.getByText('Edited 1 file, created 1 file')).toBeVisible({ timeout: 12_000 });
  await expect(page.getByText('+6 −2')).toBeVisible();
  await expect(page.getByText('Read only the files needed for this plan.')).toBeVisible();
  await expect(page.getByText('Repository code runs in GitHub checks, never inside MIDAS.')).toBeVisible();

  await page.getByRole('button', { name: /NewsletterForm\.tsx/ }).click();
  await expect(page.getByText('"use client";')).toBeVisible();
  await page.getByRole('button', { name: /NewsletterForm\.tsx/ }).click();
  await page.getByRole('button', { name: /Footer\.tsx/ }).click();
  await expect(page.getByText(/<footer><NewsletterForm \/><\/footer>/).last()).toBeVisible();

  await page.getByRole('button', { name: /Open full viewer & preview/ }).click();
  await page.getByRole('tab', { name: 'Signup preview' }).click();
  await expect(page.getByText('Stylized integration preview')).toBeVisible();
  await expect(page.getByText('Get the next issue')).toBeVisible();
  await page.getByRole('button', { name: 'Back to diff' }).click();
  await expect(page.getByText('Edited 1 file, created 1 file')).toBeVisible();

  await page.getByRole('button', { name: /Confirm and Push \(2 files\)/ }).click();
  await expect(page.getByText('Pull Request #7 opened cleanly', { exact: true })).toBeVisible({ timeout: 12_000 });
  await expect(page.getByText('What was deployed')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Refresh checks' })).toBeVisible();
  await expect(page.getByText('1 passed · 0 failed · 0 pending')).toBeVisible();
  await expect(page.getByText(/Rollback:/)).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByText('What was deployed')).toBeVisible();
});

const CAMPAIGN_DETAIL = {
  ...CAMPAIGN,
  role: 'OWNER',
  followUpSteps: [],
  drafts: [
    {
      id: 'draft_1',
      subject: 'Quick question',
      body: 'Hi {{firstName|there}}',
      tone: 'DIRECT',
      useCase: 'INITIAL',
      sentCount: 0,
      openCount: 0,
      openRate: 0,
      clickCount: 0,
      clickRate: 0,
      replyCount: 0,
      replyRate: 0,
    },
  ],
  leads: [
    {
      id: 'lead_1',
      name: 'Jane Doe',
      email: 'jane@acme.com',
      company: 'Acme Corp',
      status: 'SENT',
      outreachStatus: 'SENT',
    },
  ],
  emails: [],
};

const ARTIFACTS = [
  {
    id: 'art_case',
    title: 'Pitch Deck',
    slug: 'pitch-deck',
    kind: 'FILE',
    type: 'DOCUMENT',
    mimeType: 'application/pdf',
    sizeBytes: 2 * 1024 * 1024,
    scanStatus: 'CLEAN',
    attachmentMode: 'LINK',
    isOneTime: false,
    url: 'https://cdn.example.com/pitch-deck.pdf',
    smartLink: 'https://midas.pyrexxai.com/r/demo-token',
    usagePrompt: 'Send when a prospect asks for pricing',
    description: 'Series A story',
  },
  {
    id: 'art_link',
    title: 'Demo Booking',
    slug: 'demo-booking',
    kind: 'LINK',
    type: 'LINK',
    attachmentMode: 'LINK',
    isOneTime: true,
    url: 'https://cal.com/team/demo',
    smartLink: 'https://midas.pyrexxai.com/r/demo-link',
  },
];

async function mockCampaignDetail(page: Page, campaign: unknown = CAMPAIGN_DETAIL) {
  await page.route(
    (url) => url.pathname === '/api/campaigns/camp_e2e',
    (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(campaign) })
  );
  await page.route(
    (url) => url.pathname === '/api/campaigns/camp_e2e/health',
    (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ alerts: [] }) })
  );
  await page.route(
    (url) => url.pathname === '/api/campaigns/camp_e2e/senders',
    (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) })
  );
  await page.route('**/api/artifacts/usage**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        used: 2,
        limit: 10,
        remaining: 8,
        maxFileSizeMb: 50,
        maxAttachmentSizeMb: 5,
        plan: 'CHIEF',
        displayName: 'Chief (Pro)',
      }),
    })
  );
  await page.route(
    (url) => url.pathname === '/api/artifacts',
    (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(ARTIFACTS) })
  );
}

test('campaign artifacts live in Settings and keep plan usage, cold link-only rules and preview', async ({ page }) => {
  await mockBackend(page);
  await mockCampaignDetail(page);
  await seedSession(page);

  await page.goto('/campaigns/camp_e2e');
  await expect(page.getByRole('heading', { name: 'Founder Notes Launch' })).toBeVisible();
  await page.getByRole('button', { name: 'Copywriting (1)' }).click();

  await expect(page.getByRole('heading', { name: 'Artifacts & Smart Links' })).toBeVisible();
  await expect(page.getByText('Hosted pages, files, and tracked links for this campaign live in Settings.')).toBeVisible();

  await page.getByRole('link', { name: 'Manage campaign artifacts' }).click();
  await expect(page).toHaveURL(/\/profile\?tab=artifacts&campaignId=camp_e2e/);
  await expect(page.getByRole('tab', { name: 'Artifacts', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByText('Showing artifacts for this campaign only.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Artifacts & Smart Links' })).toBeVisible();
  await expect(page.getByText('2 of 10 used')).toBeVisible();
  await expect(page.getByText('Chief (Pro)').first()).toBeVisible();
  await expect(page.getByText(/8 remaining on Chief \(Pro\)/)).toBeVisible();
  await expect(page.getByText('Up to 50MB per file')).toBeVisible();
  await expect(page.getByRole('progressbar', { name: 'Artifact usage' })).toHaveAttribute('aria-valuenow', '2');
  await expect(page.getByText('Scan clean')).toBeVisible();
  await expect(page.getByText('{{artifact:pitch-deck}}')).toBeVisible();

  await page.getByRole('button', { name: 'Upload File' }).click();
  await expect(page.getByText('Cold campaign: link-only (attachments hidden)')).toBeVisible();
  await expect(page.getByLabel('Delivery mode')).toBeHidden();
  await expect(page.getByText(/Drop a file here or click to browse/)).toBeVisible();

  await page.getByRole('button', { name: 'Preview' }).first().click();
  const previewDialog = page.getByRole('dialog', { name: 'Pitch Deck' });
  await expect(previewDialog).toBeVisible();
  await expect(previewDialog.getByText('https://midas.pyrexxai.com/r/demo-token')).toBeVisible();
  await expect(previewDialog.getByText('Send when a prospect asks for pricing')).toBeVisible();
  await previewDialog.getByRole('button', { name: 'Close' }).click();

  await page.getByRole('button', { name: 'Show all artifacts' }).click();
  await expect(page).not.toHaveURL(/campaignId=/);

  await page.goto('/campaigns/camp_e2e');
  await page.getByRole('button', { name: 'Copywriting (1)' }).click();
  await page.getByRole('button', { name: 'Custom Draft' }).click();
  const drawer = page.getByRole('dialog', { name: 'Create Custom Draft' });
  await expect(drawer).toBeVisible();
  await drawer.getByRole('button', { name: 'Insert artifact' }).click();
  await expect(drawer.getByText('No artifacts in this scope yet', { exact: false })).toBeHidden();
  await drawer.getByRole('button', { name: /Pitch Deck/ }).click();
  const bodyInput = drawer.getByPlaceholder(/Write your cold email template/);
  await expect(bodyInput).toHaveValue(/{{artifact:pitch-deck}}/);
  await drawer.getByRole('button', { name: 'Preview as Sarah Chen' }).click();
  await expect(drawer.getByText('https://midas.pyrexxai.com/r/pitch-deck')).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(drawer).toBeVisible();
});

test('lead drawer shows artifact engagement activity recorded from smart links', async ({ page }) => {
  await mockBackend(page);
  await mockCampaignDetail(page);
  await page.route('**/api/leads/lead_1/activity**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify([
        {
          id: 'evt_view',
          eventType: 'ARTIFACT_VIEW',
          metadata: JSON.stringify({ artifactTitle: 'Pitch Deck', slug: 'pitch-deck', artifactEvent: 'VIEW' }),
          createdAt: '2026-12-25T12:00:00.000Z',
        },
        {
          id: 'evt_click',
          eventType: 'ARTIFACT_CLICK',
          metadata: { artifactTitle: 'Pitch Deck', slug: 'pitch-deck', artifactEvent: 'CLICK' },
          createdAt: '2026-12-25T12:01:00.000Z',
        },
      ]),
    })
  );
  await page.route('**/api/campaigns/camp_e2e/leads/lead_1/thread', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ emails: [], scheduled: [] }) })
  );
  await page.route('**/api/campaigns/camp_e2e/leads/lead_1/reply-draft', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: 'null' })
  );
  await seedSession(page);

  await page.goto('/campaigns/camp_e2e');
  await page.getByRole('button', { name: 'Leads (1)' }).click();
  await page.getByRole('button', { name: 'Inspect conversation and enrichment for Jane Doe' }).click();

  await expect(page.getByRole('heading', { name: 'Engagement Activity' })).toBeVisible();
  await expect(page.getByText('Viewed artifact — Pitch Deck')).toBeVisible();
  await expect(page.getByText('Clicked artifact — Pitch Deck')).toBeVisible();
  await expect(page.getByText('{{artifact:pitch-deck}}').last()).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Conversation Stream' })).toBeVisible();
});

test('webhook settings and developer docs render the event catalogue', async ({ page }) => {
  await mockBackend(page);
  await seedSession(page);

  await page.goto('/profile?tab=webhooks');
  await expect(page.getByRole('heading', { name: /Bi-Directional CRM/ })).toBeVisible();
  await expect(page.getByText('Lead capture started')).toBeVisible();
  await expect(page.getByText('Email delivered')).toBeVisible();

  await page.goto('/docs#webhooks');
  await expect(page.getByRole('heading', { name: /Outbound CRM Webhooks/ })).toBeVisible();
  await page.getByRole('button', { name: 'email.delivered', exact: true }).click();
  await expect(page.getByText('Webhook Event Example — email.delivered')).toBeVisible();
  await expect(page.getByText('"sequenceDeliveryId": "cm_seqdelivery_example"')).toBeVisible();
});

test('workspace Knowledge Bases show usage counts and default controls', async ({ page }) => {
  await mockBackend(page);
  await seedSession(page);
  await page.route('**/api/knowledge', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify([
        {
          id: 'kb1',
          name: 'Company Playbook',
          description: 'Core facts for drafts',
          isDefault: false,
          resources: [{ id: 'r1', title: 'Pricing', sourceType: 'TEXT', content: 'Plans start at $35.', isActive: true }],
          _count: { campaigns: 2, gongs: 1, broadcasts: 3, resources: 1 },
        },
      ]),
    })
  );

  await page.goto('/profile?tab=knowledge');
  await expect(page.getByRole('heading', { name: 'Knowledge Bases' })).toBeVisible();
  await expect(page.getByText('Used by 2 campaigns · 1 newsletter channel · 3 issues')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Make default' })).toBeVisible();
});

test('web-only essay drafts can be published from Town Crier', async ({ page }) => {
  await mockBackend(page);
  await seedSession(page);
  let published = false;

  await page.route('**/api/town-crier/analytics', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        totalSubscribers: 0,
        netGrowth30d: 0,
        churnRate: 0,
        broadcastsCount: 1,
        totalSent: 0,
        gongsCount: 0,
        embedFunnel: { impressions: 0, modalOpens: 0, completions: 0, ecrPct: 0 },
      }),
    })
  );
  await page.route('**/api/town-crier/gongs', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ gongs: [] }) })
  );
  await page.route(
    (url) => url.pathname === '/api/town-crier/broadcasts',
    (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify([
          {
            id: 'b1',
            subject: 'Why forms fail',
            body: 'Essay body',
            status: published ? 'COMPLETED' : 'DRAFT',
            deliveryMode: 'WEB_ONLY',
            isPublicArchive: true,
            gong: { id: 'g1', name: 'Weekly', slug: 'weekly' },
            publicPath: published ? '/g/acme/weekly/issues/why-forms-fail' : null,
            metrics: { sent: 0, failed: 0, pending: 0, total: 0 },
            createdAt: '2026-12-28T00:00:00.000Z',
          },
        ]),
      })
  );
  await page.route('**/api/town-crier/broadcasts/b1/publish', (route) => {
    published = true;
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ success: true, publicPath: '/g/acme/weekly/issues/why-forms-fail' }),
    });
  });

  await page.goto('/town-crier');
  await expect(page.getByRole('button', { name: 'Publish to Web' })).toBeVisible();
  await page.getByRole('button', { name: 'Publish to Web' }).click();
  await expect(page.getByRole('link', { name: /View live/ })).toBeVisible();
});

test('content studio generates, refines, consolidates and publishes a draft', async ({ page }) => {
  await mockBackend(page);
  await seedSession(page);

  const draftBody = 'A clear practical paragraph that goes into enough detail for the validation steps. '.repeat(8);
  const portfolio = {
    partial: false,
    drafts: [
      { angle: 'Candid Story & Insight', subject: 'Draft A opening', slug: 'draft-a', excerpt: 'First angle excerpt', seoDescription: 'A', body: draftBody },
      { angle: 'Tactical Breakdown', subject: 'Draft B checklist', slug: 'draft-b', excerpt: 'Second angle excerpt', seoDescription: 'B', body: draftBody },
      { angle: 'Contrarian Essay', subject: 'Draft C argument', slug: 'draft-c', excerpt: 'Third angle excerpt', seoDescription: 'C', body: draftBody },
      { angle: 'Alternate Opening', subject: 'Alt opening', slug: 'alt', excerpt: 'Alt excerpt', seoDescription: 'Alt', body: 'Alt opening body.' },
      { angle: 'Condensed Cut', subject: 'Condensed', slug: 'cond', excerpt: 'Cond excerpt', seoDescription: 'Cond', body: 'Condensed body.' },
    ],
  };
  await page.route('**/api/content/portfolio', (route) =>
    route.fulfill({ status: 202, contentType: 'application/json', body: JSON.stringify({ jobId: 'job_content_1', status: 'QUEUED' }) })
  );
  await page.route('**/api/ai/agent-jobs/job_content_1', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'job_content_1', status: 'DONE', result: portfolio }) })
  );
  await page.route('**/api/content/refine', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ subject: 'Draft A refined', body: draftBody }),
    })
  );
  const consolidatedResult = {
    draft: {
      subject: 'Merged publish-ready guide',
      slug: 'merged-publish-ready-guide',
      excerpt: 'Merged excerpt',
      seoDescription: 'Merged SEO summary',
      body: 'Merged body with a claim: Studies show 83% of buyers agree. '.repeat(8),
    },
    claimsToVerify: ['Studies show 83% of buyers agree.'],
    readiness: {
      score: 67,
      checks: [
        { id: 'answer-first', label: 'Answer first', status: 'warn', detail: 'Open with a one- or two-sentence answer.' },
        { id: 'table', label: 'Table or checklist', status: 'pass', detail: 'Includes a scannable table.' },
      ],
    },
  };
  await page.route('**/api/content/consolidate', (route) =>
    route.fulfill({ status: 202, contentType: 'application/json', body: JSON.stringify({ jobId: 'job_content_2', status: 'QUEUED' }) })
  );
  await page.route('**/api/ai/agent-jobs/job_content_2', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'job_content_2', status: 'DONE', result: consolidatedResult }) })
  );
  let savedPayload: any = null;
  await page.route(
    (url) => url.pathname === '/api/town-crier/broadcasts',
    (route) => {
      if (route.request().method() === 'POST') {
        savedPayload = route.request().postDataJSON();
        return route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify({ id: 'b_studio', subject: savedPayload.subject, status: 'DRAFT', deliveryMode: 'WEB_ONLY' }),
        });
      }
      return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
    }
  );
  await page.route('**/api/town-crier/broadcasts/b_studio/publish', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ success: true, publicPath: '/g/acme/weekly/issues/merged-publish-ready-guide' }),
    })
  );

  await page.goto('/studio');
  await expect(page.getByRole('heading', { name: 'Content Studio' })).toBeVisible();

  await page.getByLabel('Topic').fill('Cold email deliverability in 2027');
  await page.getByLabel('Audience').fill('B2B SaaS founders');
  await page.getByRole('button', { name: /Generate draft portfolio/ }).click();

  await expect(page.getByRole('heading', { name: 'Draft portfolio' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Keep · Alternate Opening/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Keep · Condensed Cut/ })).toBeVisible();

  await page.getByRole('button', { name: /Keep · Candid Story & Insight/ }).click();
  await page.getByRole('button', { name: /Keep · Tactical Breakdown/ }).click();

  await page.getByRole('button', { name: 'Refine' }).first().click();
  await page.getByRole('button', { name: 'Sharpen hook' }).click();
  await expect(page.getByRole('heading', { name: 'Draft A refined' })).toBeVisible();

  await page.getByRole('button', { name: /Consolidate 2 kept draft/ }).click();
  await expect(page.getByRole('heading', { name: 'Publish-ready draft' })).toBeVisible();
  await expect(page.getByText('Publish readiness')).toBeVisible();
  await expect(page.getByText('67%')).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: 'Studies show 83% of buyers agree.' })).toBeVisible();

  await page.getByRole('button', { name: 'Publish to Blog' }).click();
  await expect(page.getByRole('link', { name: /View live/ })).toBeVisible();
  expect(savedPayload).toMatchObject({ deliveryMode: 'WEB_ONLY', subject: 'Merged publish-ready guide' });

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('heading', { name: 'Publish-ready draft' })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});


test('transactional email settings connect Brevo, preview templates, retry logs and manage groups', async ({ page }) => {
  await mockBackend(page);
  let createdGroup: any = null;
  let projectAttachments = false;
  const templates = [
    {
      id: 'tpl_shopping',
      slug: 'shopping-request',
      name: 'Shopping request',
      category: 'operational',
      subject: '{{#if urgent}}[Urgent] {{/if}}Shopping request: {{item}}',
      htmlBody: '<h2>Shopping request</h2><p>{{item}} ({{quantity}} {{unit}})</p>',
      textBody: null,
      layout: 'card',
      fromName: null,
      replyTo: null,
      variables: [
        { key: 'urgent', type: 'boolean', required: false, sample: true },
        { key: 'item', type: 'string', required: true, sample: 'Olive oil' },
        { key: 'quantity', type: 'number', required: true, sample: 6 },
        { key: 'unit', type: 'string', required: true, sample: 'bottles' },
      ],
      version: 2,
      isActive: true,
    },
    {
      id: 'tpl_order',
      slug: 'order-alert',
      name: 'Order alert',
      category: 'operational',
      subject: 'Order alert: {{orderCode}}',
      htmlBody: '<h2>Order {{orderCode}}</h2>',
      textBody: null,
      layout: 'card',
      fromName: null,
      replyTo: null,
      variables: [{ key: 'orderCode', type: 'string', required: true, sample: 'JB-1042' }],
      version: 1,
      isActive: true,
    },
  ];
  const logs = [
    {
      id: 'txm_failed',
      status: 'failed',
      category: 'operational',
      templateSlug: 'order-alert',
      to: ['kitchen@example.test'],
      cc: [],
      bcc: [],
      subject: 'Order alert: JB-1042',
      provider: 'brevo',
      providerMessageId: null,
      idempotencyKey: null,
      correlationId: 'order-1042',
      attempts: 3,
      lastError: 'Brevo upstream unavailable',
      lastErrorCode: 'provider_error',
      metadata: { orderCode: 'JB-1042' },
      createdAt: '2026-12-30T12:00:00.000Z',
      sentAt: null,
      deliveredAt: null,
      failedAt: '2026-12-30T12:00:02.000Z',
      updatedAt: '2026-12-30T12:00:02.000Z',
    },
    {
      id: 'txm_sent',
      status: 'sent',
      category: 'transactional',
      templateSlug: 'fine-notice',
      to: ['sam@example.test'],
      cc: [],
      bcc: [],
      subject: 'Fine notice: $25 — Late shift',
      provider: 'brevo',
      providerMessageId: 'brevo-msg-1',
      idempotencyKey: 'fine-1',
      correlationId: null,
      attempts: 1,
      lastError: null,
      lastErrorCode: null,
      metadata: null,
      createdAt: '2026-12-30T11:00:00.000Z',
      sentAt: '2026-12-30T11:00:01.000Z',
      deliveredAt: null,
      failedAt: null,
      updatedAt: '2026-12-30T11:00:01.000Z',
    },
  ];
  await page.route('**/api/transactional/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const pathname = url.pathname;
    const method = request.method();
    const json = (body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (pathname === '/api/transactional/usage' && method === 'GET') {
      return json({ emailsSentThisMonth: 2, monthlyEmailLimit: 1000, plan: 'SCOUT', byCategory: { transactional: 1, operational: 1 } });
    }
    if (pathname === '/api/transactional/esp/brevo' && method === 'GET') {
      return json({ connected: true, domainName: 'mail.jaysbistro.test', senderEmail: 'alerts@mail.jaysbistro.test', verified: true, webhookConfigured: true, webhookUrl: 'https://midas.example.test/api/transactional/webhooks/brevo?token=tok_1234567890' });
    }
    if (pathname === '/api/transactional/templates' && method === 'GET') {
      return json({ project: { slug: 'default', name: 'Default project' }, templates });
    }
    if (pathname === '/api/transactional/templates/shopping-request/preview' && method === 'POST') {
      return json({ subject: '[Urgent] Shopping request: Olive oil', html: '<p>Olive oil (6 bottles)</p>', text: 'Olive oil (6 bottles)', warnings: [] });
    }
    if (pathname === '/api/transactional/templates/shopping-request/send-test' && method === 'POST') {
      return json({ id: 'txm_test', status: 'sent', results: [] }, 201);
    }
    if (pathname === '/api/transactional/logs' && method === 'GET') {
      return json({ messages: logs, summary: { sent: 1, failed: 1 }, nextCursor: null });
    }
    if (pathname === '/api/transactional/logs/txm_failed' && method === 'GET') {
      return json({ ...logs[0], htmlPreview: '<p>Order alert</p>', textPreview: 'Order alert' });
    }
    if (pathname === '/api/transactional/logs/txm_failed/retry' && method === 'POST') {
      logs[0].status = 'sent';
      return json({ id: 'txm_failed', status: 'sent', results: [{ id: 'txm_failed', status: 'sent' }] });
    }
    if (pathname === '/api/transactional/groups' && method === 'GET') {
      return json({ groups: [{ id: 'grp_1', slug: 'managers', name: 'Managers', emails: ['jay@example.test'], active: true }] });
    }
    if (pathname === '/api/transactional/groups' && method === 'POST') {
      createdGroup = request.postDataJSON();
      return json({ id: 'grp_2', ...createdGroup, active: true }, 201);
    }
    if (pathname === '/api/transactional/projects' && method === 'GET') {
      return json({
        workspace: { id: 'ws_1', name: 'Workspace' },
        projects: [{ id: 'proj_default', slug: 'default', name: 'Default project', defaultFromEmail: 'alerts@mail.jaysbistro.test', attachmentsEnabled: projectAttachments }],
      });
    }
    if (pathname === '/api/transactional/projects/default' && method === 'PATCH') {
      projectAttachments = Boolean(request.postDataJSON()?.attachmentsEnabled);
      return json({ id: 'proj_default', slug: 'default', name: 'Default project', attachmentsEnabled: projectAttachments });
    }
    if (pathname === '/api/transactional/members' && method === 'GET') {
      return json({
        workspace: { id: 'ws_1', name: 'Workspace' },
        members: [{ id: 'owner', userId: 'u_1', email: 'owner@example.test', role: 'OWNER', isOwner: true, createdAt: '2026-12-30T00:00:00.000Z' }],
      });
    }
    if (pathname === '/api/transactional/audit-logs' && method === 'GET') {
      return json({ logs: [{ id: 'aud_1', actorId: 'u_1', action: 'brevo.connected', targetType: 'domain', targetId: 'mail.jaysbistro.test', metadata: null, createdAt: '2026-12-30T12:00:00.000Z' }] });
    }
    return json({});
  });
  await seedSession(page);

  await page.goto('/profile?tab=transactional');
  await expect(page.getByRole('heading', { name: 'Transactional & Operational Email' })).toBeVisible();
  await expect(page.getByText('Brevo verified')).toBeVisible();
  await expect(page.getByText('Brevo webhook URL:')).toBeVisible();

  await expect(page.getByRole('heading', { name: 'Templates' })).toBeVisible();
  await expect(page.getByRole('button', { name: /shopping-request/ })).toBeVisible();
  await page.getByRole('button', { name: /shopping-request/ }).click();
  await expect(page.getByPlaceholder('Order alert: {{orderCode}}')).toHaveValue('{{#if urgent}}[Urgent] {{/if}}Shopping request: {{item}}');
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  await expect(page.getByText('[Urgent] Shopping request: Olive oil')).toBeVisible();
  await page.getByRole('button', { name: 'Send test to me' }).click();
  await expect(page.getByText(/Test send status: sent/)).toBeVisible();

  await expect(page.getByRole('heading', { name: 'Delivery Logs' })).toBeVisible();
  await expect(page.getByText('kitchen@example.test')).toBeVisible();
  await expect(page.getByText('sent: 1')).toBeVisible();
  await page.getByRole('row').filter({ hasText: 'kitchen@example.test' }).click();
  await expect(page.getByText('Brevo upstream unavailable')).toBeVisible();
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(page.getByText(/Retry status: sent/)).toBeVisible();

  await page.locator('input[placeholder="managers"]').fill('kitchen');
  await page.locator('input[placeholder="Managers"]').fill('Kitchen');
  await page.getByPlaceholder('ops@example.com, jay@example.com').fill('chef@example.test, expo@example.test');
  await page.getByRole('button', { name: 'Save group' }).click();
  await expect(page.getByText(/Recipient group saved/)).toBeVisible();
  expect(createdGroup).toMatchObject({ slug: 'kitchen', name: 'Kitchen', emails: ['chef@example.test', 'expo@example.test'] });

  await expect(page.getByRole('heading', { name: 'Projects & Attachments' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Disabled — enable' })).toBeVisible();
  await page.getByRole('button', { name: 'Disabled — enable' }).click();
  await expect(page.getByText('Attachments enabled for default')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Enabled — disable' })).toBeVisible();

  await expect(page.getByRole('heading', { name: 'Team & Audit' })).toBeVisible();
  await expect(page.getByText('owner@example.test')).toBeVisible();
  await expect(page.getByText('brevo.connected')).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});

test('GitHub connect modal prefers the GitHub App, opens access in a popup and refreshes on return', async ({ page }) => {
  await mockBackend(page);
  let connected = false;
  await page.addInitScript(() => {
    (window as any).__openedGitHub = [];
    window.open = ((url: string) => {
      (window as any).__openedGitHub.push(String(url));
      return { closed: false } as any;
    }) as any;
  });
  await page.route('**/api/github/status**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(
        connected
          ? {
              connected: true,
              authType: 'APP_INSTALLATION',
              githubAppConfigured: true,
              installUrl: 'https://github.com/apps/midas-test/installations/new',
              manageAccessUrl: 'https://github.com/settings/installations/555',
              tokenStatus: 'valid',
              allowedIntegrationPresets: ['newsletter_modal'],
              connection: { accountLogin: 'founder', selectedRepo: 'founder/site' },
            }
          : {
              connected: false,
              authType: null,
              githubAppConfigured: true,
              installUrl: 'https://github.com/apps/midas-test/installations/new',
              allowedIntegrationPresets: ['newsletter_modal'],
            }
      ),
    })
  );
  await page.route('**/api/github/jobs**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ jobs: [] }) })
  );
  await page.route('**/api/github/repos**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify([{ fullName: 'founder/site', private: false, defaultBranch: 'main' }]),
    })
  );
  await page.route('**/api/github/repo-tree**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ repoFullName: 'founder/site', defaultBranch: 'main', totalFiles: 1, truncated: false, entries: [{ path: 'package.json', size: 10 }] }),
    })
  );
  await seedSession(page);
  await page.goto('/profile?tab=apiKeys');
  await page.getByRole('button', { name: 'Connect GitHub & Open Integration' }).click();

  await expect(page.getByText('Choose how MIDAS accesses your repositories.')).toBeVisible();
  const appBeforePat = await page.evaluate(() => {
    const text = document.querySelector('[role="dialog"]')?.textContent || '';
    return text.indexOf('GitHub App') >= 0 && text.indexOf('GitHub App') < text.indexOf('Personal access token');
  });
  expect(appBeforePat).toBe(true);

  const selectAccess = page.getByRole('button', { name: 'Select access' });
  await expect(selectAccess.locator('svg')).toBeVisible();
  await selectAccess.click();
  expect(await page.evaluate(() => (window as any).__openedGitHub[0])).toBe('https://github.com/apps/midas-test/installations/new');

  connected = true;
  await page.evaluate(() => window.postMessage({ type: 'midas:github-connected' }, window.location.origin));
  await expect(page.locator('#gh-repo')).toContainText('founder/site');

  const changeAccess = page.getByRole('button', { name: 'Change access' });
  await expect(changeAccess.locator('svg')).toBeVisible();
  await changeAccess.click();
  expect(await page.evaluate(() => (window as any).__openedGitHub[1])).toBe('https://github.com/settings/installations/555');
});

test('GitHub App install redirect links the installation and opens the integration modal', async ({ page }) => {
  await mockBackend(page);
  let linked: any = null;
  await page.route('**/api/github/connect-installation', (route) => {
    linked = route.request().postDataJSON();
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ connected: true, authType: 'APP_INSTALLATION', accountLogin: 'founder', selectedRepo: 'founder/site' }),
    });
  });
  await page.route('**/api/github/status**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        connected: true,
        authType: 'APP_INSTALLATION',
        tokenStatus: 'valid',
        allowedIntegrationPresets: ['newsletter_modal'],
        connection: { accountLogin: 'founder', selectedRepo: 'founder/site' },
      }),
    })
  );
  await page.route('**/api/github/jobs**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ jobs: [] }) })
  );
  await page.route('**/api/github/repos**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify([{ fullName: 'founder/site', private: false, defaultBranch: 'main' }]),
    })
  );
  await page.route('**/api/github/repo-tree**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ repoFullName: 'founder/site', defaultBranch: 'main', totalFiles: 1, truncated: false, entries: [{ path: 'package.json', size: 10 }] }),
    })
  );
  await seedSession(page);
  await page.goto('/profile?tab=apiKeys&installation_id=24680');

  await expect.poll(() => linked).toEqual({ installationId: '24680' });
  await expect(page).not.toHaveURL(/installation_id/);
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.locator('#gh-repo')).toContainText('founder/site');
});
