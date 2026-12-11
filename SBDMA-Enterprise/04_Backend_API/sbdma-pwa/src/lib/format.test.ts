import { describe, expect, it } from 'vitest';
import { formatDate, formatNumber, formatQuantity } from './format';

describe('format helpers (Arabic locale, Latin digits)', () => {
  it('formats plain numbers without grouping surprises', () => {
    expect(formatNumber(42)).toBe('42');
    expect(formatNumber(0)).toBe('0');
  });

  it('groups thousands', () => {
    const out = formatNumber(1234567);
    expect(out).not.toBe('1234567');
    expect(out.replace(/[^\d]/g, '')).toBe('1234567');
  });

  it('trims quantity trailing zeros', () => {
    expect(formatQuantity('10.500')).toBe('10.5');
    expect(formatQuantity('200')).toBe('200');
  });

  it('handles empty and invalid values', () => {
    expect(formatNumber(null)).toBe('—');
    expect(formatQuantity('')).toBe('—');
    expect(formatDate('not-a-date')).toBe('not-a-date');
    expect(formatDate(null)).toBe('—');
  });
});
