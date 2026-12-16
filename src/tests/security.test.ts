import { describe, expect, it, vi } from 'vitest';
import { InMemoryLockProvider } from '../domain/deduplication';
import { OperationManager } from '../domain/operationManager';
import { MinoAminProtocolAdapter } from '../protocol/minoAminAdapter';
import { InMemoryOperationStore } from '../storage/indexedDb';
import { SafeLogger, sanitizeLogMeta } from '../storage/logger';
import { FakeTransport } from '../transport/FakeTransport';
import { loadRuntimeConfig } from '../utils/config';

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe('security: isolation, redaction, BOT_ID verification, and logout', () => {
  it('redacts sessions, passwords, verification codes, API hashes, and card codes in SafeLogger', () => {
    const consoleLogSpy = vi.spyOn(console, 'log');
    const logger = new SafeLogger();

    logger.info('Auth', 'Attempted login', {
      session: 'secret-session-blob',
      apiHash: '0123456789abcdef',
      phoneCode: '12345',
      password: 'my-2fa-password',
      cardCode: '9988-7766-5544',
      operator: 'ooredoo',
    });

    const entries = logger.getEntries();
    expect(entries.length).toBe(1);
    expect(entries[0]?.meta).toEqual({
      session: '[REDACTED]',
      apiHash: '[REDACTED]',
      phoneCode: '[REDACTED]',
      password: '[REDACTED]',
      cardCode: '[REDACTED]',
      operator: 'ooredoo',
    });
    expect(consoleLogSpy).not.toHaveBeenCalled();

    const sanitized = sanitizeLogMeta({ token: 'abc', nested: { pin: '0000' } });
    expect(sanitized).toEqual({ token: '[REDACTED]', nested: { pin: '[REDACTED]' } });
    consoleLogSpy.mockRestore();
  });

  it('does not expose API hash raw value from loadRuntimeConfig and defaults BOT_ID to 7549376493', () => {
    const defaults = loadRuntimeConfig({});
    expect(defaults.expectedBotId).toBe(7549376493);

    const config = loadRuntimeConfig({
      VITE_TELEGRAM_API_ID: '123456',
      VITE_TELEGRAM_API_HASH: 'super-secret-hash',
      VITE_TELEGRAM_BOT_ID: '777888999',
    });

    expect(config.telegramApiId).toBe(123456);
    expect(config.expectedBotId).toBe(777888999);
    expect(config.hasApiHash).toBe(true);
    expect(JSON.stringify(config)).not.toContain('super-secret-hash');
  });

  it('rejects messages from other bots or chats and verifies BOT_ID strictly', async () => {
    const transport = new FakeTransport({
      expectedBotId: 7549376493,
      defaultScenario: 'timeout',
    });
    const store = new InMemoryOperationStore();
    const logger = new SafeLogger();
    const manager = new OperationManager({
      transport,
      protocol: new MinoAminProtocolAdapter(),
      store,
      lockProvider: new InMemoryLockProvider(),
      logger,
    });

    expect(transport.verifyBotIdentity(7549376493)).toBe(true);
    expect(transport.verifyBotIdentity(111111)).toBe(false);

    const draft = await manager.createDraft({
      serviceType: 'recharge',
      operator: 'ooredoo',
      phoneNumber: '0550123456',
      amount: 200,
    });
    if (!draft.ok) throw new Error('draft failed');
    await manager.proceedToConfirm(draft.operation.id);
    const sendRes = await manager.confirmAndSend(draft.operation.id);
    if (!sendRes.ok) throw new Error('send failed');

    // Spoofed message from another bot/chat
    transport.injectBotMessage({
      senderId: 111111,
      chatId: 111111,
      isBotVerified: false,
      text: 'اكتمل الأمر #9999 بنجاح',
      replyToMessageId: sendRes.operation.outgoingMessageId,
    });

    await wait(25);
    expect(manager.getOperationById(draft.operation.id)?.status).toBe('awaiting');
    expect((await transport.fetchRecentBotMessages()).length).toBe(0);

    transport.dispose();
    manager.dispose();
  });

  it('clears local store on logout and surfaces manual revocation warning if remote revoke fails', async () => {
    const transport = new FakeTransport({ defaultScenario: 'success' });
    const store = new InMemoryOperationStore();
    await store.saveOperation({
      id: 'op-local',
      clientRequestId: 'op-local',
      serviceType: 'recharge',
      operator: 'ooredoo',
      phoneNumber: '0550123456',
      amount: 100,
      status: 'success',
      createdAt: 1,
      updatedAt: 2,
      botReplyMessageIds: [],
      rawBotReplies: [],
      statusSummaryAr: 'تمت',
      duplicateWarningAcknowledged: false,
    });

    transport.setRemoteLogoutFailure(true);
    const failedRemote = await transport.logout();
    if (failedRemote.localCleared) {
      await store.clearAll();
    }
    expect(failedRemote.localCleared).toBe(true);
    expect(failedRemote.remoteRevoked).toBe(false);
    expect(failedRemote.requiresManualRevoke).toBe(true);
    expect((await store.loadOperations()).length).toBe(0);

    transport.setRemoteLogoutFailure(false);
    const fullSuccess = await transport.logout();
    expect(fullSuccess.remoteRevoked).toBe(true);
    expect(fullSuccess.requiresManualRevoke).toBe(false);
    transport.dispose();
  });
});
