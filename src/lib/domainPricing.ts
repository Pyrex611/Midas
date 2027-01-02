export interface DomainMarkup {
  percent: number;
  minUsd: number;
  maxUsd: number;
}

export const DEFAULT_DOMAIN_MARKUP: DomainMarkup = { percent: 15, minUsd: 2, maxUsd: 50 };
export const DOMAIN_CURRENCY = 'USD';

export function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/** One platform fee per order on the base total (USD), matching server domainPlatformFee(). */
export function platformFeeFor(baseTotal: number, markup: DomainMarkup = DEFAULT_DOMAIN_MARKUP): number {
  if (!Number.isFinite(baseTotal) || baseTotal <= 0) return 0;
  if (markup.percent === 0) return 0;
  const raw = (baseTotal * markup.percent) / 100;
  return round2(Math.min(markup.maxUsd, Math.max(markup.minUsd, raw)));
}

export function domainOrderPricing(pricePerYear: number, years: number, markup: DomainMarkup = DEFAULT_DOMAIN_MARKUP) {
  const safeYears = Math.max(1, Math.floor(Number(years) || 1));
  const baseTotal = round2(pricePerYear * safeYears);
  const platformFee = platformFeeFor(baseTotal, markup);
  return {
    currency: DOMAIN_CURRENCY,
    pricePerYear: round2(pricePerYear),
    years: safeYears,
    baseTotal,
    platformFee,
    totalPrice: round2(baseTotal + platformFee),
  };
}

export function formatUsd(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || !Number.isFinite(Number(amount))) return '—';
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: DOMAIN_CURRENCY }).format(Number(amount));
}
