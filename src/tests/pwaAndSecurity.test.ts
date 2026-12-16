import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { detectIOSUserAgent, isStandaloneDisplayMode } from '../hooks/usePWAInstall';
import { SafeLogger, sanitizeLogMeta } from '../storage/logger';
import { loadRuntimeConfig, readTelegramClientCredentials } from '../utils/config';

describe('PWA & Phase 5 security hardening', () => {
  it('detects iOS / iPadOS user agents and standalone mode accurately', () => {
    expect(
      detectIOSUserAgent(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15',
      ),
    ).toBe(true);
    expect(
      detectIOSUserAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5),
    ).toBe(true);
    expect(
      detectIOSUserAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 0),
    ).toBe(false);
    expect(
      detectIOSUserAgent('Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/120.0.0.0 Mobile'),
    ).toBe(false);

    expect(isStandaloneDisplayMode(true, false)).toBe(true);
    expect(isStandaloneDisplayMode(false, true)).toBe(true);
    expect(isStandaloneDisplayMode(false, false)).toBe(false);
  });

  it('keeps public PWA icons & SVG assets valid on disk', () => {
    const publicDir = path.resolve(process.cwd(), 'public');
    const pngFiles = [
      'pwa-192x192.png',
      'pwa-512x512.png',
      'pwa-maskable-512x512.png',
      'apple-touch-icon.png',
    ];
    const pngMagic = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

    for (const file of pngFiles) {
      const fullPath = path.join(publicDir, file);
      expect(fs.existsSync(fullPath)).toBe(true);
      const buf = fs.readFileSync(fullPath);
      expect(buf.subarray(0, 8).equals(pngMagic)).toBe(true);
      expect(buf.length).toBeGreaterThan(500);
    }

    const svgPath = path.join(publicDir, 'icon.svg');
    expect(fs.existsSync(svgPath)).toBe(true);
    expect(fs.readFileSync(svgPath, 'utf8')).toContain('<svg');
  });

  it('never leaks apiHash via loadRuntimeConfig while readTelegramClientCredentials reads valid pairs', () => {
    const partial = loadRuntimeConfig({ VITE_TELEGRAM_API_ID: '998877' });
    expect(partial.isMtprotoConfigured).toBe(false);
    expect(readTelegramClientCredentials({ VITE_TELEGRAM_API_ID: '998877' })).toBeNull();

    const full = loadRuntimeConfig({
      VITE_TELEGRAM_API_ID: '998877',
      VITE_TELEGRAM_API_HASH: 'hash-value-1234',
    });
    expect(full.isMtprotoConfigured).toBe(true);
    expect(full.botUsername).toBe('MinoAmin_bot');
    expect(full.expectedBotId).toBe(7549376493);
    expect(JSON.stringify(full)).not.toContain('hash-value-1234');

    const creds = readTelegramClientCredentials({
      VITE_TELEGRAM_API_ID: '998877',
      VITE_TELEGRAM_API_HASH: 'hash-value-1234',
    });
    expect(creds).toEqual({ apiId: 998877, apiHash: 'hash-value-1234' });
  });

  it('sanitizes nested sensitive keys and truncates oversized log payloads in SafeLogger', () => {
    const logger = new SafeLogger(5);
    const huge = 'x'.repeat(400);
    logger.warn('Session', 'Check', {
      authKey: 'secret-auth-key',
      voucher: '1111-2222-3333-4444',
      payload: huge,
    });
    const entries = logger.getEntries();
    expect(entries).toHaveLength(1);
    expect(entries[0]?.meta?.['authKey']).toBe('[REDACTED]');
    expect(entries[0]?.meta?.['voucher']).toBe('[REDACTED]');
    expect(String(entries[0]?.meta?.['payload'])).toContain('[REDACTED_LONG_STRING]');

    const clean = sanitizeLogMeta({ nested: { secret: '123', status: 'ok' } });
    expect(clean).toEqual({ nested: { secret: '[REDACTED]', status: 'ok' } });
  });
});
