import { describe, expect, it } from 'vitest';
import { buildUpiPayUri, isValidUtr } from './upiPayments';

describe('UPI transfer details', () => {
  it('creates a payment link for the recipient and exact amount', () => {
    const url = new URL(buildUpiPayUri({
      recipientUpiId: 'room@bank',
      recipientName: 'Room Admin',
      amount: 500,
      note: 'Term contribution',
    }));

    expect(url.protocol).toBe('upi:');
    expect(url.searchParams.get('pa')).toBe('room@bank');
    expect(url.searchParams.get('pn')).toBe('Room Admin');
    expect(url.searchParams.get('am')).toBe('500');
    expect(url.searchParams.get('cu')).toBe('INR');
  });

  it('accepts exactly twelve numeric UTR digits', () => {
    expect(isValidUtr('123456789012')).toBe(true);
    expect(isValidUtr('12345678901')).toBe(false);
    expect(isValidUtr('12345678901X')).toBe(false);
    expect(isValidUtr('1234567890123')).toBe(false);
  });
});