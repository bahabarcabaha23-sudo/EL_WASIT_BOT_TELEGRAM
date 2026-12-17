import { describe, expect, it, vi } from 'vitest';
import { BotChatManager } from '../domain/botChatManager';
import { InMemoryLockProvider } from '../domain/deduplication';
import { OperationManager } from '../domain/operationManager';
import { MinoAminProtocolAdapter } from '../protocol/minoAminAdapter';
import { InMemoryOperationStore } from '../storage/indexedDb';
import { SafeLogger } from '../storage/logger';
import { FakeTransport, type FakeBotScenario } from '../transport/FakeTransport';

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function createIntegratedHarness(options?: {
  readonly scenario?: FakeBotScenario;
  readonly pollIntervalMs?: number;
  readonly maxConsecutivePolls?: number;
  readonly syncCooldownMs?: number;
}) {
  const transport = new FakeTransport({
    replyDelayMs: 10,
    defaultScenario: options?.scenario ?? 'success',
  });
  const store = new InMemoryOperationStore();
  const lockProvider = new InMemoryLockProvider();
  const logger = new SafeLogger();
  const protocol = new MinoAminProtocolAdapter();
  const chatManager = new BotChatManager({
    transport,
    protocol,
    store,
    logger,
    accountId: 'test-acc',
    pollIntervalMs: options?.pollIntervalMs ?? 5_000,
    maxConsecutivePolls: options?.maxConsecutivePolls ?? 3,
    syncCooldownMs: options?.syncCooldownMs ?? 0,
  });
  const operationManager = new OperationManager({
    transport,
    protocol,
    store,
    lockProvider,
    logger,
    chatManager,
    awaitingTimeoutMs: 1_000,
  });
  return { transport, store, logger, protocol, chatManager, operationManager };
}

describe('BotChatManager: independent chat mirror, deduplication & history recovery', () => {
  it('retains and displays unrecognized bot replies without dropping them', async () => {
    const { transport, chatManager, operationManager } = createIntegratedHarness();
    await chatManager.initialize();
    await operationManager.initialize();

    transport.injectBotMessage({
      text: 'تنبيه غير مصنف: يرجى قراءة الشروط الجديدة',
    });

    await wait(20);
    const messages = chatManager.getMessages();
    expect(messages).toHaveLength(1);
    expect(messages[0]?.text).toContain('تنبيه غير مصنف');
    expect(messages[0]?.parseOutcome).toBe('unknown');

    operationManager.dispose();
    chatManager.dispose();
    transport.dispose();
  });

  it('rejects untrusted messages from chats or senders outside expectedBotId', async () => {
    const { transport, chatManager } = createIntegratedHarness();
    await chatManager.initialize();

    transport.injectBotMessage({
      chatId: 999888777,
      senderId: 999888777,
      isBotVerified: false,
      text: 'رسالة منتحلة',
    });

    await wait(20);
    expect(chatManager.getMessages()).toHaveLength(0);

    chatManager.dispose();
    transport.dispose();
  });

  it('deduplicates repeated updates and updates edited messages in place', async () => {
    const { transport, chatManager } = createIntegratedHarness();
    await chatManager.initialize();

    transport.injectBotMessage({
      updateId: 'upd-same',
      messageId: 700,
      text: 'تم استلام الطلب #801 وجارٍ التنفيذ...',
      isEdited: false,
    });
    // Duplicate of exact same updateId + messageId
    transport.injectBotMessage({
      updateId: 'upd-same',
      messageId: 700,
      text: 'تم استلام الطلب #801 وجارٍ التنفيذ...',
      isEdited: false,
    });

    await wait(20);
    expect(chatManager.getMessages()).toHaveLength(1);

    // Edit of same messageId updates in place and masks sensitive code
    transport.injectBotMessage({
      updateId: 'upd-edit',
      messageId: 700,
      text: 'اكتمل الأمر #801 بنجاح\nكود التفعيل: 1234-5678-9012-3456',
      isEdited: true,
    });

    await wait(20);
    const msgs = chatManager.getMessages();
    expect(msgs).toHaveLength(1);
    expect(msgs[0]?.isEdited).toBe(true);
    expect(msgs[0]?.sensitiveCardCode).toBe('1234-5678-9012-3456');
    expect(msgs[0]?.text).toContain('[محجوب لحمايتك]');
    expect(msgs[0]?.text).not.toContain('1234-5678-9012-3456');

    chatManager.dispose();
    transport.dispose();
  });

  it('syncs history on openChatView and reconnect and resolves uncertain operations without resending financial commands', async () => {
    const { transport, chatManager, operationManager } = createIntegratedHarness({
      scenario: 'timeout',
    });
    await chatManager.initialize();
    await operationManager.initialize();

    const draft = await operationManager.createDraft({
      serviceType: 'recharge',
      operator: 'mobilis',
      phoneNumber: '0661234567',
      amount: 500,
    });
    if (!draft.ok) throw new Error('draft failed');

    await operationManager.proceedToConfirm(draft.operation.id);
    const sent = await operationManager.confirmAndSend(draft.operation.id);
    expect(sent.ok).toBe(true);
    const outgoingId = sent.ok ? sent.operation.outgoingMessageId! : 0;

    // Simulate connection drop marking operation uncertain before bot reply arrives
    transport.simulateConnectionStatus('disconnected');
    await wait(20);
    expect(operationManager.getOperationById(draft.operation.id)?.status).toBe('uncertain');

    // Spy on sendCommand to verify NO financial command is resent during reconnect/sync
    const sendSpy = vi.spyOn(transport, 'sendCommand');

    // While disconnected, bot actually processed the order in Telegram history
    // Inject into FakeTransport history silently by temporarily skipping live listeners
    const origSubscribe = transport.subscribeMessages.bind(transport);
    expect(origSubscribe).toBeTypeOf('function');
    // Inject via history: simulate message stored on server during disconnect
    // by inserting into FakeTransport with different timing before reconnect
    const fetchSpy = vi.spyOn(transport, 'fetchChatHistory').mockResolvedValueOnce([
      {
        updateId: 'hist-991',
        messageId: outgoingId + 1,
        chatId: 7549376493,
        senderId: 7549376493,
        isBotVerified: true,
        isOutgoing: false,
        text: 'اكتمل الأمر #991 بنجاح — 0661234567 (500 دج)',
        replyToMessageId: outgoingId,
        timestamp: Date.now(),
        isEdited: false,
      },
    ]);

    // Reconnect triggers BotChatManager + OperationManager history recovery
    transport.simulateConnectionStatus('connected');
    await wait(40);

    expect(fetchSpy).toHaveBeenCalled();
    expect(sendSpy).not.toHaveBeenCalled();
    expect(operationManager.getOperationById(draft.operation.id)?.status).toBe('success');
    expect(chatManager.getMessages().some((m) => m.text.includes('#991'))).toBe(true);

    // Opening chat view triggers chat_opened sync cleanly
    chatManager.openChatView();
    await wait(20);
    expect(fetchSpy.mock.calls.length).toBeGreaterThanOrEqual(2);
    chatManager.closeChatView();

    operationManager.dispose();
    chatManager.dispose();
    transport.dispose();
  });

  it('bounds controlled polling by maxConsecutivePolls and stops when closed or disposed', async () => {
    const { transport, chatManager } = createIntegratedHarness({
      pollIntervalMs: 20,
      maxConsecutivePolls: 2,
      syncCooldownMs: 0,
    });
    await chatManager.initialize();

    const fetchSpy = vi.spyOn(transport, 'fetchChatHistory');
    chatManager.openChatView();

    await wait(120);
    // 1 call from openChatView + max 2 calls from bounded poll = 3 calls max
    expect(fetchSpy.mock.calls.length).toBeLessThanOrEqual(3);
    expect(chatManager.getSyncState().isPollingActive).toBe(false);

    chatManager.closeChatView();
    chatManager.dispose();
    transport.dispose();
  });

  it('supports replyKeyboard tracking and safe execution of reply_text, callback, url, and copy buttons', async () => {
    const { transport, chatManager } = createIntegratedHarness();
    await chatManager.initialize();

    await chatManager.sendChatText('/start');
    await wait(30);

    const kbd = chatManager.getActiveReplyKeyboard();
    expect(kbd).not.toBeNull();
    expect(kbd?.buttons.flat().some((b) => b.kind === 'reply_text')).toBe(true);

    const replyBtn = kbd!.buttons.flat()[0]!;
    const execReply = await chatManager.executeChatButton(kbd!.messageId, replyBtn);
    expect(execReply.ok).toBe(true);
    expect(execReply.kind).toBe('reply_text');

    const safeUrl = await chatManager.executeChatButton(1, {
      text: 'الموقع',
      kind: 'url',
      url: 'https://t.me/MinoAmin_bot',
    });
    expect(safeUrl.ok).toBe(true);

    const unsafeUrl = await chatManager.executeChatButton(1, {
      text: 'رابط ضار',
      kind: 'url',
      url: 'javascript:alert(1)',
    });
    expect(unsafeUrl.ok).toBe(false);

    const copyRes = await chatManager.executeChatButton(1, {
      text: 'نسخ',
      kind: 'copy',
      copyText: 'ABC-123',
    });
    expect(copyRes.ok).toBe(true);
    if (copyRes.ok) {
      expect(copyRes.copyText).toBe('ABC-123');
    }

    chatManager.dispose();
    transport.dispose();
  });
});
