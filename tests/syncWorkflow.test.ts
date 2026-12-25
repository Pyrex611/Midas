import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';

const workflowPath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../.github/workflows/sync-pyrexxai-repos.yml'
);

describe('sync-pyrexxai-standalone-repos workflow', () => {
  const workflow = fs.readFileSync(workflowPath, 'utf8');

  it('does not persist GITHUB_TOKEN credentials during checkout', () => {
    expect(workflow).toMatch(/uses:\s+actions\/checkout@v6[\s\S]*?persist-credentials:\s+false/);
  });

  it('verifies push permission for every mirror before rewriting branches', () => {
    expect(workflow).toContain('for repo in midas-client midas-python midas-mcp');
    expect(workflow).toContain('.permissions.push == true');
  });

  it('sends the sync token as an auth header instead of embedding it in remote URLs', () => {
    expect(workflow).toContain('http.https://github.com/.extraheader');
    expect(workflow).not.toContain('x-access-token:${SYNC_TOKEN}@github.com');
  });

  it('keeps all three mirror targets configured', () => {
    expect(workflow).toContain('https://github.com/Pyrexx-AI/midas-client.git');
    expect(workflow).toContain('https://github.com/Pyrexx-AI/midas-python.git');
    expect(workflow).toContain('https://github.com/Pyrexx-AI/midas-mcp.git');
  });
});
