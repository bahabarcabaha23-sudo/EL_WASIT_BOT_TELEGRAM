import { describe, expect, it } from 'vitest';
import {
  detectOperatorFromPhone,
  validateAlgerianPhone,
  validateAmount,
} from '../domain/validation';

describe('validation: Algerian phone numbers', () => {
  it('accepts valid Ooredoo (05), Mobilis (06), and Djezzy (07) numbers', () => {
    const ooredoo = validateAlgerianPhone('0550123456', 'ooredoo');
    expect(ooredoo.valid).toBe(true);
    expect(ooredoo.detectedOperator).toBe('ooredoo');

    const mobilis = validateAlgerianPhone('0661987654', 'mobilis');
    expect(mobilis.valid).toBe(true);
    expect(mobilis.detectedOperator).toBe('mobilis');

    const djezzy = validateAlgerianPhone('0770112233', 'djezzy');
    expect(djezzy.valid).toBe(true);
    expect(djezzy.detectedOperator).toBe('djezzy');
    expect(djezzy.noticeAr).toContain('شكلي');
  });

  it('rejects unsupported prefixes and operator mismatches', () => {
    const badPrefix = validateAlgerianPhone('0850123456');
    expect(badPrefix.valid).toBe(false);
    expect(badPrefix.errorCode).toBe('UNSUPPORTED_PREFIX');

    const landline = validateAlgerianPhone('0211234567');
    expect(landline.valid).toBe(false);
    expect(landline.errorCode).toBe('UNSUPPORTED_PREFIX');

    const mismatch = validateAlgerianPhone('0550123456', 'djezzy');
    expect(mismatch.valid).toBe(false);
    expect(mismatch.errorCode).toBe('OPERATOR_MISMATCH');
  });

  it('rejects empty, short, long, non-digit, or non-Latin phone inputs', () => {
    expect(validateAlgerianPhone('').errorCode).toBe('EMPTY_PHONE');
    expect(validateAlgerianPhone('055012345').errorCode).toBe('INVALID_FORMAT');
    expect(validateAlgerianPhone('05501234567').errorCode).toBe('INVALID_FORMAT');
    expect(validateAlgerianPhone('0550-123-456').errorCode).toBe('INVALID_FORMAT');
    expect(validateAlgerianPhone('٠٥٥٠١٢٣٤٥٦').errorCode).toBe('INVALID_FORMAT');
    expect(detectOperatorFromPhone('0550123456')).toBe('ooredoo');
    expect(detectOperatorFromPhone('0950123456')).toBeNull();
  });
});

describe('validation: financial amounts', () => {
  it('accepts positive integer amounts when no arbitrary bounds are set', () => {
    expect(validateAmount(100)).toEqual({ valid: true, amount: 100 });
    expect(validateAmount('2500')).toEqual({ valid: true, amount: 2500 });
    // Confirms no invented minimum or maximum bounds exist unless documented
    expect(validateAmount(1)).toEqual({ valid: true, amount: 1 });
    expect(validateAmount(500000)).toEqual({ valid: true, amount: 500000 });
  });

  it('rejects zero, negative, decimal, and non-numeric amounts', () => {
    expect(validateAmount(0).errorCode).toBe('NON_POSITIVE');
    expect(validateAmount('0').errorCode).toBe('NON_POSITIVE');
    expect(validateAmount(-200).errorCode).toBe('NON_POSITIVE');
    expect(validateAmount('-200').errorCode).toBe('NON_POSITIVE');
    expect(validateAmount(100.5).errorCode).toBe('INVALID_INTEGER');
    expect(validateAmount('100.5').errorCode).toBe('INVALID_INTEGER');
    expect(validateAmount('100DA').errorCode).toBe('INVALID_INTEGER');
    expect(validateAmount('').errorCode).toBe('EMPTY_AMOUNT');
    expect(validateAmount(Number.NaN).errorCode).toBe('INVALID_INTEGER');
  });

  it('enforces documented bounds when explicitly provided', () => {
    const bounds = { min: 100, max: 10000, source: 'documented' as const };
    expect(validateAmount(50, bounds).errorCode).toBe('BELOW_MIN');
    expect(validateAmount(10001, bounds).errorCode).toBe('ABOVE_MAX');
    expect(validateAmount(100, bounds)).toEqual({ valid: true, amount: 100 });
    expect(validateAmount(10000, bounds)).toEqual({ valid: true, amount: 10000 });
  });
});
