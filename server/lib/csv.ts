/**
 * Neutralizes Excel / Google Sheets CSV formula injection (DDE/CSV injection)
 * while safely escaping embedded quotes for RFC-4180 CSV serialization.
 */
export function sanitizeCsvCell(raw: unknown): string {
  const str = raw === null || raw === undefined ? '' : String(raw);
  const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${neutralized.replace(/"/g, '""')}"`;
}