import { describe, expect, it, vi } from 'vitest';
import { BotChatManager } from '../domain/botChatManager';
import { MinoAminProtocolAdapter } from '../protocol/minoAminAdapter';
import { InMemoryOperationStore } from '../storage/indexedDb';
import { SafeLogger } from '../storage/logger';
import { FakeTransport, type FakeBotScenario } from '../transport/FakeTransport';

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function createChatHarness(options?: {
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
  return { transport, store, logger, protocol, chatManager };
}

describe('BotChatManager: independent chat mirror, deduplication & history recovery', () => {
  it('retains and displays unrecognized bot replies without dropping them', async () => {
    const { transport, chatManager } = createChatHarness();
    await chatManager.initialize();

    transport.injectBotMessage({
      text: 'تنبيه غير مصنف: يرجى قراءة الشروط الجديدة',
    });

    await wait(20);
    const messages = chatManager.getMessages();
    expect(messages).toHaveLength(1);
    expect(messages[0]?.text).toContain('تنبيه غير مصنف');
    expect(messages[0]?.parseOutcome).toBe('unknown');

    chatManager.dispose();
    transport.dispose();
  });

  it('rejects untrusted messages from chats or senders outside expectedBotId', async () => {
    const { transport, chatManager } = createChatHarness();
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
    const { transport, chatManager } = createChatHarness();
    await chatManager.initialize();

    transport.injectBotMessage({
      updateId: 'upd-same',
      messageId: 700,
      text: 'تم استلام الطلب #801 وجارٍ التنفيذ...',
      isEdited: false,
    });
    transport.injectBotMessage({
      updateId: 'upd-same',
      messageId: 700,
      text: 'تم استلام الطلب #801 وجارٍ التنفيذ...',
      isEdited: false,
    });

    await wait(20);
    expect(chatManager.getMessages()).toHaveLength(1);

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

  it('syncs history on openChatView and reconnect without resending outgoing commands', async () => {
    const { transport, chatManager } = createChatHarness({
      scenario: 'timeout',
    });
    await chatManager.initialize();

    const sent = await chatManager.sendChatText('/balance');
    expect(sent.sent).toBe(true);
    const outgoingId = sent.sent ? sent.messageId : 0;

    transport.simulateConnectionStatus('disconnected');
    await wait(20);

    const sendSpy = vi.spyOn(transport, 'sendCommand');
    const fetchSpy = vi.spyOn(transport, 'fetchChatHistory').mockResolvedValueOnce([
      {
        updateId: 'hist-991',
        messageId: outgoingId + 1,
        chatId: 7549376493,
        senderId: 7549376493,
        isBotVerified: true,
        isOutgoing: false,
        text: 'رصيدك الحالي: 14500 دج',
        replyToMessageId: outgoingId,
        timestamp: Date.now(),
        isEdited: false,
      },
    ]);

    transport.simulateConnectionStatus('connected');
    await wait(40);

    expect(fetchSpy).toHaveBeenCalled();
    expect(sendSpy).not.toHaveBeenCalled();
    expect(chatManager.getMessages().some((m) => m.text.includes('14500'))).toBe(true);

    chatManager.openChatView();
    await wait(20);
    expect(fetchSpy.mock.calls.length).toBeGreaterThanOrEqual(2);
    chatManager.closeChatView();

    chatManager.dispose();
    transport.dispose();
  });

  it('bounds controlled polling by maxConsecutivePolls and stops when closed or disposed', async () => {
    const { transport, chatManager } = createChatHarness({
      pollIntervalMs: 20,
      maxConsecutivePolls: 2,
      syncCooldownMs: 0,
    });
    await chatManager.initialize();

    const fetchSpy = vi.spyOn(transport, 'fetchChatHistory');
    chatManager.openChatView();

    await wait(120);
    expect(fetchSpy.mock.calls.length).toBeLessThanOrEqual(3);
    expect(chatManager.getSyncState().isPollingActive).toBe(false);

    chatManager.closeChatView();
    chatManager.dispose();
    transport.dispose();
  });

  it('supports replyKeyboard tracking and safe execution of reply_text, callback, url, and copy buttons', async () => {
    const { transport, chatManager } = createChatHarness();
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
