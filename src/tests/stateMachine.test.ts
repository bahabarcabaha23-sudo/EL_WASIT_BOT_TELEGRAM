import { describe, expect, it } from 'vitest';
import { InMemoryLockProvider } from '../domain/deduplication';
import { OperationManager } from '../domain/operationManager';
import {
  InvalidStateTransitionError,
  canTransitionOperation,
  transitionOperation,
} from '../domain/stateMachine';
import type { FinancialOperation } from '../domain/types';
import { MinoAminProtocolAdapter } from '../protocol/minoAminAdapter';
import { InMemoryOperationStore } from '../storage/indexedDb';
import { SafeLogger } from '../storage/logger';
import { FakeTransport } from '../transport/FakeTransport';

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function createHarness(scenario: ConstructorParameters<typeof FakeTransport>[0] = {}) {
  const transport = new FakeTransport({ replyDelayMs: 8, ...scenario });
  const store = new InMemoryOperationStore();
  const lockProvider = new InMemoryLockProvider();
  const logger = new SafeLogger();
  const protocol = new MinoAminProtocolAdapter();
  const manager = new OperationManager({
    transport,
    protocol,
    store,
    lockProvider,
    logger,
    awaitingTimeoutMs: 500,
  });
  return { transport, store, lockProvider, logger, manager };
}

describe('stateMachine: pure transitions', () => {
  const baseOp: FinancialOperation = {
    id: 'op-1',
    clientRequestId: 'op-1',
    serviceType: 'recharge',
    operator: 'ooredoo',
    phoneNumber: '0550123456',
    amount: 200,
    status: 'draft',
    createdAt: 1000,
    updatedAt: 1000,
    botReplyMessageIds: [],
    rawBotReplies: [],
    statusSummaryAr: 'مسودة',
    duplicateWarningAcknowledged: false,
  };

  it('follows valid lifecycle draft -> confirming -> sending -> awaiting -> success/failed/uncertain', () => {
    const confirming = transitionOperation(baseOp, 'confirming');
    const sending = transitionOperation(confirming, 'sending', { sendAttemptedAt: 1001 });
    const awaiting = transitionOperation(sending, 'awaiting', { outgoingMessageId: 50 });
    const success = transitionOperation(awaiting, 'success');
    expect(success.status).toBe('success');

    const failed = transitionOperation(awaiting, 'failed');
    expect(failed.status).toBe('failed');

    const uncertain = transitionOperation(awaiting, 'uncertain');
    expect(uncertain.status).toBe('uncertain');
  });

  it('blocks illegal jumps and automatic retries from failed/uncertain/awaiting back to sending', () => {
    expect(canTransitionOperation('draft', 'sending')).toBe(false);
    expect(canTransitionOperation('awaiting', 'sending')).toBe(false);
    expect(canTransitionOperation('failed', 'sending')).toBe(false);
    expect(canTransitionOperation('uncertain', 'sending')).toBe(false);
    expect(() => transitionOperation(baseOp, 'sending')).toThrow(InvalidStateTransitionError);
  });
});

describe('OperationManager: real @MinoAmin_bot FakeTransport scenarios', () => {
  it('completes draft -> confirming -> sending -> awaiting -> success', async () => {
    const { manager, transport } = createHarness({ defaultScenario: 'success' });
    await manager.initialize();

    const draft = await manager.createDraft({
      serviceType: 'recharge',
      operator: 'mobilis',
      phoneNumber: '0661234567',
      amount: 500,
    });
    expect(draft.ok).toBe(true);
    if (!draft.ok) return;

    await manager.proceedToConfirm(draft.operation.id);
    const sent = await manager.confirmAndSend(draft.operation.id);
    expect(sent.ok).toBe(true);
    expect(sent.ok && sent.operation.status).toBe('awaiting');

    await wait(80);
    const finalOp = manager.getOperationById(draft.operation.id);
    expect(finalOp?.status).toBe('success');
    expect(finalOp?.botOrderId).toBeGreaterThan(0);
    transport.dispose();
    manager.dispose();
  });

  it('transitions awaiting -> failed on failure reply', async () => {
    const { manager, transport } = createHarness({ defaultScenario: 'failed' });
    const draft = await manager.createDraft({
      serviceType: 'recharge',
      operator: 'djezzy',
      phoneNumber: '0770123456',
      amount: 300,
    });
    if (!draft.ok) throw new Error('draft failed');
    await manager.proceedToConfirm(draft.operation.id);
    await manager.confirmAndSend(draft.operation.id);

    await wait(80);
    expect(manager.getOperationById(draft.operation.id)?.status).toBe('failed');
    transport.dispose();
    manager.dispose();
  });

  it('transitions to uncertain on unknown reply without guessing success or failure', async () => {
    const { manager, transport } = createHarness({ defaultScenario: 'unknown_reply' });
    const draft = await manager.createDraft({
      serviceType: 'recharge',
      operator: 'ooredoo',
      phoneNumber: '0550123456',
      amount: 200,
    });
    if (!draft.ok) throw new Error('draft failed');
    await manager.proceedToConfirm(draft.operation.id);
    await manager.confirmAndSend(draft.operation.id);

    await wait(50);
    const op = manager.getOperationById(draft.operation.id);
    expect(op?.status).toBe('uncertain');
    expect(op?.rawBotReplies).toEqual(['إشعار غير قياسي من البوت بدون حالة واضحة']);
    transport.dispose();
    manager.dispose();
  });

  it('handles disconnect during send as send_attempted_unknown and never retries', async () => {
    const { manager, transport } = createHarness({ defaultScenario: 'disconnect_during_send' });
    const draft = await manager.createDraft({
      serviceType: 'recharge',
      operator: 'ooredoo',
      phoneNumber: '0550123456',
      amount: 200,
    });
    if (!draft.ok) throw new Error('draft failed');
    await manager.proceedToConfirm(draft.operation.id);
    const result = await manager.confirmAndSend(draft.operation.id);

    expect(result.ok).toBe(false);
    expect(manager.getOperationById(draft.operation.id)?.status).toBe('send_attempted_unknown');
    transport.dispose();
    manager.dispose();
  });

  it('marks awaiting operation uncertain on timeout and still accepts delayed reply safely', async () => {
    const { manager, transport } = createHarness({ defaultScenario: 'timeout' });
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

    await manager.markOperationTimedOut(draft.operation.id);
    expect(manager.getOperationById(draft.operation.id)?.status).toBe('uncertain');

    // Delayed authoritative reply linked to outgoingMessageId arrives later
    transport.injectBotMessage({
      text: 'اكتمل الأمر #4201 بنجاح',
      replyToMessageId: sendRes.operation.outgoingMessageId,
    });
    await wait(25);
    expect(manager.getOperationById(draft.operation.id)?.status).toBe('success');
    expect(manager.getOperationById(draft.operation.id)?.botOrderId).toBe(4201);
    transport.dispose();
    manager.dispose();
  });

  it('handles multi-message, edited message, and duplicate updates without double-processing', async () => {
    // 1. Multi-message
    const h1 = createHarness({ defaultScenario: 'multi_message' });
    const d1 = await h1.manager.createDraft({
      serviceType: 'recharge',
      operator: 'ooredoo',
      phoneNumber: '0550123456',
      amount: 100,
    });
    if (!d1.ok) throw new Error('d1 failed');
    await h1.manager.proceedToConfirm(d1.operation.id);
    await h1.manager.confirmAndSend(d1.operation.id);
    await wait(90);
    const op1 = h1.manager.getOperationById(d1.operation.id);
    expect(op1?.status).toBe('success');
    expect(op1?.rawBotReplies.length).toBeGreaterThanOrEqual(2);
    h1.transport.dispose();
    h1.manager.dispose();

    // 2. Edited message
    const h2 = createHarness({ defaultScenario: 'edited_message' });
    const d2 = await h2.manager.createDraft({
      serviceType: 'recharge',
      operator: 'mobilis',
      phoneNumber: '0661112233',
      amount: 100,
    });
    if (!d2.ok) throw new Error('d2 failed');
    await h2.manager.proceedToConfirm(d2.operation.id);
    await h2.manager.confirmAndSend(d2.operation.id);
    await wait(90);
    const op2 = h2.manager.getOperationById(d2.operation.id);
    expect(op2?.status).toBe('success');
    h2.transport.dispose();
    h2.manager.dispose();

    // 3. Duplicate update
    const h3 = createHarness({ defaultScenario: 'duplicate_update' });
    const d3 = await h3.manager.createDraft({
      serviceType: 'recharge',
      operator: 'djezzy',
      phoneNumber: '0770112233',
      amount: 100,
    });
    if (!d3.ok) throw new Error('d3 failed');
    await h3.manager.proceedToConfirm(d3.operation.id);
    await h3.manager.confirmAndSend(d3.operation.id);
    await wait(90);
    const op3 = h3.manager.getOperationById(d3.operation.id);
    expect(op3?.status).toBe('success');
    // Confirm prompt + 1 outcome (duplicate update ignored!)
    expect(op3?.rawBotReplies.length).toBe(2);
    h3.transport.dispose();
    h3.manager.dispose();
  });
});
