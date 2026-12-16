import { describe, expect, it, vi } from 'vitest';
import {
  BrowserWebLockProvider,
  InMemoryLockProvider,
  findRecentDuplicateWarning,
} from '../domain/deduplication';
import { OperationManager } from '../domain/operationManager';
import { MinoAminProtocolAdapter } from '../protocol/minoAminAdapter';
import { InMemoryOperationStore } from '../storage/indexedDb';
import { SafeLogger } from '../storage/logger';
import { FakeTransport } from '../transport/FakeTransport';

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe('deduplication & concurrency protection', () => {
  it('prevents double-click from dispatching two sendCommand calls', async () => {
    const transport = new FakeTransport({ defaultScenario: 'success', replyDelayMs: 20 });
    const sendSpy = vi.spyOn(transport, 'sendCommand');
    const manager = new OperationManager({
      transport,
      protocol: new MinoAminProtocolAdapter(),
      store: new InMemoryOperationStore(),
      lockProvider: new InMemoryLockProvider(),
      logger: new SafeLogger(),
    });

    const draft = await manager.createDraft({
      serviceType: 'recharge',
      operator: 'ooredoo',
      phoneNumber: '0550123456',
      amount: 200,
    });
    if (!draft.ok) throw new Error('draft failed');
    await manager.proceedToConfirm(draft.operation.id);

    const [first, second] = await Promise.all([
      manager.confirmAndSend(draft.operation.id),
      manager.confirmAndSend(draft.operation.id),
    ]);

    expect(first.ok).toBe(true);
    expect(second.ok).toBe(false);
    expect(!second.ok && second.errorCode).toBe('DOUBLE_SUBMIT_PREVENTED');
    expect(sendSpy).toHaveBeenCalledTimes(1);

    transport.dispose();
    manager.dispose();
  });

  it('blocks starting a second operation while an unresolved operation exists', async () => {
    const transport = new FakeTransport({ defaultScenario: 'timeout' });
    const manager = new OperationManager({
      transport,
      protocol: new MinoAminProtocolAdapter(),
      store: new InMemoryOperationStore(),
      lockProvider: new InMemoryLockProvider(),
      logger: new SafeLogger(),
    });

    const firstDraft = await manager.createDraft({
      serviceType: 'recharge',
      operator: 'ooredoo',
      phoneNumber: '0550123456',
      amount: 200,
    });
    if (!firstDraft.ok) throw new Error('firstDraft failed');
    await manager.proceedToConfirm(firstDraft.operation.id);
    await manager.confirmAndSend(firstDraft.operation.id);

    const secondDraft = await manager.createDraft({
      serviceType: 'recharge',
      operator: 'mobilis',
      phoneNumber: '0661112233',
      amount: 300,
    });
    expect(secondDraft.ok).toBe(false);
    expect(!secondDraft.ok && secondDraft.errorCode).toBe('UNRESOLVED_OPERATION_EXISTS');

    transport.dispose();
    manager.dispose();
  });

  it('prevents concurrent sends across two tabs sharing a lock provider', async () => {
    const sharedLock = new InMemoryLockProvider();
    const t1 = new FakeTransport({ defaultScenario: 'success', replyDelayMs: 30 });
    const t2 = new FakeTransport({ defaultScenario: 'success', replyDelayMs: 30 });

    const m1 = new OperationManager({
      transport: t1,
      protocol: new MinoAminProtocolAdapter(),
      store: new InMemoryOperationStore(),
      lockProvider: sharedLock,
      logger: new SafeLogger(),
    });
    const m2 = new OperationManager({
      transport: t2,
      protocol: new MinoAminProtocolAdapter(),
      store: new InMemoryOperationStore(),
      lockProvider: sharedLock,
      logger: new SafeLogger(),
    });

    const d1 = await m1.createDraft({
      serviceType: 'recharge',
      operator: 'ooredoo',
      phoneNumber: '0550123456',
      amount: 100,
    });
    const d2 = await m2.createDraft({
      serviceType: 'recharge',
      operator: 'mobilis',
      phoneNumber: '0661112233',
      amount: 100,
    });
    if (!d1.ok || !d2.ok) throw new Error('draft creation failed');

    await m1.proceedToConfirm(d1.operation.id);
    await m2.proceedToConfirm(d2.operation.id);

    // Hold the shared lock directly as if tab 1 is mid-send
    const held = await sharedLock.acquire();
    expect(held.acquired).toBe(true);
    const blockedSend = await m2.confirmAndSend(d2.operation.id);
    expect(blockedSend.ok).toBe(false);
    expect(!blockedSend.ok && blockedSend.errorCode).toBe('LOCK_HELD');

    if (held.acquired) {
      await held.release();
    }
    t1.dispose();
    t2.dispose();
    m1.dispose();
    m2.dispose();
  });

  it('fails closed when Web Locks API is unavailable', async () => {
    const browserLock = new BrowserWebLockProvider();
    const lockCheck = await browserLock.acquire();
    expect(lockCheck.acquired).toBe(false);
    expect(!lockCheck.acquired && lockCheck.reason).toBe('WEB_LOCKS_UNAVAILABLE');

    const unavailableLock = new InMemoryLockProvider();
    unavailableLock.setAvailable(false);
    const transport = new FakeTransport({ defaultScenario: 'success' });
    const manager = new OperationManager({
      transport,
      protocol: new MinoAminProtocolAdapter(),
      store: new InMemoryOperationStore(),
      lockProvider: unavailableLock,
      logger: new SafeLogger(),
    });

    const draft = await manager.createDraft({
      serviceType: 'recharge',
      operator: 'ooredoo',
      phoneNumber: '0550123456',
      amount: 100,
    });
    if (!draft.ok) throw new Error('draft failed');
    await manager.proceedToConfirm(draft.operation.id);

    const res = await manager.confirmAndSend(draft.operation.id);
    expect(res.ok).toBe(false);
    expect(!res.ok && res.errorCode).toBe('WEB_LOCKS_UNAVAILABLE');

    transport.dispose();
    manager.dispose();
  });

  it('warns on identical operation within 5 minutes and requires explicit acknowledgement', async () => {
    const transport = new FakeTransport({ defaultScenario: 'success', replyDelayMs: 5 });
    const manager = new OperationManager({
      transport,
      protocol: new MinoAminProtocolAdapter(),
      store: new InMemoryOperationStore(),
      lockProvider: new InMemoryLockProvider(),
      logger: new SafeLogger(),
    });

    const d1 = await manager.createDraft({
      serviceType: 'recharge',
      operator: 'ooredoo',
      phoneNumber: '0550123456',
      amount: 500,
    });
    if (!d1.ok) throw new Error('d1 failed');
    await manager.proceedToConfirm(d1.operation.id);
    await manager.confirmAndSend(d1.operation.id);
    await wait(70);

    const d2 = await manager.createDraft({
      serviceType: 'recharge',
      operator: 'ooredoo',
      phoneNumber: '0550123456',
      amount: 500,
    });
    expect(d2.ok).toBe(true);
    if (!d2.ok) throw new Error('d2 failed');
    expect(d2.duplicateWarning).not.toBeNull();

    await manager.proceedToConfirm(d2.operation.id);
    const unconfirmed = await manager.confirmAndSend(d2.operation.id);
    expect(unconfirmed.ok).toBe(false);
    expect(!unconfirmed.ok && unconfirmed.errorCode).toBe('DUPLICATE_CONFIRMATION_REQUIRED');

    const confirmed = await manager.confirmAndSend(d2.operation.id, {
      acknowledgeDuplicateWarning: true,
    });
    expect(confirmed.ok).toBe(true);

    // Verify 5-minute window expiration
    const expiredCheck = findRecentDuplicateWarning(
      { serviceType: 'recharge', phoneNumber: '0550123456', amount: 500 },
      manager.getOperations(),
      Date.now() + 6 * 60 * 1000,
    );
    expect(expiredCheck).toBeNull();

    transport.dispose();
    manager.dispose();
  });
});
