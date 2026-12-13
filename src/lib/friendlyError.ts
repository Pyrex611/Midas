// Turns raw provider, network and parser errors into messages a user can act on.
export function friendlyError(raw: string, status?: number): string {
  const m = String(raw || '');
  if (/aborted due to timeout|timed out|timeout|ETIMEDOUT|ECONNABORTED/i.test(m) || status === 503 || status === 504)
    return 'This is taking longer than expected. Your work was not lost. Please check the page in a minute, or try again.';
  if (/Unexpected token|in JSON at position|Expected property name|JSON\.parse|is not valid JSON/i.test(m))
    return 'The AI sent back an unreadable reply. Please try again.';
  if (/Network Error|Failed to fetch|fetch failed|ENOTFOUND|ECONNRESET/i.test(m))
    return 'We could not reach the server. Check your connection and try again.';
  if (status === 429 || /rate limit|too many requests/i.test(m))
    return 'Too many requests right now. Please wait a moment and try again.';
  if (status === 402 || /insufficient credit|quota/i.test(m))
    return 'You have used all available AI credits for this period.';
  if (status && status >= 500) return 'Something went wrong on our side. Please try again.';
  return m;
}
