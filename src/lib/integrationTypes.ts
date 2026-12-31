export type IntegrationPreset = 'newsletter_modal' | 'blog' | 'blog_with_newsletter' | 'custom';

export type IntegrationFileOperation = 'create' | 'update';

export interface IntegrationPlanFile {
  path: string;
  description: string;
  code: string;
  operation?: IntegrationFileOperation;
  baseSha?: string | null;
  diff?: string;
}

export interface IntegrationValidationCheck {
  id: string;
  label: string;
  status: 'pass' | 'warn' | 'fail';
  detail: string;
}

export interface RepoContextSummary {
  framework: string;
  packageManager: string;
  testRunner: string | null;
  existingIntegrationPaths: string[];
  existingImplementation: Array<{ path: string; kind: string; matches: string[] }>;
  relevantFiles: Array<{ path: string; sha: string; kind: string; matches: string[]; truncated: boolean }>;
  updateEligiblePaths: string[];
  envExampleKeys: string[];
  totalPaths: number;
  treeTruncated: boolean;
}

export interface IntegrationPlan {
  framework: string;
  baseBranch: string;
  preset?: IntegrationPreset;
  files: IntegrationPlanFile[];
  prTitle: string;
  prBody: string;
  repoContext?: RepoContextSummary;
  validation?: { checks: IntegrationValidationCheck[] };
  planToken?: string;
}

export const INTEGRATION_PRESET_LABELS: Record<IntegrationPreset, string> = {
  newsletter_modal: 'Newsletter signup',
  blog: 'Blog (publish from MIDAS)',
  blog_with_newsletter: 'Blog + newsletter',
  custom: 'Custom integration',
};

/** Likely requests shown until integration usage data lets us tailor presets. */
export const INTEGRATION_GOAL_IDEAS: string[] = [
  'Add a blog that publishes articles from my MIDAS archive',
  'Add a newsletter signup form to my site header and footer',
  'Add event tracking for signups, clicks and replies',
  'Add a pricing page with a plan comparison table',
  'Add a waitlist form that stores emails in MIDAS',
  'Add a docs page with my API reference and FAQ',
];
