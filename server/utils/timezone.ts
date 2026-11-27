const TLD_TIMEZONE_MAP: Record<string, string> = {
  uk: 'Europe/London',
  gb: 'Europe/London',
  ie: 'Europe/Dublin',
  de: 'Europe/Berlin',
  at: 'Europe/Vienna',
  ch: 'Europe/Zurich',
  fr: 'Europe/Paris',
  nl: 'Europe/Amsterdam',
  be: 'Europe/Brussels',
  es: 'Europe/Madrid',
  it: 'Europe/Rome',
  pt: 'Europe/Lisbon',
  se: 'Europe/Stockholm',
  no: 'Europe/Oslo',
  dk: 'Europe/Copenhagen',
  fi: 'Europe/Helsinki',
  pl: 'Europe/Warsaw',
  ng: 'Africa/Lagos',
  za: 'Africa/Johannesburg',
  ke: 'Africa/Nairobi',
  gh: 'Africa/Accra',
  ae: 'Asia/Dubai',
  sa: 'Asia/Riyadh',
  il: 'Asia/Jerusalem',
  in: 'Asia/Kolkata',
  sg: 'Asia/Singapore',
  hk: 'Asia/Hong_Kong',
  jp: 'Asia/Tokyo',
  kr: 'Asia/Seoul',
  au: 'Australia/Sydney',
  nz: 'Pacific/Auckland',
  ca: 'America/Toronto',
  br: 'America/Sao_Paulo',
  mx: 'America/Mexico_City',
  ar: 'America/Argentina/Buenos_Aires',
};

const COUNTRY_TIMEZONE_MAP: Record<string, string> = {
  US: 'America/New_York',
  USA: 'America/New_York',
  CA: 'America/Toronto',
  GB: 'Europe/London',
  UK: 'Europe/London',
  DE: 'Europe/Berlin',
  FR: 'Europe/Paris',
  NL: 'Europe/Amsterdam',
  ES: 'Europe/Madrid',
  IT: 'Europe/Rome',
  NG: 'Africa/Lagos',
  ZA: 'Africa/Johannesburg',
  KE: 'Africa/Nairobi',
  AE: 'Asia/Dubai',
  IN: 'Asia/Kolkata',
  SG: 'Asia/Singapore',
  JP: 'Asia/Tokyo',
  AU: 'Australia/Sydney',
  NZ: 'Pacific/Auckland',
  BR: 'America/Sao_Paulo',
  MX: 'America/Mexico_City',
};

export function inferTimezoneFromEmailOrMeta(email?: string | null, enrichedData?: any): string | null {
  if (enrichedData && typeof enrichedData === 'object') {
    if (typeof enrichedData.timezone === 'string' && enrichedData.timezone.includes('/')) {
      return enrichedData.timezone;
    }
    const rawCountry = String(enrichedData.country || '').trim().toUpperCase();
    if (rawCountry && COUNTRY_TIMEZONE_MAP[rawCountry]) {
      return COUNTRY_TIMEZONE_MAP[rawCountry];
    }
  }

  if (email && email.includes('@')) {
    const domain = email.split('@')[1]?.toLowerCase().trim() || '';
    const tld = domain.split('.').pop() || '';
    if (TLD_TIMEZONE_MAP[tld]) {
      return TLD_TIMEZONE_MAP[tld];
    }
  }

  return null;
}

export function getNextActiveTime(now: Date, startHour: number, endHour: number, timezone: string = 'UTC'): Date {
  const targetTimeStr = now.toLocaleString('en-US', { timeZone: timezone, hour12: false, hour: '2-digit' });
  const currentTargetHour = parseInt(targetTimeStr, 10);

  if (currentTargetHour >= startHour && currentTargetHour < endHour) {
    return now;
  }

  const next = new Date(now);
  let safetyCounter = 0;
  while (safetyCounter < 24) {
    next.setUTCHours(next.getUTCHours() + 1);
    const hourCheck = parseInt(
      next.toLocaleString('en-US', { timeZone: timezone, hour12: false, hour: '2-digit' }),
      10
    );
    if (hourCheck === startHour) break;
    safetyCounter++;
  }

  next.setUTCMinutes(0, 0, 0);
  return next;
}