// Compact line diff for the integration review viewer. Bounded to keep serverless CPU modest.
export function buildLineDiff(before: string, after: string, maxLines = 1200): string {
  const oldLines = String(before || '').replace(/\r\n/g, '\n').split('\n');
  const newLines = String(after || '').replace(/\r\n/g, '\n').split('\n');
  const oldTrim = oldLines.slice(0, maxLines);
  const newTrim = newLines.slice(0, maxLines);
  const n = oldTrim.length;
  const m = newTrim.length;
  if (n * m > 300_000) {
    return `--- ${oldTrim.length} lines\n${oldTrim.map((l) => `-${l}`).join('\n')}\n+++ ${newTrim.length} lines\n${newTrim.map((l) => `+${l}`).join('\n')}`;
  }

  let prefix = 0;
  while (prefix < n && prefix < m && oldTrim[prefix] === newTrim[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && oldTrim[n - 1 - suffix] === newTrim[m - 1 - suffix]) suffix++;

  const a = oldTrim.slice(prefix, n - suffix);
  const b = newTrim.slice(prefix, m - suffix);
  const rows = a.length;
  const cols = b.length;
  const dp: number[][] = Array.from({ length: rows + 1 }, () => new Array<number>(cols + 1).fill(0));
  for (let i = rows - 1; i >= 0; i--) {
    for (let j = cols - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }

  const out: string[] = [];
  for (let i = 0; i < prefix; i++) out.push(` ${oldTrim[i]}`);
  let i = 0;
  let j = 0;
  while (i < rows && j < cols) {
    if (a[i] === b[j]) {
      out.push(` ${a[i]}`);
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      out.push(`-${a[i]}`);
      i++;
    } else {
      out.push(`+${b[j]}`);
      j++;
    }
  }
  while (i < rows) out.push(`-${a[i++]}`);
  while (j < cols) out.push(`+${b[j++]}`);
  for (let k = n - suffix; k < n; k++) out.push(` ${oldTrim[k]}`);
  if (oldLines.length > maxLines) out.push(`... diff truncated after ${maxLines} lines`);
  return out.join('\n');
}
