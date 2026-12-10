// Puts greeting, body and sign-off into separate paragraphs so emails read like human mail.
export function normalizeEmailBody(body: string): string {
  let t = String(body || '').replace(/\r\n/g, '\n').trim();
  // "Hey Pyrexx, message..." on one line -> greeting on its own line
  t = t.replace(/^((?:hi|hey|hello|dear|good (?:morning|afternoon|evening))\b[^,\n]{0,60}?,)[ \t]+(?=\S)/i, '$1\n\n');
  // single newline after the greeting becomes a paragraph break
  t = t.replace(/^((?:hi|hey|hello|dear|good (?:morning|afternoon|evening))\b[^\n]{0,70}?,)\n(?!\n)/i, '$1\n\n');
  // sign-off variable or "Best,/Thanks," block gets its own paragraph
  t = t.replace(/([^\n])\n?[ \t]*(\{\{senderName\}\})\s*$/i, '$1\n\n$2');
  t = t.replace(/([.!?])[ \t]+((?:best|thanks|regards|cheers|kind regards|warm regards),?)\s*\n?\s*(\{\{senderName\}\}|[A-Z][\w .'-]{0,40})\s*$/i, '$1\n\n$2\n$3');
  return t.replace(/\n{3,}/g, '\n\n');
}
