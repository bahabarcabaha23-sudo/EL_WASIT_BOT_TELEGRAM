import { describe, expect, it } from 'vitest';
import type { ConnectionState as MtcuteConnectionState } from '@mtcute/web';
import { BotChatManager } from '../domain/botChatManager';
import {
  classifyOutgoingCommand,
  evaluateCommandSafety,
  isFinancialCallbackButton,
} from '../domain/commandSafety';
import { MinoAminProtocolAdapter } from '../protocol/minoAminAdapter';
import { InMemoryOperationStore } from '../storage/indexedDb';
import { SafeLogger } from '../storage/logger';
import type { BotMessageEvent } from '../transport/BotTransport';
import { FakeTransport } from '../transport/FakeTransport';
import {
  MtprotoTransport,
  type MtprotoClientAdapter,
  type MtprotoClientMessageLike,
  type MtprotoClientPeerLike,
  type MtprotoClientUserLike,
} from '../transport/MtprotoTransport';
import { buildChatScopeKey } from '../utils/accounts';

class DynamicBotMockAdapter implements MtprotoClientAdapter {
  storedSelf: { readonly userId: number } | null = { userId: 500001 };
  meUser: MtprotoClientUserLike = {
    id: 500001,
    displayName: 'مستخدم اختبار',
    username: 'tester_user',
  };
  dialogs: MtprotoClientPeerLike[] = [];
  searchResults: MtprotoClientPeerLike[] = [];
  searchError: unknown = null;
  peersByKey = new Map<string, MtprotoClientPeerLike>();
  sentTexts: Array<{ chatId: number; text: string; replyTo?: number }> = [];
  updatesLoopActive = false;

  private readonly newMsgListeners = new Set<(msg: MtprotoClientMessageLike) => void>();

  async prepare(): Promise<void> {}
  async connect(): Promise<void> {}
  async disconnect(): Promise<void> {
    this.updatesLoopActive = false;
  }
  async destroy(): Promise<void> {
    this.updatesLoopActive = false;
  }
  async startUpdatesLoop(): Promise<void> {
    this.updatesLoopActive = true;
  }
  isUpdatesLoopActive(): boolean {
    return this.updatesLoopActive;
  }
  catchUpUpdates(): void {}
  async getStoredSelf(): Promise<{ readonly userId: number } | null> {
    return this.storedSelf;
  }
  async getMe(): Promise<MtprotoClientUserLike> {
    return this.meUser;
  }
  async getPeer(peer: string | number): Promise<MtprotoClientPeerLike> {
    const key = typeof peer === 'string' ? peer.replace(/^@+/, '').toLowerCase() : String(peer);
    const found = this.peersByKey.get(key);
    if (!found) {
      throw new Error(`USERNAME_NOT_OCCUPIED: ${key}`);
    }
    return found;
  }
  async listDialogs(): Promise<readonly MtprotoClientPeerLike[]> {
    return this.dialogs;
  }
  async searchBots(query: string): Promise<readonly MtprotoClientPeerLike[]> {
    if (this.searchError) throw this.searchError;
    const q = query.trim().replace(/^@+/, '').toLowerCase();
    return this.searchResults.filter(
      (p) =>
        p.isBot === true &&
        ((p.username?.toLowerCase().includes(q) ?? false) ||
          (p.displayName?.toLowerCase().includes(q) ?? false)),
    );
  }
  async signInQr(): Promise<MtprotoClientUserLike> {
    return this.meUser;
  }
  async sendCode() {
    return { phoneCodeHash: 'hash', type: 'app' as const };
  }
  async signIn(): Promise<MtprotoClientUserLike> {
    return this.meUser;
  }
  async getPasswordHint(): Promise<string | null> {
    return null;
  }
  async checkPassword(): Promise<MtprotoClientUserLike> {
    return this.meUser;
  }
  async sendText(chatId: number, text: string, replyTo?: number): Promise<MtprotoClientMessageLike> {
    this.sentTexts.push({ chatId, text, replyTo });
    return {
      id: 100 + this.sentTexts.length,
      chat: { id: chatId },
      sender: { id: this.meUser.id },
      isOutgoing: true,
      text,
      date: new Date(),
      editDate: null,
      markup: null,
    };
  }
  async getHistory(): Promise<readonly MtprotoClientMessageLike[]> {
    return [];
  }
  async getCallbackAnswer() {
    return {};
  }
  async logOut(): Promise<void> {
    this.storedSelf = null;
  }
  onNewMessage(handler: (msg: MtprotoClientMessageLike) => void): () => void {
    this.newMsgListeners.add(handler);
    return () => this.newMsgListeners.delete(handler);
  }
  onEditMessage(): () => void {
    return () => undefined;
  }
  onConnectionState(_handler: (state: MtcuteConnectionState) => void): () => void {
    return () => undefined;
  }
  onError(): () => void {
    return () => undefined;
  }
  emitNewMessage(msg: MtprotoClientMessageLike): void {
    for (const h of this.newMsgListeners) h(msg);
  }
}

describe('Dynamic bot selection, identity verification, routing, and financial guards', () => {
  it('filters out non-bot users/chats from dialogs and completes login without a hardcoded bot', async () => {
    const adapter = new DynamicBotMockAdapter();
    adapter.dialogs = [
      {
        type: 'user',
        id: 810001,
        isBot: true,
        isVerified: true,
        displayName: 'Alpha Recharge Bot',
        username: 'alpha_recharge_bot',
      },
      {
        type: 'user',
        id: 810002,
        isBot: false,
        displayName: 'Regular Friend',
        username: 'friend_user',
      },
      {
        type: 'chat',
        id: -100555,
        isBot: false,
        displayName: 'Public Group',
        username: 'some_group',
      },
    ];

    const transport = new MtprotoTransport({
      apiId: 12345,
      apiHash: 'hash',
      clientFactory: () => adapter,
    });
    await transport.initialize();

    expect(transport.getAuthState().kind).toBe('authenticated');
    expect(transport.getBotIdentity().expectedBotId).toBeNull();
    expect(transport.getHealthInfo().isBotVerified).toBe(false);

    // Commands must be blocked before selecting a verified bot
    const blocked = await transport.sendCommand({
      clientRequestId: 'before-select',
      text: '/balance',
      createdAt: Date.now(),
    });
    expect(blocked.sent).toBe(false);
    expect(adapter.sentTexts).toHaveLength(0);

    const dialogsRes = await transport.listDialogBots();
    expect(dialogsRes.ok).toBe(true);
    expect(dialogsRes.bots).toHaveLength(1);
    expect(dialogsRes.bots[0]?.id).toBe(810001);
    expect(dialogsRes.bots[0]?.username).toBe('alpha_recharge_bot');
    expect(dialogsRes.bots[0]?.isTelegramVerified).toBe(true);

    transport.dispose();
  });

  it('handles Telegram bot search, empty results, and unavailable search API gracefully', async () => {
    const adapter = new DynamicBotMockAdapter();
    adapter.searchResults = [
      {
        type: 'user',
        id: 920001,
        isBot: true,
        displayName: 'Beta Flexy Bot',
        username: 'beta_flexy_bot',
      },
      {
        type: 'user',
        id: 920002,
        isBot: false,
        displayName: 'Beta Flexy Impostor',
        username: 'beta_flexy_fake',
      },
    ];

    const transport = new MtprotoTransport({
      apiId: 12345,
      apiHash: 'hash',
      clientFactory: () => adapter,
    });
    await transport.initialize();

    const found = await transport.searchTelegramBots('flexy');
    expect(found.ok).toBe(true);
    expect(found.bots).toHaveLength(1);
    expect(found.bots[0]?.id).toBe(920001);

    const empty = await transport.searchTelegramBots('zzzz_no_match');
    expect(empty.ok).toBe(true);
    expect(empty.bots).toHaveLength(0);

    adapter.searchError = new Error('SEARCH_DISABLED');
    const unavailable = await transport.searchTelegramBots('flexy');
    expect(unavailable.ok).toBe(false);
    expect(unavailable.unavailable).toBe(true);
    expect(unavailable.bots).toHaveLength(0);

    transport.dispose();
  });

  it('resolves @username, rejects non-bots, reports not-found, and rejects pinned ID mismatch', async () => {
    const adapter = new DynamicBotMockAdapter();
    const validBot: MtprotoClientPeerLike = {
      type: 'user',
      id: 777111222,
      isBot: true,
      displayName: 'Verified Flexy Bot',
      username: 'verified_flexy_bot',
    };
    const impostorUser: MtprotoClientPeerLike = {
      type: 'user',
      id: 333444555,
      isBot: false,
      displayName: 'Verified Flexy Bot',
      username: 'fake_flexy_user',
    };
    adapter.peersByKey.set('verified_flexy_bot', validBot);
    adapter.peersByKey.set('777111222', validBot);
    adapter.peersByKey.set('fake_flexy_user', impostorUser);
    adapter.peersByKey.set('333444555', impostorUser);

    const transport = new MtprotoTransport({
      apiId: 12345,
      apiHash: 'hash',
      clientFactory: () => adapter,
    });
    await transport.initialize();

    const invalidSyntax = await transport.resolveBotByUsername('a');
    expect(invalidSyntax.ok).toBe(false);
    if (!invalidSyntax.ok) {
      expect(invalidSyntax.errorCode).toBe('INVALID_USERNAME');
    }

    const notFound = await transport.resolveBotByUsername('ghost_nonexistent_bot');
    expect(notFound.ok).toBe(false);
    if (!notFound.ok) {
      expect(notFound.errorCode).toBe('BOT_NOT_FOUND');
    }

    const nonBot = await transport.resolveBotByUsername('@fake_flexy_user');
    expect(nonBot.ok).toBe(false);
    if (!nonBot.ok) {
      expect(nonBot.errorCode).toBe('NOT_A_BOT');
    }

    const valid = await transport.resolveBotByUsername('@verified_flexy_bot');
    expect(valid.ok).toBe(true);
    if (valid.ok) {
      expect(valid.bot.id).toBe(777111222);
    }

    // Mismatched pinned expected ID must be blocked
    const mismatch = await transport.selectBot({
      username: 'verified_flexy_bot',
      expectedBotId: 999888777,
      source: 'manual',
    });
    expect(mismatch.ok).toBe(false);
    if (!mismatch.ok) {
      expect(mismatch.errorCode).toBe('BOT_IDENTITY_MISMATCH');
    }
    expect(transport.getHealthInfo().isBotVerified).toBe(false);

    // Selecting valid bot strictly routes outgoing and incoming messages to that bot ID
    const selected = await transport.selectBot({
      id: 777111222,
      username: 'verified_flexy_bot',
      expectedBotId: 777111222,
      source: 'manual',
    });
    expect(selected.ok).toBe(true);
    expect(transport.getHealthInfo().isBotVerified).toBe(true);

    const received: BotMessageEvent[] = [];
    transport.subscribeMessages((ev) => received.push(ev));

    // Message from another bot ID (even legacy default 7549376493) MUST be ignored
    adapter.emitNewMessage({
      id: 1,
      chat: { id: 7549376493 },
      sender: { id: 7549376493 },
      isOutgoing: false,
      text: 'رسالة من بوت آخر',
      date: new Date(),
      editDate: null,
      markup: null,
    });
    adapter.emitNewMessage({
      id: 2,
      chat: { id: 777111222 },
      sender: { id: 777111222 },
      isOutgoing: false,
      text: 'أهلاً من البوت المختار',
      date: new Date(),
      editDate: null,
      markup: null,
    });
    expect(received).toHaveLength(1);
    expect(received[0]?.senderId).toBe(777111222);

    const sent = await transport.sendCommand({
      clientRequestId: 'routed-cmd',
      text: '/start',
      createdAt: Date.now(),
    });
    expect(sent.sent).toBe(true);
    expect(adapter.sentTexts).toHaveLength(1);
    expect(adapter.sentTexts[0]?.chatId).toBe(777111222);

    // Clearing selected bot locks sending again
    await transport.clearSelectedBot();
    expect(transport.getBotIdentity().expectedBotId).toBeNull();
    const afterClear = await transport.sendCommand({
      clientRequestId: 'after-clear',
      text: '/balance',
      createdAt: Date.now(),
    });
    expect(afterClear.sent).toBe(false);

    transport.dispose();
  });

  it('supports FakeTransport bot selection, non-bot rejection, dynamic greeting, and chat scope isolation', async () => {
    const transport = new FakeTransport({
      requireBotSelection: true,
      initialUser: { id: 1001, displayName: 'مستخدم تجربة' },
      initialConnectionStatus: 'disconnected',
      replyDelayMs: 10,
    });
    const store = new InMemoryOperationStore();
    const logger = new SafeLogger();

    const blockedBeforeSelect = await transport.sendCommand({
      clientRequestId: 'sim-blocked',
      text: '/start',
      createdAt: Date.now(),
    });
    expect(blockedBeforeSelect.sent).toBe(false);

    const dialogsRes = await transport.listDialogBots();
    expect(dialogsRes.ok).toBe(true);
    expect(dialogsRes.bots.length).toBeGreaterThanOrEqual(2);
    expect(dialogsRes.bots.every((b) => b.isBot)).toBe(true);

    const nonBot = await transport.resolveBotByUsername('fake_flexy_user');
    expect(nonBot.ok).toBe(false);
    if (!nonBot.ok) expect(nonBot.errorCode).toBe('NOT_A_BOT');

    const picked = await transport.selectBot({
      id: 8123456789,
      username: 'FlexyPro_bot',
      source: 'dialog',
    });
    expect(picked.ok).toBe(true);

    const scopeA = buildChatScopeKey('acc_1', 8123456789);
    const scopeB = buildChatScopeKey('acc_1', 7549376493);
    expect(scopeA).not.toBe(scopeB);

    const managerA = new BotChatManager({
      transport,
      protocol: new MinoAminProtocolAdapter(),
      store,
      logger,
      accountId: scopeA,
    });
    await managerA.initialize();
    const sent = await managerA.sendChatText('/start');
    expect(sent.sent).toBe(true);
    await new Promise((r) => setTimeout(r, 40));
    expect(managerA.getMessages().some((m) => m.text?.includes('@FlexyPro_bot'))).toBe(true);
    managerA.dispose();

    // Switching bot selects the new bot on transport and isolates previous bot messages
    const switched = await transport.selectBot({
      id: 7549376493,
      username: 'MinoAmin_bot',
      source: 'dialog',
    });
    expect(switched.ok).toBe(true);

    const managerB = new BotChatManager({
      transport,
      protocol: new MinoAminProtocolAdapter(),
      store,
      logger,
      accountId: scopeB,
    });
    await managerB.initialize();
    expect(managerB.getMessages()).toHaveLength(0);
    expect((await store.loadChatMessages(scopeA)).length).toBeGreaterThanOrEqual(2);
    managerB.dispose();

    // Logout clears selected bot
    const logoutRes = await transport.logout();
    expect(logoutRes.localCleared).toBe(true);
    expect(transport.getBotIdentity().expectedBotId).toBeNull();
    transport.dispose();
  });

  it('enforces financial input validation, duplicate detection, and unresolved op blocking', () => {
    const now = 1_700_000_000_000;

    // Classification validation
    expect(classifyOutgoingCommand('/balance').isFinancial).toBe(false);
    expect(classifyOutgoingCommand('0661234567 500').operatorLabel).toBe('Mobilis');
    expect(classifyOutgoingCommand('0551234567 20').validationErrorAr).toBeTruthy();
    expect(classifyOutgoingCommand('0811234567 500').validationErrorAr).toBeTruthy();
    expect(classifyOutgoingCommand('0771234567 999999').validationErrorAr).toBeTruthy();
    expect(isFinancialCallbackButton('✅ تأكيد الطلب')).toBe(true);
    expect(isFinancialCallbackButton('العودة للقائمة')).toBe(false);

    // Block when no bot is selected/verified
    const noBot = evaluateCommandSafety({
      rawText: '0661234567 500',
      accountId: 'acc1',
      botId: null,
      isBotVerified: false,
      isConnected: true,
      pendingOps: [],
      recentCommands: [],
      now,
    });
    expect(noBot.action).toBe('block');
    if (noBot.action === 'block') expect(noBot.reasonCode).toBe('BOT_NOT_SELECTED');

    // Allow non-financial /balance when verified & connected even with pending op
    const allowBalance = evaluateCommandSafety({
      rawText: '/balance',
      accountId: 'acc1',
      botId: 8123456789,
      isBotVerified: true,
      isConnected: true,
      pendingOps: [
        {
          id: 'op1',
          accountId: 'acc1',
          botId: 8123456789,
          commandText: '0661234567 500',
          normalizedKey: '0661234567 500',
          createdAt: now - 10_000,
          status: 'awaiting_result',
        },
      ],
      recentCommands: [],
      now,
    });
    expect(allowBalance.action).toBe('allow');

    // Block new financial command when unresolved op exists for same (accountId, botId)
    const blockedPending = evaluateCommandSafety({
      rawText: '0771234567 200',
      accountId: 'acc1',
      botId: 8123456789,
      isBotVerified: true,
      isConnected: true,
      pendingOps: [
        {
          id: 'op1',
          accountId: 'acc1',
          botId: 8123456789,
          commandText: '0661234567 500',
          normalizedKey: '0661234567 500',
          createdAt: now - 10_000,
          status: 'awaiting_result',
        },
      ],
      recentCommands: [],
      now,
    });
    expect(blockedPending.action).toBe('block');
    if (blockedPending.action === 'block') expect(blockedPending.reasonCode).toBe('PENDING_UNRESOLVED_OP');

    // Confirm with duplicate warning when same command sent within 5 minutes
    const duplicate = evaluateCommandSafety({
      rawText: '0661234567 500',
      accountId: 'acc1',
      botId: 8123456789,
      isBotVerified: true,
      isConnected: true,
      pendingOps: [],
      recentCommands: [
        {
          accountId: 'acc1',
          botId: 8123456789,
          key: '0661234567 500',
          commandText: '0661234567 500',
          sentAt: now - 90_000,
        },
      ],
      now,
    });
    expect(duplicate.action).toBe('confirm');
    if (duplicate.action === 'confirm') {
      expect(duplicate.isDuplicate).toBe(true);
      expect(duplicate.duplicateMinutesAgo).toBe(1);
    }

    // Normal financial command for a different bot ID is NOT blocked by another bot's pending op
    const differentBot = evaluateCommandSafety({
      rawText: '0661234567 500',
      accountId: 'acc1',
      botId: 7549376493,
      isBotVerified: true,
      isConnected: true,
      pendingOps: [
        {
          id: 'op1',
          accountId: 'acc1',
          botId: 8123456789,
          commandText: '0661234567 500',
          normalizedKey: '0661234567 500',
          createdAt: now - 10_000,
          status: 'awaiting_result',
        },
      ],
      recentCommands: [],
      now,
    });
    expect(differentBot.action).toBe('confirm');
    if (differentBot.action === 'confirm') expect(differentBot.isDuplicate).toBe(false);
  });
});
