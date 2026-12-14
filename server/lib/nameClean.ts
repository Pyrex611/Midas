// Cleans person names from imported data (government registries, CSV exports) so greetings read like a human wrote them.
const CREDENTIALS = /,?\s+\b(?:M\.?D\.?|D\.?O\.?|D\.?D\.?S\.?|D\.?M\.?D\.?|D\.?P\.?M\.?|D\.?C\.?|PH\.?D\.?|PSY\.?D\.?|N\.?P\.?|P\.?A\.?(?:-C)?|R\.?N\.?|A\.?P\.?R\.?N\.?|F\.?N\.?P\.?|C\.?R\.?N\.?A\.?|L\.?C\.?S\.?W\.?|L\.?P\.?C\.?|L\.?M\.?F\.?T\.?|O\.?D\.?|D\.?V\.?M\.?|J\.?R\.?|S\.?R\.?|I{2,3}|IV)\b\.?$/i;
const TITLES = /^(?:dr|mr|mrs|ms|miss|prof)\.?$/i;

function titleCaseWord(w: string): string {
  const lower = w.toLowerCase();
  if (/^mc[a-z]/.test(lower)) return 'Mc' + lower.charAt(2).toUpperCase() + lower.slice(3);
  if (/^o'[a-z]/.test(lower)) return "O'" + lower.charAt(2).toUpperCase() + lower.slice(3);
  return lower.replace(/(^|[-'])([a-z])/g, (_m, sep, ch) => sep + ch.toUpperCase());
}

/** Title-cases ALL CAPS (or all lower) names and strips trailing credentials. Mixed-case input is left alone. */
export function cleanPersonName(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let name = String(raw).replace(/\s+/g, ' ').trim();
  for (let i = 0; i < 3 && CREDENTIALS.test(name); i++) name = name.replace(CREDENTIALS, '').trim();
  name = name.replace(/[,;]+$/, '').trim();
  if (!name) return null;
  const letters = name.replace(/[^A-Za-z]/g, '');
  const upper = letters.replace(/[^A-Z]/g, '').length;
  const lower = letters.replace(/[^a-z]/g, '').length;
  if (letters.length > 1 && (lower === 0 || upper === 0)) name = name.split(' ').map(titleCaseWord).join(' ');
  return name;
}

/** First name for a greeting, skipping titles such as "Dr.". Returns null when nothing usable remains. */
export function greetingFirstName(fullName: string | null | undefined): string | null {
  const cleaned = cleanPersonName(fullName);
  if (!cleaned) return null;
  const parts = cleaned.split(' ').filter((p) => !TITLES.test(p));
  return parts[0] && parts[0].replace(/\./g, '').length > 1 ? parts[0] : null;
}
