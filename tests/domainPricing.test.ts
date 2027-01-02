import { describe, it, expect } from 'vitest';
import { DEFAULT_DOMAIN_MARKUP, domainOrderPricing, formatUsd, platformFeeFor } from '../src/lib/domainPricing';

describe('domain purchase pricing markup (USD)', () => {
  it('applies 15% with $2 minimum and $50 maximum per order', () => {
    expect(DEFAULT_DOMAIN_MARKUP).toEqual({ percent: 15, minUsd: 2, maxUsd: 50 });
    expect(platformFeeFor(11.9)).toBe(2); // 15% = 1.785 -> min $2
    expect(platformFeeFor(20)).toBe(3);
    expect(platformFeeFor(100)).toBe(15);
    expect(platformFeeFor(1000)).toBe(50); // capped
    expect(platformFeeFor(0)).toBe(0);
  });

  it('computes multi-year totals with one fee on the base total and formats USD', () => {
    expect(domainOrderPricing(11.9, 1)).toEqual({ currency: 'USD', pricePerYear: 11.9, years: 1, baseTotal: 11.9, platformFee: 2, totalPrice: 13.9 });
    expect(domainOrderPricing(11.9, 2)).toEqual({ currency: 'USD', pricePerYear: 11.9, years: 2, baseTotal: 23.8, platformFee: 3.57, totalPrice: 27.37 });
    expect(domainOrderPricing(11.9, 1, { percent: 0, minUsd: 2, maxUsd: 50 }).platformFee).toBe(0);
    expect(formatUsd(13.9)).toBe('$13.90');
    expect(formatUsd(null)).toBe('—');
  });
});
