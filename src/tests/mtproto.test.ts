import { describe, expect, it } from 'vitest';
import type { ConnectionState as MtcuteConnectionState, ParsedReplyMarkup } from '@mtcute/web';
import { generateQrDataUrl } from '../components/auth/QrCodeCanvas';
import type { BotMessageEvent } from '../transport/BotTransport';
import {
  MtprotoTransport,
  extractInlineButtonsFromMarkup,
  extractMarkupButtons,
  isSafeExternalUrl,
  mapMtcuteMessageToBotEvent,
  type MtprotoCallbackAnswerLike,
  type MtprotoClientAdapter,
  type MtprotoClientMessageLike,
  type MtprotoClientPeerLike,
  type MtprotoClientUserLike,
  type MtprotoSignInQrParams,
} from '../transport/MtprotoTransport';
import {
  isTelegramSessionExpiredError,
  mapMtcuteErrorToArabic,
} from '../utils/authErrors';
import {
  loadRuntimeConfig,
  readTelegramClientCredentials,
} from '../utils/config';

const DEFAULT_MINOAMIN_BOT_ID = 7549376493;

class MockMtcuteAdapter implements MtprotoClientAdapter {
  storedSelf: { readonly userId: number } | null = null;
  meUser: MtprotoClientUserLike = {
    id: 555001,
    displayName: 'أمين مرسلي',
    username: 'amine_user',
  };
  meError: unknown = null;
  botPeer: MtprotoClientPeerLike = {
    type: 'user',
    id: DEFAULT_MINOAMIN_BOT_ID,
    isBot: true,
    username: 'MinoAmin_bot',
  };
  passwordHint: string | null = 'تلميح الحساب';
  expectedPassword = 'secret-2fa-password';
  require2faOnPhone = false;
  require2faOnQr = false;
  sendTextError: unknown = null;
  callbackError: unknown = null;
  callbackAnswerResult: MtprotoCallbackAnswerLike = { message: 'تم استلام الاختيار', alert: false };
  startUpdatesLoopError: unknown = null;
  updatesLoopActive = false;
  startUpdatesLoopCalls = 0;
  catchUpCalls = 0;
  onStartUpdatesLoopHook?: () => void;
  logoutError: unknown = null;
  historyMessages: MtprotoClientMessageLike[] = [];
  sentTexts: Array<{ chatId: number; text: string; replyTo?: number }> = [];
  clickedCallbacks: Array<{ chatId: number; messageId: number; data: Uint8Array }> = [];
  destroyed = false;

  private readonly newMsgListeners = new Set<(msg: MtprotoClientMessageLike) => void>();
  private readonly editMsgListeners = new Set<(msg: MtprotoClientMessageLike) => void>();
  private readonly connListeners = new Set<(state: MtcuteConnectionState) => void>();
  private readonly errorListeners = new Set<(err: Error) => void>();

  async prepare(): Promise<void> {}
  async connect(): Promise<void> {}
  async disconnect(): Promise<void> {
    this.updatesLoopActive = false;
  }
  async destroy(): Promise<void> {
    this.updatesLoopActive = false;
    this.destroyed = true;
  }
  async startUpdatesLoop(): Promise<void> {
    this.startUpdatesLoopCalls += 1;
    if (this.startUpdatesLoopError) {
      this.updatesLoopActive = false;
      throw this.startUpdatesLoopError;
    }
    this.updatesLoopActive = true;
    this.onStartUpdatesLoopHook?.();
  }
  isUpdatesLoopActive(): boolean {
    return this.updatesLoopActive;
  }
  catchUpUpdates(): void {
    this.catchUpCalls += 1;
  }

  async getStoredSelf(): Promise<{ readonly userId: number } | null> {
    return this.storedSelf;
  }

  async getMe(): Promise<MtprotoClientUserLike> {
    if (this.meError) throw this.meError;
    return this.meUser;
  }

  async getPeer(_peer: string | number): Promise<MtprotoClientPeerLike> {
    return this.botPeer;
  }

  async signInQr(params: MtprotoSignInQrParams): Promise<MtprotoClientUserLike> {
    params.onUrlUpdated('tg://login?token=MOCK_QR_TOKEN', new Date(Date.now() + 30_000));
    await new Promise((resolve) => setTimeout(resolve, 10));
    if (params.abortSignal?.aborted) {
      throw new Error('Aborted');
    }
    params.onQrScanned?.();
    if (this.require2faOnQr && params.password) {
      while (true) {
        const pwd = await params.password();
        if (pwd === this.expectedPassword) {
          return this.meUser;
        }
        await params.invalidPasswordCallback?.();
      }
    }
    return this.meUser;
  }

  async sendCode(_phone: string): Promise<{ readonly phoneCodeHash: string }> {
    return { phoneCodeHash: 'hash_123' };
  }

  async signIn(_params: {
    readonly phone: string;
    readonly phoneCodeHash: string;
    readonly phoneCode: string;
  }): Promise<MtprotoClientUserLike> {
    if (this.require2faOnPhone) {
      throw { text: 'SESSION_PASSWORD_NEEDED', name: 'SessionPasswordNeededError' };
    }
    return this.meUser;
  }

  async checkPassword(password: string): Promise<MtprotoClientUserLike> {
    if (password !== this.expectedPassword) {
      throw { text: 'PASSWORD_HASH_INVALID' };
    }
    return this.meUser;
  }

  async getPasswordHint(): Promise<string | null> {
    return this.passwordHint;
  }

  async sendText(chatId: number, text: string, replyTo?: number): Promise<MtprotoClientMessageLike> {
    if (this.sendTextError) throw this.sendTextError;
    this.sentTexts.push({ chatId, text, replyTo });
    return {
      id: 901,
      chat: { id: chatId },
      sender: { id: this.meUser.id },
      isOutgoing: true,
      text,
      date: new Date(1_700_000_000_000),
      editDate: null,
      markup: null,
    };
  }

  async getCallbackAnswer(
    chatId: number,
    messageId: number,
    data: Uint8Array,
  ): Promise<MtprotoCallbackAnswerLike> {
    if (this.callbackError) throw this.callbackError;
    this.clickedCallbacks.push({ chatId, messageId, data });
    return this.callbackAnswerResult;
  }

  async getHistory(_chatId: number, limit: number): Promise<readonly MtprotoClientMessageLike[]> {
    return this.historyMessages.slice(-limit);
  }

  async logOut(): Promise<void> {
    if (this.logoutError) throw this.logoutError;
  }

  onNewMessage(listener: (msg: MtprotoClientMessageLike) => void): () => void {
    this.newMsgListeners.add(listener);
    return () => this.newMsgListeners.delete(listener);
  }

  onEditMessage(listener: (msg: MtprotoClientMessageLike) => void): () => void {
    this.editMsgListeners.add(listener);
    return () => this.editMsgListeners.delete(listener);
  }

  onConnectionState(listener: (state: MtcuteConnectionState) => void): () => void {
    this.connListeners.add(listener);
    return () => this.connListeners.delete(listener);
  }

  onError(listener: (error: Error) => void): () => void {
    this.errorListeners.add(listener);
    return () => this.errorListeners.delete(listener);
  }

  emitNewMessage(msg: MtprotoClientMessageLike): void {
    for (const listener of this.newMsgListeners) {
      listener(msg);
    }
  }

  emitEditMessage(msg: MtprotoClientMessageLike): void {
    for (const listener of this.editMsgListeners) {
      listener(msg);
    }
  }

  emitConnectionState(state: MtcuteConnectionState): void {
    for (const listener of this.connListeners) {
      listener(state);
    }
  }

  emitError(error: Error): void {
    for (const listener of this.errorListeners) {
      listener(error);
    }
  }
}

describe('Phase 4: @mtcute/web MTProto transport, config, QR, and error mapping', () => {
  it('maps RPC, flood wait, 2FA, and session expiration errors to Arabic', () => {
    const flood = mapMtcuteErrorToArabic({ text: 'FLOOD_WAIT_45' });
    expect(flood.code).toBe('FLOOD_WAIT');
    expect(flood.messageAr).toContain('45');
    expect(flood.isSessionExpired).toBe(false);

    const twoFa = mapMtcuteErrorToArabic({ name: 'SessionPasswordNeededError' });
    expect(twoFa.code).toBe('SESSION_PASSWORD_NEEDED');

    const badPass = mapMtcuteErrorToArabic({ text: 'PASSWORD_HASH_INVALID' });
    expect(badPass.code).toBe('PASSWORD_HASH_INVALID');

    const expired = mapMtcuteErrorToArabic({ text: 'AUTH_KEY_UNREGISTERED' });
    expect(expired.code).toBe('AUTH_KEY_UNREGISTERED');
    expect(expired.isSessionExpired).toBe(true);
    expect(isTelegramSessionExpiredError({ text: 'SESSION_REVOKED' })).toBe(true);

    const net = mapMtcuteErrorToArabic(new Error('WebSocket connection failed'));
    expect(net.code).toBe('NETWORK_ERROR');
  });

  it('computes isMtprotoConfigured safely without leaking apiHash in loadRuntimeConfig', () => {
    const missing = loadRuntimeConfig({ VITE_TELEGRAM_API_ID: '12345' });
    expect(missing.isMtprotoConfigured).toBe(false);
    expect(readTelegramClientCredentials({ VITE_TELEGRAM_API_ID: '12345' })).toBeNull();

    const configuredEnv = {
      VITE_TELEGRAM_API_ID: '123456',
      VITE_TELEGRAM_API_HASH: 'very-secret-api-hash',
    };
    const cfg = loadRuntimeConfig(configuredEnv);
    expect(cfg.isMtprotoConfigured).toBe(true);
    expect(JSON.stringify(cfg)).not.toContain('very-secret-api-hash');

    const creds = readTelegramClientCredentials(configuredEnv);
    expect(creds).toEqual({ apiId: 123456, apiHash: 'very-secret-api-hash' });
  });

  it('extracts inline callback buttons and maps mtcute messages safely', () => {
    const encoder = new TextEncoder();
    const markup: ParsedReplyMarkup = {
      type: 'inline',
      buttons: [
        [
          {
            _: 'keyboardInlineButton',
            text: '✅ تأكيد الطلب',
            type: {
              _: 'inlineButtonTypeCallback',
              data: encoder.encode('confirm_order:42'),
            },
          },
        ],
      ],
    };

    const extracted = extractInlineButtonsFromMarkup(markup);
    expect(extracted?.rows).toEqual([
      [{ text: '✅ تأكيد الطلب', kind: 'callback', callbackData: 'confirm_order:42' }],
    ]);

    const mapped = mapMtcuteMessageToBotEvent(
      {
        id: 500,
        chat: { id: DEFAULT_MINOAMIN_BOT_ID },
        sender: { id: DEFAULT_MINOAMIN_BOT_ID },
        isOutgoing: false,
        text: 'تأكيد طلب التعبئة؟',
        date: new Date(1_700_000_001_000),
        editDate: null,
        replyToMessage: { id: 499 },
        markup,
      },
      true,
    );

    expect(mapped.event.messageId).toBe(500);
    expect(mapped.event.replyToMessageId).toBe(499);
    expect(mapped.event.isEdited).toBe(false);
    expect(mapped.event.inlineButtons?.[0]?.[0]?.callbackData).toBe('confirm_order:42');
  });

  it('supports callback, reply keyboard, safe URL, and copy buttons while omitting dead/unsafe buttons', async () => {
    const encoder = new TextEncoder();
    expect(isSafeExternalUrl('https://t.me/MinoAmin_bot')).toBe(true);
    expect(isSafeExternalUrl('http://example.com')).toBe(true);
    expect(isSafeExternalUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeExternalUrl('data:text/html,hi')).toBe(false);

    const inlineMarkup: ParsedReplyMarkup = {
      type: 'inline',
      buttons: [
        [
          {
            _: 'keyboardInlineButton',
            text: 'تأكيد',
            type: { _: 'inlineButtonTypeCallback', data: encoder.encode('ok_1') },
          },
          {
            _: 'keyboardInlineButton',
            text: 'فتح الموقع',
            type: { _: 'inlineButtonTypeUrl', url: 'https://example.com/pay' },
          },
          {
            _: 'keyboardInlineButton',
            text: 'رابط خطير',
            type: { _: 'inlineButtonTypeUrl', url: 'javascript:alert(1)' },
          },
          {
            _: 'keyboardInlineButton',
            text: 'نسخ الكود',
            type: { _: 'inlineButtonTypeCopy', copyText: '1234-5678' },
          },
          {
            _: 'keyboardInlineButton',
            text: 'زر معطل',
            type: { _: 'inlineButtonTypeDisabled' },
          },
        ],
      ],
    };

    const extractedInline = extractMarkupButtons(inlineMarkup);
    expect(extractedInline?.inlineRows[0]).toEqual([
      { text: 'تأكيد', kind: 'callback', callbackData: 'ok_1', requiresPassword: undefined },
      { text: 'فتح الموقع', kind: 'url', url: 'https://example.com/pay' },
      { text: 'نسخ الكود', kind: 'copy', copyText: '1234-5678' },
    ]);

    const replyMarkup: ParsedReplyMarkup = {
      type: 'reply',
      singleUse: false,
      placeholder: 'اختر خدمة',
      buttons: [
        [
          { _: 'keyboardButton', text: '🎟️ Carte Internet', type: { _: 'buttonTypeDefault' } },
          {
            _: 'keyboardButton',
            text: 'بوابة ويب',
            type: { _: 'buttonTypeSimpleWebView', url: 'https://example.com/app' },
          },
          { _: 'keyboardButton', text: 'مشاركة الهاتف', type: { _: 'buttonTypeRequestPhone' } },
        ],
      ],
    };

    const extractedReply = extractMarkupButtons(replyMarkup);
    expect(extractedReply?.replyRows[0]).toEqual([
      { text: '🎟️ Carte Internet', kind: 'reply_text' },
      { text: 'بوابة ويب', kind: 'url', url: 'https://example.com/app' },
    ]);
    expect(extractedReply?.placeholder).toBe('اختر خدمة');

    const adapter = new MockMtcuteAdapter();
    adapter.storedSelf = { userId: 555001 };
    const transport = new MtprotoTransport({
      apiId: 12345,
      apiHash: 'hash',
      expectedBotId: DEFAULT_MINOAMIN_BOT_ID,
      botUsername: 'MinoAmin_bot',
      clientFactory: () => adapter,
    });
    await transport.initialize();

    const cbRes = await transport.clickInlineButton(700, {
      text: 'تأكيد',
      kind: 'callback',
      callbackData: 'ok_1',
    });
    expect(cbRes.sent).toBe(true);
    if (cbRes.sent) {
      expect(cbRes.callbackAnswerText).toBe('تم استلام الاختيار');
    }
    expect(adapter.clickedCallbacks).toHaveLength(1);

    const replyBtnRes = await transport.clickInlineButton(700, {
      text: '🎟️ Carte Internet',
      kind: 'reply_text',
    });
    expect(replyBtnRes.sent).toBe(true);
    expect(adapter.sentTexts.at(-1)?.text).toBe('🎟️ Carte Internet');

    transport.dispose();
  });

  it('restores valid session and enforces strict BOT_ID = 7549376493 verification', async () => {
    const adapter = new MockMtcuteAdapter();
    adapter.storedSelf = { userId: 555001 };

    const transport = new MtprotoTransport({
      apiId: 12345,
      apiHash: 'hash',
      expectedBotId: DEFAULT_MINOAMIN_BOT_ID,
      botUsername: 'MinoAmin_bot',
      clientFactory: () => adapter,
    });
    await transport.initialize();

    expect(transport.getAuthState().kind).toBe('authenticated');
    expect(transport.getConnectionStatus()).toBe('connected');

    const received: BotMessageEvent[] = [];
    transport.subscribeMessages((ev) => received.push(ev));

    // Spoofed message from different user/chat MUST be dropped
    adapter.emitNewMessage({
      id: 10,
      chat: { id: 999999 },
      sender: { id: 999999 },
      isOutgoing: false,
      text: 'اكتمل الأمر #1 بنجاح',
      date: new Date(),
      editDate: null,
      markup: null,
    });
    // Outgoing echo MUST be dropped
    adapter.emitNewMessage({
      id: 11,
      chat: { id: DEFAULT_MINOAMIN_BOT_ID },
      sender: { id: 555001 },
      isOutgoing: true,
      text: '0661234567 100',
      date: new Date(),
      editDate: null,
      markup: null,
    });
    // Real bot message MUST pass
    adapter.emitNewMessage({
      id: 12,
      chat: { id: DEFAULT_MINOAMIN_BOT_ID },
      sender: { id: DEFAULT_MINOAMIN_BOT_ID },
      isOutgoing: false,
      text: 'رصيدك الحالي: 9000 دج',
      date: new Date(),
      editDate: null,
      markup: null,
    });

    expect(received.length).toBe(1);
    expect(received[0]?.messageId).toBe(12);

    const sendRes = await transport.sendCommand({
      clientRequestId: 'req-1',
      text: '0661234567 100',
      createdAt: Date.now(),
    });
    expect(sendRes.sent).toBe(true);
    expect(adapter.sentTexts[0]?.chatId).toBe(DEFAULT_MINOAMIN_BOT_ID);

    transport.dispose();
  });

  it('refuses messaging when resolved @MinoAmin_bot ID does not match expected BOT_ID and supports explicit bot ID verification', async () => {
    const adapter = new MockMtcuteAdapter();
    adapter.storedSelf = { userId: 555001 };
    adapter.botPeer = {
      type: 'user',
      id: 111222333,
      isBot: true,
      username: 'MinoAmin_bot',
    };

    const transport = new MtprotoTransport({
      apiId: 12345,
      apiHash: 'hash',
      expectedBotId: DEFAULT_MINOAMIN_BOT_ID,
      botUsername: 'MinoAmin_bot',
      clientFactory: () => adapter,
    });
    await transport.initialize();

    const errState = transport.getAuthState();
    expect(errState.kind).toBe('error');
    if (errState.kind === 'error') {
      expect(errState.code).toBe('BOT_IDENTITY_MISMATCH');
      expect(errState.botMismatch).toEqual({
        botUsername: 'MinoAmin_bot',
        expectedBotId: DEFAULT_MINOAMIN_BOT_ID,
        resolvedBotId: 111222333,
        peerType: 'user',
        isBot: true,
        resolvedUsername: 'MinoAmin_bot',
      });
    }
    expect(transport.getConnectionStatus()).toBe('error');

    const res = await transport.sendCommand({
      clientRequestId: 'req-blocked',
      text: '0661234567 100',
      createdAt: Date.now(),
    });
    expect(res.sent).toBe(false);
    expect(adapter.sentTexts.length).toBe(0);

    // Refuses trusting a mismatched ID that does not match Telegram's resolved peer
    await transport.trustResolvedBotId(999888777);
    expect(transport.getAuthState().kind).toBe('error');

    // Allows explicit confirmation of the live resolved Telegram bot ID
    await transport.trustResolvedBotId(111222333);
    expect(transport.getAuthState().kind).toBe('authenticated');
    expect(transport.getConnectionStatus()).toBe('connected');
    expect(transport.getBotIdentity().expectedBotId).toBe(111222333);

    const allowedRes = await transport.sendCommand({
      clientRequestId: 'req-allowed',
      text: '0661234567 100',
      createdAt: Date.now(),
    });
    expect(allowedRes.sent).toBe(true);
    expect(adapter.sentTexts[0]?.chatId).toBe(111222333);

    transport.dispose();
  });

  it('completes QR login with 2FA password and Phone login with wrong-password retry', async () => {
    const qrAdapter = new MockMtcuteAdapter();
    qrAdapter.require2faOnQr = true;

    const qrTransport = new MtprotoTransport({
      apiId: 12345,
      apiHash: 'hash',
      clientFactory: () => qrAdapter,
    });
    qrTransport.acceptConsent();

    const states: string[] = [];
    qrTransport.subscribeAuthState((s) => states.push(s.kind));

    const qrPromise = qrTransport.startQrLogin();
    await new Promise((r) => setTimeout(r, 40));
    expect(states).toContain('qr_ready');
    expect(states).toContain('qr_scanned');
    expect(qrTransport.getAuthState().kind).toBe('awaiting_2fa_password');

    await qrTransport.submitTwoFactorPassword('secret-2fa-password');
    await qrPromise;
    expect(qrTransport.getAuthState().kind).toBe('authenticated');
    qrTransport.dispose();

    const phoneAdapter = new MockMtcuteAdapter();
    phoneAdapter.require2faOnPhone = true;
    const phoneTransport = new MtprotoTransport({
      apiId: 12345,
      apiHash: 'hash',
      clientFactory: () => phoneAdapter,
    });
    phoneTransport.acceptConsent();

    await phoneTransport.sendPhoneCode('+213550123456');
    expect(phoneTransport.getAuthState().kind).toBe('awaiting_phone_code');

    await phoneTransport.submitPhoneCode('12345');
    expect(phoneTransport.getAuthState().kind).toBe('awaiting_2fa_password');

    await phoneTransport.submitTwoFactorPassword('wrong-pwd');
    const retryState = phoneTransport.getAuthState();
    expect(retryState.kind).toBe('awaiting_2fa_password');
    if (retryState.kind === 'awaiting_2fa_password') {
      expect(retryState.errorMessageAr).toBeTruthy();
    }

    await phoneTransport.submitTwoFactorPassword('secret-2fa-password');
    expect(phoneTransport.getAuthState().kind).toBe('authenticated');
    phoneTransport.dispose();
  });

  it('marks sendCommand uncertain on network drop and destroys local session when remote logout fails', async () => {
    const adapter = new MockMtcuteAdapter();
    adapter.storedSelf = { userId: 555001 };
    adapter.sendTextError = new Error('WebSocket disconnected');
    adapter.logoutError = new Error('Network unreachable');

    const transport = new MtprotoTransport({
      apiId: 12345,
      apiHash: 'hash',
      expectedBotId: DEFAULT_MINOAMIN_BOT_ID,
      botUsername: 'MinoAmin_bot',
      clientFactory: () => adapter,
    });
    await transport.initialize();

    const res = await transport.sendCommand({
      clientRequestId: 'req-drop',
      text: '0661234567 100',
      createdAt: Date.now(),
    });
    expect(res.sent).toBe(false);
    if (!res.sent) {
      expect(res.uncertain).toBe(true);
    }

    const logoutRes = await transport.logout();
    expect(adapter.destroyed).toBe(true);
    expect(logoutRes.localCleared).toBe(true);
    expect(logoutRes.remoteRevoked).toBe(false);
    expect(logoutRes.requiresManualRevoke).toBe(true);
    expect(transport.getAuthState().kind).toBe('unauthenticated');
  });

  it('never swallows startUpdatesLoop errors and refuses connected status until updates are active', async () => {
    const adapter = new MockMtcuteAdapter();
    adapter.storedSelf = { userId: 555001 };
    adapter.startUpdatesLoopError = new Error('WebSocket failed while fetching updates state');

    const transport = new MtprotoTransport({
      apiId: 12345,
      apiHash: 'hash',
      expectedBotId: DEFAULT_MINOAMIN_BOT_ID,
      botUsername: 'MinoAmin_bot',
      clientFactory: () => adapter,
    });
    await transport.initialize();

    expect(transport.getAuthState().kind).toBe('authenticated');
    expect(transport.getConnectionStatus()).toBe('error');
    const health = transport.getHealthInfo();
    expect(health.updatesReadiness).toBe('error');
    expect(health.isUpdatesActive).toBe(false);
    expect(health.lastUpdatesErrorAr).toBeTruthy();

    // Must block sending until updates reception is also ready
    const blocked = await transport.sendCommand({
      clientRequestId: 'blocked-until-updates',
      text: '/balance',
      createdAt: Date.now(),
    });
    expect(blocked.sent).toBe(false);

    // Recover updates loop cleanly
    adapter.startUpdatesLoopError = null;
    const recovered = await transport.reconnectAndSync();
    expect(recovered).toBe(true);
    expect(transport.getConnectionStatus()).toBe('connected');
    expect(transport.getHealthInfo().updatesReadiness).toBe('active');
    expect(adapter.catchUpCalls).toBeGreaterThanOrEqual(1);

    transport.dispose();
  });

  it('verifies bot identity before starting updates so early updates are never dropped, handles edits, and triggers catchUp on reconnect', async () => {
    const adapter = new MockMtcuteAdapter();
    adapter.storedSelf = { userId: 555001 };

    const received: BotMessageEvent[] = [];
    // Emit a real bot message immediately when startUpdatesLoop runs!
    adapter.onStartUpdatesLoopHook = () => {
      adapter.emitNewMessage({
        id: 201,
        chat: { id: DEFAULT_MINOAMIN_BOT_ID },
        sender: { id: DEFAULT_MINOAMIN_BOT_ID },
        isOutgoing: false,
        text: 'مرحباً بك في البوت',
        date: new Date(1_700_000_000_000),
        editDate: null,
        markup: null,
      });
    };

    const transport = new MtprotoTransport({
      apiId: 12345,
      apiHash: 'hash',
      expectedBotId: DEFAULT_MINOAMIN_BOT_ID,
      botUsername: 'MinoAmin_bot',
      clientFactory: () => adapter,
    });
    transport.subscribeMessages((ev) => received.push(ev));

    await transport.initialize();
    expect(received).toHaveLength(1);
    expect(received[0]?.text).toBe('مرحباً بك في البوت');

    // Emit edit of existing message
    adapter.emitEditMessage({
      id: 201,
      chat: { id: DEFAULT_MINOAMIN_BOT_ID },
      sender: { id: DEFAULT_MINOAMIN_BOT_ID },
      isOutgoing: false,
      text: 'مرحباً بك في البوت (محدث)',
      date: new Date(1_700_000_000_000),
      editDate: new Date(1_700_000_005_000),
      markup: null,
    });
    expect(received).toHaveLength(2);
    expect(received[1]?.isEdited).toBe(true);
    expect(received[1]?.updateId).not.toBe(received[0]?.updateId);

    // Surface runtime client errors clearly
    adapter.updatesLoopActive = false;
    adapter.emitError(new Error('Updates loop stopped unexpectedly'));
    expect(transport.getConnectionStatus()).toBe('error');
    expect(transport.getHealthInfo().lastUpdatesErrorAr).toBeTruthy();

    // Reconnect should restore updates loop and call catchUp
    const catchUpBefore = adapter.catchUpCalls;
    adapter.emitConnectionState('connecting');
    expect(transport.getConnectionStatus()).toBe('reconnecting');
    adapter.emitConnectionState('connected');
    await new Promise((r) => setTimeout(r, 15));
    expect(transport.getConnectionStatus()).toBe('connected');
    expect(adapter.catchUpCalls).toBeGreaterThan(catchUpBefore);

    transport.dispose();
  });

  it('fetches full chat history strictly isolated to @MinoAmin_bot chat', async () => {
    const adapter = new MockMtcuteAdapter();
    adapter.storedSelf = { userId: 555001 };
    adapter.historyMessages = [
      {
        id: 10,
        chat: { id: DEFAULT_MINOAMIN_BOT_ID },
        sender: { id: 555001 },
        isOutgoing: true,
        text: '/start',
        date: new Date(1_700_000_000_000),
        editDate: null,
        markup: null,
      },
      {
        id: 11,
        chat: { id: DEFAULT_MINOAMIN_BOT_ID },
        sender: { id: DEFAULT_MINOAMIN_BOT_ID },
        isOutgoing: false,
        text: 'أهلاً بك',
        date: new Date(1_700_000_001_000),
        editDate: null,
        markup: null,
      },
      {
        id: 12,
        chat: { id: 999888 },
        sender: { id: 999888 },
        isOutgoing: false,
        text: 'رسالة من محادثة أخرى يجب تجاهلها',
        date: new Date(1_700_000_002_000),
        editDate: null,
        markup: null,
      },
    ];

    const transport = new MtprotoTransport({
      apiId: 12345,
      apiHash: 'hash',
      expectedBotId: DEFAULT_MINOAMIN_BOT_ID,
      botUsername: 'MinoAmin_bot',
      clientFactory: () => adapter,
    });
    await transport.initialize();

    const chatHistory = await transport.fetchChatHistory(20);
    expect(chatHistory).toHaveLength(2);
    expect(chatHistory.map((m) => ({ id: m.messageId, out: m.isOutgoing }))).toEqual([
      { id: 10, out: true },
      { id: 11, out: false },
    ]);

    const botOnly = await transport.fetchRecentBotMessages(20);
    expect(botOnly).toHaveLength(1);
    expect(botOnly[0]?.messageId).toBe(11);

    transport.dispose();
  });

  it('generates a scannable QR code PNG data URL for tg://login URIs', async () => {
    const url = await generateQrDataUrl('tg://login?token=TEST_TOKEN_123');
    expect(url.startsWith('data:image/png;base64,')).toBe(true);
  });

  it('times out cleanly and resets the client when QR connection stalls, then recovers on retry', async () => {
    let factoryCalls = 0;
    const hungAdapter = new MockMtcuteAdapter();
    hungAdapter.connect = () => new Promise<void>(() => undefined);

    const healthyAdapter = new MockMtcuteAdapter();
    healthyAdapter.signInQr = async (params) => {
      params.onUrlUpdated('tg://login?token=RECOVERED_QR', new Date(Date.now() + 30_000));
      return new Promise(() => undefined);
    };

    const transport = new MtprotoTransport({
      apiId: 12345,
      apiHash: 'hash',
      qrInitialTimeoutMs: 40,
      clientFactory: () => {
        factoryCalls += 1;
        return factoryCalls === 1 ? hungAdapter : healthyAdapter;
      },
    });
    transport.acceptConsent();

    await transport.startQrLogin();
    const firstState = transport.getAuthState();
    expect(firstState.kind).toBe('error');
    if (firstState.kind === 'error') {
      expect(firstState.code).toBe('QR_TIMEOUT');
    }
    expect(hungAdapter.destroyed).toBe(true);

    // Retry uses a fresh client instance and displays the QR
    const retryPromise = transport.startQrLogin();
    await new Promise((r) => setTimeout(r, 25));
    const retryState = transport.getAuthState();
    expect(retryState.kind).toBe('qr_ready');
    if (retryState.kind === 'qr_ready') {
      expect(retryState.qrUrl).toBe('tg://login?token=RECOVERED_QR');
    }
    expect(factoryCalls).toBe(2);

    transport.cancelQrLogin();
    await retryPromise;
    transport.dispose();
  });

  it('does not invoke signInQr when cancelled while connect() is still pending', async () => {
    const adapter = new MockMtcuteAdapter();
    let resolveConnect!: () => void;
    let signInQrCalled = false;
    adapter.connect = () =>
      new Promise<void>((res) => {
        resolveConnect = res;
      });
    adapter.signInQr = async () => {
      signInQrCalled = true;
      return adapter.meUser;
    };

    const transport = new MtprotoTransport({
      apiId: 12345,
      apiHash: 'hash',
      clientFactory: () => adapter,
    });
    transport.acceptConsent();

    const qrPromise = transport.startQrLogin();
    transport.cancelQrLogin();
    resolveConnect();
    await qrPromise;

    expect(signInQrCalled).toBe(false);
    expect(transport.getAuthState().kind).toBe('unauthenticated');
    transport.dispose();
  });

  it('aborts with QR_CLOCK_SKEW if Telegram QR URL loops rapidly due to skewed device clock', async () => {
    const adapter = new MockMtcuteAdapter();
    adapter.signInQr = async (params) => {
      for (let i = 0; i < 6; i++) {
        params.onUrlUpdated(`tg://login?token=LOOP_${i}`, new Date(Date.now() - 10_000));
      }
      return new Promise((_, reject) => {
        params.abortSignal?.addEventListener('abort', () => {
          reject(params.abortSignal?.reason ?? new Error('aborted'));
        });
      });
    };

    const transport = new MtprotoTransport({
      apiId: 12345,
      apiHash: 'hash',
      clientFactory: () => adapter,
    });
    transport.acceptConsent();

    await transport.startQrLogin();
    const state = transport.getAuthState();
    expect(state.kind).toBe('error');
    if (state.kind === 'error') {
      expect(state.code).toBe('QR_CLOCK_SKEW');
    }
    transport.dispose();
  });

  it('maps API_HASH_INVALID and IndexedDB/WASM errors to clear Arabic messages', () => {
    const hashErr = mapMtcuteErrorToArabic({ text: 'API_HASH_INVALID' });
    expect(hashErr.code).toBe('API_HASH_INVALID');
    expect(hashErr.messageAr).toContain('API Hash');

    const storageErr = mapMtcuteErrorToArabic(new Error('IndexedDB SecurityError'));
    expect(storageErr.code).toBe('LOCAL_STORAGE_ERROR');
    expect(storageErr.messageAr).toContain('IndexedDB');
  });
});
