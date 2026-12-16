import { describe, expect, it } from 'vitest';
import type { ConnectionState as MtcuteConnectionState, ParsedReplyMarkup } from '@mtcute/web';
import { generateQrDataUrl } from '../components/auth/QrCodeCanvas';
import type { BotMessageEvent } from '../transport/BotTransport';
import {
  MtprotoTransport,
  extractInlineButtonsFromMarkup,
  mapMtcuteMessageToBotEvent,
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
  DEFAULT_MINOAMIN_BOT_ID,
  loadRuntimeConfig,
  readTelegramClientCredentials,
} from '../utils/config';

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
  async disconnect(): Promise<void> {}
  async destroy(): Promise<void> {
    this.destroyed = true;
  }
  async startUpdatesLoop(): Promise<void> {}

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

  async getCallbackAnswer(chatId: number, messageId: number, data: Uint8Array): Promise<void> {
    if (this.callbackError) throw this.callbackError;
    this.clickedCallbacks.push({ chatId, messageId, data });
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
    expect(extracted?.rows).toEqual([[{ text: '✅ تأكيد الطلب', callbackData: 'confirm_order:42' }]]);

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

  it('restores valid session and enforces strict BOT_ID = 7549376493 verification', async () => {
    const adapter = new MockMtcuteAdapter();
    adapter.storedSelf = { userId: 555001 };

    const transport = new MtprotoTransport({
      apiId: 12345,
      apiHash: 'hash',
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

  it('refuses messaging when resolved @MinoAmin_bot ID does not match expected BOT_ID', async () => {
    const adapter = new MockMtcuteAdapter();
    adapter.storedSelf = { userId: 555001 };
    adapter.botPeer = {
      type: 'user',
      id: 111222333,
      isBot: true,
      username: 'FakeBot',
    };

    const transport = new MtprotoTransport({
      apiId: 12345,
      apiHash: 'hash',
      clientFactory: () => adapter,
    });
    await transport.initialize();

    expect(transport.getAuthState().kind).toBe('error');
    expect(transport.getConnectionStatus()).toBe('error');

    const res = await transport.sendCommand({
      clientRequestId: 'req-blocked',
      text: '0661234567 100',
      createdAt: Date.now(),
    });
    expect(res.sent).toBe(false);
    expect(adapter.sentTexts.length).toBe(0);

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

  it('generates a scannable QR code PNG data URL for tg://login URIs', async () => {
    const url = await generateQrDataUrl('tg://login?token=TEST_TOKEN_123');
    expect(url.startsWith('data:image/png;base64,')).toBe(true);
  });
});
